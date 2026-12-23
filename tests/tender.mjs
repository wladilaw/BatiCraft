// Exécuter avec node --test tests/tender.mjs après compilation du pont.
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { test } from 'node:test';
import { runInNewContext } from 'node:vm';
const load = (path, encoding = 'utf8') =>
  readFile(new URL('../' + path, import.meta.url), encoding);
const { instance } = await WebAssembly.instantiate(await load('target/bridge.wasm', null), {});
const [app, ...scripts] = await Promise.all(
  ['app', 'ledger', 'supply', 'tender'].map((f) => load('ui/' + f + '.js')),
);
const helpers = [
  app.match(/^const units = .*$/m)[0],
  app.match(/^const vat = .*$/m)[0],
  app.match(/function scaled\([^]*?\n\}/)[0],
  'const items=[];const seedStudy=()=>({});',
  app.match(/const line = \(index[^]*?\n\};/)[0],
  app.match(/^const group = .*$/m)[0],
];
const tender = runInNewContext([...helpers, ...scripts, 'Tender'].join('\n'), {
  wasm: instance.exports,
});

test('DEV-008 · collage depuis un tableur, trois lignes dont un texte et des prix au centime', () => {
  const text = [
    'Lot\tType\tRéférence\tDésignation\tUnité\tQuantité\tPU HT\tTVA',
    'Sols\tPoste\tP-01\tDépose\tm²\t3,125\t10\t10 %',
    '\tTexte\t\tConserver le passage libre.\t\t\t\t',
    '\tPoste\tP-02\tPose\tm2\t1,5\t10,01\t5.50',
  ].join('\r\n');
  const input = tender.parse(text);
  const source = input.rows.filter((r) => r.kind === 'post').map((r) => r.price);
  const priced = tender.evaluate(input, source);
  assert.equal(priced.total, 4627n);
  const [lot] = tender.groups(priced);
  assert.equal(lot.name, 'Sols');
  assert.equal(lot.rows.length, 3);
  assert.equal(lot.rows[0].ref, 'P-01');
  assert.equal(lot.rows[0].tax, '10');
  const note = lot.rows[1];
  assert.ok(tender.isNote(note));
  assert.equal(note.name, 'Conserver le passage libre.');
  assert.equal(note.price, '0');
  assert.equal(tender.isNote({ ...note, price: '1' }), false);
  assert.equal(lot.rows[2].ref, 'P-02');
  assert.equal(lot.rows[2].unit, 'm²');
  assert.equal(lot.rows[2].tax, '5,5');
});
test('AOF-001 · deux postes, ordre et colonnes conservés dans le fichier de retour', () => {
  const source =
    '\uFEFFCode;Qté;PU HT;Désignation;U;Commentaire;Montant HT\n' +
    '0007;2;;"Finition ""mat""; blanc";m²;@résumé;\n' +
    '0012;3;;Enduit;kg;=1+1;';
  const draft = tender.parse(source);
  const filled = tender.evaluate(draft, ['10,15', '4.90']);
  const csv = tender.response(filled);
  assert.ok(csv.includes('"\'@résumé"'));
  assert.ok(csv.includes('"\'=1+1"'));
  const result = tender.parse(csv);
  assert.equal(result.header.join(';'), 'Code;Qté;PU HT;Désignation;U;Commentaire;Montant HT');
  assert.equal(result.rows[0].name, 'Finition "mat"; blanc');
  assert.equal(result.rows[0].ref, '0007');
  assert.equal(result.rows[0].price, '10,15');
  assert.equal(result.rows[0].data[6], '20,30');
  assert.equal(result.rows[1].ref, '0012');
  assert.equal(result.rows[1].price, '4,90');
  assert.equal(result.rows[1].data[6], '14,70');
  assert.equal(filled.total, 3500n);
});
test('Métré CSV générique · deux lots, unités et quantités sans conversion implicite', () => {
  const parsed = tender.parse(
    'Type;Désignation;U;Qté\nLot;Façade;;\nPoste;Enduit;m2;41,753\nLot;Toiture;;\nPoste;Gouttière;ml;4,2',
  );
  assert.throws(() => tender.evaluate(parsed, ['', '']), /Prix HT/);
  const zero = tender.evaluate(parsed, ['', ''], true);
  const [a, b] = tender.groups(zero);
  assert.equal(a.name, 'Façade');
  assert.equal(a.rows[0].unit, 'm²');
  assert.equal(a.rows[0].q, '41,753');
  assert.equal(b.name, 'Toiture');
  assert.equal(b.rows[0].unit, 'ml');
  assert.equal(b.rows[0].q, '4,2');
  const csv = tender.response(tender.evaluate(parsed, ['1', '2']));
  assert.equal(tender.parse(csv).rows[3].data[5], '8,40');
});
test('Rejet des colonnes ambiguës et lignes invalides avant toute modification', () => {
  assert.throws(() => tender.parse('Désignation;Qté;U;Unité\nPose;1;u;u'), /deux fois/);
  assert.throws(() => tender.parse('Désignation;Qté;U\nPose;1,1111;u'), /Ligne 2/);
  assert.throws(() => tender.parse('Désignation;Qté;U\nPose;1;palette'), /Unité/);
  assert.throws(() => tender.parse('Désignation;Qté;U\n"Pose;1;u'), /Guillemet/);
  assert.throws(() => tender.parse('Type;Désignation;Qté;U\nTexte;Pose;1;u'), /Laissez/);
  assert.throws(() => tender.parse('Désignation;Qté;U;PU HT\nPose;1;u;=75+2'), /Prix HT/);
  assert.throws(() => tender.parse('Désignation;Qté;U\nPose;1;u;inconnu'), /colonnes/);
  assert.throws(() => tender.parse('Désignation;Qté;U\nPose;\u0000;u'), /UTF-8/);
});
