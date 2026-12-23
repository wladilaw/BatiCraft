// Après compilation du pont, exécuter avec node --test tests/planning.mjs.
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { test } from 'node:test';
import { runInNewContext } from 'node:vm';

const load = (name) => readFile(new URL('../ui/' + name + '.js', import.meta.url), 'utf8');
const { instance } = await WebAssembly.instantiate(
  await readFile(new URL('../target/bridge.wasm', import.meta.url)),
  {},
);
const planning = runInNewContext(
  [await load('ledger'), await load('planning'), 'Planning'].join('\n'),
  { wasm: instance.exports },
);
const { week, totals, validate, visible, replace } = planning;
const sites = ['D1', 'D2'].map((ref) => ({ ref, status: 'active' }));
const shift = (id = 'A', overrides = {}) => ({
  id,
  ref: 'D1',
  date: '2026-03-23',
  person: 'Léa D.',
  task: 'Préparation',
  time: '08:00',
  minutes: 420,
  rate: '2000',
  done: false,
  ...overrides,
});
const sample = shift();

test('CHA-002 · deux journées de sept heures et pointage sans double compte', () => {
  const ops = { sites, slots: [sample, shift('B', { date: '2026-03-24' })] };
  validate(ops.slots, sites);
  const total = (slots) => totals(slots, sample.date).week;
  assert.equal(total(ops.slots).minutes, 840);
  assert.equal(total(ops.slots).done, 0);
  assert.equal(total(ops.slots).cost, 0n);
  const once = replace(ops, { ...sample, done: true }, sample.id);
  const twice = replace(once, { ...sample, done: true }, sample.id);
  assert.equal(twice.slots.length, 2);
  assert.equal(total(twice.slots).minutes, 840);
  assert.equal(total(twice.slots).done, 420);
  assert.equal(total(twice.slots).cost, 14000n);
  assert.equal(total(ops.slots).done, 0);
  const adjusted = replace(twice, { ...sample, minutes: 30, rate: '101', done: true }, sample.id);
  assert.equal(total(adjusted.slots).cost, 51n);
  assert.equal(total(replace(adjusted, null, sample.id).slots).cost, 0n);
});

test('CHA-008 · réconcilier cinq journées avec les deux mois traversés', () => {
  const days = week('2026-03-31');
  assert.equal(days[0], '2026-03-30');
  assert.equal(days[6], '2026-04-05');
  const list = days.slice(0, 5).map((date) => shift(date, { date, done: true }));
  validate(list, sites);
  const march = totals(list, '2026-03-31');
  const april = totals(list, '2026-04-05');
  assert.equal(march.week.done, 35 * 60);
  assert.equal(march.week.done, april.week.done);
  assert.equal(march.month.done, 14 * 60);
  assert.equal(april.month.done, 21 * 60);
  assert.equal(march.month.cost + april.month.cost, march.week.cost);
  assert.equal(march.week.cost, 70000n);
});

test('MOB-001 · déplacer, puis filtrer par chantier et salarié de part et d’autre du dimanche', () => {
  const last = { ...sample, date: '2026-03-29' };
  const ops = { sites, slots: [last, shift('B', { ref: 'D2', person: 'Alex' })] };
  const next = replace(ops, { ...last, date: '2026-03-30' }, last.id);
  assert.equal(ops.slots[0].date, '2026-03-29');
  for (const rows of [visible(next.slots, 'site', 'D1'), visible(next.slots, 'person', 'léa d.')]) {
    assert.equal(rows.length, 1);
    assert.equal(rows[0].date, '2026-03-30');
    assert.equal(totals(rows, last.date).week.minutes, 0);
    assert.equal(totals(rows, '2026-03-30').week.minutes, 420);
  }
  assert.equal(totals(next.slots, last.date).week.minutes, 420);
  assert.equal(visible(next.slots, 'person', 'alex')[0].ref, 'D2');
});

test('Conflits · refus entre chantiers, même si les noms ont une casse ou des espaces différents', () => {
  const b = shift('B', { ref: 'D2', time: '14:59', person: 'LE\u0301A  D.', done: true });
  assert.throws(() => validate([b, sample], sites), /Conflit.*08:00.*15:00.*14:59/);
  validate([sample, { ...b, time: '15:00' }], sites);
  validate([sample, { ...b, person: 'Autre personne' }], sites);
  const ops = { sites, slots: [sample, { ...b, date: '2026-03-24' }] };
  assert.throws(() => replace(ops, b, b.id), /Conflit/);
  assert.equal(ops.slots[1].date, '2026-03-24');
});

test('Planning · refuser les interventions mal formées avant toute mutation', () => {
  for (const bad of [
    null,
    [],
    0,
    [sample],
    { id: '' },
    { id: 'A B' },
    { id: ['A'] },
    { ref: 'D3' },
    { date: '2026-02-29' },
    { date: '2026-04-31' },
    { date: 123 },
    { time: '24:00' },
    { time: '12:60' },
    { minutes: 0 },
    { minutes: 1.5 },
    { minutes: '30' },
    { minutes: 961 },
    { rate: 2000 },
    { rate: '-1' },
    { rate: '1.00' },
    { rate: '9007199254740992' },
    { done: 1 },
    { person: '  ' },
    { task: '\n' },
    { task: 's'.repeat(141) },
    { secretField: 'x' },
  ]) {
    const row = bad && typeof bad === 'object' && !Array.isArray(bad) ? { ...sample, ...bad } : bad;
    assert.throws(() => validate([row], sites));
  }
  assert.throws(() => validate(null, sites));
  assert.throws(() => validate([sample, sample], sites), /dupliqué/);
  validate([{ ...sample, time: '23:59', minutes: 1, rate: '0' }], sites);
  assert.throws(() => replace({ sites, slots: [sample] }, shift('B'), sample.id), /numéro/);
});

test('Planning · les interventions d’un chantier terminé restent figées', () => {
  const done = { ...sample, done: true };
  const closed = [{ ref: 'D1', status: 'done' }, sites[1]];
  const ops = { sites: closed, slots: [done] };
  validate(ops.slots, closed);
  assert.throws(() => validate([sample], closed), /chantier terminé/);
  assert.throws(() => replace(ops, shift('B')), /chantier en cours/);
  assert.throws(() => replace(ops, null, done.id), /Rouvrez/);
  assert.throws(() => replace(ops, { ...done, ref: 'D2' }, done.id), /Rouvrez/);
});
