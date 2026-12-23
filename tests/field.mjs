// Exécuter avec node --test tests/field.mjs après compilation du pont.
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { test } from 'node:test';
import { runInNewContext } from 'node:vm';
const load = (path, encoding = 'utf8') =>
  readFile(new URL('../' + path, import.meta.url), encoding);
const { instance } = await WebAssembly.instantiate(await load('target/bridge.wasm', null), {});
const [app, ...scripts] = await Promise.all(
  ['app', 'ledger', 'supply', 'field'].map((f) => load('ui/' + f + '.js')),
);
const { Supply, Field } = runInNewContext(
  [
    app.slice(app.indexOf('const esc ='), app.indexOf('function btn(')),
    app.slice(app.indexOf('const dateText ='), app.indexOf('function scaled(')),
    app.match(/function monetary\([^]*?\n\}/)[0],
    ...scripts,
    '({Supply,Field})',
  ].join('\n'),
  { wasm: instance.exports },
);
const date = '2026-03-05',
  photo =
    'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=';
const site = {
  ref: 'D1',
  status: 'active',
  budget: '58907',
  sold: '67400',
  expenses: [{ label: 'Panneaux confidentiels', date, qty: '2000', price: '3225' }],
};
const task = {
  ref: 'D1',
  id: 'EX-01',
  person: 'Persona',
  task: 'Préparer les murs',
  date,
  time: '14:30',
  minutes: 90,
  rate: '3900',
  done: false,
};
const entry = {
  op: 'field',
  source: site.ref,
  task: task.id,
  date,
  ref: 'NOTE-1',
  content: 'Avant <travaux>',
  audience: 'team',
  photo,
};
const personal = {
  ...entry,
  ref: 'NOTE-2',
  audience: 'office',
  content: 'Accord interne',
  photo: '',
};
const slots = [task, { ...task, id: 'EX-02', ref: 'D2', task: 'Autre chantier' }];
const charges = [{ date, note: 'Transport', amount: 4621n }];
const replay = (rows) => Supply.replay(rows, [site], [site], 0, undefined, slots);
const model = (role) =>
  Field.project('Chantier Démo', site, slots, replay([entry, personal]).fieldNotes, charges, role);
test('MOB-004 · photo sur la tâche, séparation des visibilités et rattachement au chantier', () => {
  const team = model('team'),
    office = model('office');
  assert.equal(office.tasks[0].notes.length, 2);
  assert.equal(team.tasks[0].notes.length, 1);
  assert.equal(team.tasks[0].notes[0].photo, photo);
  assert.equal(team.tasks.length, 1);
  assert.throws(() => replay([{ ...entry, task: 'EX-02' }]), /tâche/);
  assert.throws(() => replay([{ ...entry, photo: 'https://example.invalid/photo.png' }]), /PNG/);
  assert.throws(() => replay([{ ...entry, audience: 'other' }]), /note/);
});
test('FOL-001 · la copie figée reste lisible et ne reprend aucune donnée du bureau', () => {
  const office = model('office'),
    copy = Field.teamCopy(office);
  office.tasks[0].name = 'Modification externe';
  office.tasks[0].notes[1].content = 'Note modifiée';
  assert.equal(copy.tasks[0].name, 'Préparer les murs');
  assert.equal(copy.tasks[0].notes[0].content, 'Avant <travaux>');
  assert.equal(JSON.stringify(copy), JSON.stringify(model('team')));
  const html = Field.snapshotHtml(model('office'), date);
  assert.ok(html.includes('Avant &lt;travaux&gt;'));
  assert.ok(html.includes(photo));
  assert.doesNotMatch(
    html,
    /Panneaux|Accord interne|Transport|Persona|EX-01|3900|58907|67400|<script|<button|https?:/,
  );
});
test('FOL-002 · la recherche de coûts, commentaires internes ou noms ne traverse pas les rôles', () => {
  const team = model('team'),
    office = model('office');
  assert.equal(Field.search(team, 'preparer').tasks.length, 1);
  assert.equal(Field.search(team, 'interne').tasks.length, 0);
  assert.equal(Field.search(team, 'Persona').tasks.length, 0);
  assert.equal(Field.search(team, 'Transport').tasks.length, 0);
  assert.equal(Field.search(office, 'interne').tasks.length, 1);
  assert.equal(Field.search(office, '64,50').costs.length, 1);
  assert.equal(Field.search(office, 'Transport').costs.length, 1);
  assert.ok(!Object.hasOwn(Field.search(team, '64,50'), 'costs'));
  assert.doesNotMatch(
    JSON.stringify(team),
    /budget|sold|rate|minutes|private|person|amount|price|charges|billing|expenses|source|id|ref/,
  );
});
test('MOB-004 · vérifier dimensions, en-tête et taille avant décodage', () => {
  const bytes = Uint8Array.from(Buffer.from(photo.split(',')[1], 'base64')).buffer;
  assert.equal(Field.dimensions(bytes).w, 1);
  assert.throws(() => Field.dimensions(new ArrayBuffer(33)), /valide/);
  assert.throws(() => Field.dimensions(new ArrayBuffer(120 * 1024 + 1)), /120/);
  new DataView(bytes).setUint32(16, 8192);
  assert.throws(() => Field.dimensions(bytes), /pixels/);
});
