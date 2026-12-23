// Parcours du SAV avec rejeu du dossier, chiffrage et facturation de simulation.
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { test } from 'node:test';
import { runInNewContext } from 'node:vm';
const load = (name, encoding = 'utf8') =>
  readFile(new URL('../' + name, import.meta.url), encoding);
const { instance } = await WebAssembly.instantiate(await load('target/bridge.wasm', null), {});
const scripts = await Promise.all(
  ['acceptance', 'consumer', 'france', 'ledger', 'supply', 'service', 'variants', 'app'].map((f) =>
    load('ui/' + f + '.js'),
  ),
);
const source = scripts.join('\n').replace(/\nstart\(\);\s*$/, '');
const { Service, Supply, SalesBook, demo } = runInNewContext(
  source + '\nwasm=bridge; ({Service,Supply,SalesBook,demo});',
  {
    bridge: instance.exports,
    document: { querySelectorAll: () => [], getElementById: () => ({}), addEventListener() {} },
    window: { location: { hash: '' }, addEventListener() {} },
  },
);
const date = '2026-08-15';
const q = demo(),
  rows = [q];
const contract = {
  kind: 'contract',
  source: q.ref,
  client: q.client,
  business: q.business,
  title: 'Entretien de la chaudière',
  site: 'Reims',
  start: '2026-01-01',
  warranty: '2026-05-01',
  fee: '60000',
  frequency: 'quarter',
  agent: 'Camille',
  tax: '20',
};
const renew = { kind: 'renew', previous: 'SAV-1', fee: '63000', frequency: 'half', agent: 'Noé' };
const report = (job, done) => ({
  kind: 'report',
  job,
  done,
  note: 'Échange du joint',
  mark: 'ESSAI-A',
  hours: '2000',
  cost: '4000',
  rate: '6500',
  part: 'Joint',
  qty: '1000',
  partCost: '3000',
  partPrice: '4200',
});
const call = (when) => ({ kind: 'call', period: 'SAV-1', when, title: 'Fuite', agent: 'Alex' });
const event = (data, i) => ({ op: 'service', ref: 'SAV-' + (i + 1), date, data });
const replay = (...data) => Supply.replay(data.map(event), [], rows).maintenance;
const get = (state) => state.periods.get('SAV-1');
test('SAV-001, SAV-006 · date anniversaire, révision et historique du forfait', () => {
  const state = replay(contract, renew);
  const old = get(state),
    next = state.periods.get('SAV-2');
  assert.equal(old.end, '2026-12-31');
  assert.equal(old.fee, '60000');
  assert.equal(old.next, next.ref);
  assert.equal(next.start, '2027-01-01');
  assert.equal(next.end, '2027-12-31');
  assert.equal(next.fee, Service.revised(old.fee, 500n));
  assert.equal(Service.revised(next.fee, -1000n), '56700');
  assert.equal(next.previous, old.ref);
  assert.equal(next.jobs.length, 2);
  assert.throws(() => replay(contract, renew, renew), /reconduite/);
  assert.equal(get(replay({ ...contract, start: '2024-02-29' })).end, '2025-02-28');
});
test('SAV-002, SAV-007 · quatre visites trimestrielles, report et préavis local', () => {
  const state = replay(contract, {
    kind: 'plan',
    job: 'SAV-1#4',
    when: '2026-10-12',
    agent: 'André',
  });
  const p = get(state),
    appointments = Array.from(state.jobs.values());
  assert.deepEqual(
    appointments.map((j) => j.when),
    ['2026-01-01', '2026-04-01', '2026-07-01', '2026-10-12'],
  );
  assert.deepEqual(
    appointments.map((j) => j.agent),
    ['Camille', 'Camille', 'Camille', 'André'],
  );
  const letter = Service.notice(p, appointments[3], date);
  for (const field of [q.client, 'Reims', '12/10/2026', 'André']) assert.ok(letter.includes(field));
  assert.throws(() => Service.notice(p, appointments[2], date), /précède/);
  const monthly = Service.occurrences('2024-01-31', 'month');
  assert.equal(monthly[1], '2024-02-29');
  assert.equal(monthly[2], '2024-03-31');
});
test('SAV-004 · deux interventions de 110 € sur un contrat de 600 €', () => {
  const state = replay(contract, report('SAV-1#1', '2026-01-01'), report('SAV-1#2', '2026-04-01'));
  const m = Service.margin(state, get(state));
  assert.equal(m.count, 2);
  assert.equal(m.cost, 22000n);
  assert.equal(m.profit, 38000n);
  const draft = Service.proposal(state, 'SAV-1', rows, 'ENT-01', date);
  const r = draft.groups[0].rows[0];
  assert.equal(r.price, '600,00');
  assert.equal(r.labour, '160,00');
  assert.equal(r.supplies, '60,00');
  assert.throws(() => Service.proposal(state, 'SAV-1#2', rows, 'ENT-02', date), /hors forfait/);
});
test('SAV-005 · garantie inclusive et traitement à la date effectivement réalisée', () => {
  const state = replay(contract, call('2026-04-30'), call('2026-05-01'), call('2026-05-02'));
  assert.equal(state.jobs.get('SAV-2').regime, 'warranty');
  assert.equal(state.jobs.get('SAV-3').regime, 'warranty');
  assert.equal(state.jobs.get('SAV-4').regime, 'extra');
  Service.apply(state, event(report('SAV-2', '2026-05-04'), 4), rows);
  assert.equal(state.jobs.get('SAV-2').regime, 'extra');
  assert.throws(() => replay(contract, call('2027-01-01')), /période/);
});
test('SAV-003 · deux heures et une pièce reprises sur un devis puis une facture simulée', () => {
  const before = JSON.stringify(q);
  const events = [contract, call('2026-05-02'), report('SAV-2', '2026-05-02')];
  const state = replay(...events);
  const draft = Service.proposal(state, 'SAV-2', rows, 'DEP-01', date);
  const [hours, part] = draft.groups[0].rows;
  assert.equal(hours.q, '2');
  assert.equal(hours.unit, 'h');
  assert.equal(hours.labour, '40,00');
  assert.equal(hours.price, '65,00');
  assert.equal(part.q, '1');
  assert.equal(part.supplies, '30,00');
  assert.equal(part.price, '42,00');
  const docs = [draft, q],
    attachment = { kind: 'draft', target: 'SAV-2', source: draft.ref };
  const attached = Supply.replay([...events, attachment].map(event), [], docs);
  assert.ok(attached.sources.has(q.ref) && attached.sources.has(draft.ref));
  assert.equal(attached.maintenance.jobs.get('SAV-2').draft, 'DEP-01');
  assert.throws(
    () => Service.proposal(attached.maintenance, 'SAV-2', docs, 'DEP-02', date),
    /déjà/,
  );
  const book = SalesBook.replay(instance.exports, docs, [
    { op: 'invoice', ref: 'F1', date, quote: draft.ref, party: 'CLI-1', first: date, count: 1 },
  ]);
  const paper = book.papers.get('F1');
  assert.equal(paper.ht, 17200n);
  assert.equal(paper.gross, 20640n);
  assert.equal(paper.rows[0].q, '2');
  assert.equal(paper.rows[1].q, '1');
  assert.equal(JSON.stringify(q), before);
});
test('MSA-001, MSA-002 · deux réceptions, un seul rapport et un paraphe de test', () => {
  const incoming = report('SAV-1#1', '2026-01-01');
  const state = replay(contract, incoming, { ...incoming });
  assert.equal(state.reports.size, 1);
  assert.equal(state.jobs.get(incoming.job).report.data.mark, 'ESSAI-A');
  assert.equal(Service.margin(state, get(state)).cost, 11000n);
  assert.throws(
    () => replay(contract, incoming, { ...incoming, note: 'Autre version' }),
    /différente/,
  );
  assert.throws(
    () =>
      replay(contract, incoming, { kind: 'plan', job: incoming.job, when: date, agent: 'Test' }),
    /terminée/,
  );
});
test('SAV · rejeter les références absentes et les événements altérés', () => {
  for (const patch of [
    { fee: 2 },
    { fee: '-1' },
    { frequency: '__proto__' },
    { other: true },
    { start: '2026-02-29' },
    { client: 'Autre client' },
  ])
    assert.throws(() => replay({ ...contract, ...patch }));
  const r = report('SAV-1#1', '2026-01-01');
  for (const patch of [
    { hours: '-1' },
    { qty: '1,5' },
    { done: '2026-12-31' },
    { job: 'inconnu' },
    { note: '' },
    { mark: 'a'.repeat(33) },
  ])
    assert.throws(() => replay(contract, { ...r, ...patch }));
});
