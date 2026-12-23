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
  await load('../ui/acceptance.js'),
  await load('../ui/consumer.js'),
  await load('../ui/ledger.js'),
  await load('../ui/france.js'),
  await load('../ui/invoice-print.js'),
  '({France, SalesBook, invoiceSheet, Consumer, Acceptance})',
].join('\n');
const { France, SalesBook, invoiceSheet, Consumer, Acceptance } = runInNewContext(source, { wasm });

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
  assert.match(France.review(q).errors.join(' '), /contrat du particulier/);
  q.france.contract = {
    ...Consumer.base,
    channel: 'shop',
    signed: '2026-07-12',
    work: 'ordinary',
    advance: 'none',
    phone: '0300000000',
    email: 'test@example.invalid',
    mediator: 'Médiateur fictif',
    website: 'https://test.invalid',
    claims: 'Conditions de démonstration',
  };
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

const consumerQuote = (changes = {}) =>
  quote({
    ...profile('normal', 'person'),
    contract: {
      ...Consumer.base,
      channel: 'away',
      signed: '2026-12-11',
      advance: 'deposit',
      notice: 'Remise fictive',
      work: 'ordinary',
      ...changes,
    },
  });
const consumerInvoice = (performed) => ({
  ...sale({ performed, delay: -1 }),
  date: performed,
  first: '2026-12-31',
});
const consumerDeposit = (date) => ({
  op: 'deposit',
  ref: 'AC1',
  quote: 'D1',
  party: 'CLI1',
  amount: '3000',
  date,
  cashed: '2026-12-31',
  mode: 'Chèque',
  memo: '',
});

test('FAC-003 · la remise du chèque engage avant sa date d’encaissement', () => {
  const q = consumerQuote({ work: 'repair', early: 'Demande fictive' });
  const early = consumerDeposit('2026-12-18');
  const allowed = consumerDeposit('2026-12-19');
  // Ni la demande de début anticipé ni le dépannage ne valent exception automatique.
  assert.match(Consumer.sale(wasm, q, early), /19\/12\/2026/);
  assert.throws(() => bill(q, early), /19\/12\/2026/);
  assert.equal(Consumer.sale(wasm, q, allowed), '');
  assert.equal(bill(q, allowed).paid, 3000n);
});

test('FAC-003 · les arrhes et les clauses absentes ne deviennent pas des acomptes', () => {
  const deposit = consumerDeposit('2026-12-19');
  for (const advance of ['earnest', 'none', 'unknown']) {
    const q = consumerQuote({ advance });
    assert.throws(() => bill(q, deposit), /arrhes/i);
    assert.equal(bill(q, consumerInvoice('2026-12-29')).balance, 22800n);
  }
  assert.throws(() => bill(consumerQuote({ notice: '' }), deposit), /remise/i);
});

test('France · la qualification du contrat détermine le contrôle du règlement', () => {
  const deposit = consumerDeposit('2026-12-11');
  for (const channel of ['remote', 'online', 'shop']) {
    const q = consumerQuote({ channel, notice: channel === 'shop' ? '' : 'Remise fictive' });
    assert.equal(bill(q, deposit).paid, 3000n);
    assert.throws(() => bill(q, consumerDeposit('2026-12-10')), /conclusion/i);
  }
  for (const channel of ['unknown', 'special']) {
    const q = consumerQuote({ channel, notice: '' });
    assert.throws(() => bill(q, deposit), /cadre|particulier/i);
    assert.throws(() => bill(q, consumerInvoice('2026-12-29')), /cadre|particulier/i);
  }
  for (const nature of ['goods', 'mixed']) {
    const q = consumerQuote();
    q.france.nature = nature;
    assert.throws(() => bill(q, consumerDeposit('2026-12-19')), /biens|mixte/i);
  }
  for (const signed of ['', '2026-06-30'])
    assert.throws(() => bill(consumerQuote({ signed }), deposit), /conclusion/i);
});

test('France · travaux à la limite du délai de rétractation et preuves distinctes', () => {
  // Le 25 décembre est suivi du week-end. Le lundi 28 reste inclus.
  const atLimit = consumerInvoice('2026-12-28');
  const next = consumerInvoice('2026-12-29');
  const q = consumerQuote();
  assert.throws(() => bill(q, atLimit), /demande expresse/i);
  assert.equal(bill(q, next).gross, 22800n);
  assert.throws(() => bill(consumerQuote({ start: atLimit.date }), next), /demande expresse/i);
  const proof = consumerQuote({ early: 'Demande fictive' });
  assert.equal(bill(proof, atLimit).gross, 22800n);
  assert.throws(() => bill(proof, consumerInvoice('2026-12-10')), /conclusion/i);
  const progress = { ...atLimit, op: 'progress', bps: 5000 };
  assert.throws(() => bill(q, progress), /demande expresse/i);
  assert.equal(bill(proof, progress).gross, 11400n);
  proof.france.contract.notice = '';
  assert.throws(() => bill(proof, progress), /remise/i);
  assert.throws(() => bill(proof, next), /remise/i);
});

test('France · un règlement groupé doit respecter le délai de chaque chantier', () => {
  const earlier = consumerQuote({ signed: '2026-12-01', early: 'Demande A' });
  const later = { ...consumerQuote({ early: 'Demande B' }), ref: 'D2' };
  const first = consumerInvoice('2026-12-12');
  const second = { ...first, quote: 'D2', ref: 'F2' };
  const payment = {
    op: 'payment',
    ref: 'R1',
    party: 'CLI1',
    mode: 'Chèque',
    date: '2026-12-18',
    cashed: '2026-12-31',
    memo: '',
    amount: '3000',
    parts: [
      { id: 'F1#1', amount: '1000' },
      { id: 'F2#1', amount: '2000' },
    ],
  };
  const replay = (entry) => SalesBook.replay(wasm, [earlier, later], [first, second, entry]);
  const onlyFirst = replay({ ...payment, amount: '1000', parts: [payment.parts[0]] });
  assert.equal(onlyFirst.papers.get('F1').balance, 21800n);
  assert.equal(onlyFirst.papers.get('F2').balance, 22800n);
  for (const parts of [payment.parts, [...payment.parts].reverse()])
    assert.throws(() => replay({ ...payment, parts }), /19\/12\/2026/);
  const both = replay({ ...payment, date: '2026-12-19' });
  assert.equal(both.receipts.size, 1);
  assert.equal(both.papers.get('F1').balance, 21800n);
  assert.equal(both.papers.get('F2').balance, 20800n);
});

test('France · contrat strict, cas particuliers, références internes et exemplaire client', () => {
  const q = consumerQuote({
    work: 'repair',
    pricing: '65 € TTC / h',
    mediator: 'Médiation <test>',
    website: 'https://test.invalid',
    early: 'preuve confidentielle',
  });
  assert.equal(France.format(q), 'BatiCraft/3');
  assert.equal(France.format(quote()), 'BatiCraft/2');
  assert.equal(France.format({}), 'BatiCraft/1');
  for (const delta of [
    { signed: '2026-02-29' },
    { notice: null },
    { unknown: true },
    { channel: 'shop' },
    { channel: '<b>' },
    { advance: ['deposit'] },
    { phone: 'a'.repeat(221) },
  ])
    assert.equal(
      France.valid({ ...q.france, contract: { ...q.france.contract, ...delta } }),
      false,
    );
  assert.equal(France.valid({ ...q.france, kind: 'pro' }), false);
  const paper = France.paper(q);
  assert.match(paper, /Médiation &lt;test&gt;/);
  assert.match(paper, /conserver les pièces/);
  assert.match(paper, /65 € TTC/);
  assert.doesNotMatch(paper, /Remise fictive|preuve confidentielle/);
  const invoice = invoiceSheet(bill(q, consumerInvoice('2026-12-29')));
  assert.doesNotMatch(invoice, /conserver les pièces|preuve confidentielle|Remise fictive/);
  assert.match(France.review(consumerQuote({ work: 'energy' })).errors.join(' '), /qualifications/);
  assert.match(
    France.review(consumerQuote({ channel: 'online' })).errors.join(' '),
    /interface de vente/,
  );
  assert.match(
    France.review(consumerQuote({ website: 'javascript:1' })).errors.join(' '),
    /site du médiateur/,
  );
});

test('France · duplication et reprise de l’émetteur sans réemploi des preuves', () => {
  const q = consumerQuote({ early: 'Interne', start: '2026-12-30' });
  q.france.order = 'BC';
  q.france.reduced = 'Référence';
  const d = France.copy(q, 'D2', '2027-01-01');
  assert.equal(d.france.contract.channel, 'away');
  assert.equal(d.france.contract.advance, 'unknown');
  for (const k of ['signed', 'notice', 'start', 'early']) assert.equal(d.france.contract[k], '');
  assert.equal(q.france.contract.early, 'Interne');
  assert.equal(d.france.order + d.france.reduced, '');
  const sub = France.copy(quote(profile('reverse')), 'D3', '2027-01-01');
  assert.equal(sub.france.subcontract, false);
  assert.equal(sub.france.vat, 'normal');
  assert.ok(France.valid(sub.france));
  const other = quote({ ...profile(), sellerId: '123123123' });
  assert.equal(France.issuerSource(q, [q, other, sub]), null);
  assert.equal(France.issuerSource(q, [q, sub]), sub);
  assert.equal(France.issuerSource(q, [q, { ...sub, business: 'Autre' }]), null);
});

test('FAC-003 · prévenir les blocages après acompte et contrôler les pièces anticipées', () => {
  const q = consumerQuote({ start: '2026-12-20' });
  assert.throws(() => bill(q, consumerDeposit('2026-12-19')), /demande expresse/);
  q.france.contract.start = '';
  const e = consumerInvoice('2026-12-20');
  assert.throws(() => bill(q, { ...e, france: { ...e.france, performed: '' } }), /réalisation/);
  e.france.early = 'Justificatif après acompte';
  assert.equal(bill(q, e).gross, 22800n);
  assert.throws(() => bill(q, { ...e, france: { ...e.france, early: ['preuve'] } }));
  const entry = {
    ...e,
    date: '2026-12-13',
    first: '2026-12-15',
    france: { ...e.france, performed: '2026-12-12' },
  };
  assert.throws(() => bill(q, entry), /19\/12\/2026/);
  const retained = { ...e, retention: { bp: 500, date: '2027-12-10' } };
  assert.throws(
    () => bill(q, { ...retained, france: { ...e.france, reception: '2026-12-10' } }),
    /réception/,
  );
  assert.throws(
    () =>
      SalesBook.replay(
        wasm,
        [q],
        [
          retained,
          {
            op: 'reception',
            source: 'F1',
            ref: 'RE',
            date: '2026-12-31',
            reception: '2026-12-10',
            opposed: false,
            reason: 'Essai',
          },
        ],
      ),
    /réception/,
  );
});

test('REG-001 · espèces au plafond et versement fractionné au-delà du plafond', () => {
  const q = consumerQuote();
  const line = q.groups[0].rows[0];
  Object.assign(line, { tax: '0', disc: '0', price: '1000' });
  const e = { ...consumerDeposit('2026-12-19'), mode: 'Espèces', amount: '100' };
  assert.equal(bill(q, e).paid, 100n);
  line.price = '1000,01';
  assert.throws(() => bill(q, e), /1 000/);
  assert.equal(bill(q, { ...e, mode: 'Virement' }).paid, 100n);
  const r = {
    op: 'payment',
    mode: 'Espèces',
    date: '2026-12-31',
    cashed: '2026-12-31',
    ref: 'RG1',
    party: 'CLI1',
    memo: '',
    credit: '',
    amount: '100',
    parts: [{ id: 'F1#1', amount: '100' }],
  };
  const invoice = consumerInvoice('2026-12-30');
  assert.throws(() => SalesBook.replay(wasm, [q], [invoice, r]), /1 000/);
  assert.equal(France.cashIssue(quote(), 'Espèces', 100000n, 100000n), '');
  assert.match(France.cashIssue(quote(), 'Espèces', 100000n, 100001n), /dette/);
});

test('EDI-006 · contrôler les fautes de saisie du SIREN, sans créer de numéro de TVA', () => {
  const q = quote();
  for (const id of ['000123455', '000987651']) assert.ok(France.validSiren(id));
  for (const id of ['000123456', '000000000', '00123455', '12345678X', 123123123, null])
    assert.equal(France.validSiren(id), false);
  assert.equal(France.fromVat('fr31 000 123 455'), '000123455');
  for (const value of [
    'FR31000123456',
    'FR00000000000',
    'DE31000123455',
    'FRXX000123455',
    '000123455',
  ])
    assert.equal(France.fromVat(value), '');
  q.france.sellerId = '000123456';
  assert.match(France.review(q).errors.join(' '), /clé du SIREN/);
  q.france.buyerVat = 'FR31000123455';
  assert.match(France.review(q).errors.join(' '), /TVA et SIREN/);
  assert.match(France.report(consumerQuote()), /obligations de caisse/);
  assert.doesNotMatch(France.report(quote()), /obligations de caisse/);
  assert.doesNotMatch(
    France.report(quote(profile('franchise', 'person'))),
    /obligations de caisse/,
  );
});

const renovation = (process = {}, contract = {}) => consumerQuote({
  work: 'energy',
  channel: 'online',
  ...contract,
  process: {
    ...Acceptance.base,
    method: 'portal',
    acceptRef: 'ACCORD-PRIVE',
    webRef: 'PORTAIL-PRIVE',
    aid: 'cee',
    partners: 'none',
    offerDate: '2026-12-10',
    trades: 'Isolation <test>',
    qualifications: 'Qualification fictive',
    impact: 'Prime à vérifier',
    annexRef: 'ANNEXE-PRIVEE',
    ...process,
  },
});

test('France · acceptation par courriel, accord sur portail et rétractation', () => {
  const deposit = consumerDeposit('2026-12-12');
  const email = renovation({ method: 'email', webRef: '' }, { channel: 'remote' });
  assert.equal(bill(email, deposit).paid, 3000n);
  assert.throws(() => bill(renovation({ method: 'email' }), deposit), /portail/i);
  assert.throws(() => bill(renovation({ webRef: '' }), deposit), /rétractation/);
  assert.throws(() => bill(renovation({ acceptRef: '' }), deposit), /accord/);
  const onSite = renovation({ webRef: '' }, { channel: 'away' });
  assert.throws(() => bill(onSite, deposit), /19\/12\/2026/);
  const q = renovation();
  assert.equal(France.format(q), 'BatiCraft/4');
  assert.equal(France.valid(q.france), true);
  const copy = France.copy(q, 'D2', '2027-01-08');
  const p = copy.france.contract.process;
  assert.equal(p.acceptRef + p.webRef + p.annexRef + p.offerDate + p.qualifications, '');
  assert.equal(p.method, 'portal');
  assert.equal(France.valid(copy.france), true);
  for (const bad of [{ method: 'auto' }, { offerDate: '2026-02-29' }, { secret: true },
    { visit: '2026-10-10' }, { partnerInfo: 'Données masquées' }, { aid: ['cee'] }])
    assert.equal(France.valid(renovation(bad).france), false);
});

test('France · CEE, engagement écrit et début de réalisation restent distincts', () => {
  const e = consumerInvoice('2026-12-29');
  const within = renovation({ offerDate: '2026-12-25' });
  assert.equal(bill(within, e).gross, 22800n);
  assert.match(France.review(within).notes.join(' '), /avant signature/);
  assert.throws(() => bill(renovation({ offerDate: '2026-12-26' }), e), /quatorze/);
  assert.throws(() => bill(renovation({ offerDate: '2026-12-23' }, { start: '2026-12-23' }), e), /CEE/);
  assert.throws(() => bill(renovation({ annexRef: '' }), e), /justificatifs/);
  const html = invoiceSheet(bill(within, e));
  assert.match(html, /Isolation &lt;test&gt;/);
  assert.doesNotMatch(html, /ACCORD-PRIVE|PORTAIL-PRIVE|ANNEXE-PRIVEE/);
});

test('France · visite, demande Anah et deux rangs de sous-traitance', () => {
  const e = consumerInvoice('2026-12-29');
  const details = {
    aid: 'mpr', offerDate: '', visit: '2026-06-30', receipt: '2026-11-18',
    partners: 'two', partnerInfo: 'Partenaire fictif',
  };
  const q = renovation(details);
  assert.match(invoiceSheet(bill(q, e)), /30\/06\/2026/);
  assert.match(France.review(q).notes.join(' '), /accord Anah/);
  assert.throws(() => bill(renovation({ ...details, receipt: '2026-12-29' }), e), /Anah/);
  assert.throws(() => bill(renovation({ ...details, visit: '2026-07-02' }), e), /visite/);
  assert.throws(() => bill(renovation({ ...details, partners: 'more' }), e), /deux rangs/);
  assert.throws(() => bill(renovation({ ...details, partnerInfo: '' }), e), /sous-traitant/);
  assert.throws(() => bill(renovation({ ...details, receipt: '' }), consumerDeposit('2026-12-19')), /Anah/);
});

test('France · le neuf suspend le calendrier, les transferts et les acomptes ordinaires', () => {
  const q = consumerQuote({ work: 'newbuild', process: { ...Acceptance.base } });
  assert.equal(France.valid(q.france), true);
  assert.equal(Consumer.timeline(wasm, q.france).end, '');
  assert.equal(Consumer.timeline(wasm, q.france).pay, '');
  assert.throws(() => bill(q, consumerDeposit('2026-12-28')), /construction/i);
  assert.throws(() => bill(q, consumerInvoice('2026-12-29')), /construction/i);
  assert.match(France.review(q).errors.join(' '), /construction/i);
  delete q.france.contract.process;
  assert.equal(France.valid(q.france), false);
});
