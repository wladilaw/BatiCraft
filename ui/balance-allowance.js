'use strict';
// MV-002. L'aide au solde ne produit aucune écriture. La validation rejoue
// la facture avec son unique déduction HT, comme pour une saisie manuelle.
const BalanceAllowance = (() => {
  const {check, sum} = SalesBook;
  const min = (a,b) => a < b ? a : b;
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
  // Différence entre les TVA cumulées, y compris si une situation
  // antérieure a déjà pris le centime d'arrondi.
  function discount(t,d) {
    const vatAt = n => (n*t.bp+5000n)/10000n;
    return d + vatAt(t.base) - vatAt(t.base-d);
  }
  function preview(plan,rate,d,bp=0) {
    const t = bucket(plan,rate);
    check(d >= 0n && d <= t.left, 'La moins-value dépasse le HT restant à ce taux.');
    check(Number.isInteger(bp) && bp >= 0 && bp <= (plan.french ? 500 : 10000),
      'Vérifiez le taux de retenue.');
    const discountTTC = discount(t,d), ht = plan.ht-d, gross = plan.gross-discountTTC;
    const {w,deposit} = plan;
    let held = bp && gross > 0n ? w.retention(gross,bp) : 0n;
    if (bp && plan.french && gross > 0n) held = min(held,w.retention_limit(gross));
    return {gross,ht,vat:gross-ht,deposit,held,regular:gross-deposit-held,discountTTC};
  }
  function lastCent(limit,accept) {
    let a=0n, b=limit;
    while (a<b) {
      const n=(a+b+1n)/2n;
      if (accept(n)) a=n;
      else b=n-1n;
    }
    return a;
  }
  function fromTTC(plan,rate,target) {
    check(target >= 0n, 'Indiquez un montant TTC positif.');
    const t=bucket(plan,rate);
    return lastCent(t.left,d => discount(t,d) <= target);
  }
  function cap(plan,rate,bp=0,count=1,ceiling=plan.ht) {
    check(Number.isInteger(count) && count>0 && count<=12, 'Vérifiez le nombre d’échéances.');
    const limit = min(ceiling,min(plan.ht-1n,bucket(plan,rate).left));
    if (limit<=0n) return 0n;
    const find = minimum => lastCent(limit,d => {
      const {regular,held}=preview(plan,rate,d,bp);
      return regular>=minimum && (!bp || held>0n);
    });
    const maximum=find(0n);
    if (!maximum) return 0n;
    // Un solde ordinaire nul est admis. S'il est positif, chaque
    // échéance doit porter au moins un centime.
    const {regular}=preview(plan,rate,maximum,bp);
    return regular && regular<BigInt(count) ? find(BigInt(count)) : maximum;
  }
  return {prepare,preview,cap,fromTTC};
})();
