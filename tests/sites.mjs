// Exécuter avec node --test tests/sites.mjs après compilation du pont.
// Les coûts des lignes passent par le calculateur Rust de l'application.
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { test } from 'node:test';
import { runInNewContext } from 'node:vm';

const read = (file, enc = 'utf8') => readFile(new URL('../' + file, import.meta.url), enc);
const { instance } = await WebAssembly.instantiate(await read('target/bridge.wasm', null), {});
const app = await read('ui/app.js');
const fragments = [
  app.slice(app.indexOf('const paths ='), app.indexOf("document.querySelectorAll('[data-icon]')")),
  app.slice(app.indexOf('const esc ='), app.indexOf('const units =')),
  app.slice(app.indexOf('const dateText ='), app.indexOf('const costKeys =')),
  app.match(/^function monetary\([^)]*\)\s*\{[\s\S]*?^\}/m)[0],
  await read('ui/ledger.js'),
  await read('ui/sites.js'),
  'Sites',
];
const date = '2026-03-05';
const quote = {
  ref: 'DV1',
  title: 'Isolation',
  site: 'Reims',
  client: 'Camille',
  business: 'Entreprise fictive',
  cost: 80000n,
};
const site = {
  ref: 'DV1',
  start: date,
  sold: '100000',
  budget: '80000',
  status: 'active',
  expenses: [],
};
const expense = { date, label: 'Ciment', qty: '6000', unit: 'sac', price: '1200' };
const shift = { ref: 'DV1', minutes: 420, rate: '2000', done: true };
const elements = {
  sales: {},
  siteResults: {},
  siteSearch: { value: '' },
  siteSort: { value: 'margin' },
  siteFilter: { value: 'all' },
  siteCount: {},
};
const ops = { sites: [], slots: [] };
const sites = runInNewContext(fragments.join('\n'), {
  wasm: instance.exports,
  Hub: {
    quote: (q) => ({ ht: 100000n, cost: q.cost }),
    financial: () => ({ billed: 100000n, paid: 0n, due: 120000n }),
  },
  SupplyUI: { siteCard: () => '' },
  Sales: {
    supply: () => ({ costs: new Map() }),
    ops: () => ops,
    openArea: () => {},
    snapshot: () => ({ papers: new Map(), chains: new Map() }),
  },
  docs: [quote, { ...quote, ref: 'DV2', title: 'Peinture <extérieure>' }],
  $: (id) => elements[id],
});

test('CHA-001 · séparer vente, budget initial et consommé en incluant seulement les heures pointées du chantier', () => {
  const s = { ...site, expenses: [{ ...expense, price: '12000' }] };
  sites.validate([s], [quote]);
  const result = sites.summary(s, [shift, { ...shift, ref: 'DV2' }, { ...shift, done: false }]);
  assert.equal(result.sold, 100000n);
  assert.equal(result.budget, 80000n);
  assert.equal(result.cost, 86000n);
  assert.equal(sites.gapText(result.cost, result.budget), 'Dépassement de 60,00 € (7,5 %)');
  assert.equal(sites.gapText(1n, 0n), 'Dépassement de 0,01 €');
  assert.equal(sites.gapText(0n, 0n), 'Budget atteint');
});

test('CHA-003 · cumul de six puis deux sacs sans confondre les unités ni perdre la date', () => {
  const expenses = [
    expense,
    { ...expense, date: '2026-03-06', qty: '2000', label: 'CIMENT', price: '1300' },
    { ...expense, unit: 'kg' },
  ];
  const grouped = sites.groupExpenses(expenses);
  assert.equal(grouped.length, 2);
  assert.equal(grouped[0].qty, 8000n);
  assert.equal(grouped[0].cost, 9800n);
  assert.equal(grouped[1].qty, 6000n);
  assert.equal(grouped[1].cost, 7200n);
  assert.equal(expenses[0].date, date);
  assert.equal(expenses[1].date, '2026-03-06');
});

test('CHA-004 · trier deux chantiers facturés 1 000 € HT et filtrer les dépassements', () => {
  const row = (ref, price) => ({ ...site, ref, expenses: [{ ...expense, qty: '1000', price }] });
  ops.sites = [row('DV2', '90000'), row('DV1', '70000')];
  sites.render();
  assert.match(
    elements.siteResults.innerHTML,
    /Isolation.*300,00 €.*Peinture &lt;extérieure&gt;.*100,00 €/,
  );
  elements.siteFilter.value = 'over';
  elements.siteFilter.onchange();
  assert.doesNotMatch(elements.siteResults.innerHTML, /Isolation/);
  assert.match(elements.siteResults.innerHTML, /Dépassement de 100,00 € \(12,5 %\)/);
  elements.siteSearch.value = 'EXTERIEURE';
  elements.siteSearch.oninput();
  assert.match(elements.siteResults.innerHTML, /Peinture/);
  sites.render('DV1');
  assert.match(elements.sales.innerHTML, /id="siteCost"[^>]*>700,00 €/);
});

test('Coûts · arrondir au centime par ligne et par intervention avant de sommer', () => {
  const e = { ...expense, qty: '500', price: '1' },
    minute = { ...shift, minutes: 1, rate: '30' };
  assert.equal(sites.summary({ ...site, expenses: [e, e] }, [minute, minute]).cost, 4n);
});

test('Import · valider le rattachement, le budget et la vente sans faire confiance aux totaux importés', () => {
  const validate = (s, q = quote) => sites.validate([s], [q]);
  assert.throws(
    () => sites.validate([site, site], [quote, { ...quote, ref: 'DV2' }]),
    /déjà utilisé/,
  );
  for (const field of [
    { ref: 'DV2' },
    { budget: '79999' },
    { sold: '100001' },
    { sold: 100000 },
    { status: 'other' },
    { start: '2026-02-29' },
    { cost: '0' },
    { expenses: null },
  ])
    assert.throws(() => validate({ ...site, ...field }));
  assert.throws(() => validate(site, { ...quote, client: '' }));
  assert.throws(() => validate({ ...site, budget: '0' }, { ...quote, cost: null }));
  assert.doesNotThrow(() => validate({ ...site, budget: '78000' }, { ...quote, cost: null }));
  assert.doesNotThrow(() => validate({ ...site, budget: '0' }, { ...quote, cost: 0n }));
});

test('Import · refuser les dépenses ambiguës, hors limites et sans unité', () => {
  for (const patch of [
    { date: '2027-13-01' },
    { label: ' ' },
    { unit: '' },
    { qty: 6000 },
    { qty: '1.5' },
    { qty: '0' },
    { price: '-10' },
    { price: '1e2' },
    { price: '01200' },
    { price: '0' },
    { qty: '1', price: '1' },
    { price: '9007199254740991' },
    { fake: '0' },
  ]) {
    const row = { ...site, expenses: [expense, { ...expense, ...patch }] };
    assert.throws(() => sites.validate([row], [quote]), JSON.stringify(patch));
  }
});

test('CHA-007 · 8 unités prévues et 10 consommées, sans utiliser le prix de vente', () => {
  const item = { name: 'Panneau', unit: 'u', q: '8', price: '80' };
  const items = sites.quoteItems({
    groups: [{ rows: [item, { ...item, option: true }] }, { option: true, rows: [item] }],
  });
  assert.deepEqual(Object.keys([...items.values()][0]).sort(), ['name', 'planned', 'unit']);
  const panel = { ...expense, label: item.name, unit: item.unit };
  const rows = [panel, { ...panel, qty: '4000' }];
  const [total] = sites.groupExpenses(rows, items);
  assert.equal(total.planned, 8000n);
  assert.equal(total.qty, 10000n);
  assert.equal(total.cost, 12000n);
  assert.equal(total.gap, 'Écart +2 u (+25 %)');
  assert.equal(sites.groupExpenses([panel], items)[0].gap, 'Écart −2 u (−25 %)');
  assert.equal(sites.groupExpenses([{ ...panel, qty: '8000' }], items)[0].gap, 'Écart nul');
});

test('CHA-007 · exclure doublons, variantes de casse, unités distinctes et postes non saisissables', () => {
  const item = { name: 'Ciment', unit: 'sac', q: '7,5', price: '12' };
  const items = sites.quoteItems({ groups: [{ rows: [item] }] });
  const duplicate = sites.quoteItems({
    groups: [{ rows: [item] }, { rows: [{ ...item, price: '25' }] }],
  });
  const mixed = { ...expense, label: 'CIMENT' };
  assert.equal(sites.groupExpenses([expense], items)[0].gap, 'Écart −1,5 sac (−20 %)');
  assert.equal(sites.groupExpenses([expense], duplicate)[0].planned, undefined);
  for (const rows of [
    [mixed],
    [expense, mixed],
    [{ ...expense, unit: 'kg' }],
    [{ ...expense, label: 'Ciment gris' }],
  ]) {
    assert.equal(sites.groupExpenses(rows, items)[0].planned, undefined);
  }
  assert.equal(
    sites.quoteItems({ groups: [{ rows: [{ ...item, name: 'x'.repeat(121) }] }] }).size,
    0,
  );
});
