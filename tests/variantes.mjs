// DEV-004 / MV-001. Le même chantier passe du chiffrage au transfert et à la sauvegarde.
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { test } from 'node:test';
import { runInNewContext } from 'node:vm';
const load=(name,encoding='utf8')=>readFile(new URL('../'+name,import.meta.url),encoding);
const {instance}=await WebAssembly.instantiate(await load('target/bridge.wasm',null),{});
const w=instance.exports;
const names=['acceptance','consumer','france','ledger','sales','supply','sections','fulfilment',
  'hub','progress','adjust','variants','app'];
const scripts=await Promise.all(names.map(f=>load('ui/'+f+'.js')));
const {V,S,Sales,France,Sections,Adjust,Hub,Progress,Fulfilment,restore}=runInNewContext(
  scripts.join('\n').replace(/\nstart\(\);\s*$/,'')+
  '\nwasm=bridge; ({V:Variants,S:SalesBook,Sales,France,Sections,Adjust,Hub,Progress,Fulfilment,'+
  'restore(data){docs=Sales.load(data);return JSON.parse(Sales.serialize())}})',
  {bridge:w,document:{querySelectorAll:()=>[],getElementById:()=>({}),addEventListener(){}},
    window:{location:{hash:''},addEventListener(){}}});
const price=(name,q,unit,price,tax='20')=>({name,ref:'',q,unit,price,disc:'0',tax,supplies:'',labour:'',fees:''});
const row=p=>({...p,option:false,hidden:false});
const tile=price('Couvertines en tuiles','10','ml','42');
const cement=price('Couvertines en béton','10','ml','48');
const wall=price('Mur en parpaings','20','m²','95');
const option={...row(price('Hydrofuge','1','forfait','80')),option:true};
const quoted=()=>({ref:'DV-1',title:'Mur de clôture',site:'Reims',client:'Camille',business:'Entreprise fictive',
  date:'2026-12-01',image:'',notes:'',groups:[{name:'Maçonnerie',option:false,
  rows:[row(wall),{...row(cement),variants:[{...tile}]},{...option}]}]});
const deduction=(amount='10000',rate='20')=>({rate,amount,reason:'Travail non réalisé'});
const data=q=>({format:'BatiCraft/Dossier-9',docs:[q],events:[],sites:[],slots:[],purchases:[]});

test('DEV-004 · comparer le béton et la tuile laisse intacts le marché et les options',()=>{
  const q=quoted();
  const r=q.groups[0].rows[1];
  assert.ok(V.valid(q));
  w.reset();
  assert.equal(w.add(1000n,4900n,0n,2000n,0),4900n);
  assert.equal(w.add(1000n,2300n,0n,2000n,1),2300n);
  assert.equal(V.net(r.variants[0])-V.net(r),-6000n);
  assert.equal(w.total(0,0),4900n);
  assert.equal(w.total(1,0),2300n);
  assert.equal(V.totals(q).gross,285600n);
  assert.equal(Sections.tree(q).root.optional,8000n);
  q.groups[0].rows[1]=V.replace(r,0);
  assert.equal(V.totals(q).gross,278400n);
  assert.equal(S.quotation(w,q).rows.length,2);
  assert.equal(q.groups[0].rows[1].variants[0].name,cement.name);
  assert.deepEqual(JSON.parse(JSON.stringify(V.replace(q.groups[0].rows[1],0).variants)),r.variants);
  assert.equal(r.name,cement.name);
  assert.throws(()=>V.replace({...r,metre:'10',variants:[{...tile,q:'9'}]},0),/métré/);
});

test('MV-001 · les modules utilisent tous le même montant net HT et TTC',()=>{
  const q=quoted();
  q.deductions=[deduction()];
  const rows=q.groups[0].rows;
  rows[1]=V.replace(rows[1],0);
  assert.equal(V.totals(q).ht,222000n);
  assert.equal(Hub.quote(q).ttc,266400n);
  assert.equal(Sections.tree(q).root.net,222000n);
  assert.equal(Sections.tree(q).root.optional,8000n);
  assert.equal(Adjust.plan(q,{mode:'factor',factor:'1'}).after.ttc,266400n);
  assert.equal(Fulfilment.basis(q).total.gross,266400n);
  assert.equal(Progress.basis(q).reduce((n,r)=>n+BigInt(r.net),0n),222000n);
  assert.equal(S.quotation(w,q).gross,266400n);
  const event={op:'invoice',ref:'FA1',quote:q.ref,party:'T1',date:q.date,first:q.date,count:1,deduction:deduction('2000')};
  const inv=S.replay(w,[q],[event]).papers.get('FA1');
  assert.equal(inv.gross,264000n);
  assert.equal(inv.vat,44000n);
  assert.equal(inv.rows.filter(r=>r.deduction).length,2);
  assert.equal(V.totals(q).gross,266400n);
  assert.equal(France.format(q),'BatiCraft/5');
  const copy=restore(data(q));
  assert.equal(copy.format,'BatiCraft/Dossier-9');
  assert.equal(JSON.stringify(copy.docs[0]),JSON.stringify(q));
  assert.throws(()=>restore({...data(q),format:'BatiCraft/Dossier-2'}));
});

test('MV-001 · exclure la base des options et les autres taux, y compris au dernier centime',()=>{
  const q=quoted(),r=q.groups[0].rows;
  r[0].tax='10';
  q.deductions=[deduction('47999'),deduction('1')];
  assert.equal(V.totals(q).gross,209000n);
  assert.equal(Progress.basis(q).find(x=>x.name===cement.name).net,'0');
  q.deductions.push(deduction('1'));
  assert.throws(()=>V.totals(q),/même taux/);
  assert.throws(()=>S.quotation(w,q),/même taux/);
  assert.equal(Hub.quote(q),null);
  assert.throws(()=>Progress.basis(q));
  assert.throws(()=>Sections.tree(q));
  assert.throws(()=>Fulfilment.basis(q));
});

test('DEV-004 · sauvegarde stricte des choix et des déductions, sans prix fourni par le lecteur',()=>{
  for(const patch of [{q:'0'},{price:'-10'},{disc:'101'},{tax:'17'},{price:'1.234'}, {net:'42'}, {option:true}, {variants:[]}]){
    const q=quoted();Object.assign(q.groups[0].rows[1].variants[0],patch);
    assert.equal(V.valid(q),false);
    assert.throws(()=>restore(data(q)));
  }
  for(const x of [deduction('0'),deduction('-1'),deduction('100','17'),{...deduction(),reason:''},{...deduction(),net:'50'}]){
    const q=quoted();q.deductions=[x];assert.equal(V.valid(q),false);assert.throws(()=>restore(data(q)));
  }
});

test('DEV-004 · refuser une copie qui rendrait le dossier illisible',()=>{
  const q=quoted();
  const r={...row(cement),variants:Array.from({length:12},()=>({...tile}))};
  q.groups[0].rows=Array.from({length:124},()=>r);
  assert.ok(V.canAdd(q,r));
  q.groups[0].rows.push(r);
  assert.ok(V.valid(q));
  assert.equal(V.canAdd(q,r),false);
  q.groups[0].rows.push(r);
  assert.equal(V.valid(q),false);
});
