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

const { weekReport, confirmWeek, payrollCsv } = planning;
const monday = '2026-03-23';
const friday = '2026-03-27';

test('AVA-005 · huit heures ventilées par tâche et salarié, avec filtres par chantier', () => {
  const slots = [
    shift('A', { minutes: 180, done: true }),
    shift('B', { time: '11:00', minutes: 300, task: 'Enduit', person: 'LÉA  D.', done: true }),
    shift('C', { time: '16:00', minutes: 30, ref: 'D2', done: true }),
    shift('D', { time: '16:30', minutes: 30, ref: 'D2', done: false }),
  ];
  validate(slots, sites);
  const scope = weekReport(visible(slots, 'site', 'D1'), monday, friday);
  assert.equal(scope.people.size, 1);
  const worker = scope.people.get('léa d.');
  assert.equal(worker.done, 480);
  assert.equal(worker.cost, 16000n);
  assert.equal(worker.days.size, 1);
  assert.deepEqual(
    Array.from(worker.tasks.values(), (t) => [t.task, t.done, t.cost]),
    [
      ['Préparation', 180, 6000n],
      ['Enduit', 300, 10000n],
    ],
  );
  const full = weekReport(slots, monday, friday);
  assert.equal(full.people.get('léa d.').tasks.size, 3);
  assert.equal(full.total.minutes, 540);
  assert.equal(full.total.done, 510);
  assert.equal(full.total.cost, totals(slots, monday).week.cost);
});

test('CHA-006 · deux jours, un panier, aucune valorisation automatique du panier', () => {
  const slots = [sample, shift('B', { date: '2026-03-24', meal: true })];
  validate(slots, sites);
  assert.equal(weekReport(slots, monday, friday).total.meals, 0);
  const next = confirmWeek({ sites, slots }, monday, friday, ['A', 'B']);
  const worker = weekReport(next.slots, monday, friday).people.get('léa d.');
  assert.equal(worker.days.size, 2);
  assert.equal(worker.meals, 1);
  assert.equal(worker.done, 840);
  assert.equal(worker.cost, 28000n);
  assert.equal(slots[0].done, false);
  assert.equal(slots[1].done, false);
  for (const meal of [0, 1, null, 'oui', undefined, []])
    assert.throws(() => validate([{ ...sample, meal }], sites));
  validate([{ ...sample, meal: false }], sites);
  assert.throws(() => validate([{ ...sample, meal: true, extras: 1 }], sites));
  const undone = replace(next, slots[1], 'B');
  assert.equal(weekReport(undone.slots, monday, friday).total.meals, 0);
});

test('MOB-002 · fichier de la semaine rapproché pour deux salariés, hors prévisions et hors période', () => {
  const slots = [
    shift('A', { person: 'Anne', meal: true }),
    shift('B', { person: 'Bob', minutes: 240, ref: 'D2', task: '=1+2;"Test"' }),
    shift('C', { date: '2026-03-24', person: 'Bob', minutes: 120, done: true }),
    shift('D', { date: '2026-03-25', person: 'Anne' }),
    shift('E', { date: '2026-03-30', person: 'Anne', done: true }),
  ];
  const next = confirmWeek({ sites, slots }, monday, friday, ['A', 'B']);
  const report = weekReport(next.slots, monday, friday);
  assert.equal(report.people.get('anne').done, 420);
  assert.equal(report.people.get('bob').done, 360);
  assert.equal(report.total.done, 780);
  assert.equal(report.confirmed.length, 3);
  const rows = payrollCsv(report, friday).trimEnd().split('\r\n');
  assert.ok(rows[0].startsWith('\ufeff"Semaine du"'));
  assert.equal(rows.length, 4);
  assert.match(rows[1], /"A";"Anne";"D1".*;"420";"1"$/);
  assert.match(rows[2], /"B";"Bob";"D2";"'=1\+2;""Test""".*;"240";"0"$/);
  assert.match(rows[3], /"C";"Bob";"D1".*;"120";"0"$/);
  const person = weekReport(visible(next.slots, 'person', 'anne'), monday, friday);
  assert.doesNotMatch(payrollCsv(person, friday), /Bob/);
  assert.throws(() => payrollCsv(report, monday), /futur/);
  assert.throws(() => payrollCsv(weekReport([sample], monday, friday), friday), /aucune/);
});

test('Validation groupée · rejeter tout le lot si une ligne est indisponible', () => {
  const slots = [
    sample,
    shift('B', { person: 'Bob', ref: 'D2' }),
    shift('C', { date: '2026-03-24', done: true }),
    shift('D', { date: '2026-03-29' }),
    shift('E', { date: '2026-03-22' }),
  ];
  for (const ids of [[], ['A', 'A'], ['A', 'B'], ['A', 'C'], ['A', 'D'], ['A', 'E'], ['A', '?']]) {
    assert.throws(() => confirmWeek({ sites, slots }, monday, friday, ids, 'site', 'D1'));
    assert.equal(slots[0].done, false);
  }
  assert.throws(() =>
    confirmWeek({ sites: [{ ref: 'D1', status: 'done' }, sites[1]], slots }, monday, friday, ['A']),
  );
  const one = confirmWeek({ sites, slots }, monday, friday, ['A'], 'person', 'léa d.');
  assert.equal(one.slots[0].done, true);
  assert.equal(one.slots[1].done, false);
  assert.equal(one.slots.length, slots.length);
  assert.throws(() => confirmWeek(one, monday, friday, ['A']), /déjà pointée/);
});
