// FAC-013 · Le poste sert de base de calcul, sans réécriture du devis.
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

test('FAC-013 · calcul sur le net après remise, moins-value initiale et première situation', () => {
  const q = quote([row, {...row, option:true}, {...row, q:'1', disc:'0', textOnly:true, price:'0'}]);
  q.deductions = [{amount:'10000',rate:'20',reason:'Transport'}];
  const initial = structuredClone(q);
  const chain = book.replay(w,[q],[stage]).chains.get(q.ref);
  const posts = helper.sources(chain.base,chain);
  assert.equal(posts.length,1);
  const p = posts[0];
  assert.deepEqual([p.net,p.billed,p.remaining], [80000n,32000n,48000n]);
  const x = helper.proposal(p,'12,5',book.reductionLimit(w,q,chain,'20'));
  assert.deepEqual({...x},{name:'Retrait · Mur',price:'60,00',tax:'20',q:'1',unit:'forfait'});
  assert.deepEqual(q,initial);
});

test('FAC-013 · le complément approuvé utilise son propre cumul après un avenant négatif', () => {
  const q = quote([{...row,disc:'0'}]);
  const extras = [{...extra,ref:'MV-1', reduction:true,q:'1',price:'100',tax:'20'},extra];
  const first = {...stage,lineBps:[4000,0,2000],extras,bps:3571};
  const chain = book.replay(w,[q],[first]).chains.get(q.ref);
  const posts = helper.sources(chain.base,chain);
  assert.deepEqual(Array.from(posts, p => [p.id,p.remaining]), [[0,60000n],[2,40000n]]);
  assert.equal(helper.proposal(posts[1],'50',40000n).price, '200,00');
  const limit = book.reductionLimit(w,q,chain,'20');
  assert.equal(limit,50000n);
  assert.throws(() => helper.proposal(posts[0],'100',limit), /plafond/);
});

test('FAC-013 · arrondi du réalisé puis calcul de la fraction sur le reste au centime', () => {
  const base = {rows:[{note:true}, {net:301n,name:'Mur'}, {deduction:true}, {net:101n,name:'Solde'}]};
  const posts = helper.sources(base,{lineBps:[5000,10000]});
  assert.equal(posts.length,1);
  const p = posts[0];
  assert.equal(p.remaining,150n);
  assert.equal(helper.proposal(p,'100',150n).price,'1,50');
  assert.equal(helper.proposal(p,'33',150n).price,'0,50');
  for (const bad of ['','0','0,01','-1','1,005','100,01'])
    assert.throws(() => helper.proposal(p,bad,150n));
  assert.throws(() => helper.proposal(p,'100',149n));
});

test('FAC-013 · conserver un centime global pour solder le marché, sans le réserver par taux', () => {
  const q = quote([{...row,disc:'0'}]);
  const chain = book.replay(w,[q],[stage]).chains.get(q.ref);
  const p = helper.sources(chain.base,chain)[0];
  const limit = book.reductionLimit(w,q,chain,'20');
  const remaining = added => helper.remainingMarket(q,chain.base,chain,added,-1);
  assert.equal(remaining([]),60000n);
  const reported = helper.proposal(p,'100',limit,remaining([]));
  assert.equal(reported.price,'599,99');
  assert.equal(reported.adjusted,true);
  const change = {...extra,ref:'MV1',reduction:true,q:'1',tax:'20',price:reported.price};
  const end = {...stage,ref:'S2',lineBps:[10000,10000],bps:10000,extras:[change]};
  assert.equal(book.replay(w,[q],[stage,end]).papers.get('S2').ht,1n);
  assert.equal(helper.proposal(p,'100',limit,remaining([extra])).price,'600,00');
  assert.equal(remaining([change]),1n);
  assert.throws(() => helper.proposal({...p,remaining:1n},'100',1n,1n), /0,01/);
});
