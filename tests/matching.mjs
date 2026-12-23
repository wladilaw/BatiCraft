// GL-002 · Rapprochements manuels et relecture du journal Dossier-8.
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { test } from 'node:test';
import { runInNewContext } from 'node:vm';

const load = name => readFile(new URL('../ui/' + name + '.js', import.meta.url), 'utf8');
const scripts = await Promise.all(['ledger', 'postings', 'matching', 'supply'].map(load));
const { Matching: M, Postings, Supply } = runInNewContext(
  [...scripts, '({ Matching, Postings, Supply })'].join('\n'), { vat: ['0','20'] },
);
const accounts = Postings.defaults;
const date = '2026-03-15', later = '2026-04-04', end = '2026-12-31';
const entry = (id, value, changes = {}) => ({
  id, date, party: 'CLI-01', account: accounts.client,
  debit: value > 0n ? value : 0n, credit: value < 0n ? -value : 0n, ...changes,
});
const a = entry('VE/F1/1', 12345n), b = entry('BQ/R1/2', -12345n);
const x = entry('BQ/R2/2', -11000n), y = entry('CA/R3/2', -1345n, {date: later});
const pair = [a,b];
const event = (rows = pair, ref = 'LT-001', when = date) => ({
  op: 'glMatch', ref, date: when, data: M.draft(rows, accounts),
});
const undo = {
  op: 'glUnmatch', ref: 'DL-001', date: later,
  data: {source: 'LT-001', reason: 'Justificatif corrigé'},
};
const replay = (...events) => Supply.replay(JSON.parse(JSON.stringify(events)), [], []).matching;
const view = (state, rows = pair, to = end) => M.annotate(state, rows, accounts, to);

test('GL-002 · paire client persistante et pure, lettre et date identiques', () => {
  const state = replay(event());
  const data = view(state);
  assert.equal(data.issues.length, 0);
  assert.deepEqual(Array.from(data.rows, (r) => r.letter), ['A', 'A']);
  assert.ok(data.rows.every((r) => r.letterDate === date));
  assert.equal(a.letter, undefined);
  assert.equal(b.letter, undefined);
  assert.equal(state.active.size, 2);
});

test('GL-002 · facture et deux règlements, contrôle du centime et du dernier jour', () => {
  const rows = [a,x,y];
  assert.throws(() => replay(event(rows)), /postérieure/);
  const state = replay(event(rows,'LT-001',later));
  assert.equal(view(state,rows).rows.filter(r => r.letter).length,3);
  assert.equal(view(state,rows,date).rows.filter(r => r.letter).length,0);
  for (const n of [-1346n,-1344n])
    assert.throws(() => replay(event([a,x,{...y,credit:-n}], 'LT-001', later)), /centime/);
  assert.throws(() => replay(event([{...a,credit:1n},b])), /invalide/);
  assert.throws(() => replay(event([{...a,debit:0n},b])), /invalide/);
  const big = 9007199254740991n;
  const exact = [entry('VE/MAX/1',big), entry('VE/PLUS/1',1n), entry('BQ/MIN/2',-big), entry('BQ/REST/2',-1n)];
  assert.equal(replay(event(exact)).active.size,4);
});

test('GL-002 · un seul compte et un seul tiers par groupe, aucun rapprochement de trésorerie', () => {
  for (const second of [{...b,party:'CLI-02'}, {...b,account:accounts.vendor}, {...b,party:''}])
    assert.throws(() => event([a,second]), /compte/);
  assert.throws(() => event(pair.map(r => ({...r,account:accounts.bank}))),/compte/);
  assert.throws(() => event(pair.map(r => ({...r,party:''}))),/compte/);
  const group = event();
  group.data.side='vendor';
  assert.throws(() => replay(group),/invalide/);
});

test('GL-002 · groupe obsolète ou incomplet, aucune lettre partielle', () => {
  const state = replay(event());
  for (const rows of [[a], [b], [{...a,account:accounts.sale},b],
    [a,{...b,date:later}], [{...a,party:'CLI-02'},b], [a,{...b,credit:1n}]]) {
    const d = view(state,rows);
    assert.ok(d.rows.every(r => !r.letter && !r.letterDate));
    assert.match(d.issues[0].reason,/suspendu/);
  }
  assert.equal(M.annotate(state, [], accounts, later, date).issues.length,1);
  assert.equal(M.annotate(state, [], accounts, end, later).issues.length,0);
  assert.equal(M.annotate(state,pair,{...accounts,client:'411222'},end).issues.length,1);
  assert.throws(() => view(state,[a,a,b]),/double/);
});

test('GL-002 · lettrage et délettrage à date, pas de réutilisation ni doublon', () => {
  const first = event();
  const second = event(pair,'LT-002',later);
  assert.throws(() => replay(first,second),/déjà lettrée/);
  assert.throws(() => replay(first,undo,{...undo,ref:'DL-002'}),/annulé/);
  assert.throws(() => replay(first,{...undo,date:'2026-03-01'}),/postérieur/);
  assert.throws(() => replay(first,{...undo,data:{...undo.data,reason:''}}),/motif/);
  assert.throws(() => replay(first,undo,{...second,date}),/précède/);
  const state = replay(first,undo);
  assert.equal(view(state,pair,date).rows[0].letter,'A');
  assert.equal(view(state,pair,later).rows[0].letter,'');
  assert.equal(state.groups.get('LT-001').undo.reason, undo.data.reason);
  const closed = replay(first,undo,second);
  assert.equal(view(closed,pair,date).rows[0].letter,'A');
  assert.equal(view(closed,pair,later).rows[0].letter,'B');
  assert.equal(view(closed,pair,later).rows[0].letterDate,later);
});

test('GL-002 · refus atomique des événements altérés', () => {
  const state = M.create();
  const first = event();
  for (const bad of [
    {...first, date:'2026-02-29'}, {...first, ref:'=formule'},
    {...first, op:'unknown'}, {...first, data:{...first.data,other:true}},
    event([a,b,a,b]), event([a]),
    ...[{id:'../x'}, {debit:'00'}, {credit:0}, {credit:'-1'}, {credit:'9007199254740992'},
      {date:'2026-02-29'}, {key:'other'}].map(changes => {
        const e = event();
        Object.assign(e.data.lines[1],changes);
        return e;
      })
  ]) {
    assert.throws(() => M.apply(state,bad));
    assert.equal(state.groups.size,0);
    assert.equal(state.active.size,0);
    assert.equal(state.refs.size,0);
  }
});

test('GL-002 · suggestion refusée sur montant ambigu, tiers distinct ou compte différent', () => {
  assert.deepEqual(Array.from(M.suggest([x,a,b])),pair);
  assert.equal(M.suggest([a,b,{...b,id:'BQ/R2/2'}]).length,0);
  assert.equal(M.suggest([a,b,{...a,id:'VE/F2/1'}]).length,0);
  assert.equal(M.suggest([a,{...b,party:'CLI-02'}]).length,0);
  assert.equal(M.suggest([a,{...b,account:accounts.vendor}]).length,0);
});

test('GL-002 · achats et paiements du vrai journal, remise à zéro si TVA révisée', () => {
  const bill = {op:'bill',ref:'FA-001',date,document:'F-01',vendor:'MAT-01',amount:'12400',order:'BC-001'};
  const supply = {
    bills:new Map([[bill.ref,bill]]), orders:new Map(),
    vendors:new Map([['MAT-01',{name:'Comptoir Démo',kind:'supplier'}]]),
    log:[bill,{op:'pay',ref:'PA-001',bill:bill.ref,date,amount:'12400'}],
  };
  const book = {papers:new Map(),remittances:[],receipts:new Map()};
  function build(tax) {
    const result = Postings.prepare(book,supply,{from:date,to:end,buyTax:new Map([[bill.ref,tax]])});
    const numbers = new Map();
    return result.rows.map(r => {
      const n=(numbers.get(r.ref)||0)+1;
      numbers.set(r.ref,n);
      return {...r,id:[r.journal,r.ref,n].join('/')};
    });
  }
  const lines=build(0n);
  const state=replay(event(lines.filter(r=>r.account===accounts.vendor)));
  assert.equal(view(state,lines).rows.filter(r=>r.letter).length,2);
  assert.equal(view(state,build(2480n)).rows.filter(r=>r.letter).length,0);
  assert.equal(view(state,build(2480n)).issues.length,1);
});
