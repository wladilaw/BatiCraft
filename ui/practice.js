'use strict';
// CAB-001 · Indépendant de la validation des pièces et des règlements.
const Practice = (() => {
  const { check, isDate, sum } = SalesBook;
  const states = Object.freeze({
    todo: 'À vérifier', missing: 'Pièce à obtenir', ask: 'Question au cabinet', ready: 'Préparée',
  });
  const key = (side, ref) => side + '-' + ref;
  const text = (s, n) =>
    typeof s === 'string' && s === s.trim() && s.length <= n && !/[\0-\x1f\x7f]/.test(s);
  function period(month) {
    check(typeof month === 'string' && /^\d{4}-(0[1-9]|1[0-2])$/.test(month) && isDate(month+'-01'),
      'Choisissez un mois valide.');
    const [year, m] = month.split('-').map(Number);
    return { month, from: month+'-01', to: month+'-'+new Date(Date.UTC(year,m,0)).getUTCDate() };
  }
  function validateFile(f) {
    check(f && typeof f === 'object' && !Array.isArray(f) && Object.keys(f).length === 2 &&
      text(f.name,120) && /^[^\\/:*?"<>|]+\.(pdf|jpg|jpeg|png)$/i.test(f.name) &&
      typeof f.data === 'string' && f.data.length <= 1024000 && f.data.length >= 12 &&
      f.data.length%4 === 0 && /^[A-Za-z0-9+/]+={0,2}$/.test(f.data),
      'Joignez un PDF, PNG ou JPEG de 750 Ko maximum avec un nom court.');
    const kind = f.name.split('.').at(-1).toLowerCase();
    const head = atob(f.data.slice(0,12));
    check(kind === 'pdf' ? head.startsWith('%PDF-')
      : kind === 'png' ? head.startsWith('\x89PNG\r\n\x1a\n') : head.startsWith('\xff\xd8\xff'),
      'Le contenu du justificatif ne correspond pas à son extension.');
    return f;
  }
  // GL-006 · Seul le justificatif bancaire donne le TTC réellement débité.
  // Une correction remplace la précédente dans la vue, jamais dans le journal.
  function applyPayment(cab, e, bills, paid) {
    const source = paid.byRef.get(e.source);
    check(source, 'Règlement fournisseur introuvable. Vérifiez la référence du paiement HT.');
    check(e.date >= source.last, 'Date antérieure au règlement ou à sa dernière correction.');
    const { pay } = source;
    const bill = bills.get(pay.bill);
    const previous = cab.payments.get(e.source);
    const revoke = e.gross === '' && e.piece === '' && e.pieceDate === '';
    if (revoke) {
      check(previous, 'Aucune attestation de règlement TTC à retirer.');
    } else {
      check(text(e.piece,80) && e.piece, 'Précisez la référence du justificatif bancaire en 80 caractères maximum.');
      check(isDate(e.pieceDate) && pay.date <= e.pieceDate && e.pieceDate <= e.date,
        'Date du justificatif bancaire attendue entre le règlement et la saisie.');
      check(typeof e.gross === 'string' && /^[1-9]\d{0,15}$/.test(e.gross) &&
        BigInt(e.gross) <= 9007199254740991n && BigInt(e.gross) >= BigInt(pay.amount),
        'Le montant TTC du relevé doit être au moins égal au règlement HT.');
    }
    const totals = Postings.adjustPayment(paid.totals.get(bill.ref), pay, previous, revoke ? null : e);
    // Une révocation doit rester possible après un changement de TVA.
    if (!revoke) {
      const taxText = cab.reviews.get(key('buy',bill.ref))?.tax;
      check(taxText, 'Renseignez la TVA de la facture fournisseur avant de saisir le règlement TTC.');
      const tax = BigInt(taxText);
      check(tax !== 0n || !paid.orders.get(bill.order).service,
        'Sous-traitance sans TVA facturée. Vérifier l’autoliquidation avec le cabinet.');
      const issue = Postings.paymentIssue(totals, bill, tax);
      check(!issue, issue);
    }
    if (revoke) cab.payments.delete(e.source);
    else cab.payments.set(e.source, e);
    source.last = e.date;
    paid.totals.set(bill.ref, totals);
  }
  function apply(cab, e, book, bills, paid) {
    if (e.op === 'cabPayment') return applyPayment(cab, e, bills, paid);
    if (e.op === 'cabProfile') {
      check(text(e.name,100) && e.name && text(e.folder,40) && text(e.email,160) &&
        (!e.email || /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(e.email)),
        'Vérifiez le nom du cabinet, le code dossier et l’e-mail.');
      Postings.validate(e.accounts);
      cab.profile = e;
      return;
    }
    const buying = e.side === 'buy';
    const origin = buying ? bills.get(e.source) : book?.papers.get(e.source);
    check(origin && (buying || e.side === 'sale') && typeof e.source === 'string',
      'La pièce comptable est introuvable.');
    check(typeof e.state === 'string' && Object.hasOwn(states, e.state) && text(e.memo,360),
      'Statut ou commentaire de pièce invalide.');
    check(e.state !== 'ask' || e.memo, 'Saisissez la question pour le cabinet.');
    check(e.tax === '' || (buying && typeof e.tax === 'string' && /^(0|[1-9]\d{0,15})$/.test(e.tax) &&
      BigInt(e.tax) <= BigInt(origin.amount) && BigInt(e.tax)+BigInt(origin.amount) <= 9007199254740991n),
      'Vérifiez le montant de TVA en euros, entre zéro et le total HT.');
    const id = key(e.side,e.source);
    const old = cab.reviews.get(id);
    const file = e.file === 'keep' ? old?.file : e.file === null ? null : validateFile(e.file);
    check(file !== undefined, 'Justificatif précédent introuvable.');
    if (e.state === 'ready' && buying)
      check(file && e.tax !== '', 'Joignez la facture fournisseur et saisissez sa TVA, même nulle, avant de la marquer préparée.');
    cab.reviews.set(id,{...e,file});
  }
  function build(book, supply, month) {
    const range = period(month), {from,to} = range;
    const cab = supply.cabinet;
    const profile = cab.profile || {name:'',email:'',folder:'',accounts:Postings.defaults};
    const items = [];
    function add(p,buying) {
      const side = buying ? 'buy' : 'sale', id = key(side,p.ref);
      const audit = cab.reviews.get(id);
      const tax = buying ? (audit?.tax ? BigInt(audit.tax) : null) : p.vat;
      if (p.date < from || p.date > to) return;
      const sign = !buying && ['credit','reversal'].includes(p.kind) ? -1n : 1n;
      const ht = buying ? BigInt(p.amount) : sign*p.ht;
      const name = buying ? supply.orders.get(p.order)?.supplier.name || supply.vendors.get(p.vendor).name : p.quote.client;
      items.push({
        id, side, ref:p.ref, date:p.date, party:buying?p.vendor:p.party, name, ht,
        type:buying?'Achat':p.label, source:buying?p.order:p.quote.ref, ext:buying?p.document:'',
        tax:tax===null?null:tax*sign, ttc:tax===null?null:ht+sign*tax,
        advance:!buying&&['deposit','reversal'].includes(p.kind),
        state:audit?.state||'todo', file:audit?.file||null, memo:audit?.memo||'', stamp:audit?.date||'',
      });
    }
    for (const p of book.papers.values()) add(p,false);
    for (const p of supply.bills.values()) add(p,true);
    items.sort((a,b) => b.date.localeCompare(a.date)||a.id.localeCompare(b.id,'fr'));
    const ready = items.filter(x => x.state === 'ready').length;
    const lines = Postings.prepare(book,supply,{...range,accounts:profile.accounts});
    const aged = Aged.build(book,supply,to);
    const debit = sum(lines.rows,r=>r.debit), credit = sum(lines.rows,r=>r.credit);
    check(debit === credit,'Le journal préparatoire est déséquilibré.');
    const sales = sum(items.filter(x=>x.side==='sale'&&!x.advance),r=>r.ht);
    const purchases = sum(items.filter(x=>x.side==='buy'),r=>r.ht);
    const missingTax = items.filter(x=>x.tax===null).length;
    const company = book.company || 'Dossier local';
    return {...range,items,ready,profile,lines,aged,debit,credit,sales,purchases,missingTax,company};
  }
  return {period,states,apply,build,key,validateFile};
})();
