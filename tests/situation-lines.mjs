// Exécuter avec node --test tests/situation-lines.mjs après compilation du pont.
// Rejeu du journal réel sur pièces fictives, sans DOM ni persistance.
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { test } from 'node:test';
import { runInNewContext } from 'node:vm';

const load = (path, encoding) => readFile(new URL(path, import.meta.url), encoding);
const app = await load('../ui/app.js', 'utf8');
const files = ['acceptance', 'consumer', 'france', 'ledger', 'tender', 'texts'];
const ledger = (await Promise.all(files.map((file) => load('../ui/' + file + '.js', 'utf8')))).join('\n');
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
const globalStage = (ref, bps) => ({ ...invoice(ref), op: 'progress', bps });
const stage = (ref, q, lineBps) => ({
  ...globalStage(ref, book.lineProgress(book.quotation(instance.exports, q).rows, lineBps)),
  lineBps,
});
const deduction = (rate, amount) => ({ reason: 'Changement de matériau', rate, amount });
const sum = (rows, f) => rows.reduce((a, r) => a + f(r), 0n);

test('FAC-011 · pondérer les postes nets, ignorer options et textes, conserver les lignes masquées', () => {
  const note = { ...row('0'), ref: '', unit: 'forfait', textOnly: true };
  const q = quote('D1', [
    row('250', '20'), note, { ...row('100', '10'), hidden: true },
    { ...row('900', '20'), option: true }, row('0'),
  ]);
  q.groups.push({ option: true, rows: [row('200')] });
  q.deductions = [deduction('20', '5000')];
  const first = stage('S1', q, [5000, 10000, 0]);
  const last = stage('S2', q, [10000, 10000, 0]);
  assert.equal(first.bps, 6667);
  assert.equal(last.bps, 10000);
  const { papers, chains } = replay([q], [first, last]);
  const a = papers.get('S1'), b = papers.get('S2');
  assert.equal(a.ht, 20000n);
  assert.equal(a.vat, 3000n);
  assert.equal(a.rows[0].net, 12500n);
  assert.equal(a.rows.at(-1).net, -2500n);
  assert.equal(a.rows[1].note, true);
  assert.equal(a.rows[2].name, 'Prestation incluse');
  assert.equal(b.rows[0].fromBps, 5000);
  assert.equal(b.rows[0].toBps, 10000);
  assert.equal(b.rows[2].net, 0n);
  assert.equal(b.gross, 12000n);
  assert.deepEqual([...a.lineBps], first.lineBps);
  assert.deepEqual([...chains.get('D1').lineBps], last.lineBps);
});

test('FAC-011 · refuser les tableaux incomplets, les régressions et une fausse synthèse', () => {
  const q = quote('D1', [row('100'), row('200')]);
  const first = stage('S1', q, [3000, 0]);
  for (const lineBps of [false, null, [], [3000], [3000, 0, 0], [3000, -1], [3000, 10001], [3000, '0'], [3000, 0.1], [3000,,]]) {
    assert.throws(() => replay([q], [{ ...first, lineBps }]), /poste/);
  }
  assert.throws(() => replay([q], [{ ...invoice(), lineBps: [10000, 10000] }]), /poste/);
  assert.throws(() => replay([q], [{ ...first, bps: 10000 }]), /cumul/);
  assert.throws(() => replay([q], [first, stage('S2', q, [2999, 9000])]), /diminuer/);
  assert.throws(() => replay([q], [first, globalStage('S2', 9000)]), /par poste/);
  assert.throws(() => replay([q], [first, { ...first, ref: 'S2' }]), /positif/);
  assert.throws(() => replay([q], [stage('S1', q, [0, 0])]), /cumul/);
  assert.throws(() => stage('S1', quote('D1', [row('0,01')]), [9999]), /centime/);
});

test('FAC-012 · chaque centime HT, TVA et acompte reste attribué après une situation globale', () => {
  const q = quote('D1', [row('100,03', '20'), row('55,07', '20'), row('90,02', '10')]);
  q.deductions = [deduction('20', '101'), deduction('20', '53'), deduction('10', '7')];
  const market = book.quotation(instance.exports, q);
  for (const gross of [false, true]) {
    const events = [
      deposit('A1', '1234'), deposit('A2', '777'),
      { ...globalStage('S1', 3333), policy: 'proportional', ...(gross ? { depositBasis: 'gross' } : {}) },
      { ...stage('S2', q, [3333, 8123, 7449]), policy: 'proportional' },
      { ...stage('S3', q, [7777, 8123, 9912]), policy: 'proportional' },
      { ...globalStage('S4', 10000), policy: 'proportional' },
    ];
    const { papers, chains } = replay([q], events);
    const stages = events.slice(2).map((e) => papers.get(e.ref));
    assert.equal(stages[1].rows[0].fromBps, 3333);
    assert.equal(stages[1].rows[0].net, 0n);
    assert.deepEqual([...chains.get('D1').lineBps], [10000, 10000, 10000]);
    for (const [i, row] of market.rows.entries()) {
      assert.equal(sum(stages, (s) => s.rows[i].net), row.net);
      assert.ok(stages.every((s) => row.deduction ? s.rows[i].net <= 0n : s.rows[i].net >= 0n));
    }
    for (const [i, tax] of market.taxes.entries())
      for (const key of ['ht', 'vat', 'ttc']) assert.equal(sum(stages, (s) => s.taxes[i][key]), tax[key]);
    for (const a of events.slice(0, 2))
      assert.equal(sum(stages, (s) => s.advances.find((x) => x.ref === a.ref)?.amount || 0n), BigInt(a.amount));
  }
});

test('FAC-012 · acompte au TTC, retenue et moins-value de solde au bon taux', () => {
  const q = quote('D1', [row('100', '20'), row('100', '10')]);
  const first = { ...stage('S1', q, [10000, 0]), policy: 'proportional', retention: { bp: 500, date: '2029-01-31' } };
  const last = { ...globalStage('S2', 10000), policy: 'proportional', deduction: deduction('10', '1000') };
  const events = [deposit('A1', '4600'), first];
  const { papers, dues } = replay([q], [...events, last]);
  assert.equal(papers.get('S1').deposit, 2400n);
  assert.equal(dues.get('S1#RG').amount, 600n);
  assert.equal(papers.get('S2').deposit, 2200n);
  assert.equal(papers.get('S2').gross, 9900n);
  assert.throws(() => replay([q], [...events, { ...last, deduction: deduction('20', '1') }]), /encore facturable/);
});

test('FAC-012 · la reprise retrouve le cumul précédent même si le pourcentage affiché est identique', () => {
  const q = quote('D1', [row('10000'), row('0,01')]);
  const first = stage('S1', q, [5000, 0]), next = stage('S2', q, [5000, 10000]);
  assert.equal(first.bps, next.bps);
  const undo = (source, gross) => ({
    op: 'withdraw', source, date, issued: date, ref: 'R' + source, gross, quote: 'D1',
    client: q.client, reason: 'Poste à reprendre',
  });
  const held = [first, next, undo('S2', '1')];
  assert.equal(replay([q], [first, next]).papers.get('S2').gross, 1n);
  const kept = replay([q], held);
  assert.deepEqual([...kept.chains.get('D1').lineBps], first.lineBps);
  assert.equal(replay([q], [...held, stage('S2', q, [7500, 0])]).papers.get('S2').gross, 250000n);
  assert.equal(replay([q], [...held, undo('S1', '500000')]).papers.size, 0);
});

test('FAC-011 · gagner un centime au passage du taux global au détail sans faire reculer le cumul', () => {
  const q = quote('D1', Array.from({length: 10}, () => row('15,01')));
  const first = globalStage('S1', 4999);
  const rates = [5000, ...Array(9).fill(4999)];
  const base = book.quotation(instance.exports, q);
  const bps = book.lineProgress(base.rows, rates, first.bps);
  assert.equal(bps, 4999);
  const second = { ...globalStage('S2', bps), lineBps: rates };
  const out = replay([q], [first, second, globalStage('S3', 10000)]);
  assert.equal(out.papers.get('S1').gross, 7500n);
  assert.equal(out.papers.get('S2').gross, 1n);
  assert.equal(out.papers.get('S3').gross, 7509n);
});

test('FAC-012 · identifier le poste intégralement compensé lors du rapprochement final', () => {
  const q = quote('D1', [row('100', '10'), row('200', '20')]);
  q.deductions = [deduction('10', '10000')];
  const inv = replay([q], [stage('S1', q, [0, 10000])]).papers.get('S1');
  assert.equal(inv.rows[0].offsetOnly, true);
  assert.equal(inv.rows[0].net + inv.rows[2].net, 0n);
  assert.equal(inv.gross, 24000n);
});
