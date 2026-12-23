// GL-006 · du règlement HT du module achats à la banque, au grand livre et au brouillon.
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { test } from 'node:test';
import { runInNewContext } from 'node:vm';

const load = (name, enc = 'utf8') => readFile(new URL('../' + name, import.meta.url), enc);
const { instance } = await WebAssembly.instantiate(await load('target/bridge.wasm', null), {});
const modules = ['app', 'acceptance', 'consumer', 'france', 'ledger', 'supply', 'aged', 'postings',
  'practice', 'cab-pack', 'matching', 'general', 'fec'];
const [app, ...scripts] = await Promise.all(modules.map((m) => load('ui/' + m + '.js')));
const { SalesBook, Supply, Practice, CabPack, General, Fec, Matching } = runInNewContext([
  app.match(/^const units = .*$/m)[0],
  app.match(/^const vat = .*$/m)[0],
  app.match(/function scaled\([^]*?\n\}/)[0],
  ...scripts, '({ SalesBook, Supply, Practice, CabPack, General, Fec, Matching })',
].join('\n'), { wasm: instance.exports, atob, TextEncoder, Blob });

const from = '2026-12-01', to = '2026-12-31';
const sites = ['EX-D101', 'EX-D103'].map((ref) => ({ ref, status: 'active' }));
const review = {
  op: 'cabReview', ref: 'REV-01', date: from, side: 'buy', source: 'FA-001',
  state: 'todo', memo: '', file: null, tax: '6552',
};
const proof = {
  op: 'cabPayment', ref: 'RGT-001', source: 'PA-001', date: '2026-12-20',
  gross: '12000', piece: 'REL-1', pieceDate: '2026-12-05',
};
const second = { op: 'pay', ref: 'PA-002', date: '2026-12-08', amount: '22760',
  bill: 'FA-001', note: 'Solde fictif' };
const balance = { ...proof, ref: 'RGT-002', source: second.ref, gross: '27312',
  piece: 'REL-2', pieceDate: second.date };
const revoke = { ...proof, ref: 'RGT-003', gross: '', piece: '', pieceDate: '' };
const book = SalesBook.replay(instance.exports, [], []);
function replay(log) {
  const events = JSON.parse(JSON.stringify(log));
  return Supply.replay(events, sites, sites, events.length, book);
}
const example = (...entries) => replay([...Supply.example(from), ...entries]);
const journal = (supply, month = '2026-12') => Practice.build(book, supply, month);
const bank = (d) => d.lines.rows.filter((r) => r.journal === 'BQ');

test('GL-006 · règlement TTC documenté au grand livre, dette et échéancier achats inchangés en HT', () => {
  const before = journal(example(review));
  assert.equal(bank(before).length, 0);
  assert.ok(before.lines.issues.some((i) => i.ref === proof.source));
  const supply = example(review, proof);
  assert.equal(supply.cabinet.payments.size, 1);
  assert.equal(supply.cabinet.payments.get('PA-001').gross, '12000');
  const d = journal(supply);
  assert.equal(supply.bills.get('FA-001').balance, 22760n);
  assert.equal(d.aged.rows.find((r) => r.kind === 'vendor').balance, 22760n);
  assert.equal(d.purchases, 32760n);
  assert.equal(d.debit, 39312n + 12000n);
  assert.equal(d.debit, d.credit);
  assert.equal(bank(d).length, 2);
  assert.equal(bank(d).find((r) => r.account === '401000').debit, 12000n);
  assert.equal(bank(d).find((r) => r.account === '512000').credit, 12000n);
  assert.ok(!d.lines.issues.some((i) => i.ref === proof.source));
  const ledger = General.build(book, supply, { from, to });
  const posted = ledger.rows.filter((r) => r.journal === 'BQ');
  assert.equal(posted.length, 2);
  assert.ok(posted.every((r) => r.date === from && r.ref === proof.source &&
    r.pieceRef === proof.piece && r.pieceDate === proof.pieceDate));
  const draft = Fec.prepare(ledger);
  assert.equal(draft.faults, 0);
  assert.equal(draft.missing, 0);
  assert.equal(draft.rows.filter((r) => r[0] === 'BQ' && r[8] === 'REL-1' && r[9] === '20261205').length, 2);
  for (const csv of [CabPack.entries(d), General.ledgerCsv(ledger.rows)]) {
    assert.equal(csv.split('\r\n').filter((s) => s.includes('REL-1') && s.includes(proof.pieceDate)).length, 2);
  }
});

test('Le règlement doit exister avant la preuve, avec TVA et dates cohérentes', () => {
  const data = Supply.example(from);
  const pay = data.find((e) => e.op === 'pay');
  assert.throws(() => replay([...data.filter((e) => e !== pay), review, proof, pay]));
  assert.throws(() => example(proof));
  assert.throws(() => example({ ...review, tax: '' }, proof));
  for (const patch of [
    { source: 'FA-001' }, { source: 'PA-999' }, { date: '2026-11-30', pieceDate: '2026-11-30' },
    { date: '2026-12-45' }, { pieceDate: '2026-11-30' }, { pieceDate: '2026-12-21' },
    { pieceDate: '2026-12-00' }, { pieceDate: '' }, { pieceDate: null }, { extra: 'x' },
  ]) assert.throws(() => example(review, { ...proof, ...patch }), JSON.stringify(patch));
});

test('Le montant TTC et la référence bancaire sont vérifiés sur le journal restauré', () => {
  for (const gross of [null, 12000, '', '0', '-12000', '012000', '120,00', '120.00',
    '9999', '16553', '9007199254740992']) {
    assert.throws(() => example(review, { ...proof, gross }), String(gross));
  }
  for (const piece of ['', null, 123, ' ', ' REL-01', 'A\tB', 'REL\n1', 'A'.repeat(81)]) {
    assert.throws(() => example(review, { ...proof, piece }), String(piece));
  }
  assert.equal(bank(journal(example(review, { ...proof, gross: '10000' })))[0].ref, proof.source);
  assert.equal(bank(journal(example(review, { ...proof, gross: '16552' }))).length, 2);
});

test('Une seule version active par règlement et retrait explicite de la preuve', () => {
  const correction = { ...proof, ref: 'RGT-002', piece: 'REL-CORR', gross: '11999' };
  const supply = example(review, proof, correction);
  assert.equal(supply.cabinet.payments.size, 1);
  assert.equal(supply.cabinet.payments.get(proof.source).piece, 'REL-CORR');
  assert.equal(journal(supply).debit, 39312n + 11999n);
  assert.throws(() => example(review, proof, { ...correction, date: '2026-12-19' }));
  assert.throws(() => example(review, revoke));
  assert.throws(() => example(review, proof, { ...revoke, date: '2026-12-19' }));
  assert.throws(() => example(review, proof, { ...revoke, piece: 'incomplet' }));
  const canceled = example(review, proof, correction, revoke);
  assert.equal(canceled.cabinet.payments.size, 0);
  const d = journal(canceled);
  assert.equal(bank(d).length, 0);
  assert.ok(d.lines.issues.some((i) => i.ref === proof.source));
  assert.equal(canceled.bills.get('FA-001').balance, 22760n);
});

test('TVA cumulée au centime et solde entièrement justifié sur deux paiements', () => {
  const logs = [review, second, proof];
  assert.throws(() => example(...logs, { ...balance, gross: '27313' }));
  assert.throws(() => example(...logs, { ...balance, gross: '27311' }));
  const d = journal(example(...logs, balance));
  assert.equal(bank(d).length, 4);
  assert.equal(d.debit, 39312n * 2n);
  assert.equal(d.credit, d.debit);
  assert.equal(d.aged.rows.filter((r) => r.kind === 'vendor').length, 0);
  const part = { ...second, amount: '1000' };
  assert.throws(() => example(review, part, proof, { ...balance, gross: '5553' }));
  assert.equal(bank(journal(example(review, part, proof, { ...balance, gross: '5552' }))).length, 4);
});

test('Une revue de TVA ultérieure rend les justificatifs incompatibles à réexaminer', () => {
  const revised = { ...review, ref: 'REV-02', date: to, tax: '1999' };
  const d = journal(example(review, proof, revised));
  assert.equal(bank(d).length, 0);
  assert.ok(d.lines.issues.some((i) => i.ref === proof.source));
  const restored = journal(example(review, proof, revised, { ...proof, ref: 'RGT-002',
    date: to, piece: 'REL-CORR', gross: '11999' }));
  assert.equal(bank(restored).length, 2);
  assert.equal(restored.debit, 32760n + 1999n + 11999n);
});

test('Le journal suit le mois du décaissement même si le justificatif arrive plus tard', () => {
  const jan = '2027-01-03';
  const data = Supply.example(from).map((e) => e.op === 'pay' ? { ...e, date: jan } : e);
  const supply = replay([...data, review, { ...proof, date: '2027-02-02', pieceDate: '2027-02-01' }]);
  assert.equal(bank(journal(supply)).length, 0);
  assert.equal(bank(journal(supply, '2027-02')).length, 0);
  const rows = bank(journal(supply, '2027-01'));
  assert.equal(rows.length, 2);
  assert.ok(rows.every((r) => r.date === jan));
});

test('TVA nulle · aucun double règlement et respect du cas de sous-traitance', () => {
  const net = { ...review, tax: '0' };
  const exact = { ...proof, gross: '10000' };
  assert.throws(() => example(net, proof));
  const supplied = journal(example(net, exact));
  assert.equal(bank(supplied).length, 2);
  assert.equal(supplied.debit, 42760n);
  assert.ok(bank(supplied).every((r) => r.pieceRef === exact.piece));
  const removed = journal(example(net, exact, revoke));
  assert.equal(removed.debit, supplied.debit);
  assert.ok(bank(removed).every((r) => !r.pieceRef));
  const service = { op: 'bill', ref: 'F-SERV', date: from, order: 'BC-003',
    document: 'SERV-1', amount: '40000', due: to };
  const pay = { ...second, bill: service.ref, amount: '10000' };
  const audit = { ...net, source: service.ref };
  assert.throws(() => example(service, pay, audit, { ...exact, source: pay.ref, pieceDate: pay.date }), /autoliquidation/i);
});

test('Deux paiements soldés peuvent changer de ventilation sans écart transitoire en fin de lot', () => {
  const prior = [review, second, proof, balance];
  const newFirst = { ...proof, ref: 'RGT-005', gross: '12001' };
  const newLast = { ...balance, ref: 'RGT-006', gross: '27311' };
  assert.throws(() => example(...prior, newFirst));
  const clearLast = { ...revoke, ref: 'RGT-004', source: second.ref };
  const updated = example(...prior, revoke, clearLast, newFirst, newLast);
  assert.equal(updated.cabinet.payments.size, 2);
  const rows = bank(journal(updated));
  assert.equal(rows.length, 4);
  assert.equal(rows.find((r) => r.ref === proof.source && r.credit).credit, 12001n);
  assert.equal(rows.find((r) => r.ref === balance.source && r.credit).credit, 27311n);
});

test('GL-006 · lettrage du fournisseur en deux virements et suspension après correction de TVA', () => {
  const events = [review, second, proof, balance];
  const build = (...rest) => General.build(book, example(...events, ...rest), { from, to });
  const initial = build();
  const supplier = initial.rows.filter(r => r.account === initial.accounts.vendor);
  assert.equal(supplier.length, 3);
  const event = { op: 'glMatch', ref: 'LET-001', date: to,
    data: Matching.draft(supplier, initial.accounts) };
  const complete = build(event);
  assert.equal(complete.rows.filter(r => r.letter === 'A').length, 3);
  assert.equal(complete.totals.find(t => t.account === '401000').balance, 0n);
  const draft = Fec.prepare(complete);
  assert.equal(draft.faults, 0);
  assert.equal(draft.rows.filter(r => r[13] === 'A' && r[14] === '20261231').length, 3);
  const changed = build(event, { ...review, ref: 'REV-02', date: to, tax: '6551' });
  assert.equal(changed.rows.some(r => r.letter), false);
  assert.equal(changed.rows.some(r => r.journal === 'BQ'), false);
  assert.ok(changed.issues.some(i => i.ref === event.ref && i.reason.includes('suspendu')));
  assert.equal(changed.totals.find(t => t.account === '401000').balance, -39311n);
});
