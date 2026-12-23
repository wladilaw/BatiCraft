// Exécuter avec node --test tests/assemblies.mjs après compilation du pont.
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { test } from 'node:test';
import { runInNewContext } from 'node:vm';
const load = (name, encoding = 'utf8') =>
  readFile(new URL('../' + name, import.meta.url), encoding);
const { instance } = await WebAssembly.instantiate(await load('target/bridge.wasm', null), {});
const [app, ...scripts] = await Promise.all(
  ['app', 'ledger', 'supply', 'assemblies'].map((f) => load('ui/' + f + '.js')),
);
const helpers = [
  app.match(/^const units = .*$/m)[0],
  app.match(/^const vat = .*$/m)[0],
  app.match(/function scaled\([^]*?\n\}/)[0],
];
const asm = runInNewContext([...helpers, ...scripts, 'Assemblies'].join('\n'), {
  wasm: instance.exports,
});
const work = (code, parts, overrides = {}) => ({
  ...asm.fresh(),
  code,
  name: 'Ouvrage ' + code,
  parts,
  ...overrides,
});
const part = (kind, values) => ({ ...asm.component(kind), ...values });
const books = (...works) => new Map(works.map((w) => [w.code, w]));
const result = (w, catalog = new Map()) => asm.evaluate(books(w), catalog).get(w.code);
const panels = () =>
  work(
    'PAN',
    [
      part('supply', { name: 'Panneaux', qty: '2', cost: '25', rate: '10' }),
      part('labour', { qty: '3', cost: '30', rate: '40' }),
    ],
    { rate: '20' },
  );
test('BIB-003, BIB-007 · deux panneaux, trois heures, deux modes de vente distincts', () => {
  const w = panels();
  const r = result(w);
  assert.equal(r.direct, 14000n);
  assert.equal(r.global, 16800n);
  assert.equal(r.parts, 18100n);
  assert.equal(r.sale, 16800n);
  const a = asm.quote(w, r, '1,2');
  assert.equal(a.row.supplies, '50,00');
  assert.equal(a.row.labour, '90,00');
  assert.equal(a.total, 20160n);
  w.mode = 'parts';
  w.fees = '10';
  assert.equal(result(w).sale, 19100n);
  assert.equal(result(w).global, 18000n);
  w.price = '199,99';
  assert.equal(result(w).sale, 19999n);
  assert.equal(a.row.price, '168,00');
});
test('BIB-004, PRX-007 · prix fixe de la fourniture et tarif de pose variable', () => {
  const catalog = books({ code: 'ROB', unit: 'u', price: '2400', kind: 'material' });
  const w = work(
    'ROBP',
    [
      part('item', { source: 'ROB', unit: 'u', fixed: '46' }),
      part('pose', { qty: '15', cost: '40', rate: '25' }),
    ],
    { mode: 'parts' },
  );
  const r = result(w, catalog);
  assert.equal(r.direct, 3400n);
  const first = asm.quote(w, r, '4');
  assert.equal(first.hours, 1000n);
  assert.equal(first.total, 23400n);
  catalog.get('ROB').price = '2800';
  w.parts[1].cost = '48';
  const after = result(w, catalog);
  assert.equal(after.details[0].sale, 4600n);
  assert.equal(after.details[1].sale, 1500n);
  assert.equal(asm.quote(w, after, '4').total, 24400n);
  assert.equal(first.row.supplies, '24,00');
  assert.equal(first.row.labour, '10,00');
});
test('BIB-006 · sous-ouvrage imbriqué, export puis reprise au tarif courant', () => {
  const catalog = books({ code: 'A', unit: 'u', price: '800', kind: 'material' });
  const child = work('ENFANT', [part('item', { source: 'A', unit: 'u', qty: '3' })]);
  const parent = work('PARENT', [part('work', { source: 'ENFANT', unit: 'u', qty: '2' })]);
  const before = books(parent, child);
  const text = asm.exportText(before);
  assert.equal(asm.evaluate(before, catalog).get('PARENT').direct, 4800n);
  catalog.get('A').price = '900';
  const after = asm.importText(text, catalog);
  assert.equal(asm.evaluate(after, catalog).get('PARENT').direct, 5400n);
  assert.throws(() => asm.importText(text, new Map()), /introuvable/);
  catalog.get('A').unit = 'm²';
  assert.throws(() => asm.importText(text, catalog), /unité/);
});
test('PRX-006 · répartition explicite des frais, arrondi sans perte et rejet du reliquat', () => {
  const p = part('share', { cost: '60', materials: '25', labour: '75' });
  const w = work('FRAIS', [p]);
  assert.equal(result(w).labour, 4500n);
  assert.equal(result(w).supplies, 1500n);
  p.cost = '0,01';
  assert.equal(result(w).direct, 1n);
  assert.equal(result(w).labour, 1n);
  p.materials = '24,99';
  assert.throws(() => result(w), /100 %/);
});
test('Bibliothèque · cycles, doublons, champs imprévus et montants hors limite', () => {
  const sub = (source) => part('work', { source, unit: 'u' });
  const a = work('A', [sub('B')]),
    b = work('B', [sub('A')]);
  const bad = asm.exportText(books(a, b));
  assert.throws(() => asm.importText(bad, new Map()), /Boucle/);
  const data = JSON.parse(bad);
  data.works[0] = data.works[1];
  assert.throws(() => asm.importText(JSON.stringify(data), new Map()), /double/);
  assert.throws(() => result({ ...panels(), hidden: true }), /Structure/);
  const w = panels();
  w.parts[0].qty = '9007199254740,991';
  assert.throws(() => result(w), /limite|prix|montant/);
  assert.throws(() => asm.quote(panels(), result(panels()), '0'), /quantité/);
});
test('Métré · les quantités restent relatives au sous-ouvrage', () => {
  const panel = panels();
  const wall = work('MUR', [part('work', { source: 'PAN', qty: '2.5', unit: 'u' })]);
  const rows = asm.measure('MUR', books(panel, wall), new Map());
  assert.deepEqual(JSON.parse(JSON.stringify(rows)), [
    { name: 'Ouvrage PAN', unit: 'u', qty: '2,5', parent: -1 },
    { name: 'Panneaux', unit: 'u', qty: '2', parent: 0 },
    { name: 'Main-d’œuvre', unit: 'h', qty: '3', parent: 0 },
  ]);
});
