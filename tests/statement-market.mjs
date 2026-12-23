// FAC-020. Rapprocher les valeurs réellement rejouées par le moteur.
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { test } from 'node:test';
import { runInNewContext } from 'node:vm';
const load = (path, type) => readFile(new URL('../' + path, import.meta.url), type);
const { instance } = await WebAssembly.instantiate(await load('target/bridge.wasm'), {});
const files = ['acceptance', 'consumer', 'france', 'ledger', 'invoice-batch', 'invoice-print', 'statement-market', 'app'];
const scripts = await Promise.all(files.map(file => load('ui/' + file + '.js', 'utf8')));
const { M, B } = runInNewContext(scripts.join('\n').replace(/\nstart\(\);\s*$/, '') +
  '\nwasm=bridge; ({M:MarketStatement,B:SalesBook})', {
  bridge:instance.exports,
  document: {querySelectorAll: () => [], getElementById: () => ({}), addEventListener() {}},
  window: {location:{hash:''}, addEventListener() {}},
});
const date = '2026-03-10', today = '2026-04-15', party = 'C-1';
const q = {
  ref:'D1', date, title:'Mur <nord>', client:'=1+2', business:'Société fictive',
  groups:[{name:'Clôture', rows:[{name:'Détail confidentiel', hidden:true, q:'10', ref:'COUT', unit:'ml',
    disc:'0', tax:'20', price:'100', supplies:'123'}]}],
};
const stage = (ref, bps, quote='D1') => ({op:'progress', ref, party, date, first:date, count:1, bps, quote});
const receipt = {date, cashed:date, party, mode:'Virement', memo:'Note à exclure'};
const advance = { ...receipt, ref:'AC1', op:'deposit', quote:'D1', amount:'24000'};
const first = {...stage('S1', 5000), policy:'proportional', retention:{bp:500, date:'2027-03-10'}};
const pay = (ref, amount, id) => ({...receipt, ref, op:'payment', amount, parts:[{id,amount}]});
const replay = (events, docs=[q]) => B.replay(instance.exports,docs,events);

test('FAC-020 · provisoire, acompte au prorata, paiement annulé et retenue à confirmer', () => {
  const events = [advance,first,pay('R1','10000','S1#1'),pay('R2','1500','S1#1'),
    {op:'void',ref:'V1',source:'R2',date,reason:'Correction'}];
  const book = replay(events);
  const s = M.report(book,'S1','2027-04-20');
  assert.equal(s.final,false);
  assert.deepEqual([...s.start],[100000n,20000n,120000n]);
  assert.deepEqual([...s.remaining],[50000n,10000n,60000n]);
  assert.equal(s.received,24000n);
  assert.equal(s.deposit,12000n);
  assert.equal(s.paid,10000n);
  assert.equal(s.outstanding,38000n);
  assert.equal(s.held,3000n);
  assert.equal(s.pending,3000n);
  assert.equal(s.overdue,35000n);
  assert.equal(s.stages[0].payments.length,1);
  assert.throws(() => M.report(book,'AC1',today), /situation/);
  const paper = M.sheet(s);
  assert.match(paper,/Décompte provisoire/);
  assert.match(paper,/Mur &lt;nord&gt;/);
  assert.doesNotMatch(paper,/Détail confidentiel|Note à exclure|COUT|R2/);
  const csv = M.csv(s);
  assert.match(csv,/"'=1\+2"/);
  assert.match(csv,/;600,00;600,00;120,00;100,00;0,00;380,00;30,00;30,00;350,00;/);
  assert.equal(csv.trim().split('\r\n').length,2);
});

test('FAC-020 · avenant à un autre taux, deux moins-values et dernière situation depuis la première', () => {
  const item = {ref:'AVT1',name:'Couvertines <test>',q:'10',price:'50',unit:'ml',tax:'10',approved:date,proof:'Accord privé'};
  const doc = {...q, deductions:[{reason:'Nettoyage',amount:'10000',rate:'20'}]};
  const events = [advance, first];
  const {base, previous} = B.amend(instance.exports,doc,replay(events,[doc]).chains.get(doc.ref),[item],date);
  const lineBps = [5000,2000];
  const s2 = {...stage('S2',B.lineProgress(base.rows,lineBps,previous)),lineBps,extras:[item],policy:'proportional'};
  events.push(s2);
  const mid = M.report(replay(events,[doc]),'S1',today);
  assert.deepEqual([...mid.amendments],[50000n,5000n,55000n]);
  assert.deepEqual([...mid.billed],[55000n,10000n,65000n]);
  events.push({...stage('S3',10000),policy:'proportional',deduction:{reason:'Adaptation',rate:'10',amount:'5000'}});
  const s = M.report(replay(events,[doc]),'S1',today);
  assert.equal(s.final,true);
  assert.equal(s.stages.length,3);
  assert.equal(s.deposit,24000n);
  assert.deepEqual([...s.revised],[140000n,23000n,163000n]);
  assert.deepEqual([...s.deduction],[-5000n,-500n,-5500n]);
  assert.deepEqual([...s.billed],[135000n,22500n,157500n]);
  assert.deepEqual([...s.remaining],[0n,0n,0n]);
  assert.equal(s.outstanding,133500n);
  const paper = M.sheet(s);
  assert.match(paper,/Décompte définitif/);
  assert.match(paper,/Couvertines &lt;test&gt;/);
  assert.match(paper,/Nettoyage/);
  assert.match(paper,/Adaptation/);
  assert.doesNotMatch(paper,/Accord privé/);
});

test('FAC-020 · isoler les affectations par devis et éviter de déduire deux fois un avoir', () => {
  const other = {...q,ref:'D2'};
  const docs = [q, other];
  const events = [stage('S1',10000), stage('S2',10000,'D2'),
    {...pay('R1','30000','S1#1'),parts:[{id:'S1#1',amount:'20000'},{id:'S2#1',amount:'10000'}]},
    {op:'credit',ref:'AV1',quote:'D1',source:'S1',party,date,amount:'9000',reason:'Rectification'},
    {...pay('R2','3000','S1#1'),mode:'Avoir',credit:'AV1'},
    {...pay('R3','4000','S2#1'),mode:'Avoir',credit:'AV1'}];
  const book = replay(events,docs);
  const a = M.report(book,'S1',today);
  assert.equal(a.available,2000n);
  assert.equal(a.paid,20000n);
  assert.equal(a.applied,3000n);
  assert.equal(a.outstanding,97000n);
  assert.match(M.sheet(a),/avoirs à imputer/);
  const b = M.report(book,'S2',today);
  assert.equal(b.credits.length,0);
  assert.equal(b.available,0n);
  assert.equal(b.paid,10000n);
  assert.equal(b.applied,4000n);
  assert.equal(b.outstanding,106000n);
  assert.match(M.sheet(b),/AV1/);
});
