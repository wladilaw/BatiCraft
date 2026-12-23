// GL-003 · Contrôle des soldes provisoires en centimes et du CSV transmis au cabinet.
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { test } from 'node:test';
import { runInNewContext } from 'node:vm';

const modules = await Promise.all(['ledger', 'supply', 'cab-pack', 'postings', 'statements'].map(
  name => readFile(new URL('../ui/' + name + '.js', import.meta.url), 'utf8'),
));
const { Statements, Postings } = runInNewContext(
  [...modules, '({Statements, Postings})'].join('\n'), { vat: ['0','5,5','10','20'] },
);
const from = '2026-01-01', to = '2026-12-31';
const entry = (account, signed, extra = {}) => ({
  account, accountName: 'Compte ' + account, journal: 'OD', date: from,
  debit: signed > 0n ? signed : 0n, credit: signed < 0n ? -signed : 0n, ...extra,
});
const book = (rows, extra = {}) => ({
  from, to, accounts: Postings.defaults, issues: [], rows, ...extra,
});

test('GL-003 · facturation et règlement ne comptent la vente qu’une fois, TVA séparée', () => {
  const paper = {
    kind: 'invoice', date: from, ref: 'F1', party: 'C1', quote: {client: 'Entreprise témoin'},
    label: 'Facture', ht: 10000n, vat: 2000n, gross: 12000n,
    taxes: [{rate:'20',ht:10000n,vat:2000n,ttc:12000n}],
  };
  const receipt = {
    ref:'R1', mode:'Virement', cashed:to, amount:6000n, party:'C1', parts:[{invoice:'F1'}],
  };
  const source = {
    papers: new Map([['F1',paper]]), accounts: new Map([['C1',paper.quote.client]]),
    receipts: new Map([['R1',receipt]]), remittances: [],
  };
  const data = Postings.prepare(source, {bills:new Map(), log:[]}, {from, to});
  const s = Statements.build(book(data.rows));
  assert.equal(s.income,10000n);
  assert.equal(s.result,10000n);
  assert.equal(s.assets,12000n);
  assert.equal(s.liabilities,12000n);
  assert.equal(s.sections.assets.find(x => x.account === '411000').amount,6000n);
  assert.equal(s.sections.assets.find(x => x.account === '512000').amount,6000n);
  assert.equal(s.sections.liabilities[0].amount,2000n);
  assert.equal(s.opening,false);
  assert.equal(s.balanced,true);
});

test('GL-003 · perte et avoir sans compensation des classes 6 et 7', () => {
  const s = Statements.build(book([
    entry('704000',-10000n), entry('709000',2500n), entry('601000',9000n),
    entry('609000',-500n), entry('401000',-1000n),
  ]));
  assert.equal(s.income,7500n);
  assert.equal(s.expenses,8500n);
  assert.equal(s.result,-1000n);
  assert.equal(s.liabilities,0n);
  assert.equal(s.gap,0n);
  assert.equal(s.sections.income.length,2);
  assert.equal(s.sections.expenses.length,2);
});

test('GL-003 · un tiers créditeur ne réduit pas la créance d’un autre tiers', () => {
  const s = Statements.build(book([
    entry('411000',15000n,{party:'A'}), entry('411000',-5000n,{party:'A'}),
    entry('411000',-4000n,{party:'B'}), entry('401000',3000n,{party:'D'}),
    entry('401000',-9000n,{party:'E'}),
  ]));
  assert.equal(s.assets,13000n);
  assert.equal(s.liabilities,13000n);
  assert.equal(s.sections.assets.find(x => x.party === 'A').amount,10000n);
  assert.equal(s.sections.liabilities.find(x => x.party === 'B').amount,4000n);
  assert.equal(s.balanced,true);
});

test('GL-003 · à-nouveaux, amortissements, dépréciations et comptes bancaires distincts', () => {
  const s = Statements.build(book([
    entry('101000',-12000n,{journal:'AN'}), entry('218300',12000n,{journal:'AN'}),
    entry('281830',-500n), entry('491000',-50n), entry('681000',550n),
    entry('512001',5000n), entry('512002',-5000n),
  ]));
  assert.equal(s.opening,true);
  assert.equal(s.assets,16450n);
  assert.equal(s.liabilities,16450n);
  assert.equal(s.result,-550n);
  assert.equal(s.sections.assets.find(x => x.account === '281830').amount,-500n);
  assert.equal(s.sections.liabilities.find(x => x.account === '512002').amount,5000n);
});

test('GL-003 · ne jamais masquer une anomalie par une ligne d’équilibrage', () => {
  const missing = {ref:'X',reason:'TVA à compléter'};
  const s = Statements.build(book([
    entry('800000',-500n), entry('512000',500n),
  ],{issues:[missing]}));
  assert.equal(s.difference,0n);
  assert.equal(s.gap,500n);
  assert.equal(s.balanced,false);
  assert.equal(s.issues[0].ref,'X');
  assert.equal(s.sections.unknown[0].amount,-500n);
  const mismatch = Statements.build(book([entry('100050',-300n), entry('512000',300n)],
    {accounts:{...Postings.defaults,sale:'100050'}}));
  assert.equal(mismatch.sections.unknown.length,1);
  assert.equal(mismatch.balanced,false);
  const unbalanced = Statements.build(book([entry('704000',-202n)]));
  assert.equal(unbalanced.difference,-202n);
  assert.equal(unbalanced.gap,-202n);
  assert.equal(Statements.build(book([])).balanced,false);
});

test('GL-003 · rejet des dates et montants incohérents', () => {
  for (const bad of [
    entry('120000',1n,{date:'2025-12-31'}),
    entry('120000',1n,{journal:'AN',date:'2026-01-02'}),
    entry('604000',1n,{journal:'AN'}),
    entry('101000',1n,{credit:1n}),
    entry('101000',1n,{debit:1}),
  ]) assert.throws(() => Statements.build(book([bad])));
});

test('GL-003 · sommes exactes au-delà de MAX_SAFE_INTEGER et protection CSV', () => {
  const centimes = 9007199254740991n;
  const d = book([
    entry('512000',centimes), entry('512000',12n),
    entry('704000',-centimes,{accountName:'=formule'}), entry('704000',-12n),
  ],{issues:[{ref:'AC',reason:'achat exclu'}]});
  const s = Statements.build(d);
  assert.equal(s.result,centimes+12n);
  const csv = Statements.csv(d);
  assert.ok(csv.startsWith('\ufeff'));
  assert.ok(csv.includes('90071992547410,03'));
  assert.ok(csv.includes('Aucun à-nouveau'));
  assert.ok(csv.includes('achat exclu'));
  assert.ok(csv.includes("'=formule"));
  assert.ok(csv.includes('Résultat de la période'));
});
