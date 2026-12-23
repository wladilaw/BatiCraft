// MV-002 · Facture directe et situation finale, avec le moteur du devis.
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { test } from 'node:test';
import { runInNewContext } from 'node:vm';
const load = (file, type = 'utf8') => readFile(new URL('../' + file, import.meta.url), type);
const { instance } = await WebAssembly.instantiate(await load('target/bridge.wasm', null), {});
const wasm = instance.exports;
const [app, ...scripts] = await Promise.all(
  ['app', 'acceptance', 'consumer', 'france', 'ledger', 'supply', 'fulfilment', 'einvoice', 'postings', 'sales', 'variants', 'progress']
    .map((name) => load('ui/' + name + '.js')),
);
const { SalesBook: S, Supply, Fulfilment, Einvoice, Sales, Postings, Progress, restore } = runInNewContext([
  app.match(/^const units = .*$/m)[0],
  app.match(/^const costKeys = .*$/m)[0],
  app.match(/^const vat = .*$/m)[0],
  app.match(/function scaled\([^]*?\n\}/)[0],
  app.match(/function valid\(d\)[^]*?\n\}/)[0],
  'let docs = [];', ...scripts,
  '({SalesBook,Supply,Fulfilment,Einvoice,Sales,Postings,Progress,restore:data=>{docs=Sales.load(data);return JSON.parse(Sales.serialize())}})',
].join('\n'), { wasm });

const date = '2026-03-05', party = 'CL1';
const row = (name, price, tax = '10', q = '1') =>
  ({ name, ref: 'ART', q, price, tax, option: false, hidden: false, unit: 'ml', disc: '0' });
const wall = row('Mur en parpaings', '100', '10', '10');
const cover = row('Couvertine béton', '30', '20', '10');
const optional = { ...row('Couvertine tuile', '42', '20', '10'), option: true };
const quote = (rows = [wall, cover, optional]) => ({
  ref: 'D1', date, client: 'Client fictif', business: 'Atelier test',
  title: 'Mur et couvertines', site: 'Chantier test', notes: '', image: '',
  groups: [{ name: 'Maçonnerie', option: false, rows }],
});
const off = (amount, rate = '10', reason = 'Enduit non réalisé') => ({ amount, rate, reason });
const invoice = { op: 'invoice', ref: 'FA1', quote: 'D1', party, date, first: date, count: 1 };
const deposit = {
  ref: 'AC1', op: 'deposit', quote: 'D1', party, date, cashed: date, amount: '30000',
  mode: 'Virement', memo: 'Test',
};
const stage = (bps) => ({ ...invoice, ref: 'ST' + bps, op: 'progress', bps });
const replay = (q, events, purchases = []) => S.replay(wasm, [q], events, purchases);
const total = (list, key) => S.sum(list, (r) => r[key]);

test('MV-002 · moins-value uniquement sur la facture, TVA par taux et acompte inchangé', () => {
  const q = quote();
  const original = JSON.stringify(q);
  const events = [deposit, { ...invoice, count: 2, deduction: off('20000') }];
  const b = replay(q, events);
  const inv = b.papers.get(invoice.ref);
  assert.equal(JSON.stringify(q), original);
  assert.equal(b.chains.get(q.ref).base.gross, 146000n);
  assert.equal(inv.rows.length, 3);
  assert.equal(inv.rows.at(-1).net, -20000n);
  assert.equal(inv.rows.at(-1).deduction, true);
  assert.equal(inv.deduction.reason, 'Enduit non réalisé');
  assert.equal(inv.ht, 110000n);
  assert.equal(inv.vat, 14000n);
  assert.equal(inv.gross, 124000n);
  assert.equal(inv.taxes.find((t) => t.rate === '20').ht, 30000n);
  assert.equal(inv.deposit, 30000n);
  assert.equal(inv.due, 94000n);
  assert.equal(inv.dues[1].amount, 47000n);
  assert.equal(b.receipts.get('AC1').amount, 30000n);
  assert.equal(b.papers.size, 2);
  assert.equal(replay(q, JSON.parse(JSON.stringify(events))).papers.get('FA1').balance, 94000n);
  assert.throws(() => replay(q, [...events, { ...invoice, ref: 'FA2', deduction: off('1') }]), /déjà facturé/);
});

test('MV-002 · la retenue et les éventuels avoirs portent sur la facture nette', () => {
  const event = { ...invoice, deduction: off('10000'), retention: { bp: 500, date: '2027-03-05' } };
  const b = replay(quote(), [event]);
  assert.equal(b.papers.get('FA1').retained, 6750n);
  assert.equal(total([...b.dues.values()], 'amount'), 135000n);
  const credit = {
    op: 'credit', date, quote: 'D1', party, ref: 'AV1', source: 'FA1', reason: 'Retour', amount: '135001',
  };
  assert.throws(() => replay(quote(), [event, credit]), /dépasse/);
  assert.doesNotThrow(() => replay(quote(), [event, { ...credit, amount: '135000' }]));
});

test('MV-002 · les déductions au devis et en solde sont distinctes et arrondies au cumul du taux', () => {
  const q = { ...quote(), deductions: [off('1234'), off('252', '20')] };
  const direct = replay(q, [{ ...invoice, deduction: off('301', '20') }]).papers.get('FA1');
  const stages = [stage(2333), stage(5761), { ...stage(10000), deduction: off('301', '20') }];
  const first = replay(q, stages.slice(0, 1)).papers.get(stages[0].ref);
  const all = [...replay(q, stages).papers.values()];
  assert.equal(first.gross, all[0].gross);
  assert.equal(all[0].deduction, undefined);
  assert.equal(all[2].deduction.amount, 301n);
  assert.equal(direct.ht, 128213n);
  for (const key of ['ht', 'vat', 'gross']) assert.equal(total(all, key), direct[key]);
  for (const inv of all) assert.equal(total(inv.rows, 'net'), inv.ht);
  assert.equal(S.sum(all, (inv) => inv.rows[2].net), -1234n);
  assert.equal(S.sum(all, (inv) => inv.rows[3].net), -252n);
  assert.throws(() => replay(q, [{ ...stages[0], deduction: off('10') }]), /100 %/);
  assert.throws(() => replay(q, [stage(9900), { ...stage(10000), deduction: off('1100') }]), /encore facturable/);
});

test('MV-002 · les situations suivent les postes nets de l’étude, même aux demi-centimes', () => {
  for (const count of [2, 500]) {
    const rows = Array.from({ length: count }, () => row('Couvertine', '100,01', '20'));
    const q = { ...quote(rows), deductions: [off(String(count), '20')] };
    const base = Progress.basis(q), values = Progress.fresh(base);
    Progress.spread(base, values, null, '5000');
    const report = Progress.calculate(base, null, values);
    const papers = [...replay(q, [stage(5000), stage(10000)]).papers.values()];
    assert.equal(report.current, BigInt(count) * 5000n);
    for (const inv of papers) {
      assert.equal(inv.ht, report.current);
      assert.equal(inv.vat, inv.ht / 5n);
      assert.equal(inv.rows.at(-1).net, -BigInt(count) / 2n);
      assert.equal(total(inv.rows, 'net'), inv.ht);
      assert.ok(inv.rows.slice(0, -1).every((r) => r.net >= 0n));
    }
    for (let i = 0; i < count; i++) assert.equal(papers[0].rows[i].net + papers[1].rows[i].net, 10001n);
  }
});

test('MV-002 · les demi-centimes de TVA se recalculent sur le net, jamais sur une remise isolée', () => {
  const inv = replay(quote([row('Test', '0,06')]), [
    { ...invoice, deduction: off('2') },
  ]).papers.get('FA1');
  assert.equal(inv.ht, 4n);
  assert.equal(inv.vat, 0n);
  assert.equal(inv.gross, 4n);
  const q = { ...quote([wall, row('Petite base', '0,03', '20')]), deductions: [off('2', '20')] };
  const all = [...replay(q, [stage(2000), stage(2500), stage(10000)]).papers.values()];
  assert.equal(total(all, 'ht'), 100001n);
  assert.ok(all.every((inv) => inv.taxes.every((t) => t.ht >= 0n && t.vat >= 0n)));
});

test('MV-002 · aucune option, ligne d’un autre taux ou avance ne finance une déduction excessive', () => {
  for (const deduction of [
    null, [], {}, off(12), off('01'), off('0'), off('-1'), off('12,50'), off('9007199254740992'),
    off('1', '2,1'), off('1', 10), off('1', '10', ''), off('1', '10', 'a\nb'),
    off('1', '10', 'X'.repeat(141)), off('1', '10', ' non normalisé '),
    { ...off('1'), vat: '0' }, off('30001', '20'),
  ]) assert.throws(() => replay(quote(), [{ ...invoice, deduction }]), JSON.stringify(deduction));
  assert.throws(() => replay(quote(), [{ ...deposit, deduction: off('1') }]), /moins-value/);
  assert.throws(() => replay(quote([wall]), [{ ...invoice, deduction: off('100000') }]), /positif/);
  assert.throws(() => replay(quote([wall]), [deposit, { ...invoice, deduction: off('75000') }]), /acomptes/);
  assert.throws(() => replay({ ...quote(), deductions: [off('30001', '20')] }, [invoice]), /même taux/);
  assert.throws(() => replay({ ...quote(), deductions: Array(31).fill(off('1')) }, [invoice]));
});

test('MV-002 · rejeu Dossier-9 sans achats, refus de rétrogradation et écritures nettes par taux', () => {
  const q = { ...quote(), deductions: [off('1000')] };
  const doc = { format: 'BatiCraft/Dossier-9', docs: [q], sites: [], slots: [], purchases: [],
    events: [{ ...invoice, deduction: off('9000') }] };
  const saved = restore(doc);
  assert.deepEqual(JSON.parse(JSON.stringify(saved)), doc);
  assert.throws(() => Sales.init({ ...doc, format: 'BatiCraft/Dossier-8' }));
  assert.throws(() => Sales.init({ format: 'BatiCraft/Dossier-2', docs: [q], events: [] }), /Dossier-9/);
  assert.throws(() => Sales.init({ format: 'BatiCraft/Dossier-2', docs: [quote()], events: doc.events }), /Dossier-9/);
  const reopened = Sales.init(saved);
  const entry = Postings.prepare(reopened.parsed, reopened.inventory, { from: date, to: date });
  assert.equal(entry.issues.length, 0);
  assert.equal(total(entry.rows, 'debit'), 135000n);
  assert.equal(total(entry.rows, 'credit'), 135000n);
  const vat = entry.rows.filter((r) => r.account === Postings.defaults.vatSale);
  assert.equal(total(vat, 'credit'), 15000n);
});

test('MV-002 · le fichier de simulation reprend le signe et protège le motif XML', () => {
  const q = { ...quote(), deductions: [off('625', '20', 'Option <test> & finition')] };
  const inv = replay(q, [{ ...invoice, deduction: off('10000') }]).papers.get('FA1');
  const xml = Einvoice.xml(inv, { billing: 'Adresse fictive', delivery: '', commitment: '' });
  assert.match(xml, /Option &lt;test&gt; &amp; finition/);
  assert.match(xml, /<PrixUnitaireHT>-6.25<\/PrixUnitaireHT>/);
  assert.match(xml, /<PrixUnitaireHT>-100.00<\/PrixUnitaireHT>/);
  assert.match(xml, /<Totaux><HT>1193.75<\/HT>/);
});

test('MV-002 · commande, livraisons partielles et retour évalué au prix net facturé', () => {
  const q = { ...quote([wall]), deductions: [off('10000')] };
  const event = (kind, ref, data) => ({ op: 'delivery', date, ref, data: { kind, quote: 'D1', ...data } });
  const units = (qty) => [{ index: 0, qty }];
  const log = [
    event('order', 'CC1', { snapshot: Fulfilment.basis(q).snapshot }),
    event('ship', 'BL1', { order: 'CC1', lines: units('3000') }),
    event('ship', 'BL2', { order: 'CC1', lines: units('7000') }),
    event('return', 'RT1', { order: 'CC1', invoice: 'FA1', slip: 'BL1', lines: units('1000') }),
  ];
  const bill = { ...invoice, deduction: off('5000') };
  const b = replay(q, [bill], log);
  const db = Supply.replay(log, [], [q], undefined, b);
  const order = db.deliveries.orders.get('D1');
  assert.equal(order.total.gross, 99000n);
  assert.equal(order.slips[0].gross, 29700n);
  assert.equal(total(order.slips, 'gross'), order.total.gross);
  assert.equal(b.papers.get('FA1').gross, 93500n);
  assert.equal(order.returns[0].ht, 8500n);
  assert.equal(order.returns[0].gross, 9350n);
  const altered = { ...q, deductions: [off('9000')] };
  assert.throws(() => Supply.replay(log, [], [altered], undefined, b), /diffèrent/);
});

test('FAC-005 · deux demi-centimes d’acompte ne dépassent jamais la situation', () => {
  const q = { ...quote([row('Mur', '1100', '20'), { ...optional, price: '500' }]),
    deductions: [off('10000', '20')] };
  const advances = [{ ...deposit, amount: '39999' }, { ...deposit, ref: 'AC2', amount: '80001' }];
  const first = { ...stage(5000), policy: 'proportional', depositBasis: 'gross' };
  const last = { ...stage(10000), policy: 'proportional' };
  for (const start of [first, { ...stage(5000), policy: 'proportional' }]) {
    const { papers } = replay(q, [...advances, start, last]);
    const stages = [papers.get(start.ref), papers.get(last.ref)];
    for (const s of stages) {
      assert.equal(s.gross, 60000n);
      assert.equal(s.deposit, 60000n);
      assert.equal(s.due, 0n);
    }
    for (const a of advances)
      assert.equal(total(stages.flatMap(s=>s.advances).filter(x=>x.ref===a.ref),'amount'),BigInt(a.amount));
  }
  assert.throws(() => replay(q, [...advances, first, { ...last, deduction: off('1', '20') }]), /acomptes/);
  assert.throws(() => replay(q, [...advances, first, { ...last, depositBasis: 'gross' }]), /répartition/);
  assert.throws(() => replay(q, [...advances, { ...first, depositBasis: 'autre' }]), /répartition/);
  assert.throws(() => replay(q, [first]), /Aucun acompte/);
});

test('FAC-005 · préserver les anciens arrondis et répartir le cumul sur les nouvelles pièces', () => {
  const q = quote([row('Mur', '1000', '20')]);
  const advances = [{ ...deposit, amount: '39999' }, { ...deposit, ref: 'AC2', amount: '60001' }];
  const start = { ...stage(5000), policy: 'proportional' };
  const end = { ...stage(10000), policy: 'proportional' };
  const old = replay(q, [...advances, start, end]);
  assert.equal(old.papers.get(start.ref).deposit, 50001n);
  assert.equal(old.papers.get(end.ref).deposit, 49999n);
  const events = [...advances, { ...start, depositBasis: 'gross' }, end];
  const next = replay(q, events);
  assert.equal(next.papers.get(start.ref).deposit, 50000n);
  assert.equal(next.papers.get(end.ref).deposit, 50000n);
  const saved = {format:'BatiCraft/Dossier-9',docs:[q],events,sites:[],slots:[],purchases:[]};
  const copy = restore(saved);
  assert.equal(copy.events[2].depositBasis, 'gross');
  assert.equal(copy.format, saved.format);
  assert.throws(() => restore({...saved,format:'BatiCraft/Dossier-2'}));
});
