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
  'letterhead',
  'invoice-print',
  'supply',
  'supply-ui',
  'sales',
  'paperwork',
  'fulfilment',
  'hub',
  'sites',
  'planning',
  'advances',
  'variants',
  'versions',
  'app',
];
const scripts = await Promise.all(files.map((name) => load('../ui/' + name + '.js', 'utf8')));
const source = scripts.join('\n').replace(/\nstart\(\);\s*$/, '\n');

export function atelier() {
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
      if (id === 'advTransferNote') return null;
      if (!elements.has(id))
        elements.set(id, {
          value: '',
          dataset: {},
          classList: { toggle() {} },
          querySelectorAll: () => [],
          querySelector: () => ({remove(){}}),
          insertAdjacentHTML() {},
          addEventListener() {},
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
      sales: Sales, Hub, Supply, SupplyUI, Sites, localStorage, message: () => message,
      orderSnapshot(q) { return Fulfilment.basis(q).snapshot; },
      load(input) {
        docs = Sales.load(input);
        doc = docs[0];
      },
      data() { return JSON.parse(Sales.serialize()); },
      previewInvoice(index) {
        $('saleKind').value = 'invoice';
        $('partyCode').value = 'CLI-01';
        $('saleDate').value = $('firstDue').value = '2026-01-15';
        $('dueCount').value = '1';
        $('retentionRate').value = '0';
        Sales.handle('transferIndex', { dataset: { key: String(index) } });
        return $('salesError').textContent;
      },
      confirmInvoice() {
        $('salesError').textContent = '';
        Sales.handle('confirmSale');
        return $('salesError').textContent;
      },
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

const agreement = (q, extra = {}) => ({
  op: 'approval',
  date: '2026-01-16',
  source: q.ref,
  ref: 'ACCORD-001',
  code: '4',
  method: 'email',
  proof: 'ACCORD-1',
  snapshot: JSON.parse(JSON.stringify(q)),
  ...extra,
});

test('Accord · le contrat incomplet reste modifiable et la preuve reprend les mentions France', () => {
  const a = atelier();
  for (const version of [4, 5, 6]) {
    const q = a.quote('D1', version);
    a.load({ format: 'BatiCraft/Dossier-' + version, docs: [q], events: [] });
    const before = a.sales.serialize();
    assert.throws(() => a.sales.postSupply(agreement(q)), /mentions France/i);
    assert.equal(a.sales.locked(), false);
    assert.equal(a.sales.serialize(), before);
    assert.equal(a.localStorage.content, null);
  }
  const q = a.quote('D1', 6);
  const c = q.france.contract;
  Object.assign(c, { signed: '2026-01-16', channel: 'away', notice: 'NOTICE-J' });
  c.process.acceptRef = 'X'.repeat(220);
  a.load({ format: 'BatiCraft/Dossier-6', docs: [q], events: [] });
  assert.throws(() => a.sales.postSupply(agreement(q)), /justificatif/);
  const e = agreement(q, { proof: c.process.acceptRef });
  assert.throws(() => a.sales.postSupply({ ...e, method: 'online' }), /mode/);
  assert.throws(() => a.sales.postSupply({ ...e, date: '2026-01-17' }), /date/);
  // L'accord du jour est possible même si l'encaissement ne l'est pas encore.
  a.sales.postSupply(e);
  assert.equal(a.sales.locked(), true);
  const archive = a.data();
  a.load(archive);
  assert.equal(a.sales.supply().approvals.get('D1').proof, c.process.acceptRef);
  assert.throws(
    () => a.load({ ...archive, purchases: [{ ...e, proof: 'AUTRE' }] }),
    /justificatif/,
  );
});

test('Accord · la signature en ligne exige un parcours qualifié et le même justificatif', () => {
  const a = atelier();
  const q = a.quote('D1', 6);
  const c = q.france.contract;
  Object.assign(c, { signed: '2026-01-16', channel: 'online', notice: 'NOTICE-J' });
  c.process.method = 'portal';
  a.load({ format: 'BatiCraft/Dossier-6', docs: [q], events: [] });
  assert.throws(() => a.sales.postSupply(agreement(q, { method: 'online' })), /portail/);
  c.process.webRef = 'PORTAIL-42';
  assert.throws(() => a.sales.postSupply(agreement(q)), /mode/);
  a.sales.postSupply(agreement(q, { method: 'online' }));
  a.load(a.data());
  assert.equal(a.sales.supply().approvals.get('D1').method, 'online');
});

test('Accord · ni commande ni facture antérieure, au transfert et à la restauration', () => {
  const a = atelier();
  const q = a.quote();
  a.load([q]);
  assert.throws(() => a.sales.postSupply(agreement(q, { date: '9999-12-31' })), /future/);
  const e = agreement(q);
  a.sales.postSupply(e);
  const order = {
    ref: 'CC-1',
    op: 'delivery',
    date: invoice.date,
    data: { kind: 'order', quote: q.ref, snapshot: a.orderSnapshot(q) },
  };
  const before = a.sales.serialize();
  a.previewInvoice(0);
  assert.match(a.confirmInvoice(), /accord/);
  assert.throws(() => a.sales.postSupply(order), /commande.*accord/);
  assert.throws(() => a.load({ ...a.data(), purchases: [e, order] }), /commande.*accord/);
  assert.throws(() => a.sales.inspectArchive({ ...a.data(), events: [invoice] }), /accord/);
  assert.equal(a.sales.serialize(), before);
  const same = { ...invoice, date: e.date, first: e.date };
  assert.equal(a.sales.init({ ...a.data(), events: [same] }).parsed.papers.size, 1);
  a.sales.postSupply({ ...order, date: e.date });
  a.load(a.data());
  assert.equal(a.sales.supply().deliveries.orders.get(q.ref).date, e.date);
});

test('Dossier-8 · signaler un conflit de créneau sans détacher sa note terrain', () => {
  const a = atelier();
  a.load({ ...archive(a), slots: [slot()] });
  const before = a.sales.serialize();
  const incoming = {
    ...archive(a, 'D2'),
    format: 'BatiCraft/Dossier-8',
    slots: [{ ...slot('D2'), date: '2026-01-21' }],
    purchases: [
      {
        op: 'field',
        ref: 'NOTE-1',
        source: 'D2',
        task: 'PL-1',
        date: '2026-01-21',
        audience: 'team',
        content: 'Préparation terminée',
        photo: '',
      },
    ],
  };
  assert.equal(a.sales.init(incoming).inventory.fieldNotes.length, 1);
  assert.throws(() => a.sales.inspectArchive(incoming), /Conflit de créneau PL-1.*note terrain/);
  assert.equal(a.sales.serialize(), before);
  assert.equal(a.localStorage.content, null);
});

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

test('Dossier-7 · vérifier l’entreprise avant le gel et avant la première facture, sans bloquer les brouillons', () => {
  const a = atelier();
  const first = a.quote(),
    other = { ...a.quote('D2'), business: 'Autre entreprise' };
  const old = { format: 'BatiCraft/Dossier-2', docs: [first, other], events: [invoice] };
  a.load(old);
  const oldJson = a.sales.serialize();
  assert.throws(() => a.sales.saveOps({ sites: [a.site(other)], slots: [] }), /même entreprise/);
  assert.equal(a.sales.serialize(), oldJson);
  assert.equal(a.sales.locked(other), false);
  a.sales.saveOps({ sites: [a.site(first)], slots: [] });
  assert.equal(a.sales.locked(other), false);

  const b = atelier();
  b.load({ ...archive(b), docs: [first, other] });
  const before = b.sales.serialize();
  assert.match(b.previewInvoice(1), /même entreprise/);
  assert.match(b.confirmInvoice(), /même entreprise/);
  assert.equal(b.sales.snapshot().papers.size, 0);
  assert.equal(b.sales.serialize(), before);
  const incoming = { ...old, events: [{ ...invoice, quote: 'D2' }] };
  assert.throws(() => b.sales.inspectArchive(incoming), /même entreprise/);
  assert.throws(() => b.load({ ...b.data(), events: incoming.events }), /même entreprise/);
  assert.equal(b.sales.serialize(), before);
});

test('Dossier-7 · contrôler le SIREN des seuls devis ayant un chantier ou une vente', () => {
  const a = atelier();
  const first = a.quote('D1', 4),
    second = a.quote('D2', 4);
  first.france.sellerId = '111111111';
  second.france.sellerId = '222222222';
  const qualified = {
    ...invoice,
    france: { performed: '', delay: -1, opposed: false, reception: '' },
  };
  const old = { format: 'BatiCraft/Dossier-4', docs: [first, second], events: [qualified] };
  a.load(old);
  assert.throws(() => a.sales.saveOps({ sites: [a.site(second)], slots: [] }), /SIREN/);
  a.sales.saveOps({ sites: [a.site(first)], slots: [] });
  assert.equal(a.sales.locked(second), false);
  const both = { ...a.data(), events: [], sites: [a.site(first), a.site(second)] };
  assert.throws(() => a.load(both), /SIREN/);
  both.docs[1].france.sellerId = first.france.sellerId;
  a.load(both);
  assert.equal(a.sales.ops().sites.length, 2);
});

test('Dossier-7 · renuméroter uniquement les collisions entre chantiers, puis réimporter sans doublon', () => {
  const a = atelier();
  a.load({ ...archive(a), slots: [slot()] });
  const second = archive(a, 'D2');
  second.slots = [slot('D2')];
  assert.throws(() => a.sales.inspectArchive(second), /Conflit/);
  second.slots[0].date = '2026-01-21';
  second.slots.push({ ...slot('D2', 'PL-2'), date: '2026-01-22' });
  const untouched = JSON.stringify(second);
  assert.ok(a.sales.inspectArchive(second));
  a.sales.handle('restoreLedger');
  assert.equal(JSON.stringify(second), untouched);
  const ids = () => Array.from(a.sales.ops().slots, (s) => s.id);
  assert.deepEqual(ids(), ['PL-1', 'PL-3', 'PL-2']);
  const before = a.sales.serialize();
  a.load(JSON.parse(before));
  assert.ok(a.sales.inspectArchive(second));
  a.sales.handle('restoreLedger');
  assert.equal(a.sales.serialize(), before);
  for (const delta of [
    { time: '08:30' },
    { date: '2026-01-25' },
    { rate: '3000' },
    { done: false },
  ]) {
    const changed = JSON.parse(untouched);
    Object.assign(changed.slots[0], delta);
    assert.throws(() => a.sales.inspectArchive(changed), /planning a changé/);
    assert.equal(a.sales.serialize(), before);
  }
  assert.deepEqual(ids(), ['PL-1', 'PL-3', 'PL-2']);
});

test('FAC-017 · deux chaînes ont des avancements distincts, sans fusion ni écriture partielle', () => {
  const t = atelier(),
    docs = [t.quote('D1'), { ...t.quote('D2'), client: 'Autre client' }];
  const events = docs.map((q, i) => ({
    ...invoice,
    op: 'progress',
    quote: q.ref,
    ref: 'S' + i,
    party: 'T' + i,
    bps: i === 0 ? 2500 : 5000,
  }));
  t.load({ format: 'BatiCraft/Dossier-2', docs, events });
  const inputs = [
    { source: 'D1', bps: 7500 },
    { source: 'D2', bps: 6000 },
  ];
  const target = (rows) => t.sales.stageEntries(rows, '2026-02-01', '2026-03-01');
  const entries = target(inputs);
  assert.notEqual(entries[0].ref, entries[1].ref);
  assert.throws(() => target([inputs[0], inputs[0]]), /sélectionné/);
  assert.throws(
    () => t.sales.commitStage(target([inputs[0], { source: 'D2', bps: 3500 }])),
    /augmenter/,
  );
  assert.equal(t.data().events.length, 2);
  t.localStorage.full = true;
  assert.throws(() => t.sales.commitStage(entries), /Aucune/);
  assert.equal(t.data().events.length, 2);
  t.localStorage.full = false;
  t.sales.commitStage(entries);
  const ledger = t.sales.snapshot();
  assert.equal(ledger.papers.size, 4);
  assert.equal(ledger.chains.get('D1').progress, 7500);
  assert.equal(ledger.chains.get('D2').progress, 6000);
  assert.equal(ledger.papers.get(entries[0].ref).previous, '25');
  assert.equal(ledger.papers.get(entries[1].ref).previous, '50');
  assert.equal(ledger.papers.get(entries[0].ref).party, 'T0');
  assert.equal(ledger.papers.get(entries[1].ref).party, 'T1');
});
