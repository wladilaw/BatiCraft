// Contrôles sur des dossiers fictifs, avec le même journal et la même feuille
// d'impression que le fichier autonome. Aucun accès au navigateur ni au réseau.
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { test } from 'node:test';
import { runInNewContext } from 'node:vm';

const load = (path, encoding = 'utf8') => readFile(new URL(path, import.meta.url), encoding);
const { instance } = await WebAssembly.instantiate(await load('../target/bridge.wasm', null), {});
const wasm = instance.exports;
const app = await load('../ui/app.js');
const helpers = [
  /^const esc = [\s\S]*?;$/m,
  /^const vat = \[[^\]]+\];/m,
  /^const dateText = .*;$/m,
  /^const priceText = [\s\S]*?;$/m,
  /^function scaled\([^)]*\)\s*\{[\s\S]*?^\}/m,
  /^function monetary\([^)]*\)\s*\{[\s\S]*?^\}/m,
].map((pattern) => {
  const helper = app.match(pattern);
  assert.ok(helper, String(pattern));
  return helper[0];
});
const source = [
  ...helpers,
  await load('../ui/ledger.js'),
  await load('../ui/france.js'),
  await load('../ui/invoice-print.js'),
  '({France, SalesBook, invoiceSheet})',
].join('\n');
const { France, SalesBook, invoiceSheet } = runInNewContext(source, { wasm });

const date = '2026-08-01';
const profile = (vat = 'normal', kind = 'pro') => ({
  ...France.base,
  kind,
  vat,
  subcontract: vat === 'reverse',
  form: 'ei',
  size: 'small',
  sellerId: '000123455',
  sellerVat: 'FR31000123455',
  buyerId: '000987651',
  buyerVat: 'FR03000987651',
  sellerAddress: '1 rue du Test',
  buyerAddress: '2 rue de la Démo',
  duration: 'Juillet 2026',
  insurance: 'none',
  waste: 'none',
  fee: 'Gratuit',
});
const quote = (france = profile()) => ({
  ref: 'D1',
  date: '2026-07-01',
  business: 'Test <Émetteur>',
  client: 'Client fictif',
  site: 'Reims',
  title: 'Travaux',
  terms: 'Virement',
  validity: '30 jours',
  france,
  groups: [
    {
      name: 'Finitions',
      rows: [{ ref: 'MO', name: 'Pose', q: '1', price: '200', disc: '5', unit: 'h', tax: '20' }],
    },
  ],
});
const sale = (params = {}) => ({
  op: 'invoice',
  ref: 'F1',
  quote: 'D1',
  party: 'CLI1',
  date,
  first: '2026-08-29',
  count: 1,
  france: { performed: '2026-07-30', delay: 0, reception: '', opposed: false, ...params },
});
const bill = (q, e = sale()) => SalesBook.replay(wasm, [q], [e]).papers.get(e.ref);

test('France · profils valides, champs altérés et combinaisons fiscales impossibles', () => {
  const reverse = profile('reverse');
  for (const f of [
    undefined,
    profile(),
    profile('normal', 'person'),
    profile('franchise'),
    reverse,
  ])
    assert.ok(France.valid(f));
  const { sellerId, ...missing } = reverse;
  assert.ok(sellerId);
  for (const f of [
    null,
    [],
    {},
    missing,
    { ...reverse, extra: true },
    { ...reverse, kind: 'person' },
    { ...reverse, subcontract: false },
    { ...reverse, subcontract: 1 },
    { ...reverse, debit: true },
    { ...reverse, vat: 'normal' },
    { ...reverse, vat: 'franchise' },
    { ...reverse, vat: ['reverse'] },
    { ...reverse, form: 'toString' },
    { ...reverse, sellerAddress: 'a'.repeat(221) },
    { ...reverse, sellerAddress: '  ' },
  ]) {
    assert.equal(France.valid(f), false, JSON.stringify(f));
    assert.throws(() => bill(quote(f)));
  }
});

test('France · contrôler les dates et le régime du client au rejeu de la pièce', () => {
  const q = quote();
  const person = quote(profile('normal', 'person'));
  assert.ok(France.validateSale(wasm, q, sale()));
  assert.ok(France.validateSale(wasm, person, sale({ delay: -1 })));
  assert.ok(!France.validateSale(wasm, person, sale()));
  assert.ok(!France.validateSale(wasm, q, { ...sale(), op: 'deposit' }));
  for (const patch of [
    { delay: -1 },
    { delay: 4 },
    { delay: '2' },
    { extra: 'x' },
    { opposed: 'false' },
    { opposed: true },
    { performed: '2026-02-29' },
    { performed: '2026-08-02' },
    { reception: '2026-07-31' },
  ]) {
    const entry = sale(patch);
    assert.ok(!France.validateSale(wasm, q, entry));
    assert.throws(() => bill(q, entry));
  }
});

test('FAC-009 · mêmes lignes sous trois régimes, de la saisie à la feuille imprimée', () => {
  const q = quote();
  const row = q.groups[0].rows[0];
  for (const vat of ['reverse', 'franchise', 'normal']) {
    q.france = profile(vat);
    const normal = vat === 'normal';
    const inv = bill(q);
    assert.equal(row.tax, '20');
    assert.equal(France.tax(q, row), normal ? '20' : '0');
    assert.equal(inv.ht, 19000n);
    assert.equal(inv.vat, normal ? 3800n : 0n);
    assert.equal(inv.gross, normal ? 22800n : 19000n);
    assert.equal(inv.dues[0].amount, inv.gross);
    const html = invoiceSheet(inv);
    assert.match(html, /Test &lt;Émetteur&gt;/);
    assert.match(html, /30\/07\/2026/);
    assert.match(html, /40\s*€/);
    assert.doesNotMatch(html, />\s*0\s*%\s*</);
    if (vat === 'reverse') {
      assert.match(html, /Autoliquidation/);
      assert.match(html, /FR03000987651/);
      assert.doesNotMatch(html, /293 B|20\s*%/);
    } else if (vat === 'franchise') {
      assert.match(html, /293 B/);
      assert.doesNotMatch(html, /Autoliquidation|20\s*%|FR31000123455/);
    } else {
      assert.match(html, /20\s*%/);
      assert.doesNotMatch(html, /Autoliquidation|293 B/);
    }
  }
});

test('France · un particulier ne reprend pas les mentions B2B du devis copié', () => {
  const q = quote(profile('franchise', 'person'));
  const inv = bill(q, sale({ delay: -1 }));
  const html = invoiceSheet(inv);
  assert.match(html, /293 B/);
  assert.doesNotMatch(html, /40(?:,00)?\s*€|Pénalités|Escompte|000987651|Autoliquidation/);
  assert.equal(France.limit(wasm, date, inv.france), '');
  assert.equal(France.review(q, inv).errors.length, 0);
});

test('FAC-009 · acompte, situation et avoir restent sans taxe facturée en autoliquidation', () => {
  const q = quote(profile('reverse'));
  const ids = { quote: 'D1', party: 'CLI1', date };
  const events = [
    { ...ids, op: 'deposit', ref: 'AC1', amount: '3000', cashed: date, mode: 'Chèque', memo: '' },
    { ...sale(), op: 'progress', bps: 5000, policy: 'proportional' },
    { ...ids, op: 'credit', ref: 'AV1', source: 'F1', reason: 'Retour', amount: '1000' },
  ];
  const { papers } = SalesBook.replay(wasm, [q], JSON.parse(JSON.stringify(events)));
  assert.equal(papers.get('F1').due, 8000n);
  assert.equal(papers.get('AV1').balance, 1000n);
  for (const inv of papers.values()) {
    assert.equal(inv.vat, 0n);
    assert.match(invoiceSheet(inv), /Autoliquidation/);
    assert.doesNotMatch(invoiceSheet(inv), /bp-tax/);
  }
  assert.doesNotMatch(invoiceSheet(papers.get('AV1')), /40\s*€/);
});

test('EDI-006 · profil incomplet, assurance, déchets et validation du taux réduit', () => {
  const q = quote();
  assert.equal(France.review(q).errors.length, 0);
  q.france.waste = 'yes';
  q.france.insurance = 'decennial';
  q.groups[0].rows[0].tax = '5,5';
  const errors = France.review(q).errors.join(' ');
  assert.match(errors, /déchets/);
  assert.match(errors, /taux réduit/);
  assert.match(errors, /décennale/);
  Object.assign(q.france, {
    quantity: '2 m³',
    sorting: 'Tri sur place',
    centre: 'Dépôt <fictif>',
    cost: '50 €',
    policy: 'Contrat fictif',
    reduced: 'Pièce justificative de test',
  });
  const html = France.paper(q);
  for (const part of ['2 m³', 'Tri sur place', 'Dépôt &lt;fictif&gt;', '50 €', 'Contrat fictif'])
    assert.ok(html.includes(part));
  const inv = bill(q);
  assert.match(France.report(q, inv), /bloquée/);
  assert.doesNotMatch(France.paper(q, inv), /Déchets estimés|Dépôt &lt;fictif&gt;/);
  q.france.insurance = 'other';
  assert.equal(France.review(q).errors.length, 0);
  q.france.sellerAddress = '';
  assert.match(France.review(q, inv).errors.join(' '), /adresse du prestataire/);
});

test('France · les échéances ordinaires sont toutes contrôlées, y compris le dernier terme', () => {
  const q = quote();
  const expected = ['2026-08-29', '2026-09-30', '2026-09-30', '2026-10-15'];
  for (const [delay, limit] of expected.entries())
    assert.equal(France.limit(wasm, date, sale({ delay }).france), limit);
  const onTime = bill(q);
  assert.equal(France.review(q, onTime).errors.length, 0);
  const late = bill(q, { ...sale(), count: 2 });
  assert.match(France.review(q, late).errors.join(' '), /29\/08\/2026/);
  assert.match(France.report(q, late), /bloquée/);
  assert.equal(France.limit(wasm, date, sale({ performed: '' }).france), '');
});

test('FAC-007 · anniversaire de réception, opposition et plafond des nouvelles retenues', () => {
  const q = quote();
  const e = sale({ reception: '2026-07-31' });
  e.retention = { bp: 500, date: '2027-07-31' };
  assert.equal(France.release(wasm, e.france.reception), e.retention.date);
  const inv = bill(q, e);
  assert.equal(inv.retained, 1140n);
  assert.equal(inv.dues.at(-1).date, e.retention.date);
  assert.equal(France.review(q, inv).errors.length, 0);
  for (const bad of [
    { ...e.retention, bp: 501 },
    { ...e.retention, date: '2027-08-01' },
  ])
    assert.throws(() => bill(q, { ...e, retention: bad }));
  e.france.opposed = true;
  const opposed = bill(q, e);
  assert.ok(opposed.dues.at(-1).pending);
  assert.match(France.review(q, opposed).errors.join(' '), /opposition/i);
  assert.match(invoiceSheet(opposed), /opposition/i);
});

test('FAC-007 · plafonner la nouvelle retenue au centime sans réécrire les dossiers antérieurs', () => {
  const q = quote(profile('franchise'));
  Object.assign(q.groups[0].rows[0], { price: '207,35', disc: '0' });
  const e = { ...sale(), retention: { bp: 500, date: '2027-08-01' } };
  const inv = bill(q, e);
  assert.equal(inv.retained, 1036n);
  assert.equal(inv.dues[0].amount, 19699n);
  assert.ok(inv.dues.at(-1).pending);
  assert.match(France.review(q, inv).errors.join(' '), /réception/i);
  delete q.france;
  delete e.france;
  q.groups[0].rows[0].tax = '0';
  assert.equal(bill(q, e).retained, 1037n);
});

test('France · homonymes, changement de catégorie et numéro émetteur', () => {
  const q = quote();
  const second = { ...quote(), ref: 'D2' };
  const events = [sale(), { ...sale(), quote: 'D2', ref: 'F2' }];
  const replay = () => SalesBook.replay(wasm, [q, second], events);
  assert.equal(replay().papers.size, 2);
  second.france.buyerId = '000000001';
  assert.throws(replay, /profil/);
  events[1].party = 'CLI2';
  assert.equal(replay().accounts.size, 2);
  second.france.sellerId = '000000002';
  assert.throws(replay, /SIREN/);
  second.france = profile('normal', 'person');
  events[1].france.delay = -1;
  events[1].party = 'CLI1';
  assert.throws(replay, /profil/);
  assert.equal(France.valid({ ...profile(), sellerAddress: '   ' }), false);
});

test('France · date fiscale du document et nature des opérations', () => {
  const q = quote(profile('franchise'));
  q.site = '';
  assert.match(France.paper(q), /Prestations de services/);
  assert.match(France.vatNote(q, '2026-12-31'), /293 B/);
  assert.match(France.vatNote(q, '2027-01-01'), /223-3/);
  q.france.nature = 'mixed';
  q.france.delivery = 'Adresse <test>';
  assert.match(France.paper(q), /Adresse &lt;test&gt;/);
  assert.equal(France.valid({ ...profile('reverse'), nature: 'goods' }), false);
});

test('FAC-007 · suivre une retenue après émission sans modifier les montants ni les événements passés', () => {
  const q = quote();
  const inv = { ...sale(), retention: { bp: 500, date: '2027-08-01' } };
  const follow = {
    op: 'reception',
    source: 'F1',
    ref: 'RE1',
    date: '2026-10-12',
    reception: '2026-10-10',
    opposed: true,
    reason: 'Réserves de test',
  };
  const rows = [inv, follow];
  const before = JSON.stringify(rows);
  const replay = () => SalesBook.replay(wasm, [q], rows).papers.get('F1');
  const held = replay();
  assert.equal(JSON.stringify(rows), before);
  assert.equal(held.dues.at(-1).date, '2027-10-10');
  assert.equal(held.dues.at(-1).pending, true);
  assert.equal(held.balance, bill(q, inv).balance);
  rows.push({ ...follow, ref: 'RE2', date: '2026-10-13', opposed: false, reason: 'Levée' });
  assert.equal(replay().dues.at(-1).pending, false);
  assert.match(invoiceSheet(replay()), /actualisé le 13\/10\/2026/);
  rows.push({ ...follow, ref: 'RE3', reception: '2027-01-01' });
  assert.throws(replay, /réception/);
  assert.throws(() =>
    bill(q, { ...sale({ reception: '2027-01-01' }), retention: { bp: 500, date: '2028-01-01' } }),
  );
});
