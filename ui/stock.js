'use strict';
// STK-001 à 006. Cette vue n'enregistre aucun solde séparé du journal des achats.
const StockUI = (() => {
  const { check, isDate } = SalesBook;
  const labels = {
    in: 'Entrée manuelle',
    out: 'Sortie simple',
    transfer: 'Transfert',
    consume: 'Consommation chantier',
    count: 'Inventaire',
    freight: 'Frais de chantier',
    receive: 'Réception',
    return: 'Retour fournisseur',
  };
  const ops = ['in', 'out', 'transfer', 'consume', 'count', 'freight'];
  const tabs = { items: 'Disponibilités', needs: 'À commander', journal: 'Mouvements' };
  const columns = {
    items: [
      'Article',
      'Disponible',
      'En commande',
      'Cible',
      'Coût unitaire HT',
      'Valeur HT',
      'Actions',
    ],
    needs: [
      'Article',
      'Fournisseur',
      'Manquant',
      'Conditionnement',
      'Quantité proposée',
      'Coût estimé HT',
      'Actions',
    ],
    journal: ['Référence', 'Opération', 'Article', 'Variation', 'Solde', 'Montant HT', 'Suivi'],
  };
  let location = '',
    tab = 'items',
    term = '',
    opFilter = '',
    editRef = '';
  const material = (b) => [...b.items.values()].filter((i) => i.kind === 'material');
  const getSite = (ref) => Sales.ops().sites.find((s) => s.ref === ref);
  const title = (ref) =>
    ref ? (docs.find((q) => q.ref === ref)?.title || 'Chantier') + ' · ' + ref : 'Dépôt central';
  const active = (ref) => !ref || getSite(ref)?.status === 'active';
  const options = (pairs, choice) =>
    pairs
      .map(
        ([value, name]) =>
          '<option value="' +
          esc(value) +
          '"' +
          (choice === value ? ' selected' : '') +
          '>' +
          esc(name) +
          '</option>',
      )
      .join('');
  const locations = (all = false, includeDepot = true) => [
    ...(includeDepot ? [['', title('')]] : []),
    ...Sales.ops()
      .sites.filter((s) => all || s.status === 'active')
      .map((s) => [s.ref, title(s.ref) + (s.status === 'done' ? ' · Terminé' : '')]),
  ];
  const clean = (s) => s.trim().normalize('NFD').replace(/\p{M}/gu, '').toLowerCase();
  const contains = (...values) => clean(values.join(' ')).includes(clean(term));
  const qty = (n) => (n < 0n ? '−' : '') + Supply.qty(n < 0n ? -n : n);
  const difference = (n) => (n > 0n ? '+' : '') + qty(n);
  const packs = (i) => BigInt(i.pack);
  const packText = (i, q) => {
    const factor = packs(i),
      n = q / factor,
      rest = q % factor;
    if (factor === 1000n && (!i.packName || i.packName === i.unit)) return '';
    return (
      '<small>' +
      n +
      ' × ' +
      esc(i.packName || 'lot') +
      ' de ' +
      qty(factor) +
      (rest ? ' + ' + qty(rest) + ' ' + esc(i.unit) : '') +
      '</small>'
    );
  };
  const eventKey = (code, site) => 'data-key="' + esc(code) + '" data-site="' + esc(site) + '"';
  const button = (k, label, key, site = location, pic = '', cls = 'hubLink', extra = '') =>
    btn(k, label, pic, cls, eventKey(key, site) + ' ' + extra);
  const itemName = (i) =>
    '<b>' +
    esc(i.name) +
    '</b><small>' +
    esc([i.code, i.family].filter(Boolean).join(' · ')) +
    '</small>';
  const moveButton = (code, site, op, label, pic = '', cls = 'btn') =>
    button('stockMove', label, code, site, pic, cls, 'data-op="' + op + '"');
  const empty = (text, action = '') =>
    '<div class="hubEmpty"><p>' + esc(text) + '</p>' + action + '</div>';
  const table = (headers, rows, description) =>
    '<div class="hubScroll" role="region" aria-label="' +
    esc(description) +
    '" tabindex="0"><table class="hubTable stockTable"><thead><tr>' +
    headers.map((h) => '<th scope="col">' + esc(h) + '</th>').join('') +
    '</tr></thead><tbody>' +
    rows +
    '</tbody></table></div>';
  const cells = (xs) =>
    xs.map((x, col) => '<td data-caption="' + esc(columns[tab][col]) + '">' + x + '</td>').join('');
  const orderButton = (code, site) => button('buyRestock', 'Commander', code, site, 'plus', 'btn');
  const costSource = (b, code, ref) => {
    if (ref && b.balance(code, ref).avg > 0n) return 'PMP chantier';
    if (b.balance(code, '').avg > 0n) return 'PMP dépôt';
    return 'Prix fiche';
  };
  function materials(b) {
    return material(b).map((i) => ({
      i,
      ...b.balance(i.code, location),
      need: b.recommend(i.code, location),
    }));
  }
  function matches(b, i) {
    return contains(i.code, i.name, i.family, i.vendor, b.vendors.get(i.vendor)?.name || '');
  }
  function inventoryList(b, rows) {
    const open = active(location);
    return table(
      columns.items,
      rows
        .map(({ i, qty: q, value, target, onOrder, need }) => {
          const unit = esc(i.unit),
            price = b.cost(i.code, location);
          return (
            '<tr data-code="' +
            esc(i.code) +
            '">' +
            cells([
              button('stockHistory', i.name, i.code, location, '', 'stockTitle') +
                '<small>' +
                esc([i.code, i.family].filter(Boolean).join(' · ')) +
                '</small>',
              '<strong class="stockQuantity">' + qty(q) + ' ' + unit + '</strong>' + packText(i, q),
              onOrder ? qty(onOrder) + ' ' + unit : '—',
              (open
                ? button(
                    'stockTarget',
                    qty(target) + ' ' + i.unit,
                    i.code,
                    location,
                    'edit',
                    'stockTarget',
                    'aria-label="Modifier la cible de ' + esc(i.code) + '"',
                  )
                : qty(target) + ' ' + unit) +
                (need
                  ? '<small class="stockMissing">Manque ' + qty(need) + ' ' + unit + '</small>'
                  : ''),
              monetary(price) + '<small>' + costSource(b, i.code, location) + '</small>',
              '<b>' + monetary(value) + '</b>',
              '<div class="stockActions">' +
                (open
                  ? moveButton(i.code, location, q > 0n ? 'out' : 'in', 'Mouvement') +
                    (need ? orderButton(i.code, location) : '')
                  : button('stockHistory', 'Historique', i.code)) +
                '</div>',
            ]) +
            '</tr>'
          );
        })
        .join(''),
      'Disponibilités des articles',
    );
  }
  function reorder(b, rows) {
    return table(
      columns.needs,
      rows
        .map(({ i, need }) => {
          const factor = packs(i);
          let cost, cartons, order;
          try {
            cartons = Supply.packs(need, factor);
            order = cartons * factor;
            cost = monetary(Supply.line(order, BigInt(i.price)));
          } catch {
            cost = 'Quantité à réduire';
          }
          return (
            '<tr data-code="' +
            esc(i.code) +
            '">' +
            cells([
              itemName(i),
              esc(b.vendors.get(i.vendor)?.name || 'À choisir'),
              '<b>' + qty(need) + ' ' + esc(i.unit) + '</b>',
              (cartons ? cartons + ' × ' : '') +
                esc(i.packName || 'lot') +
                ' de ' +
                qty(factor) +
                ' ' +
                esc(i.unit),
              order ? '<b>' + qty(order) + ' ' + esc(i.unit) + '</b>' : '—',
              cost,
              active(location) ? orderButton(i.code, location) : 'Terminé',
            ]) +
            '</tr>'
          );
        })
        .join(''),
      'Besoins par conditionnement',
    );
  }

  // Les frais ne génèrent aucun mouvement physique. Ils apparaissent à leur rang
  // de saisie dans le journal du chantier pour pouvoir être corrigés.
  function journal(b) {
    const byRef = new Map();
    for (const m of b.moves) {
      if (m.site !== location && !(m.op === 'consume' && m.to === location)) continue;
      if (!byRef.has(m.ref)) byRef.set(m.ref, []);
      byRef.get(m.ref).push(m);
    }
    const rows = [];
    for (const e of [...b.log].reverse()) {
      if (b.voided.has(e.ref) || (opFilter && opFilter !== e.op)) continue;
      const records =
        e.op === 'freight' && e.site === location
          ? [{ ...e, amount: BigInt(e.amount) }]
          : byRef.get(e.ref) || [];
      for (const m of records) {
        const i = b.items.get(m.code),
          order = m.order && b.orders.get(m.order);
        const destination =
          e.op === 'transfer' || (e.op === 'consume' && e.site !== e.to)
            ? title(e.site) + ' → ' + title(e.to)
            : title(m.site);
        if (
          !contains(
            e.ref,
            e.document,
            m.order,
            i?.name,
            m.code,
            i?.family,
            m.note,
            destination,
            order?.vendor,
            b.vendors.get(order?.vendor)?.name,
            labels[e.op],
          )
        )
          continue;
        const editable = ops.includes(e.op) && active(e.site) && active(e.to);
        const actions = editable
          ? (e.op === 'consume' ? button('stockReassign', 'Réaffecter', e.ref) : '') +
            button('stockVoid', 'Annuler', e.ref, location, '', 'stockCancel')
          : m.order
            ? button('buyOpen', m.order, m.order)
            : '—';
        const physical = i && m.site === location;
        rows.push(
          '<tr data-ref="' +
            esc(e.ref) +
            '">' +
            cells([
              '<b>' + esc(e.ref) + '</b><small>' + dateText(e.date) + '</small>',
              esc(labels[e.op] || 'Mouvement') + '<small>' + esc(destination) + '</small>',
              (i ? itemName(i) : '<b>Frais</b>') +
                (m.note ? '<small>' + esc(m.note) + '</small>' : ''),
              physical
                ? '<b class="' +
                  (m.delta < 0n ? 'stockMinus' : 'stockPlus') +
                  '">' +
                  difference(m.delta) +
                  ' ' +
                  esc(i.unit) +
                  '</b>'
                : i
                  ? 'Imputé · ' + qty(-m.delta) + ' ' + esc(i.unit)
                  : '—',
              physical ? qty(m.after) + ' ' + esc(i.unit) : '—',
              monetary(m.amount) +
                (m.variance ? '<small>Écart bon − stock ' + monetary(m.variance) + '</small>' : ''),
              '<div class="stockActions">' + actions + '</div>',
            ]) +
            '</tr>',
        );
      }
    }
    return rows.length
      ? table(columns.journal, rows.join(''), 'Mouvements actifs, du plus récent au plus ancien')
      : empty('Aucun mouvement actif pour cette sélection.');
  }
  function refresh() {
    const b = Sales.supply(),
      rows = materials(b),
      visible = rows.filter(({ i, need }) => matches(b, i) && (tab !== 'needs' || need > 0n));
    let body;
    if (tab === 'journal') body = journal(b);
    else if (!rows.length)
      body = empty(
        'Créez un article de type fourniture pour suivre son stock.',
        btn('itemNew', 'Créer un article', 'plus', 'btn'),
      );
    else if (!visible.length)
      body = empty(
        term
          ? 'Aucun article trouvé. Modifiez la recherche.'
          : 'Aucun manque sur ce site. Les commandes en cours sont déjà déduites.',
      );
    else body = tab === 'needs' ? reorder(b, visible) : inventoryList(b, visible);
    $('stockRows').innerHTML = body;
    $('stockInfo').textContent =
      tab === 'journal'
        ? 'Mouvements actifs par ordre de saisie décroissant. Les frais et imputations sans mouvement local laissent le stock inchangé.'
        : tab === 'needs'
          ? 'La proposition couvre la cible après déduction des disponibilités et des reliquats de ce site. Les quantités sont arrondies au conditionnement supérieur.'
          : visible.length +
            ' article' +
            (visible.length === 1 ? '' : 's') +
            ' · PMP = prix moyen pondéré. En l’absence de stock local, le coût indicatif reprend le PMP du dépôt, puis le prix de fiche.';
  }
  function render(ref = '', view = 'items', query = '') {
    closePanel();
    location = ref;
    tab = view;
    term = query;
    opFilter = '';
    const b = Sales.supply(),
      rows = materials(b),
      open = active(location);
    const needs = rows.filter((r) => r.need > 0n).length;
    const metric = (pic, label, value) =>
      '<div>' + icon(pic) + '<span>' + label + '<b>' + value + '</b></span></div>';
    const activeSites = locations(false, false).length;
    const header =
      '<div class="hubHeading"><div><h2>Stocks et mouvements</h2><p>Suivez les quantités et les coûts par emplacement.</p></div><div class="hubTools">' +
      (location
        ? button('siteOpen', 'Voir le chantier', location, location, 'helmet', 'btn')
        : '') +
      (open && rows.length
        ? btn('stockInventory', 'Inventaire', 'book', 'btn') +
          moveButton('', location, 'in', 'Nouveau mouvement', 'plus', 'btn primary')
        : !open
          ? ''
          : btn('itemNew', 'Créer un article', 'plus', 'btn primary')) +
      '</div></div>';
    const summary =
      '<section class="hubCard stockSummary" aria-label="Situation du stock"><label>Emplacement<select id="stockSite">' +
      options(locations(true), location) +
      '</select></label>' +
      metric(
        'layers',
        'Articles en stock',
        rows.filter((r) => r.qty > 0n).length + ' / ' + rows.length,
      ) +
      metric('wallet', 'Valeur du stock HT', monetary(rows.reduce((n, r) => n + r.value, 0n))) +
      metric('alert', 'À commander', needs) +
      '</section>';
    const tabsHtml = Object.entries(tabs)
      .map(([v, name]) =>
        button(
          'stockTab',
          name + (v === 'needs' ? ' (' + needs + ')' : ''),
          v,
          location,
          '',
          'stockTab',
          'aria-pressed="' + (v === tab) + '"',
        ),
      )
      .join('');
    const shortcuts = open
      ? '<div class="stockShortcuts">' +
        (rows.length && activeSites
          ? moveButton('', location, 'transfer', 'Transférer', 'arrowLink', 'stockQuick') +
            moveButton('', location, 'consume', 'Consommer', 'helmet', 'stockQuick')
          : '') +
        (activeSites
          ? moveButton('', location, 'freight', 'Ajouter des frais', 'wallet', 'stockQuick')
          : '') +
        btn('supplies', 'Catalogue', 'book', 'stockQuick') +
        '</div>'
      : '<p class="stockReadOnly">Chantier terminé. Rouvrez sa fiche pour modifier les stocks.</p>';
    Sales.openArea('stock', 'Stocks');
    $('sales').innerHTML =
      '<div class="hubWrap stockPage">' +
      header +
      summary +
      '<section class="hubCard"><div class="stockTabs">' +
      tabsHtml +
      '</div><div class="stockFilters">' +
      '<input id="stockSearch" type="search" aria-label="Filtrer les articles ou mouvements" placeholder="Référence, article, fournisseur…" value="' +
      esc(term) +
      '">' +
      (view === 'journal'
        ? '<select id="stockFilter" aria-label="Type de mouvement">' +
          options([['', 'Toutes les opérations'], ...Object.entries(labels)], '') +
          '</select>'
        : '') +
      shortcuts +
      '</div><div id="stockRows"></div><p id="stockInfo" role="status"></p></section></div>';
    $('stockSite').onchange = (e) => render(e.target.value, tab, term);
    $('stockSearch').oninput = (e) => {
      term = e.target.value;
      refresh();
    };
    if ($('stockFilter'))
      $('stockFilter').onchange = (e) => {
        opFilter = e.target.value;
        refresh();
      };
    refresh();
  }
  function ask(title, body, act, caption) {
    show(title, body + '<p class="error" id="stockError" role="alert"></p>', act, caption);
    modal.className = 'stockDialog';
  }
  const field = (id, label, value = '', attrs = 'inputmode="decimal" maxlength="17"') =>
    '<label>' +
    esc(label) +
    '<input id="' +
    id +
    '" value="' +
    esc(value) +
    '" ' +
    attrs +
    '></label>';
  const note = (label = 'Note facultative') => field('stockNote', label, '', 'maxlength="140"');
  function editTarget(code, site) {
    const b = Sales.supply(),
      i = b.items.get(code);
    check(active(site) && i, 'Vérifiez l’article et le chantier.');
    ask(
      'Cible de stock',
      '<p>' +
        esc(i.name) +
        ' · ' +
        esc(title(site)) +
        '</p>' +
        field('stockTargetQty', 'Cible en ' + i.unit, qty(b.balance(code, site).target)) +
        '<p class="stockHint">La cible est propre à cet emplacement. Une valeur nulle désactive les propositions de commande.</p>',
      'stockTargetSave',
      'Enregistrer',
    );
    modal.querySelector('[data-act=stockTargetSave]').dataset.key = code;
    $('stockTargetQty').select();
  }
  function saveTarget(code) {
    const b = Sales.supply(),
      i = b.items.get(code);
    const q = scaled($('stockTargetQty').value, 3);
    check(q >= 0n, 'Saisissez une cible positive ou nulle, avec trois décimales au maximum.');
    check(active(location) && i, 'Vérifiez le chantier et l’article.');
    const ref = Supply.next('CIB'),
      date = day();
    Sales.postSupply(
      location
        ? { op: 'target', ref, date, site: location, code, qty: String(q) }
        : { ...i, ref, date, target: String(q) },
    );
    finish(location, 'Cible enregistrée.');
  }
  function finish(ref, msg, view = tab) {
    const here = !!$('stockRows') && ref === location;
    render(ref, here || view === 'journal' ? view : 'items', here ? term : '');
    tell(msg);
  }
  function previewResult(fn) {
    const output = $('stockPreview');
    $('stockError').textContent = '';
    try {
      output.textContent = fn();
      output.classList.remove('invalid');
    } catch (e) {
      output.textContent = e.message;
      output.classList.add('invalid');
    }
  }

  function budgetAfter(ref, amount) {
    const { cost, budget } = Sites.summary(getSite(ref), Sales.ops().slots);
    return (
      ' Après imputation, ' +
      monetary(cost + amount) +
      ' engagés sur ' +
      monetary(budget) +
      ' prévus.'
    );
  }

  function draftMove() {
    const b = Sales.supply(),
      op = $('stockOp').value,
      site = $('stockFrom').value,
      date = $('stockDate').value;
    const event = { op, ref: Supply.next('MV'), date, site, note: $('stockNote').value.trim() };
    check(isDate(date), 'Vérifiez la date de saisie.');
    check(active(site), 'Rouvrez le chantier avant de modifier son stock.');
    if (op === 'freight') {
      check(site, 'Choisissez le chantier auquel imputer les frais.');
      const amount = scaled($('stockAmount').value, 2);
      check(amount > 0n, 'Indiquez les frais HT avec deux décimales au maximum.');
      return {
        event: { ...event, amount: String(amount) },
        text:
          monetary(amount) +
          ' à imputer à ' +
          title(site) +
          '. Aucune variation de stock.' +
          budgetAfter(site, amount),
      };
    }
    const code = $('stockCode').value,
      i = b.items.get(code);
    check(i?.kind === 'material', 'Sélectionnez un article physique dans le catalogue.');
    event.code = code;
    const balance = b.balance(code, site),
      price = op === 'in' ? scaled($('stockPrice').value, 2) : b.cost(code, site);
    if (op === 'in') {
      check(price > 0n, 'Indiquez un prix unitaire HT positif avec deux décimales au maximum.');
      event.price = String(price);
    }
    const mode = $('stockMode').value;
    let q, requested;
    if (mode === 'amount') {
      requested = scaled($('stockAmount').value, 2);
      check(
        requested > 0n && price > 0n,
        'Indiquez le montant HT de la consommation et vérifiez le coût unitaire.',
      );
      q = Supply.byAmount(requested, price);
    } else {
      q = scaled($('stockQty').value, mode === 'base' ? 3 : 0);
      if (mode !== 'base') {
        check(q >= 0n, 'Saisissez un nombre entier de conditionnements.');
        const units = mode === 'double' ? scaled($('stockFactor').value, 0) : 1n;
        check(units > 0n, 'Indiquez un nombre entier positif de conditionnements par colis.');
        q *= packs(i) * units;
      }
    }
    check(
      q > 0n || (q === 0n && op === 'count'),
      op === 'count'
        ? 'Indiquez le comptage réel, zéro compris.'
        : 'Indiquez une quantité positive avec trois décimales au maximum.',
    );
    check(q <= 9007199254740991n, 'Réduisez la quantité saisie.');
    event.qty = String(q);
    const delta = op === 'in' ? q : op === 'count' ? q - balance.qty : -q;
    if (op === 'transfer' || op === 'consume') {
      const to = $('stockTo').value;
      check(active(to), 'Vérifiez le chantier de destination.');
      check(op !== 'transfer' || site !== to, 'La destination doit différer du stock de départ.');
      check(op !== 'consume' || to, 'Sélectionnez le chantier qui consomme ces fournitures.');
      event.to = to;
    }
    check(
      balance.qty + delta >= 0n,
      'Stock insuffisant. Il reste ' + qty(balance.qty) + ' ' + i.unit + ' à cet emplacement.',
    );
    if (op === 'count')
      check(delta !== 0n, 'La quantité comptée est identique au stock théorique.');
    // Même calcul au centime que le journal, y compris si le PMP affiché est arrondi.
    const incoming = delta > 0n ? Supply.line(delta, price) : 0n;
    const value = wasm.stock_change(balance.qty, balance.value, delta, incoming);
    check(value >= 0n, 'Quantité ou valeur du stock hors limites.');
    const amount = delta > 0n ? incoming : balance.value - value;
    const detail =
      op === 'count' ? 'Écart de ' + difference(delta) + ' ' + i.unit : qty(q) + ' ' + i.unit;
    const valuation =
      op === 'consume'
        ? 'Coût chantier HT'
        : op === 'transfer'
          ? 'Valeur transférée HT'
          : 'Valeur HT';
    const end =
      op === 'transfer'
        ? ' · Arrivée après transfert ' + qty(b.balance(code, event.to).qty + q) + ' ' + i.unit
        : '';
    const adjust =
      mode === 'amount' && amount !== requested
        ? ' · Écart d’arrondi ' + monetary(amount - requested)
        : '';
    return {
      event,
      text:
        detail +
        ' · ' +
        valuation +
        ' ' +
        monetary(amount) +
        adjust +
        '. Solde après saisie ' +
        qty(balance.qty + delta) +
        ' ' +
        i.unit +
        end +
        '.' +
        (op === 'consume' ? budgetAfter(event.to, amount) : ''),
    };
  }

  function move(code, site, op) {
    const b = Sales.supply(),
      items = material(b),
      sites = locations(false, false);
    check(active(site), 'Rouvrez la fiche du chantier pour modifier le stock.');
    if (!items.length && op !== 'freight')
      return tell('Créez un article de type fourniture depuis le catalogue.');
    const allowed = ops.filter(
      (k) =>
        (items.length || k === 'freight') &&
        (sites.length || !['transfer', 'consume', 'freight'].includes(k)),
    );
    if (!allowed.includes(op)) return tell('Ouvrez un chantier pour ce mouvement.');
    ask(
      'Mouvement de stock',
      '<div class="fields" id="stockFields">' +
        '<label>Opération<select id="stockOp">' +
        options(
          allowed.map((k) => [k, labels[k]]),
          op,
        ) +
        '</select></label>' +
        field('stockDate', 'Date', day(), 'type="date"') +
        '<label class="full" id="stockItemField">Article<select id="stockCode">' +
        options(
          items.map((i) => [i.code, i.code + ' · ' + i.name]),
          code,
        ) +
        '</select></label>' +
        '<label id="stockFromField"><span id="stockFromText"></span><select id="stockFrom"></select></label>' +
        '<label id="stockToField"><span id="stockToText"></span><select id="stockTo"></select></label>' +
        '<p class="full stockBasis" id="stockBasis"></p>' +
        '<label class="full" id="stockModeField">Saisie<select id="stockMode"></select></label>' +
        '<label id="stockQtyField"><span id="stockQtyText">Quantité</span><input id="stockQty" maxlength="17" inputmode="decimal"></label>' +
        field(
          'stockFactor',
          'Conditionnements par colis',
          '',
          'inputmode="numeric" maxlength="10"',
        ) +
        field('stockAmount', 'Montant HT (€)') +
        field('stockPrice', 'Prix par unité de base HT (€)') +
        note() +
        '<div class="full" role="status" id="stockPreview"></div></div>',
      'stockSave',
      'Enregistrer',
    );
    $('stockNote').parentElement.className = 'full';
    function update(key) {
      const op = $('stockOp').value,
        freight = op === 'freight',
        dest = op === 'transfer' || op === 'consume',
        i = b.items.get($('stockCode').value);
      if (key === 'init' || key === 'stockOp') {
        const source = key === 'init' ? site : $('stockFrom').value;
        $('stockFrom').innerHTML = options(locations(false, !freight), source);
        $('stockFromField').classList.toggle('full', !dest);
        $('stockFromText').textContent = freight
          ? 'Chantier à imputer'
          : op === 'in'
            ? 'Emplacement de réception'
            : op === 'count'
              ? 'Emplacement à compter'
              : 'Stock de départ';
        $('stockToField').hidden = !dest;
        $('stockToText').textContent =
          op === 'consume' ? 'Chantier à imputer' : 'Stock de destination';
        $('stockItemField').hidden = $('stockBasis').hidden = $('stockModeField').hidden = freight;
        $('stockPrice').parentElement.hidden = op !== 'in';
        $('stockAmount').value = '';
      }
      const ref = $('stockFrom').value;
      if (dest && ['init', 'stockOp', 'stockFrom'].includes(key)) {
        const choices = op === 'transfer' ? locations().filter(([tag]) => tag !== ref) : sites;
        $('stockTo').innerHTML = options(
          choices,
          op === 'consume' && key !== 'stockFrom' ? ref : $('stockTo').value,
        );
      }
      if (!freight && i) {
        if (['init', 'stockOp', 'stockCode'].includes(key)) {
          const modes = [['base', 'Unités de base · ' + i.unit]];
          if (packs(i) !== 1000n || (i.packName && i.packName !== i.unit)) {
            modes.push([
              'pack',
              (i.packName || 'Conditionnement') + ' · ' + qty(packs(i)) + ' ' + i.unit,
            ]);
            if (op === 'in') modes.push(['double', 'Colis de plusieurs conditionnements']);
          }
          if (op === 'consume') modes.push(['amount', 'Montant HT de la consommation']);
          $('stockMode').innerHTML = options(modes, 'base');
          $('stockQty').value = '';
          $('stockFactor').value = '';
          $('stockPrice').value = Supply.eur(BigInt(i.price));
          $('stockAmount').value = '';
        }
        const { qty: q } = b.balance(i.code, ref),
          price = b.cost(i.code, ref);
        $('stockBasis').textContent =
          'Disponible · ' +
          qty(q) +
          ' ' +
          i.unit +
          '   /   ' +
          costSource(b, i.code, ref) +
          ' · ' +
          monetary(price) +
          ' HT par ' +
          i.unit;
      }
      const mode = $('stockMode').value;
      if (key === 'stockMode') {
        $('stockQty').value = '';
        $('stockAmount').value = '';
      }
      $('stockQtyField').hidden = freight || mode === 'amount';
      $('stockAmount').parentElement.hidden = !freight && mode !== 'amount';
      $('stockFactor').parentElement.hidden = freight || mode !== 'double';
      $('stockQtyText').textContent =
        mode === 'double'
          ? 'Nombre de colis'
          : mode === 'pack'
            ? 'Nombre de conditionnements'
            : (op === 'count' ? 'Quantité comptée' : 'Quantité') + ' (' + (i?.unit || '') + ')';
      previewResult(() => draftMove().text);
    }
    $('stockFields').oninput = (e) => update(e.target.id);
    update('init');
    $('stockOp').focus();
  }

  function inventory() {
    const b = Sales.supply(),
      rows = materials(b).filter(({ i }) => matches(b, i));
    check(active(location), 'Rouvrez le chantier pour saisir l’inventaire.');
    check(rows.length, 'Aucun article à compter. Effacez le filtre ou créez un article.');
    ask(
      'Inventaire · ' + title(location),
      '<p>Seules les quantités renseignées sont corrigées. Saisissez zéro si le stock est vide.</p><div class="fields stockBatch">' +
        field('stockDate', 'Date de comptage', day(), 'type="date"') +
        note('Motif de l’écart (facultatif)') +
        '</div>' +
        '<div id="stockCounts">' +
        rows
          .map(
            ({ i, qty: q }, index) =>
              '<label class="stockCount"><span>' +
              itemName(i) +
              '</span><span>Théorique<br><b>' +
              qty(q) +
              ' ' +
              esc(i.unit) +
              '</b></span><span>Compté<input inputmode="decimal" maxlength="17" id="stockCount' +
              index +
              '" aria-label="Comptage de ' +
              esc(i.code) +
              '" data-code="' +
              esc(i.code) +
              '"></span><span id="stockGap' +
              index +
              '">—</span></label>',
          )
          .join('') +
        '</div><p id="stockPreview" role="status"></p>',
      'stockBatchSave',
      'Valider les écarts',
    );
    modal.querySelector('.content').oninput = () =>
      previewResult(() => {
        const count = batch().length;
        return count + ' correction' + (count === 1 ? '' : 's') + ' à enregistrer ensemble.';
      });
    $('stockCount0').focus();
  }
  function batch() {
    const b = Sales.supply(),
      events = [],
      date = $('stockDate').value,
      note = $('stockNote').value.trim();
    const refs = new Set(b.log.map((e) => e.ref));
    let invalid = false,
      seq = 1;
    for (const [index, input] of [...$('stockCounts').querySelectorAll('input')].entries()) {
      const code = input.dataset.code,
        q = scaled(input.value, 3),
        gap = $('stockGap' + index),
        empty = !input.value.trim();
      input.setAttribute('aria-invalid', String(!empty && q < 0n));
      if (empty || q < 0n) {
        gap.textContent = empty ? '—' : 'À corriger';
        invalid ||= !empty;
        continue;
      }
      const delta = q - b.balance(code, location).qty;
      gap.textContent = difference(delta);
      if (delta === 0n) continue;
      let ref;
      do {
        ref = 'INV-' + String(seq++).padStart(3, '0');
      } while (refs.has(ref));
      events.push({ op: 'count', ref, date, code, site: location, qty: String(q), note });
    }
    check(active(location) && isDate(date), 'Vérifiez la date et l’emplacement.');
    check(!invalid, 'Corrigez les quantités. Utilisez trois décimales au maximum.');
    check(
      events.length,
      'Aucun écart. Renseignez une quantité différente du stock théorique ou fermez cette fenêtre.',
    );
    return events;
  }

  function correct(ref, replace) {
    const b = Sales.supply(),
      e = b.log.find((x) => x.ref === ref);
    check(
      e && ops.includes(e.op) && !b.voided.has(ref) && active(e.site) && active(e.to),
      'Mouvement indisponible ou chantier fermé.',
    );
    editRef = ref;
    const sites = locations(false, false).filter(([site]) => site !== e.to);
    if (replace)
      check(
        e.op === 'consume' && sites.length,
        'Ouvrez un autre chantier pour réaffecter la consommation.',
      );
    const desc = e.code
      ? qty(BigInt(e.qty)) + ' ' + b.items.get(e.code).unit + ' · ' + e.code
      : monetary(BigInt(e.amount));
    ask(
      replace ? 'Réaffecter la consommation' : 'Annuler le mouvement',
      '<p><b>' +
        esc(ref) +
        ' · ' +
        esc(labels[e.op]) +
        '</b><br>' +
        esc(desc) +
        ' · ' +
        esc(title(e.site)) +
        (e.to ? ' → ' + esc(title(e.to)) : '') +
        '</p>' +
        (replace
          ? '<p>Le stock de départ reste le même. L’ancien coût est retiré et recalculé au prix moyen du nouveau mouvement.</p><label>Nouveau chantier<select id="stockTo">' +
            options(sites, '') +
            '</select></label>'
          : '<p>La saisie sera neutralisée et les mouvements suivants seront recalculés. L’annulation reste tracée dans le dossier.</p>') +
        note('Motif obligatoire'),
      replace ? 'stockReplace' : 'stockConfirmVoid',
      replace ? 'Réaffecter' : 'Confirmer l’annulation',
    );
    if (!replace) modal.querySelector('[data-act=stockConfirmVoid]').classList.add('stockDanger');
    $('stockNote').focus();
  }
  function applyCorrection(replace) {
    const b = Sales.supply(),
      e = b.log.find((x) => x.ref === editRef),
      note = $('stockNote').value.trim();
    check(
      e && active(e.site) && active(e.to) && !b.voided.has(editRef),
      'Le mouvement est introuvable ou son chantier est fermé.',
    );
    check(note, 'Indiquez le motif de cette correction.');
    const date = day() > e.date ? day() : e.date;
    const cancel = { op: 'void', ref: Supply.next('ANN'), source: e.ref, date, note };
    if (replace) {
      const to = $('stockTo').value;
      check(
        e.op === 'consume' && to !== e.to && active(to) && to,
        'Choisissez un autre chantier ouvert.',
      );
      Sales.postSupply([cancel, { ...e, ref: Supply.next('MV'), date, to }]);
      finish(to, 'Consommation réaffectée.', 'journal');
    } else {
      Sales.postSupply(cancel);
      finish(location, 'Mouvement annulé.', 'journal');
    }
  }
  function handle(k, el) {
    if (!k?.startsWith('stock')) return false;
    const { key = '', site = '', op = 'in' } = el?.dataset || {};
    try {
      switch (k) {
        case 'stock':
          render(key);
          break;
        case 'stockTab':
          render(location, key, term);
          break;
        case 'stockHistory':
          render(site, 'journal', key);
          break;
        case 'stockTarget':
          editTarget(key, site);
          break;
        case 'stockTargetSave':
          saveTarget(key);
          break;
        case 'stockMove':
          move(key, site, op);
          break;
        case 'stockSave': {
          const { event } = draftMove();
          Sales.postSupply(event);
          if (event.op === 'freight') term = '';
          finish(
            event.site,
            'Mouvement enregistré · ' + event.ref,
            event.op === 'freight' ? 'journal' : tab,
          );
          break;
        }
        case 'stockInventory':
          inventory();
          break;
        case 'stockBatchSave': {
          const events = batch();
          Sales.postSupply(events);
          finish(
            location,
            'Inventaire enregistré · ' +
              events.length +
              (events.length === 1 ? ' écart.' : ' écarts.'),
          );
          break;
        }
        case 'stockVoid':
        case 'stockReassign':
          correct(key, k === 'stockReassign');
          break;
        case 'stockReplace':
        case 'stockConfirmVoid':
          applyCorrection(k === 'stockReplace');
          break;
        default:
          return false;
      }
    } catch (error) {
      if (modal.open && $('stockError')) $('stockError').textContent = error.message;
      else tell(error.message);
    }
    return true;
  }
  return { handle, render };
})();
