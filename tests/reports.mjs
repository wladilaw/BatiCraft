// Rattachements et simulations de TVA avec le vrai journal commercial.
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { test } from 'node:test';
import { runInNewContext } from 'node:vm';
import { atelier } from './ops.mjs';
const load = (name, encoding = 'utf8') =>
  readFile(new URL('../' + name, import.meta.url), encoding);
const { instance } = await WebAssembly.instantiate(await load('target/bridge.wasm', null), {});
const scripts = await Promise.all(
  ['acceptance', 'consumer', 'france', 'ledger', 'supply', 'hub', 'reports', 'app'].map((f) =>
    load('ui/' + f + '.js'),
  ),
);
const source = scripts.join('\n').replace(/\nstart\(\);\s*$/, '');
const { Reporting, Supply, SalesBook, demo, line, group } = runInNewContext(
  source + '\nwasm=bridge; ({Reporting,Supply,SalesBook,demo,line,group});',
  {
    bridge: instance.exports,
    document: { querySelectorAll: () => [], getElementById: () => ({}), addEventListener() {} },
    window: { location: { hash: '' }, addEventListener() {} },
  },
);
const date = '2026-01-31';
const work = (price, tax, labour) => ({
  ...line(),
  price,
  tax,
  labour,
  supplies: '0',
  fees: '0',
  name: 'Pose',
});
const quote = (ref, client) => ({
  ...demo(),
  date,
  ref,
  client,
  groups: [group('Pose', [work('100', '20', '45'), work('50', '10', '20')])],
});
const docs = [quote('D1', 'Client A'), quote('D2', 'Client B'), quote('D3', 'Client B')];
const invoice = (id, party) => ({
  op: 'invoice',
  ref: 'F' + id,
  date,
  quote: 'D' + id,
  party,
  first: date,
  count: 1,
});
const payment = (ref, cashed, amount) => ({
  ref,
  op: 'payment',
  mode: 'Virement',
  memo: '',
  date: cashed,
  cashed,
  party: 'A',
  amount,
  parts: [{ id: 'F1#1', amount }],
});
const replay = (...events) => SalesBook.replay(instance.exports, docs, events);
const site = { ref: 'D1', sold: '15000', budget: '6500', status: 'active' };
const link = (ref, source, site = 'D1') => ({ op: 'siteLink', ref, date, source, site });
test('CHA-005 · deux clients, deux factures et un seul coût réellement constaté', () => {
  const ledger = replay(invoice(1, 'A'), invoice(2, 'B'));
  const attached = Supply.replay([link('LIEN-1', 'D2')], [site], docs);
  const group = Reporting.operation(site, docs, attached.parties, ledger, 7000n);
  assert.equal(group.clients.length, 2);
  assert.equal(group.clients[0].billed, 15000n);
  assert.equal(group.clients[1].estimate, 6500n);
  assert.equal(group.sold, 30000n);
  assert.equal(group.estimate, 13000n);
  assert.equal(group.billed, 30000n);
  assert.equal(group.cost, 7000n);
  assert.deepEqual(
    Reporting.candidates(site, docs, [site], attached.parties).map((q) => q.ref),
    ['D3'],
  );
  const detached = Supply.replay([link('LIEN-1', 'D2'), link('LIEN-2', 'D2', '')], [site], docs);
  assert.equal(Reporting.operation(site, docs, detached.parties, ledger, 7000n).billed, 15000n);
  assert.equal(ledger.papers.size, 2);
  assert.throws(
    () => Supply.replay([link('L1', 'D2')], [site, { ...site, ref: 'D2' }], docs),
    /Détachez/,
  );
});
test('Un code tiers commun agrège deux devis, les homonymes seuls restent distincts', () => {
  const links = new Map([
    ['D2', 'D1'],
    ['D3', 'D1'],
  ]);
  assert.equal(Reporting.operation(site, docs, links, replay(), 0n).clients.length, 3);
  const book = replay(invoice(2, 'B'), invoice(3, 'B'));
  const data = Reporting.operation(site, docs, links, book, 0n);
  assert.equal(data.clients.length, 2);
  assert.equal(data.clients.find((c) => c.code === 'B').billed, 30000n);
});
test('CHA-005 · la clôture fige les rattachements et les devis secondaires', () => {
  const t = atelier();
  t.load(t.Hub.example('2026-03-05'));
  const ref = 'EX-D104',
    source = 'DV-2026-001';
  const current = () => t.sales.ops().sites.find((s) => s.ref === ref);
  const links = () => t.sales.supply().parties;
  const sold = () =>
    Reporting.operation(current(), t.data().docs, links(), t.sales.snapshot(), 0n).sold;
  const status = (status) => {
    const ops = t.sales.ops();
    t.sales.saveOps({
      ...ops,
      sites: ops.sites.map((s) => (s.ref === ref ? { ...s, status } : s)),
    });
  };
  const attach = link('LIEN-1', source, ref),
    detach = link('LIEN-2', source, '');
  assert.equal(current().status, 'done');
  assert.equal(sold(), 2130000n);
  assert.equal(
    Reporting.candidates(current(), t.data().docs, t.sales.ops().sites, links()).length,
    0,
  );
  assert.throws(() => t.sales.postSupply(attach), /Rouvrez/);
  const attempted = t.data();
  attempted.purchases.push(attach);
  assert.throws(() => t.sales.inspectArchive(attempted), /Rouvrez/);
  assert.equal(sold(), 2130000n);
  status('active');
  t.sales.postSupply(attach);
  assert.equal(t.sales.locked({ ref: source }), false);
  assert.equal(sold(), 2640820n);
  status('done');
  assert.equal(t.sales.locked({ ref: source }), true);
  assert.throws(() => t.sales.postSupply(detach), /Rouvrez/);
  const detached = t.data();
  detached.purchases.push(detach);
  assert.throws(() => t.sales.inspectArchive(detached), /Rouvrez/);
  const repriced = t.data();
  repriced.docs.find((q) => q.ref === source).groups[0].rows[0].price = '12000';
  assert.throws(() => t.sales.inspectArchive(repriced), /verrouillé/);
  assert.equal(sold(), 2640820n);
  const copy = atelier();
  copy.load(t.data());
  assert.equal(copy.sales.locked({ ref: source }), true);
  assert.equal(copy.sales.supply().parties.get(source), ref);
  status('active');
  t.sales.postSupply(detach);
  assert.equal(t.sales.locked({ ref: source }), false);
  assert.equal(sold(), 2130000n);
});
test('REG-006 · facture de fin janvier, règlement intégral en février, deux taux', () => {
  const ledger = replay(invoice(1, 'A'), payment('P1', '2026-02-02', '17500'));
  const {
    periods: [jan, feb],
    excluded,
  } = Reporting.monthly(ledger, '2026-02');
  assert.equal(jan.key, '2026-01');
  assert.equal(jan.debits.vat, 2500n);
  assert.equal(jan.received.vat, 0n);
  assert.equal(feb.debits.vat, 0n);
  assert.equal(feb.received.vat, 2500n);
  assert.equal(feb.received.ht, 15000n);
  assert.equal(feb.cash.length, 2);
  assert.equal(excluded.length, 0);
  assert.equal(ledger.papers.get('F1').balance, 0n);
});
test('Le prorata conserve les centimes des paiements antérieurs à la fenêtre affichée', () => {
  const ledger = replay(
    invoice(1, 'A'),
    payment('P1', '2026-01-31', '5777'),
    payment('P2', '2026-02-02', '6134'),
    payment('P3', '2026-03-02', '5589'),
  );
  const jan = Reporting.monthly(ledger, '2026-01').periods[1];
  const [feb, mar] = Reporting.monthly(ledger, '2026-03').periods;
  assert.equal(jan.received.vat + feb.received.vat + mar.received.vat, 2500n);
  assert.equal(jan.received.ht + feb.received.ht + mar.received.ht, 15000n);
  assert.equal(mar.received.ttc, 5589n);
});
test('Signaler séparément avoirs, situations et règlements annulés', () => {
  const credit = {
    ...invoice(1, 'A'),
    op: 'credit',
    ref: 'AV1',
    source: 'F1',
    amount: '300',
    reason: 'Retour',
  };
  const stage = { ...invoice(2, 'B'), op: 'progress', bps: 4000 };
  const { periods, excluded } = Reporting.monthly(
    replay(invoice(1, 'A'), credit, stage),
    '2026-02',
  );
  assert.equal(excluded.length, 3);
  assert.equal(periods[0].debits.vat, 0n);
  const cancel = { op: 'void', ref: 'V', source: 'P1', reason: 'Erreur', date: '2026-02-14' };
  const results = Reporting.monthly(
    replay(invoice(1, 'A'), payment('P1', '2026-02-02', '17500'), cancel),
    '2026-02',
  );
  assert.equal(results.excluded.length, 1);
  assert.equal(results.periods[1].received.ttc, 0n);
  assert.throws(() => Reporting.monthly(replay(), '2026-15'), /mois/);
});
