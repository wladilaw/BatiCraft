'use strict';
// Liaisons entre le devis actif, les fiches chantier et les achats du dossier.
const SupplyUI = (() => {
  const { sum, check } = SalesBook;
  let pending = null;

  function dashboard() {
    const b = Sales.supply();
    const open = [...b.orders.values()].filter(
      (o) => !o.service && o.lines.some((r) => r.open),
    ).length;
    const places = [
      '',
      ...Sales.ops()
        .sites.filter((s) => s.status === 'active')
        .map((s) => s.ref),
    ];
    // Le premier lien ouvre le premier emplacement en déficit.
    const warnings = places
      .map((site) => ({
        site,
        count: [...b.items.values()].filter(
          (a) => a.kind === 'material' && b.recommend(a.code, site) > 0n,
        ).length,
      }))
      .filter((s) => s.count);
    const due = sum([...b.bills.values()], (x) => x.balance);
    const jump = (act, pic, label, n, key = '') =>
      '<button data-act="' +
      act +
      '" data-key="' +
      esc(key) +
      '">' +
      icon(pic) +
      '<span>' +
      label +
      '</span><strong>' +
      esc(n) +
      '</strong>' +
      icon('right') +
      '</button>';
    return (
      '<div class="supDash" aria-label="Achats et stocks">' +
      jump('purchases', 'truck', 'Commandes à recevoir', open) +
      jump(
        'stock',
        'box',
        'Besoins à couvrir',
        warnings.reduce((n, x) => n + x.count, 0),
        warnings[0]?.site,
      ) +
      jump('payables', 'wallet', 'À régler HT', monetary(due)) +
      '</div>'
    );
  }

  function siteCard(site, charges) {
    const b = Sales.supply(),
      ref = site.ref;
    const linked = new Map();
    for (const o of b.orders.values())
      if (o.source === ref || o.lines.some((r) => r.site === ref)) linked.set(o.ref, []);
    for (const e of b.log)
      if (['receive', 'return'].includes(e.op) && e.lines.some((r) => r.site === ref)) {
        if (!linked.has(e.order)) linked.set(e.order, []);
        linked.get(e.order).push(e.ref + (e.document ? ' · ' + e.document : ''));
      }
    const attrs = 'data-key="' + esc(ref) + '"';
    const movement = (op, label, pic) =>
      btn('stockMove', label, pic, 'btn', 'data-site="' + esc(ref) + '" data-op="' + op + '"');
    const kind = { freight: 'Transport', consume: 'Consommation', bill: 'Sous-traitance' };
    return (
      '<section id="siteSupply" class="siteCard"><div class="siteSub"><h3>Achats et consommations</h3><strong id="siteSupplyTotal">' +
      monetary(sum(charges, (x) => x.amount)) +
      ' HT</strong></div>' +
      '<div class="supActions">' +
      btn('stock', 'Stock du chantier', 'box', 'btn', attrs) +
      btn('purchases', 'Commandes du chantier', 'cart', 'btn', attrs) +
      (site.status === 'active'
        ? movement('consume', 'Consommer', 'layers') +
          movement('freight', 'Ajouter un transport', 'truck')
        : '') +
      '</div>' +
      (linked.size
        ? '<div class="supOrders">' +
          [...linked]
            .map(([key, docs]) =>
              btn(
                'buyOpen',
                [key, b.orders.get(key).supplier.name, ...docs].join(' · '),
                'file',
                'siteLink',
                'data-key="' + esc(key) + '"',
              ),
            )
            .join('') +
          '</div>'
        : '') +
      '<p class="siteMeta">Les livraisons alimentent le stock. Le coût inclut les matériaux consommés, les transports et les prestations facturées. Évitez de les ressaisir dans les dépenses manuelles.</p>' +
      [...charges]
        .reverse()
        .map(
          (x) =>
            '<div class="siteEntry"><div><strong>' +
            esc(kind[x.op] + ' · ' + x.note) +
            '</strong><small>' +
            esc(
              [
                x.ref,
                dateText(x.date),
                x.order,
                x.code,
                x.code ? Supply.qty(x.qty) + ' ' + b.items.get(x.code).unit : '',
              ]
                .filter(Boolean)
                .join(' · '),
            ) +
            '</small></div><b>' +
            monetary(x.amount) +
            '</b></div>',
        )
        .join('') +
      '</section>'
    );
  }

  function entry(item) {
    const value = Supply.eur(item.price);
    return {
      ...line(),
      ref: item.code,
      name: item.name,
      unit: item.unit,
      tax: item.tax,
      price: value,
      supplies: item.kind === 'material' ? value : '0',
      labour: item.kind === 'service' ? value : '0',
      fees: '0',
    };
  }
  const matching = (q, item) =>
    q.groups
      .flatMap((g) => g.rows)
      .filter((r) => r.ref.trim().toUpperCase() === item.code && r.unit === item.unit);
  function plan(q, item) {
    const field = item.kind === 'service' ? 'labour' : 'supplies',
      value = Supply.eur(item.price);
    return matching(q, item).map((r) => ({ row: r, field, value }));
  }
  function handle(k, el) {
    if (k === 'orderQuote') return Purchases.handle('buyNew', { dataset: { key: doc.ref } });
    if (!['materialAdd', 'materialRefresh', 'materialConfirm'].includes(k)) return false;
    try {
      check(!Sales.locked(), 'Ce devis est verrouillé. Dupliquez-le pour modifier ses coûts.');
      const item = Sales.supply().items.get(
        k === 'materialConfirm' ? pending?.code : el.dataset.key,
      );
      check(item, 'Article introuvable.');
      if (k === 'materialAdd') {
        Sales.leave();
        add(entry(item));
        tell('Prix de vente initialisé au coût net. Vérifiez la marge et la TVA du devis.');
      } else {
        const changes = plan(doc, item);
        check(
          changes.length,
          'Aucune ligne de ce devis ne correspond à la référence et à l’unité de l’article.',
        );
        if (k === 'materialRefresh') {
          pending = { code: item.code, quote: doc, item };
          show(
            'Actualiser le coût de ' + item.code,
            '<p>' +
              esc(doc.ref) +
              ' · ' +
              changes.length +
              ' ligne(s) au nouveau coût de <strong>' +
              monetary(BigInt(item.price)) +
              ' HT / ' +
              esc(item.unit) +
              '</strong>.</p><p>Le prix de vente, les frais, les autres composantes et les autres devis resteront inchangés.</p>',
            'materialConfirm',
            'Actualiser le devis',
          );
        } else {
          check(
            pending.quote === doc && pending.item === item,
            'La fiche a changé. Relancez l’actualisation.',
          );
          pending = null;
          closePanel();
          Sales.leave();
          remember();
          for (const { row, field, value } of changes) row[field] = value;
          render();
          tell('Coût actualisé sur ' + changes.length + ' ligne(s) du devis ' + doc.ref + '.');
        }
      }
    } catch (error) {
      tell(error.message);
    }
    return true;
  }
  return { dashboard, siteCard, entry, plan, handle };
})();
