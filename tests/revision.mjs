// DEV-003, DEV-004 et DEV-020. Cas indépendants du formulaire de révision.
import { readFile } from 'node:fs/promises';
import { test } from 'node:test';
import { runInNewContext } from 'node:vm';
import assert from 'node:assert/strict';

const load = (name, enc='utf8') => readFile(new URL('../'+name,import.meta.url), enc);
const {instance} = await WebAssembly.instantiate(await load('target/bridge.wasm',null));
const files = ['acceptance','consumer','france','ledger','tender','texts','variants','revision','app'];
const scripts = await Promise.all(files.map(name=>load('ui/'+name+'.js')));
const {Revision:R,France,Consumer,Variants} = runInNewContext(
  scripts.join('\n').replace(/\nstart\(\);\s*$/,'')+'\nwasm=bridge; ({Revision,France,Consumer,Variants})',
  {bridge:instance.exports,document:{querySelectorAll:()=>[],getElementById:()=>({}),addEventListener(){}},
    window:{location:{hash:''},addEventListener(){}}});
const date = '2026-12-23';
const row = {name:'Mur',ref:'M1',price:'95',unit:'m²',q:'20',disc:'0',tax:'20',option:false,hidden:false};
function quote() {
  return {title:'Construction',ref:'DV-54',client:'Client A',business:'Entreprise B',date:'2026-12-01',
    site:'Cour',notes:'',image:'',groups:[{name:'Clôture',option:false,rows:[{...row}]}]};
}
const draft = q => R.create(q,[q],date);
const total = report => report.changes.reduce((n,r)=>n+r.delta,0n);
test('DEV-020 · nouvelle référence unique, engagements et commande à requalifier',()=>{
  const q = quote();
  q.france = {...France.base,kind:'person',buyerAddress:'Adresse fictive',order:'BC-01',reduced:'Justificatif',
    contract:{...Consumer.base,signed:'2026-12-02',start:'2026-12-22'}};
  const original = JSON.stringify(q);
  const a = draft(q);
  assert.equal(a.ref,'DV-54-R01');
  assert.equal(a.date,date);
  assert.equal(a.france.order,'');
  assert.equal(a.france.reduced,'');
  assert.equal(a.france.contract.signed,'');
  assert.equal(a.france.contract.start,'');
  a.groups[0].rows[0].price = '96';
  const b = R.create(a,[q,a,{...a,ref:'dv-54-r12'}],date);
  assert.equal(b.ref,'DV-54-R13');
  assert.equal(b.groups[0].rows[0].price,'96');
  assert.equal(JSON.stringify(q),original);
  assert.equal(R.compare(q,b).after.ht,192000n);
  assert.throws(()=>R.create(a,[q],date),/Rouvrez/);
  assert.throws(()=>draft({...q,ref:'a'.repeat(138)}),/référence/);
});

test('DEV-003 · ajouts, retraits, quantités, remises, TVA et déplacement entre lots',()=>{
  const q=quote(), b=draft(q);
  q.groups[0].rows.push({...row,ref:'B',q:'2',price:'20',name:'Béton'});
  b.groups[0].path=['Jardin'];
  Object.assign(b.groups[0].rows[0],{q:'10',price:'100',tax:'10',disc:'5'});
  b.groups[0].rows.push({...row,ref:'T',name:'Tuile',q:'2',price:'30'});
  const report=R.compare(q,b);
  assert.equal(report.before.ht,194000n);
  assert.equal(report.after.ht,101000n);
  assert.equal(report.after.gross,111700n);
  assert.equal(report.changes.length,3);
  assert.equal(report.changes.find(x=>x.action==='Retrait').delta,-4000n);
  assert.equal(report.changes.find(x=>x.action==='Ajout').delta,6000n);
  const change=report.changes.find(x=>x.action==='Modification');
  assert.equal(change.after.group,'Jardin › Clôture');
  assert.equal(change.after.qty,10000n);
  assert.equal(change.after.discount,500n);
  assert.equal(total(report),report.after.ht-report.before.ht);
});

test('DEV-004 · couvertines et moins-value, aucune double déduction ni coût confidentiel',()=>{
  const q = quote(), lot=q.groups[0];
  const fixed={unit:'ml',q:'10',disc:'0',tax:'20',supplies:'999',labour:'',fees:''};
  lot.rows.push({...fixed,ref:'B',name:'Béton',price:'48',hidden:false,option:false,
    variants:[{...fixed,ref:'T',name:'Tuile',price:'42'}]});
  lot.rows.push({...row,name:'Hydrofuge',q:'1',ref:'HY',price:'80',option:true});
  const b=draft(q);
  b.groups[0].rows[1]=Variants.replace(lot.rows[1],0);
  b.deductions=[{amount:'10000',rate:'20',reason:'Évacuation'}];
  const report=R.compare(q,b);
  assert.equal(report.before.ht,238000n);
  assert.equal(report.after.ht,222000n);
  assert.equal(report.after.optional,8000n);
  assert.equal(report.after.deducted,-10000n);
  assert.equal(total(report),-16000n);
  assert.equal(total(R.compare(b,q)),16000n);
  b.groups[0].rows[2].option=false;
  assert.equal(total(R.compare(q,b)),-8000n);
  b.groups[0].rows.push({...row,name:'Interne',hidden:true,ref:'SECRET'});
  const hidden=R.compare(q,b);
  assert.equal(total(hidden),182000n);
  assert.doesNotMatch(JSON.stringify(hidden,(_,v)=>typeof v==='bigint'?String(v):v),/Interne|SECRET|supplies|labour|fees/);
});

test('DEV-020 · ne pas confondre deux clients ou deux entreprises ni masquer un prix invalide',()=>{
  const q=quote(), b=draft(q);
  for(const other of [q,{...b,client:''},{...b,business:'Autre'},{...b,client:'Autre'}])
    assert.throws(()=>R.compare(q,other),/même client/);
  b.groups[0].rows[0].price='-1';
  assert.throws(()=>R.compare(q,b));
  q.france={...France.base,kind:'pro',buyerId:'000123455'};
  const c=draft(q);
  assert.ok(R.compatible(q,c));
  c.france.sellerId='000123455';
  assert.equal(R.compatible(q,c),false);
  c.france={...q.france,buyerId:'000111222'};
  assert.equal(R.compatible(q,c),false);
});

test('DEV-003 · mêmes références multiples et prix écrits autrement',()=>{
  const q=quote();
  q.groups[0].rows.push({...row,q:'1'});
  const b=draft(q);
  b.groups[0].rows.reverse();
  b.groups[0].rows[0].price='95,00';
  b.groups[0].rows[1].labour='47';
  assert.equal(R.compare(q,b).changes.length,0);
  b.groups[0].rows.unshift({...row,q:'3'});
  const report=R.compare(q,b);
  assert.equal(report.changes.length,1);
  assert.equal(report.changes[0].action,'Ajout');
  assert.equal(report.changes[0].delta,28500n);
});

test('DEV-020 · reconfirmer la TVA après une autoliquidation sans réaffecter la déduction',()=>{
  const q = quote();
  q.france = {...France.base,kind:'pro',buyerId:'000123455',vat:'reverse',subcontract:true,nature:'services'};
  q.deductions = [{rate:'0',reason:'Évacuation',amount:'10000'}];
  const b = draft(q);
  assert.equal(Variants.totals(q).gross,180000n);
  assert.equal(b.france.vat,'normal');
  assert.equal(b.france.subcontract,false);
  assert.equal(b.deductions[0].rate,'0');
  assert.throws(()=>R.compare(q,b),e=>e.quote===b && /TVA et les moins-values/.test(e.message));
  b.deductions[0].rate='20';
  assert.equal(R.compare(q,b).after.gross,216000n);
  const c=draft(q);
  c.france.vat='reverse';
  c.france.subcontract=true;
  assert.equal(R.compare(q,c).after.gross,180000n);
  assert.equal(q.deductions[0].rate,'0');
});

test('DEV-003 · comparer les descriptifs et textes sans révéler un poste masqué',()=>{
  const q=quote(), rows=q.groups[0].rows;
  rows[0].detail='Mur de clôture\nFinition brute';
  rows.push({...row,ref:'',unit:'forfait',q:'1',price:'0',textOnly:true,name:'Accès libre'});
  rows.push({...row,hidden:true,detail:'Confidentiel'});
  const b=draft(q), revised=b.groups[0].rows;
  assert.equal(R.compare(q,b).changes.length,0);
  revised[0].detail='Mur de clôture\nEnduit';
  revised[1].name='Accès par le jardin';
  revised[2].detail='Information interne';
  const report=R.compare(q,b);
  assert.equal(report.before.gross,report.after.gross);
  assert.equal(report.changes.length,2);
  assert.equal(report.changes[0].before.detail,rows[0].detail);
  assert.equal(report.changes[0].after.detail,revised[0].detail);
  assert.equal(report.changes[1].after.kind,'Texte libre');
  assert.ok(report.changes.every(c=>c.action==='Modification'&&c.delta===0n));
  assert.equal(R.compatible(q,{...b,direct:true}),false);
});
