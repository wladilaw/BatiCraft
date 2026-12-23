'use strict';
// FAC-001 / REG-001 / REG-004. Vue de lecture du journal, jamais de total importé.
const InvoiceBatch = (() => {
  const canceled = (i) => !!(i.canceled || i.voided || i.replacedBy);
  const debt = (i) => !canceled(i) && (i.kind === 'invoice' || i.kind === 'progress');
  const sales = (i) => debt(i) ? i.gross : i.kind === 'credit' && !i.full ? -i.gross : 0n;
  const sign = (i) => i.kind === 'credit' || i.kind === 'reversal' ? -1n : 1n;
  const late = (d, today) => d.balance > 0n && !d.pending && d.date < today;
  const due = (i) => !debt(i) ? '' : i.dues.reduce((date, d) =>
    d.balance > 0n && !d.pending && (!date || d.date < date) ? d.date : date, '');
  const overdue = (i, today) => !debt(i) ? 0n : i.dues.reduce((n, d) => n + (late(d, today) ? d.balance : 0n), 0n);
  const canPay = (list, today) => list.length > 0 && list.every((i) =>
    i.party === list[0].party && debt(i) && France.contactKey(i.quote) === France.contactKey(list[0].quote) &&
    i.dues.some((d) => d.balance > 0n && !d.pending && (!d.retained || d.date <= today)));
  const compare = (a, b) => a === b ? 0 : a < b ? -1 : 1;
  function select(rows, {state, from, until, sort}, today) {
    const list = rows.filter((i) => (!from || i.date >= from) && (!until || i.date <= until) && (
      state === 'all' || i.kind === state ||
      (state === 'canceled' && canceled(i)) ||
      (state === 'late' && debt(i) && i.dues.some((d) => late(d, today))) ||
      (state === 'retained' && debt(i) && i.dues.some((d) => d.retained && d.balance)) ||
      (state === 'paid' && debt(i) && !i.balance) ||
      (state === 'unpaid' && debt(i) && i.balance > 0n) ||
      (state === 'partial' && debt(i) && i.paid > 0n && i.balance > 0n)
    ));
    const order = {
      recent: (a, b) => compare(b.date, a.date),
      oldest: (a, b) => compare(a.date, b.date),
      client: (a, b) => a.quote.client.localeCompare(b.quote.client, 'fr'),
      due: (a, b) => compare(due(a) || '~', due(b) || '~'),
      balance: (a, b) => compare(debt(b) ? b.balance : 0n, debt(a) ? a.balance : 0n),
    };
    return list.sort(order[sort] || order.recent);
  }
  function totals(list, today) {
    const result = {gross: 0n, deposits: 0n, liveDeposits: 0n, credits: 0n, balance: 0n, late: 0n};
    for (const i of list) {
      // Ne pas compter deux fois les acomptes dans les ventes.
      // L’ancienne facture et son avoir total se neutralisent, même filtrés séparément.
      result.gross += sales(i);
      if (i.kind === 'deposit' || i.kind === 'reversal') result.deposits += sign(i) * i.gross;
      if (i.kind === 'deposit' && !canceled(i)) result.liveDeposits += i.gross;
      if (i.kind === 'credit') result.credits += i.balance;
      if (debt(i)) {
        result.balance += i.balance;
        result.late += overdue(i, today);
      }
    }
    return result;
  }

  // Colonnes textuelles délimitées et neutralisées, nombres signés en euros.
  const cell = (value) => {
    if (typeof value === 'bigint') {
      const n = value < 0n ? -value : value;
      return (value < 0n ? '-' : '') + String(n / 100n) + ',' + String(n % 100n).padStart(2, '0');
    }
    const s = String(value || '').replace(/[\u0000-\u001f\u007f\u2028\u2029]/g, ' ');
    const safe = /^[\s\u200b-\u200f]*[=+\-@＝＋－＠]/.test(s) ? "'" + s : s;
    return '"' + safe.replaceAll('"', '""') + '"';
  };
  function csv(list, today) {
    const rows = [
      ['Pièce', 'Date', 'Type', 'Devis', 'Tiers', 'Client', 'Chantier', 'Lieu', 'Pièce liée',
        'HT signé', 'TVA signée', 'TTC signé', 'Ventes TTC hors acomptes', 'Acomptes déduits',
        'Avoir disponible', 'Reste dû', 'Dont en retard', 'Échéance ouverte', 'Annulée par', 'Remplace', 'Remplacée par', 'Dernier envoi', 'Acompte actif'],
      ...list.map((i) => [
        i.ref, i.date, i.label, i.quote.direct ? '' : i.quote.ref, i.party, i.quote.client, i.quote.title, i.quote.site,
        i.source, sign(i) * i.ht, sign(i) * i.vat, sign(i) * i.gross,
        sales(i), debt(i) ? i.deposit : 0n,
        i.kind === 'credit' ? i.balance : 0n, debt(i) ? i.balance : 0n, overdue(i, today),
        due(i), i.voided || i.canceled, i.replaces?.ref, i.replacedBy, i.sent?.at(-1)?.date,
        i.kind === 'deposit' && !canceled(i) ? i.gross : 0n,
      ]),
    ];
    return '\uFEFF' + rows.map(row => row.map(cell).join(';')).join('\r\n') + '\r\n';
  }
  function download(list) {
    const anchor = document.createElement('a');
    anchor.download = 'BatiCraft-factures-clients-' + day() + '.csv';
    anchor.href = URL.createObjectURL(new Blob([csv(list, day())], {type:'text/csv;charset=utf-8'}));
    anchor.click();
    setTimeout(() => URL.revokeObjectURL(anchor.href), 30000);
  }
  function tools(inp, menu) {
    return '<div class="filterBar ibFilters">' +
      inp('ibFrom', 'Facturée du', '', 'date') + inp('ibUntil', 'Au', '', 'date') +
      menu('ibSort', 'Trier par', [['recent','Plus récentes'], ['oldest','Plus anciennes'],
        ['client','Client A–Z'], ['due','Échéance proche'], ['balance','Reste dû décroissant']], 'recent') +
      '<button class="btn" type="button" id="ibReset">Réinitialiser</button></div>' +
      '<div class="ibTools"><span id="ibCount" aria-live="polite"></span>' +
      '<button type="button" id="ibClear" class="saleLink">Désélectionner</button>' +
      '<div class="spacer"></div><button type="button" id="ibPay" class="btn">Régler la sélection</button>' +
      '<button type="button" id="ibCsv" class="btn" title="Exporter les pièces cochées en clair">' +
      icon('download') + 'CSV</button><button type="button" id="ibPreview" class="btn ink">' +
      icon('print') + 'Imprimer / PDF</button></div>';
  }
  const follow = (ref) => btn('followInvoice', 'Suivi', '', 'saleLink',
    'data-key="' + esc(ref) + '" title="Courrier, relance et historique"');
  function row(i, link, status, checked) {
    const hint = canceled(i) || typeof FollowUp === 'undefined' ? '' : FollowUp.hint('invoice', i.ref);
    const date = due(i);
    const quick = canPay([i], day()) ? link(i.ref, 'settle', 'Régler') : '';
    return [
      '<input type="checkbox" class="ibCheck" value="' + esc(i.ref) + '" aria-label="Sélectionner ' +
        esc(i.ref) + '" ' + (checked ? 'checked' : '') + '>',
      link(i.ref) + '<small>' + dateText(i.date) + '</small>',
      esc(i.quote.client) + '<small>' + link(i.ref, 'sourceQuote', i.quote.direct ? 'Voir la saisie' : i.quote.ref) + ' · ' +
        esc(i.quote.site || i.quote.title) + '</small>',
      esc(i.label) + (i.percent ? ' · ' + esc(i.percent) + ' %' : '') +
        (i.source ? '<small>' + esc(i.source) + '</small>' : '') +
        (i.replaces ? '<small>Remplace ' + esc(i.replaces.ref) + '</small>' : '') +
        (i.replacedBy ? '<small>Voir ' + esc(i.replacedBy) + '</small>' : ''),
      monetary(sign(i) * i.gross) + (i.deposit ? '<small>Ac. déduit ' + monetary(i.deposit) + '</small>' : ''),
      debt(i) ? monetary(i.balance) : i.kind === 'credit' ? '—<small>Crédit ' + monetary(i.balance) + '</small>' : '—',
      status(i) + (date ? '<small>' + dateText(date) + '</small>' : '') + hint +
        (i.sent?.length ? '<small>Envoyée le ' + dateText(i.sent.at(-1).date) + '</small>' : ''),
      '<div class="ibActions">' + quick + follow(i.ref) + '</div>',
    ];
  }
  function draftRow({quote: d, idx}, tag) {
    const total = Hub.quote(d);
    return [
      '',
      btn('switch', d.ref, '', 'saleLink', 'data-idx="' + idx + '"') + '<small>' + dateText(d.date) + '</small>',
      esc(d.client) + '<small>' + esc(d.site || d.title) + '</small>',
      'Facture directe',
      total ? monetary(total.ttc) : 'À compléter',
      '—',
      tag('À valider', 'partial'),
      '',
    ];
  }
  function directory({data, link, tag, status, payment, hasPapers}) {
    const picked = new Set();
    let visible = [], draftCount = 0;
    const selection = () => visible.filter(i => picked.has(i.ref));
    function summary() {
      const list = selection();
      const n = list.length;
      const all = $('ibAll');
      if (all) {
        all.checked = n === visible.length;
        all.indeterminate = n > 0 && n < visible.length;
      }
      $('ibCount').textContent = (n ? n + ' sur ' + visible.length + ' en sélection' :
        visible.length + (visible.length > 1 ? ' pièces' : ' pièce')) +
        (draftCount ? ' · ' + draftCount + ' à valider, hors totaux' : '');
      $('ibClear').hidden = !n;
      $('ibCsv').disabled = $('ibPreview').disabled = !n;
      $('ibPay').disabled = !canPay(list, day());
      $('ibPay').title = 'Cochez les factures à régler d’un seul client, hors retenues futures ou à confirmer.';
      const t = totals(n ? list : visible, day());
      const amount = (label, value) => '<span>' + label + ' <b>' + monetary(value) + '</b></span>';
      $('saleTotals').innerHTML = '<small>' + (n ? 'Sélection' : 'Liste filtrée') + '</small>' +
        amount('Ventes TTC hors acomptes', t.gross) +
        (t.liveDeposits ? amount('Acomptes actifs', t.liveDeposits) : '') +
        amount('Avoirs disponibles', t.credits) + amount('Reste à encaisser', t.balance) +
        amount('Dont en retard', t.late);
    }
    $('ibClear').onclick = () => {
      picked.clear();
      $('saleRows').querySelectorAll('.ibCheck').forEach(el => {el.checked = false;});
      summary();
    };
    $('ibCsv').onclick = () => download(selection());
    $('ibPay').onclick = () => {
      const list = selection();
      if (!canPay(list, day())) return;
      try { payment(list[0].ref, '', '', new Set(list.map(i => i.ref))); }
      catch (error) { tell(error.message); }
    };
    $('ibPreview').onclick = () => {
      const list = selection();
      if (!list.length) return;
      const count = new Set(list.map(i => JSON.stringify([i.party, France.contactKey(i.quote)]))).size;
      const alert = count > 1 ?
        '<p class="notice">Ce lot contient les pièces de ' + count +
        ' clients. Réservez ce PDF à un usage interne.</p>' : '';
      show('Aperçu de la sélection · ' + list.length,
        alert + '<div id="ibSheets">' + list.map(invoiceSheet).join('') + '</div>',
        'printBatch', 'Imprimer / PDF', true);
    };
    return function render(rows, state, sortOnly) {
      if (!sortOnly) picked.clear();
      const from = $('ibFrom').value, until = $('ibUntil').value;
      const invalid = from && until && from > until;
      const displayed = invalid ? [] : select(rows, {state, from, until, sort: $('ibSort').value}, day());
      // Aucune action groupée, aucun calcul financier sur une saisie provisoire.
      visible = displayed.filter(i => i.kind !== 'draft');
      draftCount = displayed.length - visible.length;
      $('saleRows').innerHTML = data([
        visible.length ? '<input type="checkbox" id="ibAll" aria-label="Sélectionner toutes les pièces filtrées">' : '',
        'Pièce / Date', 'Client / Devis', 'Type', 'TTC', 'Reste dû', 'État / Échéance', 'Actions',
      ], displayed.map(i => i.kind === 'draft' ? draftRow(i, tag) : row(i, link, status, picked.has(i.ref))),
      invalid ? 'La date de début doit précéder la date de fin.' :
        hasPapers ? 'Aucun résultat pour ces filtres.' : 'Transférez un devis pour créer une première facture de simulation.');
      if ($('ibAll')) {
        $('ibAll').onchange = (e) => {
          const checked = e.target.checked;
          $('saleRows').querySelectorAll('.ibCheck').forEach(el => {
            el.checked = checked;
            if (checked) picked.add(el.value);
            else picked.delete(el.value);
          });
          summary();
        };
        $('saleRows').querySelectorAll('.ibCheck').forEach(el => {
          el.onchange = () => {
            if (el.checked) picked.add(el.value);
            else picked.delete(el.value);
            summary();
          };
        });
      }
      summary();
    };
  }
  return {directory, tools, follow, csv, cell, totals, select, canPay};
})();
