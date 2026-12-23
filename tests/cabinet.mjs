// CAB-001 et CAB-005. Les journaux, les fichiers de travail et le ZIP sont
// ceux de l’atelier. Toutes les pièces et coordonnées sont fictives.
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { test } from 'node:test';
import { runInNewContext } from 'node:vm';

const load = (path, encoding = 'utf8') => readFile(new URL('../' + path, import.meta.url), encoding);
const { instance } = await WebAssembly.instantiate(await load('target/bridge.wasm', null), {});
const [app, ...modules] = await Promise.all(
  [
    'app',
    'acceptance',
    'consumer',
    'france',
    'ledger',
    'supply',
    'aged',
    'postings',
    'practice',
    'cab-pack',
  ].map((m) => load('ui/' + m + '.js')),
);
const { SalesBook, Supply, Practice, Postings, CabPack } = runInNewContext(
  [
    app.match(/^const units = .*$/m)[0],
    app.match(/^const vat = .*$/m)[0],
    app.match(/function scaled\([^]*?\n\}/)[0],
    ...modules,
    '({SalesBook, Supply, Practice, Postings, CabPack})',
  ].join('\n'),
  { wasm: instance.exports, atob, TextEncoder, Blob },
);

const month = '2028-02',
  date = month + '-01',
  last = month + '-29',
  previous = '2028-01-31',
  next = '2028-03-01';
const sites = ['EX-D101', 'EX-D103'].map((ref) => ({ ref, status: 'active' }));
const quote = (ref) => ({
  ref,
  date: previous,
  client: 'Client fictif',
  business: 'Entreprise fictive',
  groups: [
    {
      name: 'Finitions',
      rows: [{ ref: 'MO', name: 'Pose', q: '1', price: '100', disc: '0', unit: 'h', tax: '20' }],
    },
  ],
});
const docs = ['EX-D101', 'EX-D103', 'D3', 'D4'].map(quote);
// Même référence des deux côtés pour contrôler la séparation des revues.
const sale = {
  op: 'invoice',
  ref: 'FA-001',
  quote: docs[0].ref,
  party: 'CLI1',
  date,
  first: date,
  count: 1,
};
const profile = {
  op: 'cabProfile',
  ref: 'CAB-1',
  date,
  name: 'Cabinet de test',
  folder: '0008',
  email: 'cabinet@example.invalid',
  accounts: { ...Postings.defaults, client: '411210', material: '601010' },
};
const png = {
  name: 'Facture confidentielle.PNG',
  data: 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=',
};
const review = {
  op: 'cabReview',
  ref: 'REV-01',
  date: last,
  side: 'buy',
  source: sale.ref,
  state: 'ready',
  memo: '',
  file: png,
  tax: '6552',
};
const customer = {
  ...review,
  ref: 'REV-02',
  side: 'sale',
  state: 'ask',
  memo: 'Quel compte retenir ?',
  tax: '',
  file: null,
};
const journal = (...entries) => [...Supply.example(date), ...entries];
function prepare(log, events = [sale], period = month) {
  const book = SalesBook.replay(instance.exports, docs, events, log);
  const supply = Supply.replay(log, sites, docs, log.length, book);
  return Practice.build(book, supply, period);
}
const item = (d, side, ref = sale.ref) => d.items.find((x) => x.side === side && x.ref === ref);

test('CAB-001 · mois civil inclusif, février bissextile et périodes vides', () => {
  assert.equal(Practice.period(month).from, date);
  assert.equal(Practice.period(month).to, last);
  assert.equal(Practice.period('2027-02').to, '2027-02-28');
  assert.equal(Practice.period('2027-12').to, '2027-12-31');
  for (const bad of [null, 202802, [month], '', '2028-2', '2028-00', '2028-13', date])
    assert.throws(() => Practice.period(bad), /mois/);
  const d = prepare(journal(), [sale], '2027-12');
  assert.equal(d.items.length, 0);
  assert.equal(d.debit, 0n);
  assert.equal(d.aged.rows.length, 0);
});

test('CAB-001 · facture fournisseur, contrôle de TVA et absence de TTC inventé', () => {
  const pending = prepare(journal());
  assert.equal(pending.purchases, 32760n);
  assert.equal(pending.missingTax, 1);
  assert.equal(item(pending, 'buy').tax, null);
  assert.equal(item(pending, 'buy').ttc, null);
  assert.equal(pending.lines.rows.some((x) => x.journal === 'AC'), false);
  assert.ok(pending.lines.issues.some((x) => x.journal === 'AC' && x.ref === sale.ref));
  const d = prepare(journal(profile, review, customer));
  assert.equal(d.ready, 1);
  assert.equal(d.missingTax, 0);
  assert.equal(d.sales, 10000n);
  assert.equal(d.purchases, 32760n);
  assert.equal(item(d, 'buy').tax, 6552n);
  assert.equal(item(d, 'buy').ttc, 39312n);
  assert.equal(item(d, 'buy').state, 'ready');
  assert.equal(item(d, 'sale').state, 'ask');
  assert.equal(item(d, 'sale').memo, customer.memo);
  assert.equal(item(d, 'sale').tax, 2000n);
  assert.equal(item(d, 'sale').ttc, 12000n);
  assert.equal(d.debit, 12000n + 39312n);
  assert.equal(d.credit, d.debit);
  assert.equal(d.lines.rows.find((r) => r.account === profile.accounts.material).debit, 32760n);
  assert.equal(d.lines.rows.find((r) => r.account === profile.accounts.client).debit, 12000n);
  assert.equal(d.aged.rows.find((r) => r.kind === 'vendor').balance, 22760n);
  assert.ok(d.lines.issues.some((x) => x.journal === 'BQ' && x.ref === 'PA-001'));
  const exempt = prepare(journal({ ...review, tax: '0' }));
  assert.equal(exempt.missingTax, 0);
  assert.equal(item(exempt, 'buy').tax, 0n);
  assert.equal(item(exempt, 'buy').ttc, 32760n);
  assert.equal(exempt.debit, 12000n + 32760n + 10000n);
});

test('CAB-001 · avoir en négatif, acompte et annulation hors ventes HT', () => {
  const first = {
    ref: 'AC',
    op: 'deposit',
    quote: 'D4',
    party: sale.party,
    date,
    cashed: date,
    mode: 'Virement',
    memo: '',
    amount: '1200',
  };
  const d = prepare([], [
    sale,
    {
      ...sale,
      ref: 'AV',
      op: 'credit',
      date: last,
      source: sale.ref,
      amount: '2400',
      reason: 'Retour',
    },
    first,
    { ...sale, quote: 'D4', ref: 'AN', op: 'reversal', source: 'AC', reason: 'Erreur' },
  ]);
  assert.equal(d.sales, 8000n);
  assert.equal(item(d, 'sale', 'AC').advance, true);
  assert.equal(item(d, 'sale', 'AN').ttc, -1200n);
  const credit = item(d, 'sale', 'AV');
  assert.equal(credit.ht, -2000n);
  assert.equal(credit.tax, -400n);
  assert.equal(credit.ttc, -2400n);
  assert.match(new Map(CabPack.files(d, false)).get('Pieces.csv'), /;-20,00;-4,00;-24,00;/);
});

test('CAB-001 · refuser les profils ambigus, les revues orphelines et les champs altérés', () => {
  const bad = [
    { ...profile, name: '' },
    { ...profile, email: 'absent' },
    { ...profile, folder: 'A\nB' },
    { ...profile, accounts: { ...profile.accounts, client: profile.accounts.bank } },
    { ...profile, accounts: { ...profile.accounts, sale: '704X' } },
    { ...profile, accounts: null },
    { ...customer, source: 'INCONNU' },
    { ...customer, side: 'autre' },
    { ...customer, memo: '' },
    { ...customer, memo: 'A'.repeat(361) },
    { ...customer, tax: '2000' },
    { ...review, state: 'constructor' },
    { ...review, source: 'INCONNU' },
    { ...review, file: null },
    { ...review, file: 'keep' },
    { ...review, extra: true },
    ...['', '01', '-1', '45,2', '1e2', '32761', 100, null, ['0']].map((tax) => ({ ...review, tax })),
  ];
  for (const event of bad) assert.throws(() => prepare(journal(event)));
  assert.throws(() => prepare([review, ...journal()]), /introuvable/);
});

test('CAB-001 · pièce jointe, nom, format déclaré, encodage et plafond de taille', () => {
  assert.equal(Practice.validateFile(png), png);
  for (const file of [
    { ...png, name: '../piece.png' },
    { ...png, name: 'sous\\piece.png' },
    { ...png, name: 'piece.pdf' },
    { ...png, name: 'piece.jpg' },
    { ...png, name: 'piece.png.exe' },
    { ...png, data: 'AAAA' },
    { ...png, data: png.data.replace('A', '!') },
    { ...png, data: png.data.slice(0, 12) + 'A'.repeat(1024000) },
    { ...png, url: 'https://example.invalid' },
  ])
    assert.throws(() => prepare(journal({ ...review, file })), /justificatif|PDF/i);
});

test('CAB-001 · reprise après export JSON, une seule revue et conservation explicite du justificatif', () => {
  const log = journal(
    profile,
    customer,
    { ...review, state: 'missing', memo: 'Note remplacée' },
    { ...review, ref: 'REV-03', file: 'keep', memo: 'Revue finale' },
  );
  const saved = JSON.stringify(log);
  const d = prepare(log);
  assert.equal(JSON.stringify(log), saved);
  const restored = prepare(JSON.parse(saved));
  assert.equal(restored.items.length, 2);
  assert.equal(restored.ready, 1);
  assert.equal(restored.profile.folder, '0008');
  assert.equal(restored.profile.email, profile.email);
  assert.equal(item(restored, 'buy').file.data, png.data);
  assert.equal(item(restored, 'buy').memo, 'Revue finale');
  assert.equal(item(restored, 'sale').file, null);
  assert.equal(CabPack.entries(restored), CabPack.entries(d));
  assert.equal(CabPack.aged(restored), CabPack.aged(d));
  const removed = prepare([...log, { ...review, ref: 'REV-04', file: null, state: 'missing' }]);
  assert.equal(item(removed, 'buy').file, null);
  assert.equal(CabPack.files(removed, true).some(([p]) => p.startsWith('Justificatifs/')), false);
});

test('CAB-005 · cellules CSV, guillemets, retours ligne, formules et centimes négatifs', () => {
  const chars = ['=', '+', '-', '@', '＝', '＋', '－', '＠'];
  for (const prefix of ['', ' ', '\t', '\r\n', '\uFEFF']) {
    for (const char of chars) {
      const csv = CabPack.csv([[prefix + char + 'TEST']]);
      assert.ok(csv.startsWith('\uFEFF"\''));
      assert.equal(csv.trimEnd().includes('\n'), false);
    }
  }
  const escaped = CabPack.csv([['A;B', 'Il dit "oui"\nfin', 0n, -1n, null]]);
  assert.equal(escaped, '\uFEFF"A;B";"Il dit ""oui"" fin";0,00;-0,01;""\r\n');
  const memo = '=TEST("Question";1)';
  const d = prepare(journal(profile, { ...customer, memo }));
  const parts = new Map(CabPack.files(d, false));
  assert.ok(parts.get('Pieces.csv').includes('"\'=TEST(""Question"";1)"'));
  assert.ok(parts.get('Pieces.csv').includes(';327,60;"";"";'));
  assert.ok(parts.get('Comptes.csv').includes('411210'));
  assert.ok(parts.get('Points-a-verifier.csv').includes('Question au cabinet'));
  assert.equal(parts.get('Propositions.csv'), CabPack.entries(d));
  assert.equal(parts.get('Balance-agee.csv'), CabPack.aged(d));
  assert.match(CabPack.aged(d), /"TTC";120,00;120,00/);
  assert.match(CabPack.aged(d), /"HT";327,60;227,60/);
});

test('CAB-005 · mois choisi seul, anciennes pièces ouvertes dans la balance sans notes ni justificatifs', () => {
  const sales = [
    { ...sale, quote: 'EX-D103', ref: 'AVANT', date: previous, first: previous },
    sale,
    { ...sale, quote: 'D3', ref: 'APRES', date: next, first: next },
  ];
  const proof = {
    name: 'ancienne.pdf',
    data: Buffer.from('%PDF-1.4\nAncienne version\n%%EOF').toString('base64'),
  };
  const log = journal(
    { ...profile, name: 'Cabinet remplacé', ref: 'CAB-0' },
    profile,
    { ...customer, source: 'AVANT', ref: 'R-AVANT', memo: 'Question janvier', file: proof },
    {
      ...customer,
      source: 'APRES',
      date: next,
      ref: 'R-APRES',
      memo: 'Question mars',
      file: proof,
    },
    { ...review, file: proof, memo: 'Ancienne question', ref: 'R-OLD' },
    review,
    customer,
  );
  const d = prepare(log, sales);
  assert.equal(d.items.length, 2);
  for (const withProof of [false, true]) {
    const files = new Map(CabPack.files(d, withProof));
    const text = [...files.values()].filter((x) => typeof x === 'string').join('\n');
    assert.doesNotMatch(text, /Question janvier|Question mars|Ancienne question|Cabinet remplacé|APRES/);
    assert.ok(!text.includes(png.name) && !text.includes(profile.email));
    assert.ok(text.includes(customer.memo));
    assert.ok(files.get('Balance-agee.csv').includes('AVANT'));
    assert.ok(!files.get('Pieces.csv').includes('AVANT'));
    assert.ok(!files.get('Propositions.csv').includes('AVANT'));
    const proofs = [...files.keys()].filter((path) => path.startsWith('Justificatifs/'));
    assert.equal(proofs.length, withProof ? 1 : 0);
    if (withProof) {
      assert.match(proofs[0], /^Justificatifs\/Achat-\d+\.png$/);
      assert.ok(files.get('Pieces.csv').includes(proofs[0]));
      assert.deepEqual(Buffer.from(files.get(proofs[0])), Buffer.from(png.data, 'base64'));
    } else assert.ok(!text.includes('Justificatifs/'));
  }
});

test('CAB-005 · archive ZIP lisible, données binaires intactes et chemins générés', async () => {
  const d = prepare(journal(profile, review, { ...customer, file: png }));
  const files = CabPack.files(d, true);
  const zip = CabPack.zip(files);
  assert.equal(zip.type, 'application/zip');
  const bytes = Buffer.from(await zip.arrayBuffer());
  const end = bytes.length - 22;
  assert.equal(bytes.readUInt32LE(end), 0x06054b50);
  assert.equal(bytes.readUInt16LE(end + 10), files.length);
  let index = bytes.readUInt32LE(end + 16);
  assert.equal(index + bytes.readUInt32LE(end + 12), end);
  const seen = new Set();
  for (const [name, content] of files) {
    assert.equal(bytes.readUInt32LE(index), 0x02014b50);
    const size = bytes.readUInt32LE(index + 24);
    const count = bytes.readUInt16LE(index + 28);
    const offset = bytes.readUInt32LE(index + 42);
    assert.equal(bytes.toString('utf8', index + 46, index + 46 + count), name);
    assert.ok(!seen.has(name));
    seen.add(name);
    assert.equal(bytes.readUInt32LE(offset), 0x04034b50);
    assert.equal(bytes.readUInt32LE(offset + 14), bytes.readUInt32LE(index + 16));
    assert.equal(bytes.readUInt32LE(offset + 18), size);
    assert.equal(bytes.toString('utf8', offset + 30, offset + 30 + count), name);
    const start = offset + 30 + count;
    assert.deepEqual(bytes.subarray(start, start + size), Buffer.from(content));
    index += 46 + count;
  }
  assert.equal(index, end);
  assert.equal([...seen].filter((x) => x.startsWith('Justificatifs/')).length, 2);
  for (const name of ['../test.csv', '/test.csv', 'Justificatifs/../note.pdf', 'a\\b.csv'])
    assert.throws(() => CabPack.zip([[name, 'invalide']]), /Nom/);
});
