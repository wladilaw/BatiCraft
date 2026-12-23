// Journal d’achats, stock et coûts de chantier. Le pont Rust et la restauration
// sont ceux de l’application livrée, sans flux réseau ni base de test externe.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { atelier } from './ops.mjs';

const date = '2026-03-05',
  A = 'EX-D101',
  B = 'EX-D103',
  code = 'CIM-25',
  vendor = 'MAT-01';
const bill = (ref, order, amount) => ({
  op: 'bill',
  ref,
  date,
  order,
  document: 'FOU-' + ref,
  due: date,
  amount: String(amount),
});
const line = (qty, site = '', price = '1200', item = code) => ({
  qty: String(qty * 1000),
  site,
  price,
  code: item,
});
const order = (ref, lines) => ({ op: 'order', ref, date, vendor, source: '', note: '', lines });
const receive = (ref, order, ...lines) => ({
  op: 'receive',
  ref,
  date,
  order,
  document: 'BL-' + ref,
  lines: lines.map(([qty, site = '', index = 0]) => ({ qty: String(qty * 1000), site, index })),
});
const out = (ref, qty, site = '') => ({
  op: 'out',
  ref,
  date,
  code,
  site,
  qty: String(qty * 1000),
  note: '',
});
const cancel = (ref, source) => ({ op: 'void', ref, date, source, note: 'Rectification' });
const entry = (ref, qty, site, price) => ({
  ...out(ref, qty, site),
  op: 'in',
  price: String(price),
});
function session() {
  const t = atelier(),
    sample = t.Hub.example(date);
  t.load(sample);
  const cost = (ref) =>
    t.Sites.summary(
      t.sales.ops().sites.find((s) => s.ref === ref),
      t.sales.ops().slots,
    ).cost;
  return { ...t, post: t.sales.postSupply, db: t.sales.supply, cost };
}
test('ACH-001 · trois lignes révisées, total et quantités en commande remplacés une seule fois', () => {
  const t = session(),
    lines = [line(10), line(2, A, '1500', 'ISO-80'), line(1, B, '4200', 'PNT-01')];
  assert.equal(t.post(order('BC-4', lines)).orders.get('BC-4').total, 19200n);
  const revise = {
    op: 'revise',
    order: 'BC-4',
    date,
    ref: 'MOD-1',
    lines: [line(8, '', '1125'), ...lines.slice(1)],
    note: 'Prix négocié',
  };
  const b = t.post(revise);
  assert.equal(b.orders.get('BC-4').total, 16200n);
  assert.equal(b.balance(code).onOrder, 8000n);
  assert.equal(b.balance('ISO-80', A).onOrder, 14000n);
  t.post(receive('BR-2', 'BC-4', [2]));
  assert.throws(() => t.post({ ...revise, ref: 'MOD-2' }), /déjà réceptionnée/);
});
test('ACH-002, ACH-005 · la commande couvre le déficit du chantier sans prendre le stock du dépôt', () => {
  const t = session();
  t.post([
    entry('EN', 4, A, 1200),
    { op: 'target', ref: 'SEUIL', date, code, site: A, qty: '10000' },
  ]);
  assert.equal(t.db().recommend(code, A), 6000n);
  assert.equal(t.db().balance(code).qty, 20000n);
  t.post(order('BC-4', [line(6, A)]));
  assert.equal(t.db().recommend(code, A), 0n);
  assert.equal(t.db().recommend(code), 10000n);
});
test('AVA-001, AVA-002 · reliquat de quatre puis ventilation finale 3 + 7, sans charge à la réception', () => {
  const t = session(),
    before = t.cost(A);
  const b = t.post([order('BC-4', [line(10, A)]), receive('BL1', 'BC-4', [3, A], [3, B])]);
  assert.equal(b.orders.get('BC-4').lines[0].open, 4000n);
  assert.equal(b.balance(code, A).onOrder, 4000n);
  assert.throws(() => t.post(receive('BL2', 'BC-4', [3, A], [2, B])), /reliquat/);
  const n = t.post(receive('BL2', 'BC-4', [4, B]));
  assert.equal(n.balance(code, A).qty, 3000n);
  assert.equal(n.balance(code, B).qty, 7000n);
  assert.equal(n.orders.get('BC-4').receivedTotal, 12000n);
  assert.equal(t.cost(A), before);
});
test('ACH-003 · retour de 2 sur 8, facture de 6, blocage du doublon et du retour sur quantité facturée', () => {
  const t = session();
  const ret = { ...receive('RT', 'BC-4', [2, A]), op: 'return' };
  t.post([order('BC-4', [line(8, A)]), receive('L', 'BC-4', [8, A]), ret]);
  assert.equal(t.db().balance(code, A).qty, 6000n);
  assert.equal(t.db().orders.get('BC-4').lines[0].open, 0n);
  assert.throws(() => t.post(bill('F', 'BC-4', 9600)), /dépasse/);
  t.post(bill('F', 'BC-4', 7200));
  assert.throws(() => t.post({ ...bill('G', 'BC-4', 100), document: 'fou-f' }), /déjà/);
  assert.throws(() => t.post({ ...ret, ref: 'RT-2', document: '' }), /facturées/);
  assert.equal(t.db().balance(code, A).value, 7200n);
});
test('AVA-004, REG-009 · sous-traitance 600 = 250 + 350, deux dettes fournisseurs et un règlement partiel', () => {
  const t = session(),
    old = t.cost(B);
  t.post([
    order('O', [line(1)]),
    receive('L', 'O', [1]),
    bill('F', 'O', 1200),
    bill('S', 'BC-003', 25000),
  ]);
  const b = t.db(),
    so = b.orders.get('BC-003');
  assert.equal(so.total - so.billed, 35000n);
  assert.equal(b.bills.size, 3);
  assert.equal(b.bills.get('FA-001').balance, 22760n);
  assert.equal(b.bills.get('F').balance, 1200n);
  assert.equal(b.bills.get('S').balance, 25000n);
  const paid = { op: 'pay', ref: 'PA-S', date, bill: 'S', amount: '11500', note: 'Essai' };
  t.post([bill('S2', 'BC-003', 35000), paid]);
  assert.equal(t.db().orders.get('BC-003').billed, 60000n);
  assert.equal(t.cost(B) - old, 60000n);
  assert.equal(t.db().bills.get('S').balance, 13500n);
  assert.throws(() => t.post({ ...paid, ref: 'PA-T', amount: '13501' }), /dépasse/);
  assert.equal(t.sales.snapshot().papers.size, 10);
});
test('STK-001, STK-002, AVA-003 · 20 − 7, inventaire de 10 à 9, transfert de 3 sur 8, valeur conservée', () => {
  const t = session();
  let b = t.post(out('S', 7));
  assert.equal(b.balance(code).qty, 13000n);
  assert.equal(b.moves.filter((x) => x.code === code).length, 2);
  b = t.post([out('S2', 3), { ...out('I', 9), op: 'count' }]);
  assert.equal(b.moves.at(-1).delta, -1000n);
  b = t.post([out('S3', 1), { ...out('T', 3), op: 'transfer', to: A }]);
  assert.equal(b.balance(code).qty, 5000n);
  assert.equal(b.balance(code, A).qty, 3000n);
  assert.equal(b.balance(code, A).value + b.balance(code).value, 9600n);
  assert.throws(() => t.post(cancel('VOID', 'MV-CIM-25')), /insuffisant/);
});
test('STK-003 · coût moyen chantier, dépôt, fiche', () => {
  const t = session();
  t.post([entry('E1', 20, '', 1400), entry('E2', 4, A, 1500)]);
  assert.equal(t.db().cost(code, A), 1500n);
  assert.equal(t.post(out('S', 4, A)).cost(code, A), 1300n);
  assert.equal(t.post(out('S2', 40)).cost(code, A), 1200n);
});
test('STK-004 à 006, AVA-006 · consommation en euros, réaffectation, annulation et transport', () => {
  const t = session(),
    ca = t.cost(A),
    cb = t.cost(B),
    n = t.Supply.byAmount(4800n, 1200n);
  assert.equal(n, 4000n);
  const consume = { ...out('C', 4), op: 'consume', to: A };
  t.post(consume);
  assert.equal(t.cost(A) - ca, 4800n);
  t.post([cancel('V', 'C'), { ...consume, ref: 'C2', to: B }]);
  assert.equal(t.cost(A), ca);
  assert.equal(t.cost(B) - cb, 4800n);
  const b = t.post([
    cancel('V2', 'C2'),
    { op: 'freight', ref: 'TR', date, site: B, amount: '6000', note: 'Transport' },
  ]);
  assert.equal(t.cost(B) - cb, 6000n);
  assert.equal(
    b.moves.some((m) => ['C', 'C2'].includes(m.ref)),
    false,
  );
  assert.equal(b.balance(code).qty, 20000n);
  assert.equal(b.voided.size, 2);
  assert.throws(() => t.post(cancel('V3', 'C')), /annulé/);
});
test('AVA-005 · huit heures en deux tâches et trois pointages, somme des coûts arrondis par pointage', () => {
  const { Sites } = session();
  const rows = ['Pose', 'Pose', 'Préparation'].map((task, i) => ({
    task,
    minutes: [200, 100, 180][i],
    rate: '2000',
  }));
  const tasks = Sites.byTask(rows);
  assert.equal(tasks.get('Pose').minutes, 300);
  assert.equal(tasks.get('Préparation').minutes, 180);
  assert.equal(tasks.get('Pose').cost + tasks.get('Préparation').cost, 16000n);
});
test('PRX-008 à 010, EXT-003 · actualiser uniquement le déboursé visé, garder frais, prix et autre devis', () => {
  const t = session(),
    item = t.db().items.get(code);
  const r = { ...t.SupplyUI.entry(item), fees: '3,25', price: '23', labour: '5' };
  const a = { groups: [{ rows: [r, { ...r, unit: 'h' }] }] },
    b = structuredClone(a);
  const revised = { ...item, ref: 'V2', price: '1520', vendor: 'BOIS-02' };
  for (const change of t.SupplyUI.plan(a, revised)) change.row[change.field] = change.value;
  assert.equal(r.supplies, '15,20');
  assert.equal(r.fees, '3,25');
  assert.equal(r.price, '23');
  assert.equal(r.labour, '5');
  assert.equal(a.groups[0].rows[1].supplies, '12,00');
  assert.equal(b.groups[0].rows[0].supplies, '12,00');
  assert.equal(t.db().items.get(code).price, '1200');
  t.post(revised);
  assert.equal(t.db().items.get(code).price, '1520');
  assert.equal(b.groups[0].rows[0].supplies, '12,00');
});
test('DOS-005 · sauvegarde Dossier-8, liens et montants identiques, import corrompu et rétrogradation refusés', () => {
  const t = session(),
    copy = atelier();
  t.post({ ...out('C', 2), op: 'consume', to: A });
  const input = t.data();
  copy.load(input);
  assert.equal(copy.sales.serialize(), t.sales.serialize());
  assert.equal(copy.sales.supply().bills.get('FA-001').balance, 22760n);
  assert.equal(copy.sales.supply().costs.get(A)[0].amount, 2400n);
  assert.equal(copy.sales.supply().orders.get('BC-001').source, A);
  for (const patch of [
    { format: 'BatiCraft/Dossier-7' },
    { purchases: [] },
    { purchases: [...input.purchases, out('C', 3)] },
    { purchases: [...input.purchases, { ...out('X', 1), qty: '1.0' }] },
    { purchases: [...input.purchases, { ...out('X', 1), balance: '12' }] },
    { purchases: [...input.purchases, out('X', 1, 'ABSENT')] },
  ]) {
    assert.throws(() => copy.load({ ...input, ...patch }));
    assert.equal(copy.sales.serialize(), t.sales.serialize());
  }
});
test('Dossier-8 · lot atomique, erreur de quota et mouvement sur chantier terminé', () => {
  const t = session(),
    data = t.sales.serialize();
  assert.throws(() => t.post([out('S', 5), out('S2', 16)]), /insuffisant/);
  const closed = t.sales.ops().sites.find((s) => s.status === 'done');
  assert.throws(() => t.post(entry('F', 1, closed.ref, 1200)), /Rouvrez/);
  t.localStorage.full = true;
  assert.throws(() => t.post(out('S', 5)), /stockage/);
  assert.equal(t.sales.serialize(), data);
});
test('ACH-003 · retour de la livraison au coût initial dans un stock à prix mixtes', () => {
  const t = session();
  const mixed = [
    entry('EN', 5, A, 1000),
    order('BC-4', [line(5, A, '2000')]),
    receive('L', 'BC-4', [5, A]),
  ];
  const ret = { ...receive('RT', 'BC-4', [5, A]), op: 'return' };
  const b = t.post([...mixed, ret]);
  assert.equal(b.balance(code, A).value, 5000n);
  assert.equal(b.orders.get('BC-4').receivedTotal, 0n);
  assert.equal(b.moves.at(-1).variance, 0n);
  const withOutputs = session().post([...mixed, out('S', 5, A), ret]);
  assert.equal(withOutputs.balance(code, A).value, 0n);
  assert.equal(withOutputs.moves.at(-1).variance, 2500n);
});
test('Clôture · import incrémental et annulation indirecte ne modifient pas un chantier terminé', () => {
  const t = session(),
    closed = t.sales.ops().sites.find((s) => s.status === 'done');
  const data = t.data();
  data.purchases.push({
    op: 'freight',
    ref: 'TR',
    date,
    site: closed.ref,
    note: 'Transport',
    amount: '10000',
  });
  assert.throws(() => t.sales.inspectArchive(data), /Rouvrez/);
  t.post([entry('EN', 10, '', 2400), { ...out('T', 10), op: 'transfer', to: A }]);
  const ops = t.sales.ops();
  t.sales.saveOps({
    ...ops,
    slots: ops.slots.filter((s) => s.ref !== A),
    sites: ops.sites.map((s) => (s.ref === A ? { ...s, status: 'done' } : s)),
  });
  assert.throws(() => t.post(cancel('VOID', 'EN')), /terminé/);
  assert.equal(t.db().balance(code, A).value, 16000n);
  const imported = t.data();
  imported.purchases.push(cancel('VOID', 'EN'));
  assert.throws(() => t.sales.inspectArchive(imported), /terminé/);
});
test('Catalogue · prix et libellés historiques conservés, conditionnements invalides rejetés', () => {
  const t = session(),
    b = t.db();
  const service = b.items.get('POSE-01'),
    mat = b.items.get('ISO-80');
  assert.throws(
    () => t.post({ ...service, ref: 'ERR', pack: '10000', target: '20000' }),
    /prestation/,
  );
  assert.throws(() => t.post({ ...mat, ref: 'ERR', pack: '9007199254740991', price: '100001' }));
  const revised = t.post([
    { ...b.vendors.get(vendor), ref: 'V', channel: 'manual', name: 'Nouveau fournisseur' },
    { ...mat, ref: 'ART', name: 'Référence modifiée' },
  ]);
  const o = revised.orders.get('BC-001');
  assert.equal(o.supplier.name, 'Comptoir des matériaux');
  assert.equal(o.supplier.channel, 'edi');
  assert.equal(o.lines[0].article.name, mat.name);
  assert.equal(
    t.SupplyUI.plan({ groups: [{ rows: [{ ref: ' iso-80  ', unit: 'u' }] }] }, mat).length,
    1,
  );
});
