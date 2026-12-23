// DEV-011 / REG-004. Les notes ne constituent jamais une opération de vente.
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
  'variants',
  'app',
];
const scripts = await Promise.all(names.map((n) => load('ui/' + n + '.js')));
const { F, S, Q, W, open, save } = runInNewContext(
  scripts.join('\n').replace(/\nstart\(\);\s*$/, '') +
    '\nwasm=bridge; ({F:FollowUp,S:Sales,Q:Quotes,W:Workspaces,open(x){docs=Sales.load(x);doc=docs[0]},save(){return JSON.parse(Sales.serialize())}})',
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
const pending = (...args) => {
  open(data(...args));
  return F.schedule([q], S.snapshot(), S.supply(), today);
};
test('DEV-011 · suivi du devis sans verrouillage, sans acceptation ni vente, arrêt après facturation', () => {
  const e = contact('sent', today);
  assert.ok(pending([e])[0].ready);
  assert.equal(S.locked(q), false);
  assert.equal(S.snapshot().papers.size, 0);
  assert.equal(S.supply().approvals.size, 0);
  assert.equal(save().format, 'BatiCraft/Dossier-9');
  assert.deepEqual(JSON.parse(JSON.stringify(save().purchases)), [e]);
  assert.equal(pending([e], [inv]).find((i) => i.kind === 'quote').ready, false);
  assert.equal(F.quoteState(q).state, 'Facturé');
  assert.equal(S.snapshot().papers.get(inv.ref).balance, 120000n);
});
test('DEV-011 · refus motivé, note et réouverture explicite avant un nouveau rappel', () => {
  const e = contact('decline');
  assert.equal(pending([e])[0].state, 'Refusé');
  assert.throws(() => open(data([e, contact('sent', '', 'ok', 'quote', 'S2')])), /Rouvrez/);
  const reopen = contact('reopen', '2026-11-10', '', 'quote', 'S2');
  assert.equal(pending([e, reopen])[0].ready, false);
  assert.equal(F.quoteState(q, S.snapshot(), S.supply(), '2026-11-10').ready, true);
});
test('REG-004 · montant échu après paiement partiel, échéance future et notes internes absentes du courrier', () => {
  const payment = {
    op: 'payment',
    ref: 'R1',
    date,
    cashed: date,
    mode: 'Virement',
    memo: '',
    party,
    amount: '10000',
    parts: [{ id: 'FA1#1', amount: '10000' }],
  };
  const [s] = pending([contact('note', '', 'Confidentiel', 'invoice')], [inv, payment]);
  assert.equal(s.amount, 50000n);
  assert.equal(s.overdue.length, 1);
  const email = F.draft(q, S.snapshot().papers.get('FA1'), s, 'remind');
  assert.match(email, /500,00/);
  assert.doesNotMatch(email, /Confidentiel|10\/11\/2026/);
  assert.equal(pending([contact('promise', '2026-11-07', '', 'invoice')], [inv, payment])[0].ready, false);
  assert.equal(pending([contact('pause', '', 'Litige', 'invoice')], [inv, payment])[0].ready, false);
});
test('REG-004 · un avoir disponible, une retenue en attente ou un règlement soldé écartent la relance', () => {
  const credit = { ...inv, op: 'credit', ref: 'AV1', reason: 'Retour', source: inv.ref, amount: '5000' };
  const [s] = pending([], [inv, credit]);
  assert.equal(s.credit, true);
  assert.equal(s.ready, false);
  assert.throws(() => F.draft(q, S.snapshot().papers.get('FA1'), s, 'remind'));
  const paper = S.snapshot().papers.get('FA1');
  const filtered = { ...paper, dues: paper.dues.map((d) => ({ ...d, pending: true, retained: true })) };
  assert.equal(F.invoiceState(filtered, S.snapshot(), S.supply(), today).amount, 0n);
  const paid = {
    op: 'payment',
    ref: 'R1',
    date,
    cashed: date,
    mode: 'Virement',
    memo: '',
    party,
    amount: '120000',
    parts: [
      { id: 'FA1#1', amount: '60000' },
      { id: 'FA1#2', amount: '60000' },
    ],
  };
  assert.equal(pending([contact('promise', today, '', 'invoice')], [inv, paid])[0].ready, false);
});
test('REG-004 · rejeter source absente, historique incohérent, données supplémentaires et déclassement du format', () => {
  const e = contact();
  for (const patch of [
    { source: 'X' },
    { next: '2026-01-01' },
    { kind: 'invoice' },
    { kind: 'toString' },
    { action: 'paid' },
    { action: 'decline', note: '' },
    { channel: 'xx' },
    { note: 'a'.repeat(601) },
    { amount: '0' },
  ])
    assert.throws(() => open(data([{ ...e, data: { ...e.data, ...patch } }])));
  assert.throws(() => open({ ...data([e]), format: 'BatiCraft/Dossier-8' }));
  assert.throws(() =>
    open(
      data([
        { ...e, date: '2026-12-01' },
        { ...e, ref: 'S2' },
      ]),
    ),
  );
});
test('DEV-011 · recherche sans accents et CSV des seuls prix publics, sans formule ni note', () => {
  const filtered = W.filter([q], { sort: 'recent' }, 'cloture', () => 'Brouillon');
  assert.equal(filtered.length, 1);
  const csv = W.quotesCSV([
    {
      ...filtered[0],
      d: { ...q, client: ' =CMD;test', notes: 'secret' },
      price: { ht: 100000n, ttc: 120000n },
    },
  ]);
  assert.ok(csv.includes("' =CMD;test"));
  assert.ok(csv.includes('1000,00;1200,00'));
  assert.doesNotMatch(csv, /secret/);
});

test('REG-004 · protéger le rattachement des notes pendant une restauration', () => {
  const x = data([contact()]);
  open(x);
  for(const change of [{client:'Autre client'},{business:'Autre société'},{date:'2026-03-10'},{clientAddress:'1 rue du Test'}]) {
    assert.throws(()=>S.inspectArchive({...x,docs:[{...q,...change}]}),/Le suivi du devis/);
  }
  assert.equal(save().docs[0].client,q.client);
});
test('REG-004 · désactiver la relance de toutes les échéances en cas de promesse ou suspension', () => {
  for(const action of ['promise','pause']){
    const [s]=pending([contact(action,action==='promise'?'2026-11-06':'','En attente','invoice')],[inv]);
    assert.equal(F.reminders(S.snapshot(),S.supply(),today).size,0);
    assert.throws(()=>F.draft(q,S.snapshot().papers.get('FA1'),s,'remind'));
    assert.equal(F.reminders(S.snapshot(),S.supply(),'2026-11-07').size,action==='promise'?1:0);
  }
});
test('FAC-001 · deux clients homonymes avec des adresses distinctes gardent des codes séparés', () => {
  const first={...q,clientAddress:'12 rue du Test'};
  open({...data([],[inv]),docs:[first]});
  assert.equal(S.partyOf({...q,ref:'DV2',clientAddress:' 12 Rue  du test '}),inv.party);
  assert.notEqual(S.partyOf({...q,ref:'DV2',clientAddress:'1 rue du Test'}),inv.party);
  assert.notEqual(S.partyOf({...q,ref:'DV2'}),inv.party);
});

test('DEV-022 · un envoi noté est repris dans les rappels et le contact manuel prime', () => {
  const d = { ...q, tracking:{sent: date, last:date, refused:'', reason:'', count:0} };
  const state = (at, entries=[]) => {
    open({...data(entries),docs:[d]});
    const [item] = F.schedule([d], S.snapshot(), S.supply(), at);
    const list = Q.listState(d, at);
    assert.equal(item.ready, list.ready);
    assert.equal(item.next, list.next);
    return list;
  };
  assert.equal(state('2026-10-19').ready, false);
  assert.equal(state('2026-10-20').ready, true);
  const defer = { ...contact('call', '2026-11-12'), date:'2026-10-18' };
  const postponed = state(today,[defer]);
  assert.equal(postponed.ready, false);
  assert.equal(postponed.next, '2026-11-12');
  assert.equal(postponed.key, 'sent');
  assert.equal(state('2026-11-12',[defer]).ready, true);
  d.tracking.refused = today;
  assert.equal(state(today).key, 'refused');
  assert.equal(state(today).next, '');
});
test('REG-004 · le courrier reprend les seuls impayés échus, y compris après un envoi saisi dans Échanges', () => {
  const [s] = pending([contact('sent','','','invoice')],[inv]);
  const paper=S.snapshot().papers.get(inv.ref);
  const msg=Q.invoiceMessage(paper,today,s);
  assert.match(msg.subject,/Relance/);
  assert.match(msg.body,/600,00/);
  assert.doesNotMatch(msg.body,/200,00|10\/11\/2026/);
  const [promise]=pending([contact('promise','2026-11-13','','invoice')],[inv]);
  assert.doesNotMatch(Q.invoiceMessage({...paper,sent:[{date}]},today,promise).subject,/Relance/);
  const canceled={...paper,canceled:'AV01'};
  const closed=F.invoiceState(canceled,S.snapshot(),S.supply(),today);
  assert.equal(closed.amount,0n);
  assert.equal(closed.ready,false);
  assert.throws(()=>F.draft(q,canceled,closed,'send'),/annulée/);
  assert.throws(()=>Q.invoiceMessage(canceled,today,closed),/annulée/);
});
test('DEV-021 · aucun rappel du devis remplacé ou du devis qui reprend son acompte', () => {
  const d = { ...q, ref:'D2' };
  const deposit={ op:'deposit',ref:'AC1',date,quote:q.ref,party,mode:'Virement',cashed:date,memo:'',amount:'30000' };
  const version={ op:'version',ref:'VD1',date,source:q.ref,quote:d.ref };
  const archive={ ...data([contact('sent', today)],[deposit,version]),docs:[q,d] };
  open(archive);
  assert.equal(Q.listState(q,today).key,'old');
  assert.equal(Q.listState(q,today).ready,false);
  assert.equal(F.quoteState(d).state,'Acompte reçu');
  for(const change of [{business:'Autre'},{client:'Autre'},{clientAddress:'Autre adresse'}])
    assert.throws(()=>open({...archive,docs:[q,{...d,...change}]}),/reprend un acompte/);
});
