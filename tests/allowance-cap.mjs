// MV-002 / FAC-013. Confronter les montants proposés au rejeu du journal.
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { test } from 'node:test';
import { runInNewContext } from 'node:vm';

const load = (path, type = 'utf8') => readFile(new URL('../' + path, import.meta.url), type);
const {instance} = await WebAssembly.instantiate(await load('target/bridge.wasm', null), {});
const w = instance.exports;
const files = ['acceptance', 'consumer', 'france', 'ledger', 'balance-allowance', 'app'];
const scripts = await Promise.all(files.map(name => load('ui/' + name + '.js')));
const {SalesBook: B, BalanceAllowance: A, France} = runInNewContext(
  scripts.join('\n').replace(/\nstart\(\);\s*$/, '') + '\nwasm=bridge; ({SalesBook,BalanceAllowance,France})', {
    bridge:w, document:{querySelectorAll:() => [],getElementById:() => ({}),addEventListener() {}},
    window:{location:{hash:''},addEventListener() {}},
  });

const date = '2026-12-10', party = 'T1', link = {date, party, quote:'D1'};
const row = (price, tax='20') => ({
  ref:'M', name:'Mur', q:'1', unit:'u', price, tax, option:false, hidden:false, disc:'0',
});
const quote = (rows=[row('1000')]) => ({
  ref:'D1', date, title:'Cour', business:'Atelier fictif', client:'Camille Exemple',
  groups:[{name:'Clôture',rows}],
});
const advance = (amount,ref='AC') => ({
  ...link, op:'deposit', ref, cashed:date, mode:'Virement', amount:String(amount), memo:'',
});
const first = {...link, op:'progress', ref:'S1', bps:4000, first:date, count:1};
const deduction = (amount,rate='20') => ({amount:String(amount),rate,reason:'Rang retiré'});
const replay = (q,events=[]) => B.replay(w,[q],events);
const prepare = (q,events) => A.prepare(w,replay(q,events),q);

test('MV-002 · un TTC voisin doit laisser un centime par échéance ou solder exactement', () => {
  const q = quote();
  const events = [advance(108000),{...first,policy:'proportional',depositBasis:'gross'}];
  const plan = prepare(q,events);
  const target = A.fromTTC(plan,'20',7197n);
  assert.equal(target,5997n);
  assert.equal(A.preview(plan,'20',target).regular,4n);
  const proposed = A.cap(plan,'20',0,12,target);
  assert.equal(proposed,5990n);
  const inv = replay(q,[...events,{...first,ref:'S2',bps:10000,count:12,policy:'proportional',
    deduction:deduction(proposed)}]).papers.get('S2');
  assert.equal(inv.gross-inv.deposit,12n);
  assert.equal(A.cap(plan,'20',0,12),6000n);
});

test('MV-002 · déduire seulement le reliquat des acomptes, y compris si le net à payer devient nul', () => {
  const q = quote(), policy = 'proportional';
  const events = [advance(108000),{...first,policy,depositBasis:'gross'}];
  const book = replay(q, events), old = structuredClone(book.papers.get('S1'));
  const plan = A.prepare(w,book,q);
  assert.equal(old.deposit,43200n);
  assert.equal(A.cap(plan,'20'),6000n);
  const x = A.preview(plan,'20',6000n);
  assert.deepEqual([x.ht,x.vat,x.gross,x.deposit,x.held,x.regular,x.discountTTC],
    [54000n,10800n,64800n,64800n,0n,0n,7200n]);
  const over = A.preview(plan,'20',10000n);
  assert.equal(over.deposit-over.gross,4800n);
  const finish = amount => replay(q,[...events,{...first,ref:'S2',bps:10000,policy,deduction:deduction(amount)}]);
  assert.equal(finish(6000).papers.get('S2').due,0n);
  assert.throws(() => finish(6001));
  assert.deepEqual(structuredClone(book.papers.get('S1')),old);
});

test('MV-002 · borne au centime avec retenue sur le TTC et échéances positives', () => {
  const q = quote(), policy = 'proportional';
  const events = [advance(108000),{...first,policy,depositBasis:'gross'}];
  const plan = prepare(q,events);
  for (const [count,limit] of [[1,3157n],[2,3156n]]) {
    assert.equal(A.cap(plan,'20',500,count),limit);
    const finish = amount => replay(q,[...events,{...first,ref:'S2',bps:10000,policy,count,
      deduction:deduction(amount),retention:{bp:500,date:'2027-12-23'}}]);
    const inv = finish(limit).papers.get('S2'), p = A.preview(plan,'20',limit,500);
    assert.deepEqual([p.gross,p.held,p.regular],[inv.gross,3411n,BigInt(count)]);
    assert.equal(inv.dues.length,count+1);
    assert.throws(() => finish(limit+1n));
  }
  // Aucun versement ordinaire requis quand l’acompte couvre tout.
  assert.equal(A.cap(plan,'20',0,12),6000n);
});

test('MV-002 · un centime TTC non représentable ne doit pas arrondir la déduction au-dessus de la cible', () => {
  const q = quote([row('1000,03')]), plan = prepare(q,[first]);
  for (const [target,ht] of [[1n,0n],[2n,1n],[12001n,10000n],[12002n,10001n]]) {
    assert.equal(A.fromTTC(plan,'20',target),ht);
    if (ht) assert.ok(A.preview(plan,'20',ht).discountTTC <= target);
    assert.ok(A.preview(plan,'20',ht+1n).discountTTC > target);
  }
  assert.equal(A.fromTTC(plan,'20',999999n),60002n);
  assert.equal(A.cap(plan,'20'),60001n);
  const x = A.preview(plan,'20',10001n);
  const last = replay(q,[first,{...first,ref:'S2',bps:10000,deduction:deduction(10001)}]).papers.get('S2');
  assert.equal(x.gross,last.gross);
  assert.equal(x.discountTTC,12002n);
});

test('MV-002 · base nette par taux, option exclue, situation détaillée et règlements indépendants', () => {
  const q = quote([row('1000'),row('500','10'),{...row('900'),option:true}]);
  q.deductions = [deduction(10000)];
  const stage = {...first,bps:5000,lineBps:[5000,5000]};
  const plan = prepare(q,[advance(12000),{...stage,policy:'first'},
    {op:'payment',ref:'P1',party,date,cashed:date,mode:'Virement',memo:'',amount:'5000',
      parts:[{id:'S1#1',amount:'5000'}]},
    {...link,op:'credit',ref:'AV1',source:'S1',amount:'1000',reason:'Finition'}]);
  assert.equal(A.cap(plan,'20'),45000n);
  assert.equal(A.cap(plan,'10'),25000n);
  const x = A.preview(plan,'20',45000n);
  assert.deepEqual([x.ht,x.vat,x.gross,x.deposit],[25000n,2500n,27500n,0n]);
});

test('FAC-013 · tenir compte du marché révisé en cours de saisie sans réécrire la situation initiale', () => {
  const q = quote(), policy = 'proportional';
  const book = replay(q,[advance(24000),{...first,policy,depositBasis:'gross'}]);
  const extras = [{ref:'AVT-1',reduction:true,name:'Retrait du portillon',price:'100',tax:'20',
    q:'1',unit:'u',approved:date,proof:'E-mail fictif'}];
  const revised = B.amend(w,q,book.chains.get(q.ref),extras,date).base;
  const plan = A.prepare(w,book,q,revised);
  assert.equal(A.cap(plan,'20'),38000n);
  assert.equal(A.fromTTC(plan,'20',999999n),50000n);
  assert.equal(A.preview(plan,'20',38000n).deposit,14400n);
  assert.equal(book.chains.get(q.ref).base.gross,120000n);
});

test('MV-002 · acompte annulé, repris par une version ou annoncé sur la facture de remplacement', () => {
  const q = quote(), v = {...q,ref:'D2'};
  const log = [advance(30000),advance(40000,'AC2'),
    {...link,op:'reversal',ref:'ANN',source:'AC2',reason:'Erreur'}];
  assert.equal(A.cap(prepare(q,log),'20'),75000n);
  const b = B.replay(w,[q,v],[...log,{op:'version',date,ref:'V',source:'D1',quote:'D2'}]);
  assert.equal(A.cap(A.prepare(w,b,v),'20'),75000n);
  assert.equal(A.cap(A.prepare(w,replay(q),q,null,30000n),'20'),75000n);
  assert.equal(A.cap(prepare(q,[advance(120000)]),'20'),0n);
});

test('MV-002 · TVA non facturée et plafonnement de la retenue du profil France', () => {
  const q = quote([row('207,36')]);
  q.france = {...France.base,kind:'pro',vat:'reverse',nature:'services',subcontract:true};
  const plan = prepare(q,[]);
  assert.equal(A.fromTTC(plan,'0',2560n),2560n);
  const x = A.preview(plan,'0',1n,500);
  assert.deepEqual([x.ht,x.gross,x.vat,x.held], [20735n,20735n,0n,1036n]);
  assert.equal(A.cap(plan,'0',500),20716n);
  assert.throws(() => A.cap(plan,'0',501));
  assert.throws(() => A.cap(plan,'20'));
});
