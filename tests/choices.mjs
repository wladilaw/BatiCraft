// DEV-027 · Simulations avec les prix en centimes du pont Rust.
import { readFile } from 'node:fs/promises';
import { test } from 'node:test';
import { runInNewContext } from 'node:vm';
import assert from 'node:assert/strict';

const load = (name, enc='utf8') => readFile(new URL('../'+name,import.meta.url), enc);
const {instance} = await WebAssembly.instantiate(await load('target/bridge.wasm',null));
const files = ['acceptance','consumer','france','ledger','tender','texts','variants','revision','invoice-print','letterhead','choices','app'];
const scripts = await Promise.all(files.map(name=>load('ui/'+name+'.js')));
const {Choices:C,Revision,Variants,France} = runInNewContext(
  scripts.join('\n').replace(/\nstart\(\);\s*$/,'')+'\nwasm=bridge; ({Choices,Revision,Variants,France})',
  {bridge:instance.exports,document:{querySelectorAll:()=>[],getElementById:()=>({}),addEventListener(){}},
    window:{location:{hash:''},addEventListener(){}}});

const line = {name:'Mur',ref:'M1',price:'95',unit:'m²',q:'20',disc:'0',tax:'20',option:false,hidden:false};
function quote() {
  const tile = {name:'Tuiles',ref:'T',price:'35',unit:'ml',q:'12',disc:'0',tax:'20',
    detail:'Pose croisée',supplies:'20',labour:'10',fees:''};
  return {title:'Construction',ref:'DV-54',client:'Client A',business:'Entreprise B',date:'2026-12-01',
    site:'Cour',notes:'',image:'',deductions:[{reason:'Nettoyage assuré par le client',amount:'10000',rate:'20'}],
    groups:[{name:'Clôture',option:false,rows:[{...line},{...line,name:'Béton',detail:'Lissé',price:'40',
      unit:'ml',q:'12',variants:[tile]},{...line,name:'Hydrofuge',q:'1',price:'80',option:true}]},
      {name:'Entretien',option:true,rows:[{...line,name:'Reprise',q:'1',price:'150',disc:'10',tax:'10'}]}]};
}

test('DEV-027 · combiner finition, prestation et lot sans cumul, conserver les descriptifs et la moins-value',()=>{
  const q = quote(), original = JSON.stringify(q), s = C.initial(q);
  assert.equal(C.plan(q,s).changes,0);
  assert.equal(Variants.totals(q).gross,273600n);
  s[0].rows[1].pick = 1;
  s[0].rows[2].include = true;
  const first = C.plan(q,s);
  assert.equal(first.totals.gross,276000n);
  assert.equal(first.next.groups[0].rows[1].detail,'Pose croisée');
  assert.equal(first.next.groups[0].rows[1].variants[0].detail,'Lissé');
  s[1].include = true;
  const both = C.plan(q,s);
  assert.equal(both.changes,3);
  assert.equal(both.totals.ht,243500n);
  assert.equal(both.totals.gross,290850n);
  assert.equal(both.next.deductions[0].amount,'10000');
  s[1].include = false;
  s[0].rows[1].include = false;
  const excluded = C.plan(q,s);
  assert.equal(excluded.totals.ht,188000n);
  assert.equal(excluded.next.groups[0].rows[1].name,'Béton');
  assert.equal(JSON.stringify(q),original);
});

test('DEV-027 · un mauvais taux, un métré incompatible ou une variante inconnue bloquent le calcul entier',()=>{
  const q = quote(), s = C.initial(q);
  s[0].include = false;
  s[1].include = true;
  assert.throws(()=>C.plan(q,s),/même taux/);
  s[0].include = true;
  s[0].rows[1].pick = 2;
  assert.throws(()=>C.plan(q,s),/introuvable/);
  s[0].rows[1].pick = 1;
  q.groups[0].rows[1].metre = {};
  q.groups[0].rows[1].variants[0].q='13';
  assert.throws(()=>C.plan(q,s),/métré/);
  assert.equal(q.groups[0].rows[1].name,'Béton');
  assert.throws(()=>C.plan({...q,direct:true},s),/devis/);
});

test('DEV-027 · le nouvel indice garde le texte et les lignes masquées à l’identique',()=>{
  const q = quote();
  q.groups[0].rows.push({...line,hidden:true,name:'Interne'},
    {...line,name:'Finition en rive',textOnly:true,ref:'',unit:'forfait',price:'0',q:'1'});
  const copy = Revision.create(q,[q],'2026-12-23'), s = C.initial(copy);
  for(const item of s[0].rows.slice(3)) item.include = false;
  s[0].rows[1].pick = 1;
  const {next,changes} = C.plan(copy,s);
  assert.equal(changes,1);
  assert.equal(next.ref,'DV-54-R01');
  assert.equal(next.groups[0].rows[3].option,false);
  assert.equal(next.groups[0].rows[4].option,false);
  assert.equal(q.groups[0].rows[1].name,'Béton');
});

test('DEV-027 · une commande ou une étude liée impose un indice, même avec une fiche contact',()=>{
  const supply = {sources:new Set(['DV-54']),contacts:new Map(),parties:new Map(),orders:new Map()};
  supply.orders.set('BC-03',{source:'DV-54'});
  assert.equal(C.linkedWork(supply,'DV-54'),true);
  supply.contacts.set('DV-54',{});
  assert.equal(C.linkedWork(supply,'DV-54'),true);
  supply.orders.clear();
  assert.equal(C.linkedWork(supply,'DV-54'),false);
  supply.progress = {sources:new Set(['DV-54'])};
  assert.equal(C.linkedWork(supply,'DV-54'),true);
  assert.equal(C.linkedWork(supply,'DV-55'),false);
});

test('DEV-027 · autoliquidation et moins-value à 0 % orientent vers le parcours de révision',()=>{
  const q = quote();
  q.france = {...France.base,kind:'pro',vat:'reverse',nature:'services',subcontract:true};
  q.deductions[0].rate = '0';
  const base = Revision.create(q,[q],'2026-12-23');
  assert.equal(base.france.vat,'normal');
  assert.equal(base.deductions[0].rate,'0');
  assert.equal(C.taxHelp(q,q),'');
  assert.throws(()=>C.plan(base,C.initial(base)),/même taux/);
  const help = C.taxHelp(q,base);
  assert.equal(help.includes('data-act="reviseQuote"'),true);
  assert.equal(help.includes('data-key="DV-54"'),true);
  assert.equal(help.includes('Mentions France'),true);
  assert.equal(help.includes('Options et moins-values'),true);
  assert.equal(Variants.totals(q).gross,228000n);
});

test('DEV-027 · fiche client imprimable avec en-tête, deux prix, variantes et aucune donnée interne',()=>{
  const q = quote();
  q.letterhead = {business:q.business,accent:'navy',logo:'',trade:'Maçonnerie & taille de pierre',
    contact:'Luc Martin',address:'12 rue du Port, 51100 Reims',email:'mur@example.invalid',phone:''};
  q.notes = 'INTERNE_notes';
  q.printHeading = 'INTERNE_entete';
  Object.assign(q.groups[0].rows[0],{name:'Mur <jardin>',ref:'INTERNE_code',supplies:'8888',labour:'7777',fees:'6666'});
  q.groups[0].rows.push({...line,hidden:true,name:'INTERNE_ligne',detail:'INTERNE_descriptif',q:'1',price:'12'});
  q.groups.push({name:'INTERNE_lot',option:false,rows:[{...line,hidden:true,name:'INTERNE_pose',price:'0'}]});
  const original = JSON.stringify(q);
  const base = Revision.create(q,[q],'2026-12-23'), s = C.initial(base);
  s[0].rows[1].pick = 1;
  s[0].rows[2].include = true;
  const result = C.plan(base,s), proposed = JSON.stringify(result.next);
  const html = C.sheet(q,result);
  for (const label of ['Fiche de choix','Simulation sans accord client','Entreprise B','Client A','Maçonnerie &amp;',
    'mur@example.invalid','lh-navy','Devis DV-54 du 01/12/2026','Mur &lt;jardin&gt;','Béton','Tuiles','Lissé','Pose croisée',
    'Variante retenue','Option retenue','Option non retenue','Nettoyage assuré par le client','−100,00 €',
    '−60,00 €','+24,00 €','HT','TVA','TTC','prestations retenues non détaillées']) {
    assert.equal(html.includes(label),true,label);
  }
  for(const secret of ['INTERNE','<jardin>','8888','7777','6666','DV-54-R01','Accord consigné','Déboursé','Marge'])
    assert.equal(html.includes(secret),false,secret);
  assert.equal(JSON.stringify(q),original);
  assert.equal(JSON.stringify(result.next),proposed);
});

test('DEV-027 · fiche d’une prestation écartée, sans exposer les finitions non choisies',()=>{
  const q = quote(), s = C.initial(q);
  s[0].rows[1].include=false;
  const html = C.sheet(q,C.plan(q,s));
  assert.equal(html.includes('Écarté'),true);
  assert.equal(html.includes('−480,00 €'),true);
  assert.equal(html.includes('−576,00 €'),true);
  assert.equal(html.includes('Tuiles'),false);
});
