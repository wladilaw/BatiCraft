// Journaux fictifs à partir du livre commercial et du pont de calcul réels.
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { test } from 'node:test';
import { runInNewContext } from 'node:vm';
const load = (name, encoding = 'utf8') =>
  readFile(new URL('../' + name, import.meta.url), encoding);
const { instance } = await WebAssembly.instantiate(await load('target/bridge.wasm', null), {});
const [app, ...scripts] = await Promise.all(
  ['app', 'acceptance', 'consumer', 'france', 'ledger', 'supply', 'journals'].map((f) =>
    load('ui/' + f + '.js'),
  ),
);
const helpers = [
  app.match(/^const units = .*$/m)[0],
  app.match(/^const vat = .*$/m)[0],
  app.match(/function scaled\([^]*?\n\}/)[0],
];
const { SalesBook, Supply, Journals } = runInNewContext(
  [...helpers, ...scripts, '({SalesBook,Supply,Journals})'].join('\n'),
  { wasm: instance.exports },
);

const date = '2026-03-05',
  next = '2026-03-06',
  party = 'CLI-01';
const row = (price, tax) => ({
  name: 'Finition',
  ref: 'PNT',
  q: '1',
  unit: 'm²',
  disc: '0',
  price,
  tax,
});
const quote = (ref = 'D1') => ({
  ref,
  client: 'Client fictif',
  business: 'Entreprise fictive',
  date,
  groups: [{ name: 'Lot', rows: [row('100', '20'), row('50', '10')] }],
});
const invoice = { ref: 'FA-1', op: 'invoice', quote: 'D1', party, date, first: date, count: 1 };
const payment = {
  ref: 'RE-1',
  op: 'payment',
  mode: 'Virement',
  memo: '',
  date,
  cashed: date,
  party,
  amount: '17500',
  parts: [{ id: 'FA-1#1', amount: '17500' }],
};
const replay = (...events) => SalesBook.replay(instance.exports, [quote(), quote('D2')], events);
const conditions = { profile: 'client', journal: 'V01', from: date, to: date };
const preview = (book, journal = 'V01', extra = {}) =>
  Journals.prepare(book, null, { ...conditions, journal, ...extra });

test('MIG-003 · vente à deux taux et règlement, lots équilibrés et comptes fictifs', () => {
  const book = replay(invoice, payment);
  const sales = preview(book);
  assert.equal(sales.count, 1);
  assert.equal(sales.rows.length, 5);
  assert.equal(sales.debit, 17500n);
  assert.equal(sales.debit, sales.credit);
  assert.equal(sales.rows.find((r) => r.account === 'ESS_TVA' && r.rate === '10').credit, 500n);
  assert.equal(sales.rows.find((r) => r.account === 'ESS_TVA' && r.rate === '20').credit, 2000n);
  const receipts = preview(book, 'RCL');
  assert.equal(receipts.rows.find((r) => r.account === 'ESS_CLIENT').credit, 17500n);
  assert.equal(receipts.debit, receipts.credit);
  assert.equal(book.papers.get('FA-1').balance, 0n);
  book.papers.get('FA-1').gross++;
  assert.throws(() => preview(book), /déséquilibrée/);
});
test('MIG-004 · sélection exclusive par journal, affectation et dates inclusives', () => {
  const stage = {
    ...invoice,
    op: 'progress',
    quote: 'D2',
    ref: 'SI-1',
    bps: 4000,
    date: next,
    first: next,
  };
  const book = replay(invoice, stage);
  assert.equal(preview(book, 'V02').count, 0);
  assert.equal(preview(book, 'V01', { to: next }).count, 1);
  assert.equal(preview(book, 'V02', { to: next }).debit, 7000n);
  const assignments = new Map([[party, 'V02']]);
  assert.equal(preview(book, 'V02', { assignments, to: next }).count, 2);
  assert.equal(preview(book, 'V01', { assignments, to: next }).count, 0);
  assert.throws(() => preview(book, 'V02', { from: next }), /dates/);
  assert.throws(() => preview(book, 'V01', { from: '2026-02-31' }), /dates/);
});
test('MIG-005 · export, comparaison manuelle, refus des montants altérés', () => {
  const book = replay(invoice);
  const batch = preview(book);
  const csv = Journals.csv(batch);
  assert.match(csv, /ESSAI;V01;2026-03-05;FA-1;invoice;CLI-01;ESS_CLIENT;;17500;0/);
  assert.equal(Journals.verify(csv, batch), 5);
  assert.equal(Journals.verify(csv.replaceAll('\r\n', '\n'), batch), 5);
  assert.throws(() => Journals.verify(csv.replace('17500', '17000'), batch), /diffère/);
  assert.equal(Journals.csv(preview(book)), csv);
  assert.equal(book.papers.size, 1);
});
test('MIG-006 · profil avec achats, sous-traitance et règlements HT séparés', () => {
  const sites = ['EX-D101', 'EX-D103'].map((ref) => ({ ref, status: 'active' }));
  const log = [
    ...Supply.example(date),
    {
      op: 'bill',
      ref: 'FA-ST',
      date,
      order: 'BC-003',
      amount: '40000',
      due: date,
      document: 'EX-99',
    },
  ];
  const supply = Supply.replay(log, sites, sites);
  const purchases = (journal, profile = 'full') =>
    Journals.prepare(null, supply, { ...conditions, profile, journal });
  assert.throws(() => purchases('SST', 'client'), /profil/);
  for (const [journal, amount] of [
    ['SST', 40000n],
    ['ACH', 32760n],
    ['RFO', 10000n],
  ]) {
    const batch = purchases(journal);
    assert.equal(batch.debit, amount);
    assert.equal(batch.credit, amount);
    assert.equal(batch.count, 1);
    assert.ok(batch.warnings.some((w) => w.includes('HT')));
    assert.ok(batch.rows.every((r) => r.rate === '' && r.account.endsWith('_HT')));
  }
});
test('Un avoir inverse la vente, une annulation inverse le règlement à sa propre date', () => {
  const credit = {
    ...invoice,
    op: 'credit',
    source: invoice.ref,
    amount: '3500',
    ref: 'AV-1',
    reason: 'Retour',
  };
  const voided = { ref: 'AN-1', source: payment.ref, op: 'void', date: next, reason: 'Erreur' };
  const book = replay(invoice, payment, voided, credit);
  assert.equal(
    preview(book).rows.find((r) => r.ref === 'AV-1' && r.account === 'ESS_CLIENT').credit,
    3500n,
  );
  const reverse = preview(book, 'RCL', { from: next, to: next });
  assert.equal(reverse.count, 1);
  assert.equal(reverse.rows.find((r) => r.account === 'ESS_CLIENT').debit, 17500n);
});
