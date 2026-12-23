// FAC-013 · Finir un poste à l’aide d’un retrait et facturer son remplaçant.
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { test } from 'node:test';
import { runInNewContext } from 'node:vm';

const load = (file, type = 'utf8') => readFile(new URL('../' + file, import.meta.url), type);
const { instance } = await WebAssembly.instantiate(await load('target/bridge.wasm', null), {});
const w = instance.exports;
const files = ['acceptance', 'consumer', 'france', 'ledger', 'supply', 'tender', 'texts', 'addenda', 'app'];
const scripts = await Promise.all(files.map(name => load('ui/' + name + '.js')));
const { SalesBook: book, Addenda: helper } =
  runInNewContext(scripts.join('\n').replace(/\nstart\(\);\s*$/, '') +
    '\nwasm=bridge; ({SalesBook,Addenda})', {
    bridge: w,
    document: {querySelectorAll: () => [], getElementById: () => ({}), addEventListener() {}},
    window: {location: {hash: ''}, addEventListener() {}},
  });

const date = '2026-12-01', stage = { op:'progress', quote:'D1', ref:'S1', date, party:'CLI-01',
  first:date, count:1, bps:4000 };
const row = {name:'Mur', ref:'L1', unit:'ml', q:'10', price:'100', disc:'10', tax:'20'};
const quote = rows => ({ ref:'D1', title:'Mur de clôture', client:'Client fictif', business:'Société fictive',
  date:'2026-11-01', groups:[{ name:'Travaux', rows }, {name:'Lot optionnel', option:true, rows:[row]}] });
const extra = {ref:'AVT-01', name:'Piliers', q:'2', unit:'u', price:'250', tax:'10',
  approved:date, proof:'Accord interne'};

const alternative = {...row, name:'Couvertines en tuiles', disc:'0', price:'80'};
const base = () => quote([{...row,disc:'0',name:'Couvertines béton',variants:[alternative]}]);
const first = q => book.replay(w,[q],[stage]).chains.get(q.ref);
const item = {...extra, name:alternative.name, q:'6',unit:'ml',price:'80',tax:'20'};
const swap = (q, entry=item, p='50') => helper.replacement(q,first(q),[],[4000],0,entry,p,date);
const invoice = x => ({...stage,ref:'S2',extras:x.next,lineBps:x.current,
  bps:book.lineProgress(x.market.base.rows,x.current,x.market.previous)});

test('FAC-013 · retrait et variante compensent exactement le reliquat sans modifier la première pièce', () => {
  const q = base(), chain = first(q), saved = structuredClone(q);
  const [p] = helper.replacementSources(q,chain,[]);
  assert.equal(p.remaining,60000n);
  assert.deepEqual({...helper.fromVariant(q,p,p.variants[0])},
    {name:alternative.name,q:'6',unit:'ml',price:'80',tax:'20'});
  const x = swap(q);
  assert.deepEqual([...x.current],[10000,10000,5000]);
  assert.equal(x.preview.gross,-14400n);
  assert.equal(x.market.base.gross,105600n);
  assert.equal(helper.replacementSources(q,chain,x.next).length,0);
  const log = [stage,invoice(x)];
  const changed = book.replay(w,[q],log), current = changed.chains.get(q.ref);
  assert.equal(changed.papers.get('S1').gross,48000n);
  assert.equal(changed.papers.get('S2').gross,28800n);
  assert.deepEqual([...helper.replacementSources(q,current,[])].map(p=>p.name),[item.name]);
  const final = book.replay(w,[q],[...log,{...stage,ref:'S3',bps:10000}]).papers.get('S3');
  assert.equal(final.gross,28800n);
  assert.deepEqual(q,saved);
});

test('FAC-013 · remise, déduction du devis, prix forfaitaire et changement de TVA', () => {
  const q = quote([{...row,variants:[{...alternative,disc:'10',tax:'10'}]}]);
  q.deductions = [{rate:'20',amount:'10000',reason:'Transport'}];
  const [p]=helper.replacementSources(q,first(q),[]);
  assert.equal(p.remaining,48000n);
  const v=helper.fromVariant(q,p,p.variants[0]);
  assert.deepEqual({...v},{name:alternative.name,q:'1',unit:'forfait',price:'432,00',tax:'10'});
  const x=swap(q,{...item,...v},'100');
  assert.equal(x.preview.ht,-4800n);
  assert.equal(x.preview.gross,-10080n);
  const inv=book.replay(w,[q],[stage,invoice(x)]).papers.get('S2');
  assert.equal(inv.gross,47520n);
  assert.equal(inv.taxes.find(t=>t.rate==='20').ht,0n);
});

test('FAC-013 · aucun ajout partiel après un échec de validation ou un conflit de référence', () => {
  const q=base(),chain=first(q),rates=[4000],added=[];
  const apply=(x,rate='50')=>helper.replacement(q,chain,added,rates,0,x,rate,date);
  for (const change of [{proof:''},{approved:'2026-12-03'},{price:'0'},{tax:'0'},{name:''},{ref:'X'.repeat(31)}])
    assert.throws(()=>apply({...item,...change}));
  for (const rate of ['-1','100,01','']) assert.throws(()=>apply(item,rate));
  assert.deepEqual(added,[]);
  assert.deepEqual(rates,[4000]);
  added.push({...extra,ref:'AVT-01-R'});
  assert.throws(()=>apply(item),/référence/);
  assert.equal(added.length,1);
});

test('FAC-013 · refuser le double retrait et écarter les options ou les lignes déjà soldées', () => {
  const q=quote([{...row,disc:'0'},{...row,disc:'0',option:true},{...row,disc:'0'}]),chain=first(q);
  const cut={...extra,ref:'R1',reduction:true,q:'1',unit:'forfait',price:'100',tax:'20'};
  const trySwap=ok=>helper.replacement(q,chain,[cut],[4000,4000,10000],0,item,'50',date,ok);
  assert.throws(()=>trySwap(false),/double déduction/);
  const x=trySwap(true);
  assert.deepEqual([...helper.replacementSources(q,chain,x.next)].map(p=>p.id),[1]);
  assert.throws(()=>helper.replacement(q,chain,x.next,x.current,0,{...item,ref:'AVT-02'},'50',date,true));
  assert.throws(()=>helper.replacement(q,chain,x.next,x.current,1,{...item,ref:'AVT-02'},'50',date,true),/autres retraits/);
  assert.equal(x.next.length,3);
});
