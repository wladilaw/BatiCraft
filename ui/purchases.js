'use strict';
// ACH-001 à 005, AVA-001, 002, 004 et 007, REG-009, EXT-004.
// Commandes et engagements en HT. La seule mutation passe par le journal de Sales.
const Purchases = (() => {
  const { check, sum, isDate } = SalesBook;
  const book = () => Sales.supply();
  const values = (map) => [...map.values()];
  const type = (vendor) => (vendor.kind === 'subcontractor' ? 'service' : 'material');
  const sub = (order) => type(book().vendors.get(order.vendor)) === 'service';
  const vendorOf = (order) => order.supplier;
  const titleOf = (order) => vendorOf(order).name;
  const quote = (ref) => docs.find((q) => q.ref === ref);
  const active = (site) =>
    !site || Sales.ops().sites.some((s) => s.ref === site && s.status === 'active');
  const location = (ref) => (ref ? quote(ref)?.title || ref : 'Dépôt central');
  const destination = (site, service) => (service && !site ? 'Frais généraux' : location(site));
  const itemName = ({ code, name }) => code + ' · ' + name;
  const normalized = (value) =>
    String(value).normalize('NFD').replace(/\p{M}/gu, '').trim().toLowerCase();
  const tagged = (title, style = '') =>
    '<span class="hubTag ' + style + '">' + esc(title) + '</span>';
  const help = (value) => '<small>' + esc(value) + '</small>';
  const attributes = (key) => ' data-key="' + esc(key) + '"';
  const action = (act, label, key = '', glyph = '', cls = 'btn') =>
    btn(act, label, glyph, cls, attributes(key));
  const link = (act, label, key = '') => action(act, label, key, '', 'hubLink');
  const openOrder = (ref) => link('buyOpen', ref, ref);
  const option = (value, text, selected) =>
    '<option value="' +
    esc(value) +
    '"' +
    (selected === value ? ' selected' : '') +
    '>' +
    esc(text) +
    '</option>';
  const choices = (sites, selected, service = false, central = destination('', service)) =>
    option('', central, selected) +
    sites.map((s) => option(s.ref, location(s.ref) + ' · ' + s.ref, selected)).join('');
  const places = (selected, service) =>
    choices(
      Sales.ops().sites.filter((s) => s.status === 'active' || s.ref === selected),
      selected,
      service,
    );
  const input = (id, label, value = '', attrs = '') =>
    '<label>' +
    esc(label) +
    '<input id="' +
    id +
    '" maxlength="140" value="' +
    esc(value) +
    '" ' +
    attrs +
    '></label>';
  const numberInput = (cls, label, value) =>
    '<label>' +
    esc(label) +
    '<input inputmode="decimal" maxlength="17" class="' +
    cls +
    '" value="' +
    esc(value) +
    '"></label>';
  const dated = (id, label, date) => input(id, label, date, 'type="date" required');
  const table = (heads, lines) =>
    '<div class="hubScroll" role="region" aria-label="' +
    esc(heads[0]) +
    '" tabindex="0"><table class="hubTable"><thead><tr>' +
    heads.map((h) => '<th scope="col">' + esc(h) + '</th>').join('') +
    '</tr></thead><tbody>' +
    lines
      .map((row) => '<tr>' + row.map((cell) => '<td>' + cell + '</td>').join('') + '</tr>')
      .join('') +
    '</tbody></table></div>';
  const card = (title, body, tools = '') =>
    '<section class="hubCard"><div class="hubCardHead"><h3>' +
    esc(title) +
    '</h3><div class="hubTools">' +
    tools +
    '</div></div>' +
    body +
    '</section>';
  const empty = (text) => '<p class="hubEmpty">' + esc(text) + '</p>';
  const stats = (rows) =>
    '<dl class="buyStats">' +
    rows
      .map(([name, value]) => '<div><dt>' + esc(name) + '</dt><dd>' + esc(value) + '</dd></div>')
      .join('') +
    '</dl>';
  const later = (...dates) => dates.sort().at(-1);
  const quantity = (qty, unit) => Supply.qty(qty) + ' ' + unit;
  const money = (n) => '<strong>' + monetary(n) + '</strong>';
  const count = (order) => order.lines.length + ' ligne' + (order.lines.length > 1 ? 's' : '');
  const canEdit = (order) => !order.billed && !order.lines.some((l) => l.received > 0n);
  const hasOpen = (order) => !sub(order) && order.lines.some((l) => l.open > 0n);
  const limit = (order) => (sub(order) ? order.total : order.receivedTotal);
  const unbilled = (order) => limit(order) - order.billed;
  const commitments = (order) =>
    order.total -
    sum(
      order.lines,
      (l) =>
        Supply.line(BigInt(l.qty), BigInt(l.price)) -
        Supply.line(BigInt(l.qty) - l.returned, BigInt(l.price)),
    ) -
    order.billed;
  const status = (order) => {
    if (sub(order))
      return order.billed === order.total
        ? tagged('Facturée')
        : tagged(order.billed > 0n ? 'Facture partielle' : 'Engagée', 'soon');
    if (hasOpen(order))
      return order.lines.some((l) => l.received > 0n)
        ? tagged('Réception partielle', 'soon')
        : tagged('À recevoir', 'soon');
    return order.lines.some((l) => l.returned > 0n)
      ? tagged(order.receivedTotal > 0n ? 'Avec retour' : 'Retournée')
      : tagged('Reçue');
  };
  const detached = (key) => {
    const order = book().orders.get(key);
    check(order, 'Cette commande est introuvable. Actualisez la liste.');
    return order;
  };
  const eventsFor = (order) => book().log.filter((e) => e.order === order.ref);
  const deliveries = (order) =>
    eventsFor(order).filter((e) => e.op === 'receive' || e.op === 'return');
  const billsFor = (order) => values(book().bills).filter((b) => b.order === order.ref);
  const payments = (bill) => book().log.filter((e) => e.op === 'pay' && e.bill === bill.ref);
  const searchSites = (order, linked) => [
    ...new Set([
      ...order.lines.map((l) => l.site),
      ...linked
        .filter((e) => e.op === 'receive' || e.op === 'return')
        .flatMap((e) => e.lines.map((l) => l.site)),
    ]),
  ];
  const orderLabel = (order, sites, linked) =>
    [
      order.ref,
      order.vendor,
      titleOf(order),
      order.source,
      order.note,
      ...sites.flatMap((s) => [s, destination(s, sub(order)), quote(s)?.client]),
      ...order.lines.map((l) => itemName(l.article)),
      ...linked.flatMap((e) => [e.ref, e.document]),
    ].join(' ');
  function screen(key, title, desc, tools, body) {
    closePanel();
    Sales.openArea(key, title);
    $('sales').innerHTML =
      '<div class="hubWrap buyPage"><div class="hubHeading"><div><h2>' +
      esc(title) +
      '</h2><p>' +
      esc(desc) +
      '</p></div><div class="hubTools">' +
      tools +
      '</div></div>' +
      body +
      '</div>';
    $('sales').focus({ preventScroll: true });
  }
  function dialog(title, body, act, caption, wide = false) {
    show(
      title,
      '<div class="buyForm">' + body + '<p class="error" id="buyError" role="alert"></p></div>',
      act,
      caption,
      wide,
    );
    modal.className = 'buyDialog' + (wide ? ' buyWide' : '');
  }
  function list(site) {
    const orders = values(book().orders)
      .reverse()
      .sort((a, b) => b.date.localeCompare(a.date));
    const filters =
      '<div class="buyFilters"><label>' +
      icon('search') +
      '<input type="search" id="buySearch" placeholder="N° de commande, chantier, BL, article…" aria-label="Rechercher une commande"></label>' +
      '<select id="buyLocation" aria-label="Filtrer par destination"><option value="*">Toutes les destinations</option>' +
      choices(Sales.ops().sites, site, false, 'Dépôt ou frais généraux') +
      '</select>' +
      '<select id="buyFilter" aria-label="Filtrer les commandes"><option value="all">Tous les états</option><option value="open">À recevoir</option><option value="partial">Réception partielle</option><option value="bill">À facturer</option><option value="service">Sous-traitance</option></select></div>';
    const tools =
      action('payables', 'Factures et règlements', '', 'wallet') +
      action('buyChoose', 'Depuis un devis', '', 'file') +
      action('buyNew', 'Nouvelle commande', '', 'plus', 'btn primary');
    const docsByOrder = new Map(orders.map((o) => [o.ref, []]));
    for (const entry of book().log) if (entry.order) docsByOrder.get(entry.order).push(entry);
    const index = orders.map((o) => {
      const linked = docsByOrder.get(o.ref),
        sites = searchSites(o, linked);
      return { o, sites, match: normalized(orderLabel(o, sites, linked)) };
    });
    screen(
      'purchases',
      'Commandes fournisseurs',
      'Suivez les livraisons, les retours et les engagements de sous-traitance.',
      tools,
      stats([
        ['Commandes', orders.length],
        ['Réceptions attendues', orders.filter(hasOpen).length],
        ['À facturer HT', monetary(sum(orders, unbilled))],
        ['Reste engagé HT', monetary(sum(orders, commitments))],
      ]) +
        '<section class="hubCard">' +
        filters +
        '<div id="buyResults"></div><p id="buyCount" role="status" class="buyFoot"></p></section>',
    );
    function filter() {
      const term = normalized($('buySearch').value),
        tag = $('buyFilter').value,
        filterSite = $('buyLocation').value;
      const rows = index.filter(
        ({ o, match, sites }) =>
          match.includes(term) &&
          (filterSite === '*' ||
            sites.includes(filterSite) ||
            (filterSite && o.source === filterSite)) &&
          (tag === 'all' ||
            (tag === 'open' && hasOpen(o)) ||
            (tag === 'partial' && hasOpen(o) && o.lines.some((l) => l.received > 0n)) ||
            (tag === 'bill' && unbilled(o) > 0n) ||
            (tag === 'service' && sub(o))),
      );
      $('buyResults').innerHTML = rows.length
        ? table(
            ['Commande', 'Fournisseur', 'Destination', 'État', 'Total HT', 'À facturer HT'],
            rows.map(({ o, sites }) => [
              openOrder(o.ref) + help(dateText(o.date) + ' · ' + count(o)),
              esc(titleOf(o)) + help(sub(o) ? 'Sous-traitant' : o.vendor),
              esc(sites.map((s) => destination(s, sub(o))).join(' · ')) +
                (o.source ? help('Devis ' + o.source) : ''),
              status(o),
              money(o.total),
              monetary(unbilled(o)),
            ]),
          )
        : empty(
            orders.length
              ? 'Aucun résultat. Modifiez la recherche ou les filtres.'
              : 'Créez une commande manuellement ou reprenez les besoins d’un devis.',
          );
      $('buyCount').textContent =
        rows.length +
        ' sur ' +
        orders.length +
        ' · Sélection HT de ' +
        monetary(sum(rows, (r) => r.o.total)) +
        '. Le reste engagé inclut les livraisons attendues et exclut les retours.';
    }
    $('buySearch').oninput = $('buyFilter').onchange = $('buyLocation').onchange = filter;
    filter();
  }
  function paymentRows(bills, withOrder) {
    if (!bills.length) return empty('Aucune facture pour cette sélection.');
    return table(
      [
        'Facture fournisseur',
        withOrder ? 'Commande' : 'Saisie le',
        'Échéance',
        'Montant HT',
        'Réglé HT',
        'Solde HT',
        'Action',
      ],
      bills.map((b) => {
        const o = detached(b.order),
          late = b.due < day() && b.balance > 0n;
        return [
          link('cabBuy', b.document, b.ref) + help(b.ref + ' · Comptabilité'),
          withOrder ? openOrder(o.ref) + help(titleOf(o)) : dateText(b.date),
          dateText(b.due) + (late ? '<br>' + tagged('En retard', 'over') : ''),
          monetary(BigInt(b.amount)),
          monetary(BigInt(b.amount) - b.balance),
          money(b.balance),
          b.balance ? action('buyPay', 'Régler', b.ref, 'wallet') : tagged('Soldée'),
        ];
      }),
    );
  }
  function payables() {
    const bills = values(book().bills).sort((a, b) => a.due.localeCompare(b.due));
    const due = (list) => monetary(sum(list, (b) => b.balance));
    const kind = (b) => book().vendors.get(b.vendor).kind;
    screen(
      'payables',
      'Factures fournisseurs',
      'Simulation de règlements HT. Les saisies n’effectuent aucun virement.',
      action('journals', 'Journaux d’essai', '', 'book') +
        action('purchases', 'Voir les commandes', '', 'folder'),
      stats([
        ['Solde fournisseurs HT', due(bills.filter((b) => kind(b) === 'supplier'))],
        ['Solde sous-traitants HT', due(bills.filter((b) => kind(b) === 'subcontractor'))],
        ['En retard HT', due(bills.filter((b) => b.due < day()))],
        ['Total dû HT', due(bills)],
      ]) +
        '<section class="hubCard"><div class="buyFilters"><label>' +
        icon('search') +
        '<input id="buySearch" type="search" aria-label="Rechercher une facture" placeholder="Fournisseur, facture, commande…"></label>' +
        '<select id="buyKind" aria-label="Type de fournisseur"><option value="all">Tous les tiers</option><option value="supplier">Fournisseurs</option><option value="subcontractor">Sous-traitants</option></select>' +
        '<select id="buyFilter" aria-label="État des factures"><option value="all">Toutes les factures</option><option value="open">À régler</option><option value="late">En retard</option><option value="paid">Soldées</option></select></div>' +
        '<div id="buyResults"></div><p class="buyFoot" id="buyCount" role="status"></p></section>',
    );
    function filter() {
      const term = normalized($('buySearch').value),
        type = $('buyKind').value,
        mode = $('buyFilter').value;
      const matches = bills.filter(
        (b) =>
          (type === 'all' || kind(b) === type) &&
          (mode === 'all' ||
            (mode === 'paid' && !b.balance) ||
            (mode === 'open' && b.balance > 0n) ||
            (mode === 'late' && b.balance > 0n && b.due < day())) &&
          normalized(
            [b.vendor, b.ref, b.document, b.order, titleOf(detached(b.order))].join(' '),
          ).includes(term),
      );
      $('buyResults').innerHTML = paymentRows(matches, true);
      $('buyCount').textContent = 'Solde de la sélection HT · ' + due(matches);
    }
    $('buySearch').oninput = $('buyKind').onchange = $('buyFilter').onchange = filter;
    filter();
  }
  function detail(key) {
    const order = detached(key),
      service = sub(order),
      bills = billsFor(order),
      delivery = deliveries(order);
    const paid = sum(bills, (b) => BigInt(b.amount) - b.balance);
    const tools =
      action('purchases', 'Toutes les commandes', '', 'folder') +
      (canEdit(order) ? action('buyEdit', 'Modifier', key, 'edit') : '') +
      action('buyPrepare', 'Préparer le bon', key, 'download') +
      (!service && unbilled(order) > 0n ? action('buyReturn', 'Retour', key, 'undo') : '') +
      (unbilled(order) > 0n
        ? action(
            'buyBill',
            'Saisir une facture',
            key,
            'file',
            hasOpen(order) ? 'btn' : 'btn primary',
          )
        : '') +
      (hasOpen(order) ? action('buyReceive', 'Réceptionner', key, 'plus', 'btn primary') : '');
    const lines = table(
      [
        'Article',
        'Destination',
        service ? 'Quantité' : 'Commandé',
        ...(service ? [] : ['Reçu', 'Retourné', 'Reliquat']),
        'Prix net HT',
        'Total HT',
      ],
      order.lines.map((l) => {
        const item = l.article;
        return [
          esc(item.name) + help(item.code),
          l.site ? link('siteOpen', location(l.site), l.site) : esc(destination('', service)),
          esc(quantity(BigInt(l.qty), item.unit)),
          ...(service
            ? []
            : [
                Supply.qty(l.received),
                Supply.qty(l.returned),
                l.open ? tagged(Supply.qty(l.open), 'soon') : '—',
              ]),
          monetary(BigInt(l.price)),
          money(Supply.line(BigInt(l.qty), BigInt(l.price))),
        ];
      }),
    );
    const history = delivery.flatMap((e) =>
      e.lines.map((l) => {
        const item = order.lines[l.index].article;
        return [
          esc(e.ref) + help(e.document || 'Sans référence externe'),
          dateText(e.date),
          e.op === 'return' ? tagged('Retour', 'soon') : tagged('Réception'),
          esc(item.code),
          esc(location(l.site)),
          esc(quantity(BigInt(l.qty), item.unit)),
        ];
      }),
    );
    const paymentsMade = bills.flatMap((b) =>
      payments(b).map((p) => [
        esc(p.ref),
        dateText(p.date),
        esc(b.document),
        esc(p.note),
        money(BigInt(p.amount)),
      ]),
    );
    screen(
      'purchases',
      key + ' · ' + titleOf(order),
      dateText(order.date) +
        ' · ' +
        (service ? 'Sous-traitance' : 'Commande fournisseur') +
        ' · ' +
        count(order),
      tools,
      '<div class="buyFlow">' +
        status(order) +
        (order.source ? link('hubQuote', 'Devis ' + order.source, order.source) : '') +
        (order.note ? '<span>' + esc(order.note) + '</span>' : '') +
        '</div>' +
        stats([
          ['Commandé HT', monetary(order.total)],
          [
            service ? 'Reste engagé HT' : 'Réception nette HT',
            monetary(service ? commitments(order) : order.receivedTotal),
          ],
          ['À facturer HT', monetary(unbilled(order))],
          ['Facturé HT', monetary(order.billed)],
          ['Réglé HT', monetary(paid)],
        ]) +
        card('Lignes de commande', lines) +
        (service
          ? ''
          : card(
              'Bons de réception et de retour',
              history.length
                ? table(
                    ['Bon', 'Date', 'Type', 'Article', 'Destination réelle', 'Quantité'],
                    history,
                  )
                : empty('Aucune livraison enregistrée. La réception déclenche l’entrée en stock.'),
            )) +
        card(
          'Factures et échéances',
          paymentRows(bills, false),
          link('payables', 'Toutes les échéances'),
        ) +
        (paymentsMade.length
          ? card(
              'Règlements simulés',
              table(['Référence', 'Date', 'Facture', 'Note', 'Montant HT'], paymentsMade),
            )
          : ''),
    );
    $('sales').firstElementChild.id = 'buyDetail';
  }

  let draft;
  const read = (id) => $(id).value.trim();
  const heading = (text) => '<p class="buyNotice">' + esc(text) + '</p>';
  const itemsOf = (vendor) => values(book().items).filter((i) => i.kind === type(vendor));
  const orderable = () => values(book().vendors).filter((v) => itemsOf(v).length);
  const vendorNames = (selected) =>
    orderable()
      .map((v) =>
        option(
          v.code,
          itemName(v) + (v.kind === 'subcontractor' ? ' · sous-traitant' : ''),
          selected,
        ),
      )
      .join('');
  const currentVendor = () => book().vendors.get($('buyVendor').value);
  const fresh = (item, site = '', need = BigInt(item.pack)) => ({
    code: item.code,
    site,
    qty: String(Supply.packs(need, BigInt(item.pack)) * BigInt(item.pack)),
    price: item.price,
  });

  // Grouper avant d'arrondir aux conditionnements. Les commandes liées couvrent
  // déjà une partie du besoin, à l'exception des quantités retournées.
  function needsOf(q) {
    const site = Sales.ops().sites.some((s) => s.ref === q.ref) ? q.ref : '';
    const needs = new Map();
    let skipped = 0;
    for (const g of q.groups)
      for (const row of g.rows) {
        const item = book().items.get(row.ref.trim().toUpperCase()),
          n = scaled(row.q, 3);
        if (g.option || row.option || !item || row.unit !== item.unit || n <= 0n) {
          skipped++;
          continue;
        }
        needs.set(item.code, (needs.get(item.code) || 0n) + n);
      }
    for (const o of book().orders.values())
      if (o.source === q.ref)
        for (const l of o.lines) {
          if (needs.has(l.code)) needs.set(l.code, needs.get(l.code) - BigInt(l.qty) + l.returned);
        }
    const groups = new Map();
    for (const [code, n] of needs)
      if (n > 0n) {
        const item = book().items.get(code);
        const vendor =
          item.vendor || values(book().vendors).find((v) => type(v) === item.kind)?.code;
        if (!vendor) {
          skipped++;
          continue;
        }
        if (!groups.has(vendor)) groups.set(vendor, []);
        groups.get(vendor).push(fresh(item, site, n));
      }
    return { groups, skipped, site };
  }
  function chooseQuote() {
    check(docs.length, 'Créez un devis avec les références du catalogue d’achats.');
    dialog(
      'Commander depuis un devis',
      '<label>Devis source<select id="buyQuote">' +
        docs
          .map((q) => option(q.ref, q.ref + ' · ' + q.title + ' · ' + q.client, doc?.ref))
          .join('') +
        '</select></label>' +
        heading(
          'BatiCraft reprend les références du catalogue d’achats avec la même unité, hors options. Les quantités sont regroupées par article et fournisseur.',
        ),
      'buyFrom',
      'Voir les besoins',
    );
  }
  function fromQuote(ref, vendor) {
    const q = quote(ref);
    check(q, 'Ce devis est introuvable.');
    const { groups, skipped, site } = needsOf(q);
    check(active(site), 'Rouvrez le chantier avant de commander pour ce devis.');
    if (!groups.size) {
      dialog(
        'Besoins du devis ' + q.ref,
        heading(
          'Aucun besoin restant pour les références reconnues. Vérifiez le code, l’unité et les commandes liées à ce devis. ' +
            skipped +
            ' ligne(s) écartée(s), options comprises.',
        ) + action('supplies', 'Catalogue d’achats', '', 'book'),
        '',
        '',
      );
      return;
    }
    if (!vendor && groups.size > 1) {
      dialog(
        'Besoins du devis ' + ref,
        heading(
          'Une commande sera préparée pour le fournisseur choisi. Reprenez ce devis pour les autres fournisseurs.',
        ) +
          '<label>Fournisseur<select id="buyGroup">' +
          [...groups]
            .map(([key, lines]) =>
              option(key, book().vendors.get(key).name + ' · ' + lines.length + ' réf.'),
            )
            .join('') +
          '</select></label>',
        'buyGroup',
        'Préparer la commande',
      );
      draft = { source: ref };
      return;
    }
    const key = vendor || groups.keys().next().value;
    edit({
      vendor: key,
      source: ref,
      lines: groups.get(key),
      hint:
        'Devis ' +
        ref +
        ' · Quantités des commandes liées déduites, puis arrondies au conditionnement supérieur. ' +
        skipped +
        ' ligne(s) exclue(s) pour option, référence, quantité ou unité.',
    });
  }
  function restock(code, site) {
    const item = book().items.get(code);
    check(
      item?.kind === 'material' && active(site),
      'Choisissez un article de stock et une destination active.',
    );
    const need = book().recommend(code, site);
    check(need > 0n, 'La cible est déjà couverte par le stock et les commandes en cours.');
    const vendor = item.vendor || values(book().vendors).find((v) => v.kind === 'supplier')?.code;
    check(vendor, 'Créez d’abord un fournisseur de matériaux.');
    edit({
      vendor,
      lines: [fresh(item, site, need)],
      hint:
        'Réapprovisionnement · ' +
        location(site) +
        ' manque de ' +
        quantity(need, item.unit) +
        '. La quantité proposée tient compte des commandes en cours et du conditionnement.',
    });
  }
  function orderLine(data) {
    const item = book().items.get(data.code),
      service = item.kind === 'service';
    const options = itemsOf(currentVendor())
      .map((a) => option(a.code, itemName(a), item.code))
      .join('');
    return (
      '<div class="buyLine">' +
      '<label>Référence<select class="buyCode">' +
      options +
      '</select></label>' +
      '<label>Destination<select class="buySite">' +
      places(data.site, service) +
      '</select></label>' +
      numberInput('buyQty', 'Quantité (' + item.unit + ')', Supply.qty(data.qty)) +
      numberInput('buyPrice', 'Prix net HT / ' + item.unit, Supply.eur(data.price)) +
      '<output class="buySubtotal"></output>' +
      btn('buyDrop', '', 'trash', 'mini', 'aria-label="Supprimer la ligne"') +
      '<small class="buyPacking"></small></div>'
    );
  }
  function newLine(site = '') {
    const v = currentVendor(),
      items = itemsOf(v),
      used = [...modal.querySelectorAll('.buyCode')].map((el) => el.value);
    const item =
      items.find((a) => !used.includes(a.code) && a.vendor === v.code) ||
      items.find((a) => !used.includes(a.code)) ||
      items[0];
    const dest = type(v) === 'service' ? (modal.querySelector('.buySite')?.value ?? site) : site;
    return fresh(item, dest);
  }
  function lineValues(row) {
    const code = row.querySelector('.buyCode').value,
      site = row.querySelector('.buySite').value;
    const qty = scaled(row.querySelector('.buyQty').value, 3),
      price = scaled(row.querySelector('.buyPrice').value, 2);
    check(
      qty > 0n && price > 0n,
      code +
        ' · Indiquez une quantité positive (trois décimales au plus) et un prix net HT positif (deux décimales au plus).',
    );
    const amount = Supply.line(qty, price);
    check(amount > 0n, code + ' · La ligne doit représenter au moins un centime.');
    return { amount, data: { code, site, qty: String(qty), price: String(price) } };
  }
  function updateOrder() {
    let total = 0n,
      valid = true;
    for (const row of modal.querySelectorAll('.buyLine')) {
      const item = book().items.get(row.querySelector('.buyCode').value);
      const pack = BigInt(item.pack),
        unit = quantity(pack, item.unit);
      const packing = row.querySelector('.buyPacking'),
        subtotal = row.querySelector('.buySubtotal');
      packing.textContent = '1 ' + item.packName + ' = ' + unit;
      try {
        const { data, amount } = lineValues(row);
        const qty = BigInt(data.qty),
          nb = Supply.packs(qty, pack);
        subtotal.textContent = monetary(amount);
        total += amount;
        packing.textContent +=
          ' · ' +
          nb +
          ' × ' +
          item.packName +
          (qty % pack ? ' pour couvrir ce besoin. Commande au détail.' : '');
        if (item.vendor && item.vendor !== currentVendor().code)
          packing.textContent += ' · Prix du catalogue à vérifier chez ce fournisseur.';
      } catch {
        valid = false;
        subtotal.textContent = '—';
      }
    }
    $('buyTotal').textContent = valid ? monetary(total) : 'À vérifier';
    $('buyTip').textContent =
      type(currentVendor()) === 'service'
        ? 'Sous-traitance · Une seule destination par commande. Chaque facture est imputée à cette destination.'
        : 'Les quantités et prix nets sont exprimés à l’unité de base, remise déjà déduite.';
  }
  function edit({ order, vendor, source = '', lines, hint = '' } = {}) {
    const available = orderable();
    if (!available.length) {
      const v = book().vendors.size === 0;
      dialog(
        'Préparer une commande',
        heading(
          v
            ? 'Créez une fiche fournisseur ou sous-traitant, puis un article d’achat.'
            : 'Associez un matériau à un fournisseur ou une prestation à un sous-traitant dans le catalogue.',
        ),
        v ? 'vendorNew' : 'itemNew',
        v ? 'Créer le fournisseur' : 'Créer un article',
      );
      return;
    }
    if (order) {
      check(canEdit(order), 'Cette commande a déjà été livrée ou facturée.');
      ({ vendor, source, lines } = order);
    }
    vendor = vendor || available[0].code;
    const ref = order?.ref || Supply.next('BC');
    const date = later(day(), order?.last || '', quote(source)?.date || '');
    draft = { order, source, vendor };
    dialog(
      order ? 'Modifier ' + ref : 'Nouvelle commande',
      (hint ? heading(hint) : '') +
        '<div class="buyMeta"><label>Fournisseur ou sous-traitant<select id="buyVendor"' +
        (order ? ' disabled' : '') +
        '>' +
        vendorNames(vendor) +
        '</select></label>' +
        input('buyRef', 'N° de commande', ref, order ? 'readonly' : 'required') +
        dated('buyDate', order ? 'Date de révision' : 'Date de commande', date) +
        '</div>' +
        '<p id="buyTip"></p><div id="buyLines"></div>' +
        '<div class="buyBar">' +
        action('buyAdd', 'Ajouter une ligne', '', 'plus') +
        '<span>Total HT <output id="buyTotal" aria-live="polite"></output></span></div>' +
        input('buyNote', 'Note interne (facultatif)', order?.note || ''),
      'buySave',
      order ? 'Enregistrer les modifications' : 'Créer la commande',
      true,
    );
    const body = $('buyLines');
    const site = $('buyLocation')?.value || '';
    body.innerHTML = (lines || [newLine(active(site) ? site : '')]).map(orderLine).join('');
    const pending = {};
    $('buyVendor').onchange = () => {
      const next = currentVendor();
      const previous = type(book().vendors.get(draft.vendor));
      if (type(next) !== previous) {
        if (source) {
          $('buyVendor').value = draft.vendor;
          $('buyError').textContent = 'Choisissez un fournisseur de même nature pour ce devis.';
          return;
        }
        // Un aller-retour entre fournitures et sous-traitance garde les saisies.
        pending[previous] = Array.from(body.children);
        body.replaceChildren(...(pending[type(next)] || []));
        if (!body.children.length) body.innerHTML = orderLine(newLine(active(site) ? site : ''));
      }
      draft.vendor = next.code;
      updateOrder();
    };
    body.onchange = (e) => {
      if (e.target.matches('.buyCode')) {
        const row = e.target.closest('.buyLine');
        const line = fresh(book().items.get(e.target.value), row.querySelector('.buySite').value);
        const index = [...body.children].indexOf(row);
        row.outerHTML = orderLine(line);
        body.children[index].querySelector('.buyCode').focus();
      } else if (type(currentVendor()) === 'service' && e.target.matches('.buySite')) {
        for (const target of body.querySelectorAll('.buySite')) target.value = e.target.value;
      }
      updateOrder();
    };
    body.oninput = updateOrder;
    updateOrder();
  }
  function save() {
    const { order, source } = draft,
      ref = read('buyRef').toUpperCase();
    const lines = [...modal.querySelectorAll('.buyLine')].map((row) => lineValues(row).data);
    check(lines.length, 'Ajoutez une ligne de commande.');
    check(
      lines.every((l) => active(l.site)),
      'Choisissez des destinations actives.',
    );
    const event = order
      ? { op: 'revise', order: order.ref, ref: Supply.next('REV') }
      : { op: 'order', ref, source, vendor: currentVendor().code };
    Sales.postSupply({ ...event, date: read('buyDate'), note: read('buyNote'), lines });
    detail(order?.ref || ref);
    tell(order ? 'Commande modifiée.' : 'Commande créée. Aucune transmission au fournisseur.');
  }

  // Les quantités à retourner dépendent de la livraison réelle, pas de
  // l'affectation initiale de la commande.
  function retained(order) {
    const amounts = new Map();
    for (const entry of deliveries(order))
      for (const l of entry.lines) {
        const id = JSON.stringify([l.index, l.site]);
        const row = amounts.get(id) || { index: l.index, site: l.site, qty: 0n };
        row.qty += (entry.op === 'receive' ? 1n : -1n) * BigInt(l.qty);
        amounts.set(id, row);
      }
    return [...amounts.values()].filter((r) => r.qty > 0n);
  }
  function allocation(index, site, qty, split = false) {
    const { order, op } = draft,
      returns = op === 'return';
    const line = order.lines[index],
      item = line.article;
    return (
      '<div class="buyAllocation" data-index="' +
      index +
      '"><div><strong>' +
      esc(item.name) +
      '</strong>' +
      help(
        item.code +
          ' · ' +
          (returns ? 'Conservé sur place ' : 'Reste à livrer ') +
          quantity(returns ? qty : line.open, item.unit),
      ) +
      '</div>' +
      '<label>Destination réelle<select class="buySite"' +
      (returns ? ' disabled' : '') +
      '>' +
      places(site, false) +
      '</select></label>' +
      numberInput(
        'buyQty',
        (returns ? 'Retour' : 'Livraison') + ' (' + item.unit + ')',
        returns ? '0' : Supply.qty(qty),
      ) +
      (returns
        ? ''
        : split
          ? action('buyUnsplit', 'Retirer', '', 'trash')
          : action('buySplit', 'Ventiler', '', 'plus')) +
      '</div>'
    );
  }
  const allocations = () =>
    [...modal.querySelectorAll('.buyAllocation')].map((row) => ({
      index: Number(row.dataset.index),
      site: row.querySelector('.buySite').value,
      qty: scaled(row.querySelector('.buyQty').value, 3),
    }));
  function movement() {
    const { order, op } = draft;
    const rows = allocations(),
      net = order.lines.map(() => 0n);
    check(
      rows.every((row) => row.qty >= 0n),
      'Indiquez une quantité positive ou zéro, avec trois décimales au plus.',
    );
    const lines = rows
      .filter((l) => l.qty > 0n)
      .map(({ index, site, qty }) => {
        const l = order.lines[index];
        net[index] += qty;
        check(
          op !== 'receive' || net[index] <= l.open,
          l.code +
            ' · Le cumul des destinations dépasse le reliquat de ' +
            Supply.qty(l.open) +
            '.',
        );
        check(active(site), 'Rouvrez le chantier ou choisissez une destination active.');
        return { index, site, qty: String(qty) };
      });
    let total = 0n;
    for (const [index, l] of order.lines.entries()) {
      const current = l.received - l.returned;
      const after = current + (op === 'receive' ? net[index] : -net[index]);
      check(after >= 0n, l.code + ' · Le retour dépasse la quantité conservée.');
      total += Supply.line(after, BigInt(l.price));
    }
    check(total >= order.billed, 'Ce retour empiète sur le montant déjà facturé.');
    return { lines, total };
  }
  function updateReceipt() {
    const node = $('buyAfter');
    try {
      const { total } = movement();
      node.textContent =
        'Réception nette après saisie · ' +
        monetary(total) +
        ' HT. Reste à facturer · ' +
        monetary(total - draft.order.billed) +
        ' HT.';
    } catch (error) {
      node.textContent = error.message;
    }
  }
  function split(el) {
    const row = el.closest('.buyAllocation'),
      index = Number(row.dataset.index),
      site = row.querySelector('.buySite').value;
    const assigned = sum(
      allocations().filter((l) => l.index === index && l.qty > 0n),
      (l) => l.qty,
    );
    const rest = draft.order.lines[index].open - assigned;
    row.insertAdjacentHTML('afterend', allocation(index, site, rest > 0n ? rest : 0n, true));
    row.nextElementSibling.querySelector('.buySite').focus();
    updateReceipt();
  }
  function receipt(key, op) {
    const order = detached(key),
      returns = op === 'return';
    const rows = returns
      ? retained(order)
      : order.lines
          .map((l, index) => ({ index, site: l.site, qty: l.open }))
          .filter((l) => l.qty > 0n);
    check(!sub(order) && rows.length, 'Aucune ligne disponible pour cette opération.');
    draft = { order, op };
    dialog(
      (returns ? 'Retour fournisseur' : 'Réception') + ' · ' + key,
      '<div class="buyMeta buyPair">' +
        input(
          'buyDocument',
          returns ? 'N° de retour (facultatif)' : 'N° du bon de livraison (facultatif)',
        ) +
        dated('buyDate', 'Date du mouvement', later(day(), order.last)) +
        '</div>' +
        heading(
          returns
            ? 'Retournez seulement les quantités conservées à la destination indiquée et encore disponibles. Le retour ne rouvre pas le reliquat.'
            : 'Indiquez la quantité reçue, ou zéro pour une ligne non livrée. Pour répartir un article, saisissez la première quantité puis cliquez sur Ventiler.',
        ) +
        '<div id="buyAllocations">' +
        rows.map((l) => allocation(l.index, l.site, l.qty)).join('') +
        '</div>' +
        '<p id="buyAfter" aria-live="polite"></p>',
      'buyPost',
      returns ? 'Enregistrer le retour' : 'Valider la réception',
      true,
    );
    $('buyAllocations').oninput = updateReceipt;
    updateReceipt();
  }
  function payment(key, op) {
    const pay = op === 'pay',
      bill = pay ? book().bills.get(key) : null;
    const order = detached(pay ? bill.order : key);
    const balance = pay ? bill.balance : unbilled(order);
    check(balance > 0n, 'Aucun montant en attente.');
    const date = later(day(), pay ? bill.date : order.last);
    draft = { op, bill, order, balance, backToList: pay && !!$('buyKind') };
    const hint = pay
      ? 'Saisie de suivi HT uniquement. Aucun virement ne sera effectué.'
      : sub(order)
        ? 'Cette facture sera imputée à ' + destination(order.lines[0].site, true) + '.'
        : 'Le plafond correspond aux réceptions après retours, déduction faite des factures déjà enregistrées.';
    dialog(
      pay ? 'Règlement simulé · ' + bill.document : 'Saisir une facture · ' + order.ref,
      '<strong>' +
        esc(titleOf(order)) +
        ' · ' +
        (pay ? 'Solde HT' : 'À facturer HT') +
        ' ' +
        monetary(balance) +
        '</strong>' +
        heading(hint) +
        (pay ? '' : input('buyDocument', 'N° de facture du fournisseur', '', 'required')) +
        '<div class="buyMeta buyPair">' +
        dated('buyDate', pay ? 'Date du règlement' : 'Date de facture', date) +
        (pay ? '' : dated('buyDue', 'Échéance', SalesBook.month(date, 1))) +
        input(
          'buyAmount',
          pay ? 'Règlement HT (€)' : 'Montant HT (€)',
          Supply.eur(balance),
          'inputmode="decimal" required',
        ) +
        '</div>' +
        (pay ? input('buyNote', 'Référence du règlement (facultatif)') : '') +
        '<p id="buyAfter" aria-live="polite"></p>',
      'buyPost',
      pay ? 'Enregistrer le règlement' : 'Enregistrer la facture',
    );
    const update = () => {
      const amount = scaled(read('buyAmount'), 2);
      $('buyAfter').textContent =
        amount > 0n && amount <= balance
          ? (pay ? 'Solde après saisie · ' : 'Reste à facturer · ') +
            monetary(balance - amount) +
            ' HT.'
          : 'Montant attendu entre 0,01 € et ' + monetary(balance) + '.';
    };
    $('buyAmount').oninput = update;
    update();
  }
  function post() {
    const { op, order, bill, balance, backToList } = draft,
      date = read('buyDate');
    check(isDate(date), 'Indiquez une date valide.');
    const prefix = { receive: 'BR', return: 'RET', bill: 'FA', pay: 'RF' };
    const event = { op, ref: Supply.next(prefix[op]), date };
    if (op === 'pay') Object.assign(event, { bill: bill.ref, note: read('buyNote') });
    else Object.assign(event, { order: order.ref, document: read('buyDocument') });
    if (op === 'bill') {
      check(event.document, 'Indiquez le numéro de facture du fournisseur.');
      event.due = read('buyDue');
    }
    if (op === 'pay' || op === 'bill') {
      const amount = scaled(read('buyAmount'), 2);
      check(
        amount > 0n && amount <= balance,
        'Le montant HT doit être positif et inférieur ou égal à ' + monetary(balance) + '.',
      );
      event.amount = String(amount);
    } else {
      event.lines = movement().lines;
      check(event.lines.length, 'Saisissez au moins une quantité non nulle.');
    }
    Sales.postSupply(event);
    if (backToList) payables();
    else detail(order.ref);
    tell(
      {
        receive: 'Réception enregistrée.',
        return: 'Retour enregistré.',
        bill: 'Facture enregistrée.',
        pay: 'Règlement simulé enregistré.',
      }[op],
    );
  }

  // Le bon ne contient ni notes internes, ni coordonnées clients. Le fichier
  // JSON est une simulation locale, sans protocole ni envoi au distributeur.
  function manifest(order) {
    const v = vendorOf(order);
    return {
      format: 'BatiCraft/Commande-1',
      simulation: true,
      canal: v.channel,
      fournisseur: v.code,
      commande: order.ref,
      date: order.date,
      devise: 'EUR',
      totalHTCentimes: String(order.total),
      lignes: order.lines.map((l) => ({
        article: l.code,
        unite: l.article.unit,
        quantiteMilliemes: l.qty,
        prixNetUnitaireHTCentimes: l.price,
        destination: l.site || (sub(order) ? 'Frais généraux' : 'Dépôt central'),
      })),
    };
  }
  function printable(order) {
    const data = manifest(order);
    const lines = data.lignes.map((l, index) => [
      esc(l.article) + help(order.lines[index].article.name),
      esc(l.destination),
      esc(quantity(l.quantiteMilliemes, l.unite)),
      monetary(BigInt(l.prixNetUnitaireHTCentimes)),
      monetary(Supply.line(BigInt(l.quantiteMilliemes), BigInt(l.prixNetUnitaireHTCentimes))),
    ]);
    return (
      '<article class="buyPrint"><h2>Bon de commande ' +
      esc(order.ref) +
      '</h2><p>' +
      esc(dateText(order.date)) +
      ' · ' +
      esc(titleOf(order)) +
      ' · ' +
      esc(order.vendor) +
      '</p>' +
      table(['Référence', 'Destination', 'Quantité', 'PU net HT', 'Total HT'], lines) +
      '<h3>Total HT · ' +
      monetary(order.total) +
      '</h3><small>Simulation BatiCraft · Bon à contrôler avant tout usage.</small></article>'
    );
  }
  function prepare(key) {
    const order = detached(key),
      edi = vendorOf(order).channel === 'edi';
    draft = { order };
    const message = edi
      ? 'Canal électronique simulé. Le JSON local BatiCraft doit être adapté au format du distributeur.'
      : 'Canal manuel. Téléchargez le bon HTML, puis ouvrez-le dans votre navigateur pour l’imprimer.';
    dialog(
      'Préparer le bon',
      heading(message + ' Aucun envoi.') +
        printable(order) +
        (edi ? action('buyJson', 'Télécharger le JSON de simulation', key, 'download') : ''),
      'buyHtml',
      'Télécharger le bon HTML',
      true,
    );
  }
  function download(json) {
    const { order } = draft;
    check(!json || vendorOf(order).channel === 'edi', 'Ce fournisseur utilise le canal manuel.');
    const content = json
      ? JSON.stringify(manifest(order), null, 2)
      : '<!doctype html><html lang="fr"><head><meta charset="utf-8"><title>Bon ' +
        esc(order.ref) +
        '</title>' +
        '<style>body{font:14px/1.5 system-ui;color:#172e2a;padding:3%;max-width:1000px;margin:auto}h2{border-bottom:3px solid #066649}table{border-collapse:collapse;width:100%;margin:2em auto}tr{break-inside:avoid}th,td{text-align:left;padding:.6em;border-bottom:1px solid #bbc9c6;overflow-wrap:anywhere}h3,th:nth-last-child(-n+2),td:nth-last-child(-n+2){text-align:right}small{display:block;color:#526773}</style></head><body>' +
        printable(order) +
        '</body></html>';
    const blob = new Blob([content], {
      type: json ? 'application/json' : 'text/html;charset=utf-8',
    });
    const anchor = document.createElement('a');
    anchor.download = order.ref + (json ? '.json' : '.html');
    anchor.href = URL.createObjectURL(blob);
    anchor.click();
    setTimeout(() => URL.revokeObjectURL(anchor.href), 10000);
  }
  function handle(k, el) {
    const key = el?.dataset.key || '';
    try {
      switch (k) {
        case 'purchases':
          list(key || '*');
          break;
        case 'payables':
          payables();
          break;
        case 'buyOpen':
          detail(key);
          break;
        case 'buyNew':
          if (key) fromQuote(key);
          else edit();
          break;
        case 'buyRestock':
          restock(key, el.dataset.site || '');
          break;
        case 'buyChoose':
          chooseQuote();
          break;
        case 'buyFrom':
          fromQuote(read('buyQuote'));
          break;
        case 'buyGroup':
          fromQuote(draft.source, read('buyGroup'));
          break;
        case 'buyEdit':
          edit({ order: detached(key) });
          break;
        case 'buyAdd': {
          const body = $('buyLines');
          const line = newLine(body.lastElementChild?.querySelector('.buySite').value || '');
          body.insertAdjacentHTML('beforeend', orderLine(line));
          body.lastElementChild.querySelector('.buyCode').focus();
          updateOrder();
          break;
        }
        case 'buyDrop':
          el.closest('.buyLine').remove();
          updateOrder();
          break;
        case 'buySave':
          save();
          break;
        case 'buyReceive':
          receipt(key, 'receive');
          break;
        case 'buyReturn':
          receipt(key, 'return');
          break;
        case 'buySplit':
          split(el);
          break;
        case 'buyUnsplit':
          el.closest('.buyAllocation').remove();
          updateReceipt();
          break;
        case 'buyBill':
          payment(key, 'bill');
          break;
        case 'buyPay':
          payment(key, 'pay');
          break;
        case 'buyPost':
          post();
          break;
        case 'buyPrepare':
          prepare(key);
          break;
        case 'buyJson':
        case 'buyHtml':
          download(k === 'buyJson');
          break;
        default:
          return false;
      }
    } catch (error) {
      const alert = $('buyError');
      if (!alert) tell(error.message);
      else {
        alert.textContent = error.message;
        alert.scrollIntoView?.({ block: 'center' });
      }
    }
    return true;
  }
  return { handle, needsOf, retained, manifest };
})();
