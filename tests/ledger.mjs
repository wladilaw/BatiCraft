// Exécuter avec node --test tests/ledger.mjs après compilation du pont.
// Rejeu du journal réel sur pièces fictives, sans DOM ni persistance.
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { test } from 'node:test';
import { runInNewContext } from 'node:vm';

const load = (path, encoding) => readFile(new URL(path, import.meta.url), encoding);
const app = await load('../ui/app.js', 'utf8');
const ledger =
  (await load('../ui/acceptance.js', 'utf8')) +
  '\n' +
  (await load('../ui/consumer.js', 'utf8')) +
  '\n' +
  (await load('../ui/france.js', 'utf8')) +
  '\n' +
  (await load('../ui/ledger.js', 'utf8'));
const { instance } = await WebAssembly.instantiate(await load('../target/bridge.wasm'), {});
const vat = app.match(/^const vat\s*=\s*\[[^\]]+\];/m)?.[0];
const scaled = app.match(/^function scaled\([^)]*\)\s*\{[\s\S]*?^\}/m)?.[0];
assert.ok(vat && scaled, 'Les taux et le convertisseur de ui/app.js doivent être disponibles.');
const book = runInNewContext([vat, scaled, ledger, 'SalesBook'].join('\n'), {});
const replay = (docs, events) => book.replay(instance.exports, docs, events);

const date = '2028-01-31';
const party = 'CLI-01';
const row = (price, tax = '0') => ({
  name: 'Finition',
  ref: 'PNT',
  q: '1',
  unit: 'm²',
  disc: '0',
  price,
  tax,
});
const quote = (ref = 'D1', rows = [row('100')], client = 'Client fictif') => ({
  ref,
  client,
  business: 'Entreprise fictive',
  date,
  groups: [{ name: 'Lot', rows }],
});
const invoice = (ref = 'F1', source = 'D1', client = party) => ({
  ref,
  op: 'invoice',
  quote: source,
  party: client,
  date,
  first: date,
  count: 1,
});
const cash = { date, cashed: date, party, mode: 'Virement', memo: '' };
const deposit = (ref, amount) => ({ ...cash, ref, op: 'deposit', quote: 'D1', amount });
const payment = (ref, amount, id = 'F1#1') => ({
  ...cash,
  ref,
  op: 'payment',
  amount,
  parts: [{ id, amount }],
});
const cancel = (ref, source) => ({ ref, source, op: 'void', date, reason: 'Erreur de saisie' });

test('Import · refuser les types non textuels avant la création des pièces', () => {
  const docs = [quote()];
  for (const op of [['invoice'], ['progress'], null, 0, {}, false, undefined]) {
    assert.throws(() => replay(docs, [{ ...invoice(), op }]), /type d’opération/);
  }
  assert.throws(() => replay(docs, [{ ...invoice(), op: 'inconnue' }]), /type de pièce/);
  assert.equal(replay(docs, [invoice()]).dues.get('F1#1').balance, 10000n);
});

test('Import · rejeter une affectation absente ou sans identifiant textuel', () => {
  for (const part of [null, {}, { id: ['F1#1'], amount: '100' }]) {
    const invalid = { ...payment('R1', '100'), parts: [part] };
    assert.throws(() => replay([quote()], [invoice(), invalid]), /Affectation de règlement/);
  }
});

test('FAC-003 et FAC-004 · déduire un acompte, annuler le suivant et retrouver le solde', () => {
  const docs = [quote('D1', [row('1000', '20')])];
  const advance = deposit('AC1', '30000');
  const extra = deposit('AC2', '12000');
  const reversal = {
    ...invoice('AN1'),
    op: 'reversal',
    source: 'AC2',
    reason: 'Acompte annulé',
  };
  const balance = (...payments) => replay(docs, [...payments, invoice()]).papers.get('F1').balance;
  assert.equal(balance(advance), 90000n);
  assert.equal(balance(advance, extra), 78000n);
  assert.equal(balance(advance, extra, reversal), 90000n);
  assert.equal(balance(extra, reversal), 120000n);
  const state = replay(docs, [extra, reversal, invoice()]);
  assert.equal(state.receipts.get('AC2').voided, 'AN1');
  assert.equal(state.papers.get('AN1').balance, 0n);
  assert.throws(() => replay(docs, [extra, reversal, { ...reversal, ref: 'AN2' }]));
  assert.throws(() => replay(docs, [advance, invoice(), invoice('F2')]));
  assert.throws(() => replay(docs, [deposit('AC3', '120001')]));
});

test('FAC-005 · situations cumulées à 30, 65 et 100 %', () => {
  const docs = [quote('D1', [row('10000', '20')])];
  const steps = [3000, 6500, 10000].map((bps, i) => ({
    ...invoice('S' + i),
    op: 'progress',
    bps,
  }));
  const state = replay(docs, steps);
  const papers = [...state.papers.values()];
  assert.deepEqual(
    papers.map((p) => p.ht),
    [300000n, 350000n, 350000n],
  );
  assert.deepEqual(
    papers.map((p) => p.balance),
    [360000n, 420000n, 420000n],
  );
  assert.throws(() => replay(docs, [steps[1], steps[0]]));
  assert.throws(() => replay(docs, [...steps, invoice()]));
  assert.throws(() => replay(docs, [steps[0], invoice()]));
});

const retention = { bp: 500, date: '2029-01-31' };

test('FAC-007 · différer 100 € sur 2 000 €, encaisser par étapes et rouvrir le dossier', () => {
  const docs = [quote('D1', [row('2000')])];
  const events = [{ ...invoice(), count: 2, retention }];
  const inv = replay(docs, events).papers.get('F1');
  assert.equal(inv.retained, 10000n);
  assert.equal(inv.due, 200000n);
  assert.equal(inv.balance, inv.due);
  assert.deepEqual(
    Array.from(inv.dues, (d) => [d.id, d.date, d.amount, !!d.retained]),
    [
      ['F1#1', date, 95000n, false],
      ['F1#2', '2028-02-29', 95000n, false],
      ['F1#RG', retention.date, 10000n, true],
    ],
  );
  events.push(payment('R1', '95000'), {
    ...payment('R2', '95000', 'F1#2'),
    date: '2028-02-29',
    cashed: '2028-02-29',
  });
  assert.equal(replay(docs, events).papers.get('F1').balance, 10000n);
  const release = (ref, amount) => ({
    ...payment(ref, amount, 'F1#RG'),
    date: retention.date,
    cashed: retention.date,
  });
  events.push(release('R3', '4000'));
  const reopened = replay(docs, JSON.parse(JSON.stringify(events)));
  assert.equal(reopened.dues.get('F1#RG').balance, 6000n);
  assert.equal(reopened.papers.get('F1').balance, 6000n);
  assert.throws(() => replay(docs, [...events, release('R4', '6001')]), /dépasse le solde/);
  events.push(release('R4', '6000'));
  assert.equal(replay(docs, events).papers.get('F1').balance, 0n);
  events.push({ ...cancel('V1', 'R4'), date: retention.date });
  assert.equal(replay(docs, events).papers.get('F1').balance, 6000n);
});

test('FAC-007 · calculer sur le TTC de la situation sans reporter la retenue', () => {
  const state = replay(
    [quote('D1', [row('2000', '20')])],
    [
      { ...invoice('S1'), op: 'progress', bps: 4000, retention },
      { ...invoice('S2'), op: 'progress', bps: 10000 },
    ],
  );
  assert.equal(state.papers.get('S1').retained, 4800n);
  assert.equal(state.dues.get('S1#1').amount, 91200n);
  assert.equal(state.papers.get('S2').retained, 0n);
  assert.equal(state.dues.get('S2#1').amount, 144000n);
  assert.ok(!state.dues.has('S2#RG'));
});

test('FAC-007 · plafonner la garantie au net après acompte sans créer de terme nul', () => {
  const docs = [quote('D1', [row('2000')])];
  const bill = { ...invoice(), retention };
  const withDeposit = (n) => replay(docs, [deposit('AC1', n), bill]);
  assert.equal(withDeposit('50000').dues.get('F1#1').amount, 140000n);
  const state = withDeposit('190000');
  assert.deepEqual([...state.dues.keys()], ['F1#RG']);
  assert.equal(state.dues.get('F1#RG').amount, 10000n);
  assert.equal(state.papers.get('F1').balance, 10000n);
  assert.throws(() => withDeposit('190001'), /retenue/);
  assert.throws(() => withDeposit('200000'), /retenue/);
  assert.throws(() => replay([quote('D1', [row('0.01')])], [bill]), /retenue/);
});

test('FAC-007 · rejeter les taux, dates, types de pièces et champs de garantie falsifiés', () => {
  const docs = [quote()];
  const bill = { ...invoice(), count: 2 };
  for (const rg of [
    null,
    false,
    [],
    {},
    { ...retention, amount: '1' },
    ...[0, -1, 10001, 500.5, '500', [500], 2 ** 32 + 500].map((bp) => ({ ...retention, bp })),
    ...[date, '2028-02-28', '2028-02-29', '2029-02-29', [retention.date]].map((date) => ({
      ...retention,
      date,
    })),
  ]) {
    assert.throws(() => replay(docs, [{ ...bill, retention: rg }]), /retenue/i);
  }
  assert.throws(() => replay(docs, [{ ...bill, retained: '1' }]), /retenue/i);
  for (const op of ['deposit', 'credit', 'reversal', 'payment', 'void', 'bank']) {
    assert.throws(() => replay(docs, [{ ...bill, op, retention }]), /retenue/i);
  }
  const full = { ...invoice(), retention: { ...retention, bp: 10000 } };
  assert.deepEqual([...replay(docs, [full]).dues.keys()], ['F1#RG']);
});

test('REG-001 · imputer 150 € à un seul tiers et refuser le mélange de clients', () => {
  const docs = [quote(), quote('D2')];
  const invoices = [invoice(), invoice('F2', 'D2')];
  const transfer = {
    ...payment('R1', '15000'),
    parts: [
      { id: 'F1#1', amount: '10000' },
      { id: 'F2#1', amount: '5000' },
    ],
  };
  const state = replay(docs, [...invoices, transfer]);
  assert.equal(state.papers.get('F1').balance, 0n);
  assert.equal(state.papers.get('F2').balance, 5000n);
  const other = quote('D2', [row('100')], 'Autre client');
  assert.throws(() =>
    replay([docs[0], other], [invoice(), invoice('F2', 'D2', 'CLI-02'), transfer]),
  );
  assert.throws(() => replay(docs, [...invoices, { ...transfer, amount: '14999' }]));
});

test('REG-002 · échéancier en fin de mois avec centime sur la dernière échéance', () => {
  const state = replay([quote()], [{ ...invoice(), count: 3 }]);
  const dues = [...state.dues.values()];
  assert.deepEqual(
    dues.map((d) => d.date),
    ['2028-01-31', '2028-02-29', '2028-03-31'],
  );
  assert.deepEqual(
    dues.map((d) => d.amount),
    [3333n, 3333n, 3334n],
  );
});

test('REG-003 · conserver un centime, refuser le trop-perçu et annuler une seule fois', () => {
  const events = [invoice(), payment('R1', '9999')];
  const docs = [quote()];
  assert.equal(replay(docs, events).papers.get('F1').balance, 1n);
  assert.throws(() => replay(docs, [...events, payment('R2', '2')]));
  const cancelled = [...events, cancel('V1', 'R1')];
  const state = replay(docs, cancelled);
  assert.equal(state.papers.get('F1').balance, 10000n);
  assert.equal(state.receipts.get('R1').voided, 'V1');
  assert.throws(() => replay(docs, [...cancelled, cancel('V2', 'R1')]));
});

test('REG-005 · remettre deux chèques de 50 et 80 € sans les espèces', () => {
  const docs = [quote('D1', [row('150')])];
  const events = [
    invoice(),
    { ...payment('R1', '5000'), mode: 'Chèque' },
    { ...payment('R2', '8000'), mode: 'Chèque' },
    { ...payment('R3', '2000'), mode: 'Espèces' },
  ];
  const bank = { op: 'bank', ref: 'B1', date, refs: ['R1', 'R2'], bank: 'Banque fictive' };
  const state = replay(docs, [...events, bank]);
  assert.equal(state.remittances[0].amount, 13000n);
  assert.equal(state.receipts.get('R3').bank, '');
  assert.equal(state.papers.get('F1').balance, 0n);
  assert.throws(() => replay(docs, [...events, bank, cancel('V1', 'R1')]));
  assert.throws(() => replay(docs, [...events, bank, { ...bank, ref: 'B2' }]));
  assert.throws(() => replay(docs, [...events, { ...bank, refs: ['R1', 'R3'] }]));
});

test('FAC-015 · imputer 40 € d’avoir sur 150 €, puis rétablir les deux soldes', () => {
  const docs = [quote(), quote('D2', [row('150')])];
  const credit = {
    ...invoice('AV1'),
    op: 'credit',
    source: 'F1',
    reason: 'Retour',
    amount: '4000',
  };
  const apply = { ...payment('R1', '4000', 'F2#1'), mode: 'Avoir', credit: 'AV1' };
  const events = [invoice(), invoice('F2', 'D2'), credit, apply];
  const state = replay(docs, events);
  assert.equal(state.papers.get('F2').balance, 11000n);
  assert.equal(state.papers.get('AV1').balance, 0n);
  assert.throws(() => replay(docs, [...events, { ...apply, ref: 'R2' }]));
  const undone = replay(docs, [...events, cancel('V1', 'R1')]);
  assert.equal(undone.papers.get('F2').balance, 15000n);
  assert.equal(undone.papers.get('AV1').balance, 4000n);
});

test('FAC-005 · déduire 300 € à la première situation ou au prorata, avec politique constante', () => {
  const docs = [quote('D1', [row('1000', '20')])];
  const advance = deposit('AC1', '30000');
  const stage = (ref, bps, policy) => ({ ...invoice(ref), op: 'progress', bps, policy });
  const first = stage('S1', 4000, 'first');
  const last = stage('S2', 10000, 'proportional');
  for (const [policy, expected] of [
    ['first', [18000n, 72000n]],
    ['proportional', [36000n, 54000n]],
  ]) {
    const { papers } = replay(docs, [advance, { ...first, policy }, { ...last, policy }]);
    const stages = [papers.get('S1'), papers.get('S2')];
    assert.deepEqual(
      stages.map((p) => p.balance),
      expected,
    );
    assert.equal(stages[0].deposit + stages[1].deposit, 30000n);
  }
  assert.throws(() => replay(docs, [advance, first, last]));
  const reversal = { ...invoice('AN1'), op: 'reversal', source: 'AC1', reason: 'Annulation' };
  assert.throws(() => replay(docs, [advance, first, reversal]));
});

test('Dossier · un tiers garde son identité et l’entreprise émettrice reste unique', () => {
  const events = [invoice(), invoice('F2', 'D2')];
  const same = quote('D2');
  const result = replay([quote(), same], events);
  assert.equal(result.accounts.get(party), same.client);
  assert.equal(result.company, same.business);
  assert.throws(() => replay([quote(), { ...same, client: 'Autre client' }], events));
  assert.throws(() => replay([quote(), { ...same, business: 'Autre entreprise' }], events));
});

test('FAC-003 · deux acomptes de 1 centime sur trois taux ne créent aucune part négative', () => {
  const docs = [
    quote(
      'D1',
      ['0', '10', '20'].map((rate) => row('0,01', rate)),
    ),
  ];
  const state = replay(docs, [deposit('A1', '1'), deposit('A2', '1'), invoice()]);
  assert.equal(state.papers.get('F1').balance, 1n);
  const taxes = ['A1', 'A2'].flatMap((ref) => state.papers.get(ref).taxes);
  assert.equal(new Set(taxes.map((t) => t.rate)).size, 2);
  assert.ok(taxes.every((t) => t.ttc === 1n && t.vat === 0n && t.ht === 1n));
});

test('FAC-015 · acomptes et avoirs successifs conservent le HT et la TVA de chaque taux', () => {
  const docs = [quote('D1', [row('100', '5,5'), row('75', '10'), row('42', '20')])];
  // TTC 105,50 + 82,50 + 50,40 = 238,40 €. Restent 158,38 € après acomptes.
  const credit = (ref, amount) => ({
    ...invoice(ref),
    op: 'credit',
    source: 'F1',
    reason: 'Retour',
    amount,
  });
  const events = [
    deposit('A1', '1'),
    deposit('A2', '8001'),
    invoice(),
    credit('AV1', '11111'),
    credit('AV2', '4727'),
  ];
  const { papers } = replay(docs, events);
  const source = papers.get('F1');
  assert.equal(source.credited, 15838n);
  assert.equal(source.deposit + source.credited, 23840n);
  const parts = ['A1', 'A2', 'AV1', 'AV2'].flatMap((ref) => papers.get(ref).taxes);
  for (const base of source.taxes) {
    const group = parts.filter((t) => t.rate === base.rate);
    for (const field of ['ht', 'vat', 'ttc']) {
      assert.equal(
        group.reduce((sum, t) => sum + t[field], 0n),
        base[field],
      );
    }
  }
  assert.throws(() => replay(docs, [...events, credit('AV3', '1')]));
});
