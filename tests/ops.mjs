// Exécuter avec node --test tests/ops.mjs après compilation du pont.
// Rejouer le dossier avec les validateurs réels et une mémoire locale factice.
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { test } from 'node:test';
import { runInNewContext } from 'node:vm';

const load = (path, encoding) => readFile(new URL(path, import.meta.url), encoding);
const { instance } = await WebAssembly.instantiate(await load('../target/bridge.wasm'), {});
const files = [
  'acceptance',
  'consumer',
  'france',
  'ledger',
  'invoice-print',
  'sales',
  'hub',
  'sites',
  'planning',
  'app',
];
const scripts = await Promise.all(files.map((name) => load('../ui/' + name + '.js', 'utf8')));
const source = scripts.join('\n').replace(/\nstart\(\);\s*$/, '\n');

function atelier() {
  const localStorage = {
    content: null,
    getItem() {
      return this.content;
    },
    setItem(key, value) {
      if (this.full) throw Error('Quota dépassé');
      this.content = value;
    },
  };
  const elements = new Map();
  const document = {
    body: { dataset: {} },
    querySelectorAll: () => [],
    addEventListener() {},
    getElementById(id) {
      if (!elements.has(id))
        elements.set(id, {
          value: '',
          dataset: {},
          classList: { toggle() {} },
          querySelectorAll: () => [],
          querySelector: () => ({}),
        });
      return elements.get(id);
    },
  };
  const window = { location: { hash: '' }, addEventListener() {} };
  return runInNewContext(
    source +
      `
    wasm = bridge;
    let message = '';
    show = (title, body) => { message = body; };
    tell = text => { message = text; };
    closePanel = useDoc = () => {};
    ({
      sales: Sales, localStorage, message: () => message,
      load(input) {
        docs = Sales.load(input);
        doc = docs[0];
      },
      data() { return JSON.parse(Sales.serialize()); },
      previewSingle(q) {
        privateTrial = portfolio = true;
        const value = { format: France.format(q), doc: q };
        Hub.restore(value, JSON.stringify(value).length);
      },
      confirmSingle() { Hub.handle('hubRestore'); },
      inDemo() { return portfolio && privateTrial; },
      quote(ref = 'D1', version = 2) {
        const q = { ...demo(), date: '2026-01-01', ref };
        if (version >= 4) q.france = { ...France.base, kind: 'person' };
        if (version >= 5) q.france.contract = { ...Consumer.base, work: 'ordinary' };
        if (version >= 6) q.france.contract.process = { ...Acceptance.base, method: 'email', acceptRef: 'ACCORD-1' };
        return q;
      },
      site(q) {
        const { ht, cost } = Hub.quote(q);
        return { ref: q.ref, sold: String(ht), budget: String(cost), start: '2026-01-02', status: 'active', expenses: [] };
      }
    });
  `,
    { bridge: instance.exports, localStorage, document, window },
  );
}

const slot = (ref = 'D1', id = 'PL-1') => ({
  id,
  ref,
  date: '2026-01-20',
  time: '08:00',
  person: 'Léa',
  task: 'Préparation',
  minutes: 420,
  done: true,
  rate: '2000',
});
const invoice = {
  ref: 'F1',
  op: 'invoice',
  quote: 'D1',
  party: 'CLI-01',
  date: '2026-01-15',
  first: '2026-01-15',
  count: 1,
};

function archive(a, ref = 'D1') {
  const q = a.quote(ref);
  return {
    format: 'BatiCraft/Dossier-7',
    docs: [q],
    events: [],
    sites: [a.site(q)],
    slots: [slot(ref, 'PL-' + ref)],
  };
}

test('Dossier-7 · migration à la création du chantier sans perdre retenue, contrat, acceptation ni facture', () => {
  for (const version of [2, 3, 4, 5, 6]) {
    const a = atelier();
    const q = a.quote('D1', version);
    const events =
      version === 3 ? [{ ...invoice, retention: { bp: 500, date: '2027-01-15' } }] : [];
    const format = 'BatiCraft/Dossier-' + version;
    const before = { format, docs: [q], events };
    a.load(before);
    assert.equal(a.sales.serialize(), JSON.stringify(before));
    assert.equal(a.sales.ops().sites.length, 0);
    const ops = { sites: [a.site(q)], slots: [slot()] };
    a.sales.saveOps(ops);
    const after = { ...before, format: 'BatiCraft/Dossier-7', ...ops };
    assert.equal(a.localStorage.content, JSON.stringify(after));
    const b = atelier();
    b.load(JSON.parse(a.localStorage.content));
    assert.equal(b.sales.serialize(), a.localStorage.content);
    assert.equal(b.sales.locked(), true);
    assert.equal(b.sales.protect('info'), true);
    assert.equal(b.sales.protect('copyQuote'), false);
    assert.equal(b.sales.snapshot().papers.size, events.length);
  }
});

test('Dossier-7 · format rétrogradé, chantier orphelin et planning invalide refusés sans modifier le dossier', () => {
  const a = atelier();
  a.load([a.quote('Devis local')]);
  const before = a.sales.serialize();
  const data = archive(a);
  for (const invalid of [
    ...[2, 3, 4, 5, 6].map((v) => ({ ...data, format: 'BatiCraft/Dossier-' + v })),
    { ...data, sites: [] },
    { ...data, slots: undefined },
    { ...data, slots: [slot('Absent')] },
    { ...data, sites: [{ ...data.sites[0], ref: 'Absent' }] },
    { ...data, slots: [slot(), slot()] },
    { ...data, events: [{ ...invoice, quote: 'Absent' }] },
    { ...data, docs: [{ ...data.docs[0], ref: 'D2' }] },
  ]) {
    assert.throws(() => a.sales.inspectArchive(invalid));
    assert.throws(() => a.load(invalid));
    assert.equal(a.sales.serialize(), before);
  }
  assert.throws(() =>
    a.sales.inspectArchive({ format: 'BatiCraft/1', doc: a.quote(), slots: [slot()] }),
  );
});

test('Dossier-7 · préserver les chantiers pendant une restauration, refuser une autre version et les horaires incompatibles', () => {
  const a = atelier();
  a.load(archive(a));
  const before = a.sales.serialize();
  const conflicting = archive(a, 'D2');
  assert.throws(() => a.sales.inspectArchive(conflicting), /Conflit/);
  const updated = archive(a);
  updated.slots[0].done = false;
  assert.throws(() => a.sales.inspectArchive(updated), /planning a changé/);
  assert.throws(
    () => a.sales.inspectArchive({ ...archive(a), docs: [{ ...a.quote(), title: 'Autre objet' }] }),
    /verrouillé/,
  );
  conflicting.slots[0].date = '2026-01-21';
  assert.ok(a.sales.inspectArchive(conflicting));
  assert.equal(a.sales.serialize(), before);
  assert.match(a.message(), /2 intervention/);
  a.sales.handle('restoreLedger');
  assert.equal(a.sales.ops().sites.length, 2);
  assert.equal(a.sales.ops().slots.length, 2);
  for (const source of [
    a.data(),
    { format: 'BatiCraft/Dossier-2', docs: [a.quote('D3')], events: [] },
  ]) {
    assert.ok(a.sales.inspectArchive(source));
    a.sales.handle('restoreLedger');
    assert.equal(a.sales.ops().slots.length, 2);
    assert.equal(a.sales.ops().sites.length, 2);
    assert.equal(a.data().format, 'BatiCraft/Dossier-7');
  }
  assert.equal(a.data().docs.length, 3);
});

test('Dossier-7 · aucun résultat partiel lorsque le stockage échoue lors de la création ou de la restauration', () => {
  for (const fault of ['full', 'stale']) {
    const a = atelier();
    a.load([a.quote()]);
    const before = a.sales.serialize();
    if (fault === 'full') a.localStorage.full = true;
    else a.localStorage.content = 'autre onglet';
    const saved = a.localStorage.content;
    assert.throws(
      () => a.sales.saveOps({ sites: [a.site(a.quote())], slots: [slot()] }),
      /non enregistrés/,
    );
    assert.equal(a.sales.serialize(), before);
    assert.equal(a.sales.locked(), false);
    assert.ok(a.sales.inspectArchive({ ...archive(a), events: [invoice] }));
    a.sales.handle('restoreLedger');
    assert.match(a.message(), /Import interrompu/);
    assert.equal(a.sales.serialize(), before);
    assert.equal(a.sales.snapshot().papers.size, 0);
    assert.equal(a.localStorage.content, saved);
  }
});

test('Dossier-7 · modification des heures sans altérer un budget saisi ni le devis verrouillé', () => {
  const a = atelier();
  const q = a.quote();
  delete q.groups[0].rows[0].supplies;
  const site = { ...a.site(q), budget: '80000' };
  a.load([q]);
  a.sales.saveOps({ sites: [site], slots: [] });
  const before = a.sales.serialize();
  assert.throws(
    () => a.sales.saveOps({ sites: [{ ...site, budget: '86000' }], slots: [] }),
    /budgets initiaux/,
  );
  assert.throws(() => a.sales.saveOps({ sites: [], slots: [] }));
  assert.equal(a.sales.serialize(), before);
  a.sales.saveOps({ sites: [site], slots: [slot()] });
  const after = a.sales.serialize();
  assert.equal(a.data().sites[0].budget, '80000');
  assert.equal(a.data().slots[0].minutes, 420);
  a.localStorage.full = true;
  assert.throws(
    () => a.sales.saveOps({ sites: [site], slots: [{ ...slot(), minutes: 480 }] }),
    /non enregistrés/,
  );
  assert.equal(a.sales.serialize(), after);
  assert.equal(a.localStorage.content, after);
  assert.equal(a.sales.locked(), true);
});

test('Premier démarrage · restaurer un devis isolé avec son profil sans garder les données de démonstration', () => {
  for (const version of [2, 4, 5, 6]) {
    const a = atelier();
    a.load(archive(a));
    const q = a.quote('D2', version);
    a.previewSingle(q);
    assert.equal(a.localStorage.content, null);
    assert.equal(a.sales.ops().sites.length, 1);
    a.confirmSingle();
    assert.equal(a.inDemo(), false);
    assert.equal(a.data().format, 'BatiCraft/Dossier-' + version);
    assert.equal(JSON.stringify(a.data().docs), JSON.stringify([q]));
    assert.equal(a.sales.ops().sites.length, 0);
    assert.equal(a.sales.serialize(), a.localStorage.content);
  }
});

test('Premier démarrage · ne pas écraser le dossier créé dans un autre onglet après la prévisualisation', () => {
  const a = atelier();
  a.load(archive(a));
  const before = a.sales.serialize();
  a.previewSingle(a.quote('D2'));
  a.localStorage.content = 'autre onglet';
  a.confirmSingle();
  assert.equal(a.localStorage.content, 'autre onglet');
  assert.equal(a.sales.serialize(), before);
  assert.equal(a.inDemo(), true);
});
