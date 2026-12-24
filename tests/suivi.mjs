// DEV-022, DEV-023, ENV-001 · Échéance d’un devis, suivi et messages préparés.
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { test } from 'node:test';
import { runInNewContext } from 'node:vm';
const load = (path) => readFile(new URL('../' + path, import.meta.url), path.endsWith('.wasm') ? undefined : 'utf8');
const { instance } = await WebAssembly.instantiate(await load('target/bridge.wasm'), {});
const files = ['acceptance', 'consumer', 'france', 'ledger', 'variants', 'quotes', 'app'];
const source = (await Promise.all(files.map((f) => load('ui/' + f + '.js')))).join('\n').replace(/\nstart\(\);\s*$/, '');
const { Quotes, SalesBook, France, valid, demo, line, group, blank, docsAre } = runInNewContext(
  source + `
  wasm = bridge;
  const Hub = { quote: () => ({ ht: 100000n, ttc: 120000n }) };
  ({ Quotes, SalesBook, France, valid, demo, line, group, blank, docsAre(list) { docs = list; } });`,
  {
    bridge: instance.exports,
    document: { querySelectorAll: () => [], getElementById: () => ({}), addEventListener() {} },
    window: { location: { hash: '' }, addEventListener() {} },
  },
);
const plain = (s) => s.replace(/[\u00a0\u202f]/g, ' ');
const tracking = { sent: '2026-12-01', last: '2026-12-10', count: 1, refused: '', reason: '' };

test('DEV-022 · la durée de validité devient une date, sinon rien n’est inventé', () => {
  const end = (validity, date = '2026-12-23') => Quotes.expiry({ validity, date });
  assert.equal(end('30 jours'), '2027-01-22');
  assert.equal(end('Valable 2 mois'), '2027-02-23');
  assert.equal(end('1 mois', '2027-01-31'), '2027-02-28');
  assert.equal(end('3 semaines'), '2027-01-13');
  assert.equal(end('Jusqu’au 5/2/2027'), '2027-02-05');
  for (const text of ['', undefined, 'Selon accord', '0 jour', '31/02/2027', '99 mois']) assert.equal(end(text), '', String(text));
});
test('DEV-022 · un suivi importé est complet, daté et borné', () => {
  const q = { ...demo(), date: '2026-12-01' };
  assert.ok(valid(q));
  assert.ok(valid({ ...q, tracking }));
  for (const bad of [null, [], {}, { ...tracking, extra: 1 }, { ...tracking, sent: '2026-13-01' }, { ...tracking, count: -1 },
    { ...tracking, count: 1.5 }, { ...tracking, reason: 'x'.repeat(141) }, { ...tracking, last: null }])
    assert.equal(!!valid({ ...q, tracking: bad }), false, JSON.stringify(bad));
  assert.equal(Object.hasOwn(France.copy({ ...q, tracking }, 'D2', '2026-12-02'), 'tracking'), false);
});
test('DEV-022 · un client connu propose ses coordonnées les plus récentes', () => {
  const q = (date, more) => ({ ...demo(), ref: date, date, client: 'Mme Exemple', ...more });
  docsAre([q('2026-01-01', { clientAddress: 'Ancienne adresse', clientPhone: '03 00 00 00 01' }),
    q('2026-06-01', { clientAddress: '12 rue Modèle, 10000 Troyes', clientEmail: 'mme@example.invalid' }), q('2026-07-01', { client: ' ' })]);
  const known = Quotes.clients();
  assert.equal(known.size, 1);
  assert.deepEqual({ ...known.get('Mme Exemple') }, { address: '12 rue Modèle, 10000 Troyes', email: 'mme@example.invalid', phone: '03 00 00 00 01', site: 'Reims' });
});
test('DEV-023 · le message reprend le devis, puis change de ton pour une relance', () => {
  const q = { ...demo(), date: '2026-12-23', validity: '30 jours', clientEmail: 'mme@example.invalid', business: 'Maçonnerie fictive',
    letterhead: { contact: 'Camille Fictif', phone: '03 00 00 00 00' } };
  const first = Quotes.quoteMessage(q);
  assert.equal(first.to, 'mme@example.invalid');
  assert.match(first.subject, /^Devis DV-2026-001/);
  assert.match(plain(first.body), /d’un montant de 1 200,00 € TTC/);
  assert.match(first.body, /jusqu’au 22\/01\/2027/);
  assert.match(first.body, /Bon pour accord/);
  assert.match(first.body, /Cordialement,\nCamille Fictif\nMaçonnerie fictive\n03 00 00 00 00$/);
  const again = Quotes.quoteMessage({ ...q, tracking });
  assert.match(again.subject, /^Relance · Devis/);
  assert.match(again.body, /transmis le 01\/12\/2026/);
  assert.doesNotMatch(again.body, /pièce jointe/);
});
test('DEV-023 · la relance d’une facture attend un envoi noté et une échéance passée', () => {
  const inv = { ref: 'FA-1', kind: 'invoice', date: '2026-11-01', gross: 120000n, quote: { ...demo(), letterhead: { bank: 'IBAN FR00' } },
    dues: [{ date: '2026-12-01', balance: 0n }, { date: '2026-12-15', balance: 50000n }, { date: '2027-11-01', balance: 6000n, pending: true }] };
  const send = Quotes.invoiceMessage(inv, '2026-12-23');
  assert.match(send.subject, /^Facture FA-1/);
  assert.match(plain(send.body), /Il reste 500,00 € à régler avant le 15\/12\/2026/);
  assert.match(send.body, /IBAN FR00/);
  const late = Quotes.invoiceMessage({ ...inv, sent: [{ date: '2026-11-01' }] }, '2026-12-23');
  assert.match(late.subject, /^Relance · Facture FA-1/);
  assert.match(plain(late.body), /reste 500,00 € à payer, échéance du 15\/12\/2026/);
  assert.doesNotMatch(Quotes.invoiceMessage({ ...inv, sent: [{ date: '2026-11-01' }] }, '2026-12-01').subject, /Relance/);
  assert.doesNotMatch(Quotes.invoiceMessage({ ...inv, dues: [] }, '2026-12-23').body, /IBAN|reste/);
});
test('ENV-001 · une facture dont l’envoi est noté ne se reprend plus sans avoir', () => {
  const q = { ...blank(), ref: 'D1', date: '2026-12-01', client: 'Client', business: 'Entreprise', groups: [group('Lot', [{ ...line(), name: 'Mur', price: '100', tax: '20' }])] };
  const invoice = { op: 'invoice', ref: 'FA1', quote: 'D1', party: 'CL1', date: '2026-12-02', first: '2026-12-02', count: 1 };
  const sent = (date, source = 'FA1', to = '') => ({ op: 'dispatch', ref: 'EN' + date.slice(-2), date, source, to });
  const replay = (...events) => SalesBook.replay(instance.exports, [q], events);
  assert.deepEqual([...replay(invoice, sent('2026-12-03'), sent('2026-12-20')).papers.get('FA1').sent].map((e) => e.date), ['2026-12-03', '2026-12-20']);
  assert.throws(() => replay(invoice, sent('2026-12-01')), /à sa date/);
  assert.throws(() => replay(invoice, sent('2026-12-05'), sent('2026-12-04')), /à sa date/);
  assert.throws(() => replay(invoice, sent('2026-12-03', 'FA9')), /pièce existante/);
  assert.throws(() => replay(invoice, sent('2026-12-03'), { op: 'withdraw', ref: 'RF1', source: 'FA1', quote: 'D1', date: '2026-12-04', issued: '2026-12-02', client: 'Client', gross: '12000', reason: 'Erreur' }), /pièce existante/);
});
