// Exécuter avec node --test tests/purchases.mjs après compilation du pont.
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { test } from 'node:test';
import { runInNewContext } from 'node:vm';
const load = (path, encoding = 'utf8') =>
  readFile(new URL('../' + path, import.meta.url), encoding);
const { instance } = await WebAssembly.instantiate(await load('target/bridge.wasm', null), {});
const [app, ...scripts] = await Promise.all(
  ['app', 'ledger', 'supply', 'purchases'].map((f) => load('ui/' + f + '.js')),
);
const helpers = [
  app.match(/^const units = .*$/m)[0],
  app.match(/^const vat = .*$/m)[0],
  app.match(/function scaled\([^]*?\n\}/)[0],
];
const fixtures = () => {
  const date = '2026-03-15';
  const sites = ['EX-D101', 'EX-D103'].map((ref) => ({ ref, status: 'active' }));
  const row = (ref, q, unit = 'u', option = false) => ({ ref, q, unit, option });
  const docs = [
    {
      ref: 'EX-D101',
      groups: [
        {
          rows: [
            row('ISO-80', '41'),
            row('CIM-25', '3,25'),
            row('sol-01', '2,2', 'm²'),
            row('CIM-25', '0,3'),
          ],
        },
        {
          rows: [
            row('ISO-80', '1'),
            row('CIM-25', '1', 'kg'),
            row('CIM-25', '2', 'u', true),
            row('XXX', '3'),
          ],
        },
        { option: true, rows: [row('CIM-25', '100')] },
      ],
    },
    { ref: 'EX-D103', groups: [{ rows: [row('POSE-01', '15', 'h')] }] },
  ];
  let inventory;
  const { Purchases, Supply } = runInNewContext(
    [...helpers, ...scripts, '({Purchases,Supply})'].join('\n'),
    {
      docs,
      wasm: instance.exports,
      Sales: { ops: () => ({ sites }), supply: () => inventory },
    },
  );
  const replay = (changes) =>
    (inventory = Supply.replay(
      [...inventory.log, ...changes.map((e) => ({ date, ...e }))],
      sites,
      docs,
      inventory.log.length,
    ));
  inventory = Supply.replay(Supply.example(date), sites, docs);
  return { Purchases, inventory, docs, replay };
};

test('ACH-004 · regrouper les besoins avant arrondi, déduire les commandes et séparer les fournisseurs', () => {
  const { Purchases, docs } = fixtures();
  const { groups, site, skipped } = Purchases.needsOf(docs[0]);
  assert.equal(site, 'EX-D101');
  assert.equal(skipped, 4);
  assert.equal(groups.size, 2);
  const materials = groups.get('MAT-01');
  assert.equal(materials.length, 2);
  assert.equal(materials[0].qty, '12000');
  assert.equal(materials[1].qty, '4000');
  assert.equal(materials[1].site, site);
  const [floor] = groups.get('BOIS-02');
  assert.equal(floor.code, 'SOL-01');
  assert.equal(floor.qty, '2400');
  assert.equal(floor.price, '3500');
  assert.equal(Purchases.needsOf(docs[1]).groups.size, 0);
});

test('ACH-003 · AVA-001 et 002 · les retours utilisent les destinations réelles du bon', () => {
  const { Purchases, replay, docs } = fixtures();
  const order = 'BC-001';
  const inventory = replay([
    {
      op: 'receive',
      ref: 'BR-2',
      order,
      document: 'BL 2',
      lines: [
        { index: 0, site: 'EX-D103', qty: '3000' },
        { index: 0, site: '', qty: '7000' },
      ],
    },
    {
      op: 'return',
      ref: 'RET-1',
      order,
      document: '',
      lines: [
        { index: 0, site: 'EX-D103', qty: '3000' },
        { index: 0, site: '', qty: '2000' },
      ],
    },
  ]);
  const [planned, depot] = Purchases.retained(inventory.orders.get(order));
  assert.equal(planned.site, 'EX-D101');
  assert.equal(planned.qty, 12000n);
  assert.equal(depot.site, '');
  assert.equal(depot.qty, 11000n);
  assert.equal(Purchases.retained(inventory.orders.get(order)).length, 2);
  assert.equal(inventory.orders.get(order).lines[0].open, 2000n);
  assert.equal(Purchases.needsOf(docs[0]).groups.get('MAT-01')[0].qty, '18000');
});

test('EXT-004 · séparer les canaux et exclure les notes du bon de simulation', () => {
  const { Purchases, inventory } = fixtures();
  const order = inventory.orders.get('BC-001');
  const simulated = Purchases.manifest(order);
  assert.equal(simulated.canal, 'edi');
  assert.equal(simulated.simulation, true);
  assert.equal(simulated.lignes[0].quantiteMilliemes, '30000');
  assert.equal(simulated.lignes[0].prixNetUnitaireHTCentimes, '1820');
  assert.equal(simulated.totalHTCentimes, '54600');
  assert.equal(JSON.stringify(simulated).includes(order.note), false);
  assert.equal(Purchases.manifest(inventory.orders.get('BC-002')).canal, 'manual');
});
