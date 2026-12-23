'use strict';
// FAC-001, FAC-002, FAC-014 et EDI-005. Les bons client matérialisent
// l'avancement des livraisons. Aucun mouvement de stock ou paiement implicite.
const Fulfilment = (() => {
  const { check, sum, isDate } = SalesBook;
  const create = () => ({ sources: new Set(), orders: new Map(), returns: new Map() });
  const shape = (obj, keys) => {
    const fields = keys.split(' ');
    check(
      obj &&
        typeof obj === 'object' &&
        !Array.isArray(obj) &&
        Object.keys(obj).length === fields.length &&
        fields.every((k) => Object.hasOwn(obj, k)),
      'Format du bon client incorrect.',
    );
  };
  const full = (order) => order.lines.every((l) => l.shipped === l.qty);
  const papers = (ledger, q) => [...ledger.papers.values()].filter((i) => i.quote.ref === q.ref);
  const finalInvoice = (ledger, q) => papers(ledger, q).find((i) => i.kind === 'invoice');
  const creditFor = (ledger, ref) =>
    [...ledger.papers.values()].find((i) => i.kind === 'credit' && i.returnRef === ref);
  function basis(q) {
    check(
      q?.client.trim() && q.business.trim() && isDate(q.date),
      'Complétez le client, l’entreprise et la date du devis.',
    );
    const lines = [];
    for (const g of q.groups)
      if (!g.option)
        for (const r of g.rows)
          if (!r.option) {
            check(
              r.name.trim() && !r.hidden,
              'Complétez les libellés et rendez les lignes visibles avant de commander.',
            );
            const text = typeof Tender !== 'undefined' && Tender.isNote(r);
            const qty = scaled(r.q, 3),
              price = scaled(r.price, 2),
              disc = scaled(r.disc, 2),
              tax = scaled(France.tax(q, r), 2);
            check(
              qty > 0n && price >= 0n && disc >= 0n && disc <= 10000n && tax >= 0n,
              'Vérifiez les quantités, prix et remises du devis.',
            );
            lines.push({
              index: lines.length,
              group: g.name,
              code: r.ref,
              name: r.name,
              unit: r.unit,
              qty: text ? 0n : qty,
              price,
              disc,
              tax,
              shipped: 0n,
              returned: 0n,
            });
          }
    const discounts = (q.deductions || []).map((item) => ({
      amount: SalesBook.checkDeduction(item),
      rate: item.rate,
      reason: item.reason,
    }));
    const total = value(lines, (l) => l.qty, discounts);
    check(total.gross > 0n, 'Ajoutez des lignes chiffrées hors options au devis.');
    // Conserver les lignes retenues et les données de rattachement, sans
    // dupliquer les images ni la ventilation confidentielle des coûts.
    const snapshot = JSON.stringify([
      q.ref,
      q.client,
      q.business,
      q.title,
      q.site,
      q.date,
      lines.map((l) => [
        l.group,
        l.code,
        l.name,
        l.unit,
        String(l.qty),
        String(l.price),
        String(l.disc),
        String(l.tax),
      ]),
      // L’absence de rabais conserve exactement les anciens instantanés.
      ...(discounts.length ? [discounts.map((d) => [d.reason, d.rate, String(d.amount)])] : []),
    ]);
    return { snapshot, lines, total, discounts };
  }
  function value(lines, quantity, discounts = []) {
    const bases = new Map();
    wasm.reset();
    for (const line of lines) {
      const qty = quantity(line);
      check(qty >= 0n && qty <= line.qty, 'Quantité hors limites.');
      if (!line.qty) continue;
      const net = qty ? wasm.add(qty, line.price, line.disc, line.tax, 0) : 0n;
      check(net >= 0n, 'Montant de ligne hors limites.');
      if (discounts.length) {
        const full = wasm.variant_net(line.qty, line.price, line.disc);
        check(full >= 0n, 'Montant de commande hors limites.');
        const part = bases.get(line.tax) || { full: 0n, net: 0n, off: 0n };
        part.full += full;
        part.net += net;
        bases.set(line.tax, part);
      }
    }
    // Une déduction n’est pas une quantité livrable. Ventiler chaque
    // montant par taux et par cumul pour solder le dernier bon au centime.
    for (const item of discounts) {
      const part = bases.get(scaled(item.rate, 2));
      check(part && item.amount > 0n, 'Taux de la moins-value absent de la commande.');
      part.off += item.amount;
    }
    for (const [tax, part] of bases) {
      if (!part.off) continue;
      check(part.off <= part.full, 'Moins-value supérieure au montant du lot taxable.');
      const off = (part.net * part.off + part.full / 2n) / part.full;
      if (off) check(wasm.deduct(off, tax) === 0n, 'Déduction du bon impossible.');
    }
    const ht = wasm.total(0, 0),
      gross = wasm.total(0, 2);
    check(ht >= 0n && gross >= ht, 'Le montant du bon dépasse les limites du calcul.');
    return { ht, gross };
  }
  function movement(order, lines, slip, invoice) {
    const returning = !!slip;
    check(
      Array.isArray(lines) && lines.length && lines.length <= order.lines.length,
      'Saisissez une quantité sur au moins une ligne.',
    );
    const amounts = new Map();
    for (const line of lines) {
      shape(line, 'index qty');
      const { index, qty } = line;
      check(
        Number.isSafeInteger(index) &&
          order.lines[index] &&
          !amounts.has(index) &&
          typeof qty === 'string' &&
          /^[1-9]\d{0,15}$/.test(qty),
        'Vérifiez les quantités et les numéros de ligne du bon.',
      );
      const original = order.lines[index],
        prior = slip?.quantities.get(index);
      const available = returning
        ? (prior || 0n) - (slip.returned.get(index) || 0n)
        : original.qty - original.shipped;
      check(
        BigInt(qty) <= available,
        original.name +
          ' · Quantité maximale de ' +
          Supply.qty(available) +
          ' ' +
          original.unit +
          '.',
      );
      amounts.set(index, BigInt(qty));
    }
    // Différence entre deux cumuls chiffrés par le moteur du devis. Les
    // arrondis par ligne et par taux restent additifs sur les livraisons.
    const current = (l) => (returning ? l.shipped - l.returned : l.shipped);
    // Une réduction consentie à la facturation ne réécrit pas les BL.
    // Les retours, en revanche, sont limités au prix net facturé.
    const discounts = returning && invoice?.deduction
      ? [...order.discounts, invoice.deduction] : order.discounts;
    const before = value(order.lines, current, discounts);
    const after = value(
      order.lines,
      (l) => current(l) + (returning ? -1n : 1n) * (amounts.get(l.index) || 0n),
      discounts,
    );
    const delta = returning ? -1n : 1n;
    const gross = delta * (after.gross - before.gross),
      ht = delta * (after.ht - before.ht);
    check(
      !returning || gross > 0n,
      'Choisissez des quantités représentant au moins un centime à créditer.',
    );
    return { quantities: amounts, gross, ht };
  }
  function apply(state, event, docs, ledger, isNew = false) {
    const { ref, date, data } = event;
    const q = docs.find((d) => d.ref === data?.quote);
    check(q && isDate(date) && date >= q.date, 'Devis absent ou date du bon antérieure au devis.');
    const order = state.orders.get(q.ref);
    const chain = ledger?.chains.get(q.ref);
    if (data.kind === 'order') {
      shape(data, 'kind quote snapshot');
      check(!order, 'Une commande existe déjà pour ce devis.');
      check(
        !isNew || (!chain?.progress && (!chain || date >= chain.last)),
        'Devis déjà facturé ou date antérieure à une pièce liée.',
      );
      const source = basis(q);
      check(
        source.snapshot === data.snapshot,
        'Les lignes de commande diffèrent du devis verrouillé.',
      );
      state.orders.set(q.ref, {
        ref,
        date,
        last: date,
        lines: source.lines,
        total: source.total,
        discounts: source.discounts,
        slips: [],
        returns: [],
      });
      state.sources.add(q.ref);
      return;
    }
    check(
      order && data.order === order.ref && date >= order.last,
      'Commande client absente ou date antérieure au dernier bon.',
    );
    const record = { date, ref };
    if (data.kind === 'ship') {
      shape(data, 'kind quote order lines');
      check(!isNew || !chain?.progress, 'Cette commande est déjà facturée.');
      const batch = movement(order, data.lines);
      for (const [index, n] of batch.quantities) order.lines[index].shipped += n;
      order.slips.push({ ...record, ...batch, returned: new Map() });
    } else {
      check(data.kind === 'return', 'Opération de livraison inconnue.');
      shape(data, 'kind quote order slip invoice lines');
      const slip = order.slips.find((s) => s.ref === data.slip),
        invoice = ledger?.papers.get(data.invoice);
      check(
        slip &&
          invoice?.kind === 'invoice' &&
          invoice.quote.ref === q.ref &&
          full(order) &&
          date >= invoice.date,
        'Vérifiez le bon de livraison, la facture et la date de retour.',
      );
      check(
        invoice.taxes.filter((t) => t.ht).length === 1,
        'Le rapprochement des retours est limité aux factures à un seul taux.',
      );
      const batch = movement(order, data.lines, slip, invoice);
      for (const [index, n] of batch.quantities) {
        order.lines[index].returned += n;
        slip.returned.set(index, (slip.returned.get(index) || 0n) + n);
      }
      const returned = { ...record, ...batch, invoice: invoice.ref, slip: slip.ref };
      order.returns.push(returned);
      state.returns.set(ref, returned);
    }
    order.last = date;
  }
  // Ce contrôle est également exécuté sur la proposition de facture ou
  // d’avoir. Il ne modifie aucun état, même si la proposition est rejetée.
  function validate(state, ledger) {
    if (!state || !ledger) return;
    const credits = new Set();
    for (const p of ledger.papers.values()) {
      const order = state.orders.get(p.quote.ref);
      if (p.kind === 'credit' && p.returnRef !== undefined) {
        const r = state.returns.get(p.returnRef);
        check(
          r &&
            r.invoice === p.source &&
            !credits.has(r.ref) &&
            r.date <= p.date &&
            r.ht === p.ht &&
            r.gross === p.gross,
          'L’avoir doit reprendre le HT et le TTC du retour, sa facture et une date compatible, une seule fois.',
        );
        credits.add(r.ref);
      }
      if (!order) continue;
      check(p.kind !== 'progress', 'Utilisez une facture directe pour une commande client.');
      if (p.kind === 'invoice') {
        check(full(order), 'Terminez toutes les livraisons avant de facturer cette commande.');
        check(
          p.date >= order.slips.at(-1).date,
          'Date de facture antérieure au dernier bon de livraison.',
        );
        const due = p.deduction
          ? value(order.lines, (l) => l.qty, [...order.discounts, p.deduction])
          : order.total;
        check(
          p.ht === due.ht &&
            p.gross === due.gross &&
            p.rows.length === order.lines.length + order.discounts.length + Number(!!p.deduction),
          'Les totaux ou les lignes diffèrent de la commande.',
        );
      }
    }
    for (const order of state.orders.values())
      if (order.returns.length) {
        const invoice = ledger.papers.get(order.returns[0].invoice);
        const pending = order.returns.filter((r) => !credits.has(r.ref));
        const reserved = sum(pending, (r) => r.gross);
        const ht = sum(pending, (r) => r.ht);
        const room = ledger.creditRoom?.get(invoice?.ref);
        check(
          invoice &&
            invoice.credited + reserved <= invoice.due &&
            (!room || (ht <= room.ht && reserved - ht <= room.vat)),
          'Le retour et les avoirs dépassent le solde HT, TVA ou TTC après acomptes. Vérifiez les retours en attente.',
        );
      }
  }
  function origins(state, inv, index) {
    const order = state?.orders.get(inv.quote.ref);
    if (!order || inv.kind !== 'invoice') return [];
    return order.slips
      .filter((s) => s.quantities.has(index))
      .map((s) => ({ ref: s.ref, qty: String(s.quantities.get(index)) }));
  }

  let pending;
  const store = () => Sales.supply().deliveries;
  const action = (act, label, key = '', cls = 'btn', pic = '') =>
    btn(act, label, pic, cls, 'data-key="' + esc(key) + '"');
  const paper = (ref) => action('invoiceRow', ref, ref, 'hubLink');
  const money = (n) => esc(monetary(n));
  const later = (...dates) => dates.sort().at(-1);
  const title = (l) => esc([l.code, l.name].filter(Boolean).join(' · '));
  const numeric = (n, l) => esc(Supply.qty(n) + ' ' + l.unit);
  const statusText = (e) => esc(e.ref + ' · ' + dateText(e.date));
  const note = (text) => '<p class="dlNote">' + esc(text) + '</p>';
  const table = (heads, rows) =>
    '<div class="hubScroll" role="region" aria-label="Quantités de la commande" tabindex="0"><table class="hubTable"><thead><tr>' +
    heads.map((t) => '<th scope="col">' + esc(t) + '</th>').join('') +
    '</tr></thead><tbody>' +
    rows
      .map((row) => '<tr>' + row.map((value) => '<td>' + value + '</td>').join('') + '</tr>')
      .join('') +
    '</tbody></table></div>';
  function panel(name, body, act = '', label = '') {
    show(
      name,
      '<div class="dlPanel">' + body + '<p class="error" role="alert" id="dlError"></p></div>',
      act,
      label,
      true,
    );
    modal.className = 'dlDialog';
  }
  function advances(records) {
    const deposits = records.filter((p) => p.kind === 'deposit');
    if (!deposits.length) return '';
    return (
      '<div class="dlBlock"><h3>Acomptes versés</h3>' +
      deposits
        .map(
          (p) =>
            '<div class="dlHead">' +
            paper(p.ref) +
            '<span>' +
            dateText(p.date) +
            '</span><strong>' +
            money(p.gross) +
            ' TTC</strong>' +
            (p.voided ? '<span>Annulé par ' + paper(p.voided) + '</span>' : '') +
            '</div>',
        )
        .join('') +
      note(
        'Seule la facture déduit les acomptes encore actifs. Les bons conservent le montant des livraisons.',
      ) +
      '</div>'
    );
  }
  const returnsAllowed = (invoice) =>
    invoice && invoice.taxes.filter((t) => t.ht).length === 1 && invoice.credited < invoice.due;
  function slipDetails(order, slip, invoice, ledger) {
    const returning = !!slip.slip;
    const available =
      !returning && [...slip.quantities].some(([i, n]) => n > (slip.returned.get(i) || 0n));
    const credit = returning ? creditFor(ledger, slip.ref) : null;
    const tools = returning
      ? credit
        ? 'Avoir ' + paper(credit.ref)
        : action('dlCredit', 'Préparer l’avoir', slip.ref, 'btn primary', 'file')
      : available && returnsAllowed(invoice)
        ? action('dlReturn', 'Saisir un retour', slip.ref, 'btn', 'undo')
        : '';
    return (
      '<section class="dlBlock"><div class="dlHead"><strong>' +
      (returning ? 'Retour ' : 'Livraison ') +
      statusText(slip) +
      '</strong><b>' +
      money(slip.gross) +
      ' TTC</b>' +
      action('dlPrint', 'Bon HTML', slip.ref, 'hubLink', 'download') +
      tools +
      '</div>' +
      (returning ? '<p>' + esc(slip.slip) + ' · Facture ' + paper(slip.invoice) + '</p>' : '') +
      '<ul>' +
      [...slip.quantities]
        .map(
          ([i, n]) => '<li>' + title(order.lines[i]) + ' · ' + numeric(n, order.lines[i]) + '</li>',
        )
        .join('') +
      '</ul></section>'
    );
  }
  function overview(q) {
    const state = store(),
      ledger = Sales.snapshot(),
      order = state.orders.get(q.ref);
    const records = papers(ledger, q),
      invoice = finalInvoice(ledger, q);
    pending = { q, order, invoice };
    if (!order && records.some((p) => ['invoice', 'progress'].includes(p.kind))) {
      panel(
        'Livraisons · ' + q.ref,
        note(
          'Cette pièce a été établie sans commande client dans BatiCraft. Aucune livraison ne peut être rattachée rétroactivement.',
        ),
      );
      return;
    }
    const source = order || basis(q);
    const totals =
      '<div class="dlHead"><b>' +
      esc(q.client + ' · ' + q.title) +
      '</b><span>' +
      money(source.total.ht) +
      ' HT</span><strong>' +
      money(source.total.gross) +
      ' TTC</strong></div>' +
      source.discounts.map((d) => note('Moins-value au devis · ' + d.reason + ' · ' + monetary(-d.amount) + ' HT')).join('');
    const lines = table(
      ['Désignation', 'Commandé', 'Livré', 'Reste', 'Retourné'],
      source.lines
        .filter((l) => l.qty)
        .map((l) => [
          title(l),
          numeric(l.qty, l),
          numeric(l.shipped, l),
          numeric(l.qty - l.shipped, l),
          numeric(l.returned, l),
        ]),
    );
    if (!order) {
      panel(
        'Commander le devis ' + q.ref,
        totals +
          lines +
          advances(records) +
          note(
            'La commande reprend les lignes hors options et verrouille le devis. La facture directe sera disponible après livraison intégrale. Aucun mouvement de stock automatique.',
          ),
        'dlOrder',
        'Préparer la commande',
      );
      return;
    }
    const stage = invoice ? 'Facturée' : full(order) ? 'Livrée' : 'En cours de livraison';
    const invoiceRow = invoice
      ? '<section class="dlBlock"><div class="dlHead"><h3>Facture ' +
        paper(invoice.ref) +
        '</h3>' +
        (invoice.deduction ? '<span>Moins-value sur facture · ' + money(-invoice.deduction.amount) + ' HT</span>' : '') +
        '<span>Acomptes déduits · ' +
        money(invoice.deposit) +
        '</span><b>Net initial · ' +
        money(invoice.due) +
        '</b></div></section>'
      : '';
    const history = [...order.slips, ...order.returns]
      .map((s) => slipDetails(order, s, invoice, ledger))
      .join('');
    panel(
      'Commande ' + order.ref,
      totals +
        '<div class="dlHead"><span>' +
        esc(q.ref) +
        ' · ' +
        dateText(order.date) +
        '</span><span class="hubTag">' +
        stage +
        '</span>' +
        action('dlPrint', 'Bon de commande HTML', order.ref, 'hubLink', 'download') +
        '</div>' +
        lines +
        advances(records) +
        invoiceRow +
        history +
        note(
          invoice
            ? returnsAllowed(invoice)
              ? 'Un retour propose un avoir TTC sur la facture d’origine. Validez ensuite l’avoir et son imputation.'
              : 'Les retours nécessitent un montant encore disponible et un seul taux de TVA.'
            : 'Livrez en une ou plusieurs fois. Les mouvements de stock sont indépendants.',
        ),
      invoice ? '' : full(order) ? 'dlInvoice' : 'dlShip',
      invoice ? '' : full(order) ? 'Préparer la facture' : 'Nouvelle livraison',
    );
  }
  function form(kind, key = '') {
    const { q, order, invoice } = pending;
    const slip = kind === 'return' ? order.slips.find((s) => s.ref === key) : null;
    const date = later(
      day(),
      q.date,
      order?.last || '',
      invoice?.date || '',
      Sales.snapshot().chains.get(q.ref)?.last || '',
    );
    const ref = Supply.next({ order: 'CC', ship: 'BL', return: 'RT' }[kind]);
    const heading = { order: 'Commande client', ship: 'Bon de livraison', return: 'Retour client' }[
      kind
    ];
    pending = { q, order, invoice, kind, ref, slip };
    const controls =
      '<div class="dlHead"><strong>' +
      esc(ref) +
      ' · ' +
      esc(q.ref) +
      '</strong><label>Date<input type="date" id="dlDate" value="' +
      esc(date) +
      '"></label></div>';
    let body;
    if (kind === 'order') {
      const source = basis(q);
      pending.snapshot = source.snapshot;
      body =
        '<p>' +
        esc(q.client + ' · ' + q.title) +
        '</p><strong>' +
        money(source.total.ht) +
        ' HT · ' +
        money(source.total.gross) +
        ' TTC</strong>' +
        note('La commande et le devis associé seront figés à la validation.');
    } else {
      check(kind === 'ship' || slip, 'Choisissez une livraison à reprendre.');
      const rows = order.lines
        .map((l) => {
          const remaining = slip
            ? (slip.quantities.get(l.index) || 0n) - (slip.returned.get(l.index) || 0n)
            : l.qty - l.shipped;
          if (!remaining) return '';
          return (
            '<label class="dlLine"><span>' +
            title(l) +
            '<small>Maximum · ' +
            numeric(remaining, l) +
            '</small></span>' +
            '<input class="dlQty" data-index="' +
            l.index +
            '" inputmode="decimal" maxlength="17" value="' +
            (slip ? '0' : Supply.qty(remaining)) +
            '"></label>'
          );
        })
        .join('');
      body =
        note(
          slip
            ? 'Indiquez les quantités reprises sur ' +
                slip.ref +
                '. L’avoir sera à valider séparément.'
            : 'Saisissez les quantités livrées sur ce bon. Laissez zéro pour différer une ligne.',
        ) +
        '<div id="dlRows">' +
        rows +
        '</div><output id="dlTotal" aria-live="polite"></output>';
    }
    panel(
      heading,
      controls + body + action('dlBack', 'Revenir au suivi', '', 'hubLink'),
      'dlSave',
      'Valider le bon',
    );
    if (kind !== 'order') {
      const update = () => {
        try {
          const values = movement(order, inputs(), slip, invoice);
          $('dlTotal').textContent =
            (slip ? 'Avoir proposé · ' : 'Livraison · ') + monetary(values.gross) + ' TTC';
        } catch (error) {
          $('dlTotal').textContent = error.message;
        }
      };
      $('dlRows').oninput = update;
      update();
    }
  }
  function inputs() {
    const lines = [];
    for (const input of modal.querySelectorAll('.dlQty')) {
      const n = scaled(input.value, 3);
      check(n >= 0n, 'Saisissez une quantité positive ou zéro avec trois décimales au maximum.');
      if (n) lines.push({ index: Number(input.dataset.index), qty: String(n) });
    }
    return lines;
  }
  function save() {
    const { q, order, invoice, kind, ref, slip, snapshot } = pending;
    const data = { kind, quote: q.ref };
    if (kind === 'order') data.snapshot = snapshot;
    else {
      data.order = order.ref;
      data.lines = inputs();
      if (kind === 'return') {
        data.invoice = invoice.ref;
        data.slip = slip.ref;
      }
    }
    Sales.postSupply({ op: 'delivery', ref, date: $('dlDate').value, data });
    Sales.refreshLock();
    overview(q);
  }
  function credit(ref) {
    const record = store().returns.get(ref);
    check(record && !creditFor(Sales.snapshot(), ref), 'Le retour est absent ou déjà rapproché.');
    Sales.handle('newCredit', { dataset: { key: record.invoice, returnRef: ref } });
    $('adjAmount').value = Supply.eur(record.gross);
    $('adjAmount').readOnly = true;
    $('adjDate').value = later(record.date, day());
    $('reason').value = 'Retour ' + record.ref + ' · ' + record.slip;
  }
  function download(ref) {
    const { q, order } = pending;
    const record =
      ref === order.ref ? order : [...order.slips, ...order.returns].find((s) => s.ref === ref);
    const entries =
      record === order
        ? order.lines.filter((l) => l.qty).map((l) => [l.index, l.qty])
        : [...record.quantities];
    const titleText =
      record === order ? 'Commande client' : record.slip ? 'Retour client' : 'Bon de livraison';
    const html =
      '<!doctype html><html lang="fr"><head><meta charset="utf-8"><title>' +
      titleText +
      ' ' +
      esc(ref) +
      '</title>' +
      '<style>body{font:15px/1.5 system-ui;color:#192f34;padding:4%;max-width:980px;margin:auto}h1{border-bottom:3px solid #066649}table{border-collapse:collapse;width:100%;margin:2em auto}tr{break-inside:avoid}th,td{text-align:left;padding:.6em;border-bottom:1px solid #bbc9c6;overflow-wrap:anywhere}th:last-child,td:last-child{text-align:right}</style></head>' +
      '<body><h1>' +
      titleText +
      ' ' +
      statusText(record) +
      '</h1><p>' +
      esc(q.business + ' · ' + q.client + ' · ' + q.site) +
      '</p><p>' +
      esc(
        'Devis ' +
          q.ref +
          ' · Commande ' +
          order.ref +
          (record.slip ? ' · ' + record.slip + ' · Facture ' + record.invoice : ''),
      ) +
      '</p>' +
      table(
        ['Libellé', 'Quantité'],
        entries.map(([i, n]) => [title(order.lines[i]), numeric(n, order.lines[i])]),
      ) +
      (record === order ? order.discounts.map((d) =>
        '<p>Moins-value au devis · ' + esc(d.reason) + ' · ' + money(-d.amount) + ' HT</p>').join('') : '') +
      '<strong>' +
      money(record === order ? order.total.gross : record.gross) +
      ' TTC</strong><p>Simulation BatiCraft · Bon à contrôler avant tout usage.</p></body></html>';
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([html], { type: 'text/html;charset=utf-8' }));
    a.download = record.ref + '.html';
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 10000);
  }
  function handle(k, el) {
    const key = el?.dataset.key || '';
    try {
      switch (k) {
        case 'delivery':
          overview(key ? Sales.snapshot().papers.get(key).quote : doc);
          break;
        case 'dlOrder':
          form('order');
          break;
        case 'dlShip':
          form('ship');
          break;
        case 'dlReturn':
          form('return', key);
          break;
        case 'dlSave':
          save();
          break;
        case 'dlInvoice':
          Sales.handle('transferIndex', { dataset: { key: String(docs.indexOf(pending.q)) } });
          break;
        case 'dlCredit':
          credit(key);
          break;
        case 'dlBack':
          overview(pending.q);
          break;
        case 'dlPrint':
          download(key);
          break;
        default:
          return false;
      }
    } catch (error) {
      if ($('dlError')) {
        $('dlError').textContent = error.message;
        $('dlError').scrollIntoView?.({ block: 'center' });
      } else tell(error.message);
    }
    return true;
  }
  return { create, apply, validate, origins, basis, handle };
})();
