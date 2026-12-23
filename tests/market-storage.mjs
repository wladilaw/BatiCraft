// FAC-017 · Le rattachement doit survivre à l'export et ne vaut pas accord.
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { test } from 'node:test';
import { runInNewContext } from 'node:vm';

const load = (file, type = 'utf8') => readFile(new URL('../' + file, import.meta.url), type);
const { instance } = await WebAssembly.instantiate(await load('target/bridge.wasm', null), {});
const files = ['acceptance', 'consumer', 'france', 'ledger', 'sales', 'supply', 'tender', 'fulfilment',
  'progress', 'variants', 'texts', 'markets', 'follow-up', 'app'];
const scripts = await Promise.all(files.map(name => load('ui/' + name + '.js')));
const { Sales, FollowUp, restore } = runInNewContext(
  scripts.join('\n').replace(/\nstart\(\);\s*$/, '') +
  '\nwasm=bridge; ({Sales,FollowUp,restore(data){docs = Sales.load(data);doc=docs[0];return Sales.serialize()}})', {
    bridge:instance.exports,
    document:{querySelectorAll:() => [],getElementById:() => ({}),addEventListener() {}},
    window:{location:{hash:''},addEventListener() {}},
  });

const date = '2026-10-10';
const quote = ref => ({ref, title:ref, business:'Exemple', client:'Alex', site:'Cour', date,
  notes:'',image:'', groups:[{name:'Cour',option:false,rows:[{ref:'',name:ref,q:'1',unit:'u',
    price:'500',tax:'20',disc:'0',option:false,hidden:false}]}]});
const market = {name:'Cour',ref:'M1',quotes:['D1','D2']};
const touch = action => ({op:'clientTouch',ref:action.toUpperCase(),date,
  data:{action,kind:'quote',source:'D2',next:'',note:'Contact de test',channel:'E-mail'}});
const data = () => ({format:'BatiCraft/Dossier-12',docs:[quote('D1'),quote('D2')], events:[],
  markets:[structuredClone(market)], purchases:[], sites:[], slots:[]});

test('FAC-017 · dossier avec deux brouillons, sans première situation ni accord implicite', () => {
  const d = data();
  assert.deepEqual(JSON.parse(restore(d)), d);
  assert.deepEqual(JSON.parse(Sales.storage()).markets, [market]);
  assert.ok(Sales.locked(d.docs[1]));
  assert.ok(!Sales.locked(d.docs[1], false));
  assert.equal(FollowUp.quoteState(d.docs[1],Sales.snapshot(),Sales.supply(),date).group,'draft');
  assert.throws(() => Sales.init({...d, format:'BatiCraft/Dossier-11'}), /Dossier-12/);
  assert.throws(() => Sales.init({...d, markets:null}), /Dossier-12/);
  assert.throws(() => Sales.init({...d, markets:[{...market, quotes:['D1','D3']}]}), /introuvable/);
  assert.throws(() => Sales.inspectArchive({...d,markets:[{...market,name:'Autre cour'}]}), /diffère/);
  assert.deepEqual(JSON.parse(Sales.serialize()),d);
});

test('FAC-017 · la dernière décision du client dans Échanges prime sur les notes', () => {
  const d = data();
  d.purchases = [touch('decline'),touch('note')];
  assert.throws(() => Sales.init(d), /refusé/);
  d.purchases.push(touch('reopen'));
  assert.deepEqual(JSON.parse(restore(d)), d);
  assert.throws(() => Sales.postSupply({...touch('decline'),ref:'REFUS2'}), /refusé/);
  assert.deepEqual(JSON.parse(Sales.serialize()),d);
});

test('FAC-017 · une nouvelle situation doit conserver le compte du marché', () => {
  const d = data();
  const first = {op:'progress',quote:'D1',ref:'S1',date,first:date,count:1,bps:5000,party:'CLI-A'};
  d.events = [first];
  restore(d);
  assert.equal(Sales.partyOf(d.docs[1]),'CLI-A');
  const second = {...first,quote:'D2',ref:'S2'};
  assert.throws(() => Sales.preview([{...second,party:'CLI-B'}]), /comptes/);
  const {bps, ...invoice} = second;
  assert.throws(() => Sales.preview([{...invoice,op:'invoice'}]), /ordinaire/);
  assert.equal(Sales.preview([second]).papers.size,2);
  assert.deepEqual(JSON.parse(Sales.serialize()),d);
});
