// FIN-001 / FIN-002 · Données inventées, rejeu complet du dossier.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { runInNewContext } from 'node:vm';
const modules = await Promise.all(['ledger','postings','matching','supply','cab-pack','general','assets']
  .map(name => readFile(new URL('../ui/' + name + '.js', import.meta.url), 'utf8')));
const { Assets, General, Supply } = runInNewContext(
  [...modules, '({Assets, General, Supply})'].join('\n'), { vat:['0','10','20'], Blob, TextEncoder },
);
const from = '2026-01-01', to = '2026-12-31';
const book = { papers:new Map(), receipts:new Map(), remittances:[], company:'Atelier fictif' };
const item = {
  ref:'IM-001',op:'assetNew',date:'2026-02-02',
  data:{inventory:'M-120',label:'Mini-pelle',piece:'F-125',service:'2026-07-01',
    account:'215400',cost:'1200000',residual:'120000',months:60},
};
const change = props => ({...item,data:{...item.data,...props}});
const remove = (date, reason='Fin d’utilisation') => ({
  op:'assetRetire',ref:'SORT-001',date,data:{source:item.ref,reason},
});
const replay = events => Supply.replay(JSON.parse(JSON.stringify(events)),[],[]);
function model(events, start=from, end=to) {
  const supply = replay(events);
  const d = General.build(book,supply,{from:start,to:end});
  const m = Assets.build(d,supply);
  return {...m,supply,d,first:m.rows[0]};
}
const entry = (m,ref='OD-001') => {
  const data = Assets.proposal(m.first,m.d);
  return {op:'glEntry',ref,date:data.pieceDate,data};
};
const reverse = (date=to) => ({op:'glReverse',ref:'CP-001',date,data:{source:'OD-001',memo:'Erreur de période'}});
const line = (account,n) => ({account,accountName:account,party:'',name:'',
  debit:n>0n?String(n):'0',credit:n<0n?String(-n):'0'});
const purchase = {op:'glEntry',ref:'OD-100',date:item.date,data:{
  journal:'OD',pieceDate:item.date,piece:'F-125',label:'Achat machine',
  lines:[line('215400',1200000n),line('404000',-1200000n)],
}};

test('FIN-001 · format, unicité du numéro et du justificatif, dates et valeurs',()=>{
  for(const patch of [
    {inventory:' '},{inventory:' M-120'},{label:'texte\ntexte'},{piece:''},{account:'601000'},{account:215400},
    {service:'2026-02-29'},{service:'2026-01-31'},{service:'9999-12-31'},{months:0},{months:601},{months:1.5},
    {months:'12'},{cost:1200000},{cost:'01200000'},{cost:'9007199254740992'},
    {cost:'120000'},{residual:'-1'},{residual:'1200001'},{net:3000},
  ]) assert.throws(()=>replay([change(patch)]),JSON.stringify(patch));
  assert.throws(()=>replay([item,{...change({inventory:'m-120'}),ref:'IM-002'}]),/inventaire/);
  assert.throws(()=>replay([item,remove(to),{...item,ref:'IM-002'}]),/inventaire/);
  assert.throws(()=>replay([item,remove(from)]),/antérieure/);
  assert.throws(()=>replay([item,remove(to,'')]),/motif/);
  assert.throws(()=>replay([item,remove(to),{...remove(to),ref:'SORT-002'}]),/déjà sorti/);
});

test('FIN-001 · entrée du registre distincte de l’acquisition et des comptes',()=>{
  const m = model([item]);
  assert.equal(m.count,1);
  assert.equal(m.cost,1200000n);
  assert.equal(m.d.rows.length,0);
  assert.ok(m.issues.some(i=>i.reason.includes('Acquisition')));
  const posted = model([item,purchase]);
  assert.ok(!posted.issues.some(i=>i.reason.includes('Acquisition')));
  const other = {...change({inventory:'M-121'}),ref:'IM-002'};
  assert.ok(model([item,other,purchase]).issues.some(i=>i.reason.includes('Acquisition')));
  assert.equal(model([item],from,'2026-01-31').count,0);
  assert.equal(model([item],from,'2026-06-30').expected,0n);
  assert.equal(model([item],from,'2026-06-30').net,1200000n);
});

test('FIN-002 · six mois, années bissextiles et achèvement à la valeur résiduelle',()=>{
  const m = model([item]);
  assert.equal(m.expected,108000n);
  assert.equal(m.pending,108000n);
  assert.equal(m.net,1092000n);
  const plan=Assets.schedule(m.first);
  assert.equal(plan.length,6);
  assert.equal(plan[2].value,216000n);
  assert.equal(plan.at(-1).to,'2031-06-30');
  assert.equal(plan.at(-1).net,120000n);
  assert.equal(plan.reduce((s,p)=>s+p.value,0n),1080000n);
  assert.equal(model([item],'2032-01-01','2032-12-31').expected,0n);
});

test('FIN-002 · prorata à l’anniversaire mensuel et arrondi cumulatif sans dérive',()=>{
  const asset={...change({service:'2024-01-31',months:2,cost:'3101',residual:'0'}),date:'2024-01-31'};
  const a=model([asset],'2024-01-01','2024-12-31').first;
  assert.equal(a.end,'2024-03-31');
  assert.equal(Assets.accrued(a,'2024-02-29'),1551n);
  assert.equal(Assets.dotation(a,'2024-02-29','2024-03-30'),1550n);
  let total=0n;
  for(let t=Date.parse(a.service);t<Date.parse(a.end);t+=86400000){
    const date=new Date(t).toISOString().slice(0,10);
    total+=Assets.dotation(a,date,date);
  }
  assert.equal(total,3101n);
  const large = change({months:600,cost:'9007199254740991',residual:'1'});
  const plan=Assets.schedule(model([large]).first);
  assert.equal(plan.at(-1).net,1n);
  assert.equal(plan.reduce((s,p)=>s+p.value,0n),9007199254740990n);
});

test('FIN-002 · OD soumise à confirmation et rejouée une seule fois',()=>{
  const od=entry(model([item]));
  assert.equal(od.date,to);
  assert.equal(od.data.lines[0].account,'681120');
  assert.equal(od.data.lines[0].debit,'108000');
  assert.equal(od.data.lines[1].account,'281540');
  assert.equal(od.data.lines[1].credit,'108000');
  const m=model([item,purchase,od]);
  assert.equal(m.posted,m.expected);
  assert.equal(m.pending,0n);
  assert.equal(m.issues.length,0);
  assert.equal(m.d.debit,1308000n);
  assert.equal(m.d.debit,m.d.credit);
  assert.throws(()=>entry(m),/Aucune dotation/);
  assert.throws(()=>replay([od,item]),/réservée/);
  const duplicate={...od,ref:'OD-002',data:{...od.data,piece:od.data.piece.replace(/\/1$/,'/2')}};
  assert.throws(()=>replay([item,od,duplicate]),/chevauche/);
  const overlap=entry(model([item],'2026-10-01',to),'OD-002');
  assert.throws(()=>replay([item,od,overlap]),/chevauche/);
  const tampered=structuredClone(od);
  tampered.data.lines[0].debit=tampered.data.lines[1].credit='108001';
  assert.throws(()=>replay([item,tampered]),/Montant/);
  assert.throws(()=>replay([item,{...od,data:{...od.data,piece:od.data.piece.replace('07-01','06-30')}}]),/Dates/);
});

test('FIN-002 · périodes disjointes et contrepassation traçable',()=>{
  const middle=entry(model([item],'2026-09-01','2026-10-31'));
  const two=model([item,middle]);
  assert.equal(two.first.gaps.length,2);
  assert.equal(two.first.gaps[0].to,'2026-08-31');
  assert.equal(two.first.gaps[1].from,'2026-11-01');
  assert.equal(two.posted,36000n);
  assert.equal(two.pending,72000n);
  const left=entry(two,'OD-002'), right=entry(model([item,middle,left]),'OD-003');
  assert.equal(model([item,middle,left,right]).pending,0n);
  const cancel=reverse('2026-10-31');
  const after=model([item,middle,cancel],'2026-09-01','2026-10-31');
  assert.equal(after.posted,0n);
  assert.equal(after.pending,36000n);
  assert.equal(after.first.history[0].reversal.ref,'CP-001');
  const replacement=entry(after,'OD-004');
  assert.match(replacement.data.piece,/\/2$/);
  assert.equal(model([item,middle,cancel,replacement]).posted,36000n);
});

test('FIN-002 · sortie motivée, dernier jour exclu, aucune cession inventée',()=>{
  const od=entry(model([item]));
  assert.throws(()=>replay([item,od,remove(to)]),/Contrepassez/);
  const retired=model([item,remove('2026-10-01')]);
  assert.equal(retired.count,0);
  assert.equal(retired.cost,0n);
  assert.equal(retired.net,0n);
  assert.equal(retired.expected,54000n);
  assert.equal(retired.first.net,1146000n);
  assert.equal(retired.d.count,0);
  assert.equal(entry(retired).date,'2026-09-30');
  assert.equal(Assets.schedule(retired.first).at(-1).to,'2026-09-30');
  const early = model([item,remove('2026-06-01')]);
  assert.equal(early.expected,0n);
  assert.equal(Assets.schedule(early.first).length,0);
  assert.equal(model([item,remove('2027-02-01')]).count,1);
});

test('FIN-001 · CSV du registre, historique et protection des cellules de formule',()=>{
  const m=model([change({label:'=TEST'}),remove('2026-10-01','+Rotation')]);
  const csv=Assets.csv(m.d,m.supply);
  assert.ok(csv.includes('10800,00'));
  assert.ok(csv.includes('540,00'));
  assert.ok(csv.includes("'=TEST") && csv.includes("'+Rotation"));
  assert.equal(csv,Assets.csv(m.d,replay(m.supply.log)));
});

test('FIN-002 · retrait rétroactif après contrepassation, sans antidater la dotation corrigée',()=>{
  const od=entry(model([item]));
  const events=[item,od,reverse(),remove('2026-10-01')];
  const canceled=model(events);
  assert.equal(canceled.pending,54000n);
  const replacement=entry(canceled,'OD-002');
  assert.equal(replacement.date,to);
  assert.match(replacement.data.piece,/2026-09-30/);
  const final=model([...events,replacement]);
  assert.equal(final.posted,54000n);
  assert.equal(final.pending,0n);
  assert.equal(final.issues.length,1);
  assert.equal(final.issues[0].blocking,true);
  assert.match(final.issues[0].reason,/281540/);
  const future=model([item,od,reverse('2027-01-05')]);
  assert.equal(future.posted,108000n);
  assert.equal(future.pending,0n);
  assert.equal(future.issues[0].blocking,true);
  assert.throws(()=>replay([...events,{...replacement,date:'2026-09-30',
    data:{...replacement.data,pieceDate:'2026-09-30'}}]),/chevauche/);
});

test('FIN-001 · aucune sortie, dotation ou correction future dans la vue antérieure',()=>{
  const past=model([item]);
  const futureOD=entry(model([item],'2027-01-01','2027-12-31'));
  const events=[item,futureOD,reverse('2028-01-01'),remove('2028-01-15','Sortie confidentielle')];
  const before=model(events);
  assert.equal(before.first.retired,null);
  assert.equal(before.first.history.length,0);
  assert.equal(Assets.csv(before.d,before.supply),Assets.csv(past.d,past.supply));
  assert.equal(Assets.schedule(before.first).length,Assets.schedule(past.first).length);
  const mid=model(events,'2027-01-01','2027-12-31');
  assert.equal(mid.first.history[0].reversal,null);
  assert.equal(mid.first.retired,null);
  const after=model(events,'2028-01-01','2028-12-31');
  assert.equal(after.first.retired.reason,'Sortie confidentielle');
  assert.equal(after.first.history[0].reversal.ref,'CP-001');
});

test('FIN-001 · sortie bloquante si l’acquisition ou l’amortissement reste en compte',()=>{
  const retirement=remove('2026-10-01');
  const od=entry(model([item,retirement]));
  const events=[item,purchase,retirement,od];
  const needsReview = m => m.issues.some(i=>i.blocking && i.reason.includes('Solde de sortie'));
  assert.ok(needsReview(model(events)));
  assert.ok(needsReview(model(events,'2027-01-01','2027-12-31')));
  const disposal = {op:'glEntry',ref:'OD-101',date:retirement.date,data:{
    journal:'OD',pieceDate:retirement.date,piece:retirement.ref,label:'Sortie machine',
    lines:[line('215400',-1200000n),{...line('281540',54000n),accountName:od.data.lines[1].accountName},line('657000',1146000n)],
  }};
  const done=model([...events,disposal]);
  assert.ok(done.issues.length);
  assert.ok(done.issues.every(i=>i.blocking===false));
  const other = {...disposal,data:{...disposal.data,piece:'SORT-002'}};
  assert.ok(needsReview(model([...events,other])));
  const canceled={...reverse(),ref:'CP-001',data:{source:disposal.ref,memo:'Révision'}};
  assert.ok(needsReview(model([...events,disposal,canceled])));
  const correction={...reverse(),data:{source:purchase.ref,memo:'Acquisition annulée'}};
  assert.ok(!needsReview(model([item,purchase,remove('2026-03-01'),correction])));
});
