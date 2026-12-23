// Exécuter avec node --test tests/fulfilment.mjs après compilation du pont.
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { test } from 'node:test';
import { runInNewContext } from 'node:vm';
const load = (path, encoding = 'utf8') =>
  readFile(new URL('../' + path, import.meta.url), encoding);
const { instance } = await WebAssembly.instantiate(await load('target/bridge.wasm', null), {});
const [app, ...scripts] = await Promise.all(
  [
    'app',
    'acceptance',
    'consumer',
    'france',
    'ledger',
    'supply',
    'tender',
    'fulfilment',
    'einvoice',
  ].map((f) => load('ui/' + f + '.js')),
);
const {
  SalesBook,
  Supply,
  Fulfilment: F,
  Einvoice: E,
} = runInNewContext(
  [
    app.match(/^const vat = .*$/m)[0],
    app.match(/function scaled\([^]*?\n\}/)[0],
    ...scripts,
    '({SalesBook,Supply,Fulfilment,Einvoice})',
  ].join('\n'),
  { wasm: instance.exports },
);

const date = '2026-03-05',
  party = 'CLIENT';
const row = {
  name: 'Plaque de plâtre',
  ref: 'P-01',
  unit: 'u',
  q: '5',
  price: '10',
  disc: '0',
  tax: '20',
};
const text = {
  name: 'Entrée côté cour',
  ref: '',
  unit: 'forfait',
  q: '1',
  price: '0',
  disc: '0',
  tax: '20',
  textOnly: true,
};
const quote = {
  ref: 'D1',
  date,
  client: 'Client fictif',
  business: 'Entreprise fictive',
  title: 'Isolation',
  site: 'Site A',
  groups: [{ name: 'Isolation', rows: [text, row, { ...row, option: true }] }],
};
const event = (ref, kind, data = {}) => ({
  op: 'delivery',
  date,
  ref,
  data: { kind, quote: quote.ref, ...data },
});
const order = event('CC-1', 'order', { snapshot: F.basis(quote).snapshot });
const ship = (ref, qty) => event(ref, 'ship', { order: order.ref, lines: [{ index: 1, qty }] });
const shipments = [order, ship('BL-1', '3000'), ship('BL-2', '2000')];
const returned = event('RT-1', 'return', {
  order: order.ref,
  slip: 'BL-1',
  invoice: 'FA-1',
  lines: [{ index: 1, qty: '2000' }],
});
const ledger = (...events) =>
  SalesBook.replay(instance.exports, [quote], events, [...shipments, returned]);
const invoice = {
  ref: 'FA-1',
  op: 'invoice',
  quote: quote.ref,
  party,
  date,
  first: date,
  count: 1,
};
const deposit = {
  ref: 'AC-1',
  op: 'deposit',
  quote: quote.ref,
  party,
  date,
  cashed: date,
  mode: 'Virement',
  memo: '',
  amount: '500',
};
const credit = {
  ref: 'AV-1',
  op: 'credit',
  quote: quote.ref,
  party,
  date,
  source: 'FA-1',
  reason: 'Retour client',
  amount: '2400',
  returnRef: 'RT-1',
};
const replay = (events, book = ledger(), existing = events.length) =>
  Supply.replay(events, [], [quote], existing, book);
test('FAC-001 · devis, commande client, deux bons puis facture unique après livraison intégrale', () => {
  const partial = replay(shipments.slice(0, 2));
  assert.ok(partial.deliveries.sources.has(quote.ref));
  assert.equal(partial.deliveries.orders.get(quote.ref).lines[1].shipped, 3000n);
  assert.throws(() => F.validate(partial.deliveries, ledger(invoice)), /livraisons/);
  const completed = replay(shipments, ledger(invoice));
  const order = completed.deliveries.orders.get(quote.ref);
  assert.equal(order.total.ht, 5000n);
  assert.equal(order.total.gross, 6000n);
  assert.equal(order.slips[0].gross, 3600n);
  assert.equal(order.slips[1].gross, 2400n);
  assert.equal(completed.moves.length, 0);
  assert.throws(() => replay([...shipments, ship('BL-3', '1')]), /maximale/);
  assert.throws(() => replay([shipments[0]], ledger(invoice), 0), /déjà facturé/);
  assert.throws(
    () => replay(shipments, ledger({ ...invoice, op: 'progress', bps: 5000 })),
    /directe/,
  );
  assert.throws(
    () =>
      replay([...shipments.slice(0, 2), { ...shipments[2], date: '2026-03-06' }], ledger(invoice)),
    /antérieure/,
  );
});
test('FAC-002 · retour de deux pièces, montant TTC et avoir sur la bonne facture', () => {
  const db = replay([...shipments, returned], ledger(invoice, credit));
  const record = db.deliveries.returns.get('RT-1');
  assert.equal(record.gross, 2400n);
  assert.equal(record.invoice, credit.source);
  assert.equal(ledger(invoice, credit).papers.get('AV-1').returnRef, record.ref);
  assert.throws(
    () => replay([...shipments, returned], ledger(invoice, { ...credit, amount: '1200' })),
    /reprendre/,
  );
  assert.throws(() => replay(shipments, ledger(invoice, credit)), /reprendre/);
  assert.throws(
    () => replay([...shipments, returned, { ...returned, ref: 'RT-2' }], ledger(invoice)),
    /maximale/,
  );
  assert.throws(
    () => replay([...shipments, returned], ledger(invoice, credit, { ...credit, ref: 'AV-2' })),
    /fois/,
  );
  assert.throws(
    () => replay([...shipments, returned], ledger({ ...deposit, amount: '5000' }, invoice)),
    /dépassent/,
  );
});
test('FAC-014 · un acompte versé avant commande n’est déduit que sur la facture', () => {
  const first = replay([order], ledger(deposit), 0);
  assert.equal(first.deliveries.orders.get(quote.ref).total.gross, 6000n);
  const sold = ledger(deposit, invoice);
  const db = replay(shipments, sold);
  const inv = sold.papers.get(invoice.ref);
  assert.equal(inv.deposit, 500n);
  assert.equal(inv.gross, 6000n);
  assert.equal(inv.due, 5500n);
  assert.equal(db.deliveries.orders.get(quote.ref).total.gross, inv.gross);
  assert.throws(() => replay([...shipments, order]), /double/);
});
test('EDI-005 · deux bons reportés sur la même ligne, sans quantité sur le libellé de note', () => {
  const sold = ledger(invoice),
    state = replay(shipments, sold).deliveries;
  const inv = sold.papers.get(invoice.ref);
  const xml = E.xml(inv, { billing: 'Site A', delivery: 'Cour', commitment: '' }, state);
  const lines = xml.split('<Ligne numero=');
  assert.equal(lines.length, 3);
  assert.ok(!lines[1].includes('<Bon>'));
  assert.ok(lines[2].includes('<Bon>BL-1</Bon><Quantite>3</Quantite>'));
  assert.ok(lines[2].includes('<Bon>BL-2</Bon><Quantite>2</Quantite>'));
  assert.ok(xml.includes('<Totaux><HT>50.00</HT>'));
});
test('Relecture · rejeter une altération de la commande et une double ligne dans un BL', () => {
  const changed = {
    ...quote,
    groups: [{ name: 'Isolation', rows: [text, { ...row, price: '11' }] }],
  };
  assert.throws(() => Supply.replay(shipments, [], [changed], undefined, ledger()), /diffèrent/);
  assert.throws(
    () =>
      replay([
        order,
        event('BL-X', 'ship', {
          order: order.ref,
          lines: [
            { index: 1, qty: '1000' },
            { index: 1, qty: '1000' },
          ],
        }),
      ]),
    /numéros/,
  );
  assert.throws(
    () =>
      replay([
        order,
        event('BL-X', 'ship', { order: order.ref, lines: [{ index: 0, qty: '1000' }] }),
      ]),
    /maximale/,
  );
});
test('Arrondis des livraisons partielles · le dernier bon complète le cumul sans écart', () => {
  const q = {
    ...quote,
    groups: [{ name: 'Isolation', rows: [text, { ...row, price: '0,17', disc: '17,5' }] }],
  };
  const start = event('CC-1', 'order', { snapshot: F.basis(q).snapshot });
  const docs = Supply.replay([start, ...shipments.slice(1)], [], [q]);
  const result = docs.deliveries.orders.get(q.ref);
  assert.equal(result.slips[0].gross + result.slips[1].gross, result.total.gross);
});

function fractionalReturn(count) {
  const q = {
    ...quote,
    groups: [{ name: 'Isolation', rows: [text, { ...row, q: '3', price: '10,01' }] }],
  };
  const purchases = [
    event('CC-1', 'order', { snapshot: F.basis(q).snapshot }),
    ship('BL-1', '3000'),
    ...Array.from({ length: count }, (_, i) =>
      event('RT-' + (i + 1), 'return', {
        ...returned.data,
        lines: [{ index: 1, qty: '1000' }],
      }),
    ),
  ];
  const book = (...events) => SalesBook.replay(instance.exports, [q], events, purchases);
  const review = (ledger) => Supply.replay(purchases, [], [q], undefined, ledger).deliveries;
  return { book, review };
}
test('FAC-002 · le HT et la TVA de trois avoirs reprennent chaque bon au centime près', () => {
  const { book, review } = fractionalReturn(3);
  const credits = ['1202', '1201', '1201'].map((amount, i) => ({
    ...credit,
    ref: 'AV-' + (i + 1),
    returnRef: 'RT-' + (i + 1),
    amount,
  }));
  const posted = book(invoice, ...credits);
  const returns = review(posted).returns;
  const source = posted.papers.get(invoice.ref);
  assert.equal(source.ht, 3003n);
  assert.equal(source.vat, 601n);
  assert.equal(source.credited, 3604n);
  for (const e of credits) {
    const p = posted.papers.get(e.ref);
    const slip = returns.get(e.returnRef);
    assert.equal(p.ht, 1001n);
    assert.equal(p.ht, slip.ht);
    assert.equal(p.gross, slip.gross);
    assert.equal(p.vat, e === credits[0] ? 201n : 200n);
    assert.equal(p.taxes.length, 1);
    assert.deepEqual({ ...p.taxes[0] }, { rate: '20', ht: p.ht, vat: p.vat, ttc: p.gross });
  }
  assert.deepEqual({ ...posted.creditRoom.get(invoice.ref) }, { ht: 0n, vat: 0n });
  assert.throws(() => SalesBook.replay(instance.exports, [quote], [invoice, credit]), /reprendre/);
});
test('FAC-002 · les avoirs manuels suivants se partagent exactement le reliquat HT et TVA', () => {
  const { book, review } = fractionalReturn(1);
  const linked = { ...credit, amount: '1202' };
  const { returnRef, ...manual } = { ...credit, ref: 'AV-2', amount: '2402' };
  const posted = book(
    invoice,
    linked,
    { ...manual, amount: '1' },
    { ...manual, ref: 'AV-3', amount: '2401' },
  );
  review(posted);
  const a = posted.papers.get('AV-2'),
    b = posted.papers.get('AV-3');
  assert.equal(a.ht + b.ht, 2002n);
  assert.equal(a.vat + b.vat, 400n);
  assert.deepEqual({ ...posted.creditRoom.get(invoice.ref) }, { ht: 0n, vat: 0n });
  // Un avoir manuel ou un acompte antérieur de 24,02 € a déjà absorbé
  // 4,01 € de TVA. Il ne reste que 2,00 € pour un retour qui en exige 2,01 €.
  for (const prior of [
    [invoice, manual],
    [{ ...deposit, amount: '2402' }, invoice],
  ]) {
    assert.throws(() => book(...prior, linked), /HT|TVA/);
    assert.throws(() => review(book(...prior)), /HT|TVA/);
  }
});
