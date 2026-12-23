// Situations HT autonomes, avec le pont Rust et le journal relus comme dans l'application.
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { test } from 'node:test';
import { runInNewContext } from 'node:vm';
const load = (name, encoding = 'utf8') =>
  readFile(new URL('../' + name, import.meta.url), encoding);
const { instance } = await WebAssembly.instantiate(await load('target/bridge.wasm', null), {});
const scripts = await Promise.all(
  ['acceptance', 'consumer', 'france', 'ledger', 'supply', 'progress', 'app'].map((f) =>
    load('ui/' + f + '.js'),
  ),
);
const source = scripts.join('\n').replace(/\nstart\(\);\s*$/, '');
const { Progress, Supply, SalesBook, demo, line, group } = runInNewContext(
  source + '\nwasm=bridge; ({Progress,Supply,SalesBook,demo,line,group});',
  {
    bridge: instance.exports,
    document: { querySelectorAll: () => [], getElementById: () => ({}), addEventListener() {} },
    window: { location: { hash: '' }, addEventListener() {} },
  },
);
const date = '2026-03-05';
const row = (price, disc = '0') => ({ ...line(), price, disc, name: 'Travaux' });
const quote = {
  ...demo(),
  date,
  groups: [
    group('Préparation', [row('500'), row('1000', '50')]),
    group('Pose', [row('3000'), { ...row('900'), option: true }]),
  ],
};
const base = Progress.basis(quote);
const fresh = () => Progress.fresh(base);
const all = (rate) => {
  const values = fresh();
  Progress.spread(base, values, '', rate);
  return values;
};
const event = (values, index, kind = 'draft') => ({
  op: 'progressStudy',
  ref: 'ET-' + index,
  date,
  data: { source: quote.ref, kind, base: index === 1 ? base : null, values },
});
const replay = (...log) => Supply.replay(log, [], [quote]).progress.studies.get(quote.ref);
test('FAC-006 · corriger un brouillon puis reporter le cumul retenu', () => {
  const first = event(all('4000'), 1),
    correction = event(all('3500'), 2);
  const previous = replay(first, correction);
  assert.equal(previous.pending.rates[0], '3500');
  assert.equal(previous.prior, null);
  const carry = event(all('3500'), 3, 'carry');
  const next = replay(first, correction, carry, event(all('6000'), 4));
  assert.equal(next.history[0].current, 160000n);
  assert.equal(next.history[1].current, 140000n);
  assert.equal(next.history[3].delta, 100000n);
  assert.equal(next.prior.rates[1], '3500');
  assert.throws(() => replay(first, correction, carry, event(all('3400'), 4)), /inférieur/);
});
test('FAC-012 · une tranche à 60 %, puis un taux global sur tous les postes non optionnels', () => {
  const values = fresh();
  Progress.spread(base, values, '1', '6000');
  assert.deepEqual([...values.rates], ['6000', '6000', '0']);
  assert.equal(Progress.calculate(base, null, values).current, 60000n);
  Progress.spread(base, values, '', '7000');
  assert.deepEqual([...values.rates], ['7000', '7000', '7000']);
  assert.equal(Progress.calculate(base, null, values).current, 280000n);
});
test('FAC-008 · assiette de 1 000 € exécutés et compte prorata de −20 €', () => {
  const result = Progress.calculate(base, null, { ...all('2500'), prorata: '200' });
  assert.equal(result.current, 100000n);
  assert.equal(result.prorata, -2000n);
  assert.equal(result.balance, 98000n);
});
test('FAC-013 · seul un avenant de 500 € avance à 20 % après le premier report', () => {
  const first = event(all('4000'), 1, 'carry');
  const add = { ...all('4000'), extras: [{ name: 'Option retenue', net: '50000', rate: '2000' }] };
  const next = event(add, 2, 'carry');
  const study = replay(first, next);
  assert.equal(study.history[1].delta, 10000n);
  assert.equal(study.history[1].current, 170000n);
  assert.throws(() => replay(first, next, event(all('8000'), 3)), /avenants/);
  assert.throws(
    () => replay(first, next, event({ ...add, extras: [{ ...add.extras[0], net: '75000' }] }, 3)),
    /conserve/,
  );
});
test('FAC-016, FIN-001 · décompte à 4 000 €, part directe et titulaire rapprochés', () => {
  const fields = {
    ...all('10000'),
    extras: [{ name: 'Complément', net: '25000', rate: '10000' }],
    credit: '5000',
    advance: '20000',
    direct: '35000',
    recipient: 'Entreprise fictive',
  };
  const r = Progress.calculate(base, null, fields);
  assert.equal(r.complete, true);
  assert.equal(r.market, 400000n);
  assert.equal(r.extra, 25000n);
  assert.equal(r.balance, 400000n);
  assert.equal(r.direct, 35000n);
  assert.equal(r.holder, 365000n);
  assert.equal(r.direct + r.holder, r.balance);
  assert.throws(() => Progress.calculate(base, null, { ...fields, direct: '400001' }), /dépasse/);
  assert.throws(() => Progress.calculate(base, null, { ...fields, recipient: '' }), /bénéficiaire/);
});
test('La préparation laisse les situations émises et le devis intacts', () => {
  const ledger = SalesBook.replay(
    instance.exports,
    [quote],
    [
      {
        op: 'progress',
        quote: quote.ref,
        date,
        ref: 'ST-01',
        party: 'C1',
        first: date,
        count: 1,
        bps: 3000,
      },
    ],
  );
  const original = JSON.stringify(quote);
  const inventory = Supply.replay([event(all('6000'), 1)], [], [quote], 0, ledger);
  assert.equal(ledger.papers.size, 1);
  assert.equal(Progress.issued(ledger, quote.ref).ht, 120000n);
  assert.equal(ledger.chains.get(quote.ref).progress, 3000);
  assert.equal(JSON.stringify(quote), original);
  assert.ok(inventory.sources.has(quote.ref));
  assert.throws(() => replay(event({ ...fresh(), unwanted: true }, 1)), /Structure/);
  assert.throws(() => replay(event({ ...fresh(), rates: ['1'] }, 1)), /nombre de postes/);
});
