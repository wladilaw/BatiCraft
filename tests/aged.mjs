// CAB-003 · Historique des soldes avec les deux moteurs de rejeu de l’atelier.
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { test } from 'node:test';
import { runInNewContext } from 'node:vm';

const load = (path, encoding = 'utf8') => readFile(new URL('../' + path, import.meta.url), encoding);
const { instance } = await WebAssembly.instantiate(await load('target/bridge.wasm', null), {});
const [app, ...modules] = await Promise.all(
  ['app', 'acceptance', 'consumer', 'france', 'ledger', 'supply', 'aged'].map((m) =>
    load('ui/' + m + '.js'),
  ),
);
const { SalesBook, Supply, Aged, France } = runInNewContext(
  [
    app.match(/^const units = .*$/m)[0],
    app.match(/^const vat = .*$/m)[0],
    app.match(/function scaled\([^]*?\n\}/)[0],
    ...modules,
    '({SalesBook, Supply, Aged, France})',
  ].join('\n'),
  { wasm: instance.exports },
);
const date = '2028-01-31',
  feb = '2028-02-29',
  mar = '2028-03-31',
  party = 'CLI-01';
const quote = {
  ref: 'D1',
  date,
  client: 'Client fictif',
  business: 'Entreprise fictive',
  groups: [
    {
      name: 'Finitions',
      rows: [{ ref: 'MO', name: 'Pose', q: '1', price: '100', disc: '0', unit: 'h', tax: '20' }],
    },
  ],
};
const invoice = { op: 'invoice', ref: 'F1', quote: 'D1', party, date, first: date, count: 1 };
const pay = {
  op: 'payment',
  ref: 'R1',
  party,
  date,
  cashed: feb,
  memo: '',
  mode: 'Virement',
  amount: '4000',
  parts: [{ id: 'F1#1', amount: '4000' }],
};
const cancel = { op: 'void', ref: 'V1', source: pay.ref, reason: 'Annulation fictive', date: mar };
const replay = (events, docs = [quote]) => SalesBook.replay(instance.exports, docs, events);
const empty = Supply.replay([], [], []);
const at = (book, to) => Aged.build(book, empty, to);
const balances = (book, to) => Object.fromEntries(at(book, to).rows.map((r) => [r.id, r.balance]));

test('CAB-003 · bornes en jours calendaires, échéance incluse, année bissextile et changement d’heure', () => {
  const book = replay([invoice]);
  assert.equal(at(book, '2028-01-30').rows.length, 0);
  for (const [days, bucket] of [
    [0, 'À échoir'],
    [1, '1 à 30 j'],
    [30, '1 à 30 j'],
    [31, '31 à 60 j'],
    [60, '31 à 60 j'],
    [61, '61 à 90 j'],
    [90, '61 à 90 j'],
    [91, 'Plus de 90 j'],
  ]) {
    const to = new Date(Date.parse(date) + days * 86400000).toISOString().slice(0, 10);
    const [row] = at(book, to).rows;
    assert.equal(row.days, days);
    assert.equal(row.bucket, bucket);
    assert.equal(row.amount, 12000n);
    assert.equal(row.kind, 'client');
    assert.equal(row.name, quote.client);
  }
  for (const bad of ['', null, '2027-02-29', '2028-02-30', [date]])
    assert.throws(() => at(book, bad), /date valide/);
});

test('CAB-003 · règlement ventilé puis annulé, historique indépendant du solde courant', () => {
  const events = [
    { ...invoice, count: 3 },
    {
      ...pay,
      amount: '4050',
      parts: [...pay.parts, { id: 'F1#2', amount: '50' }],
    },
    cancel,
  ];
  const book = replay(events);
  const original = { 'F1#1': 4000n, 'F1#2': 4000n, 'F1#3': 4000n };
  assert.deepEqual(balances(book, date), original);
  assert.equal(at(book, date).rows.find((x) => x.id === 'F1#2').due, feb);
  assert.deepEqual(balances(book, feb), { 'F1#2': 3950n, 'F1#3': 4000n });
  assert.deepEqual(balances(book, mar), original);
  assert.equal(book.dues.get('F1#2').balance, 4000n);
  assert.deepEqual(balances(replay([...events.slice(0, 2), { ...cancel, date }]), feb), original);
});

test('CAB-003 · remise de chèque sans double imputation et facture intégralement soldée', () => {
  const book = replay([
    invoice,
    { ...pay, mode: 'Chèque', amount: '12000', parts: [{ id: 'F1#1', amount: '12000' }] },
    { op: 'bank', ref: 'B1', bank: 'Banque fictive', refs: ['R1'], date: mar },
  ]);
  assert.deepEqual(balances(book, date), { 'F1#1': 12000n });
  assert.deepEqual(balances(book, feb), {});
  assert.deepEqual(balances(book, mar), {});
});

test('CAB-003 · avoir non imputé, appliqué en partie sur une autre facture puis rétabli', () => {
  const book = replay(
    [
      invoice,
      { ...invoice, quote: 'D2', ref: 'F2' },
      { ...invoice, op: 'credit', ref: 'AV', source: 'F1', amount: '5000', reason: 'Retour' },
      { ...pay, mode: 'Avoir', credit: 'AV', date: feb, parts: [{ id: 'F2#1', amount: '4000' }] },
      cancel,
    ],
    [quote, { ...quote, ref: 'D2' }],
  );
  const before = { 'F1#1': 12000n, 'F2#1': 12000n, AV: -5000n };
  assert.deepEqual(balances(book, date), before);
  assert.deepEqual(balances(book, feb), { 'F1#1': 12000n, 'F2#1': 8000n, AV: -1000n });
  const av = at(book, feb).rows.find((r) => r.credit);
  assert.equal(av.amount, -5000n);
  assert.equal(av.bucket, 'Avoir disponible');
  assert.equal(av.days, 0);
  assert.equal(av.due, '');
  assert.deepEqual(balances(book, mar), before);
});

test('CAB-003 · acomptes déduits une seule fois, situations et annulation avant encaissement', () => {
  const advance = {
    op: 'deposit',
    ref: 'AC',
    quote: 'D1',
    party,
    date,
    cashed: feb,
    mode: 'Chèque',
    memo: '',
    amount: '2000',
  };
  const book = replay([
    advance,
    { ...invoice, op: 'progress', ref: 'S1', policy: 'proportional', bps: 4000 },
    {
      ...invoice,
      op: 'progress',
      ref: 'S2',
      policy: 'proportional',
      bps: 10000,
      date: mar,
      first: mar,
    },
  ]);
  assert.deepEqual(balances(book, date), { AC: 2000n, 'S1#1': 4000n });
  assert.equal(at(book, date).issues[0].ref, 'AC');
  assert.deepEqual(balances(book, feb), { 'S1#1': 4000n });
  assert.deepEqual(balances(book, mar), { 'S1#1': 4000n, 'S2#1': 6000n });
  const reversed = replay([
    advance,
    { ...invoice, op: 'reversal', source: 'AC', ref: 'REV', reason: 'Erreur' },
    invoice,
  ]);
  assert.deepEqual(balances(reversed, date), { 'F1#1': 12000n });
});

test('CAB-003 · retenue à confirmer, date corrigée et opposition levée après la clôture', () => {
  const q = {
    ...quote,
    france: {
      ...France.base,
      kind: 'pro',
      vat: 'normal',
      form: 'ei',
      size: 'small',
      sellerId: '000123455',
      sellerVat: 'FR31000123455',
      buyerId: '000987651',
      buyerVat: 'FR03000987651',
      sellerAddress: '1 rue du Test',
      buyerAddress: '2 rue de la Démo',
      duration: 'Janvier 2028',
      insurance: 'none',
      waste: 'none',
      fee: 'Gratuit',
    },
  };
  const base = {
    ...invoice,
    france: { performed: date, delay: 0, reception: '', opposed: false },
    retention: { bp: 500, date: '2029-01-31' },
  };
  const confirm = {
    op: 'reception',
    source: 'F1',
    ref: 'RE1',
    date: feb,
    reception: '2028-02-20',
    opposed: true,
    reason: 'Réserve fictive',
  };
  const book = replay([base, confirm, { ...confirm, ref: 'RE2', date: mar, opposed: false }], [q]);
  const held = (b, to) => at(b, to).rows.find((r) => r.retained);
  assert.equal(held(book, date).due, '2029-01-31');
  assert.equal(held(book, date).balance, 600n);
  assert.equal(held(book, feb).due, '2029-02-20');
  assert.equal(held(book, feb).pending, true);
  assert.equal(at(book, feb).issues.length, 1);
  assert.equal(held(book, mar).pending, false);
  assert.equal(held(book, '2029-02-21').days, 1);
  const opposed = replay([{ ...base, france: { ...base.france, reception: date } }, confirm], [q]);
  assert.equal(held(opposed, date).pending, false);
  assert.equal(held(opposed, '2029-02-21').bucket, 'Retenue à vérifier');
  assert.equal(held(opposed, '2029-02-21').days, 0);
});

test('CAB-003 · achats HT, même référence côté ventes, règlement partiel et fournisseur renommé', () => {
  const log = Supply.example(date);
  const payment = log.find((x) => x.op === 'pay');
  payment.date = feb;
  const supplier = log.find((x) => x.op === 'vendor');
  log.push(
    { ...supplier, name: 'Nouveau nom', ref: 'NOM', date: mar },
    { ...payment, ref: 'PA-2', amount: '22760', date: mar },
  );
  const refs = ['EX-D101', 'EX-D103'];
  const purchases = Supply.replay(
    log,
    refs.map((ref) => ({ ref, status: 'active' })),
    refs.map((ref) => ({ ref })),
  );
  const book = replay([{ ...invoice, ref: 'FA-001' }]);
  const list = (to) => Aged.build(book, purchases, to).rows;
  assert.equal(list('2028-01-30').length, 0);
  assert.equal(list(date).length, 2);
  assert.equal(list(date).find((x) => x.kind === 'client').balance, 12000n);
  const vendor = (to) => list(to).find((x) => x.kind === 'vendor');
  assert.equal(vendor(date).balance, 32760n);
  assert.equal(vendor(feb).balance, 22760n);
  assert.equal(vendor(feb).amount, 32760n);
  assert.equal(vendor(feb).days, 29);
  assert.equal(vendor(feb).name, 'Comptoir des matériaux');
  assert.equal(vendor(mar), undefined);
});
