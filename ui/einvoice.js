'use strict';
// EDI-001 à 004, PFA-001. Simulation interne hors ligne, sans protocole
// externe. Le XML reflète les montants de la pièce et le routage du dépôt.
// Aucun solde actualisé ni donnée de règlement dans le fichier.
const Einvoice = (() => {
  const { check, sum } = SalesBook;
  const amount = (n) => Supply.eur(n).replace(',', '.');
  const quantity = (q) => Supply.qty(scaled(q, 3)).replace(',', '.');
  const percent = (p) => amount(scaled(p, 2));
  function xmlText(value) {
    const text = String(value);
    check(
      !/[\x00-\x08\x0B\x0C\x0E-\x1F\uD800-\uDFFF\uFFFE\uFFFF]/u.test(text),
      'Un caractère de la pièce est incompatible avec le XML.',
    );
    return text.replace(
      /[<>&"'\r]/g,
      (c) =>
        ({ '<': '&lt;', '>': '&gt;', '&': '&amp;', '"': '&quot;', "'": '&apos;', '\r': '&#13;' })[
          c
        ],
    );
  }
  const element = (key, value) => '<' + key + '>' + xmlText(value) + '</' + key + '>';
  const channel = (target) => (target.commitment ? 'Commande publique' : 'Standard');
  function context(inv, inventory) {
    check(
      ['invoice', 'progress'].includes(inv?.kind),
      'Choisissez une facture client ou une situation.',
    );
    const events = inventory.filings.filter((e) => e.invoice === inv.ref);
    // La fiche du devis d’origine sert à ses versions tant qu’elles n’ont pas la leur.
    const card =
      inventory.contacts.get(inv.quote.ref) ||
      inventory.contacts.get(Sales.snapshot()?.root?.(inv.quote.ref));
    const address = events[0] || card;
    return {
      inv,
      events,
      target: {
        billing: address?.billing || '',
        delivery: address?.delivery || '',
        commitment: events[0]?.commitment || '',
      },
    };
  }
  function validate(inv) {
    check(
      ['invoice', 'progress'].includes(inv?.kind) && inv.rows.length,
      'Cette pièce ne contient pas de lignes de facturation prises en charge.',
    );
    check(
      sum(inv.rows, (r) => r.net) === inv.ht &&
        sum(inv.taxes, (t) => t.ht) === inv.ht &&
        sum(inv.taxes, (t) => t.vat) === inv.vat &&
        inv.ht + inv.vat === inv.gross &&
        inv.gross - inv.deposit === inv.due &&
        sum(inv.advances, (a) => a.amount) === inv.deposit,
      'Écart entre les lignes, les totaux ou les acomptes de la pièce.',
    );
    const bases = new Map();
    for (const row of inv.rows) {
      check(
        row.unit &&
          scaled(row.q, 3) > 0n &&
          scaled(row.price, 2) >= 0n &&
          scaled(row.disc, 2) >= 0n &&
          scaled(row.disc, 2) <= 10000n &&
          scaled(row.tax, 2) >= 0n,
        'Simulez une pièce sans lignes masquées, avec quantité, unité, prix, remise et taux visibles.',
      );
      bases.set(row.tax, (bases.get(row.tax) || 0n) + row.net);
    }
    for (const t of inv.taxes) {
      check(
        bases.get(t.rate) === t.ht && t.ht + t.vat === t.ttc,
        'La ventilation de TVA ne correspond pas aux lignes.',
      );
      bases.delete(t.rate);
    }
    check(!bases.size, 'Il manque un taux dans la ventilation de TVA.');
  }
  function xml(inv, target, deliveries) {
    validate(inv);
    check(
      target.billing,
      'Complétez l’adresse de facturation dans la fiche client avant de poursuivre.',
    );
    const q = inv.quote;
    const lines = inv.rows.map(
      (r, index) =>
        '    <Ligne numero="' +
        (index + 1) +
        '">' +
        element('Lot', r.group) +
        (r.amendment ? element('Avenant', r.amendment) : '') +
        element('Reference', r.ref) +
        element('Designation', r.name) +
        element('QuantiteMarche', quantity(r.q)) +
        (r.toBps == null ? '' : '<AvancementPoste>' +
          element('PrecedentPourcent', amount(BigInt(r.fromBps))) +
          element('CumulePourcent', amount(BigInt(r.toBps))) +
          (r.offsetOnly ? element('CompenseParMoinsValue', 'oui') : '') + '</AvancementPoste>') +
        element('Unite', r.unit) +
        element('PrixUnitaireHT', amount((r.deduction || r.reduction ? -1n : 1n) * scaled(r.price, 2))) +
        element('RemisePourcent', percent(r.disc)) +
        element('TauxTVA', percent(r.tax)) +
        element('HT', amount(r.net)) +
        (deliveries && typeof Fulfilment !== 'undefined'
          ? Fulfilment.origins(deliveries, inv, index)
              .map(
                (origin) =>
                  '<Livraison>' +
                  element('Bon', origin.ref) +
                  element('Quantite', Supply.qty(origin.qty).replace(',', '.')) +
                  '</Livraison>',
              )
              .join('')
          : '') +
        '</Ligne>',
    );
    const taxes = inv.taxes.map(
      (t) =>
        '    <Taux>' +
        element('Pourcent', percent(t.rate)) +
        element('HT', amount(t.ht)) +
        element('TVA', amount(t.vat)) +
        element('TTC', amount(t.ttc)) +
        '</Taux>',
    );
    return [
      '<?xml version="1.0" encoding="UTF-8"?>',
      '<BatiCraftSimulation version="1" devise="EUR">',
      '  ' + element('Usage', 'Exercice hors ligne. Ne pas émettre.'),
      '  <Piece>' +
        element('Numero', inv.ref) +
        element('Date', inv.date) +
        element('Nature', inv.label) +
        element('Devis', q.ref) +
        element('Entreprise', q.business) +
        element('Client', q.client) +
        element('CodeClient', inv.party) +
        '</Piece>',
      '  <Destination>' +
        element('Canal', channel(target)) +
        element('Engagement', target.commitment) +
        element('Facturation', target.billing) +
        element('Livraison', target.delivery) +
        '</Destination>',
      ...(inv.kind === 'progress'
        ? [
            '  <Avancement>' +
              element('PrecedentPourcent', percent(inv.previous)) +
              element('CumulePourcent', percent(inv.percent)) +
              '</Avancement>',
          ]
        : []),
      '  <Lignes>',
      ...lines,
      '  </Lignes>',
      '  <Ventilation>',
      ...taxes,
      '  </Ventilation>',
      '  <Totaux>' +
        element('HT', amount(inv.ht)) +
        element('TVA', amount(inv.vat)) +
        element('TTC', amount(inv.gross)) +
        element('Acomptes', amount(inv.deposit)) +
        element('NetInitial', amount(inv.due)) +
        '</Totaux>',
      '</BatiCraftSimulation>',
    ].join('\n');
  }
  function route(target, publicOrder, commitment) {
    const value = publicOrder ? commitment.trim() : '';
    check(
      !publicOrder || value,
      'Saisissez la référence d’engagement pour cette simulation de commande publique.',
    );
    check(
      value.length <= 140 && !/[\x00-\x1f\x7f]/.test(value),
      'Vérifiez la référence d’engagement.',
    );
    return { ...target, commitment: value };
  }
  function transition(ctx, state, date, target, reason = '') {
    const { events, inv } = ctx;
    const first = state === 'filed';
    check(
      first
        ? events.length === 0
        : state === 'rejected' && events.length === 1 && events[0].state === 'filed',
      'Une seule simulation de dépôt suivie d’un rejet est possible pour cette pièce.',
    );
    check(
      SalesBook.isDate(date) && date >= (events[0]?.date || inv.date),
      'Vérifiez la date de la simulation.',
    );
    check(first || reason.trim(), 'Saisissez le motif du rejet.');
    const address = first ? target : ctx.target;
    check(
      address.billing === ctx.target.billing && address.delivery === ctx.target.delivery,
      'Vérifiez les adresses de la fiche client.',
    );
    xml(inv, address);
    return {
      op: 'filing',
      invoice: inv.ref,
      state,
      date,
      billing: address.billing,
      delivery: address.delivery,
      commitment: address.commitment,
      reason: first ? '' : reason.trim(),
    };
  }

  let pending;
  const detail = (label, value, id = '') =>
    '<div><dt>' +
    esc(label) +
    '</dt><dd' +
    (id ? ' id="' + id + '"' : '') +
    '>' +
    esc(value || '—') +
    '</dd></div>';
  const total = (label, n) => detail(label, monetary(n));
  const step = (e) =>
    '<li><b>' +
    esc(e.state === 'filed' ? 'Dépôt simulé' : 'Rejet simulé') +
    '</b><span>' +
    esc(e.ref + ' · ' + dateText(e.date)) +
    '</span>' +
    (e.reason ? '<p>' + esc(e.reason) + '</p>' : '') +
    '</li>';
  function breakdown(inv) {
    const progress = inv.kind === 'progress';
    const headings = [
      'Réf. et désignation',
      progress ? 'Qté marché' : 'Quantité',
      'Unité',
      'PU HT',
      'Remise',
      'Taux TVA',
      progress ? 'HT période' : 'Net HT',
    ];
    const rows = inv.rows.map((r) => [
      r.name + (r.ref ? ' · ' + r.ref : '') +
        (r.toBps == null ? '' : r.offsetOnly ? ' · Compensé par les moins-values' :
          ' · ' + Supply.eur(BigInt(r.fromBps)) + ' % → ' + Supply.eur(BigInt(r.toBps)) + ' %'),
      r.q,
      r.unit,
      r.price ? (r.deduction || r.reduction ? '−' : '') + r.price + ' €' : '—',
      r.disc ? r.disc + ' %' : '—',
      r.tax + ' %',
      monetary(r.net),
    ]);
    return (
      '<details class="eiLines"><summary>' +
      inv.rows.length +
      ' ligne(s) · Vérifier les montants</summary>' +
      (progress
        ? '<p>Avancement cumulé de ' +
          esc(inv.previous) +
          ' % à ' +
          esc(inv.percent) +
          ' %. Les quantités sont celles du marché. Les montants HT concernent la période.</p>'
        : '') +
      '<div class="hubScroll" role="region" aria-label="Détail des lignes" tabindex="0"><table class="hubTable"><thead><tr>' +
      headings.map((h) => '<th scope="col">' + h + '</th>').join('') +
      '</tr></thead><tbody>' +
      rows
        .map((row) => '<tr>' + row.map((value) => '<td>' + esc(value) + '</td>').join('') + '</tr>')
        .join('') +
      '</tbody></table></div>' +
      inv.taxes
        .map(
          (t) =>
            '<p>' +
            esc(
              'Taux ' +
                t.rate +
                ' % · Base ' +
                monetary(t.ht) +
                ' · TVA ' +
                monetary(t.vat) +
                ' · TTC ' +
                monetary(t.ttc),
            ) +
            '</p>',
        )
        .join('') +
      '</details>'
    );
  }
  function open(ref) {
    const inv = Sales.snapshot().papers.get(ref);
    pending = context(inv, Sales.supply());
    const { events, target } = pending;
    const current = events.at(-1),
      filed = !!current,
      closed = current?.state === 'rejected';
    const date = [day(), current?.date || inv.date].sort().at(-1);
    const controls = filed
      ? '<dl class="eiGrid">' +
        detail('Circuit simulé', channel(target)) +
        detail('Engagement', target.commitment) +
        '</dl>'
      : '<div class="eiGrid"><label>Circuit de simulation<select id="eiMode"><option value="standard">Standard</option><option value="public">Commande publique · Chorus Pro</option></select></label>' +
        '<label id="eiPublic" hidden>Référence d’engagement<input id="eiCommitment" maxlength="140" placeholder="Référence fictive"></label></div>';
    const status = closed ? 'Rejet simulé' : filed ? 'Dépôt simulé' : 'En préparation';
    const dates = closed
      ? ''
      : '<div class="eiGrid"><label>Date du ' +
        (filed ? 'rejet' : 'dépôt') +
        '<input type="date" id="eiDate" value="' +
        esc(date) +
        '"></label>' +
        (filed
          ? '<label>Motif du rejet<input id="eiReason" maxlength="140" placeholder="Motif fictif"></label>'
          : '') +
        '</div>';
    show(
      'Facturation électronique · ' + ref,
      '<div class="eiForm"><p class="eiNotice"><strong>Simulation hors ligne.</strong> Le fichier XML interne BatiCraft sert à comparer les données de la facture. Aucun fichier Factur-X ni dépôt réel sur une plateforme.</p>' +
        '<div class="eiHeader"><strong>' +
        esc(inv.quote.client + ' · ' + inv.label) +
        '</strong><span class="hubTag ' +
        (closed ? 'over' : '') +
        '" id="eiStatus">' +
        status +
        '</span></div>' +
        '<dl class="eiGrid eiTotals" id="eiTotals">' +
        total('Total HT', inv.ht) +
        total('TVA', inv.vat) +
        total('Total TTC', inv.gross) +
        total('Acomptes', inv.deposit) +
        total('Net initial', inv.due) +
        '</dl>' +
        breakdown(inv) +
        '<div class="eiHeader"><h3>Adresses de routage</h3>' +
        (filed
          ? '<small>Conservées depuis le premier dépôt</small>'
          : btn(
              'contacts',
              'Fiche client',
              'users',
              'hubLink',
              'data-key="' + esc(inv.quote.ref) + '"',
            )) +
        '</div>' +
        '<dl class="eiGrid">' +
        detail('Facturation', target.billing, 'eiBilling') +
        detail('Livraison', target.delivery, 'eiDelivery') +
        '</dl>' +
        controls +
        '<div class="eiHeader"><h3>Fichier de comparaison</h3>' +
        btn('eiExport', 'Télécharger le XML de simulation', 'download', 'btn') +
        '</div>' +
        '<details><summary>Voir le contenu XML</summary><pre id="eiXml"></pre></details>' +
        (filed ? '<ol id="eiHistory">' + events.map(step).join('') + '</ol>' : '') +
        dates +
        '<p class="error" role="alert" id="eiError"></p></div>',
      closed ? '' : filed ? 'eiReject' : 'eiFile',
      closed ? '' : filed ? 'Simuler un rejet' : 'Simuler le dépôt',
      true,
    );
    modal.className = 'eiDialog';
    if (!filed) {
      $('eiMode').onchange = () => {
        $('eiPublic').hidden = $('eiMode').value !== 'public';
        preview();
      };
      $('eiCommitment').oninput = preview;
    }
    preview();
  }
  function target() {
    if (pending.events.length) return pending.target;
    return route(pending.target, $('eiMode').value === 'public', $('eiCommitment').value);
  }
  function preview() {
    try {
      $('eiXml').textContent = xml(pending.inv, target(), Sales.supply().deliveries);
      $('eiError').textContent = '';
    } catch (error) {
      $('eiXml').textContent = '';
      $('eiError').textContent = error.message;
    }
  }
  function download() {
    const body = xml(pending.inv, target(), Sales.supply().deliveries);
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([body], { type: 'application/xml;charset=utf-8' }));
    a.download = 'Simulation-BatiCraft-' + pending.inv.ref + '.xml';
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 10000);
  }
  function post(state) {
    const next = transition(
      pending,
      state,
      $('eiDate').value,
      target(),
      $('eiReason')?.value || '',
    );
    Sales.postSupply({ ...next, ref: Supply.next('DEP') });
    open(next.invoice);
  }
  function handle(k, el) {
    try {
      switch (k) {
        case 'einvoice':
          open(el.dataset.key);
          break;
        case 'eiFile':
          post('filed');
          break;
        case 'eiReject':
          post('rejected');
          break;
        case 'eiExport':
          download();
          break;
        default:
          return false;
      }
    } catch (error) {
      const alert = $('eiError');
      if (!alert) tell(error.message);
      else {
        alert.textContent = error.message;
        alert.scrollIntoView?.({ block: 'center' });
      }
    }
    return true;
  }
  return { handle, context, transition, xml, route };
})();
