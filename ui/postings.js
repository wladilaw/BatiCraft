'use strict';
// CAB-002 · Écritures de travail du cabinet, reconstruites sans modifier les journaux.
// Les subdivisions sur six chiffres sont proposées à partir du plan ANC 2026.
// Le cabinet vérifie les comptes, l'exigibilité et la déductibilité de la TVA.
const Postings = (() => {
  const { check, sum, isDate } = SalesBook;
  const defaults = Object.freeze({
    client: '411000',
    vendor: '401000',
    sale: '704000',
    material: '601000',
    service: '605000',
    vatSale: '445710',
    vatBuy: '445660',
    bank: '512000',
    cash: '530000',
  });
  const labels = Object.freeze({
    client: 'Clients',
    vendor: 'Fournisseurs',
    sale: 'Travaux facturés',
    material: 'Achats de matières stockées',
    service: 'Travaux sous-traités',
    vatSale: 'TVA collectée',
    vatBuy: 'TVA sur autres biens et services',
    bank: 'Banque',
    cash: 'Caisse',
  });
  const max = 9007199254740991n;
  const amount = (n) => typeof n === 'bigint' && n >= 0n && n <= max;
  const keys = Object.keys(defaults);

  function validate(mapping) {
    check(
      mapping && typeof mapping === 'object' && !Array.isArray(mapping) &&
        Object.keys(mapping).length === keys.length,
      'Renseignez tous les comptes du cabinet, sans champ supplémentaire.',
    );
    const used = new Map();
    for (const k of keys) {
      const account = mapping[k];
      check(
        Object.hasOwn(mapping, k) && typeof account === 'string' && /^[1-9]\d{5,9}$/.test(account),
        labels[k] + ' · Utilisez un compte de 6 à 10 chiffres ne commençant pas par zéro.',
      );
      check(!used.has(account), labels[k] + ' · Compte déjà utilisé pour « ' + used.get(account) + ' ».');
      used.set(account, labels[k]);
    }
    return true;
  }

  function saleIssue(inv, book) {
    check(inv, 'Facture client introuvable.');
    if (inv.kind === 'deposit' || inv.kind === 'reversal')
      return 'Acompte ou annulation d’acompte à comptabiliser séparément.';
    const origin = inv.kind === 'credit' ? book.papers.get(inv.source) : inv;
    check(origin && ['invoice', 'progress'].includes(origin.kind), 'Facture d’origine invalide.');
    if (origin.deposit) return 'Déduction d’acompte sur ' + origin.ref + ' à ventiler.';
    if (origin.retained) return 'Retenue de garantie sur ' + origin.ref + ' à ventiler.';
    if (origin.quote.france?.vat === 'reverse') return 'Autoliquidation BTP à traiter par le cabinet.';
    if (['goods', 'mixed'].includes(origin.quote.france?.nature))
      return 'Vente de biens ou opération mixte. Ventiler les produits avec le cabinet.';
    return '';
  }

  // GL-006 · Cumul de tous les paiements attestés d'une même facture, même
  // hors période. Une correction retire l'ancien montant avant d'ajouter le nouveau.
  function adjustPayment(total, pay, previous, next) {
    const ht = BigInt(pay.amount);
    return {
      ht: (total?.ht ?? 0n) - (previous ? ht : 0n) + (next ? ht : 0n),
      gross: (total?.gross ?? 0n) - (previous ? BigInt(previous.gross) : 0n)
        + (next ? BigInt(next.gross) : 0n),
    };
  }
  function paymentIssue(total, bill, tax) {
    const vat = total.gross - total.ht;
    if (vat > tax)
      return 'La TVA cumulée des règlements TTC dépasse la TVA de ' + bill.ref + '. Vérifiez les justificatifs.';
    if (total.ht === BigInt(bill.amount) && vat !== tax)
      return 'Les règlements attestés couvrent le solde HT mais leur total TTC diffère de la facture ' +
        bill.ref + '. Vérifiez la TVA et les justificatifs.';
    return '';
  }

  function reviewedTaxes(supply) {
    const taxes = new Map();
    for (const review of supply.cabinet?.reviews?.values() || []) {
      if (review.side === 'buy' && review.tax !== '') taxes.set(review.source, BigInt(review.tax));
    }
    return taxes;
  }
  function prepare(book, supply, { from, to, accounts = defaults, buyTax = reviewedTaxes(supply) }) {
    validate(accounts);
    check(isDate(from) && isDate(to) && from <= to, 'Vérifiez les dates de la période.');
    for (const [ref, tax] of buyTax) {
      const bill = supply.bills.get(ref);
      check(bill, 'TVA sans pièce d’achat correspondante.');
      check(amount(tax) && tax <= BigInt(bill.amount) && BigInt(bill.amount) + tax <= max, 'TVA ou total TTC invalide pour ' + ref + '.');
    }
    const within = (d) => d >= from && d <= to;
    const entries = new Map(), issues = [];
    function omit(journal, ref, reason) {
      issues.push({ journal, ref, reason });
    }

    // Une ligne positive est un débit. L’écriture entière est vérifiée avant ajout.
    function post(journal, {ref, date}, party, name, label, legs, proof) {
      check(
        ref && party && name && isDate(date) && within(date) &&
        legs.every(([key, n]) => Object.hasOwn(accounts, key) && typeof n === 'bigint' && n >= -max && n <= max) &&
        sum(legs, ([, n]) => n) === 0n,
        'Écriture incomplète ou déséquilibrée pour ' + ref + '.',
      );
      const lines = legs.filter(([, n]) => n !== 0n).map(([key, n, rate = '']) => ({
        journal, date, ref, party, name, label, account: accounts[key], rate,
        debit: n > 0n ? n : 0n, credit: n < 0n ? -n : 0n,
        ...(proof ? { pieceRef: proof.piece, pieceDate: proof.pieceDate } : {}),
      }));
      check(lines.length >= 2, 'Écriture sans montant pour ' + ref + '.');
      // Les règlements client et fournisseur ont deux espaces de numérotation.
      const id = journal + '/' + ref;
      if (entries.has(id)) {
        entries.set(id, []);
        omit(journal, ref, 'Référence commune à plusieurs opérations. Séparer ces écritures au cabinet.');
      } else entries.set(id, lines);
    }

    for (const inv of book.papers.values()) {
      if (!within(inv.date)) continue;
      const reason = saleIssue(inv, book);
      if (reason) {
        omit('VE', inv.ref, reason);
        continue;
      }
      const sign = inv.kind === 'credit' ? -1n : 1n;
      const legs = [['client', sign * inv.gross]];
      for (const t of inv.taxes) {
        check(
          vat.includes(t.rate) && amount(t.ht) && amount(t.vat) && t.ttc === t.ht + t.vat,
          'Ventilation de TVA invalide pour ' + inv.ref + '.',
        );
        legs.push(['sale', -sign * t.ht, t.rate], ['vatSale', -sign * t.vat, t.rate]);
      }
      check(
        sum(inv.taxes, (t) => t.ht) === inv.ht && sum(inv.taxes, (t) => t.vat) === inv.vat,
        'Les bases HT et la TVA diffèrent de la pièce ' + inv.ref + '.',
      );
      const label = inv.label + ' ' + inv.ref + (inv.source ? ' sur ' + inv.source : '');
      post('VE', inv, inv.party, inv.quote.client, label, legs);
    }

    const deposits = new Map(book.remittances.map((e) => [e.ref, e.date]));
    for (const r of book.receipts.values()) {
      const cash = r.mode === 'Espèces';
      const journal = cash ? 'CA' : 'BQ';
      // Une remise fixe la date de chaque chèque sans ajouter un second encaissement.
      const date = r.bank ? deposits.get(r.bank) : r.cashed;
      check(isDate(date), 'Remise de chèque introuvable pour ' + r.ref + '.');
      const canceled = r.voided && within(r.cancelDate);
      if (!within(date) && !canceled) continue;
      let reason = '';
      if (r.mode === 'Avoir') reason = 'Imputation d’avoir sans mouvement de trésorerie.';
      else if (r.op === 'deposit') reason = 'Règlement d’acompte à traiter séparément.';
      else if (r.voided && r.cancelDate < date) reason = 'Règlement annulé avant encaissement.';
      else if (r.mode === 'Chèque' && !r.bank) reason = 'Chèque sans remise en banque.';
      else if (r.cashIssue) reason = r.cashIssue;
      else {
        for (const p of r.parts) {
          reason = saleIssue(book.papers.get(p.invoice), book);
          if (reason) break;
        }
      }
      const movements = [];
      if (within(date)) {
        const invoices = [...new Set(r.parts.map((p) => p.invoice))];
        const billed = invoices.slice(0, 4).join(', ') +
          (invoices.length > 4 ? ' et ' + (invoices.length - 4) + ' autre(s)' : '');
        const label = r.mode + (r.bank ? ' · remise ' + r.bank : '') + ' · ' + billed;
        movements.push([r.ref, date, r.amount, label]);
      }
      if (canceled) movements.push([r.voided, r.cancelDate, -r.amount, 'Annulation de ' + r.ref]);
      for (const [ref, date, value, label] of movements) {
        if (reason) omit(journal, ref, reason);
        else post(journal, {ref, date}, r.party, book.accounts.get(r.party), label, [
          [cash ? 'cash' : 'bank', value],
          ['client', -value],
        ]);
      }
    }

    function purchase(b) {
      check(b, 'Facture d’achat introuvable.');
      const supplier = supply.orders.get(b.order)?.supplier || supply.vendors.get(b.vendor);
      check(supplier, 'Fournisseur introuvable pour ' + b.ref + '.');
      const service = supplier.kind === 'subcontractor';
      const tax = buyTax.get(b.ref);
      let reason = '';
      if (tax === undefined) reason = 'TVA de ' + b.ref + ' à relever sur le justificatif fournisseur.';
      else if (service && tax === 0n) reason = 'Sous-traitance sans TVA facturée. Vérifier l’autoliquidation avec le cabinet.';
      return {supplier, service, tax, reason};
    }
    for (const b of supply.bills.values()) {
      if (!within(b.date)) continue;
      const {supplier, service, tax, reason} = purchase(b);
      if (reason) {
        omit('AC', b.ref, reason);
        continue;
      }
      const ht = BigInt(b.amount);
      post('AC', b, b.vendor, supplier.name, 'Facture fournisseur ' + b.document, [
        [service ? 'service' : 'material', ht],
        ['vatBuy', tax],
        ['vendor', -(ht + tax)],
      ]);
    }
    // Une révision de la TVA peut rendre les anciens justificatifs incohérents.
    // Ne jamais recalculer les paiements enregistrés ni ajuster la dernière échéance.
    const payments = supply.cabinet?.payments;
    const totals = new Map();
    if (payments?.size) for (const e of supply.log) {
      if (e.op !== 'pay') continue;
      const proof = payments.get(e.ref);
      if (proof) totals.set(e.bill, adjustPayment(totals.get(e.bill), e, null, proof));
    }
    for (const e of supply.log) {
      if (e.op !== 'pay' || !within(e.date)) continue;
      const b = supply.bills.get(e.bill);
      const {supplier, tax, reason} = purchase(b);
      const proof = payments?.get(e.ref);
      const issue = reason || (proof && paymentIssue(totals.get(e.bill), b, tax));
      if (issue || (!proof && tax !== 0n)) {
        // Les numéros des paiements clients et fournisseurs peuvent coïncider.
        issues.push({journal:'BQ', ref:e.ref, bill:b.ref,
          reason:issue || 'Règlement HT de ' + b.ref + '. Rapprocher le TTC avec le relevé bancaire.'});
        continue;
      }
      const value = BigInt(proof ? proof.gross : e.amount);
      post('BQ', e, b.vendor, supplier.name, 'Règlement fournisseur ' + b.document, [
        ['vendor', value],
        ['bank', -value],
      ], proof);
    }
    const rows = [...entries.values()].flat().sort((a,b) =>
      a.date.localeCompare(b.date) || a.journal.localeCompare(b.journal) || a.ref.localeCompare(b.ref,'fr'),
    );
    return {rows,issues};
  }
  return {defaults,labels,validate,prepare,adjustPayment,paymentIssue};
})();
