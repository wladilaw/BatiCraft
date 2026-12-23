// FIN-005 · Reports d’exercice sur des écritures fictives.
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { test } from 'node:test';
import { runInNewContext } from 'node:vm';

const modules=await Promise.all([
  'ledger','postings','matching','supply','cab-pack','statements','general','carry',
].map(name=>readFile(new URL('../ui/'+name+'.js',import.meta.url),'utf8')));
const {Carry,General,Supply,Statements}=runInNewContext(
  [...modules,'({Carry,General,Supply,Statements})'].join('\n'),
  {vat:['0','10','20'],Blob,TextEncoder},
);
const date='2026-03-08', from='2026-01-01', to='2026-12-31';
const book={papers:new Map(),receipts:new Map(),remittances:[]};
const build=(events,period={from,to},ledger=book)=>
  General.build(ledger,Supply.replay(JSON.parse(JSON.stringify(events)),[],[]),period);
const line=(account,accountName,n,party='',name='')=>({
  account,accountName,party,name,debit:String(n>0n?n:0n),credit:String(n<0n?-n:0n),
});
const bank=n=>line('512000','Banque',n);
const capital=n=>line('101000','Capital',n);
const income=n=>line('704000','Travaux facturés',n);
const expense=n=>line('627000','Frais de banque',n);
const client=(n,c,name=c)=>line('411000','Clients',n,c,name);
const event=(ref,lines,when=date,journal='OD')=>({
  op:'glEntry',ref,date:when,data:{journal,piece:'P-'+ref,pieceDate:when,label:'Travail fictif',lines},
});
const start=event('INIT',[bank(10000n),capital(-10000n)],from,'AN');
const sale=event('VE1',[client(500n,'C1'),income(-500n)]);
const fees=event('OD1',[expense(235n),bank(-235n)]);
const find=(p,account,party='')=>p.lines.find(l=>l.account===account&&l.party===party);
function blocked(d,pattern) {
  const plan=Carry.build(d);
  assert.equal(plan.canPost,false);
  assert.match(plan.issues.join(' '),pattern);
  assert.throws(()=>Carry.entries(d,plan));
  assert.match(Carry.csv(d,plan),/Reprise bloquée/);
  return plan;
}

test('FIN-005 · bénéfice au crédit et reprise unique des à-nouveaux, sans mouvement de N+1',()=>{
  const past=event('N-1',[bank(12n),capital(-12n)],'2025-12-31');
  const future=event('FUTUR',[bank(50n),capital(-50n)],'2027-01-02');
  const events=[past,start,sale,fees,future];
  const d=build(events), plan=Carry.build(d);
  assert.equal(plan.date,'2027-01-01');
  assert.equal(plan.canPost,true);
  assert.equal(plan.debit,10265n);
  assert.equal(plan.credit,plan.debit);
  assert.equal(plan.result,265n);
  assert.equal(find(plan,'120000').credit,265n);
  assert.equal(find(plan,'512000').debit,9765n);
  assert.equal(find(plan,'101000').credit,10000n);
  assert.equal(find(plan,'411000','C1').debit,500n);
  assert.equal(plan.lines.length,4);
  assert.ok(plan.lines.every(l=>/^[1-5]/.test(l.account)));
  const entries=Carry.entries(d,plan);
  assert.equal(entries.length,1);
  const data=entries[0];
  assert.equal(data.journal,'AN');
  assert.equal(General.checkEntry(data,plan.date).debit,plan.debit);
  const next=build([...events,{op:'glEntry',ref:'AN2',date:plan.date,data}],{from:plan.date,to:plan.date});
  assert.equal(next.opening,true);
  assert.equal(next.debit,plan.debit);
  assert.equal(Statements.build(next).result,0n);
  assert.equal(Statements.build(next).assets,Statements.build(d).assets);
  assert.equal(Statements.build(next).liabilities,Statements.build(d).liabilities);
  assert.equal(d.manual.records.size,events.length);
});

test('FIN-005 · perte au débit, résultat nul, bilan nul et dates décalées',()=>{
  const loss=Carry.build(build([fees],{from,to:'2026-06-30'}));
  assert.equal(loss.date,'2026-07-01');
  assert.equal(loss.result,-235n);
  assert.equal(find(loss,'129000').debit,235n);
  assert.equal(find(loss,'120000'),undefined);
  const neutral=Carry.build(build([start,event('NEUTRE',[expense(6n),income(-6n)])]));
  assert.equal(neutral.result,0n);
  assert.equal(neutral.lines.length,2);
  assert.equal(neutral.canPost,true);
  blocked(build([event('NEUTRE',[expense(6n),income(-6n)])]),/Aucun solde/);
  blocked(build([]),/Aucun solde/);
  blocked(build([start],{from,to:'9999-12-31'}),/date/);
  assert.equal(Carry.build(build([start],{from,to:'2028-02-28'})).date,'2028-02-29');
});

test('FIN-005 · aucun cumul du résultat antérieur avec le résultat de la période',()=>{
  const prior=event('PREV',[bank(50n),line('120000','Bénéfice',-50n)],from,'AN');
  const gain=blocked(build([prior,sale]),/120000/);
  assert.equal(gain.lines.filter(l=>l.account==='120000').length,2);
  const loss=blocked(build([prior,fees]),/120000/);
  assert.equal(find(loss,'120000').credit,50n);
  assert.equal(find(loss,'129000').debit,235n);
  const assigned=event('AFFECT',[line('120000','Bénéfice',50n),line('110000','Report',-50n)]);
  const d=build([prior,assigned,sale]), p=Carry.build(d);
  assert.equal(find(p,'120000').accountName,'Bénéfice');
  assert.equal(Carry.entries(d,p).length,1);
});

test('FIN-005 · soldes par auxiliaire et contrôles sur codes ou noms ambigus',()=>{
  const doc=event('TIERS',[
    client(550n,'C1'),client(-150n,'C1'),client(-400n,'C2'),
    line('401000','Fournisseurs',100n,'F1','A'),line('401000','Fournisseurs',-100n,'F2','B'),
  ]);
  const d=build([doc]), plan=Carry.build(d);
  assert.equal(plan.debit,500n);
  assert.equal(plan.lines.length,4);
  assert.equal(find(plan,'411000','C2').credit,400n);
  assert.equal(find(plan,'411000','C1').debit,400n);
  assert.equal(find(plan,'401000','F1').debit,100n);
  assert.equal(find(plan,'401000','F2').credit,100n);
  assert.equal(Carry.entries(d,plan).length,1);
  blocked(build([doc,event('ALIAS',[client(1n,'C1','Autre nom'),bank(-1n)])]),/plusieurs noms/);
  blocked({...d,rows:d.rows.map(r=>r.party==='C1'?{...r,party:''}:r)},/Tiers incomplet/);
});

test('FIN-005 · la banque et la TVA ne deviennent pas des comptes clients',()=>{
  const invoice={ref:'FA1',date,kind:'invoice',label:'Facture',party:'C1',quote:{client:'Client test'},
    gross:12000n,ht:10000n,vat:2000n,taxes:[{rate:'20',ht:10000n,vat:2000n,ttc:12000n}]};
  const receipt={ref:'R1',op:'payment',mode:'Virement',cashed:date,amount:6000n,party:'C1',parts:[{invoice:'FA1'}]};
  const ledger={...book,papers:new Map([['FA1',invoice]]),receipts:new Map([['R1',receipt]]),accounts:new Map([['C1','Client test']])};
  const p=Carry.build(build([],undefined,ledger));
  assert.equal(p.canPost,true);
  assert.equal(find(p,'512000').debit,6000n);
  assert.equal(find(p,'445710').credit,2000n);
  assert.equal(find(p,'411000','C1').debit,6000n);
  assert.equal(find(p,'120000').credit,10000n);
});

test('FIN-005 · contrôle de la prévisualisation, du classement et de l’équilibre avant écriture',()=>{
  const d=build([start]), p=Carry.build(d);
  assert.throws(()=>Carry.entries(build([start,sale]),p),/changé/);
  p.lines[0].credit+=1n;p.lines[1].debit+=1n;
  assert.throws(()=>Carry.entries(d,p),/changé/);
  blocked({...d,rows:[d.rows[0]]},/déséquilibr/);
  blocked({...d,rows:[d.rows[0],{...d.rows[1],account:'800000',journal:'OD'}]},/non classé/);
  const ceiling=9007199254740991n;
  const big=build([start,event('MAX',[bank(ceiling),capital(-ceiling)])]);
  assert.equal(blocked(big,/limite|montant/).debit,ceiling+10000n);
});

test('FIN-005 · 100 lignes au plus, au-delà seul le CSV conserve tous les tiers',()=>{
  const source=count=>build(Array.from({length:count},(_,i)=>
    event('CLI-'+i,[client(1n,'C'+i,'=nom '+i),income(-1n)])));
  const exact=source(99);
  assert.equal(Carry.entries(exact,Carry.build(exact))[0].lines.length,100);
  const large=source(100), plan=blocked(large,/100 lignes/);
  assert.equal(plan.lines.length,101);
  assert.equal(plan.debit,100n);
  const text=Carry.csv(large,plan);
  assert.equal(text.split('\r\n').filter(l=>l.includes('"411000"')).length,100);
  assert.ok(text.includes('"C99";"\'=nom 99";0,01;0,00'));
});

test('FIN-005 · corriger une reprise par contrepassation préserve sa référence de pièce',()=>{
  const d=build([start,fees]), first=Carry.build(d);
  const old={op:'glEntry',ref:'AN1',date:first.date,data:Carry.entries(d,first)[0]};
  const undo={op:'glReverse',ref:'UNDO1',date:old.date,data:{source:'AN1',memo:'Revoir les frais'}};
  const source=[start,fees,old,undo,sale];
  const revised=build(source), proposal=Carry.build(revised);
  assert.notEqual(proposal.piece,first.piece);
  assert.equal(proposal.result,265n);
  const posted={...old,ref:'AN2',data:Carry.entries(revised,proposal)[0]};
  const day=build([...source,posted],{from:old.date,to:old.date});
  assert.equal(day.opening,true);
  assert.equal(day.totals.find(t=>t.account==='129000').balance,0n);
  assert.equal(day.totals.find(t=>t.account==='120000').balance,-265n);
  assert.equal(Statements.build(day).assets,Statements.build(revised).assets);
});

test('FIN-005 · compte client paramétré et libellé de tiers obligatoire',()=>{
  const d=build([event('AUTRE',[
    line('418000','Clients',500n,'C1','Client A'),
    line('418000','Clients',-500n,'C2','Client B'),
  ])]);
  d.accounts={...d.accounts,client:'418000'};
  const p=Carry.build(d);
  assert.equal(find(p,'418000','C1').debit,500n);
  assert.equal(find(p,'418000','C2').credit,500n);
  blocked({...d,rows:d.rows.map(r=>({...r,party:'',name:''}))},/Tiers incomplet/);
  blocked({...d,rows:d.rows.map(r=>({...r,name:''}))},/Tiers incomplet/);
});

test('FIN-005 · ne pas créer un résultat sur un compte affecté à la banque',()=>{
  const d=build([sale]);
  d.accounts={...d.accounts,bank:'120000'};
  d.names.set('120000','Banque');
  blocked(d,/paramétrage du cabinet/);
});
