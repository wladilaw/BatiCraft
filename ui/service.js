'use strict';
// Après-vente en simulation. Rejouer les périodes, visites et rapports depuis
// les événements du dossier. Les montants sont en centimes, les quantités en millièmes.
const Service = (() => {
  const { check, isDate, month, sum } = SalesBook;
  const frequencies = new Map([
    ['quarter', 'Trimestrielle'],
    ['month', 'Mensuelle'],
    ['half', 'Semestrielle'],
    ['year', 'Annuelle'],
    ['none', 'Sans visite récurrente'],
  ]);
  const regimes = { contract: 'Incluse au contrat', warranty: 'Garantie', extra: 'Hors forfait' };
  const max = 9007199254740991n;
  const clean = (s, n = 140, min = 1) =>
    typeof s === 'string' &&
    s === s.trim() &&
    s.length >= min &&
    s.length <= n &&
    !/[\x00-\x1f\x7f]/.test(s);
  function shape(o, fields) {
    const keys = fields.split(' ');
    check(
      o &&
        typeof o === 'object' &&
        !Array.isArray(o) &&
        Object.keys(o).length === keys.length &&
        keys.every((k) => Object.hasOwn(o, k)),
      'Données d’entretien incomplètes ou champ inattendu.',
    );
  }
  function integer(s, positive = false) {
    check(
      typeof s === 'string' &&
        /^(0|[1-9]\d{0,15})$/.test(s) &&
        BigInt(s) <= max &&
        (!positive || s !== '0'),
      'Quantité ou montant hors limites.',
    );
    return BigInt(s);
  }
  const dateShift = (s, n) => new Date(Date.parse(s) + n * 86400000).toISOString().slice(0, 10);
  function anniversary(start) {
    check(isDate(start) && start < '9999-01-01', 'Date de début du contrat invalide.');
    // Une année commencée un 29 février s'achève le 28 février inclus.
    return new Date(Date.UTC(+start.slice(0, 4) + 1, +start.slice(5, 7) - 1, +start.slice(8)))
      .toISOString()
      .slice(0, 10);
  }
  function occurrences(start, frequency) {
    anniversary(start);
    check(frequencies.has(frequency), 'Choisissez une périodicité.');
    const step = { month: 1, quarter: 3, half: 6, year: 12, none: 0 }[frequency];
    return step ? Array.from({ length: 12 / step }, (_, i) => month(start, i * step)) : [];
  }
  function revised(amount, bps) {
    const price = integer(amount, true);
    check(
      typeof bps === 'bigint' && bps > -10000n && bps <= 99999n,
      'Révision de −99,99 % à 999,99 %.',
    );
    const net = (price * (10000n + bps) + 5000n) / 10000n;
    check(net > 0n && net <= max, 'Nouveau tarif hors limites.');
    return String(net);
  }
  function create() {
    return {
      periods: new Map(),
      jobs: new Map(),
      reports: new Map(),
      sources: new Set(),
      drafts: new Set(),
    };
  }
  function get(map, key) {
    const result = map.get(key);
    check(result, 'Référence de contrat ou d’intervention introuvable.');
    return result;
  }
  function newJob(p, ref, when, agent, title, scheduled) {
    check(
      isDate(when) && p.start <= when && when <= p.end,
      'Choisissez une intervention dans la période du contrat.',
    );
    check(clean(agent, 100) && clean(title, 100), 'Précisez le motif et l’intervenant.');
    const regime = scheduled ? 'contract' : p.warranty && when <= p.warranty ? 'warranty' : 'extra';
    return { ref, period: p.ref, when, agent, title, regime, scheduled, report: null, draft: '' };
  }
  function totals(r) {
    const q = integer(r.hours),
      units = integer(r.qty);
    check(q || units, 'Renseignez un temps de travail ou une pièce.');
    check(q <= 24000n, 'La durée est limitée à 24 heures par intervention.');
    const labour = Supply.line(q, integer(r.cost)),
      supply = Supply.line(units, integer(r.partCost));
    const sale = Supply.line(q, integer(r.rate)) + Supply.line(units, integer(r.partPrice));
    check(labour + supply <= max && sale <= max, 'Montants de l’intervention hors limites.');
    check(
      units ? clean(r.part, 120) : r.part === '' && r.partCost === '0' && r.partPrice === '0',
      'Précisez la pièce et sa quantité ou effacez ses tarifs.',
    );
    return { labour, supply, cost: labour + supply, sale };
  }
  function sameReport(a, b) {
    return (
      Object.keys(a).every((k) => a[k] === b[k]) && Object.keys(a).length === Object.keys(b).length
    );
  }
  function apply(state, event, rows) {
    const { ref, date, data: d } = event;
    check(
      event.op === 'service' &&
        typeof ref === 'string' &&
        /^[A-Z0-9][A-Z0-9_.-]{0,31}$/.test(ref) &&
        isDate(date),
      'Référence ou date de service invalide.',
    );
    const { periods, jobs, reports, sources, drafts } = state;
    switch (d?.kind) {
      case 'contract':
      case 'renew': {
        const renewal = d.kind === 'renew';
        shape(
          d,
          renewal
            ? 'kind previous fee frequency agent'
            : 'kind source client business title site start warranty fee frequency agent tax',
        );
        const prior = renewal ? get(periods, d.previous) : null;
        check(!prior?.next && !periods.has(ref), 'Cette période a déjà été reconduite.');
        const base = prior || d;
        const quote = rows.find((q) => q.ref === base.source);
        check(
          quote &&
            quote.client === base.client &&
            quote.business === base.business &&
            quote.client.trim() &&
            quote.business.trim(),
          'Le devis, le client et l’entreprise doivent correspondre.',
        );
        check(
          clean(base.site) && clean(base.title, 96) && clean(d.agent, 100),
          'Renseignez le site, le contrat et l’intervenant.',
        );
        check(
          vat.includes(base.tax) && (!base.warranty ? base.warranty === '' : isDate(base.warranty)),
          'Vérifiez la fin de garantie et le taux de TVA.',
        );
        integer(d.fee, true);
        const start = prior ? anniversary(prior.start) : d.start;
        const end = dateShift(anniversary(start), -1);
        const dates = occurrences(start, d.frequency);
        const period = {
          ref,
          root: prior?.root || ref,
          previous: prior?.ref || '',
          next: '',
          source: base.source,
          client: base.client,
          business: base.business,
          title: base.title,
          site: base.site,
          start,
          end,
          warranty: base.warranty,
          fee: d.fee,
          frequency: d.frequency,
          agent: d.agent,
          tax: base.tax,
          draft: '',
          jobs: [],
        };
        for (const [i, when] of dates.entries()) {
          const id = ref + '#' + (i + 1);
          jobs.set(id, newJob(period, id, when, d.agent, 'Visite d’entretien', true));
          period.jobs.push(id);
        }
        if (prior) prior.next = ref;
        periods.set(ref, period);
        sources.add(period.source);
        break;
      }
      case 'call': {
        shape(d, 'kind period when title agent');
        const p = get(periods, d.period);
        check(!jobs.has(ref), 'Dépannage déjà enregistré.');
        jobs.set(ref, newJob(p, ref, d.when, d.agent, d.title, false));
        p.jobs.push(ref);
        break;
      }
      case 'plan': {
        shape(d, 'kind job when agent');
        const j = get(jobs, d.job);
        check(!j.report, 'Cette intervention est terminée.');
        const next = newJob(get(periods, j.period), d.job, d.when, d.agent, j.title, j.scheduled);
        jobs.set(j.ref, next);
        break;
      }
      case 'report': {
        shape(d, 'kind job done note mark hours cost rate part qty partCost partPrice');
        const job = get(jobs, d.job),
          period = get(periods, job.period);
        if (job.report) {
          check(
            sameReport(job.report.data, d),
            'Une version différente de ce rapport a déjà été reçue.',
          );
          break;
        }
        check(
          clean(d.note, 500) && clean(d.mark, 32, 0),
          'Ajoutez un compte rendu et limitez la marque d’essai à 32 caractères.',
        );
        check(
          isDate(d.done) && period.start <= d.done && d.done <= period.end && d.done <= date,
          'Choisissez une date réalisée dans la période et au plus tard aujourd’hui.',
        );
        const amounts = totals(d);
        const regime = job.scheduled
          ? 'contract'
          : period.warranty && d.done <= period.warranty
            ? 'warranty'
            : 'extra';
        check(
          regime !== 'extra' || amounts.sale > 0n,
          'Renseignez le prix de vente HT du dépannage hors forfait.',
        );
        job.regime = regime;
        job.report = { ref, date, data: d, ...amounts };
        reports.set(d.job, job.report);
        break;
      }
      case 'draft': {
        shape(d, 'kind target source');
        const p = periods.get(d.target);
        const subject = p || get(jobs, d.target);
        const period = p || get(periods, subject.period);
        check(
          p || (subject.regime === 'extra' && subject.report),
          'Seul un dépannage hors forfait terminé est facturable séparément.',
        );
        const quote = rows.find((q) => q.ref === d.source);
        check(
          quote &&
            quote.client === period.client &&
            quote.business === period.business &&
            quote.ref !== period.source,
          'Devis de facturation manquant ou associé à un autre client.',
        );
        check(!subject.draft && !drafts.has(d.source), 'Un brouillon a déjà été préparé.');
        subject.draft = d.source;
        drafts.add(d.source);
        sources.add(d.source);
        break;
      }
      default:
        throw Error('Événement de maintenance inconnu.');
    }
    return state;
  }
  function margin(state, p) {
    const finished = p.jobs.map((id) => get(state.jobs, id)).filter((j) => j.report);
    const covered = finished.filter((j) => j.regime !== 'extra'),
      extra = finished.filter((j) => j.regime === 'extra');
    const labour = sum(covered, (j) => j.report.labour),
      supply = sum(covered, (j) => j.report.supply);
    const cost = labour + supply,
      profit = BigInt(p.fee) - cost;
    const supplement = sum(extra, (j) => j.report.sale - j.report.cost);
    return { labour, supply, cost, profit, supplement, count: finished.length };
  }
  function proposal(state, target, rows, ref, date) {
    const annual = state.periods.get(target);
    const job = annual ? null : get(state.jobs, target);
    const p = annual || get(state.periods, job.period);
    check(!(annual || job).draft, 'Devis déjà préparé.');
    const source = rows.find((q) => q.ref === p.source);
    check(
      source && !rows.some((q) => q.ref === ref),
      'Devis source absent ou numéro déjà utilisé.',
    );
    const lines = [];
    function append(name, unit, q, price, supplies, labour) {
      lines.push({
        ...line(),
        ref: '',
        name,
        unit,
        q: Supply.qty(q),
        price: Supply.eur(price),
        supplies: Supply.eur(supplies),
        labour: Supply.eur(labour),
        fees: '0',
        tax: p.tax,
      });
    }
    if (annual) {
      const m = margin(state, p);
      check(m.cost <= max, 'Les coûts cumulés dépassent les limites du devis.');
      append(
        'Entretien du ' + dateText(p.start) + ' au ' + dateText(p.end) + ' · ' + p.title,
        'forfait',
        1000n,
        p.fee,
        m.supply,
        m.labour,
      );
    } else {
      check(job.report && job.regime === 'extra', 'Dépannage hors forfait terminé requis.');
      const r = job.report.data;
      if (r.hours !== '0') append('Main-d’œuvre · ' + job.title, 'h', r.hours, r.rate, 0n, r.cost);
      if (r.qty !== '0') append(r.part, 'u', r.qty, r.partPrice, r.partCost, 0n);
    }
    const title = annual ? 'Entretien · ' + p.title : 'Dépannage · ' + job.title;
    const q = {
      ...blank(),
      ref,
      date,
      title,
      client: p.client,
      business: p.business,
      site: p.site,
      groups: [group('Intervention · ' + target, lines)],
    };
    if (source.france) q.france = France.copy(source, ref, date).france;
    if (source.letterhead?.business === p.business.trim()) q.letterhead = { ...source.letterhead };
    if (source.clientAddress && source.client === p.client) q.clientAddress = source.clientAddress;
    check(
      valid(q) && lines.every((r) => costOf(r)),
      'Vérifiez les tarifs et les mentions du devis.',
    );
    return q;
  }

  const book = () => Sales.supply().maintenance;
  const action = (act, label, key = '', pic = '', cls = 'btn') =>
    btn(act, label, pic, cls, 'data-key="' + esc(key) + '"');
  const link = (act, label, key) => action(act, label, key, '', 'hubLink');
  const primary = (act, label, key = '', pic = 'plus') =>
    action(act, label, key, pic, 'btn primary');
  const card = (title, body, buttons = '') =>
    '<section class="hubCard"><div class="hubCardHead"><h3>' +
    esc(title) +
    '</h3><div class="hubTools">' +
    buttons +
    '</div></div>' +
    body +
    '</section>';
  const listEmpty = (text) => '<p class="hubEmpty">' + esc(text) + '</p>';
  const pair = (label, value) =>
    '<div><dt>' + esc(label) + '</dt><dd>' + esc(value) + '</dd></div>';
  const range = (p) => dateText(p.start) + ' – ' + dateText(p.end);
  const stateText = (j) => (j.report ? 'Réalisée' : j.when < day() ? 'À replanifier' : 'Prévue');
  const option = (options, current) =>
    [...options]
      .map(
        ([value, label]) =>
          '<option value="' +
          esc(value) +
          '"' +
          (current === value ? ' selected' : '') +
          '>' +
          esc(label) +
          '</option>',
      )
      .join('');
  const input = (key, label, value = '', attrs = 'maxlength="140"', cls = '') =>
    '<label class="' +
    cls +
    '">' +
    esc(label) +
    '<input id="sav' +
    key +
    '" value="' +
    esc(value) +
    '" ' +
    attrs +
    '></label>';
  const select = (key, label, options, current, cls = '') =>
    '<label class="' +
    cls +
    '">' +
    esc(label) +
    '<select id="sav' +
    key +
    '">' +
    option(options, current) +
    '</select></label>';
  const amount = (key, label, value = '0') =>
    input(key, label, value, 'inputmode="decimal" maxlength="17"');
  const dateInput = (key, label, date = '') => input(key, label, date, 'type="date"');
  const read = (k) => $('sav' + k).value.trim();
  const number = (k, places = 2) => {
    const n = scaled(read(k), places);
    check(
      n >= 0n,
      'Vérifiez les montants et quantités. Deux décimales pour les montants et trois pour les quantités.',
    );
    return String(n);
  };
  function display(title, hint, actions, body) {
    closePanel();
    Sales.openArea('service', 'Entretien et dépannage');
    $('sales').innerHTML =
      '<div class="hubWrap savWrap"><div class="hubHeading"><div><h2>' +
      esc(title) +
      '</h2><p>' +
      esc(hint) +
      '</p></div><div class="hubTools">' +
      actions +
      '</div></div>' +
      body +
      '</div>';
    $('sales').focus({ preventScroll: true });
  }
  function dialog(title, content, act = '', label = '') {
    show(
      title,
      '<div class="savForm">' + content + '</div><p id="savError" class="error" role="alert"></p>',
      act,
      label,
    );
    modal.className = 'savDialog';
  }
  function post(data) {
    const ref = Supply.next('SAV');
    Sales.postSupply({ op: 'service', ref, date: day(), data });
    return ref;
  }
  function jobsList(jobs, all = false) {
    const state = book();
    return (
      jobs
        .sort((a, b) => a.when.localeCompare(b.when) || a.ref.localeCompare(b.ref, 'fr'))
        .map((j) => {
          const p = state.periods.get(j.period);
          const buttons = j.report
            ? link('savRead', 'Compte rendu', j.ref)
            : (j.when > day() ? link('savNotice', 'Préavis', j.ref) : '') +
              link('savPlan', 'Planifier', j.ref) +
              action('savReport', 'Compte rendu', j.ref, 'edit');
          return (
            '<div class="savRow"><div><b>' +
            dateText(j.report?.data.done || j.when) +
            '</b><small>' +
            esc(j.agent) +
            '</small></div>' +
            '<div>' +
            (all ? link('savOpen', p.client, p.ref) : '<b>' + esc(j.title) + '</b>') +
            '<small>' +
            esc(all ? j.title + ' · ' + p.site : j.ref + ' · ' + regimes[j.regime]) +
            '</small></div>' +
            '<div><span class="hubTag ' +
            (!j.report && j.when < day() ? 'over' : '') +
            '">' +
            stateText(j) +
            '</span>' +
            (j.report ? '<small>Coût HT ' + monetary(j.report.cost) + '</small>' : '') +
            '</div>' +
            '<div class="hubTools">' +
            buttons +
            '</div></div>'
          );
        })
        .join('') || listEmpty('Aucune intervention pour cette sélection.')
    );
  }
  function list() {
    const state = book();
    const latest = [...state.periods.values()]
      .filter((p) => !p.next)
      .sort((a, b) => a.end.localeCompare(b.end));
    const rows = latest
      .map(
        (p) =>
          '<div class="savRow"><div>' +
          link('savOpen', p.client, p.ref) +
          '<small>' +
          esc(p.site) +
          '</small></div>' +
          '<div><b>' +
          esc(p.title) +
          '</b><small>' +
          esc(p.root) +
          ' · ' +
          range(p) +
          '</small></div>' +
          '<div>' +
          monetary(BigInt(p.fee)) +
          ' HT<small>' +
          (p.end < day() ? 'Échu' : p.start > day() ? 'À venir' : 'En cours') +
          '</small></div>' +
          '<div class="hubTools">' +
          action('savOpen', 'Consulter', p.ref, 'folder') +
          '</div></div>',
      )
      .join('');
    const filters =
      dateInput('Day', 'Journée') +
      select(
        'Status',
        'État',
        [
          ['open', 'À réaliser'],
          ['done', 'Réalisées'],
          ['all', 'Toutes'],
        ],
        'open',
      );
    display(
      'Entretien et dépannage',
      'Contrats annuels, dépannages et visites planifiées. Les rapports restent dans ce dossier.',
      primary('savNew', 'Nouveau contrat'),
      card(
        'Contrats · dernière période',
        rows ||
          listEmpty('Créez un contrat à partir d’un devis client pour planifier les visites.'),
      ) + card('Planning des interventions', '<div id="savAgenda"></div>', filters),
    );
    const update = () => {
      const rows = [...state.jobs.values()].filter(
        (j) =>
          (!read('Day') || (j.report?.data.done || j.when) === read('Day')) &&
          (read('Status') === 'all' || (read('Status') === 'done') === !!j.report),
      );
      $('savAgenda').innerHTML = jobsList(rows, true);
    };
    $('savDay').onchange = $('savStatus').onchange = update;
    update();
  }
  const quoteAction = (s, label) =>
    s.draft
      ? action('hubQuote', 'Devis ' + s.draft, s.draft, 'file')
      : action('savQuote', label, s.ref, 'file');
  function detail(ref) {
    const state = book(),
      p = get(state.periods, ref),
      m = margin(state, p);
    const history = [...state.periods.values()]
      .filter((x) => x.root === p.root)
      .reverse()
      .map(
        (x) =>
          '<div class="savRow"><div>' +
          link('savOpen', range(x), x.ref) +
          '<small>' +
          esc(x.ref) +
          (p === x ? ' · affichée' : '') +
          '</small></div>' +
          '<div>' +
          frequencies.get(x.frequency) +
          '<small>' +
          esc(x.agent) +
          '</small></div>' +
          '<b>' +
          monetary(BigInt(x.fee)) +
          ' HT</b><div class="hubTools">' +
          quoteAction(x, 'Devis annuel') +
          '</div></div>',
      )
      .join('');
    display(
      p.title,
      p.client + ' · ' + p.site + ' · ' + range(p),
      action('service', 'Contrats', '', 'folder') +
        (!p.next ? action('savRenew', 'Reconduire', ref, 'clock') : '') +
        primary('savCall', 'Dépannage', ref),
      '<section class="hubCard savFigures"><dl>' +
        pair('Forfait annuel HT', monetary(BigInt(p.fee))) +
        pair('Coût couvert', monetary(m.cost)) +
        pair('Marge du forfait', monetary(m.profit)) +
        pair('Marge hors forfait', monetary(m.supplement)) +
        '</dl><p>Marges estimées avant autres frais, sur ' +
        m.count +
        ' compte(s) rendu(s). Les visites et les dépannages sous garantie sont à la charge du forfait.</p></section>' +
        card(
          'Interventions · ' + range(p),
          '<p class="savInfo">Garantie de l’équipement · ' +
            (p.warranty
              ? 'jusqu’au ' + dateText(p.warranty) + ' inclus'
              : 'aucune date renseignée') +
            '. Le régime des dépannages est calculé à la date de réalisation. Vérifiez les conditions de prise en charge.</p>' +
            jobsList(p.jobs.map((id) => get(state.jobs, id))),
          link('hubQuote', 'Devis source ' + p.source, p.source),
        ) +
        card('Tarifs et renouvellements', history),
    );
  }
  let target = '';
  function contract(previous) {
    const old = previous ? get(book().periods, previous) : null;
    const available = docs.filter((q) => q.client.trim() && q.business.trim());
    check(available.length, 'Complétez le client et l’entreprise sur un devis pour continuer.');
    target = old?.ref || '';
    const start = old ? anniversary(old.start) : day();
    const info = old
      ? '<p class="full">' +
        esc(old.client + ' · ' + old.title) +
        '<br>Nouvelle période · ' +
        dateText(start) +
        ' – ' +
        dateText(dateShift(anniversary(start), -1)) +
        '<br>Tarif précédent · ' +
        monetary(BigInt(old.fee)) +
        ' HT</p>' +
        amount('Revision', 'Révision (%)') +
        btn('savRevise', 'Calculer le tarif', 'ok', 'btn')
      : select(
          'Source',
          'Client et devis',
          available.map((q) => [q.ref, q.client + ' · ' + q.ref + ' · ' + q.title]),
          available[0].ref,
          'full',
        ) +
        input('Title', 'Objet du contrat', '', 'maxlength="96"', 'full') +
        input('Site', 'Lieu d’intervention', available[0].site, 'maxlength="140"', 'full') +
        dateInput('Start', 'Début du contrat', start) +
        dateInput('Warranty', 'Fin de garantie (facultatif)') +
        select(
          'Tax',
          'TVA proposée',
          vat.map((t) => [t, t + ' %']),
          '20',
        );
    dialog(
      old ? 'Reconduire le contrat' : 'Nouveau contrat annuel',
      info +
        amount('Fee', 'Tarif annuel HT (€)', old ? Supply.eur(old.fee) : '') +
        select('Frequency', 'Fréquence des visites', frequencies, old?.frequency || 'quarter') +
        input('Agent', 'Intervenant', old?.agent || '', 'maxlength="100"') +
        '<p id="savSchedule" class="full" role="status"></p>',
      'savContractSave',
      old ? 'Confirmer la reconduction' : 'Créer et planifier',
    );
    if (!old)
      $('savSource').onchange = () => {
        $('savSite').value = available.find((q) => q.ref === read('Source')).site;
      };
    const update = () => {
      try {
        const dates = occurrences(old ? start : read('Start'), read('Frequency'));
        $('savSchedule').textContent = dates.length
          ? 'Visites prévues · ' + dates.map(dateText).join(', ')
          : 'Aucune visite automatique.';
      } catch (e) {
        $('savSchedule').textContent = e.message;
      }
    };
    $('savFrequency').onchange = update;
    if (!old) $('savStart').onchange = update;
    update();
  }
  function saveContract() {
    const values = { frequency: read('Frequency'), fee: number('Fee'), agent: read('Agent') };
    if (target) return detail(post({ kind: 'renew', previous: target, ...values }));
    const q = docs.find((q) => q.ref === read('Source'));
    detail(
      post({
        kind: 'contract',
        source: q.ref,
        client: q.client,
        business: q.business,
        title: read('Title'),
        site: read('Site'),
        start: read('Start'),
        warranty: read('Warranty'),
        tax: read('Tax'),
        ...values,
      }),
    );
  }

  function plan(key, change) {
    const j = change ? get(book().jobs, key) : null;
    const p = get(book().periods, j?.period || key);
    target = key;
    const expected = day() < p.start ? p.start : day() > p.end ? p.end : day();
    dialog(
      change ? 'Replanifier l’intervention' : 'Planifier un dépannage',
      '<p class="full">' +
        esc(p.client + ' · ' + p.site) +
        '<br>' +
        range(p) +
        '</p>' +
        (j ? '' : input('Reason', 'Objet du dépannage', '', 'maxlength="100"', 'full')) +
        dateInput('When', 'Date prévue', j?.when || expected) +
        input('Agent', 'Intervenant', j?.agent || p.agent, 'maxlength="100"') +
        '<p id="savRegime" class="full" role="status"></p>',
      change ? 'savPlanSave' : 'savCallSave',
      'Planifier',
    );
    const review = () => {
      const warranty = p.warranty && read('When') <= p.warranty;
      $('savRegime').textContent = j?.scheduled
        ? 'Visite incluse au contrat.'
        : warranty
          ? 'Garantie en cours à la date prévue.'
          : 'Dépannage prévu hors forfait. Vérifiez la prise en charge.';
    };
    $('savWhen').onchange = review;
    review();
  }
  function notice(p, j, today) {
    check(!j.report && today < j.when, 'Le préavis précède la date prévue.');
    return [
      'PROJET DE COURRIER · SIMULATION LOCALE',
      p.business + ' · ' + dateText(today),
      'À l’attention de ' + p.client,
      'Objet · ' + j.title + ' · ' + p.ref,
      'Bonjour,',
      'Nous prévoyons une intervention le ' + dateText(j.when) + ' sur le site suivant.',
      'Lieu · ' + p.site,
      'Intervenant · ' + j.agent,
      'Merci de nous confirmer la disponibilité du site à cette date.',
      'Cordialement,',
      p.business,
    ].join('\n\n');
  }
  function download(name, content, type = 'text/plain') {
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([content], { type: type + ';charset=utf-8' }));
    a.download = name;
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 30000);
  }
  const markOptions = [
    ['', 'Sans marque'],
    ['ESSAI-A', 'Paraphe de test A'],
    ['ESSAI-B', 'Paraphe de test B'],
  ];
  const reportFields = () => ({
    kind: 'report',
    job: target,
    done: read('Done'),
    note: read('Note'),
    mark: read('Mark'),
    hours: number('Hours', 3),
    cost: number('Cost'),
    rate: number('Rate'),
    part: read('Part'),
    qty: number('Qty', 3),
    partCost: number('PartCost'),
    partPrice: number('PartPrice'),
  });
  function report(ref) {
    target = ref;
    const j = get(book().jobs, ref),
      p = get(book().periods, j.period);
    check(!j.report, 'Un compte rendu a déjà été reçu.');
    dialog(
      'Rapport d’intervention',
      '<p class="full"><b>' +
        esc(j.title) +
        '</b><br>' +
        esc(p.client + ' · ' + p.site + ' · ' + j.agent) +
        '</p>' +
        dateInput('Done', 'Date réalisée', j.when) +
        select('Mark', 'Marque terrain simulée', markOptions, '') +
        '<small class="full">Utilisez uniquement une marque de test, sans valeur de signature électronique.</small>' +
        input('Note', 'Compte rendu', '', 'maxlength="500"', 'full') +
        '<div class="savTriple full">' +
        amount('Hours', 'Temps (h)') +
        amount('Cost', 'Coût horaire (€)') +
        amount('Rate', 'Vente / h HT (€)') +
        '</div>' +
        input('Part', 'Pièce utilisée (facultatif)', '', 'maxlength="120"', 'full') +
        '<div class="savTriple full">' +
        amount('Qty', 'Quantité (u)') +
        amount('PartCost', 'Coût / u HT (€)') +
        amount('PartPrice', 'Vente / u HT (€)') +
        '</div>' +
        '<p class="full" id="savAmounts" role="status"></p><small class="full">Les pièces déclarées ici restent indépendantes du stock. Les montants sont repris dans un brouillon uniquement pour un dépannage hors forfait.</small>',
      'savReportSave',
      'Recevoir le rapport',
    );
    const review = () => {
      const covered = j.scheduled || (p.warranty && read('Done') <= p.warranty);
      $('savRate').disabled = $('savPartPrice').disabled = !!covered;
      if (covered) $('savRate').value = $('savPartPrice').value = '0';
      try {
        const result = totals(reportFields());
        $('savAmounts').textContent =
          'Coût HT ' +
          monetary(result.cost) +
          ' · ' +
          (covered ? 'Pris en charge' : 'Vente HT ' + monetary(result.sale));
      } catch (e) {
        $('savAmounts').textContent = e.message;
      }
    };
    modal.querySelector('.savForm').oninput = review;
    review();
  }
  function receive(data) {
    const job = get(book().jobs, data.job);
    if (job.report) {
      check(sameReport(job.report.data, data), 'Ce rapport diffère de la version déjà reçue.');
      return false;
    }
    post(data);
    return true;
  }
  function saved(ref) {
    target = ref;
    const j = get(book().jobs, ref),
      r = j.report,
      d = r.data;
    dialog(
      'Rapport · ' + r.ref,
      '<p class="full"><b>' +
        esc(j.title) +
        '</b> · ' +
        dateText(d.done) +
        '<br>' +
        esc(j.agent) +
        ' · ' +
        regimes[j.regime] +
        '</p>' +
        '<p class="full">' +
        esc(d.note) +
        '</p>' +
        '<p>Temps · ' +
        Supply.qty(d.hours) +
        ' h</p><p>Pièce · ' +
        (d.part ? Supply.qty(d.qty) + ' × ' + esc(d.part) : '—') +
        '</p>' +
        '<p>Coût HT · ' +
        monetary(r.cost) +
        '</p><p>Hors forfait · ' +
        (j.regime === 'extra' ? monetary(r.sale) : '—') +
        '</p>' +
        '<p class="full">Marque terrain fictive · ' +
        esc(d.mark || 'aucune') +
        '</p>' +
        '<div class="full hubTools">' +
        (j.regime === 'extra' ? quoteAction(j, 'Préparer le devis') : '') +
        action('savCopy', 'Copie JSON', ref, 'download') +
        action('savAgain', 'Simuler une seconde réception', ref, 'clock') +
        '</div>' +
        '<p id="savReceipt" class="full" role="status"></p>',
    );
  }
  function confirmDraft(key) {
    target = key;
    const q = proposal(book(), key, docs, nextRef(), day());
    dialog(
      'Préparer la facturation',
      '<p class="full">' +
        esc(q.client + ' · ' + q.title) +
        '<br>' +
        esc(q.site) +
        '</p>' +
        q.groups[0].rows
          .map(
            (r) =>
              '<p class="full"><b>' +
              esc(r.name) +
              '</b><br>' +
              esc(r.q + ' ' + r.unit + ' × ' + r.price) +
              ' € HT</p>',
          )
          .join('') +
        '<p class="full">Vous allez créer un nouveau devis brouillon. Vérifiez les mentions France, la TVA, les quantités et les coûts, puis utilisez le bouton Transférer pour simuler la facture. Les visites ultérieures ne modifieront pas les coûts du brouillon.</p>',
      'savQuoteSave',
      'Créer le brouillon',
    );
  }
  function makeDraft() {
    const q = proposal(book(), target, docs, nextRef(), day());
    const previous = docs;
    docs = [q, ...docs];
    try {
      post({ kind: 'draft', target, source: q.ref });
    } catch (e) {
      docs = previous;
      throw e;
    }
    useDoc(q);
    tell('Brouillon créé. Contrôlez les mentions et les prix avant le transfert.');
  }
  function handle(k, el) {
    const key = el?.dataset.key;
    try {
      switch (k) {
        case 'service':
          list();
          break;
        case 'savNew':
          contract('');
          break;
        case 'savOpen':
          detail(key);
          break;
        case 'savRenew':
          contract(key);
          break;
        case 'savRevise': {
          const percent = read('Revision').replace(/^−/, '-');
          const n = scaled(percent.replace(/^[+-]/, ''), 2);
          check(n >= 0n, 'Vérifiez le pourcentage de révision.');
          $('savFee').value = Supply.eur(
            revised(get(book().periods, target).fee, percent.startsWith('-') ? -n : n),
          );
          $('savError').textContent = '';
          break;
        }
        case 'savContractSave':
          saveContract();
          break;
        case 'savCall':
          plan(key, false);
          break;
        case 'savPlan':
          plan(key, true);
          break;
        case 'savCallSave':
          post({
            kind: 'call',
            period: target,
            when: read('When'),
            title: read('Reason'),
            agent: read('Agent'),
          });
          detail(target);
          break;
        case 'savPlanSave':
          post({ kind: 'plan', job: target, when: read('When'), agent: read('Agent') });
          detail(get(book().jobs, target).period);
          break;
        case 'savNotice': {
          const j = get(book().jobs, key);
          target = key;
          dialog(
            'Préavis · aucun envoi',
            '<div class="savLetter full">' +
              esc(notice(get(book().periods, j.period), j, day())) +
              '</div>',
            'savDownload',
            'Télécharger le texte',
          );
          break;
        }
        case 'savDownload': {
          const j = get(book().jobs, target);
          download(
            'BatiCraft-preavis-' + target.replace('#', '-') + '.txt',
            notice(get(book().periods, j.period), j, day()),
          );
          break;
        }
        case 'savReport':
          report(key);
          break;
        case 'savReportSave':
          receive(reportFields());
          detail(get(book().jobs, target).period);
          saved(target);
          break;
        case 'savRead':
          saved(key);
          break;
        case 'savAgain': {
          const d = clone(get(book().jobs, key).report.data);
          if (!receive(d))
            $('savReceipt').textContent =
              'Rapport déjà reçu. Une seule copie conservée pour cette intervention.';
          break;
        }
        case 'savCopy': {
          const r = get(book().jobs, key).report;
          download(
            'BatiCraft-rapport-' + r.ref + '.json',
            JSON.stringify({ simulation: true, ref: r.ref, date: r.date, data: r.data }, null, 2),
            'application/json',
          );
          break;
        }
        case 'savQuote':
          confirmDraft(key);
          break;
        case 'savQuoteSave':
          makeDraft();
          break;
        default:
          return false;
      }
    } catch (e) {
      if (modal.open && $('savError')) {
        $('savError').textContent = e.message;
        $('savError').scrollIntoView({ block: 'nearest' });
      } else tell(e.message);
    }
    return true;
  }
  return { create, apply, occurrences, revised, margin, proposal, notice, handle };
})();
