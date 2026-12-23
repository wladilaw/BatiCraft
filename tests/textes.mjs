// DEV-024, DEV-025 · Descriptif de ligne, texte libre et échéancier au centime.
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { test } from 'node:test';
import { runInNewContext } from 'node:vm';
const load = (path) => readFile(new URL('../' + path, import.meta.url), path.endsWith('.wasm') ? undefined : 'utf8');
const { instance } = await WebAssembly.instantiate(await load('target/bridge.wasm'), {});
const files = ['acceptance', 'consumer', 'france', 'ledger', 'tender', 'variants', 'invoice-print', 'letterhead', 'texts', 'app'];
const source = (await Promise.all(files.map((f) => load('ui/' + f + '.js')))).join('\n').replace(/\nstart\(\);\s*$/, '');
const { Texts, Variants, SalesBook, Letterhead, invoiceSheet, valid, blank, line, group, setPaid } = runInNewContext(
  source + `
  wasm = bridge;
  let paid = 0n;
  const Versions = { received: () => paid };
  const Hub = { quote: () => ({ ht: 353000n, ttc: 423600n }) };
  const Sales = { supply: () => ({ approvals: new Map() }) };
  ({ Texts, Variants, SalesBook, Letterhead, invoiceSheet, valid, blank, line, group, setPaid(n) { paid = n; } });`,
  {
    bridge: instance.exports, atob,
    document: { querySelectorAll: () => [], getElementById: () => ({}), addEventListener() {} },
    window: { location: { hash: '' }, addEventListener() {} },
  },
);
const plain = (s) => s.replace(/[\u00a0\u202f]/g, ' ');
const steps = (...xs) => xs.map(([label, bps]) => ({ label, bps }));
const note = { ...line(), name: 'Accès <libre> au jardin', unit: 'forfait', q: '1', price: '0', disc: '0', textOnly: true };
const wall = { ...line(), name: 'Mur', unit: 'm²', q: '36', price: '95', tax: '20', detail: 'Parpaings de 20 cm.\nChaînage <vertical>.' };
const quote = (rows, more = {}) => ({ ...blank(), ref: 'D1', date: '2026-12-01', client: 'Client', business: 'Entreprise', groups: [group('Lot', rows)], ...more });

test('DEV-025 · les échéances tombent juste, quel que soit le total', () => {
  const parts = (total, ...bps) => [...Texts.amounts(bps.map((n) => ({ bps: n })), total)];
  assert.deepEqual(parts(423600n, 3000, 4000, 3000), [127080n, 169440n, 127080n]);
  for (const total of [1n, 2n, 100n, 99999n, 423601n])
    for (const split of [[3333, 3333, 3334], [1, 9999], [1250, 1250, 1250, 1250, 1250, 1250, 1250, 1250]]) {
      const out = parts(total, ...split);
      assert.equal(out.reduce((a, b) => a + b, 0n), total);
      assert.ok(out.every((n) => n >= 0n));
    }
});
test('DEV-025 · un échéancier importé couvre exactement 100 %', () => {
  const ok = quote([wall], { schedule: steps(['À la commande', 3000], ['À la fin', 7000]) });
  assert.ok(valid(ok));
  for (const bad of [[], steps(['A', 9999]), steps(['A', 10001]), steps(['', 10000]), steps([' A', 10000]), steps(['A', 5000.5], ['B', 4999.5]),
    steps(['A', -1000], ['B', 11000]), [{ label: 'A', bps: 10000, x: 1 }], steps(...Array.from({ length: 9 }, () => ['A', 1111])), 'A', null])
    assert.equal(!!valid({ ...ok, schedule: bad }), false, JSON.stringify(bad));
});
test('DEV-025 · l’acompte proposé suit les sommes déjà reçues', () => {
  const q = quote([wall], { schedule: steps(['À la commande', 3000], ['En cours', 4000], ['À la fin', 3000]) });
  const next = (n) => { setPaid(n); const x = Texts.nextDeposit(q); return x && [x.label, x.amount]; };
  assert.deepEqual(next(0n), ['À la commande', 127080n]);
  assert.deepEqual(next(27080n), ['À la commande', 100000n]);
  assert.deepEqual(next(127080n), ['En cours', 169440n]);
  assert.equal(next(296520n), null);
  setPaid(0n);
  assert.equal(Texts.nextDeposit({ ...q, schedule: steps(['À réception', 10000]) }), null);
});
test('DEV-024 · descriptif et texte s’impriment échappés, sur le devis et la facture', () => {
  const q = quote([wall, note], { schedule: steps(['À la commande', 3000], ['À la fin', 7000]) });
  assert.ok(valid(q));
  const printed = plain(Letterhead.sheet(q, { priceRows: [[342000n, 0n]], totals: [[342000n, 68400n, 410400n]], html: '' }, false));
  assert.match(printed, /Parpaings de 20 cm\.\nChaînage &lt;vertical&gt;\./);
  assert.match(printed, /class="lh-note"><td colspan="4">Accès &lt;libre&gt; au jardin/);
  assert.match(printed, /À la commande, 30 %<\/span><b>1 231,20 €/);
  assert.match(printed, /À la fin, 70 %<\/span><b>2 872,80 €/);
  const book = SalesBook.replay(instance.exports, [q], [{ op: 'invoice', ref: 'FA1', quote: 'D1', party: 'CL1', date: '2026-12-02', first: '2026-12-02', count: 1 }]);
  const paper = plain(invoiceSheet(book.papers.get('FA1')));
  assert.match(paper, /Chaînage &lt;vertical&gt;/);
  assert.match(paper, /lh-note"><td colspan="4">Accès/);
  assert.doesNotMatch(paper, /Accès[^]{0,40}0,00 €/);
  assert.equal(book.papers.get('FA1').gross, 410400n);
});
test('DEV-024 · une ligne masquée ne livre ni son texte ni son descriptif', () => {
  const q = quote([{ ...wall, hidden: true }, { ...wall, name: 'Visible', detail: undefined }]);
  delete q.groups[0].rows[1].detail;
  const book = SalesBook.replay(instance.exports, [q], [{ op: 'invoice', ref: 'FA1', quote: 'D1', party: 'CL1', date: '2026-12-02', first: '2026-12-02', count: 1 }]);
  assert.doesNotMatch(invoiceSheet(book.papers.get('FA1')), /Parpaings/);
  assert.doesNotMatch(Letterhead.sheet(q, { priceRows: [[342000n, 342000n]], totals: [[684000n, 136800n, 820800n]], html: '' }, false), /Parpaings/);
  for (const detail of ['', ' x', 'x'.repeat(1501), 'a\tb', 12, null]) assert.equal(!!valid(quote([{ ...wall, detail }])), false, String(detail));
});
test('DEV-024 · le descriptif suit sa finition quand on échange une variante', () => {
  const tiles = { ref: '', name: 'Tuiles', q: '36', unit: 'm²', price: '100', disc: '0', tax: '20', supplies: '', labour: '', fees: '' };
  const swapped = Variants.replace({ ...wall, variants: [tiles] }, 0);
  assert.equal(swapped.name, 'Tuiles');
  assert.equal(Object.hasOwn(swapped, 'detail'), false);
  assert.equal(swapped.variants[0].detail, wall.detail);
  const back = Variants.replace(swapped, 0);
  assert.equal(back.detail, wall.detail);
  assert.ok(valid(quote([swapped])));
});
