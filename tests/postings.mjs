// CAB-002 · Vérifier les propositions sur le journal et les calculs Rust du dossier.
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { test } from 'node:test';
import { runInNewContext } from 'node:vm';

const load = (name, encoding) => readFile(new URL('../' + name, import.meta.url), encoding);
const { instance } = await WebAssembly.instantiate(await load('target/bridge.wasm'), {});
const files = ['app', 'acceptance', 'consumer', 'france', 'ledger', 'supply', 'postings'];
const [app, ...scripts] = await Promise.all(files.map(name => load('ui/' + name + '.js', 'utf8')));
const helpers = [
  app.match(/^const units = .*$/m)[0],
  app.match(/^const vat = .*$/m)[0],
  app.match(/function scaled\([^]*?\n\}/)[0],
];
const { SalesBook, Supply, Postings } = runInNewContext(
  [...helpers, ...scripts, '({SalesBook, Supply, Postings})'].join('\n'),
  { wasm: instance.exports },
);
const date = '2026-01-31', next = '2026-02-01', party = 'CLI-01';
const row = (price, tax) => ({name:'Pose', ref:'P', q:'1', unit:'h', disc:'0', price, tax});
const quote = (ref) => ({
  ref, client:'Client test', business:'Société test', date,
  groups:[{name:'Lot', rows:[row('100','20'),row('50','10')]}]
});
const invoice = {ref:'F1', op:'invoice', quote:'D1', party, date, first:date, count:1};
const credit = {...invoice, ref:'AV1', op:'credit', reason:'Retour', source:'F1', amount:'3500'};
const payment = {
  ref:'R1', op:'payment', party, mode:'Virement', memo:'', date, cashed: date,
  amount:'3000', parts:[{id:'F1#1', amount:'3000'}],
};
const cancel = {ref:'AN1', op:'void', source:'R1', date:next, reason:'Erreur'};
const book = (...events) => SalesBook.replay(instance.exports, [quote('D1'), quote('D2')], events);
const sites = ['EX-D101','EX-D103'].map(ref=>({ref,status:'active'}));
const supply = (log=[]) => Supply.replay(log, sites, sites);
const prepare = (ledger, options={}, inventory=supply()) =>
  Postings.prepare(ledger,inventory,{from: date, to: next,...options});
const line = (batch, ref, account) => batch.rows.find(r=>r.ref===ref && r.account===account);
const checkEntries = (batch) => {
  const sums = new Map();
  for(const r of batch.rows) {
    const key = r.journal + '/' + r.ref;
    assert.ok(r.name && r.label && r.party && typeof r.rate === 'string');
    assert.ok((r.debit > 0n && r.credit === 0n) || (r.credit > 0n && r.debit === 0n));
    sums.set(key, (sums.get(key) || 0n) + r.debit - r.credit);
  }
  for(const [key, balance] of sums) assert.equal(balance,0n,key);
};

test('CAB-002 · comptes personnalisables, contrôles et dates inclusives', () => {
  const {defaults,labels,validate} = Postings;
  assert.deepEqual(Object.keys(defaults),Object.keys(labels));
  assert.equal(validate(defaults),true);
  for (const client of ['41','41111111111','401000',' 410000','ABCD00','411.00',411000])
    assert.throws(()=>validate({...defaults,client}));
  assert.throws(()=>validate({...defaults, extra:'123456'}));
  assert.throws(()=>validate({}));
  const ledger = book(invoice);
  assert.throws(()=>prepare(ledger,{from:'2026-02-30'}), /dates/);
  assert.throws(()=>prepare(ledger,{to:'2026-01-30'}), /dates/);
  assert.equal(prepare(ledger,{from:next}).rows.length,0);
  const batch = prepare(ledger,{accounts:{...defaults,client:'4112345678'},to:date});
  assert.equal(line(batch,'F1','4112345678').debit,17500n);
  assert.equal(defaults.client,'411000');
});

test('CAB-002 · facture à deux taux, avoir et imputation sans faux virement', () => {
  const ledger = book(invoice,credit,{...payment,mode:'Avoir',credit:'AV1'});
  const batch = prepare(ledger);
  checkEntries(batch);
  assert.equal(batch.rows.length,10);
  assert.equal(batch.rows.every(r=>r.journal==='VE'),true);
  assert.equal(batch.rows.find(r=>r.ref==='F1' && r.account==='445710' && r.rate==='20').credit,2000n);
  assert.equal(batch.rows.find(r=>r.ref==='F1' && r.account==='704000' && r.rate==='10').credit,5000n);
  assert.equal(line(batch,'AV1','411000').credit,3500n);
  assert.match(batch.issues[0].reason,/sans mouvement/);
  assert.equal(ledger.papers.get('F1').balance,14500n);
});

test('CAB-002 · chaque situation ne porte que sur la production de sa période', () => {
  const first = {...invoice, op:'progress', bps:4000};
  const ledger = book(first,{...first,ref:'F2', date:next, first:next, bps:10000});
  const batch = prepare(ledger);
  checkEntries(batch);
  assert.equal(line(batch,'F1','411000').debit,7000n);
  assert.equal(line(batch,'F2','411000').debit,10500n);
  ledger.papers.get('F1').gross++;
  assert.throws(()=>prepare(ledger),/déséquilibrée/);
});

test('CAB-002 · caisse, banque et contrepassation dans le mois de l’annulation', () => {
  for (const [mode, journal, account] of [['Espèces','CA','530000'],['Virement','BQ','512000']]) {
    const ledger = book(invoice,{...payment,mode},cancel);
    const original = line(prepare(ledger,{to:date}), 'R1',account);
    assert.equal(original.debit,3000n);
    assert.equal(original.journal,journal);
    const feb = prepare(ledger,{from:next});
    assert.equal(feb.rows.length,2);
    assert.equal(line(feb,'AN1',account).credit,3000n);
    checkEntries(feb);
  }
  const early = prepare(book(invoice,{...payment,cashed:'2026-02-02'},cancel),{from:next});
  assert.equal(early.rows.length,0);
  assert.match(early.issues[0].reason,/avant encaissement/);
});

test('CAB-002 · un chèque n’alimente la banque qu’une fois et à la date de remise', () => {
  const check = {...payment,mode:'Chèque'};
  assert.match(prepare(book(invoice,check)).issues[0].reason,/sans remise/);
  const ledger = book(invoice,check,{ref:'B1',op:'bank',date:next,bank:'Test',refs:['R1']});
  assert.equal(prepare(ledger,{to:date}).rows.some(r=>r.journal==='BQ'),false);
  const feb = prepare(ledger,{from:next});
  assert.equal(feb.rows.length,2);
  assert.equal(line(feb,'R1','512000').debit,3000n);
  assert.match(feb.rows[0].label,/B1/);
});

test('CAB-002 · acomptes, retenues et pièces liées sont signalés, même hors période initiale', () => {
  const deposit={...payment,op:'deposit',quote:'D1',ref:'AC1'};
  for (const ledger of [
    book(deposit,invoice,credit,{...payment,cashed:next}),
    book({...invoice,retention:{bp:500,date:next}},credit,{...payment,cashed:next})
  ]) {
    const batch = prepare(ledger);
    assert.equal(batch.rows.length,0);
    for(const ref of ['F1','AV1','R1']) assert.ok(batch.issues.some(i=>i.ref===ref));
    assert.equal(prepare(ledger,{from:next}).issues.length,1);
  }
});

test('CAB-002 · TVA achat absente, saisie positive et zéro explicite restent distincts', () => {
  const inventory = supply(Supply.example(date));
  const run = (n) => prepare(book(),{buyTax:new Map([['FA-001',n]])},inventory);
  const empty = prepare(book(),{},inventory);
  assert.equal(empty.rows.length,0);
  assert.equal(empty.issues.length,2);
  const vat = run(6552n);
  checkEntries(vat);
  assert.equal(line(vat,'FA-001','601000').debit,32760n);
  assert.equal(line(vat,'FA-001','445660').debit,6552n);
  assert.equal(line(vat,'FA-001','401000').credit,39312n);
  assert.equal(vat.issues[0].ref,'PA-001');
  assert.match(vat.issues[0].reason,/TTC/);
  const zero = run(0n);
  checkEntries(zero);
  assert.equal(zero.issues.length,0);
  assert.equal(line(zero,'PA-001','401000').debit,10000n);
  assert.equal(line(zero,'PA-001','512000').credit,10000n);
  assert.equal(line(zero,'FA-001','445660'),undefined);
  assert.equal(inventory.bills.get('FA-001').balance,22760n);
  for(const invalid of [-1n,9007199254740991n, 123, '0', null]) assert.throws(()=>run(invalid),/TVA/);
});

test('CAB-002 · le cabinet doit examiner une sous-traitance sans TVA facturée', () => {
  const inventory = supply([...Supply.example(date),{op:'bill',ref:'S1',date:next,order:'BC-003',document:'EXT-12',amount:'40000',due:next}]);
  const run = tax => prepare(book(),{from:next,buyTax:new Map([['S1',tax]])},inventory);
  assert.match(run(0n).issues[0].reason,/autoliquidation/);
  const taxed=run(8000n);
  assert.equal(line(taxed,'S1','605000').debit,40000n);
  assert.equal(line(taxed,'S1','401000').credit,48000n);
  checkEntries(taxed);
});

test('CAB-002 · un identifiant commun aux deux journaux de paiements est explicitement écarté', () => {
  const ledger = book(invoice,{...payment,ref:'PA-001'});
  const batch = prepare(ledger,{buyTax:new Map([['FA-001',0n]])},supply(Supply.example(date)));
  assert.equal(batch.rows.some(r=>r.ref==='PA-001'),false);
  assert.equal(batch.issues[0].ref,'PA-001');
  assert.match(batch.issues[0].reason,/commune/);
  checkEntries(batch);
});

test('GL-006 · l’alerte sur un chèque client ne renvoie pas à un achat de même numéro', () => {
  const ledger = book(invoice,{...payment,ref:'PA-001',mode:'Chèque'});
  const inventory = supply(Supply.example(date).map(e => e.op==='pay'?{...e,date:next}:e));
  const options = {buyTax:new Map([['FA-001',6552n]])};
  const first = prepare(ledger,{...options,to:date},inventory).issues;
  assert.equal(first.length,1);
  assert.match(first[0].reason,/sans remise/);
  assert.equal(first[0].bill,undefined);
  const second = prepare(ledger,{...options,from:next},inventory).issues;
  assert.equal(second.length,1);
  assert.equal(second[0].bill,'FA-001');
  assert.equal(second[0].ref,first[0].ref);
});

test('CAB-002 · une ventilation spécifique bloque aussi les avoirs et règlements associés', () => {
  for(const france of [{nature:'mixed'},{nature:'goods'},{vat:'reverse'}]) {
    const ledger=book(invoice,credit,payment);
    ledger.papers.get('F1').quote.france=france;
    const batch = prepare(ledger);
    assert.equal(batch.rows.length,0);
    assert.equal(batch.issues.length,3);
    assert.ok(batch.issues.every(i=>i.reason.includes('cabinet')));
  }
});

test('CAB-002 · le règlement de février relit la TVA de la pièce de janvier', () => {
  const log = Supply.example(date);
  const inventory=supply(log.map(e=>e.op==='pay'?{...e,date:next}:e));
  const run = tax => prepare(book(),{from:next,buyTax:new Map([['FA-001',tax]])},inventory);
  const batch=run(0n);
  assert.equal(batch.rows.length,2);
  assert.equal(line(batch,'PA-001','512000').credit,10000n);
  assert.equal(run(6552n).issues[0].ref,'PA-001');
  assert.throws(()=>run(32761n),/TVA/);
});

test('CAB-002 · aucun prélèvement réparti sur deux pièces n’est dupliqué ou tronqué', () => {
  const second = {...invoice,quote:'D2',ref:'F2'};
  const split = {...payment,mode:'Prélèvement',parts:[{id:'F1#1',amount:'500'},{id:'F2#1',amount:'2500'}]};
  const batch = prepare(book(invoice,second,split));
  assert.equal(batch.rows.filter(r=>r.ref==='R1').length,2);
  assert.equal(line(batch,'R1','512000').debit,3000n);
  assert.match(line(batch, 'R1', '512000').label, /F1, F2/);
  const excluded=prepare(book(invoice,{...second,retention:{bp:500,date:next}},split));
  assert.ok(excluded.issues.some(i=>i.ref==='R1' && i.reason.includes('F2')));
  assert.equal(excluded.rows.length,5);
  checkEntries(excluded);
});
