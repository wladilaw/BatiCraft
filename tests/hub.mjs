// Exécuter avec node --test tests/hub.mjs après compilation du pont.
// BIR-001 à 003, rapprochement du tableau de bord avec le journal de ventes.
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { test } from 'node:test';
import { runInNewContext } from 'node:vm';

const load = (path, encoding) => readFile(new URL(path, import.meta.url), encoding);
const { instance } = await WebAssembly.instantiate(await load('../target/bridge.wasm'), {});
const files = [
  'acceptance',
  'consumer',
  'france',
  'ledger',
  'supply',
  'sales',
  'hub',
  'sites',
  'planning',
  'variants',
  'app',
];
const scripts = await Promise.all(files.map((name) => load('../ui/' + name + '.js', 'utf8')));
const source = scripts.join('\n').replace(/\nstart\(\);\s*$/, '\n');
const sales = { classList: { toggle() {} }, focus() {} };
const document = {
  querySelectorAll: () => [],
  addEventListener() {},
  body: { dataset: {} },
  getElementById: (id) =>
    id === 'sales' ? sales : { querySelectorAll: () => [], querySelector: () => ({}) },
};
const window = { location: { hash: '' }, addEventListener() {} };
const { Hub, Sales, quote, replay } = runInNewContext(
  source +
    `
  wasm = bridge;
  closePanel = () => {};
  ({
    Hub,Sales,
    quote(ref, price, tax) {
      return {...demo(), ref, date:'2020-01-01', groups:[group('Lot', [{...line(0),price,tax}])]};
    },
    replay(rows, events) {
      docs = Sales.load({format:'BatiCraft/Dossier-2', docs:rows, events});
      doc = docs[0];
      return Sales.snapshot();
    }
  });
`,
  { bridge: instance.exports, document, window },
);

const jan = '2020-01-12',
  feb = '2020-02-13',
  mar = '2020-03-15';
const party = 'C1';
const invoice = (ref, quote, date) => ({
  op: 'invoice',
  ref,
  quote,
  date,
  party,
  first: date,
  count: 1,
});
const pay = (ref, date, amount, parts) => ({
  op: 'payment',
  mode: 'Virement',
  memo: '',
  date,
  cashed: date,
  ref,
  party,
  amount,
  parts: parts.map(([invoice, amount]) => ({ id: invoice + '#1', amount })),
});
const docs = [quote('D1', '1000', '20'), quote('D2', '400', '10')];
const first = invoice('F1', 'D1', jan),
  second = invoice('F2', 'D2', feb);
const sum = (rows, key) => rows.reduce((acc, row) => acc + row[key], 0n);
const amounts = (ref, flows) => {
  const { billed, paid, due } = Hub.financial(ref, flows);
  return [billed, paid, due];
};

test('BIR-001 et BIR-003 · actualiser les deux mois et affecter chaque euro à son devis', () => {
  const initial = Hub.months(Hub.activity(replay(docs, [first]), feb));
  assert.equal(initial.series.size, 1);
  const payment = pay('R1', feb, '48000', [
    ['F1', '40000'],
    ['F2', '8000'],
  ]);
  const flows = Hub.activity(replay(docs, [first, second, payment]), feb);
  const { series, row } = Hub.months(flows);
  assert.equal(series.size, 2);
  assert.equal(initial.series.size, 1);
  assert.deepEqual(
    Array.from(series.values(), (m) => [m.key, m.ht, m.billed, m.paid]),
    [
      ['2020-01', 100000n, 120000n, 0n],
      ['2020-02', 40000n, 44000n, 48000n],
    ],
  );
  assert.deepEqual(amounts('D1', flows), [100000n, 40000n, 80000n]);
  assert.deepEqual(amounts('D2', flows), [40000n, 8000n, 36000n]);
  assert.deepEqual(amounts('D3', flows), [0n, 0n, 0n]);
  assert.equal(row('2020-03').ht, 0n);
});

test('BIR-002 · du total aux deux factures et aux lignes d’un règlement ventilé', () => {
  const sameMonth = { ...first, date: feb, first: feb };
  const payment = pay('R1', feb, '48000', [
    ['F1', '40000'],
    ['F2', '8000'],
  ]);
  const book = replay(docs, [sameMonth, second, payment]);
  const m = Hub.months(Hub.activity(book, feb)).row('2020-02');
  assert.equal(m.billed, 164000n);
  assert.equal(sum(m.invoices, 'ttc'), m.billed);
  assert.equal(sum(m.payments, 'ttc'), book.receipts.get('R1').amount);
  assert.deepEqual(
    Array.from(m.payments, (x) => [x.invoice, x.q.ref, x.ttc]),
    [
      ['F1', 'D1', 40000n],
      ['F2', 'D2', 8000n],
    ],
  );
  Hub.handle('hubMonth', { dataset: { key: m.key } });
  assert.equal(Sales.onscreen(), 'analysis');
  for (const ref of ['F1', 'F2'])
    assert.ok(sales.innerHTML.includes('data-act="invoiceRow" data-key="' + ref + '"'));
  assert.equal(sales.innerHTML.match(/data-act="receiptRow" data-key="R1"/g).length, 2);
  assert.match(sales.innerHTML.replace(/\s/g, ''), /Facturé·1640,00€TTC/);
});

test('BIR-001 · avoir net négatif en février, imputation sans encaissement bancaire', () => {
  const credit = {
    ...invoice('AV1', 'D1', feb),
    op: 'credit',
    reason: 'Écart',
    source: 'F1',
    amount: '12000',
  };
  const apply = { ...pay('IM1', feb, '12000', [['F1', '12000']]), mode: 'Avoir', credit: 'AV1' };
  const flows = Hub.activity(replay(docs, [first, credit, apply]), feb);
  const m = Hub.months(flows).row('2020-02');
  assert.deepEqual([m.ht, m.billed, m.paid], [-10000n, -12000n, 0n]);
  assert.deepEqual(amounts('D1', flows), [90000n, 0n, 108000n]);
  assert.equal(flows.payments.length, 0);
});

test('BIR-001 · neutraliser un acompte annulé et déduire le second seulement des échéances', () => {
  const advance = {
    op: 'deposit',
    quote: 'D1',
    party,
    ref: 'AC1',
    amount: '30000',
    mode: 'Virement',
    memo: '',
    date: jan,
    cashed: jan,
  };
  const undo = { ...invoice('AN1', 'D1', jan), op: 'reversal', source: 'AC1', reason: 'Erreur' };
  const replacement = { ...advance, ref: 'AC2', amount: '12000' };
  const progress = (ref, date, bps) => ({
    ...invoice(ref, 'D1', date),
    op: 'progress',
    bps,
    policy: 'proportional',
  });
  const book = replay(docs, [
    advance,
    undo,
    replacement,
    progress('S1', jan, 4000),
    progress('S2', feb, 10000),
  ]);
  const flows = Hub.activity(book, feb);
  assert.deepEqual(
    Array.from(flows.payments, (r) => r.ref),
    ['AC2'],
  );
  assert.deepEqual(
    Array.from(flows.invoices, (r) => r.ht),
    [40000n, 60000n],
  );
  assert.deepEqual(amounts('D1', flows), [100000n, 12000n, 108000n]);
});

test('BIR-003 · encaissement différé puis annulé, solde du journal distinct du cumul à date', () => {
  const payment = { ...pay('R1', jan, '7000', [['F1', '7000']]), cashed: feb };
  const cancel = { op: 'void', ref: 'AN1', source: 'R1', reason: 'Erreur', date: mar };
  const book = replay(docs, [first, payment, cancel, invoice('F2', 'D2', mar)]);
  assert.deepEqual(amounts('D1', Hub.activity(book, jan)), [100000n, 0n, 120000n]);
  assert.deepEqual(amounts('D1', Hub.activity(book, feb)), [100000n, 7000n, 120000n]);
  assert.deepEqual(amounts('D1', Hub.activity(book, mar)), [100000n, 0n, 120000n]);
  assert.deepEqual(amounts('D2', Hub.activity(book, feb)), [0n, 0n, 44000n]);
  assert.equal(Hub.months(Hub.activity(book, feb)).row('2020-02').paid, 7000n);
});

test('BIR-001 à 003 · rapprocher les six mois du portefeuille à la fin de l’année et le 29 février', () => {
  for (const today of ['2026-01-01', '2026-12-31', '2028-02-29']) {
    const { parsed, ops } = Sales.init(Hub.example(today));
    const data = Hub.activity(parsed, today);
    const rows = [...Hub.months(data).series.values()];
    assert.equal(rows.length, 6);
    assert.equal(sum(rows, 'ht'), 12650000n);
    assert.equal(sum(rows, 'paid'), 11459965n);
    assert.equal(sum(data.dues, 'balance'), 2455035n);
    assert.equal(sum(rows, 'paid') + sum(data.dues, 'balance'), sum(rows, 'billed'));
    for (const m of rows) {
      assert.equal(sum(m.invoices, 'ht'), m.ht);
      assert.equal(sum(m.payments, 'ttc'), m.paid);
    }
    for (const site of ops.sites) {
      const [billed, paid, due] = amounts(site.ref, data);
      assert.equal(billed, BigInt(site.sold));
      assert.equal(paid + due, Hub.quote(parsed.chains.get(site.ref).quote).ttc);
    }
  }
});
