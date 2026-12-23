// Exécuter avec node --test tests/einvoice.mjs après compilation du pont.
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { test } from 'node:test';
import { runInNewContext } from 'node:vm';
const load = (path, encoding = 'utf8') =>
  readFile(new URL('../' + path, import.meta.url), encoding);
const { instance } = await WebAssembly.instantiate(await load('target/bridge.wasm', null), {});
const [app, ...scripts] = await Promise.all(
  ['app', 'acceptance', 'consumer', 'france', 'ledger', 'supply', 'einvoice'].map((f) =>
    load('ui/' + f + '.js'),
  ),
);
const {
  SalesBook,
  Supply,
  Einvoice: E,
} = runInNewContext(
  [
    app.match(/^const vat = .*$/m)[0],
    app.match(/function scaled\([^]*?\n\}/)[0],
    ...scripts,
    '({SalesBook,Supply,Einvoice})',
  ].join('\n'),
  { wasm: instance.exports },
);

const date = '2026-03-05',
  party = 'CLIENT';
const quote = (ref) => ({
  ref,
  date,
  client: 'Client fictif',
  business: 'Entreprise fictive',
  groups: [
    {
      name: 'Isolation',
      rows: [
        {
          name: 'Plaque <M> & fixation',
          ref: 'P-01',
          unit: 'm²',
          q: '12,5',
          price: '12,00',
          disc: '5',
          tax: '10',
        },
        {
          name: 'Forfait',
          ref: 'P-02',
          unit: 'forfait',
          q: '1',
          price: '100',
          disc: '0',
          tax: '20',
        },
      ],
    },
  ],
});
const invoice = (ref, quote) => ({ ref, op: 'invoice', quote, party, date, first: date, count: 1 });
const docs = [quote('D1'), quote('D2')];
const ledger = SalesBook.replay(instance.exports, docs, [invoice('F1', 'D1'), invoice('F2', 'D2')]);
const contact = (source, ref, billing) => ({
  op: 'contact',
  source,
  ref,
  date,
  billing,
  delivery: 'Livraison ' + source,
  rep: '',
  custom: '',
});
const start = [contact('D1', 'TI-01', 'Site A'), contact('D2', 'TI-02', 'Site B')];
const replay = (...changes) => Supply.replay([...start, ...changes], [], docs, undefined, ledger);
const ctx = E.context(ledger.papers.get('F1'), replay());
const publicOrder = E.route(ctx.target, true, 'ENG-25');
const filed = { ...E.transition(ctx, 'filed', date, publicOrder), ref: 'DEP-1' };

test('EDI-001 et EDI-004 · XML interne, montants de la pièce et lignes du marché', () => {
  const text = E.xml(ctx.inv, ctx.target);
  assert.match(text, /<BatiCraftSimulation /);
  assert.match(text, /<HT>242\.50<\/HT><TVA>34\.25<\/TVA><TTC>276\.75<\/TTC>/);
  assert.match(text, /<QuantiteMarche>12\.5<\/QuantiteMarche><Unite>m²<\/Unite>/);
  assert.match(
    text,
    /<RemisePourcent>5\.00<\/RemisePourcent><TauxTVA>10\.00<\/TauxTVA><HT>142\.50<\/HT>/,
  );
  assert.ok(text.includes('Plaque &lt;M&gt; &amp; fixation'));
  assert.throws(() => E.xml({ ...ctx.inv, gross: 1n }, ctx.target), /Écart/);
  assert.throws(() => E.xml(ctx.inv, { ...ctx.target, billing: '\u0000' }), /XML/);
  assert.throws(
    () => E.xml({ ...ctx.inv, taxes: ctx.inv.taxes.map((t) => ({ ...t, rate: '0' })) }, ctx.target),
    /ventilation/,
  );
});
test('EDI-002 · engagement explicite pour le scénario de commande publique', () => {
  assert.throws(() => E.route(ctx.target, true, '  '), /engagement/);
  assert.match(E.xml(ctx.inv, publicOrder), /<Engagement>ENG-25<\/Engagement>/);
  assert.equal(E.route(ctx.target, false, 'ENG-25').commitment, '');
  assert.throws(() => E.xml(ctx.inv, { ...ctx.target, billing: '' }), /adresse/);
});
test('EDI-003 · deux établissements du même client, adresse du premier dépôt figée', () => {
  const db = replay(filed, contact('D1', 'TI-03', 'Nouveau site'));
  assert.equal(db.contacts.get('D1').billing, 'Nouveau site');
  const first = E.context(ctx.inv, db),
    second = E.context(ledger.papers.get('F2'), db);
  assert.equal(first.target.billing, 'Site A');
  assert.equal(second.target.billing, 'Site B');
  assert.equal(E.xml(first.inv, first.target), E.xml(ctx.inv, publicOrder));
  assert.throws(() => replay({ ...filed, billing: 'Site B' }), /adresse/);
});
test('PFA-001 · chronologie du dépôt puis du rejet, motif obligatoire et doublons refusés', () => {
  const sent = E.context(ctx.inv, replay(filed));
  const rejected = {
    ...E.transition(sent, 'rejected', '2026-03-06', sent.target, 'Code de service fictif'),
    ref: 'DEP-2',
  };
  assert.equal(replay(filed, rejected).filings.length, 2);
  assert.throws(() => E.transition(sent, 'filed', date, sent.target), /seule/);
  assert.throws(() => E.transition(sent, 'rejected', date, sent.target, '  '), /motif/);
  assert.throws(() => replay(rejected), /rejet/);
  assert.throws(() => replay(filed, { ...rejected, reason: '' }), /motif/);
  assert.throws(() => replay(filed, { ...rejected, commitment: 'MODIF' }), /rejet/);
  assert.throws(() => replay({ ...filed, date: '2026-03-07' }, rejected), /rejet/);
  assert.throws(() => replay(filed, rejected, { ...filed, ref: 'DEP-3' }), /déjà/);
  assert.throws(() => replay(filed, rejected, { ...rejected, ref: 'DEP-3' }), /rejet/);
});
test('Situation · HT de la période et acompte au prorata, XML indépendant du solde courant', () => {
  const events = [
    {
      op: 'deposit',
      ref: 'A1',
      party,
      quote: 'D1',
      amount: '1000',
      mode: 'Virement',
      memo: '',
      date,
      cashed: date,
    },
    { ...invoice('S1', 'D1'), op: 'progress', bps: 3000, policy: 'proportional' },
    { ...invoice('S2', 'D1'), op: 'progress', bps: 7000, policy: 'proportional' },
  ];
  const situation = SalesBook.replay(instance.exports, docs, events).papers.get('S2');
  const xml = E.xml(situation, ctx.target);
  assert.ok(
    xml.includes(
      '<PrecedentPourcent>30.00</PrecedentPourcent><CumulePourcent>70.00</CumulePourcent>',
    ),
  );
  assert.ok(xml.includes('<HT>97.00</HT>'));
  assert.ok(xml.includes('<Acomptes>4.00</Acomptes>'));
  assert.equal(E.xml({ ...situation, balance: 0n }, ctx.target), xml);
});
