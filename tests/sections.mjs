import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { test } from 'node:test';
import { runInNewContext } from 'node:vm';
const read = (path, encoding = 'utf8') =>
  readFile(new URL('../' + path, import.meta.url), encoding);
const { instance } = await WebAssembly.instantiate(await read('target/bridge.wasm', null), {});
const app = await read('ui/app.js');
const { Sections, Metre } = runInNewContext(
  [
    app.match(/^function scaled\([^)]*\)\s*\{[\s\S]*?^\}/m)[0],
    await read('ui/metre.js'),
    await read('ui/sections.js'),
    '({Sections,Metre})',
  ].join('\n'),
  { wasm: instance.exports, France: { tax: (_q, r) => r.tax } },
);
const { tree, transform } = Sections;
const line = (price, extras = {}) => ({
  q: '1',
  disc: '0',
  tax: '20',
  price: String(price),
  option: false,
  ...extras,
});
const lot = (name, path, price) => ({ name, path, option: false, rows: [line(price)] });
const find = (nodes, name) => nodes.find((n) => n.name === name);
const change = (groups, name, op, args = {}) => {
  const { nodes } = tree({ groups });
  return transform(groups, nodes, find(nodes, name).id, op, args).groups;
};
const labels = (groups) => Array.from(groups, (g) => [...(g.path || []), g.name].join('/'));

test('DEV-003 · déplacer les deux lots d’une phase, recalculer deux tranches et conserver le TTC', () => {
  const groups = [
    lot('Dépose', ['Étage'], 10),
    lot('Plaques', ['Étage', 'Cloisons'], 15),
    lot('Pose', ['Étage', 'Cloisons'], 25),
    lot('Plomberie', ['RDC'], 50),
  ];
  groups[1].metre = 'Largeur = 1';
  groups[1].rows[0].metre = { sheet: 'Largeur', parts: [] };
  const before = tree({ groups });
  assert.equal(find(before.nodes, 'Étage').net, 5000n);
  assert.equal(find(before.nodes, 'RDC').net, 5000n);
  const moved = change(groups, 'Cloisons', 'move', {
    destination: find(before.nodes, 'RDC').id,
    placement: 'inside',
  });
  assert.deepEqual(labels(moved), [
    'Étage/Dépose',
    'RDC/Plomberie',
    'RDC/Cloisons/Plaques',
    'RDC/Cloisons/Pose',
  ]);
  assert.equal(Metre.valid({ groups: moved }), true);
  const after = tree({ groups: moved });
  assert.equal(find(after.nodes, 'Étage').net, 1000n);
  assert.equal(find(after.nodes, 'RDC').net, 9000n);
  assert.equal(before.root.net, 10000n);
  assert.equal(after.root.net, before.root.net);
  assert.equal(after.ttc, 12000n);
  assert.equal(after.ttc, before.ttc);
  assert.equal(groups[1].path[0], 'Étage');
  assert.throws(
    () =>
      change(groups, 'Cloisons', 'move', {
        destination: find(before.nodes, 'Plaques').id,
        placement: 'after',
      }),
    /extérieure/,
  );
});

test('DEV-013 · retirer le titre entre deux postes sans perdre ni déplacer les lignes', () => {
  const groups = [
    lot('Avant', ['Pièce'], 20),
    lot('Électricité', ['Pièce', 'Technique'], 45),
    lot('Après', ['Pièce'], 35),
  ];
  const next = change(groups, 'Technique', 'unwrap');
  assert.deepEqual(labels(next), ['Pièce/Avant', 'Pièce/Électricité', 'Pièce/Après']);
  assert.equal(next[1].rows, groups[1].rows);
  assert.equal(tree({ groups: next }).ttc, tree({ groups }).ttc);
  assert.equal(groups[1].path.length, 2);
  const outer = change(next, 'Pièce', 'unwrap');
  assert.deepEqual(labels(outer), ['Avant', 'Électricité', 'Après']);
  assert.equal(Object.hasOwn(outer[0], 'path'), false);
});

test('DEV-014 · retirer deux sous-tranches de 30 et 50 une seule fois, conserver la proposition initiale', () => {
  const groups = [
    lot('Laine', ['Combles', 'Isolation'], 30),
    lot('Trappe', ['Combles', 'Accès'], 50),
    lot('Divers', [], 20),
  ];
  const backup = JSON.stringify(groups);
  const remaining = change(groups, 'Combles', 'delete');
  assert.deepEqual(labels(remaining), ['Divers']);
  assert.equal(tree({ groups }).root.net - tree({ groups: remaining }).root.net, 8000n);
  assert.equal(JSON.stringify(groups), backup);
  assert.equal(tree({ groups: JSON.parse(backup) }).root.net, 10000n);
  const empty = change(remaining, 'Divers', 'delete');
  assert.equal(empty.length, 1);
  assert.equal(empty[0].rows.length, 0);
  assert.equal(tree({ groups: empty }).root.net, 0n);
});

test('DEV-016 · remise substituée dans les sous-tranches sans toucher au lot voisin ni additionner les options', () => {
  const groups = [
    lot('Évier', ['Cuisine'], 100),
    lot('Pose', ['Cuisine', 'Travaux'], 50),
    lot('Sol', ['Entrée'], 80),
  ];
  groups[0].rows[0].disc = '5';
  groups[0].rows.push(line(10, { option: true }));
  groups[1].rows.push(line(10, { hidden: true }));
  const next = change(groups, 'Cuisine', 'discount', { rate: '12,5' });
  const result = tree({ groups: next });
  assert.equal(find(result.nodes, 'Cuisine').net, 14000n);
  assert.equal(result.root.net, 22000n);
  assert.equal(result.root.optional, 875n);
  assert.equal(result.ttc, 26400n);
  assert.equal(next[2], groups[2]);
  assert.equal(next[0].rows[0].disc, '12,50');
  assert.equal(groups[0].rows[0].disc, '5');
  for (const rate of ['-2', '0,001', '100,01', ''])
    assert.throws(() => change(groups, 'Cuisine', 'discount', { rate }), /remise/);
});

test('Hiérarchie · sélection de titres contigus, déplacement avant un voisin et profondeur maximum', () => {
  const groups = [lot('A', [], 1), lot('B', [], 2), lot('C', [], 3)];
  const wrap = change(groups, 'A', 'wrap', { until: 2, name: 'Gros œuvre' });
  assert.deepEqual(labels(wrap), ['Gros œuvre/A', 'Gros œuvre/B', 'C']);
  const renamed = change(wrap, 'Gros œuvre', 'rename', { name: 'Zone' });
  const ordered = change(renamed, 'C', 'move', {
    destination: find(tree({ groups: renamed }).nodes, 'A').id,
    placement: 'before',
  });
  assert.deepEqual(labels(ordered), ['Zone/C', 'Zone/A', 'Zone/B']);
  const deep = [lot('Z', ['A', 'B', 'C', 'D', 'E'], 1)];
  assert.throws(() => change(deep, 'A', 'wrap', { name: 'F' }), /maximum/);
  assert.throws(() => change(groups, 'A', 'wrap', { name: '   ' }), /Nommez/);
  assert.throws(() => tree({ groups: [lot('X', [' Y'], 1)] }), /titres/);
});
