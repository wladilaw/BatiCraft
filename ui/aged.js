'use strict';
// CAB-003 · État des échéances ouvertes à la clôture du jour demandé.
// Repartir des montants initiaux, jamais des soldes courants du dossier.
// Les lignes clients sont en TTC et les lignes fournisseurs en HT.
const Aged = (() => {
  const { check, isDate } = SalesBook;
  const buckets = Object.freeze([
    'À échoir',
    '1 à 30 j',
    '31 à 60 j',
    '61 à 90 j',
    'Plus de 90 j',
    'Retenue à vérifier',
    'Avoir disponible',
    'Acompte à encaisser',
  ]);
  const add = (map, key, n) => map.set(key, (map.get(key) || 0n) + n);

  function build(book, supply, to) {
    check(isDate(to), 'Choisissez une date valide pour la balance âgée.');
    const cutoff = Date.parse(to);
    const rows = [],
      issues = [],
      paid = new Map(),
      applied = new Map(),
      purchases = new Map();

    // Une annulation future ne rouvre pas une échéance déjà réglée à la date
    // choisie. Une remise en banque ne constitue pas un second encaissement.
    for (const r of book.receipts.values()) {
      if (r.op === 'deposit' || (r.voided && r.cancelDate <= to)) continue;
      const credit = r.mode === 'Avoir';
      if ((credit ? r.date : r.cashed) > to) continue;
      for (const p of r.parts) add(paid, p.id, p.amount);
      if (credit) add(applied, r.credit, r.amount);
    }
    for (const e of supply.log)
      if (e.op === 'pay' && e.date <= to) add(purchases, e.bill, BigInt(e.amount));

    function open(item, id, due, amount, settled, retained = false, pending = false) {
      const remaining = amount - settled;
      check(remaining >= 0n, 'Montant imputé supérieur à la pièce ' + item.ref + '.');
      if (!remaining) return;
      const credit = item.kind === 'credit';
      const vendor = item.op === 'bill';
      const party = vendor ? item.vendor : item.party;
      const name = vendor ? supply.orders.get(item.order).supplier.name : book.accounts.get(party);
      // Calcul en jours civils UTC, y compris les mois avec changement d’heure.
      // Le jour de l’échéance est inclus dans la tranche sans retard.
      const days = due && !pending ? Math.max(0, (cutoff - Date.parse(due)) / 86400000) : 0;
      let bucket;
      if (pending) {
        bucket = buckets[5];
        issues.push({
          ref: item.ref,
          reason: 'Retenue en attente de confirmation ou sous opposition, hors retard.',
        });
      } else if (credit) {
        bucket = buckets[6];
      } else if (item.kind === 'deposit') {
        bucket = buckets[7];
        issues.push({ ref: item.ref, reason: 'Acompte émis, encaissement après la date choisie.' });
      } else {
        bucket = buckets[days === 0 ? 0 : days <= 30 ? 1 : days <= 60 ? 2 : days <= 90 ? 3 : 4];
      }
      rows.push({
        kind: vendor ? 'vendor' : 'client',
        id,
        party,
        name,
        ref: item.ref,
        date: item.date,
        due,
        amount: credit ? -amount : amount,
        balance: credit ? -remaining : remaining,
        days,
        bucket,
        retained,
        pending,
        credit,
      });
    }

    for (const p of book.papers.values()) {
      if (p.date > to) continue;
      if (p.kind === 'credit') {
        // L’avoir n’éteint une échéance que lors de son imputation. Sa part
        // encore disponible reste visible au crédit du client, sans échéance.
        open(p, p.ref, '', p.gross, applied.get(p.ref) || 0n);
      } else if (p.kind === 'deposit') {
        // Les acomptes sont déjà déduits des situations et factures de solde.
        // Seule la pièce d’acompte encore non encaissée reste ouverte.
        const r = book.receipts.get(p.ref);
        if (r.cashed > to && !(r.voided && r.cancelDate <= to)) open(p, p.ref, '', p.gross, 0n);
      } else {
        for (const d of p.dues) {
          // Un suivi postérieur a pu décaler la libération ou lever une
          // opposition. Le premier suivi futur porte l’état à la coupure.
          const next = d.retained && p.followup?.find((f) => f.date > to);
          const due = next ? next.prev : d.date;
          const pending = next ? (next.prevPending ?? true) : !!d.pending;
          open(p, d.id, due, d.amount, paid.get(d.id) || 0n, !!d.retained, pending);
        }
      }
    }
    for (const bill of supply.bills.values())
      if (bill.date <= to)
        open(bill, bill.ref, bill.due, BigInt(bill.amount), purchases.get(bill.ref) || 0n);
    rows.sort(
      (a, b) =>
        a.kind.localeCompare(b.kind) ||
        b.days - a.days ||
        a.party.localeCompare(b.party, 'fr') ||
        a.due.localeCompare(b.due) ||
        a.id.localeCompare(b.id, 'fr'),
    );
    return { rows, issues };
  }
  return { build, buckets };
})();
