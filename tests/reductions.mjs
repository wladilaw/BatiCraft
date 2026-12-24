// FAC-013 / FAC-020. Une réduction approuvée modifie le marché restant.
// Les situations antérieures et les versements réellement imputés restent figés.
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { test } from 'node:test';
import { runInNewContext } from 'node:vm';

const load = (file, type = 'utf8') => readFile(new URL('../' + file, import.meta.url), type);
const { instance } = await WebAssembly.instantiate(await load('target/bridge.wasm', null), {});
const w = instance.exports;
const files = ['acceptance', 'consumer', 'france', 'ledger', 'letterhead', 'invoice-print', 'invoice-batch',
  'sales', 'supply', 'tender', 'einvoice', 'fulfilment', 'progress', 'postings', 'variants', 'texts',
  'situation-lines', 'statement-market', 'addenda', 'app'];
const scripts = await Promise.all(files.map(name => load('ui/' + name + '.js')));
const { SalesBook: B, MarketStatement: M, Sales, Einvoice, invoiceSheet, Postings, Addenda, restore } =
  runInNewContext(scripts.join('\n').replace(/\nstart\(\);\s*$/, '') +
    '\nwasm=bridge; ({SalesBook,MarketStatement,Sales,Einvoice,invoiceSheet,Postings,Addenda,' +
    'restore(data){docs = Sales.load(data);return Sales.serialize()}})', {
    bridge: w,
    document: {querySelectorAll: () => [], getElementById: () => ({}), addEventListener() {}},
    window: {location: {hash: ''}, addEventListener() {}},
  });

const date = '2026-11-30', party = 'CLI-01';
const row = (price = '1000', tax = '20') => ({
  ref: 'ART', name: 'Mur', q: '1', unit: 'forfait', disc: '0', price, tax, option: false, hidden: false,
});
const quote = (rows = [row()]) => ({
  ref: 'D1', date: '2026-09-10', title: 'Clôture', site: 'Cour', image: '', notes: '',
  client: 'Client fictif', business: 'Entreprise fictive', groups: [{ name: 'Maçonnerie', option: false, rows }],
});
const reduction = (changes = {}) => ({
  ref: 'AVT-01', name: 'Suppression <chaperon>', reduction: true,
  q: '2', unit: 'ml', price: '50', tax: '20', approved: '2026-11-29', proof: 'COURRIEL-PRIVE', ...changes,
});
const stage = (ref, bps, fields = {}) => ({
  op: 'progress', quote: 'D1', ref, date, party, bps, first: date, count: 1, ...fields,
});
const first = stage('S1', 4000, {date: '2026-10-15'});
const second = stage('S2', 6667, {lineBps: [7000, 10000], extras: [reduction()]});
const last = stage('S3', 10000);
const replay = (events, q = quote()) => B.replay(w, [q], events);
const total = (list, key) => B.sum(list, item => item[key]);
function detailed(q, events, lineBps, extras, fields) {
  const chain = replay(events, q).chains.get(q.ref);
  const { base, previous } = B.amend(w, q, chain, extras, date);
  return stage('S' + (events.length + 1), B.lineProgress(base.rows, lineBps, previous), {
    lineBps, ...(extras.length ? { extras } : {}), ...fields,
  });
}

test('FAC-013 · 40 % sur 1 000 € puis 70 % et retrait intégral de 100 €, sans modifier la première pièce', () => {
  const q = quote(), original = structuredClone(q);
  const before = replay([first], q);
  const plan = B.amend(w, q, before.chains.get(q.ref), [reduction()], date);
  assert.equal(plan.previous, 4444);
  assert.equal(plan.base.gross, 108000n);
  assert.equal(before.chains.get(q.ref).base.gross, 120000n);
  const current = replay([first, second], q), inv = current.papers.get('S2');
  assert.equal(inv.previous, '44,44');
  assert.equal(inv.percent, '66,67');
  assert.deepEqual([inv.ht, inv.vat, inv.gross], [20000n, 4000n, 24000n]);
  const line = inv.rows.at(-1);
  assert.equal(line.reduction, true);
  assert.ok(!line.deduction);
  assert.equal(line.amendment, 'AVT-01');
  assert.deepEqual([line.fromBps, line.toBps, line.net], [0, 10000, -10000n]);
  const report = M.report(current, 'S1', date);
  assert.deepEqual([...report.amendments], [-10000n, -2000n, -12000n]);
  assert.deepEqual([...report.remaining], [30000n, 6000n, 36000n]);
  const final = replay([first, second, last], q);
  assert.deepEqual(final.papers.get('S1'), before.papers.get('S1'));
  assert.deepEqual(q, original);
  assert.equal(final.papers.get('S3').gross, 36000n);
  assert.equal(final.papers.get('S3').rows.at(-1).net, 0n);
  assert.deepEqual([...M.report(final, 'S2', date).billed], [90000n, 18000n, 108000n]);
});

test('FAC-013 · prix unitaire signé sur le papier et dans le XML, preuve interne exclue', () => {
  const book = replay([first, second]), inv = book.papers.get('S2');
  const xml = Einvoice.xml(inv, {billing: 'Adresse fictive', delivery: '', commitment: ''});
  assert.match(xml, /<Avenant>AVT-01<\/Avenant>/);
  assert.match(xml, /<PrixUnitaireHT>-50\.00<\/PrixUnitaireHT>/);
  assert.match(xml, /<HT>-100\.00<\/HT>/);
  const paper = invoiceSheet(inv);
  assert.match(paper, /[−-]50,00/);
  assert.doesNotMatch(invoiceSheet(book.papers.get('S1')), /AVT-01/);
  const report = M.report(book, 'S2', date);
  for (const text of [paper, xml, M.sheet(report), M.csv(report)])
    assert.doesNotMatch(text, /COURRIEL-PRIVE|<chaperon>/);
});

test('FAC-013 · imputer les 144 € d’acompte encore disponibles sur les 600 € TTC révisés', () => {
  const deposit = {op: 'deposit', quote: 'D1', party, ref: 'AC1', date: first.date, cashed: first.date,
    amount: '24000', mode: 'Virement', memo: ''};
  const policy = 'proportional';
  const events = [deposit, {...first, policy, depositBasis: 'gross'},
    {...second, policy, retention: {bp: 500, date: '2027-12-01'}}, {...last, policy}];
  const book = replay(events);
  assert.deepEqual(events.slice(1).map(e => book.papers.get(e.ref).deposit), [9600n, 5760n, 8640n]);
  const report = M.report(book, 'S1', date);
  assert.equal(report.received, 24000n);
  assert.equal(report.deposit, report.received);
  assert.equal(report.held, 1200n);
  assert.equal(report.outstanding, 84000n);
  // 1 100 € reçus, 440 € déjà déduits. Les 660 € restants ne tiennent plus sur 600 €.
  assert.throws(() => replay([{...deposit, amount: '110000'}, ...events.slice(1, 3)]), /acompte/i);
});

test('FAC-013 · arrondi symétrique, réduction progressive et déduction finale à deux taux', () => {
  const q = quote([row('1000,03'), row('250,29', '10')]);
  q.deductions = [{amount: '101', rate: '20', reason: 'Geste initial'}];
  const events = [{...first, bps: 3333}];
  events.push(detailed(q, events, [5500, 5650, 5000], [reduction({q: '0,1', price: '50,50'})]));
  events.push(detailed(q, events, [7700, 7950, 8000, 2000],
    [reduction({ref: 'AVT-02', price: '3,09', q: '1', tax: '10'})]));
  events.push(stage('S4', 10000, {deduction: {amount: '81', rate: '10', reason: 'Finition au solde'}}));
  const book = replay(events, q), pieces = events.map(e => book.papers.get(e.ref));
  assert.equal(pieces[1].rows.at(-1).net, -253n);
  for (const [ref, expected] of [['AVT-01', -505n], ['AVT-02', -309n]])
    assert.equal(total(pieces.flatMap(p => p.rows.filter(r => r.amendment === ref)), 'net'), expected);
  for (const [rate, ht, vat] of [['20', 99397n, 19879n], ['10', 24639n, 2464n]]) {
    const parts = pieces.flatMap(p => p.taxes.filter(t => t.rate === rate));
    assert.equal(total(parts, 'ht'), ht);
    assert.equal(total(parts, 'vat'), vat);
  }
  assert.deepEqual([...M.report(book, 'S1', date).deduction], [-81n, -8n, -89n]);
});

test('FAC-013 · plafond au même taux avant les nouveaux compléments, y compris les réductions en attente', () => {
  const q = quote([row(), row('500', '10'), {...row(), option: true}]);
  const chain = replay([first], q).chains.get(q.ref);
  assert.equal(B.reductionLimit(w, q, chain, '20'), 60000n);
  assert.equal(B.reductionLimit(w, q, chain, '10'), 30000n);
  assert.equal(B.reductionLimit(w, q, chain, '5,5'), 0n);
  const {reduction: ignored, ...positive} = reduction({ref: 'SUP'});
  const tooMuch = reduction({price: '300,01'});
  for (const extras of [[tooMuch], [positive, tooMuch], [tooMuch, positive],
    [reduction({tax: '5,5'})], [reduction(), reduction({ref: 'AVT-02', price: '250,01'})]]) {
    assert.throws(() => B.amend(w, q, chain, extras, date), /reste HT/);
  }
  const exact = detailed(q, [first], [10000, 7000, 10000], [reduction({price: '300'})]);
  const inv = replay([first, exact], q).papers.get('S2');
  assert.equal(inv.taxes.find(t => t.rate === '20').ht, 0n);
  assert.equal(inv.gross, 16500n);
  // 1 000 − 100 − (700 − 50) = 250 €, même si la moitié de la réduction est reportée.
  const part = detailed(q, [first], [7000, 7000, 5000], [reduction()]);
  const ongoing = replay([first, part], q).chains.get(q.ref);
  assert.equal(B.reductionLimit(w, q, ongoing, '20'), 25000n);
  const next = reduction({ref: 'AVT-02', price: '125,01'});
  assert.throws(() => B.amend(w, q, ongoing, [next], date), /reste HT/);
});

test('FAC-013 · éviter une période ou un reste négatif à un taux malgré un total positif', () => {
  const q = quote([row(), row('500', '10')]);
  const move = (rates) => replay([first, detailed(q, [first], rates, [reduction()])], q);
  // +150 à 10 % ne compensent pas −90 à 20 %.
  assert.throws(() => move([4100, 7000, 10000]), /période/);
  // 1 390 € cumulés sur 1 400 €, mais 990 € à 20 % contre 900 € autorisés.
  assert.throws(() => move([9900, 8000, 0]), /marché révisé/);
  assert.throws(() => move([5000, 4000, 10000]), /positif/);
  assert.throws(() => replay([first, second, stage('S3', 8333, {lineBps: [8000, 5000]})]), /diminuer/);
  assert.throws(() => replay([first, {...second, bps: 7000}]), /cumul/);
});

test('FAC-013 · signe explicite, accord et reprise de la situation interne avec sa réduction', () => {
  const q = quote(), chain = replay([first], q).chains.get(q.ref);
  for (const fields of [
    {reduction: false}, {reduction: 'true'}, {reduction: 1}, {reduction: null},
    {price: '-50'}, {q: '-2'}, {price: '0'}, {approved: '2026-12-01'}, {proof: ''}, {net: '-10000'},
  ]) assert.throws(() => B.amend(w, q, chain, [reduction(fields)], date), /avenant|accord/);
  const undo = {op: 'withdraw', source: second.ref, date, issued: date, ref: 'R2', gross: '24000',
    quote: q.ref, client: q.client, reason: 'Réduction à corriger'};
  const events = [first, second, undo];
  const restored = replay(events, q);
  assert.equal(restored.papers.size, 1);
  assert.equal(restored.chains.get(q.ref).base.gross, 120000n);
  assert.equal(B.reductionLimit(w, q, restored.chains.get(q.ref), '20'), 60000n);
  const corrected = detailed(q, events, [7000, 10000], [reduction({price: '25'})]);
  assert.equal(replay([...events, corrected], q).papers.get(corrected.ref).gross, 30000n);
});

test('FAC-013 · un marché de montant inchangé peut associer un retrait et un ajout à avancements distincts', () => {
  const q = quote();
  const {reduction: ignored, ...positive} = reduction({ref: 'SUP', name: 'Finition de remplacement'});
  const change = detailed(q, [first], [7000, 10000, 2500], [reduction(), positive]);
  const result = replay([first, change, last], q);
  assert.equal(result.papers.get('S2').gross, 27000n);
  assert.equal(result.papers.get('S3').gross, 45000n);
  const report = M.report(result, 'S2', date);
  assert.deepEqual([...report.amendments], [0n, 0n, 0n]);
  assert.deepEqual(Array.from(report.extras, x => x.ht), [-10000n, 10000n]);
  assert.match(M.sheet(report), /Finition de remplacement/);
});

test('FAC-013 · réouverture Dossier-12, interdiction de rétrograder et journal comptable net', () => {
  const data = {format: 'BatiCraft/Dossier-12', markets: [], docs: [quote()], events: [first, second, last],
    sites: [], slots: [], purchases: []};
  const saved = JSON.parse(restore(data));
  assert.equal(saved.format, data.format);
  assert.deepEqual(saved.events, data.events);
  const {markets, ...without} = data;
  assert.throws(() => Sales.init(without), /Dossier-12/);
  assert.throws(() => Sales.init({...without, format: 'BatiCraft/Dossier-11'}), /Dossier-12/);
  const {parsed, inventory} = Sales.init(saved);
  const entry = Postings.prepare(parsed, inventory, {from: first.date, to: date});
  assert.equal(entry.issues.length, 0);
  assert.equal(total(entry.rows, 'debit'), 108000n);
  assert.equal(total(entry.rows, 'credit'), 108000n);
  assert.equal(total(entry.rows.filter(r => r.account === Postings.defaults.vatSale), 'credit'), 18000n);
});

test('FAC-013 · le projet reprend la différence de TVA cumulée au centime', () => {
  const q = quote([row('1000,03')]);
  const x = reduction({q:'1',price:'100,01'});
  const before = B.quotation(w,q);
  const updated = B.amend(w,q,null,[x],date);
  assert.equal(updated.base.gross - before.gross, -12002n);
  assert.match(Addenda.sheet(q,x).replace(/\s/g,''), /−120,02€/);
});
