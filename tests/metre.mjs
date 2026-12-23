import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { test } from 'node:test';
import { runInNewContext } from 'node:vm';
const source = await readFile(new URL('../ui/metre.js', import.meta.url), 'utf8');
const errors = [];
const Metre = runInNewContext(source + '\nMetre', { tell: (s) => errors.push(s) });
const { calculate, expression, quantity, valid, relocate } = Metre;
const row = (q, sheet, parts = []) => ({ q, metre: { sheet, parts } });
const group = (metre, ...rows) => ({ metre, rows });
const quantities = (doc) => Array.from(calculate(doc).rows, (r) => r.result.q);

test('MET-001 · portée du devis, de la tranche, de la ligne et recalcul des descendants', () => {
  const q = {
    metre: 'Hauteur = 3',
    groups: [
      group(
        'Longueur = 4',
        row('12', 'Longueur × Hauteur'),
        row('6', 'Longueur = 2\nLongueur × Hauteur'),
      ),
      group('Longueur = 8', row('24', 'longueur × hauteur')),
    ],
  };
  assert.equal(valid(q), true);
  assert.deepEqual(quantities(q), ['12', '6', '24']);
  const result = calculate(q);
  assert.deepEqual(Array.from(result.general.vars.keys()), ['hauteur']);
  assert.deepEqual(Array.from(result.groups[0].vars.keys()), ['hauteur', 'longueur']);
  assert.notEqual(
    result.groups[0].vars.get('longueur').value,
    result.groups[1].vars.get('longueur').value,
  );
  const moved = relocate(q, q.groups[0].rows[0], 1);
  assert.equal(moved.q, '24');
  assert.equal(q.groups[0].rows[0].q, '12');
  q.metre = 'Hauteur = 4';
  assert.deepEqual(quantities(q), ['16', '8', '32']);
  assert.equal(valid(q), false);
  q.groups[1].metre = '';
  assert.throws(() => calculate(q), /Tranche 2.*inconnue/);
  assert.equal(relocate(q, q.groups[0].rows[0], 1), null);
  assert.match(errors.at(-1), /Déplacement impossible/);
});

test('MET-002 · deux copies indépendantes avec ajouts et déductions', () => {
  const template = row('13', "'Pignon\nLargeur = 5\nH = 3\nH × Largeur\n-2");
  const second = structuredClone(template);
  second.metre.sheet = second.metre.sheet.replace('-2', '-4');
  second.q = '11';
  const q = { groups: [group('', template, second, { q: '0,2' })] };
  assert.equal(valid(q), true);
  assert.deepEqual(quantities(q), ['13', '11']);
  const pos = calculate(q).rows[1].result;
  assert.equal(quantity(pos.added), '15');
  assert.equal(quantity(pos.removed), '4');
});

test('MET-003 · priorité, pourcentage, calcul en degrés et arrondis au millième', () => {
  for (const [s, want] of [
    ['2 + 3 × 4', '14'],
    ['(2 + 3) * 4', '20'],
    ['Arrondi(Rac(2), 2)', '1,41'],
    ['Arrondi(1,245 ; 2)', '1,25'],
    ['2^(3 + 1)', '16'],
    ['2^3^2', '512'],
    ['2^4.1', '17,148'],
    ['3 / (2 + 4 × 2)', '0,3'],
    ['100 × 5.5%', '5,5'],
    ['Sin(30)', '0,5'],
    ['Cos(30)', '0,866'],
    ['Tan(30)', '0,577'],
    ['0,1 + 0,2', '0,3'],
    ['1/3*3', '1'],
    ['1,9995', '2'],
    ['1-(-3)^2+12', '4'],
    ['arrondi(1/3;3)', '0,333'],
  ])
    assert.equal(quantity(expression(s)), want, s);
  for (const bad of [
    '',
    '1 / 0',
    'Rac(-1)',
    'Tan(90)',
    '(2',
    '2+',
    '123 4',
    '4€',
    'new(1)',
    'x.y',
    'sin()',
    'arrondi(2;1,5)',
    '1,2.4',
    '-1% + 0',
    '?',
    '2^99999',
    '10^30',
    '0,0004',
    '1'.repeat(520),
  ]) {
    assert.throws(() => quantity(expression(bad)), undefined, bad);
  }
});

test('MET-004 · deux composantes et une sous-composante héritent de l’ouvrage', () => {
  const part = (name, formula, parent = -1) => ({ name, formula, parent, unit: 'u' });
  const item = row('12', 'Hauteur = 3\nHauteur × 4', [
    part('Fournitures', 'Parent * 2'),
    part('Main-d’œuvre', 'Hauteur + 1'),
    part('Fixations', 'Parent * 3 + Ouvrage', 0),
  ]);
  const q = { groups: [{ rows: [item] }] };
  const parts = () => Array.from(calculate(q).rows[0].result.parts, (x) => x.q);
  assert.equal(valid(q), true);
  assert.deepEqual(parts(), ['24', '4', '84']);
  item.metre.sheet = 'Hauteur = 5\nHauteur × 4';
  assert.deepEqual(parts(), ['40', '6', '140']);
  assert.deepEqual(quantities(q), ['20']);
  item.q = '20';
  assert.equal(valid(q), true);
  item.metre.parts[0].parent = 2;
  assert.equal(valid(q), false);
});

test('Import · accepter les devis sans métrés et rejeter les valeurs incohérentes', () => {
  assert.equal(valid({ groups: [{ rows: [{ q: '4,00' }] }] }), true);
  for (const broken of [
    { metre: null, groups: [] },
    { groups: [{ metre: 42, rows: [] }] },
    { groups: [{ rows: [{ q: '12', metre: { sheet: '12', parts: [], subtotal: '12' } }] }] },
    { groups: [group('Hauteur=2\nHAUTEUR=3')] },
    { groups: [group('10+3')] },
    { groups: [group('', row('3', '2'))] },
    { groups: [group('', row('1', 'Parent'))] },
    { groups: [group('', row('1', '5-5'))] },
    {
      groups: [group('', row('1', '1', [{ unit: 'm', name: 'Panneau', formula: '1', parent: 0 }]))],
    },
  ])
    assert.equal(valid(broken), false);
});
