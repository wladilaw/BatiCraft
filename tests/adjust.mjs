import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { test } from 'node:test';
import { runInNewContext } from 'node:vm';
const read = (path, encoding = 'utf8') =>
  readFile(new URL('../' + path, import.meta.url), encoding);
const { instance } = await WebAssembly.instantiate(await read('target/bridge.wasm', null), {});
const app = await read('ui/app.js');
const { Adjust, Sections } = runInNewContext(
  [
    app.match(/^function scaled\([^)]*\)\s*\{[\s\S]*?^\}/m)[0],
    await read('ui/supply.js'),
    await read('ui/sections.js'),
    await read('ui/adjust.js'),
    '({Adjust,Sections})',
  ].join('\n'),
  {
    wasm: instance.exports,
    SalesBook: {},
    monetary: (n) => String(n),
    France: { tax: (_q, r) => r.tax },
  },
);
const { plan } = Adjust;
const line = (price, values = {}) => ({
  q: '1',
  disc: '0',
  tax: '20',
  price: String(price),
  supplies: '40',
  unit: 'u',
  option: false,
  ...values,
});
const quote = (...rows) => ({ groups: [{ name: 'Bois', rows, option: false }] });

test('DEV-017 · HT net visé, coefficient recalculé et blocage avec poste complémentaire', () => {
  const q = quote(line(100));
  assert.equal(plan(q, { mode: 'net', target: '120' }).coefficient, '1,20');
  assert.equal(plan(q, { mode: 'net', target: '90' }).coefficient, '0,90');
  assert.throws(() => plan(q, { mode: 'net', target: '120', post: '10' }), /poste complémentaire/);
  const revised = plan(q, { mode: 'total', target: '120', post: '10', kind: 'add' });
  assert.equal(revised.coefficient, '1,20');
  assert.equal(revised.adjusted, 12000n);
  assert.equal(revised.commercial, 13000n);
  assert.equal(revised.after.root.net, 13000n);
  assert.equal(revised.after.ttc, 15600n);
  assert.equal(q.groups[0].rows[0].price, '100');
});

test('DEV-018 · réduire 100 € de 10 € puis accorder 2 % sur le HT commercial de 90 €', () => {
  const q = quote(line(100));
  const pending = plan(q, { post: '10', escompte: '2' });
  assert.equal(pending.estimated, 180n);
  assert.equal(pending.cash, 0n);
  assert.equal(pending.final, 9000n);
  const result = plan(q, { post: '10', escompte: '2', granted: true });
  assert.equal(result.commercial, 9000n);
  assert.equal(result.cash, 180n);
  assert.equal(result.final, 8820n);
  assert.equal(result.groups[0].rows[0].price, '88,20');
  assert.equal(result.after.root.net, result.final);
  assert.equal(result.after.ttc, 10584n);
  const target = plan(q, { mode: 'net', target: '88,20', escompte: '2', granted: true });
  assert.equal(target.adjusted, 9000n);
  assert.equal(target.final, 8820n);
});

test('DEV-019 · frais appliqués après actualisation et avant remise de ligne', () => {
  const q = quote(line(100, { disc: '10' }));
  const result = plan(q, { factor: '1,2', fee: '10' });
  assert.equal(result.indexed, 12000n);
  assert.equal(result.withFees, 13000n);
  assert.equal(result.adjusted, 11700n);
  assert.equal(result.otherOrder, 11800n);
  assert.equal(result.after.root.net, 11700n);
  assert.equal(result.groups[0].rows[0].disc, '10');
  assert.equal(result.groups[0].rows[0].price, '130,00');
  assert.equal(result.groups[0].rows[0].supplies, '40');
  assert.equal(plan(q, { mode: 'total', target: '117', fee: '10' }).coefficient, '1,20');
});

test('Ajustement · conserver branches voisines, métrés, TVA multiples et options hors assiette', () => {
  const q = quote(
    line(20, { q: '2', tax: '10', metre: { sheet: '1+1', parts: [] } }),
    line(80, { option: true }),
  );
  q.groups[0].path = ['RDC'];
  q.groups.push({ name: 'Pose', path: ['RDC'], option: false, rows: [line(60, { hidden: true })] });
  q.groups.push({ name: 'Jardin', rows: [line(10)], option: false });
  const branch = Sections.tree(q).nodes.find((n) => n.name === 'RDC');
  const result = plan(q, { scope: branch.id, factor: '1,50' });
  assert.equal(result.final, 15000n);
  assert.equal(result.after.root.net, 16000n);
  assert.equal(result.after.root.optional, 8000n);
  assert.equal(result.after.ttc, 18600n);
  assert.equal(result.groups[0].rows[0].metre.sheet, '1+1');
  assert.equal(result.groups[0].rows[1], q.groups[0].rows[1]);
  assert.equal(result.groups[2].rows[0], q.groups[2].rows[0]);
});

test('Ajustement · distinguer écart imputable sur une unité et montant irréalisable au centime', () => {
  const q = quote(line(10, { q: '3' }));
  assert.throws(() => plan(q, { mode: 'net', target: '10' }), /impossible au centime/);
  assert.equal(q.groups[0].rows[0].price, '10');
  const pair = quote(line(10, { q: '3' }), line(10));
  const result = plan(pair, { mode: 'net', target: '40,01' });
  assert.equal(result.after.root.net, 4001n);
  assert.equal(result.corrections[0].difference, 1n);
  assert.equal(result.groups[0].rows[0].price, '10');
  assert.equal(result.groups[0].rows[1].price, '10,01');
  const tiny = quote(line('10,03', { q: '0,001' }));
  assert.equal(plan(tiny, { mode: 'net', target: '0,01' }).groups[0].rows[0].price, '10,03');
});

test('Ajustement · saisies hors limites refusées avant application', () => {
  const q = quote(line(100));
  for (const bad of [
    { factor: '-1' },
    { escompte: '101' },
    { fee: '2,003' },
    { post: '200' },
    { mode: 'total', target: '0' },
    { scope: 4 },
    { mode: 'net', target: '5', fee: '5' },
    { mode: 'net', target: '1', escompte: '100', granted: true },
  ]) {
    assert.throws(() => plan(q, bad));
  }
  assert.throws(() => plan(quote(line(5, { option: true })), { factor: '1.2' }));
});
