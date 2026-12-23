'use strict';
// MV-002. L'aide au solde ne produit aucune écriture. La validation rejoue
// la facture avec son unique déduction HT, comme pour une saisie manuelle.
const BalanceAllowance = (() => {
  const {check, sum} = SalesBook;
  function prepare(w, book, q, revised = null, replacementDeposit = 0n) {
    const chain = book.chains.get(q.ref);
    const base = revised || chain?.base || SalesBook.quotation(w,q);
    const rates = new Map(base.taxes.map(t => [t.rate, {base:t.ht, left:t.ht, bp:scaled(t.rate,2)}]));
    const active = chain?.advances || book.carried.get(q.ref)?.advances;
    const received = active ? sum(active.filter(a => !a.voided), a => a.gross) : replacementDeposit;
    let used = 0n, billed = 0n;
    if (chain?.progress) {
      for (const inv of book.papers.values()) {
        if (inv.quote.ref !== q.ref || inv.kind !== 'progress') continue;
        used += inv.deposit;
        billed += inv.gross;
        for (const t of inv.taxes) rates.get(t.rate).left -= t.ht;
      }
    }
    const ht = sum([...rates.values()], t => t.left);
    return {w, rates, ht, gross:base.gross - billed, received, used, deposit:received-used,
      french:!!q.france};
  }
  function bucket(plan,rate) {
    const t = plan.rates.get(rate);
    check(t?.left > 0n, 'Choisissez un taux avec du HT restant à facturer.');
    return t;
  }
  // L'ABI WebAssembly tronque silencieusement les entiers trop grands.
  // Valider les entrées avant l'appel, y compris les valeurs importées.
  function query(plan,t,value,bp=0,count=1,ceiling=plan.ht) {
    check(Number.isInteger(count) && count>0 && count<=12, 'Vérifiez le nombre d’échéances.');
    check(Number.isInteger(bp) && bp >= 0 && bp <= (plan.french ? 500 : 10000),
      'Vérifiez le taux de retenue.');
    const amounts = [t.base,t.left,t.bp,plan.ht,plan.gross,plan.deposit];
    check([...amounts,ceiling,value].every(n =>
      typeof n === 'bigint' && n >= 0n && n <= 9007199254740991n),
      'Montant ou taux hors limites pour le calcul de la moins-value.');
    return field => {
      const result = plan.w.allowance(field,...amounts,bp,plan.french ? 1 : 0,count,ceiling,value);
      check(result !== -(2n ** 63n), 'Vérifiez les bases HT et la TVA restant à facturer.');
      return result;
    };
  }
  function preview(plan,rate,d,bp=0) {
    const t = bucket(plan,rate);
    check(typeof d === 'bigint' && d >= 0n && d <= t.left,
      'La moins-value dépasse le HT restant à ce taux.');
    const field = query(plan,t,d,bp);
    return {gross:field(2),ht:field(0),vat:field(1),deposit:plan.deposit,
      held:field(4),regular:field(5),discountTTC:field(3)};
  }
  function fromTTC(plan,rate,target) {
    check(typeof target === 'bigint' && target >= 0n, 'Indiquez un montant TTC positif.');
    return query(plan,bucket(plan,rate),target)(6);
  }
  function cap(plan,rate,bp=0,count=1,ceiling=plan.ht) {
    return query(plan,bucket(plan,rate),0n,bp,count,ceiling)(7);
  }
  function forNet(plan,rate,target,bp=0,count=1) {
    check(typeof target === 'bigint' && target >= 0n, 'Indiquez un net à payer positif ou nul.');
    return query(plan,bucket(plan,rate),target,bp,count)(7);
  }
  return {prepare,preview,cap,fromTTC,forNet};
})();
