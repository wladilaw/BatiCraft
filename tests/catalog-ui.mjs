// Exécuter avec node --test tests/catalog-ui.mjs après compilation du pont.
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { test } from 'node:test';
import { runInNewContext } from 'node:vm';
const load = (name, encoding = 'utf8') =>
  readFile(new URL('../' + name, import.meta.url), encoding);
const { instance } = await WebAssembly.instantiate(await load('target/bridge.wasm', null), {});
const [app, ...scripts] = await Promise.all(
  ['app', 'ledger', 'supply', 'catalog-ui'].map((f) => load('ui/' + f + '.js')),
);
const helpers = [
  app.match(/^const units = .*$/m)[0],
  app.match(/^const vat = .*$/m)[0],
  app.match(/function scaled\([^]*?\n\}/)[0],
];
const { CatalogUI: cat, Supply } = runInNewContext(
  [...helpers, ...scripts, '({CatalogUI,Supply})'].join('\n'),
  { wasm: instance.exports },
);
const vendor = {
  op: 'vendor',
  code: '0007',
  name: 'Électricité "Sud" ; Associés',
  email: '',
  kind: 'supplier',
  discount: '1250',
  channel: 'manual',
};
const item = {
  op: 'item',
  code: '0042',
  name: 'Câble gainé',
  unit: 'ml',
  family: 'Électricité',
  tax: '5,5',
  packName: 'bobine',
  pack: '12550',
  target: '25000',
  price: '134',
  kind: 'material',
  vendor: '0007',
};
const event = (record, i) => ({ ...record, ref: 'CAT-' + i, date: '2026-03-05' });
const replay = (...records) => Supply.replay(records.map(event), [], []);
const plain = (o) => JSON.parse(JSON.stringify(o));

test('MIG-001 · accents, guillemets, points-virgules, formules et zéros initiaux', () => {
  const vendors = [
    vendor,
    { ...vendor, code: '0002', name: 'Éco énergies' },
    { ...vendor, code: '0003', name: '=1+1' },
    { ...vendor, code: '0004', name: "'@démo" },
  ];
  const csv = cat.exportCsv('vendor', vendors);
  assert.match(csv, /"0007";"Électricité ""Sud"" ; Associés"/);
  assert.match(csv, /"'=1\+1"/);
  const parsed = cat.previewCsv('vendor', csv, replay());
  assert.deepEqual(plain(parsed.map((r) => r.draft)), vendors);
  assert.ok(parsed.every((e) => e.status === 'Création'));
  const current = replay(...vendors);
  assert.ok(cat.previewCsv('vendor', csv, current).every((e) => e.status === 'Identique'));
  assert.equal(
    cat.previewCsv('vendor', csv.replace('12,50', '4,50'), current)[0].status,
    'Mise à jour',
  );
  assert.throws(
    () => cat.previewCsv('vendor', csv.replace('0002', '0007'), current),
    /Ligne 3 .*double/,
  );
  assert.throws(() => cat.previewCsv('vendor', csv.replace('12,50', '100'), current), /remise/);
  assert.throws(
    () => cat.previewCsv('vendor', csv.replace('""Sud""', '"Sud"'), current),
    /Guillemets/,
  );
  assert.equal(current.vendors.size, 4);
});
test('MIG-002 · réimport au centime et au millième, refus des pertes de précision', () => {
  const csv = cat.exportCsv('item', [item]);
  assert.match(csv, /"12,55";"1,34";"0007";"25";"Électricité";"5,5"/);
  assert.deepEqual(plain(cat.previewCsv('item', csv, replay(vendor))[0].draft), item);
  assert.throws(() => cat.previewCsv('item', csv, replay()), /fournisseur/);
  const current = replay(vendor, item);
  assert.throws(() => cat.previewCsv('item', csv.replace('1,34', '1,341'), current), /prix/);
  assert.throws(() => cat.previewCsv('item', csv.replace('ml', 'kg'), current), /Unité/);
  assert.throws(() => cat.previewCsv('item', csv.replace('material', 'service'), current), /type/);
  assert.throws(() => cat.previewCsv('item', csv.replace('12,55', '12,5542'), current), /contenu/);
});
test('BIB-001, BIB-002 · unités propres à chaque nature et suggestion de TVA modifiable', () => {
  const sub = { ...vendor, code: 'ST', kind: 'subcontractor' };
  const service = {
    ...item,
    code: '0043',
    name: 'Tirage',
    vendor: 'ST',
    unit: 'h',
    kind: 'service',
    packName: 'heure',
    pack: '1000',
    target: '0',
    tax: '20',
    family: 'ÉLECTRICITÉ',
  };
  const csv = cat.exportCsv('item', [item, service]);
  const imported = cat.previewCsv('item', csv, replay(vendor, sub));
  const result = replay(vendor, sub, ...imported.map((r) => r.draft));
  assert.equal(result.items.get('0042').unit, 'ml');
  assert.equal(result.items.get('0043').unit, 'h');
  assert.equal(result.items.get('0043').tax, '20');
  assert.deepEqual(plain([...cat.familyDefaults(result.log)]), [
    ['électricité', ['Électricité', '5,5']],
  ]);
  assert.throws(
    () => cat.previewCsv('item', csv.replace('"ST"', '"0007"'), result),
    /sous-traitant/,
  );
});
test('BIB-005, BIB-009 · trois cartons de douze ou vingt boîtes de dix en stock', () => {
  for (const [boxes, units] of [
    [3, 12],
    [20, 10],
  ]) {
    const quantity = cat.packSize(BigInt(boxes) * 1000n, BigInt(units) * 1000n);
    const price = BigInt(item.price);
    const product = { ...item, unit: 'u', packName: 'carton', pack: String(units * 1000) };
    const row = { code: item.code, site: '', qty: String(quantity), price: item.price };
    const db = replay(
      vendor,
      product,
      { op: 'order', vendor: vendor.code, source: '', note: '', lines: [row] },
      {
        op: 'receive',
        order: 'CAT-2',
        document: 'BL01',
        lines: [{ index: 0, qty: String(quantity), site: '' }],
      },
      { op: 'out', code: item.code, site: '', qty: '5000', note: 'Sortie de cinq pièces' },
    );
    const stock = db.balance(item.code);
    assert.equal(stock.qty, BigInt(boxes * units - 5) * 1000n);
    assert.equal(stock.value, BigInt(boxes * units - 5) * price);
    assert.equal(stock.avg, price);
  }
  assert.throws(() => cat.packSize(500n, 1n), /décimales/);
});
test('EXT-001, EXT-002 · remise, arrondi et choix du dernier prix par fournisseur', () => {
  assert.equal(cat.netPrice(101n, 5000n), 51n);
  const vendorB = { ...vendor, code: 'B', discount: '1000' };
  const cheap = {
    ...item,
    vendor: 'B',
    price: String(cat.netPrice(120n, BigInt(vendorB.discount))),
  };
  const revised = { ...item, price: '124' };
  const db = replay(vendor, item, vendorB, cheap, revised);
  const { history, comparison } = cat.priceLog(db.log, item.code);
  assert.deepEqual(plain(history.map((e) => e.price)), ['124', '108', '134']);
  assert.deepEqual(plain(comparison.map((e) => e.vendor)), ['B', '0007']);
  assert.equal(db.items.get(item.code).price, '124');
});
