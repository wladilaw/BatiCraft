// REG-001 / REG-004 / FAC-001. Le journal de ventes est la seule source des totaux.
import assert from 'node:assert/strict';
import {test} from 'node:test';
import {readFile} from 'node:fs/promises';
import {runInNewContext} from 'node:vm';
const load = name => readFile(new URL('../ui/' + name + '.js', import.meta.url), 'utf8');
const app = await load('app');
const modules = await Promise.all(['acceptance','consumer','france','ledger','invoice-batch'].map(load));
const {instance} = await WebAssembly.instantiate(await readFile(new URL('../target/bridge.wasm', import.meta.url)));
const {S, B} = runInNewContext([
  app.match(/^const vat = .*$/m)[0],
  app.match(/^function scaled\([^]*?\n\}/m)[0],
  ...modules, '({S:SalesBook,B:InvoiceBatch})',
].join('\n'));
const date = '2026-03-01', today = '2026-03-10';
const q = {
  ref:'DEV1', client:'=1+2', business:'Société fictive', date, title:'Mur "B"; Est', site:'\n@Lieu',
  groups:[{name:'Mur', rows:[{name:'Béton', q:'2', unit:'ml', ref:'M', price:'50', tax:'20', disc:'0'}]}],
};
const common = {quote:q.ref, party:'CL1', date};
const advance = {...common, op:'deposit', ref:'AC1', amount:'2000', mode:'Virement', cashed:date, memo:''};
const invoice = {...common, op:'invoice', ref:'FA1', first:date, count:2};
const credit = {...common, op:'credit', ref:'AV1', amount:'1250', source:'FA1', reason:'Retour'};
const payment = {
  party:'CL1', date, op:'payment', ref:'RG1', amount:'500', mode:'Virement', cashed:date, memo:'',
  parts:[{id:'FA1#1', amount:'500'}],
};
const replay = (events) => [...S.replay(instance.exports, [q], events).papers.values()];
const list = replay([advance,invoice,payment,credit]);
const selected = (filters) => B.select(list, {state:'all',sort:'recent',...filters},today);
test('REG-004 · isoler la fraction échue du reliquat et de l’avoir disponible', () => {
  const sums = B.totals(list,today);
  assert.equal(sums.gross,10750n);
  assert.equal(sums.deposits,2000n);
  assert.equal(sums.balance,9500n);
  assert.equal(sums.late,4500n);
  assert.equal(sums.credits,1250n);
  assert.deepEqual(selected({state:'late'}).map(x=>x.ref),['FA1']);
  assert.deepEqual(selected({state:'partial'}).map(x=>x.ref),['FA1']);
  assert.equal(selected({sort:'due'})[0].ref,'FA1');
  assert.equal(selected({sort:'balance'})[0].ref,'FA1');
  assert.equal(selected({from:date,until:date}).length,3);
  assert.equal(selected({until:'2026-02-28'}).length,0);
  assert.equal(B.totals(list,date).late,0n);
});
test('REG-001 · un règlement groupé reste limité à un tiers et aux factures à régler', () => {
  const inv = list[1];
  assert.ok(B.canPay([inv,{...inv,ref:'FA2'}], today));
  assert.equal(B.canPay([inv,{...inv,party:'AUTRE'}],today),false);
  assert.equal(B.canPay([inv,list[0]],today),false);
  assert.equal(B.canPay([inv,list[2]],today),false);
  assert.equal(B.canPay([],today),false);
  for(const d of [{date,pending:true},{date:'2026-04-04'}]){
    const held = {...inv,dues:[{...d,retained:true,balance:500n}]};
    assert.equal(B.canPay([held],today),false);
    assert.equal(B.totals([held],today).late,0n);
  }
});
test('FAC-001 · export signé et sans formule, virgule française et texte échappé', () => {
  const data = B.csv(list,today);
  assert.ok(data.startsWith('\uFEFF'));
  assert.equal(data.split('\r\n').length,5);
  assert.ok(data.includes('"\u0027=1+2"'));
  assert.ok(data.includes('"\u0027 @Lieu"'));
  assert.ok(data.includes('"Mur ""B""; Est"'));
  assert.ok(data.includes(';100,00;20,00;120,00;120,00;20,00;0,00;95,00;45,00;'));
  assert.ok(data.includes(';-12,50;-12,50;0,00;12,50;0,00;'));
  for(const text of ['=1','  +1','\t@A',' -A','\n=2','\u200B=1','＝9']){
    const row = {...list[1],quote:{...q,client:text}};
    assert.match(B.csv([row],today).split('\r\n')[1],/;"CL1";"'/);
  }
});
test('FAC-004 · avoir sur acompte sans effet sur les ventes ni le solde de la facture', () => {
  const voided = replay([advance,{...common,ref:'AN1',op:'reversal',source:'AC1',reason:'Erreur'},invoice]);
  const sums = B.totals(voided,today);
  assert.equal(sums.deposits,0n);
  assert.equal(sums.balance,12000n);
  assert.equal(sums.gross,12000n);
  assert.equal(B.totals([voided[1]],today).deposits,-2000n);
  assert.ok(B.csv(voided,today).includes(';-20,00;0,00;'));
});

test('REG-001 · bloquer un règlement groupé de deux homonymes aux adresses différentes',()=>{
  const i=list[1];
  assert.equal(B.canPay([{...i,quote:{...q,clientAddress:'1 rue du Test'}},
    {...i,ref:'FA2',quote:{...q,ref:'DV2',clientAddress:'2 rue du Test'}}],today),false);
});

test('FAC-019 · une facture remplacée et son avoir total ne gonflent aucune vente filtrée', () => {
  const docs = [q,{...q,ref:'DEV2'}];
  const events = [
    advance,invoice,payment,{...credit,amount:'10000',full:true},
    {op:'version',ref:'VD1',date,source:q.ref,quote:'DEV2'},
    {...invoice,quote:'DEV2',ref:'FA2',replaces:invoice.ref},
  ];
  const book = S.replay(instance.exports,docs,events);
  const old = book.papers.get('FA1'), next = book.papers.get('FA2'), av = book.papers.get('AV1');
  assert.equal(old.replacedBy,'FA2');
  assert.equal(book.holder(book.papers.get('AC1')),'DEV2');
  assert.equal(B.totals([old],today).gross,0n);
  assert.equal(B.totals([av],today).gross,0n);
  assert.equal(B.totals([old],today).balance,0n);
  assert.equal(B.canPay([old],today),false);
  assert.equal(B.totals([old,av,next],today).balance,next.balance);
  assert.equal(B.totals([old,av,next],today).gross,next.gross);
  assert.equal(B.select([old,next],{state:'late'},today).length,1);
  assert.equal(B.select([old,next],{state:'canceled'},today)[0].ref,old.ref);
  assert.ok(B.csv([old],today).includes('"AV1";"";"FA2"'));
  const annul = replay([advance,{...common,ref:'AN1',op:'reversal',source:'AC1',reason:'Erreur'}]);
  assert.equal(B.totals([annul[0]],today).liveDeposits,0n);
  assert.equal(B.totals([annul[1]],today).liveDeposits,0n);
});
