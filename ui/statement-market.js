'use strict';
// FAC-013 et FAC-020. État de toute la chaîne de situations du devis,
// y compris lorsque le point d'entrée est une pièce intermédiaire.
const MarketStatement = (() => {
  const {check, sum} = SalesBook;
  const total = (list, key) => sum(list, row => row[key]);
  const triple = taxes => [total(taxes, 'ht'), total(taxes, 'vat'), total(taxes, 'ttc')];
  const minus = (a, b) => a.map((n, i) => n - b[i]);
  const by = (rows, flag) => sum(rows, d => flag(d) ? d.balance : 0n);

  function report(book, ref, today) {
    const source = book.papers.get(ref);
    check(source?.kind === 'progress', 'Sélectionnez une situation de travaux.');
    const q = source.quote, chain = book.chains.get(q.ref);
    const start = triple(SalesBook.quotation(wasm, q).taxes);
    const revised = triple(chain.base.taxes);
    const amendments = minus(revised, start);
    const posts = new Map(chain.base.rows.filter(r => r.amendment).map(r => [r.amendment, r.net]));
    const extras = (chain.extras || []).map(x => ({
      ref: x.ref, date: x.approved, name: x.name, ht: posts.get(x.ref),
    }));
    check(total(extras, 'ht') === amendments[0], 'Vérifiez les avenants du marché.');
    const invoices = [...book.papers.values()].filter(i => i.kind === 'progress' && i.quote.ref === q.ref);
    const refs = new Set(invoices.map(i => i.ref));
    const credits = [...book.papers.values()].filter(i => i.kind === 'credit' && refs.has(i.source));
    const allocations = new Map();
    for (const receipt of book.receipts.values()) {
      if (receipt.voided || receipt.op !== 'payment') continue;
      for (const p of receipt.parts) {
        if (!refs.has(p.invoice)) continue;
        if (!allocations.has(p.id)) allocations.set(p.id, []);
        allocations.get(p.id).push({ref: receipt.ref, date: receipt.date, mode: receipt.mode,
          credit: receipt.credit, amount: p.amount, id: p.id});
      }
    }
    const used = new Map();
    let cumulative = 0n, cumulativeHt = 0n;
    const stages = invoices.map(inv => {
      for (const a of inv.advances) used.set(a.ref, (used.get(a.ref) || 0n) + a.amount);
      const payments = inv.dues.flatMap(d => allocations.get(d.id) || []);
      const applied = sum(payments, p => p.credit ? p.amount : 0n);
      const paid = sum(payments, p => p.credit ? 0n : p.amount);
      const held = by(inv.dues, d => d.retained);
      const pending = by(inv.dues, d => d.retained && d.pending);
      const overdue = by(inv.dues, d => !d.pending && d.date < today);
      check(inv.deposit + applied + paid + inv.balance === inv.gross &&
        total(inv.dues, 'balance') === inv.balance, 'Vérifiez les imputations de ' + inv.ref + '.');
      cumulative += inv.gross;
      cumulativeHt += inv.ht;
      return {inv, cumulative, cumulativeHt, cumulativeVat: cumulative - cumulativeHt,
        payments, paid, applied, held, pending, overdue};
    });
    const advances = chain.advances.filter(a => !a.voided).map(a => ({
      ref: a.ref, date: a.date, received: a.gross, deducted: used.get(a.ref) || 0n,
    }));
    const received = total(advances, 'received'), deposit = total(invoices, 'deposit');
    check(total(advances, 'deducted') === deposit && advances.every(a => a.received >= a.deducted),
      'Les acomptes reçus et déduits ne concordent pas.');
    const billed = [total(invoices, 'ht'), total(invoices, 'vat'), cumulative];
    // La dernière pièce inclut la moins-value du solde. Conserver les arrondis
    // de TVA du journal au lieu de recalculer la taxe sur la seule réduction.
    const delta = minus(revised, billed);
    const final = chain.final;
    if (final) check(delta[0] === sum(invoices, i => i.deduction?.amount || 0n) && received === deposit,
      'Vérifiez le solde du marché et les acomptes.');
    const remaining = final ? [0n, 0n, 0n] : delta;
    return {
      q, today, final, start, revised, amendments, extras, billed, remaining,
      deduction: final ? minus(billed, revised) : [0n, 0n, 0n],
      stages, advances, credits, received, deposit, outstanding: total(invoices, 'balance'),
      paid: total(stages, 'paid'), applied: total(stages, 'applied'), held: total(stages, 'held'),
      pending: total(stages, 'pending'), overdue: total(stages, 'overdue'),
      available: total(credits, 'balance'),
    };
  }
  const title = s => s.final ? 'Décompte définitif' : 'Décompte provisoire';
  const cell = v => typeof v === 'bigint' ? monetary(v) : esc(v);
  function table(name, titles, rows) {
    if (!rows.length) return '';
    return '<div class="msTable" tabindex="0" role="region" aria-label="' + name + '">' +
      '<table><caption>' + name + '</caption><thead><tr>' +
      titles.map(t => '<th scope="col">' + t + '</th>').join('') + '</tr></thead><tbody>' +
      rows.map(row => '<tr>' + row.map((v, i) => i ? '<td>' + cell(v) + '</td>' :
        '<th scope="row">' + cell(v) + '</th>').join('') + '</tr>').join('') +
      '</tbody></table></div>';
  }
  function sheet(s) {
    const q = s.q;
    const card = (name, value) => '<div>' + name + '<strong>' + monetary(value) + '</strong></div>';
    const positions = [['Devis initial net', ...s.start]];
    if (s.extras.length) positions.push(['Avenants approuvés', ...s.amendments], ['Marché révisé', ...s.revised]);
    if (s.deduction[0]) positions.push(['Moins-value au solde', ...s.deduction]);
    positions.push(['Travaux facturés', ...s.billed], ['Reste à réaliser', ...s.remaining]);
    const dueRows = s.stages.flatMap(({inv}) => inv.dues.map(d => [
      d.id, dateText(d.date), d.retained ? (d.pending && d.balance ? 'Retenue à confirmer' : 'Retenue') :
        'Ordinaire', d.amount, d.amount - d.balance, d.balance,
    ]));
    return '<article class="page lh-page msPaper ' + documentAccent(q) + '" data-file="' +
      esc(title(s) + ' ' + q.ref + ' ' + s.today) + '"' + documentTone(q) + '>' +
      documentHeading(q, null, false, title(s)) +
      '<p>Ensemble des situations du devis ' + esc(q.ref) + ' jusqu’à ' +
      esc(s.stages.at(-1).inv.ref) + '. Simulation locale à ne pas émettre.</p>' +
      '<div class="msCards">' + card('Facturé TTC', s.billed[2]) +
      card('Reste à réaliser HT', s.remaining[0]) + card('Solde des situations TTC', s.outstanding) + '</div>' +
      table('Marché et travaux', ['Périmètre', 'HT', 'TVA', 'TTC'], positions) +
      table('Avenants', ['Référence', 'Accord', 'Travaux', 'Montant HT'],
        s.extras.map(a => [a.ref, dateText(a.date), a.name, a.ht])) +
      table('Moins-values déjà comprises', ['Pièce', 'Motif', 'Déduction HT'], [
        ...(q.deductions || []).map(d => [q.ref, d.reason, -BigInt(d.amount)]),
        ...s.stages.filter(({inv}) => inv.deduction).map(({inv}) => [inv.ref, inv.deduction.reason, -inv.deduction.amount]),
      ]) +
      table('Situations de travaux', ['Situation', 'Date', 'Cumul', 'HT période', 'TVA', 'TTC période'],
        s.stages.map(({inv: i}) => [i.ref, dateText(i.date), i.percent + ' %', i.ht, i.vat, i.gross])) +
      (s.stages.length > 1 ? table('Cumul après chaque situation', ['Situation', 'HT cumulé', 'TVA cumulée', 'TTC cumulé'],
        s.stages.map(x => [x.inv.ref, x.cumulativeHt, x.cumulativeVat, x.cumulative])) : '') +
      (s.extras.length ? '<p>Chaque taux cumulé se rapporte au marché en vigueur à la date de sa situation.</p>' : '') +
      table('Acomptes TTC', ['Acompte', 'Date', 'Reçu', 'Déduit', 'À déduire'],
        s.advances.map(a => [a.ref, dateText(a.date), a.received, a.deducted, a.received - a.deducted])) +
      table('Soldes par situation TTC', ['Situation', 'Facturé', 'Acomptes déduits', 'Versements', 'Avoirs imputés', 'Solde'],
        [...s.stages.map(({inv: i, paid, applied}) => [i.ref, i.gross, i.deposit, paid, applied, i.balance]),
          ['Total', s.billed[2], s.deposit, s.paid, s.applied, s.outstanding]]) +
      '<p>Le solde comprend ' + monetary(s.held) + ' de retenues ouvertes, dont ' + monetary(s.pending) +
      ' à confirmer. Échéances en retard hors retenues à confirmer au ' + dateText(s.today) + ' · ' + monetary(s.overdue) + '.</p>' +
      table('Avoirs émis sur le marché TTC', ['Avoir', 'Situation', 'Date', 'Émis', 'Utilisé tous marchés', 'Disponible'],
        s.credits.map(c => [c.ref, c.source, dateText(c.date), c.gross, c.paid, c.balance])) +
      (s.available ? '<p class="msAlert">Il reste ' + monetary(s.available) +
        ' d’avoirs à imputer. Vérifiez le compte client avant toute relance. Seuls les avoirs imputés réduisent les soldes.</p>' : '') +
      table('Échéances TTC', ['Échéance', 'Date', 'Nature', 'Montant', 'Affecté', 'Solde'], dueRows) +
      table('Affectations aux échéances TTC', ['Échéance', 'Règlement', 'Date', 'Mode ou avoir', 'Affecté'],
        s.stages.flatMap(x => x.payments.map(p => [p.id, p.ref, dateText(p.date), p.credit || p.mode, p.amount]))) +
      '<p>État du journal, y compris les opérations à date future. Document de travail sans valeur de facture ni de quittance.</p></article>';
  }

  // Une ligne par situation, sans ligne de total qui doublerait les sommes.
  function csv(s) {
    const rows = [
      ['Devis', 'Client', 'Chantier', 'Situation', 'Date', 'Avancement cumulé (%)', 'HT période', 'TVA période',
        'TTC période', 'TTC cumulé', 'Acomptes déduits', 'Versements', 'Avoirs imputés', 'Solde TTC',
        'Dont retenues', 'Dont retenues à confirmer', 'Dont échu hors retenues à confirmer', 'Date de contrôle', 'HT cumulé', 'TVA cumulée'],
      ...s.stages.map(x => [s.q.ref, s.q.client, s.q.title, x.inv.ref, x.inv.date, x.inv.percent, x.inv.ht,
        x.inv.vat, x.inv.gross, x.cumulative, x.inv.deposit, x.paid, x.applied, x.inv.balance,
        x.held, x.pending, x.overdue, s.today, x.cumulativeHt, x.cumulativeVat]),
    ];
    return '\uFEFF' + rows.map(row => row.map(InvoiceBatch.cell).join(';')).join('\r\n') + '\r\n';
  }
  function download(s) {
    const link = document.createElement('a');
    link.download = 'BatiCraft-decompte-' + s.q.ref.replace(/[^A-Za-z0-9._-]/g, '-') + '.csv';
    link.href = URL.createObjectURL(new Blob([csv(s)], {type:'text/csv;charset=utf-8'}));
    link.click();
    setTimeout(() => URL.revokeObjectURL(link.href), 30000);
  }
  function handle(k, el) {
    if (k !== 'marketStatement') return false;
    try {
      const s = report(Sales.snapshot(), el.dataset.key, day());
      const paper = sheet(s);
      show(title(s) + ' · ' + s.q.ref, paper);
      modal.className = 'msDialog';
      modal.insertAdjacentHTML('beforeend', '<div class="actions">' + btn('close', 'Fermer', '', 'btn') +
        '<button type="button" class="btn" id="msCsv">Exporter les situations CSV</button>' +
        '<button type="button" class="btn ink" id="msPrint">Imprimer le décompte</button></div>');
      $('msCsv').onclick = () => download(s);
      $('msPrint').onclick = () => {
        pendingPrint = () => paper;
        try { window.print(); } finally { pendingPrint = null; }
      };
    } catch (error) {
      show('Décompte du marché', '<p role="alert">' + esc(error.message) + '</p>');
    }
    return true;
  }
  return { handle, report, sheet, csv };
})();
