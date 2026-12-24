'use strict';
// CHA-001, CHA-003 et CHA-004. Une fiche par devis, coûts HT en centimes.
// Le prix de vente et le budget initial sont figés, les coûts constatés recalculés.
const Sites = (() => {
  const { check, isDate, sum } = SalesBook;
  const limit = 9007199254740991n;
  const amount = (s) =>
    typeof s === 'string' && /^(?:0|[1-9]\d{0,15})$/.test(s) && BigInt(s) <= limit;
  const label = (v, max) =>
    typeof v === 'string' && v.trim() && v.length <= max && !/[\x00-\x1f\x7f]/.test(v);
  const shape = (item, keys) =>
    item &&
    typeof item === 'object' &&
    !Array.isArray(item) &&
    Object.keys(item).length === keys.length &&
    keys.every((k) => Object.hasOwn(item, k));

  function expenseCost(e) {
    check(shape(e, ['date', 'label', 'qty', 'unit', 'price']), 'Ligne de consommation incomplète.');
    check(isDate(e.date), 'Indiquez une date de consommation valide.');
    check(label(e.label, 120) && label(e.unit, 20), 'Indiquez une désignation et une unité.');
    check(
      amount(e.qty) && e.qty !== '0',
      'Saisissez une quantité positive avec trois décimales au maximum.',
    );
    check(
      amount(e.price) && e.price !== '0',
      'Saisissez un prix unitaire HT positif avec deux décimales au maximum.',
    );
    const total = wasm.cost_line(BigInt(e.qty), BigInt(e.price), 0n, 0n, 0);
    check(
      total > 0n,
      'Vérifiez la quantité et le prix. Le coût doit atteindre au moins un centime sans dépasser la limite de calcul.',
    );
    return total;
  }

  // Arrondi au centime par intervention confirmée, jamais sur le cumul hebdomadaire.
  const labourCost = (slot) => wasm.labour_cost(slot.minutes, BigInt(slot.rate));
  const confirmed = (site, slots) => slots.filter((s) => s.ref === site.ref && s.done);
  function summary(site, slots) {
    const cost =
      sum(site.expenses, expenseCost) +
      sum(confirmed(site, slots), labourCost) +
      sum(Sales.supply().costs.get(site.ref) || [], (x) => x.amount);
    return { cost, budget: BigInt(site.budget), sold: BigInt(site.sold) };
  }

  function basis(q) {
    if (!q?.client.trim() || !q.business.trim()) return null;
    const value = Hub.quote(q);
    return value?.ht > 0n ? value : null;
  }

  function validate(sites, quotes) {
    check(Array.isArray(sites) && sites.length <= quotes.length, 'Liste des chantiers invalide.');
    const remaining = new Map(quotes.map((q) => [q.ref, q]));
    for (const site of sites) {
      check(
        shape(site, ['ref', 'budget', 'sold', 'start', 'status', 'expenses']),
        'Fiche chantier invalide.',
      );
      const q = remaining.get(site.ref);
      check(q && remaining.delete(site.ref), 'Devis du chantier absent ou déjà utilisé.');
      const source = basis(q);
      check(
        source && amount(site.sold) && BigInt(site.sold) === source.ht,
        'Le montant HT du chantier doit correspondre au devis.',
      );
      check(
        amount(site.budget) &&
          (source.cost == null ? BigInt(site.budget) > 0n : BigInt(site.budget) === source.cost),
        'Vérifiez le budget du chantier et les coûts du devis.',
      );
      check(isDate(site.start), 'Indiquez une date de début valide.');
      check(['active', 'done'].includes(site.status), 'État du chantier inconnu.');
      check(Array.isArray(site.expenses), 'Consommations du chantier manquantes.');
      site.expenses.forEach(expenseCost);
    }
  }

  const fixed = (n, places) => {
    const x = String(n).padStart(places + 1, '0');
    return x.slice(0, -places) + ',' + x.slice(-places);
  };
  const quantity = (n) => fixed(n, 3).replace(/,?0+$/, '');
  const duration = (m) =>
    Math.floor(m / 60) + ' h' + (m % 60 ? ' ' + String(m % 60).padStart(2, '0') : '');
  const compare = (a, b) => (a > b ? 1 : a < b ? -1 : 0);
  const searchKey = (s) => s.trim().normalize('NFD').replace(/\p{M}/gu, '').toLowerCase();
  const locate = (ref) => Sales.ops().sites.find((s) => s.ref === ref);
  const quoteOf = (ref) => docs.find((q) => q.ref === ref);
  const action = (act, title, key = '', pic = '', cls = 'btn') =>
    btn(act, title, pic, cls, 'data-key="' + esc(key) + '"');
  const quoteLink = (q) => action('hubQuote', q.ref, q.ref, 'file', 'siteLink');
  const stateTag = (site) =>
    site.status === 'done'
      ? '<span class="siteTag closed">Terminé</span>'
      : '<span class="siteTag">En cours</span>';
  const marked = (n, negative = n < 0n) =>
    '<strong class="' + (negative ? 'siteOver' : '') + '">' + monetary(n) + '</strong>';

  function gapText(cost, budget) {
    const delta = cost - budget;
    if (!delta) return 'Budget atteint';
    const abs = delta < 0n ? -delta : delta;
    const pct = budget ? fixed((abs * 1000n + budget / 2n) / budget, 1).replace(/,0$/, '') : '';
    return (
      (delta > 0n ? 'Dépassement de ' : 'Disponible · ') +
      monetary(abs) +
      (pct ? ' (' + pct + ' %)' : '')
    );
  }
  function meter(cost, budget) {
    const percent = cost >= budget ? (cost ? 100 : 0) : Number((cost * 100n) / budget);
    return (
      '<progress class="siteMeter' +
      (cost > budget ? ' siteAlert' : '') +
      '" max="100" value="' +
      percent +
      '" aria-label="Part du budget consommée" aria-valuetext="' +
      esc(gapText(cost, budget)) +
      '"></progress>'
    );
  }

  function overview(site, slots) {
    const q = quoteOf(site.ref);
    const { budget, cost, sold } = summary(site, slots);
    const { billed, paid, due } = Hub.financial(site.ref);
    return { site, q, budget, cost, sold, billed, paid, due, margin: billed - cost };
  }

  function list() {
    const { sites, slots } = Sales.ops();
    const rows = sites.map((s) => overview(s, slots));
    $('sales').innerHTML =
      '<div class="sitePage" id="siteList"><div class="siteBar"><h2>Mes chantiers</h2>' +
      action('siteNew', 'Créer un chantier', '', 'plus', 'btn primary') +
      '</div>' +
      (rows.length
        ? '<div class="siteCard"><div class="siteFilters"><label>' +
          icon('search') +
          '<input id="siteSearch" type="search" aria-label="Rechercher un chantier, un client, un lieu ou un devis" placeholder="Chantier, client, lieu, devis"></label>' +
          '<select id="siteFilter" aria-label="Filtrer les chantiers"><option value="all">Tous les chantiers</option><option value="active">En cours</option><option value="done">Terminés</option><option value="over">Hors budget</option></select>' +
          '<select id="siteSort" aria-label="Trier les chantiers"><option value="start">Début récent</option><option value="margin">Marge la plus élevée</option><option value="cost">Coût le plus élevé</option></select></div>' +
          '<div id="siteResults"></div><p class="siteNote" id="siteCount" role="status"></p></div>'
        : '<div class="siteCard siteBlank">' +
          icon('layers') +
          '<h3>Votre premier suivi de chantier</h3><p>Choisissez un devis pour reprendre le budget de l’étude de prix. Ajoutez les achats et pointez les heures depuis le planning.</p>' +
          action('siteNew', 'Choisir un devis', '', 'file') +
          '</div>') +
      '</div>';
    if (!rows.length) return;
    function filter() {
      const term = searchKey($('siteSearch').value),
        status = $('siteFilter').value,
        order = $('siteSort').value;
      const visible = rows.filter(
        ({ q, site, cost, budget }) =>
          (status === 'all' || site.status === status || (status === 'over' && cost > budget)) &&
          searchKey([q.title, q.client, q.site, q.ref].join(' ')).includes(term),
      );
      visible.sort((a, b) =>
        order === 'start' ? compare(b.site.start, a.site.start) : compare(b[order], a[order]),
      );
      $('siteResults').innerHTML = visible.length
        ? '<div class="siteLine siteHead" aria-hidden="true"><span>Chantier et client</span><span>État</span><span>Coûts / budget HT</span><span>Facturé HT</span><span>Marge facturée</span></div>' +
          visible
            .map(
              ({ q, site, cost, budget, billed, margin }) =>
                '<div class="siteLine"><div>' +
                action('siteOpen', q.title, site.ref, '', 'siteLink') +
                '<small>' +
                esc([q.client, q.site, q.ref].filter(Boolean).join(' · ')) +
                '</small></div><div>' +
                stateTag(site) +
                '<small>Début le ' +
                dateText(site.start) +
                '</small></div><div><span class="siteCaption">Coûts / budget HT</span>' +
                marked(cost, cost > budget) +
                ' / ' +
                monetary(budget) +
                meter(cost, budget) +
                (cost > budget
                  ? '<small class="siteOver">' + gapText(cost, budget) + '</small>'
                  : '') +
                '</div><div><span class="siteCaption">Facturé HT</span>' +
                monetary(billed) +
                '</div><div><span class="siteCaption">Marge facturée</span>' +
                marked(margin) +
                '</div></div>',
            )
            .join('')
        : '<p class="siteBlank">Aucun chantier trouvé. Modifiez la recherche ou le filtre.</p>';
      $('siteCount').textContent =
        visible.length +
        ' sur ' +
        rows.length +
        ' · Marge facturée = facturé HT moins coûts saisis, y compris les heures pointées.';
    }
    $('siteSearch').oninput = $('siteFilter').onchange = $('siteSort').onchange = filter;
    filter();
  }

  // CHA-007. Aucun identifiant de poste n'est stocké dans une dépense.
  // Conserver exclusivement les couples exacts et uniques sur l'ensemble du devis.
  const pairKey = (name, unit) => JSON.stringify([name, unit]);
  function quoteItems(q) {
    const items = new Map();
    for (const group of q.groups || []) {
      if (group.option) continue;
      for (const row of group.rows) {
        if (row.option) continue;
        const { name, unit } = row;
        if (!label(name, 120) || name.trim() !== name || !label(unit, 20)) continue;
        const key = pairKey(name, unit);
        const planned = scaled(row.q, 3);
        items.set(key, items.has(key) || planned <= 0n ? null : { name, unit, planned });
      }
    }
    return items;
  }

  function quantityGap(qty, planned, unit) {
    const diff = qty - planned;
    if (!diff) return 'Écart nul';
    const abs = diff < 0n ? -diff : diff;
    const sign = diff < 0n ? '−' : '+';
    const tenths = (abs * 1000n + planned / 2n) / planned;
    const percent = tenths ? sign + fixed(tenths, 1).replace(/,0$/, '') : 'moins de 0,1';
    return 'Écart ' + sign + quantity(abs) + ' ' + unit + ' (' + percent + ' %)';
  }

  function groupExpenses(expenses, items = new Map()) {
    const groups = new Map();
    for (const e of expenses) {
      const key = pairKey(e.label.trim().toLowerCase(), e.unit.trim().toLowerCase());
      const line = groups.get(key) || { label: e.label, unit: e.unit, qty: 0n, cost: 0n };
      // Le récapitulatif historique ignore la casse. Ne jamais rapprocher un cumul
      // contenant plusieurs graphies d'une seule ligne du devis.
      if (line.label !== e.label || line.unit !== e.unit) line.mixed = true;
      line.qty += BigInt(e.qty);
      line.cost += expenseCost(e);
      groups.set(key, line);
    }
    return [...groups.values()].map((g) => {
      const match = !g.mixed && items.get(pairKey(g.label, g.unit));
      if (!match) return g;
      return { ...g, planned: match.planned, gap: quantityGap(g.qty, match.planned, g.unit) };
    });
  }

  function consumptions(site) {
    if (!site.expenses.length)
      return '<p class="siteBlank">Aucun achat saisi pour ce chantier.</p>';
    const totals = groupExpenses(site.expenses, quoteItems(quoteOf(site.ref)));
    const sorted = site.expenses
      .map((e, i) => ({ e, i }))
      .sort((a, b) => compare(b.e.date, a.e.date) || b.i - a.i);
    return (
      '<details class="siteGroups"><summary>Quantités et coûts par désignation (' +
      totals.length +
      ')</summary><p class="siteCompare">Comparaison indicative avec un seul poste du devis hors options, à désignation et unité identiques, majuscules comprises. Vérifiez la correspondance. L’écart compare la quantité consommée à la quantité prévue, sans tenir compte des prix.</p>' +
      totals
        .map(
          (g) =>
            '<div class="siteEntry"><div>' +
            esc(g.label) +
            (g.planned
              ? '<small>Prévu · ' +
                quantity(g.planned) +
                ' ' +
                esc(g.unit) +
                '</small><small class="' +
                (g.qty > g.planned ? 'siteOver' : '') +
                '">' +
                esc(g.gap) +
                '</small>'
              : '<small>Aucun poste unique correspondant</small>') +
            '</div><span>Consommé · ' +
            quantity(g.qty) +
            ' ' +
            esc(g.unit) +
            '</span>' +
            marked(g.cost) +
            '</div>',
        )
        .join('') +
      '</details>' +
      sorted
        .map(
          ({ e, i }) =>
            '<div class="siteEntry"><div><strong>' +
            esc(e.label) +
            '</strong><small>' +
            dateText(e.date) +
            '</small></div>' +
            '<span>' +
            quantity(e.qty) +
            ' ' +
            esc(e.unit) +
            ' × ' +
            monetary(BigInt(e.price)) +
            '</span>' +
            marked(expenseCost(e)) +
            (site.status === 'active'
              ? '<span class="siteActions">' +
                btn(
                  'siteEdit',
                  '',
                  'edit',
                  'mini',
                  'data-key="' +
                    i +
                    '" aria-label="Modifier la consommation ' +
                    esc(e.label) +
                    '" title="Modifier"',
                ) +
                btn(
                  'siteRemove',
                  '',
                  'trash',
                  'mini',
                  'data-key="' +
                    i +
                    '" aria-label="Supprimer la consommation ' +
                    esc(e.label) +
                    '" title="Supprimer"',
                ) +
                '</span>'
              : '') +
            '</div>',
        )
        .join('')
    );
  }

  function byTask(shifts) {
    const tasks = new Map();
    for (const slot of shifts) {
      const key = slot.task.trim();
      const info = tasks.get(key) || { minutes: 0, cost: 0n };
      info.minutes += slot.minutes;
      info.cost += labourCost(slot);
      tasks.set(key, info);
    }
    return tasks;
  }
  function detail(site) {
    const { slots } = Sales.ops();
    const { q, budget, cost, sold, billed, paid, due, margin } = overview(site, slots);
    const shifts = confirmed(site, slots).sort((a, b) => compare(b.date + b.time, a.date + a.time));
    const hours = shifts.reduce((m, s) => m + s.minutes, 0);
    const labour = sum(shifts, labourCost);
    const supplies = Sales.supply().costs.get(site.ref) || [];
    const book = Sales.snapshot();
    // Un devis remplacé laisse sa place : on facture toujours sa dernière version.
    let latest = q;
    while (book.successors?.has(latest.ref))
      latest = docs.find((d) => d.ref === book.successors.get(latest.ref));
    const chain = book.chains.get(latest.ref);
    const papers = [...book.papers.values()]
      .filter((i) => book.root(i.quote.ref) === site.ref)
      .reverse();
    const running = site.status === 'active';
    const extra = cost > budget ? ' siteOver' : '';
    $('sales').innerHTML =
      '<div class="sitePage" id="siteDetail">' +
      '<div class="siteBar">' +
      action('sites', 'Tous les chantiers', '', 'folder', 'siteLink') +
      action('siteToggle', running ? 'Terminer le chantier' : 'Rouvrir le chantier', site.ref) +
      '</div>' +
      '<div class="siteBar"><div><h2>' +
      esc(q.title) +
      '</h2><p class="siteMeta">' +
      esc([q.client, q.site, 'Début le ' + dateText(site.start)].filter(Boolean).join(' · ')) +
      '</p></div>' +
      stateTag(site) +
      '<div class="spacer"></div>' +
      quoteLink(q) +
      action('planning', 'Planning', site.ref, 'calendar') +
      action('fieldView', 'Journal terrain', site.ref, 'note') +
      action('reports', 'Clients du chantier', site.ref, 'users') +
      action('markets', 'Marché multi-devis', latest.ref, 'layers') +
      action('progressStudy', 'Situations', site.ref, 'chart') +
      (running ? action('siteAdd', 'Saisir une dépense', site.ref, 'plus', 'btn primary') : '') +
      '</div>' +
      '<div class="siteStats">' +
      '<div class="siteCard"><span>Coûts engagés HT</span><b id="siteCost" class="' +
      extra +
      '">' +
      monetary(cost) +
      '</b>' +
      meter(cost, budget) +
      '<small>Budget initial · ' +
      monetary(budget) +
      '</small><small id="siteGap" class="' +
      extra +
      '">' +
      gapText(cost, budget) +
      '</small></div>' +
      '<div class="siteCard"><span>Vente HT du devis</span><b>' +
      monetary(sold) +
      '</b><small>Marge prévue · ' +
      monetary(sold - budget) +
      '</small><small>Vente moins budget initial</small></div>' +
      '<div class="siteCard"><span>Facturé HT</span><b>' +
      monetary(billed) +
      '</b><small>Marge facturée · ' +
      marked(margin) +
      '</small><small>Facturé moins coûts saisis</small></div>' +
      '<div class="siteCard"><span>Reste à encaisser TTC</span><b>' +
      monetary(due) +
      '</b><small>Encaissé · ' +
      monetary(paid) +
      '</small><small>Selon le journal des règlements</small></div>' +
      '</div>' +
      SupplyUI.siteCard(site, supplies) +
      '<div class="siteColumns"><div class="siteCard"><div class="siteSub"><h3>Dépenses manuelles</h3>' +
      marked(cost - labour - sum(supplies, (x) => x.amount)) +
      ' HT</div>' +
      consumptions(site) +
      '</div>' +
      '<div class="siteCard"><div class="siteSub"><h3>Heures pointées · ' +
      duration(hours) +
      '</h3>' +
      marked(labour) +
      ' HT</div>' +
      (shifts.length
        ? '<details class="supTask"><summary>Répartition par tâche</summary>' +
          [...byTask(shifts)]
            .map(
              ([task, total]) =>
                '<div class="siteEntry"><strong>' +
                esc(task) +
                '</strong><span>' +
                duration(total.minutes) +
                '</span><b>' +
                monetary(total.cost) +
                '</b></div>',
            )
            .join('') +
          '</details>'
        : '') +
      (shifts.length
        ? shifts
            .map(
              (s) =>
                '<div class="siteEntry"><div><strong>' +
                esc(s.person) +
                '</strong><small>' +
                esc(s.task) +
                ' · ' +
                dateText(s.date) +
                '</small></div><span>' +
                duration(s.minutes) +
                ' × ' +
                monetary(BigInt(s.rate)) +
                '/h</span>' +
                marked(labourCost(s)) +
                '</div>',
            )
            .join('')
        : '<p class="siteBlank">Les heures prévues entrent dans le coût une fois pointées dans le planning.</p>') +
      (running
        ? '<div class="siteNote">' +
          action('planNew', 'Planifier une intervention', site.ref, 'plus', 'siteLink') +
          '</div>'
        : '') +
      '</div></div>' +
      '<div class="siteCard"><div class="siteSub"><h3>Factures et avoirs</h3>' +
      action(
        'transferIndex',
        chain?.final
          ? 'Voir la facture'
          : chain?.progress
            ? 'Situation suivante'
            : 'Transférer le devis',
        docs.indexOf(latest),
        'file',
      ) +
      '</div>' +
      (papers.length
        ? papers
            .map(
              (i) =>
                '<div class="siteEntry">' +
                action('invoiceRow', i.ref, i.ref, 'file', 'siteLink') +
                '<span>' +
                esc(i.label) +
                ' · ' +
                dateText(i.date) +
                '</span><strong>' +
                monetary(i.gross) +
                ' TTC</strong></div>',
            )
            .join('')
        : '<p class="siteBlank">Aucune pièce liée. Transférez le devis pour préparer la première facture.</p>') +
      '</div></div>';
  }

  let selected = '';
  function render(ref = '') {
    const site = ref && locate(ref);
    selected = site ? site.ref : '';
    Sales.openArea('sites', 'Chantiers');
    if (site) detail(site);
    else list();
    $('sales').scrollTop = 0;
  }

  function ask(title, body, act, caption) {
    show(title, body + '<p class="error" id="siteError" role="alert"></p>', act, caption);
    modal.className = 'siteDialog';
  }

  // Le chantier est une prévision interne. Il ne valide ni le contrat, ni le début effectif.
  function reviewStart() {
    const q = docs[+$('siteQuote').value];
    const c = q.france?.contract;
    const start = $('siteStart').value;
    const warnings = [];
    if (c && isDate(start)) {
      if (c.signed && start < c.signed) warnings.push('Le début précède la conclusion du contrat.');
      if (c.start && c.start !== start) warnings.push('La date diffère de celle du contrat.');
      if (!c.early && start <= Consumer.timeline(wasm, q.france).end)
        warnings.push('Vérifiez la demande expresse de début anticipé.');
      warnings.push(...Acceptance.issues(q, start).map((issue) => issue.text));
    }
    warnings.push(...France.review(q).errors);
    const points = [...new Set(warnings)];
    $('siteReview').innerHTML = points.length
      ? '<div class="notice">' +
        esc(points[0]) +
        (points.length > 1 ? ' Autres points à vérifier · ' + (points.length - 1) : '') +
        '<br>' +
        action('siteReview', 'Consulter le devis', '', 'file', 'siteLink') +
        '</div>'
      : '';
  }

  function setup(ref) {
    const used = new Set(Sales.ops().sites.map((s) => s.ref));
    if (used.has(ref)) return render(ref);
    const options = docs.map((q, i) => ({ q, i })).filter(({ q }) => !used.has(q.ref));
    if (!options.length) {
      show(
        'Créer un chantier',
        '<p>Tous les devis ont déjà un chantier. Créez un devis pour ouvrir un autre chantier.</p><p>' +
          action('new', 'Nouveau devis', '', 'plus') +
          '</p>',
      );
      return;
    }
    const choices = options
      .map(
        ({ q, i }) =>
          '<option value="' +
          i +
          '" ' +
          (q.ref === ref ? 'selected' : '') +
          '>' +
          esc(q.ref + ' · ' + q.title + ' · ' + q.client) +
          '</option>',
      )
      .join('');
    ask(
      'Créer un chantier',
      '<div class="fields"><label class="full">Devis de départ<select id="siteQuote">' +
        choices +
        '</select></label>' +
        '<label>Début du chantier<input id="siteStart" type="date" value="' +
        day() +
        '"></label>' +
        '<label>Budget de coûts HT (€)<input id="siteBudget" inputmode="decimal" maxlength="17"></label></div>' +
        '<p id="siteEstimate" role="status"></p><div id="siteReview" role="status"></div><label class="siteCheck"><input id="siteFreeze" type="checkbox">' +
        'J’ai vérifié le devis, son acceptation et les mentions France. La création fige ce devis et son budget. Pour les modifier, il faudra dupliquer le devis.</label>',
      'siteCreate',
      'Créer le chantier',
    );
    const refresh = () => {
      const q = docs[+$('siteQuote').value];
      const source = basis(q);
      const contract = q.france?.contract;
      $('siteStart').value =
        contract?.start || [day(), q.date, contract?.signed || ''].sort().at(-1);
      reviewStart();
      const auto = source?.cost != null;
      $('siteFreeze').checked = false;
      $('siteBudget').readOnly = auto;
      $('siteBudget').value = auto ? fixed(source.cost, 2) : '';
      $('siteEstimate').textContent = source
        ? 'Vente HT · ' +
          monetary(source.ht) +
          (auto
            ? ' · Budget repris de l’étude de prix, hors options.'
            : ' · Coûts incomplets. Saisissez votre budget HT hors options.')
        : '';
      $('siteError').textContent = source
        ? ''
        : 'Complétez le client, l’entreprise et les lignes du devis avec un total HT positif.';
      modal.querySelector('[data-act=siteCreate]').disabled = !source;
    };
    $('siteQuote').onchange = refresh;
    $('siteStart').onchange = reviewStart;
    refresh();
  }

  function save(site, message) {
    const { sites, slots } = Sales.ops();
    const updated = locate(site.ref)
      ? sites.map((s) => (s.ref === site.ref ? site : s))
      : [...sites, site];
    Sales.saveOps({ sites: updated, slots });
    closePanel();
    render(site.ref);
    tell(message);
  }

  function create() {
    const q = docs[+$('siteQuote').value];
    check(!locate(q.ref), 'Ce devis a déjà un chantier. Choisissez un autre devis.');
    const source = basis(q);
    check(source, 'Complétez le devis avant de créer le chantier.');
    const budget = source.cost ?? scaled($('siteBudget').value, 2);
    check(
      source.cost != null || budget > 0n,
      'Indiquez un budget HT positif avec deux décimales au maximum.',
    );
    check($('siteFreeze').checked, 'Confirmez la vérification du devis avant de le figer.');
    save(
      {
        ref: q.ref,
        budget: String(budget),
        sold: String(source.ht),
        start: $('siteStart').value,
        status: 'active',
        expenses: [],
      },
      'Chantier créé',
    );
  }

  function entry() {
    return {
      date: $('siteDate').value,
      label: $('siteLabel').value.trim(),
      unit: $('siteUnit').value.trim(),
      qty: String(scaled($('siteQty').value, 3)),
      price: String(scaled($('sitePrice').value, 2)),
    };
  }
  function expense(site, i) {
    const e = site.expenses[i];
    const items = [...quoteItems(quoteOf(site.ref)).values()].filter(Boolean);
    const picker = items.length
      ? '<label class="full">Reprendre un poste du devis (facultatif)<select id="siteFromQuote">' +
        '<option value="">Désignation et unité uniquement</option>' +
        items
          .map(
            (item, index) =>
              '<option value="' +
              index +
              '">' +
              esc(item.name + ' · ' + quantity(item.planned) + ' ' + item.unit) +
              '</option>',
          )
          .join('') +
        '</select><small>Postes uniques hors options. Saisissez la quantité consommée et le prix d’achat.</small></label>'
      : '';
    ask(
      e ? 'Modifier la dépense' : 'Saisir une dépense',
      '<div class="fields">' +
        picker +
        '<label class="full">Désignation<input id="siteLabel" maxlength="120" placeholder="Ex. Ciment" value="' +
        esc(e?.label || '') +
        '"></label>' +
        '<label>Quantité<input id="siteQty" inputmode="decimal" maxlength="17" value="' +
        (e ? quantity(e.qty) : '1') +
        '"></label>' +
        '<label>Unité<input id="siteUnit" maxlength="20" value="' +
        esc(e?.unit || 'u') +
        '"></label>' +
        '<label>Prix unitaire HT (€)<input id="sitePrice" inputmode="decimal" maxlength="17" value="' +
        (e ? fixed(e.price, 2) : '') +
        '"></label>' +
        '<label>Date<input id="siteDate" type="date" value="' +
        (e ? e.date : day()) +
        '"></label></div>' +
        '<p class="siteNote" id="sitePreview" role="status"></p>',
      'siteSave',
      e ? 'Enregistrer' : 'Ajouter la dépense',
    );
    modal.querySelector('[data-act=siteSave]').dataset.key = String(i);
    const preview = () => {
      let total;
      try {
        total = expenseCost(entry());
      } catch {
        total = null;
      }
      $('sitePreview').textContent = 'Montant HT · ' + monetary(total);
    };
    modal.querySelector('.fields').oninput = preview;
    if (items.length)
      $('siteFromQuote').onchange = (e) => {
        const item = items[e.target.value];
        if (!item) return;
        $('siteLabel').value = item.name;
        $('siteUnit').value = item.unit;
        e.target.value = '';
        preview();
        $('siteQty').focus();
      };
    preview();
    $('siteLabel').focus();
  }

  function changeExpense(site, index, op) {
    check(site?.status === 'active', 'Rouvrez le chantier avant de modifier les dépenses.');
    const expenses = site.expenses.slice();
    check(
      (index === -1 && ['siteAdd', 'siteSave'].includes(op)) || expenses[index],
      'Dépense introuvable. Rouvrez la fiche chantier.',
    );
    if (op === 'siteAdd' || op === 'siteEdit') return expense(site, index);
    if (op === 'siteRemove') {
      const e = expenses[index];
      ask(
        'Supprimer la dépense',
        '<p>' +
          esc(e.label) +
          ' · ' +
          dateText(e.date) +
          ' · ' +
          monetary(expenseCost(e)) +
          '</p><p>Cette dépense sera retirée du coût du chantier.</p>',
        'siteDelete',
        'Supprimer',
      );
      modal.querySelector('[data-act=siteDelete]').dataset.key = String(index);
      return;
    }
    if (op === 'siteDelete') expenses.splice(index, 1);
    else {
      const item = entry();
      expenseCost(item);
      expenses[index === -1 ? expenses.length : index] = item;
    }
    save({ ...site, expenses }, op === 'siteDelete' ? 'Dépense supprimée' : 'Dépense enregistrée');
  }

  function toggle(site, confirm) {
    const done = site.status === 'done';
    check(
      done || !Sales.ops().slots.some((s) => s.ref === site.ref && !s.done),
      'Pointez ou retirez les interventions en attente dans le planning avant de terminer le chantier.',
    );
    if (!confirm)
      return ask(
        done ? 'Rouvrir le chantier' : 'Terminer le chantier',
        '<p>' +
          esc(quoteOf(site.ref).title) +
          '</p><p>' +
          (done
            ? 'Vous pourrez à nouveau saisir des dépenses et planifier des interventions.'
            : 'Les dépenses et le planning seront gelés. Vous pourrez rouvrir le chantier. Les règlements et factures restent indépendants.') +
          '</p>',
        'siteConfirm',
        done ? 'Rouvrir' : 'Terminer',
      );
    save(
      { ...site, status: done ? 'active' : 'done' },
      done ? 'Chantier rouvert' : 'Chantier terminé',
    );
  }

  function handle(k, el) {
    const key = el?.dataset.key;
    try {
      switch (k) {
        case 'sites':
          render();
          break;
        case 'siteOpen':
          render(key);
          break;
        case 'siteNew':
          setup(key);
          break;
        case 'siteReview': {
          const q = docs[+$('siteQuote').value];
          useDoc(q);
          changeView(basis(q) ? 'france' : 'head');
          break;
        }
        case 'siteCreate':
          create();
          break;
        case 'siteToggle':
        case 'siteConfirm':
          toggle(locate(selected), k === 'siteConfirm');
          break;
        case 'siteAdd':
        case 'siteEdit':
        case 'siteSave':
        case 'siteRemove':
        case 'siteDelete':
          changeExpense(locate(selected), k === 'siteAdd' ? -1 : Number(key), k);
          break;
        default:
          return false;
      }
    } catch (e) {
      if ($('siteError')) $('siteError').textContent = e.message;
      else tell(e.message);
    }
    return true;
  }
  return { validate, render, handle, summary, byTask, groupExpenses, quoteItems, gapText };
})();
