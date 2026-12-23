// REG-010 · Relance de groupe, sans transmission ni changement des soldes.
import { readFile } from 'node:fs/promises';
import { runInNewContext } from 'node:vm';
import { test } from 'node:test';
import assert from 'node:assert/strict';
const load = (name, type = 'utf8') => readFile(new URL('../' + name, import.meta.url), type);
const { instance } = await WebAssembly.instantiate(await load('target/bridge.wasm', null), {});
const names = [
  'acceptance',
  'consumer',
  'france',
  'ledger',
  'invoice-batch',
  'sales',
  'supply',
  'hub',
  'workspaces',
  'versions',
  'quotes',
  'follow-up',
  'invoice-print',
  'collection',
  'variants',
  'app',
];
const scripts = await Promise.all(names.map((n) => load('ui/' + n + '.js')));
const { C, S, open, save } = runInNewContext(
  scripts.join('\n').replace(/\nstart\(\);\s*$/, '') +
    '\nwasm=bridge; storeDoc=()=>false; ({C:Collection,S:Sales,open(x){docs=Sales.load(x);doc=docs[0]},save(){return JSON.parse(Sales.serialize())}})',
  {
    bridge: instance.exports,
    document: { querySelectorAll: () => [], getElementById: () => ({}), addEventListener() {} },
    window: { location: { hash: '' }, addEventListener() {} },
  },
);
const date = '2026-10-10',
  today = '2026-11-05',
  party = 'C1';
const q = {
  ref: 'DV1',
  date,
  title: 'Clôture',
  site: 'Reims',
  client: 'Frédéric',
  business: 'Entreprise fictive',
  notes: '',
  image: '',
  groups: [
    {
      name: 'Mur',
      option: false,
      rows: [
        {
          name: 'Mur',
          ref: '',
          q: '10',
          price: '100',
          tax: '20',
          disc: '0',
          unit: 'ml',
          option: false,
          hidden: false,
        },
      ],
    },
  ],
};
const inv = { op: 'invoice', ref: 'FA1', date, quote: q.ref, party, first: date, count: 2 };
const contact = (action = 'sent', next = '', note = 'Confidentiel', kind = 'quote', ref = 'S1') => ({
  op: 'clientTouch',
  ref,
  date,
  data: { action, kind, source: kind === 'quote' ? q.ref : inv.ref, next, note, channel: 'E-mail' },
});
const data = (purchases = [], events = []) => ({
  format: 'BatiCraft/Dossier-9',
  docs: [q],
  events,
  purchases,
  sites: [],
  slots: [],
});
const second = { ...inv, ref: 'FA2', quote: 'DV2' };
const packet = (purchases = [], extra = []) => ({
  ...data(purchases, [inv, second, ...extra]), docs: [q, { ...q, ref: second.quote, title: '<Mur>' }],
});
const groups = (d = today) => C.batches(S.snapshot(), S.supply(), d);
const form = { confirmed: true, next: '2026-11-12', channel: 'Courrier', level: 1 };

test('REG-010 · impayé partiel, échéance future, contrôle des données du courrier et du relevé', () => {
  const payment = { op: 'payment', ref: 'R1', date, cashed: date, mode: 'Virement', memo: '', party,
    amount: '10000', parts: [{ id: 'FA1#1', amount: '10000' }] };
  open(packet([contact('note', '', 'Confidentiel', 'invoice')], [payment]));
  const [g] = groups();
  assert.equal(g.lines.length, 2);
  assert.equal(g.lines[0].amount, 50000n);
  assert.equal(g.lines[1].amount, 60000n);
  const statement = C.statement(g, g.lines, today);
  assert.match(statement, /&lt;Mur&gt;/);
  for (const text of [C.compose(g, g.lines, 0, today), statement]) {
    assert.match(text.replace(/\s/g, ''), /1100,00/);
    assert.doesNotMatch(text, /Confidentiel|10\/11\/2026/);
  }
  assert.doesNotMatch(C.compose(g, [g.lines[0]], 2, today), /FA2/);
});
test('REG-010 · promesse même après une note, suspension, rappel du jour et crédit', () => {
  for (const action of ['promise', 'pause', 'remind']) {
    const row = contact(action, action === 'promise' ? today : '', 'Suivi', 'invoice');
    row.date = today;
    const note = { ...contact('note', '', 'Appel', 'invoice', 'S2'), date: today };
    open(packet([row, note]));
    assert.equal(groups()[0].lines.length, 1);
    assert.equal(groups()[0].lines[0].ref, 'FA2');
  }
  const credit = { ...inv, op: 'credit', ref: 'AV1', reason: 'Retour', source: inv.ref, amount: '5000' };
  open(packet([], [credit]));
  assert.equal(groups().length, 0);
});
test('REG-010 · homonymes, retenues en attente et pièces remplacées', () => {
  open(packet());
  const papers = new Map(S.snapshot().papers), paper = papers.get('FA1');
  const batch = patch => {
    papers.set('FA1', { ...paper, ...patch });
    return C.batches({ papers }, S.supply(), today);
  };
  assert.equal(batch({ party: 'C2' }).length, 2);
  assert.equal(batch({ quote: { ...q, clientAddress: '3 rue des Pins' } }).length, 2);
  assert.equal(batch({ quote: { ...q, clientEmail: 'abc@example.org' } }).length, 2);
  assert.equal(batch({ replacedBy: 'FA3' })[0].lines.length, 1);
  assert.equal(batch({ dues: paper.dues.map(d => ({ ...d, pending: true })) })[0].lines.length, 1);
});
test('REG-010 · lot atomique, confirmation obligatoire, suivi différé et progression graduée', () => {
  const dossier = packet([contact('remind', '', '', 'invoice')]);
  open(dossier);
  const [g] = groups();
  assert.equal(C.suggest(g.lines), 0);
  assert.equal(C.suggest([g.lines[0]]), 1);
  for (const invalid of [{ confirmed: false }, { next: today }, { level: 3 }, { channel: 'Interne' }])
    assert.throws(() => C.prepare(g, g.lines, today, { ...form, ...invalid }));
  assert.throws(() => C.prepare(g, [g.lines[0], g.lines[0]], today, form));
  const events = C.prepare(g, g.lines, today, form);
  assert.equal(events.length, 2);
  assert.notEqual(events[0].ref, events[1].ref);
  assert.throws(() => S.postSupply(events), /stockage/);
  assert.equal(S.supply().log.length, 1);
  open({ ...dossier, purchases: [...dossier.purchases, ...events] });
  assert.equal(groups().length, 0);
  const next = groups(form.next)[0];
  assert.equal(C.suggest(next.lines), 1);
  assert.equal(C.suggest(next.lines.filter(l => l.ref === 'FA1')), 2);
  assert.equal(S.snapshot().papers.get('FA1').balance, 120000n);
  assert.equal(save().events.length, 2);
});
