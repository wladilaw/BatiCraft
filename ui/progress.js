'use strict';
// Situations de travaux en préparation. Le dossier garde le détail HT initial,
// puis les pourcentages cumulés. Aucun événement de vente n'est produit.
const Progress = (() => {
  const { check, sum, isDate } = SalesBook;
  const max = 9007199254740991n;
  const text = (s, n, min = 0) =>
    typeof s === 'string' && s.length >= min && s.length <= n && !/[\x00-\x1f\x7f]/.test(s);
  function shape(obj, fields) {
    const keys = fields.split(' ');
    check(
      obj &&
        typeof obj === 'object' &&
        !Array.isArray(obj) &&
        Object.keys(obj).length === keys.length &&
        keys.every((k) => Object.hasOwn(obj, k)),
      'Structure de situation invalide.',
    );
  }
  function num(s, limit = max) {
    check(
      typeof s === 'string' && /^(0|[1-9]\d{0,15})$/.test(s) && BigInt(s) <= limit,
      'Montant ou pourcentage hors limites.',
    );
    return BigInt(s);
  }
  const bp = (s) => num(s, 10000n);
  const cumulative = (net, rate) => (net * bp(rate) + 5000n) / 10000n;
  const clean = (s) => s.replace(/[\x00-\x1f\x7f]/g, ' ').trim();
  function basis(q) {
    const rows = [], allocation = [];
    wasm.reset();
    for (const [index, g] of q.groups.entries()) {
      if (g.option) continue;
      for (const r of g.rows) {
        if (r.option) continue;
        const net = wasm.add(scaled(r.q, 3), scaled(r.price, 2), scaled(r.disc, 2), 0n, 0);
        check(
          net >= 0n && r.name.trim(),
          'Vérifiez les lignes du devis avant de préparer une situation.',
        );
        rows.push({
          group: String(index + 1),
          title: clean(g.name) || 'Tranche ' + (index + 1),
          name: clean(r.name),
          net: String(net),
        });
        if (q.deductions?.length) allocation.push({row: rows.at(-1), tax: France.tax(q,r)});
      }
    }
    if (q.deductions?.length) SalesBook.allocate(q, allocation);
    checkBasis(rows);
    return rows;
  }
  function checkBasis(rows) {
    check(
      Array.isArray(rows) && rows.length && rows.length <= 1500,
      'Le marché doit comporter de 1 à 1 500 lignes hors options.',
    );
    let last = null;
    for (const r of rows) {
      shape(r, 'group title name net');
      check(
        num(r.group, 100n) > 0n && text(r.title, 140, 1) && text(r.name, 220, 1),
        'Désignation de poste ou de tranche incorrecte.',
      );
      if (last)
        check(
          Number(last.group) < Number(r.group) ||
            (last.group === r.group && last.title === r.title),
          'Ordre de tranche incohérent.',
        );
      last = r;
    }
    const total = sum(rows, (r) => num(r.net));
    check(total > 0n && total <= max, 'Vérifiez le montant du marché.');
  }
  const create = () => ({ sources: new Set(), studies: new Map() });
  const fresh = (base) => ({
    rates: base.map(() => '0'),
    extras: [],
    prorata: '0',
    credit: '0',
    advance: '0',
    paid: '0',
    direct: '0',
    recipient: '',
  });
  function calculate(base, previous, values) {
    shape(values, 'rates extras prorata credit advance paid direct recipient');
    const { rates, extras } = values;
    check(
      Array.isArray(rates) && rates.length === base.length,
      'Le nombre de postes ne correspond pas au marché.',
    );
    check(
      Array.isArray(extras) &&
        extras.length <= 100 &&
        extras.length >= (previous?.extras.length || 0),
      'Conservez les avenants déjà reportés. Limite de 100 avenants.',
    );
    const line = (net, rate, before = '0') => {
      check(
        bp(rate) >= bp(before),
        'L’avancement ne peut pas être inférieur au dernier report validé.',
      );
      const current = cumulative(net, rate),
        prior = cumulative(net, before);
      return { net, rate, before, current, prior, difference: current - prior };
    };
    const amounts = base.map((r, i) => line(num(r.net), rates[i], previous?.rates[i]));
    const additions = extras.map((x, i) => {
      shape(x, 'name net rate');
      const old = previous?.extras[i];
      check(
        text(x.name, 100, 1) && x.name.trim() === x.name && num(x.net) > 0n,
        'Nommez chaque avenant et précisez son montant HT positif.',
      );
      check(
        !old || (old.name === x.name && old.net === x.net),
        'Un avenant déjà reporté conserve son libellé et son montant.',
      );
      return line(num(x.net), x.rate, old?.rate);
    });
    const all = [...amounts, ...additions];
    const market = sum(amounts, (r) => r.net),
      extra = sum(additions, (r) => r.net);
    check(market + extra <= max, 'Le marché et les avenants dépassent la limite de calcul.');
    const current = sum(all, (r) => r.current),
      prior = sum(all, (r) => r.prior);
    const prorata = -cumulative(current, values.prorata);
    const credit = -num(values.credit),
      advance = -num(values.advance),
      paid = -num(values.paid);
    const balance = current + prorata + credit + advance + paid;
    const direct = num(values.direct);
    check(
      text(values.recipient, 120) && (!direct || values.recipient.trim()),
      'Précisez le bénéficiaire du paiement direct.',
    );
    check(
      direct === 0n || direct <= balance,
      'La part du sous-traitant dépasse le solde de la simulation.',
    );
    const holder = balance - direct;
    return {
      amounts,
      additions,
      market,
      extra,
      current,
      prior,
      delta: current - prior,
      prorata,
      advance,
      credit,
      paid,
      balance,
      direct,
      holder,
      complete: all.every((r) => r.rate === '10000'),
    };
  }
  function apply(state, event, rows) {
    const d = event.data;
    check(event.op === 'progressStudy' && isDate(event.date), 'Opération de situation incorrecte.');
    shape(d, 'source kind base values');
    check(
      ['draft', 'carry'].includes(d.kind) && rows.some((q) => q.ref === d.source),
      'Vérifiez le devis et le type de situation.',
    );
    let study = state.studies.get(d.source);
    if (!study) {
      checkBasis(d.base);
      study = { source: d.source, base: d.base, history: [], prior: null, pending: null };
    } else check(d.base === null, 'La base initiale de l’étude ne peut pas changer.');
    const amounts = calculate(study.base, study.prior, d.values);
    const previous = study.history.at(-1);
    check(
      !previous || event.date >= previous.date,
      'Date antérieure à la dernière version de la situation.',
    );
    if (d.kind === 'carry') {
      check(amounts.delta > 0n, 'Aucun avancement supplémentaire à reporter.');
      study.prior = d.values;
      study.pending = null;
    } else study.pending = d.values;
    study.history.push({
      ref: event.ref,
      date: event.date,
      kind: d.kind,
      values: d.values,
      current: amounts.current,
      delta: amounts.delta,
      balance: amounts.balance,
    });
    state.studies.set(d.source, study);
    state.sources.add(d.source);
    return state;
  }
  function spread(base, values, group, rate) {
    bp(rate);
    values.rates = values.rates.map((old, i) => (!group || base[i].group === group ? rate : old));
    if (!group) values.extras = values.extras.map((e) => ({ ...e, rate }));
  }
  function issued(ledger, ref) {
    const papers = [...ledger.papers.values()].filter(
      (p) => p.quote.ref === ref && ['invoice', 'progress', 'credit'].includes(p.kind),
    );
    return { count: papers.length, ht: sum(papers, (p) => (p.kind === 'credit' ? -p.ht : p.ht)) };
  }

  let session;
  const action = (act, label, key = '', pic = '', cls = 'btn') =>
    btn(act, label, pic, cls, 'data-key="' + esc(key) + '"');
  const field = (id, label, value, attrs = 'inputmode="decimal" maxlength="17"') =>
    '<label>' +
    esc(label) +
    '<input id="pr' +
    id +
    '" value="' +
    esc(value) +
    '" ' +
    attrs +
    '></label>';
  const asMoney = (value) => Supply.eur(BigInt(value));
  function decimal(value, percentage = false) {
    const n = scaled(value.trim(), 2);
    check(
      n >= 0n && (!percentage || n <= 10000n),
      percentage
        ? 'Indiquez un pourcentage entre 0 et 100 avec deux décimales au maximum.'
        : 'Vérifiez les montants HT positifs ou nuls, avec deux décimales au maximum.',
    );
    return String(n);
  }
  const input = (key, pct = false) => decimal($('pr' + key).value, pct);
  const primary = (act, label, key = '') => action(act, label, key, 'ok', 'btn primary');
  const card = (title, body, tools = '') =>
    '<section class="hubCard"><div class="hubCardHead"><h3>' +
    esc(title) +
    '</h3><div class="hubTools">' +
    tools +
    '</div></div>' +
    body +
    '</section>';
  const rateControl = (rate, name) =>
    '<label>Cumul (%)<input class="prRate" inputmode="decimal" maxlength="6" aria-label="Avancement de ' +
    esc(name) +
    '" value="' +
    asMoney(rate) +
    '"></label>';
  const outputs =
    '<div><small>Période</small><output class="prDelta"></output></div><div><small>Cumul HT</small><output class="prCurrent"></output></div>';
  function rowsHTML(base, before, values) {
    let html = '';
    for (const [i, r] of base.entries()) {
      if (base[i - 1]?.group !== r.group) {
        html +=
          '<div class="prGroup"><h4>' +
          esc(r.group + ' · ' + r.title) +
          '</h4><div class="hubTools">' +
          field('Group' + r.group, 'Tranche (%)', '') +
          action('prSpread', 'Appliquer', r.group, 'ok') +
          '</div></div>';
      }
      html +=
        '<div class="prLine"><div><b>' +
        esc(r.name) +
        '</b><small>' +
        monetary(BigInt(r.net)) +
        ' HT · Report ' +
        asMoney(before?.rates[i] || '0') +
        ' %</small></div>' +
        rateControl(values.rates[i], r.name) +
        outputs +
        '</div>';
    }
    return html;
  }
  function extraHTML(x, prior) {
    const disabled = prior ? 'disabled' : '';
    return (
      '<div class="prExtra"><div class="prPair"><label>Objet de l’avenant<input class="prExtraName" maxlength="100" value="' +
      esc(x.name) +
      '" ' +
      disabled +
      '></label>' +
      '<label>Montant HT (€)<input class="prExtraNet" maxlength="17" inputmode="decimal" value="' +
      asMoney(x.net) +
      '" ' +
      disabled +
      '></label></div>' +
      rateControl(x.rate, x.name || 'l’avenant') +
      outputs +
      (prior
        ? '<small>Report ' + asMoney(prior.rate) + ' %</small>'
        : btn('prRemove', 'Retirer', 'trash', 'hubLink')) +
      '</div>'
    );
  }
  function read() {
    const extras = [...$('prExtras').querySelectorAll('.prExtra')].map((row) => ({
      name: row.querySelector('.prExtraName').value.trim(),
      net: decimal(row.querySelector('.prExtraNet').value),
      rate: decimal(row.querySelector('.prRate').value, true),
    }));
    return {
      rates: [...$('prLines').querySelectorAll('.prRate')].map((el) => decimal(el.value, true)),
      extras,
      prorata: input('Prorata', true),
      credit: input('Credit'),
      advance: input('Advance'),
      paid: input('Paid'),
      direct: input('Direct'),
      recipient: $('prRecipient').value.trim(),
    };
  }
  function summary(r) {
    const pair = (title, value) =>
      '<div><dt>' + esc(title) + '</dt><dd>' + monetary(value) + '</dd></div>';
    return (
      '<h3>' +
      (r.complete ? 'Décompte définitif simulé' : 'Décompte provisoire') +
      '</h3><dl>' +
      pair('Marché initial', r.market) +
      pair('Avenants', r.extra) +
      pair('Report précédent', r.prior) +
      pair('Travaux de la période', r.delta) +
      pair('Cumul exécuté HT', r.current) +
      pair('Compte prorata', r.prorata) +
      pair('Avoirs', r.credit) +
      pair('Acomptes', r.advance) +
      pair('Autres versements', r.paid) +
      pair('Solde simulé', r.balance) +
      pair('Part directe au sous-traitant', r.direct) +
      pair('Part du titulaire', r.holder) +
      '</dl>' +
      (r.balance < 0n
        ? '<p class="prWarn">Les déductions dépassent les travaux exécutés. Vérifiez les montants cumulés.</p>'
        : '')
    );
  }
  function refresh() {
    const save = $('prActions').querySelector('[data-act=prSave]'),
      carry = $('prActions').querySelector('[data-act=prCarry]');
    const rows = [...$('prEditor').querySelectorAll('.prLine,.prExtra')];
    try {
      const data = read(),
        r = calculate(session.base, session.prior, data);
      const lines = [...r.amounts, ...r.additions];
      rows.forEach((row, i) => {
        row.querySelector('.prDelta').textContent = monetary(lines[i].difference);
        row.querySelector('.prCurrent').textContent = monetary(lines[i].current);
      });
      $('prSummary').innerHTML = summary(r);
      $('prError').textContent = '';
      save.disabled = false;
      carry.disabled = !r.delta;
      if (!r.delta)
        $('prError').textContent = 'Le report nécessite une progression supplémentaire.';
    } catch (e) {
      save.disabled = carry.disabled = true;
      $('prError').textContent = e.message;
      $('prSummary').innerHTML = '';
      for (const row of rows)
        row.querySelectorAll('output').forEach((out) => (out.textContent = '—'));
    }
  }
  function open(ref) {
    const q = docs.find((q) => q.ref === ref);
    check(q, 'Devis introuvable.');
    const study = Sales.supply().progress.studies.get(ref);
    const base = study?.base || basis(q),
      prior = study?.prior || null;
    const values = study?.pending || prior || fresh(base);
    let divergence = false;
    if (study)
      try {
        divergence = JSON.stringify(base) !== JSON.stringify(basis(q));
      } catch {
        divergence = true;
      }
    session = { ref, base, prior, study };
    const ledger = issued(Sales.snapshot(), ref);
    const tools =
      action('hubQuote', 'Devis ' + ref, ref, 'file') +
      (Sales.ops().sites.some((s) => s.ref === ref)
        ? action('siteOpen', 'Chantier', ref, 'helmet')
        : '');
    const history = study
      ? [...study.history]
          .reverse()
          .map(
            (v) =>
              '<div class="prHistory">' +
              action('prView', v.ref, v.ref, '', 'hubLink') +
              '<span>' +
              dateText(v.date) +
              ' · ' +
              (v.kind === 'carry' ? 'Report validé' : 'Brouillon') +
              '</span>' +
              '<span>Période <b>' +
              monetary(v.delta) +
              '</b></span><span>Solde <b>' +
              monetary(v.balance) +
              '</b></span></div>',
          )
          .join('')
      : '<p class="hubEmpty">Enregistrez une première version pour conserver vos hypothèses.</p>';
    const adjustments =
      field('Prorata', 'Compte prorata (%)', asMoney(values.prorata)) +
      field('Credit', 'Avoirs HT (€)', asMoney(values.credit)) +
      field('Advance', 'Acomptes HT (€)', asMoney(values.advance)) +
      field('Paid', 'Autres versements HT (€)', asMoney(values.paid)) +
      field('Direct', 'Paiement direct HT (€)', asMoney(values.direct)) +
      field('Recipient', 'Sous-traitant bénéficiaire', values.recipient, 'maxlength="120"');
    closePanel();
    Sales.openArea('sites', 'Préparation des situations');
    $('sales').innerHTML =
      '<div class="hubWrap prWrap"><div class="hubHeading"><div><h2>Situations et décompte</h2><p>' +
      esc(q.title + ' · ' + q.client) +
      '</p></div><div class="hubTools">' +
      tools +
      '</div></div>' +
      '<div class="prNotice"><b>Étude interne HT · aucune facture émise.</b> Le journal des ventes reste inchangé. TVA, recouvrement et retenues hors simulation. Saisissez les déductions cumulées sur une même base HT, sans doublons.' +
      '<p>Journal en lecture seule · ' +
      ledger.count +
      ' facture(s), situation(s) et avoir(s) · ' +
      monetary(ledger.ht) +
      ' HT. Ces montants ne sont pas déduits automatiquement.</p></div>' +
      (divergence
        ? '<p class="prWarn">Le devis a évolué. Cette étude conserve la base initiale. Dupliquez le devis pour démarrer une étude sur les nouvelles lignes.</p>'
        : '') +
      '<div class="prLayout"><div id="prEditor">' +
      card(
        'Travaux hors options',
        '<p class="prHint">Les pourcentages sont cumulés, sur montants nets après remises. Le taux global remplace tous les taux, avenants inclus.</p><div id="prLines">' +
          rowsHTML(base, prior, values) +
          '</div>',
        field('Global', 'Global (%)', '') + action('prSpread', 'Appliquer', '', 'ok'),
      ) +
      card(
        'Avenants HT',
        '<p class="prHint">Les montants des compléments sont saisis nets et indépendamment des remises du devis.</p><div id="prExtras">' +
          values.extras.map((x, i) => extraHTML(x, prior?.extras[i])).join('') +
          '</div>',
        btn('prExtra', 'Ajouter', 'plus', 'btn'),
      ) +
      card(
        'Déductions et répartition',
        '<p class="prHint">Le compte prorata est retranché du cumul exécuté, avenants inclus. La part directe et celle du titulaire se partagent le solde restant.</p><div class="prAdjust">' +
          adjustments +
          '</div>',
      ) +
      '</div><section class="hubCard prAside"><div id="prSummary" aria-live="polite"></div><p id="prError" role="status"></p>' +
      '<div class="hubTools" id="prActions">' +
      btn('prSave', 'Enregistrer le brouillon', 'edit', 'btn') +
      primary('prCarry', 'Valider le report') +
      '</div>' +
      '<p class="prHelp">Le brouillon reste modifiable. Valider le report fixe le cumul de référence pour la prochaine situation simulée.</p></section></div>' +
      card('Historique de l’étude', history) +
      '</div>';
    $('prEditor').oninput = refresh;
    refresh();
    $('sales').focus({ preventScroll: true });
  }

  function applyRate(key) {
    const value = decimal($('pr' + (key ? 'Group' + key : 'Global')).value, true);
    const { base } = session;
    const fields = [...$('prLines').querySelectorAll('.prRate')];
    const extras = [...$('prExtras').querySelectorAll('.prRate')];
    const values = {
      rates: fields.map((el) => el.value),
      extras: extras.map((el) => ({ rate: el.value })),
    };
    spread(base, values, key, value);
    fields.forEach((el, i) => {
      if (!key || base[i].group === key) el.value = asMoney(values.rates[i]);
    });
    if (!key) extras.forEach((el, i) => (el.value = asMoney(values.extras[i].rate)));
    refresh();
  }
  function save(kind) {
    const values = read();
    const { ref, study, base } = session;
    check(Sales.supply().progress.studies.get(ref) === study, 'Rouvrez l’étude mise à jour.');
    Sales.postSupply({
      op: 'progressStudy',
      ref: Supply.next('ET'),
      date: day(),
      data: { source: ref, kind, base: study ? null : base, values },
    });
    open(ref);
    tell(kind === 'draft' ? 'Version provisoire conservée.' : 'Report validé dans la simulation.');
  }
  function review(ref) {
    const { study, base } = session,
      index = study.history.findIndex((x) => x.ref === ref),
      v = study.history[index];
    const previous = study.history
      .slice(0, index)
      .reverse()
      .find((e) => e.kind === 'carry');
    const r = calculate(base, previous?.values, v.values);
    const lines = [...base, ...v.values.extras];
    const rows = [...r.amounts, ...r.additions]
      .map(
        (x, i) =>
          '<tr><td>' +
          esc(lines[i].name) +
          '</td><td>' +
          asMoney(x.rate) +
          ' %</td><td>' +
          monetary(x.current) +
          '</td></tr>',
      )
      .join('');
    show(
      'Situation ' + ref,
      '<div class="prRead"><p>' +
        dateText(v.date) +
        ' · Étude interne HT · ' +
        (v.kind === 'carry' ? 'Report validé' : 'Brouillon') +
        '</p>' +
        '<div class="hubScroll"><table class="hubTable"><thead><tr><th>Poste</th><th>Taux</th><th>Cumul</th></tr></thead><tbody>' +
        rows +
        '</tbody></table></div>' +
        summary(r) +
        (r.direct ? '<p>Paiement direct · ' + esc(v.values.recipient) + '</p>' : '') +
        '</div>',
    );
  }
  function handle(k, el) {
    const key = el?.dataset.key;
    try {
      switch (k) {
        case 'progressStudy':
          open(key || doc.ref);
          break;
        case 'prSpread':
          applyRate(key);
          break;
        case 'prExtra':
          check($('prExtras').children.length < 100, 'Limite de 100 avenants.');
          $('prExtras').insertAdjacentHTML(
            'beforeend',
            extraHTML({ name: '', net: '0', rate: '0' }),
          );
          $('prExtras').lastElementChild.querySelector('.prExtraName').focus();
          refresh();
          break;
        case 'prRemove':
          el.closest('.prExtra').remove();
          refresh();
          break;
        case 'prSave':
          save('draft');
          break;
        case 'prCarry': {
          const values = read();
          const r = calculate(session.base, session.prior, values);
          show(
            'Valider le report de travaux',
            '<p>Cette simulation retiendra <b>' +
              monetary(r.current) +
              ' HT</b> de travaux cumulés, dont ' +
              monetary(r.delta) +
              ' de progression. Une fois reportés, les taux ne pourront plus diminuer et les montants des avenants seront figés.</p><p>Aucune pièce de vente ni écriture de règlement ne sera créée.</p>',
            'prConfirm',
            'Valider le report',
          );
          break;
        }
        case 'prConfirm':
          save('carry');
          break;
        case 'prView':
          review(key);
          break;
        default:
          return false;
      }
    } catch (e) {
      if (modal.open) closePanel();
      if ($('prError')) $('prError').textContent = e.message;
      else tell(e.message);
    }
    return true;
  }
  return { create, apply, basis, fresh, calculate, spread, issued, handle };
})();
