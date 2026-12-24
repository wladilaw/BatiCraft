// FAC-013. Marché initial, avenants puis décompte au centime sur le vrai pont Rust.
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { test } from 'node:test';
import { runInNewContext } from 'node:vm';

const load = (path, encoding = 'utf8') => readFile(new URL(path, import.meta.url), encoding);
const { instance } = await WebAssembly.instantiate(await load('../target/bridge.wasm', null), {});
const w = instance.exports;
const app = await load('../ui/app.js');
const helpers = [/^const vat = \[[^\]]+\];/m, /^const units = \[[^\]]+\];/m,
  /^function scaled\([^)]*\)\s*\{[\s\S]*?^\}/m].map(pattern => app.match(pattern)[0]);
const files = ['acceptance', 'consumer', 'france', 'ledger', 'tender', 'texts'];
const sources = await Promise.all(files.map(name => load('../ui/' + name + '.js')));
const { SalesBook: book, France } = runInNewContext([...helpers, ...sources, '({ SalesBook, France })'].join('\n'), {});

const date = '2026-10-30', party = 'CLI-01';
const row = (price = '1000', tax = '20') =>
  ({ name: 'Mur', ref: 'MUR', q: '1', price, tax, unit: 'forfait', disc: '0' });
const market = (rows = [row()]) => ({
  ref: 'D1', client: 'Client fictif', business: 'Entreprise fictive',
  date: '2026-08-03', groups: [{ name: 'Clôture', rows }],
});
const extra = (changes = {}) => ({
  ref: 'AVT-01', name: 'Portillon', q: '2', unit: 'u', price: '250', tax: '20',
  approved: '2026-10-29', proof: 'Accord fictif au devis complémentaire', ...changes,
});
const deposit = (ref, amount) => ({
  op: 'deposit', quote: 'D1', party, ref, date, cashed: date, amount, mode: 'Virement', memo: '',
});
const stage = (ref, bps, additions = {}) => ({
  op: 'progress', quote: 'D1', ref, date, party, bps, first: date, count: 1, ...additions,
});
const replay = (q, events) => book.replay(w, [q], events);
const sum = (list, map) => list.reduce((s, item) => s + map(item), 0n);
function detail(q, events, lineBps, extras = [], fields = {}) {
  const chain = replay(q, events).chains.get(q.ref);
  const { base, previous } = book.amend(w, q, chain, extras, date);
  return stage('S' + (events.length + 1), book.lineProgress(base.rows, lineBps, previous), {
    lineBps, ...(extras.length ? { extras } : {}), ...fields,
  });
}

test('FAC-013 · avenant à 20 % hors remise après une situation globale, sans réécriture du marché initial', () => {
  const q = market([{ ...row(), disc: '10' }, { ...row(), option: true }]);
  q.deductions = [{ reason: 'Peinture non réalisée', amount: '10000', rate: '20' }];
  const saved = structuredClone(q);
  const first = stage('S1', 5000);
  const snapshot = replay(q, [first]), chain = snapshot.chains.get(q.ref);
  const ext = extra();
  const plan = book.amend(w, q, chain, [ext], date);
  assert.deepEqual([...plan.prior], [5000, 0]);
  assert.equal(plan.previous, 3077);
  assert.equal(plan.base.gross, 156000n);
  assert.equal(chain.base.gross, 96000n);
  assert.equal(chain.base.rows.length, 2);
  assert.equal(chain.extras, undefined);
  const second = stage('S2', 3846, { lineBps: [5000, 2000], extras: [ext] });
  const third = stage('S3', 10000);
  const { papers, chains } = replay(q, [first, second, third]);
  const a = papers.get('S1'), b = papers.get('S2'), c = papers.get('S3');
  assert.deepEqual(q, saved);
  assert.deepEqual(a, snapshot.papers.get('S1'));
  assert.equal(b.previous, '30,77');
  assert.equal(b.ht, 10000n);
  assert.equal(b.vat, 2000n);
  assert.equal(b.rows[0].net, 0n);
  assert.equal(b.rows[1].net, 0n);
  assert.equal(b.rows[2].net, 10000n);
  assert.equal(b.rows[2].amendment, ext.ref);
  assert.equal(b.rows[2].fromBps, 0);
  assert.equal(b.rows[2].toBps, 2000);
  assert.equal(c.rows[2].fromBps, 2000);
  assert.equal(c.extras[0].proof, ext.proof);
  assert.equal(c.gross, 96000n);
  assert.equal(chains.get(q.ref).final, true);
  assert.throws(() => replay(q, [first, second, third, { ...second, ref: 'S4', extras: [extra({ ref: 'AVT-02' })] }]), /soldé|facturé/);
});

test('FAC-013 · deux révisions de marché ne déduisent que le reliquat de chaque acompte', () => {
  const q = market();
  const fields = { policy: 'proportional' };
  const events = [deposit('AC1', '12000'), deposit('AC2', '24000'),
    stage('S1', 5000, { ...fields, depositBasis: 'gross' })];
  events.push(detail(q, events, [5000, 2000], [extra()], fields));
  events.push(detail(q, events, [7500, 5000, 0], [extra({ ref: 'AVT-02' })], fields));
  events.push(detail(q, events, [10000, 10000, 10000], [], fields));
  const result = replay(q, events);
  const stages = [...result.papers.values()].filter(p => p.kind === 'progress');
  assert.deepEqual(stages.map(p => p.gross), [60000n, 12000n, 48000n, 120000n]);
  // 180 / 1200 du premier complément, puis 162 / 1680 de la période suivante.
  assert.deepEqual(stages.map(p => p.deposit), [18000n, 1800n, 4629n, 11571n]);
  assert.equal(stages[1].extras.length, 1);
  assert.equal(stages[2].extras.length, 2);
  assert.equal(stages[2].rows.at(-1).net, 0n);
  assert.equal(stages[3].rows.at(-1).net, 50000n);
  for (const dep of events.slice(0, 2))
    assert.equal(sum(stages, p => p.advances.find(a => a.ref === dep.ref)?.amount || 0n), BigInt(dep.amount));
  assert.equal(sum(stages, p => p.due), 204000n);
});

test('FAC-013 · TVA par taux et arrondis après des situations détaillées ou globales, retenue et déduction finale', () => {
  const q = market([row('400,03', '10'), row('500,04', '20'), row('0,05', '20')]);
  q.deductions = [{ reason: 'Modification', amount: '123', rate: '20' }];
  for (const policy of ['first', 'proportional']) {
    for (const start of ['global', 'legacy', 'detail']) {
      const events = [deposit('AC1', '7555'), deposit('AC2', '6533')];
      const first = start === 'detail'
        ? detail(q, events, [5500, 3333, 0], [], { policy })
        : stage('S1', 3333, { policy, ...(start === 'global' && policy === 'proportional' ? { depositBasis: 'gross' } : {}) });
      events.push(first);
      events.push(detail(q, events, [5555, 4000, 3333, 25], [
        extra({ price: '23,61', tax: '10', q: '0,123' }),
      ], { policy }));
      events.push(detail(q, events, [9000, 7055, 6666, 4555, 8000], [
        extra({ ref: 'AVT-02', q: '0,007', price: '10,92', tax: '5,5' }),
      ], { policy, retention: { bp: 500, date: '2027-10-30' } }));
      events.push(detail(q, events, [10000, 10000, 10000, 10000, 10000], [], {
        policy, deduction: { reason: 'Remise de fin', rate: '10', amount: '77' },
      }));
      const { papers, chains } = replay(q, events);
      const stages = events.slice(2).map(e => papers.get(e.ref));
      assert.ok(stages[2].dues.at(-1).retained);
      assert.equal(stages[2].dues.at(-1).amount, stages[2].retained);
      const revised = chains.get(q.ref).base;
      for (const [i, line] of revised.rows.entries())
        assert.equal(sum(stages, p => p.rows[i]?.net || 0n), line.net);
      for (const rate of ['10', '20', '5,5']) {
        const ht = revised.taxes.find(t => t.rate === rate).ht - (rate === '10' ? 77n : 0n);
        const amounts = stages.flatMap(p => p.taxes.filter(t => t.rate === rate));
        assert.equal(sum(amounts, t => t.ht), ht);
        assert.equal(sum(amounts, t => t.vat), (ht * BigInt({10: 1000, 20: 2000, '5,5': 550}[rate]) + 5000n) / 10000n);
      }
      for (const dep of events.slice(0, 2))
        assert.equal(sum(stages, p => p.advances.find(a => a.ref === dep.ref)?.amount || 0n), BigInt(dep.amount));
    }
  }
});

test('FAC-013 · reprise de la situation avec son avenant, y compris si le pourcentage global a baissé', () => {
  const q = market();
  const a = stage('S1', 7000);
  const b = detail(q, [a], [7000, 2000], [extra()]);
  assert.ok(b.bps < a.bps);
  const undo = (source, gross) => ({
    op: 'withdraw', source, date, issued: date, ref: 'R' + source, gross, quote: 'D1',
    client: q.client, reason: 'Avenant à rectifier',
  });
  const journal = [a, b, undo(b.ref, '12000')];
  const held = replay(q, journal);
  assert.equal(held.chains.get('D1').base.gross, 120000n);
  assert.equal(held.chains.get('D1').extras, undefined);
  assert.equal(held.papers.size, 1);
  const corrected = detail(q, journal, [7000, 3000], [extra()]);
  assert.equal(replay(q, [...journal, corrected]).papers.get(corrected.ref).gross, 18000n);
  assert.equal(replay(q, [...journal, undo(a.ref, '84000')]).papers.size, 0);
});

test('FAC-013 · aucun avenant implicite, invalide, dupliqué ou régressif', () => {
  const q = market();
  const event = detail(q, [], [5000, 0], [extra()]);
  const replayExtras = extras => replay(q, [{ ...event, extras }]);
  for (const changes of [
    { ref: 'a b' }, { name: ' ' }, { name: 'a'.repeat(221) }, { unit: 'boîte' },
    { price: '0' }, { price: '0,001' }, { q: '1,0001' }, { q: '0' }, { q: '-1' },
    { tax: '50' }, { tax: 20 }, { price: '90071992547409,91' },
    { proof: '' }, { proof: 'a'.repeat(241) }, { proof: 'a\nb' }, { approved: '2026-02-29' },
    { approved: '2026-08-01' }, { approved: '2026-10-31' }, { amount: '5' },
  ]) assert.throws(() => replayExtras([extra(changes)]), /avenant|accord/);
  for (const extras of [null, {}, false, [], [null], Array(2), [extra(), extra()]])
    assert.throws(() => replayExtras(extras), /avenant/);
  assert.throws(() => replay(q, [{ ...event, lineBps: undefined }]), /poste/);
  assert.throws(() => replay(q, [{ ...event, op: 'invoice' }]), /avenant|poste/);
  assert.throws(() => replay(q, [{ ...deposit('A', '1'), extras: [extra()] }]), /avenant/);
  assert.throws(() => replay(q, [event, { ...event, ref: 'S2' }]), /unique/);
  assert.throws(() => replay(q, [{ ...event, bps: event.bps + 1 }]), /cumul/);
  assert.throws(() => replay(q, [event, detail(q, [event], [4999, 5000])]), /diminuer/);
  assert.throws(() => replay(q, [event, stage('S2', 9900)]), /poste/);
  assert.throws(() => replay(q, [event, detail(q, [event], [5000, 0, 0], [extra({ref:'AVT-02'})])]), /positif/);
  assert.throws(() => replayExtras(Array.from({ length: 51 }, (_, i) => extra({ref: 'L' + i}))), /50/);
});

test('FAC-013 · le régime de TVA du devis vaut aussi pour chaque avenant', () => {
  const q = market();
  q.france = {
    ...France.base, kind: 'pro', vat: 'reverse', subcontract: true, form: 'ei', size: 'small',
    sellerId: '000123455', sellerVat: 'FR31000123455', buyerId: '000987651', buyerVat: 'FR03000987651',
    sellerAddress: '1 rue du Test', buyerAddress: '2 rue de la Démo', duration: 'Août 2026',
    insurance: 'none', waste: 'none', fee: 'Gratuit',
  };
  const france = { performed: '2026-10-30', delay: 0, reception: '', opposed: false };
  const first = detail(q, [], [10000, 10000], [extra({ tax: '0' })], { france });
  const inv = replay(q, [first]).papers.get(first.ref);
  assert.equal(inv.vat, 0n);
  assert.equal(inv.gross, 150000n);
  assert.throws(() => replay(q, [{ ...first, extras: [extra()] }]), /TVA/);
});
