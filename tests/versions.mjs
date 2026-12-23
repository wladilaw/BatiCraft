// FAC-018, FAC-019, DEV-021 · Reprise d’une facture, remplacement et versions de devis.
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { test } from 'node:test';
import { runInNewContext } from 'node:vm';
const load = (path) => readFile(new URL('../' + path, import.meta.url), path.endsWith('.wasm') ? undefined : 'utf8');
const { instance } = await WebAssembly.instantiate(await load('target/bridge.wasm'), {});
const files = ['acceptance', 'consumer', 'france', 'ledger', 'variants', 'app'];
const source = (await Promise.all(files.map((f) => load('ui/' + f + '.js')))).join('\n').replace(/\nstart\(\);\s*$/, '');
const { SalesBook, line, group, blank } = runInNewContext(
  source + '\nwasm=bridge; ({SalesBook,line,group,blank});',
  {
    bridge: instance.exports,
    document: { querySelectorAll: () => [], getElementById: () => ({}), addEventListener() {} },
    window: { location: { hash: '' }, addEventListener() {} },
  },
);
// Mur de 36 m² à 95 €, couvertines de 20 ml, moins-value de 450 € : 3 530 € HT.
const row = (name, unit, q, price) => ({ ...line(), name, unit, q, price, tax: '20' });
const quote = (ref, coping = ['Couvertine béton', '28'], more = {}) => ({
  ...blank(), ref, date: '2026-12-01', client: 'Mme Exemple', business: 'Maçonnerie fictive',
  groups: [group('Mur', [row('Mur en parpaings', 'm²', '36', '95'), row(coping[0], 'ml', '20', coping[1])])],
  deductions: [{ reason: 'Enduit non réalisé', amount: '45000', rate: '20' }], ...more,
});
const day = (n) => '2026-12-' + String(n).padStart(2, '0');
const invoice = (ref, q, n, more = {}) => ({ op: 'invoice', ref, quote: q, party: 'CL1', date: day(n), first: day(n), count: 1, ...more });
const deposit = (ref, q, n, amount) => ({ op: 'deposit', ref, quote: q, party: 'CL1', date: day(n), amount, mode: 'Virement', memo: '', cashed: day(n) });
const withdraw = (source, q, n, issued, more = {}) => ({ op: 'withdraw', ref: 'RF' + n, source, quote: q, date: day(n), issued: day(issued), client: 'Mme Exemple', gross: '423600', reason: 'Moins-value oubliée', ...more });
const version = (from, to, n) => ({ op: 'version', ref: 'VD' + n, source: from, quote: to, date: day(n) });
const credit = (source, q, n, amount) => ({ op: 'credit', full: true, ref: 'AV' + n, source, quote: q, party: 'CL1', date: day(n), amount, reason: 'Quantité' });
const imputed = (av, n, ...parts) => ({ op: 'payment', ref: 'RG' + av + n, party: 'CL1', date: day(n), cashed: day(n), mode: 'Avoir', credit: av, memo: '',
  amount: String(parts.reduce((s, p) => s + BigInt(p[1]), 0n)), parts: parts.map(([id, amount]) => ({ id, amount })) });
const replay = (docs, ...events) => SalesBook.replay(instance.exports, docs, events);
const tiles = ['Couvertine en tuiles', '46'];

test('FAC-018 · une facture non envoyée est reprise sans avoir et son devis se modifie', () => {
  const before = replay([quote('D1')], invoice('FA1', 'D1', 2));
  assert.equal(before.papers.get('FA1').gross, 423600n);
  // Le devis a changé après la reprise. L’ancienne facture n’est plus rejouée.
  const book = replay([quote('D1', tiles)], invoice('FA1', 'D1', 2), withdraw('FA1', 'D1', 3, 2));
  assert.equal(book.papers.size, 0);
  assert.equal(book.dues.size, 0);
  assert.equal(book.chains.has('D1'), false);
  assert.equal(book.accounts.size, 0);
  assert.deepEqual([...book.dropped].map((e) => [e.source, e.amount, e.reason]), [['FA1', 423600n, 'Moins-value oubliée']]);
  // Le numéro n’a pas servi : il est repris par la facture suivante.
  const again = replay([quote('D1', tiles)], invoice('FA1', 'D1', 2), withdraw('FA1', 'D1', 3, 2), invoice('FA1', 'D1', 4));
  assert.equal(again.papers.get('FA1').gross, 466800n);
  assert.equal([...again.papers.values()].some((p) => p.kind === 'credit'), false);
  const twice = replay([quote('D1')], invoice('FA1', 'D1', 2), withdraw('FA1', 'D1', 3, 2), invoice('FA1', 'D1', 4), withdraw('FA1', 'D1', 5, 4));
  assert.equal(twice.papers.size, 0);
  assert.equal(twice.dropped.length, 2);
});
test('FAC-018 · un numéro suivi d’une autre pièce ne ressert jamais', () => {
  const docs = [quote('D1'), quote('D2')];
  const log = [invoice('FA1', 'D1', 2), invoice('FA2', 'D2', 2), withdraw('FA1', 'D1', 3, 2)];
  assert.ok(replay(docs, ...log).refs.has('FA1'));
  // Reprendre FA2 ensuite ne doit pas libérer rétroactivement le numéro de FA1.
  assert.ok(replay(docs, ...log, withdraw('FA2', 'D2', 4, 2)).refs.has('FA1'));
  assert.throws(() => replay(docs, ...log, invoice('FA1', 'D1', 4)), /déjà utilisée/);
  assert.equal(replay(docs, ...log, invoice('FA3', 'D1', 4)).papers.size, 2);
});
test('FAC-018 · pas de reprise après un règlement, un avoir ou une situation suivante', () => {
  const docs = [quote('D1')];
  const paid = { ...imputed('', 3, ['FA1#1', '100']), mode: 'Virement', credit: '' };
  assert.throws(() => replay(docs, invoice('FA1', 'D1', 2), paid, withdraw('FA1', 'D1', 4, 2)), /Échéance absente/);
  const av = { ...credit('FA1', 'D1', 3, '1000'), full: undefined };
  delete av.full;
  assert.throws(() => replay(docs, invoice('FA1', 'D1', 2), av, withdraw('FA1', 'D1', 4, 2)), /Reprenez d’abord/);
  const stage = (ref, n, bps) => ({ ...invoice(ref, 'D1', n), op: 'progress', bps });
  const two = [stage('ST1', 2, 3000), stage('ST2', 3, 6000)];
  assert.throws(() => replay(docs, ...two, withdraw('ST1', 'D1', 4, 2)), /Reprenez d’abord/);
  const kept = replay(docs, ...two, withdraw('ST2', 'D1', 4, 3), stage('ST2', 5, 5000));
  assert.equal(kept.papers.get('ST2').previous, '30');
  assert.equal(kept.papers.get('ST2').percent, '50');
});
test('FAC-018 · une reprise incohérente rend le journal illisible, jamais muet', () => {
  const docs = [quote('D1'), quote('D2')], fa = invoice('FA1', 'D1', 2);
  for (const bad of [
    withdraw('FA9', 'D1', 3, 2), withdraw('FA1', 'D2', 3, 2), withdraw('FA1', 'D1', 3, 1),
    withdraw('FA1', 'D1', 1, 2), withdraw('FA1', 'D1', 3, 2, { reason: ' ' }),
    withdraw('FA1', 'D1', 3, 2, { gross: '0' }), withdraw('FA1', 'D1', 3, 2, { client: null }),
  ]) assert.throws(() => replay(docs, fa, bad), { name: 'Error' }, JSON.stringify(bad));
  assert.throws(() => replay(docs, withdraw('FA1', 'D1', 3, 2), fa), /introuvable/);
  assert.throws(() => replay(docs, deposit('AC1', 'D1', 2, '1000'), withdraw('AC1', 'D1', 3, 2)), /introuvable/);
});
test('DEV-021 · l’acompte suit la nouvelle version, une seule fois', () => {
  const docs = [quote('D1'), quote('D1-V2', tiles, { date: day(3) })];
  const log = [deposit('AC1', 'D1', 2, '100000'), version('D1', 'D1-V2', 3)];
  const book = replay(docs, ...log);
  assert.equal(book.advancesOf('D1').length, 0);
  assert.equal(book.advancesOf('D1-V2')[0].gross, 100000n);
  assert.equal(book.chains.has('D1-V2'), false);
  assert.equal(book.root('D1-V2'), 'D1');
  assert.equal(book.holder(book.papers.get('AC1')), 'D1-V2');
  const billed = replay(docs, ...log, invoice('FA1', 'D1-V2', 4));
  const fa = billed.papers.get('FA1');
  assert.deepEqual([fa.gross, fa.deposit, fa.due], [466800n, 100000n, 366800n]);
  assert.equal(billed.advancesOf('D1-V2').length, 0);
  assert.throws(() => replay(docs, ...log, invoice('FA1', 'D1', 4)), /remplacé par D1-V2/);
  assert.throws(() => replay(docs, ...log, invoice('FA1', 'D1-V2', 4, { party: 'CL2' })), /autre tiers/);
  // L’acompte s’annule depuis le devis qui le porte.
  const undone = replay(docs, ...log, { op: 'reversal', ref: 'AV9', source: 'AC1', quote: 'D1-V2', party: 'CL1', date: day(5), reason: 'Abandon' });
  assert.equal(undone.advancesOf('D1-V2').length, 0);
});
test('DEV-021 · une version ne remplace ni un devis facturé, ni deux fois, ni en boucle', () => {
  const docs = [quote('D1'), quote('D2'), quote('D3')];
  assert.throws(() => replay(docs, invoice('FA1', 'D1', 2), version('D1', 'D2', 3)), /déjà facturé/);
  assert.throws(() => replay(docs, invoice('FA1', 'D2', 2), version('D1', 'D2', 3)), /facturé ou remplacé/);
  assert.throws(() => replay(docs, version('D1', 'D2', 3), version('D1', 'D3', 4)), /facturé ou remplacé/);
  assert.throws(() => replay(docs, version('D1', 'D2', 3), version('D2', 'D1', 4)), /introuvable/);
  assert.throws(() => replay(docs, version('D1', 'D9', 3)), /introuvable/);
  const chain = replay(docs, deposit('AC1', 'D1', 2, '5000'), version('D1', 'D2', 3), version('D2', 'D3', 4));
  assert.equal(chain.root('D3'), 'D1');
  assert.equal(chain.advancesOf('D3')[0].ref, 'AC1');
});
test('FAC-019 · la facture reçue est annulée et remplacée, acompte et règlement compris', () => {
  const docs = [quote('D1'), quote('D1-V2', tiles, { date: day(5) })];
  const cash = { ...imputed('', 4, ['FA1#1', '200000']), mode: 'Virement', credit: '' };
  const log = [deposit('AC1', 'D1', 2, '100000'), invoice('FA1', 'D1', 3), cash,
    credit('FA1', 'D1', 5, '323600'), version('D1', 'D1-V2', 5), invoice('FA2', 'D1-V2', 5, { replaces: 'FA1' }),
    imputed('AV5', 5, ['FA1#1', '123600']), { ...imputed('AV5', 5, ['FA2#1', '200000']), ref: 'RG-FA2' }];
  const book = replay(docs, ...log);
  const [old, av, fa] = ['FA1', 'AV5', 'FA2'].map((r) => book.papers.get(r));
  assert.equal(old.balance, 0n);
  assert.equal(old.replacedBy, 'FA2');
  assert.deepEqual([av.gross, av.deposit, av.due, av.balance], [423600n, 100000n, 323600n, 0n]);
  assert.deepEqual([fa.gross, fa.deposit, fa.due, fa.paid, fa.balance], [466800n, 100000n, 366800n, 200000n, 166800n]);
  assert.deepEqual({ ...fa.replaces }, { ref: 'FA1', date: day(3), credit: 'AV5' });
  // Ventes nettes : la nouvelle facture seule, au centime.
  const net = [...book.papers.values()].filter((p) => p.kind !== 'deposit')
    .reduce((s, p) => s + (p.kind === 'credit' ? -p.ht : p.ht), 0n);
  assert.equal(net, 389000n);
  assert.throws(() => replay(docs, ...log.slice(0, 4), invoice('FA2', 'D1-V2', 5, { replaces: 'FA1' })), /même devis|version/i);
  assert.throws(() => replay(docs, invoice('FA1', 'D1', 3), invoice('FA2', 'D1-V2', 5, { replaces: 'FA1' })), /annulée/);
});
test('FAC-019 · l’annulation totale exige une facture directe entière et sans avoir', () => {
  const docs = [quote('D1')], fa = invoice('FA1', 'D1', 2);
  assert.throws(() => replay(docs, fa, credit('FA1', 'D1', 3, '423599')), /totalité/);
  assert.throws(() => replay(docs, fa, { ...credit('FA1', 'D1', 3, '423600'), full: 'oui' }), /totalité/);
  const partial = { ...credit('FA1', 'D1', 3, '1000') };
  delete partial.full;
  assert.throws(() => replay(docs, fa, partial, { ...credit('FA1', 'D1', 4, '422600'), ref: 'AV4' }), /totalité/);
  // Après annulation, le même devis peut être facturé à nouveau.
  const book = replay(docs, fa, credit('FA1', 'D1', 3, '423600'), invoice('FA2', 'D1', 4, { replaces: 'FA1' }));
  assert.equal(book.papers.get('FA2').due, 423600n);
});

test('FAC-018 · reprendre deux situations successives puis réimputer les acomptes au centime', () => {
  const docs = [quote('D1')];
  const stage = (ref, n, bps, first = false) => ({
    ...invoice(ref, 'D1', n), op: 'progress', bps, policy: 'proportional',
    ...(first ? { depositBasis: 'gross' } : {}),
  });
  const issued = [deposit('AC1', 'D1', 2, '39999'), deposit('AC2', 'D1', 2, '80001'),
    stage('ST1', 3, 3000, true), stage('ST2', 4, 6000)];
  assert.throws(() => replay(docs, ...issued, withdraw('ST1', 'D1', 5, 3), withdraw('ST2', 'D1', 6, 4)));
  const log = [...issued, withdraw('ST2', 'D1', 5, 4), withdraw('ST1', 'D1', 6, 3)];
  const updated = replay(docs, ...log, stage('ST1', 7, 5000, true), stage('ST2', 8, 10000));
  assert.equal(updated.dropped.length, 2);
  assert.equal(updated.papers.get('ST1').deposit, 60000n);
  assert.equal(updated.papers.get('ST2').deposit, 60000n);
  assert.equal(updated.papers.get('ST1').due + updated.papers.get('ST2').due, 303600n);
});

test('DEV-021 · une version intermédiaire ne permet pas de facturer avant le versement ou la correction', () => {
  const docs = [quote('D1'), quote('D2'), quote('D3')];
  const log = [deposit('AC1', 'D1', 4, '10000'), version('D1', 'D2', 5)];
  assert.throws(() => replay(docs, ...log, version('D2', 'D3', 2), invoice('FA3', 'D3', 3)), /version/);
  const fixed = [invoice('FA1', 'D1', 4), credit('FA1', 'D1', 5, '423600'), version('D1', 'D2', 5)];
  assert.throws(() => replay(docs, ...fixed, invoice('FA2', 'D2', 2, { replaces: 'FA1' })), /date/);
  assert.equal(replay(docs, ...fixed, invoice('FA2', 'D2', 5, { replaces: 'FA1' })).papers.get('FA2').due, 423600n);
});

test('FAC-019 · acompte couvrant la correction, garder 200 € d’avoir sans imputation vide', async () => {
  const corrected = quote('D2', tiles, {
    corrects: { invoice: 'FA1', reason: 'Quantités réduites' },
    groups: [group('Mur', [row('Mur', 'm²', '10', '100')])],
    deductions: [],
  });
  const docs = [quote('D1'), corrected];
  const paid = { ...imputed('', 4, ['FA1#1', '20000']), ref: 'R1', mode: 'Virement', credit: '' };
  const events = [deposit('AC1', 'D1', 2, '120000'), invoice('FA1', 'D1', 3), paid];
  const preview = (list) => replay(docs, ...events, ...list);
  const original = preview([]);
  let number = 0;
  const Versions = runInNewContext((await load('ui/versions.js')) + '\nVersions', {
    SalesBook,
    Sales: { snapshot: () => original, preview, next: (prefix) => prefix + ++number },
  });
  const batch = Versions.batch(corrected, invoice('FA2', 'D2', 5));
  const result = preview(batch);
  const replacement = result.papers.get('FA2');
  assert.equal(result.papers.get('FA1').balance, 0n);
  assert.equal(replacement.gross, 120000n);
  assert.equal(replacement.deposit, 120000n);
  assert.equal(replacement.balance, 0n);
  assert.equal(result.papers.get(replacement.replaces.credit).balance, 20000n);
  assert.equal(batch.filter(e => e.op === 'payment').length, 1);
});
