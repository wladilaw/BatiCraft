// FIN-006 · Prorata Rust et écritures appariées, jusqu’à la sauvegarde rejouée.
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {test} from 'node:test';
import {runInNewContext} from 'node:vm';
const load=(file,encoding='utf8')=>readFile(new URL('../'+file,import.meta.url),encoding);
const {instance}=await WebAssembly.instantiate(await load('target/bridge.wasm',null),{});
const names=['app','acceptance','consumer','france','ledger','supply','postings','practice','cab-pack',
  'matching','general','statements','carry','cutoff'];
const [app,...scripts]=await Promise.all(names.map(n=>load('ui/'+n+'.js')));
const {SalesBook,Supply,General,Cutoff,Statements,Carry}=runInNewContext([
  app.match(/^const units = .*$/m)[0],
  app.match(/^const vat = .*$/m)[0],
  app.match(/function scaled\([^]*?\n\}/)[0],
  ...scripts,'({SalesBook,Supply,General,Cutoff,Statements,Carry})',
].join('\n'),{wasm:instance.exports,TextEncoder,Blob,atob});

const from='2025-01-01', to='2025-12-31', start='2025-12-01', end='2026-01-31', today='2026-01-07';
const opening='2026-01-01';
const book=SalesBook.replay(instance.exports,[],[]);
const sites=['EX-D101','EX-D103'].map(ref=>({ref,status:'active'}));
function replay(events){
  const log=JSON.parse(JSON.stringify(events));
  return Supply.replay(log,sites,sites,log.length,book);
}
const build=(events,period={from,to})=>General.build(book,replay(events),period);
const line=(account,accountName,n)=>({
  account,accountName,party:'',name:'',debit:String(n>0n?n:0n),credit:String(n<0n?-n:0n),
});
const charge={op:'glEntry',ref:'OD-ORIG',date:start,data:{journal:'OD',piece:'ASSUR-1',
  pieceDate:start,label:'Police fictive',lines:[line('616000','Assurance',120000n),line('512000','Banque',-120000n)]}};
const next=prefix=>prefix+'-002';
const propose=(d,asOf=today,until=end)=>Cutoff.prepare(d,Cutoff.sources(d)[0].id,start,until,asOf);

test('FIN-006 · jours civils inclus, jour intercalaire et arrondi au centime',()=>{
  const leap=Cutoff.compute(30000n,'2024-02-01','2024-03-01','2024-02-28');
  assert.equal(leap.total,30);
  assert.equal(leap.future,2);
  assert.equal(leap.deferred,2000n);
  assert.equal(leap.reverse,'2024-02-29');
  const half=Cutoff.compute(1n,to,opening,to);
  assert.equal(half.deferred,1n);
  assert.equal(half.retained,0n);
  assert.equal(Cutoff.compute(500n,to,to,to).deferred,0n);
  assert.equal(Cutoff.compute(500n,opening,opening,to).deferred,500n);
  const max=9007199254740991n;
  const full=Cutoff.compute(max,start,end,to);
  assert.equal(full.retained+full.deferred,max);
  assert.equal(full.deferred,1n<<52n);
  assert.equal(instance.exports.deferred(max+1n,0,1,1),-1n);
  assert.equal(instance.exports.deferred(100n,1,0,0),-1n);
  for(const n of [0n,1,-1n,max+1n])assert.throws(()=>Cutoff.compute(n,start,end,to));
  for(const date of ['2025-02-29','2026-02-30','',null])assert.throws(()=>Cutoff.compute(1n,start,date,to));
  assert.throws(()=>Cutoff.compute(100n,end,start,to));
});

test('FIN-006 · débit 486 à la clôture, extourne à l’ouverture et résultat exact sur deux exercices',()=>{
  const original=build([charge]), p=propose(original);
  assert.equal(p.amount,120000n);
  assert.equal(p.deferred,60000n);
  assert.equal(p.reverse,opening);
  const events=Cutoff.entries(original,p,today,next);
  assert.equal(events.length,2);
  const [entry,undo]=events;
  assert.equal(entry.date,to);
  assert.equal(entry.data.lines[0].account,'486000');
  assert.equal(entry.data.lines[0].debit,'60000');
  assert.equal(entry.data.lines[1].account,'616000');
  assert.equal(entry.data.lines[1].credit,'60000');
  assert.equal(undo.op,'glReverse');
  assert.equal(undo.date,opening);
  assert.equal(undo.data.source,entry.ref);
  const log=[charge,...events], d=build(log);
  assert.equal(Statements.build(d).result,-60000n);
  const plan=Carry.build(d);
  assert.equal(plan.lines.find(r=>r.account==='486000').debit,60000n);
  const an={op:'glEntry',ref:'AN1',date:opening,data:Carry.entries(d,plan)[0]};
  const following=build([...log,an],{from:opening,to:'2026-12-31'});
  assert.equal(following.totals.find(t=>t.account==='486000').balance,0n);
  assert.equal(Statements.build(following).result,-60000n);
  assert.equal(Cutoff.sources(following).length,0);
  assert.equal(Cutoff.history(d)[0].reverseRef,undo.ref);
  assert.ok(d.rows.every(r=>!r.account.startsWith('445')));
  assert.equal(original.rows.length,2);
});

test('FIN-006 · une seule régularisation par ligne même en changeant les dates',()=>{
  const initial=build([charge]), p=propose(initial), pair=Cutoff.entries(initial,p,today,next);
  const d=build([charge,...pair]);
  const different=propose(d,today,'2026-02-10');
  assert.ok(different.issues.some(m=>m.includes('déjà')));
  assert.throws(()=>Cutoff.entries(d,different,today,next));
  const other=Cutoff.entries(initial,propose(initial,today,'2026-02-10'),today,k=>k+'-003');
  assert.throws(()=>replay([charge,...pair,...other]),/double/);
  const reversed={op:'glReverse',ref:'ANNUL',date:to,data:{source:charge.ref,memo:'Correction'}};
  assert.equal(Cutoff.sources(build([charge,reversed])).length,0);
  assert.throws(()=>replay([charge,...pair,reversed]),/contrepassée/);
  assert.doesNotThrow(()=>replay([charge,...pair,{...reversed,date:today}]));
});

test('FIN-006 · pas d’extourne automatique au-delà de l’exercice suivant',()=>{
  const d=build([charge]);
  const limit=propose(d,today,'2026-12-31');
  const [entry,undo]=Cutoff.entries(d,limit,today,next);
  assert.doesNotThrow(()=>replay([charge,entry,undo]));
  const extended=propose(d,today,'2027-01-01');
  assert.throws(()=>Cutoff.entries(d,extended,today,next),/au-delà/);
  const data={...entry.data,piece:entry.data.piece.replace(limit.end,extended.end),
    lines:[line('486000','Charges constatées d’avance',extended.deferred),line('616000','Assurance',-extended.deferred)]};
  assert.throws(()=>replay([charge,{...entry,data},undo]),/au-delà/);
  const shifted=build([charge],{from:'2025-03-01',to:'2026-02-28'});
  assert.equal(propose(shifted,'2026-03-01','2027-02-28').issues.length,0);
  assert.match(propose(shifted,'2026-03-01','2027-03-01').issues.join(' '),/au-delà/);
});

test('FIN-006 · l’import rejette le lot incomplet, les montants altérés et le faux lien source',()=>{
  const d=build([charge]);
  const [entry,undo]=Cutoff.entries(d,propose(d),today,next);
  assert.throws(()=>replay([charge,entry]),/extourne/);
  assert.throws(()=>replay([charge,entry,{...undo,date:today}]),/extourne/);
  assert.throws(()=>replay([entry,undo]));
  for(const change of [
    {piece:entry.data.piece.replace('/1/','/2/')},
    {piece:entry.data.piece.replace('/OD/','/AC/')},
    {piece:entry.data.piece.replace(start,'2025-12-02')},
    {lines:[line('486000','Charges constatées d’avance',60001n),line('616000','Assurance',-60001n)]},
    {lines:[line('486100','Autre',60000n),line('616000','Assurance',-60000n)]},
    {lines:[line('486000','Charges constatées d’avance',60000n),line('625000','Autre',-60000n)]},
  ])assert.throws(()=>replay([charge,{...entry,data:{...entry.data,...change}},undo]));
});

test('FIN-006 · seule la charge HT est ventilée sur une facture fournisseur avec TVA',()=>{
  const purchases=Supply.example(start);
  const review={op:'cabReview',ref:'R1',date:to,source:'FA-001',side:'buy',tax:'6552',memo:'',file:null,state:'todo'};
  const d=build([...purchases,review]), p=propose(d);
  assert.equal(p.row.journal,'AC');
  assert.equal(p.amount,32760n);
  assert.equal(p.deferred,16380n);
  const changed=build([...purchases,review,...Cutoff.entries(d,p,today,next)]);
  assert.equal(changed.totals.find(t=>t.account==='445660').balance,6552n);
  assert.equal(changed.totals.find(t=>t.account==='401000').balance,-39312n);
  assert.equal(changed.totals.find(t=>t.account==='601000').balance,16380n);
});

test('FIN-006 · la facture doit exister au grand livre et conserver son compte à la saisie',()=>{
  const purchases=Supply.example(start);
  const review={op:'cabReview',ref:'R1',date:to,source:'FA-001',side:'buy',tax:'6552',memo:'',file:null,state:'todo'};
  const d=build([...purchases,review]);
  const [entry,undo]=Cutoff.entries(d,propose(d),today,next);
  assert.throws(()=>replay([...purchases,entry,undo,review]),/revue de TVA/);
  const change={op:'cabProfile',ref:'P1',date:to,name:'Test',folder:'',email:'',
    accounts:{...d.accounts,material:'601100'}};
  assert.throws(()=>replay([...purchases,review,change,entry,undo]),/compte de la facture/);
  assert.doesNotThrow(()=>replay([...purchases,review,entry,undo,change]));
  const custom=build([...purchases,review,change]);
  const pair=Cutoff.entries(custom,propose(custom),today,next);
  assert.equal(pair[0].data.lines[1].account,'601100');
  assert.doesNotThrow(()=>replay([...purchases,review,change,...pair]));
});

test('FIN-006 · simulation seule avant échéance ou hors champ et CSV sans formule injectée',()=>{
  const sample=build([charge]);
  const prior=propose(sample,start), zero=propose(sample,today,to);
  assert.throws(()=>Cutoff.entries(sample,prior,start,next));
  assert.throws(()=>Cutoff.entries(sample,zero,today,next));
  const unsupported={...charge,data:{...charge.data,piece:'=ref',lines:[
    line('681120','Dotations',120000n),line('281400','Amortissement',-120000n)]}};
  const d=build([unsupported]), p=propose(d);
  assert.ok(p.issues.length);
  assert.throws(()=>Cutoff.entries(d,p,today,next));
  assert.ok(Cutoff.csv(p).includes('"\'=ref"'));
  assert.ok(Cutoff.csv(p).includes('1200,00;600,00;600,00'));
});
