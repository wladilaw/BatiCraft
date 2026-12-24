// DEV-008 · Sélection sans référence partagée entre devis.
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { test } from 'node:test';
import { runInNewContext } from 'node:vm';
const load = (name,enc='utf8') => readFile(new URL('../'+name,import.meta.url),enc);
const {instance} = await WebAssembly.instantiate(await load('target/bridge.wasm',null),{});
const names = ['acceptance','consumer','france','ledger','tender','texts','sections','variants','metre','reuse','app'];
const scripts = await Promise.all(names.map(f=>load('ui/'+f+'.js')));
const {Reuse,Metre,France,Sections} = runInNewContext(
  scripts.join('\n').replace(/\nstart\(\);\s*$/,'')+'\nwasm=bridge; ({Reuse,Metre,France,Sections})',
  {bridge:instance.exports,document:{querySelectorAll:()=>[],getElementById:()=>({}),addEventListener(){}},
    window:{location:{hash:''},addEventListener(){}}});
const price = (name,unit,q,p) => ({name,unit,q,price:p,tax:'20',disc:'0',ref:'',supplies:'2',labour:'4',fees:'1'});
const row = (...args) => ({...price(...args),option:false,hidden:false});
const base = {name:'Travaux',option:false,rows:[row('Pose','u','1','10')]};
const target = () => ({ref:'NEW',title:'Maison',client:'Autre client',business:'Entreprise fictive',
  site:'Reims',date:'2026-12-23',image:'',notes:'',metre:'Longueur = 9',groups:[structuredClone(base)]});
const source = () => ({...target(),ref:'OLD',client:'Ancien client',notes:'Information à exclure',
  metre:'Longueur = 10\nEcart = 0,001\nAutreChantier = 12',deductions:[{reason:'Exclue',amount:'400',rate:'20'}],
  groups:[{name:'Clôture',path:['Maçonnerie'],option:false,metre:'Hauteur = 2',
    rows:[{...row('Mur','m²','20','95'),disc:'5',metre:{sheet:'Longueur * Hauteur',
      parts:[{parent:-1,unit:'u',name:'Blocs',formula:'Ouvrage * 10 + Ecart'}]}},
    {...row('Béton','ml','10','48'),variants:[price('Tuile','ml','10','42')]},
    {...row('Protection','forfait','1','80'),option:true,hidden:true}]},
  {name:'Finitions',option:true,rows:[row('Enduit','m²','20','1')]}]});
const plan = (q,s,...keys) => Reuse.plan(q,s,new Set(keys));

test('DEV-008 · ordre des lots, options, métrés et variantes indépendants',()=>{
  const q = target(), s = source(), initial = JSON.stringify([q,s]);
  const p = plan(q,s,'1.0','0.2','0.0','0.1');
  assert.equal(p.count,4);
  assert.equal(p.ht,228500n);
  assert.equal(p.options,10000n);
  assert.equal(p.ttc,275400n);
  assert.equal(p.hidden,1);
  assert.equal(p.groups[1].path[0],'Maçonnerie');
  assert.equal(p.groups[1].rows[0].labour,'4');
  assert.equal(p.groups[1].rows[1].variants[0].price,'42');
  const next = {...q,groups:p.groups};
  assert.ok(Metre.valid(next));
  assert.equal(Metre.calculate(next).rows[0].result.parts[0].q,'200,001');
  assert.equal(Metre.calculate({...next,metre:'Longueur = 12'}).rows[0].result.q,'20');
  assert.ok(!JSON.stringify(next).includes('AutreChantier'));
  assert.ok(!JSON.stringify(next).includes('Ancien client'));
  assert.equal(next.deductions,undefined);
  p.groups[1].rows[1].variants[0].price = '99';
  p.groups[1].rows[0].metre.parts[0].formula = '1';
  assert.equal(JSON.stringify([q,s]),initial);
});

test('DEV-008 · TVA de destination, déductions existantes et ligne seule',()=>{
  const q = target(), s = source();
  q.deductions = [{rate:'20',reason:'Déjà prévu',amount:'500'}];
  const p = plan(q,s,'0.1');
  assert.equal(p.ttc,58200n);
  assert.equal(p.groups.length,2);
  assert.equal(p.groups[1].rows.length,1);
  assert.equal(p.groups[1].rows[0].name,'Béton');
  delete q.deductions;
  q.france = {...France.base,kind:'pro',vat:'franchise'};
  assert.equal(plan(q,s,'0.1').ttc,49000n);
  const optional = plan(q,s,'1.0');
  assert.equal(optional.ttc,1000n);
  assert.equal(optional.ht,0n);
  assert.equal(optional.options,2000n);
});

test('DEV-008 · préserver une variable héritée et redéfinie dans le même lot',()=>{
  const s = source(), q = target();
  s.groups[0].metre = 'Longueur = Longueur * 2\nHauteur = 1';
  const p = plan(q,s,'0.0');
  const next = {...q,groups:p.groups};
  assert.equal(Metre.calculate(next).rows[0].result.q,'20');
  assert.equal(Sections.tree(next).ttc,p.ttc);
});

test('DEV-008 · refus sans modification des identifiants périmés et des dépassements',()=>{
  const q = target(), s = source();
  const original = JSON.stringify(q);
  assert.throws(()=>plan(q,q,'0.0'),/autre devis/);
  assert.throws(()=>plan(q,s),/Cochez/);
  assert.throws(()=>plan(q,s,'0.1','2.3'),/liste/);
  assert.throws(()=>plan({...q,groups:Array(100).fill(base)},s,'0.1'),/100 lots/);
  const full = {...base,rows:Array(500).fill(base.rows[0])};
  assert.throws(()=>plan({...q,groups:[full,full,full]},s,'0.1'),/1 500 lignes/);
  s.groups[0].rows[2].price = '-1';
  assert.throws(()=>plan(q,s,'0.2'),/montants/);
  assert.equal(plan(q,s,'0.1').ht,48000n);
  assert.equal(JSON.stringify(q),original);
});

test('DEV-008 · conserver les descriptifs de poste et de variante et les textes libres',()=>{
  const q = target(), s = source(), rows = s.groups[0].rows;
  rows[1].detail = 'Couvertines\nFinition béton';
  rows[1].variants[0].detail = 'Tuiles brunes';
  rows.push({...row('Accès à maintenir','forfait','1','0'), textOnly:true});
  const p = plan(q,s,'0.1','0.3'), copied = p.groups.at(-1).rows;
  assert.equal(copied[0].detail,rows[1].detail);
  assert.equal(copied[0].variants[0].detail,rows[1].variants[0].detail);
  assert.equal(copied[1].textOnly,true);
  assert.equal(p.ht,48000n);
  assert.equal(p.ttc,58800n);
});
