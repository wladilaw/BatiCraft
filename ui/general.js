'use strict';
// GL-001 et GL-005. Les propositions restent calculées depuis les journaux
// d’origine. Les opérations manuelles et leurs contrepassations sont conservées.
const General = (() => {
  const { check, sum, isDate } = SalesBook;
  const max = 9007199254740991n;
  const journals = {
    AN: 'À-nouveaux', VE: 'Ventes', AC: 'Achats', BQ: 'Banque', CA: 'Caisse', OD: 'Opérations diverses',
  };
  const clean = (v, n, empty = false) => typeof v === 'string' && v.trim() === v &&
    (empty || v.length > 0) && v.length <= n && !/[\u0000-\u001f\u007f]/.test(v);
  const fields = (o, keys) => o && typeof o === 'object' && !Array.isArray(o) &&
    keys.length === Object.keys(o).length && keys.every(k => Object.hasOwn(o,k));
  const code = v => typeof v === 'string' && /^[A-Z0-9][A-Z0-9._-]{0,31}$/.test(v);
  const cents = v => typeof v === 'string' && /^(0|[1-9]\d{0,15})$/.test(v) && BigInt(v) <= max;
  const create = () => ({ records:new Map(), reversed:new Map(), pieces:new Set(), names:new Map() });
  const net = r => r.debit - r.credit;

  function checkEntry(data, date) {
    check(fields(data,['journal','piece','pieceDate','label','lines']) &&
      ['AN','OD'].includes(data.journal), 'Journal manuel incorrect.');
    check(clean(data.piece,80) && clean(data.label,160), 'Précisez la référence de pièce et le libellé.');
    check(isDate(data.pieceDate) && isDate(date) && data.pieceDate <= date,
      'La date du justificatif doit être antérieure ou égale à la date d’écriture.');
    check(Array.isArray(data.lines) && data.lines.length >= 2 && data.lines.length <= 100,
      'Une écriture doit comporter de 2 à 100 lignes.');
    const dimensions = new Set(), labels = new Map();
    let debit = 0n, credit = 0n;
    for (const [i,r] of data.lines.entries()) {
      const prefix = 'Ligne '+(i+1)+' · ';
      check(fields(r,['account','accountName','party','name','debit','credit']) &&
        typeof r.account === 'string' && /^[1-7]\d{5,9}$/.test(r.account) && clean(r.accountName,100),
        prefix+'Indiquez un compte de 6 à 10 chiffres et son intitulé.');
      check(data.journal !== 'AN' || /^[1-5]/.test(r.account),
        prefix+'Les à-nouveaux sont réservés aux comptes de bilan des classes 1 à 5.');
      check(!labels.has(r.account) || labels.get(r.account) === r.accountName,
        prefix+'Utilisez le même intitulé pour ce compte.');
      labels.set(r.account,r.accountName);
      check((r.party === '' && r.name === '') || (code(r.party) && clean(r.name,100)),
        prefix+'Renseignez ensemble le code et le nom du tiers.');
      check(!/^(401|411)/.test(r.account) || r.party, prefix+'Précisez le tiers de ce compte.');
      check(cents(r.debit) && cents(r.credit) && (r.debit === '0') !== (r.credit === '0'),
        prefix+'Saisissez un seul montant positif, au débit ou au crédit.');
      debit += BigInt(r.debit);
      credit += BigInt(r.credit);
      dimensions.add(r.account+'/'+r.party);
    }
    check(dimensions.size >= 2, 'Indiquez une contrepartie distincte.');
    check(debit === credit && debit <= max, 'Écriture déséquilibrée ou montant total hors limite.');
    return {debit, credit};
  }

  function apply(state,e) {
    check(code(e.ref) && isDate(e.date) && !state.records.has(e.ref), 'Référence comptable invalide ou déjà utilisée.');
    const x = e.data;
    if (e.op === 'glReverse') {
      check(fields(x,['source','memo']) && code(x.source) && clean(x.memo,120),
        'Indiquez la pièce à contrepasser et un motif.');
      const src = state.records.get(x.source);
      check(src && !src.source && !state.reversed.has(x.source) && src.date <= e.date,
        'Écriture absente, déjà contrepassée ou postérieure à la correction.');
      check(src.journal !== 'AN' || e.date === src.date,
        'Corrigez les à-nouveaux à leur date d’ouverture.');
      const key=src.journal+'/'+e.ref;
      check(!state.pieces.has(key),'Cette référence de pièce est déjà enregistrée dans ce journal.');
      state.pieces.add(key);
      state.reversed.set(x.source,e.ref);
      state.records.set(e.ref,{
        ref:e.ref, date:e.date, journal:src.journal, source:src.ref, piece:e.ref, pieceDate:e.date,
        label:'Contrepassation de '+src.ref+' · '+x.memo,
        lines:src.lines.map(r => ({...r,debit:r.credit,credit:r.debit})),
      });
      return;
    }
    check(e.op === 'glEntry','Nature d’écriture inconnue.');
    checkEntry(x,e.date);
    const key=x.journal+'/'+x.piece.toLocaleUpperCase('fr');
    check(!state.pieces.has(key),'Cette référence de pièce est déjà enregistrée dans ce journal.');
    for (const r of x.lines) check(!state.names.has(r.account) || state.names.get(r.account) === r.accountName,
      'Le compte '+r.account+' existe déjà avec un autre intitulé.');
    state.pieces.add(key);
    for (const r of x.lines) state.names.set(r.account,r.accountName);
    state.records.set(e.ref,{...x,ref:e.ref,date:e.date,source:'',
      lines:x.lines.map(r=>({...r,debit:BigInt(r.debit),credit:BigInt(r.credit)}))});
  }

  function balances(rows) {
    const groups = new Map();
    for (const r of rows) {
      if (!groups.has(r.account)) groups.set(r.account,{account:r.account,accountName:r.accountName,
        count:0,debit:0n,credit:0n,balance:0n});
      const g=groups.get(r.account);
      g.count++; g.debit+=r.debit; g.credit+=r.credit; g.balance+=net(r);
    }
    return [...groups.values()].sort((a,b)=>a.account.localeCompare(b.account));
  }

  function build(book,supply,{from,to}) {
    check(isDate(from) && isDate(to) && from <= to,'Vérifiez les deux dates de la période.');
    const accounts = supply.cabinet.profile?.accounts || Postings.defaults;
    const names=new Map(Object.keys(accounts).map(k=>[accounts[k],Postings.labels[k]]));
    const buyTax=new Map();
    for (const review of supply.cabinet.reviews.values())
      if (review.side==='buy' && review.tax!=='') buyTax.set(review.source,BigInt(review.tax));
    const {rows:posted,issues}=Postings.prepare(book,supply,{from,to,accounts,buyTax});
    const manual=supply.accounting || create();
    const matching=supply.matching || Matching.create();
    for (const [k,v] of manual.names) if (!names.has(k)) names.set(k,v);
    const lines=posted.map(r=>{
      const bill=r.journal==='AC'?supply.bills.get(r.ref):null;
      return {...r,accountName:names.get(r.account),pieceRef:bill?.document||r.ref,
        pieceDate:bill?.date||(r.journal==='VE'?r.date:''),source:''};
    });
    const autoPieces=new Set(lines.flatMap(r=>[r.ref,r.pieceRef]).map(s=>s.toLocaleUpperCase('fr')));
    const reversed=ref=>{
      const correction=manual.records.get(manual.reversed.get(ref));
      return correction && correction.date<=to;
    };
    let opening=false;
    for (const e of manual.records.values()) {
      if (e.date < from || e.date > to) continue;
      if (e.journal==='AN' && e.date!==from) {
        issues.push({ref:e.ref,reason:'À-nouveau écarté car sa date ne correspond pas au début de la période.'});
        continue;
      }
      if (!e.source && !reversed(e.ref)) {
        if (e.journal==='AN') opening=true;
        else if (autoPieces.has(e.piece.toLocaleUpperCase('fr')))
          issues.push({ref:e.ref,reason:'Risque de double emploi avec la pièce automatique '+e.piece+'. Les deux écritures sont incluses.'});
      }
      for (const r of e.lines) {
        if (names.get(r.account)!==r.accountName)
          issues.push({ref:e.ref,reason:'L’intitulé historique du compte '+r.account+' diffère des réglages actuels.'});
        lines.push({...r,ref:e.ref,date:e.date,journal:e.journal,label:e.label,rate:'',
          pieceRef:e.piece,pieceDate:e.pieceDate,source:e.source});
      }
    }
    const order=Object.keys(journals);
    lines.sort((a,b)=>a.date.localeCompare(b.date)||order.indexOf(a.journal)-order.indexOf(b.journal)||
      a.ref.localeCompare(b.ref,'fr'));
    const byEntry=new Map();
    for (const row of lines) {
      const k=row.journal+'/'+row.ref;
      if(!byEntry.has(k))byEntry.set(k,[]);
      const group=byEntry.get(k);
      group.push(row);
      row.id=k+'/'+group.length;
    }
    for (const [key,group] of byEntry) check(sum(group,net)===0n,'Écriture déséquilibrée · '+key);
    const tagged=Matching.annotate(matching,lines,accounts,to,from);
    const rows=tagged.rows;
    const parties=new Map(), ambiguous=new Set(), corrections=new Set();
    for (const r of rows) {
      if (r.letter && ['OD','AN'].includes(r.journal) && reversed(r.ref) && !corrections.has(r.ref)) {
        issues.push({ref:r.ref,reason:'Écriture contrepassée. Revoyez le lettrage des lignes d’origine.'});
        corrections.add(r.ref);
      }
      if (![accounts.vendor,accounts.client].includes(r.account)) continue;
      if (!r.party) {
        issues.push({ref:r.ref,reason:'Tiers manquant pour le compte '+r.account+'. Lettrage impossible.'});
        continue;
      }
      const key=r.account+'/'+r.party;
      if (!ambiguous.has(key) && parties.has(key) && parties.get(key)!==r.name) {
        ambiguous.add(key);
        issues.push({ref:r.party,reason:'Ce code apparaît sous des noms différents sur le compte '+r.account+'. Vérifiez l’identité du tiers avant lettrage.'});
      }
      parties.set(key,r.name);
    }
    const totals=balances(rows);
    const debit=sum(totals,g=>g.debit),credit=sum(totals,g=>g.credit);
    check(debit===credit,'Le total du grand livre est déséquilibré.');
    return {from,to,accounts,rows,totals,debit,credit,opening,issues:[...issues,...tagged.issues],
      count:byEntry.size,manual,matching,names,company:book.company||'Dossier local'};
  }

  // Le cumul est celui du compte avant filtrage par recherche, journal ou lettrage.
  function running(rows) {
    const current=new Map();
    return rows.map(r=>{
      const balance=(current.get(r.account)||0n)+net(r);
      current.set(r.account,balance);
      return {...r,balance};
    });
  }
  function ledgerCsv(rows) {
    return CabPack.csv([['Compte','Intitulé','Date','Journal','Écriture','Pièce','Date pièce','Libellé',
      'Code tiers','Tiers','Débit EUR','Crédit EUR','Solde du compte EUR','Lettre','Date lettrage'],
      ...running(rows).sort((a,b)=>a.account.localeCompare(b.account)).map(r=>[r.account,r.accountName,
        r.date,r.journal,r.ref,r.pieceRef,r.pieceDate,r.label,r.party,r.name,r.debit,r.credit,r.balance,
        r.letter,r.letterDate])]);
  }
  const trialCsv=d=>CabPack.csv([['Compte','Intitulé','Débit EUR','Crédit EUR','Solde débiteur EUR','Solde créditeur EUR'],
    ...d.totals.map(g=>[g.account,g.accountName,g.debit,g.credit,g.balance>0n?g.balance:0n,g.balance<0n?-g.balance:0n])]);
  function archive(d) {
    const intro=['BatiCraft · Simulation comptable', d.company, 'Du '+d.from+' au '+d.to,
      d.opening?'À-nouveaux saisis au premier jour. Exhaustivité à vérifier.':'Aucun à-nouveau à cette date. Soldes antérieurs non repris.',
      'Les soldes du grand livre sont signés, un débit est positif. Montants en euros.',
      'Les opérations diverses et le lettrage sont des travaux préparatoires.',
      'Contrôler les cas écartés. Les états sont partiels, sans validation ni clôture définitive.',
      'Les pièces justificatives et les relevés bancaires sont exclus du présent lot.'].join('\r\n');
    return CabPack.zip([['Lire-moi.txt',intro],['Grand-livre.csv',ledgerCsv(d.rows)],
      ['Balance.csv',trialCsv(d)],['Etats.csv',Statements.csv(d)],
      ['Controles.csv',CabPack.csv([['Origine','Référence','Point à examiner'],
        ...Statements.build(d).issues.map(i=>[i.journal||'États',i.ref,i.reason])])]]);
  }
  return {create,apply,build,checkEntry,journals,running,balances,ledgerCsv,trialCsv,archive};
})();
