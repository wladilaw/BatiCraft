// FIN-003 · Contrôle de TVA à partir des journaux de travail, sans saisie fiscale.
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { test } from 'node:test';
import { runInNewContext } from 'node:vm';

const load = (path, encoding = 'utf8') => readFile(new URL('../' + path, import.meta.url), encoding);
const { instance } = await WebAssembly.instantiate(await load('target/bridge.wasm', null), {});
const names = ['acceptance', 'consumer', 'france', 'ledger', 'supply', 'postings', 'matching',
  'practice', 'cab-pack', 'general', 'vat-control', 'hub', 'app'];
const scripts = await Promise.all(names.map(n => load('ui/'+n+'.js')));
const { SalesBook, Supply, General, VatControl, Hub } = runInNewContext(
  scripts.join('\n').replace(/\nstart\(\);\s*$/, '')+
    '\nwasm=bridge; ({SalesBook,Supply,General,VatControl,Hub});',
  {bridge:instance.exports, atob, TextEncoder, Blob,
    document:{ querySelectorAll:()=>[], getElementById:()=>({}), addEventListener(){} },
    window:{location:{hash:''},addEventListener(){}}});
const date='2026-01-31', feb='2026-02-01', end='2026-12-31';
const q=ref=>({ref,date,client:'Client fictif',business:'Entreprise fictive',
  groups:[{name:'Pose',rows:[['100','20'],['50','10']].map(([price,tax])=>
    ({q:'1',ref:'P',name:'Pose',unit:'h',disc:'0',tax,price}))}]});
const invoice={ref:'F1',op:'invoice',party:'C1',quote:'D1',date,first:date,count:1};
const receipt=(ref,when,amount)=>({ref,op:'payment',mode:'Virement',memo:'',date:when,cashed:when,party:'C1',
  amount,parts:[{id:'F1#1',amount}]});
const sales=(...events)=>SalesBook.replay(instance.exports, [q('D1'),q('D2')], events);
const sites=['EX-D101','EX-D103'].map(ref=>({ref,status:'active'}));
const supply=(...events)=>Supply.replay(events,sites,sites);
const compute=(book,from=date,to=end,s=supply())=>VatControl.build(General.build(book,s,{from,to}),book,s);

test('FIN-003 · rattacher un règlement au mois de son encaissement et conserver le prorata multi-taux',()=>{
  const book=sales(invoice,receipt('P1',date,'5777'),receipt('P2',feb,'6134'),receipt('P3',end,'5589'));
  const jan=compute(book,date,date), middle=compute(book,feb,feb), dec=compute(book,end,end);
  assert.equal(jan.billed,2500n);
  assert.equal(middle.billed,0n);
  assert.equal(dec.billed,0n);
  assert.equal(jan.collected+middle.collected+dec.collected,2500n);
  const annual=compute(book);
  assert.equal(annual.rates.length,2);
  assert.equal(annual.saleLedger,2500n);
  assert.equal(annual.collected,2500n);
  assert.equal(annual.saleGap,0n);
  assert.equal(annual.rates.find(t=>t.rate==='20').collected,2000n);
  assert.equal(annual.rates.find(t=>t.rate==='10').received,5000n);
  assert.equal(annual.issues.some(i=>i.kind==='Règlements'),false);
  assert.throws(()=>compute(book,end,date));
});

test('Plusieurs échéances et pièces pour un même virement sans compter deux fois le TTC',()=>{
  const book=sales({...invoice,count:2},{...invoice,ref:'F2',quote:'D2'},{
    ...receipt('P1',end,'35000'),parts:[
      {id:'F1#1',amount:'8750'},{id:'F1#2',amount:'8750'},{id:'F2#1',amount:'17500'}]});
  const result=compute(book);
  assert.equal(result.billed,5000n);
  assert.equal(result.collected,5000n);
  assert.equal(result.lines.filter(r=>r.kind==='payment').length,4);
  assert.equal(result.issues.some(i=>i.kind==='Règlements'),false);
  const d=General.build(book,supply(),{from:date,to:end});
  d.rows=d.rows.filter(r=>r.journal!=='BQ');
  assert.ok(VatControl.build(d,book,supply()).issues.some(i=>i.ref==='P1'&&i.kind==='Règlements'));
});

test('L’annulation future conserve la lecture historique et impose une revue à sa date',()=>{
  const book=sales(invoice,receipt('P1',date,'17500'),{op:'void',ref:'V1',source:'P1',reason:'Erreur',date:feb});
  assert.equal(compute(book,date,date).collected,2500n);
  const result=compute(book);
  assert.equal(result.collected,0n);
  assert.equal(result.billed,2500n);
  assert.ok(result.issues.some(i=>i.reason.includes('annulé')));
  assert.ok(compute(book,feb,feb).issues.some(i=>i.reason.includes('annulé')));
});

test('Les chèques sont explicitement réservés à une vérification de leur remise au fournisseur',()=>{
  const book=sales(invoice,{...receipt('P1',date,'17500'),mode:'Chèque',cashed:feb});
  assert.equal(compute(book).collected,0n);
  assert.ok(compute(book,date,date).issues.some(i=>i.ref==='F1'&&i.reason.includes('Chèque')));
});

test('Les montants des avoirs et situations sont identifiables hors simulation',()=>{
  const credit={...invoice,op:'credit',reason:'Retour',source:'F1',ref:'AV1',amount:'3500',date:feb};
  const progress={...invoice,op:'progress',quote:'D2',ref:'S1',bps:4000};
  const book=sales(invoice,credit,progress);
  assert.equal(compute(book,date,date).billed,2500n);
  const result=compute(book);
  assert.equal(result.billed,0n);
  for (const ref of ['F1','AV1','S1']) assert.ok(result.issues.some(i=>i.ref===ref));
  assert.equal(result.salesDocuments,3000n);
  assert.equal(result.salesDocuments,result.saleLedger);
  assert.equal(result.saleGap,0n);
  assert.equal(result.lines.find(r=>r.ref==='AV1').tax,-500n);
});

test('Base normale, débits, franchise, autoliquidation et opérations mixtes ne se confondent pas',()=>{
  const book=sales(invoice);
  const report=france=>{
    book.papers.get('F1').quote.france=france;
    return compute(book);
  };
  assert.equal(report({kind:'pro',vat:'normal',debit:true,nature:'services'}).debitOption,true);
  for (const france of [{nature:'mixed'},{nature:'goods'},{vat:'reverse'},{vat:'franchise'}]) {
    const s=report(france);
    assert.ok(s.issues.some(i=>i.ref==='F1'));
    assert.equal(s.billed,0n);
  }
});

test('TVA achat non renseignée, zéro explicite et facture de sous-traitance',()=>{
  const events=Supply.example(date);
  const review={op:'cabReview',ref:'REV1',date,source:'FA-001',side:'buy',state:'todo',file:null,memo:'',tax:'6552'};
  const unknown=compute(sales(),date,end,supply(...events));
  assert.equal(unknown.missing,1);
  assert.equal(unknown.lines[0].tax,null);
  assert.equal(unknown.lines[0].ttc,null);
  const zero=compute(sales(),date,end,supply(...events,{...review,tax:'0'}));
  assert.equal(zero.missing,0);
  assert.equal(zero.lines[0].ttc,32760n);
  const bill={op:'bill',ref:'FA-002',date:feb,order:'BC-003',document:'EXT-12',amount:'40000',due:feb};
  const data=supply(...events,review,bill,{...review,date:feb,source:'FA-002',ref:'REV2',tax:'0'});
  const report=compute(sales(),date,end,data);
  assert.equal(report.purchases,6552n);
  assert.equal(report.buyGap,0n);
  assert.ok(report.issues.some(i=>i.ref==='FA-002'&&i.reason.includes('autoliquidation')));
});

test('Les à-nouveaux sont écartés, les OD sur les comptes personnalisés restent à rapprocher',()=>{
  const book=sales(invoice), s=supply();
  const d=General.build(book,s,{from:date,to:end});
  const accounts={...d.accounts,vatSale:'445715',vatBuy:'445665'};
  d.rows=d.rows.map(r=>r.account===d.accounts.vatSale?{...r,account:accounts.vatSale}:r);
  d.rows.push({journal:'AN',ref:'AN1',account:accounts.vatSale,debit:1000n,credit:0n},
    {journal:'OD',ref:'OD1',account:accounts.vatSale,debit:0n,credit:67n},
    {journal:'OD',ref:'OD2',account:accounts.vatBuy,debit:101n,credit:0n});
  const report=VatControl.build({...d,accounts},book,s);
  assert.equal(report.saleGap,67n);
  assert.equal(report.buyGap,101n);
  assert.ok(report.issues.some(i=>i.ref==='OD1'));
  assert.ok(!report.issues.some(i=>i.ref==='AN1'));
});

test('CSV exploitable hors ligne sans formule issue du nom du tiers',()=>{
  const book=sales(invoice), s=supply();
  book.papers.get('F1').quote.client='=1+2';
  const d=General.build(book,s,{from:date,to:end}), report=VatControl.build(d,book,s);
  const csv=VatControl.csv(d,report);
  assert.ok(csv.includes("\"'=1+2\""));
  assert.ok(csv.includes('445710'));
  assert.ok(csv.includes('25,00'));
  assert.ok(csv.trim().split('\r\n').every(l=>l.split(';').length===15));
});

test('La démo rattache ses dix encaissements et la facture d’achat incomplète',()=>{
  const {docs,events,purchases,sites}=Hub.example('2026-12-23');
  const book=SalesBook.replay(instance.exports,docs,events);
  const report=compute(book,'2026-01-01',end,Supply.replay(purchases,sites,docs,purchases.length,book));
  assert.equal(report.billed,1265000n);
  assert.equal(report.collected,1041815n);
  assert.equal(report.saleGap,0n);
  assert.equal(report.missing,1);
  assert.equal(report.lines.length,21);
});
