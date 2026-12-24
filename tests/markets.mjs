// FAC-017/FAC-020. Un regroupement ne crée ni facture ni règlement.
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { test } from 'node:test';
import { runInNewContext } from 'node:vm';
const load = (path, type) => readFile(new URL('../' + path, import.meta.url), type);
const { instance } = await WebAssembly.instantiate(await load('target/bridge.wasm'), {});
const files = ['acceptance', 'consumer', 'france', 'ledger', 'invoice-batch', 'invoice-print',
  'statement-market', 'markets', 'app'];
const scripts = await Promise.all(files.map(file => load('ui/' + file + '.js', 'utf8')));
const { M, B, F } = runInNewContext(scripts.join('\n').replace(/\nstart\(\);\s*$/, '') +
  '\nwasm=bridge; ({M:Markets,B:SalesBook,F:France})', {
  bridge:instance.exports,
  document: {querySelectorAll: () => [], getElementById: () => ({}), addEventListener() {}},
  window: {location:{hash:''}, addEventListener() {}},
});

const date = '2026-03-10', today = '2026-04-15', party = 'C-1';
const quote = (ref,tax='20') => ({
  ref, date, title:'Mur <nord>', client:'=1+2', business:'Société fictive',
  groups:[{name:'Clôture', rows:[{name:'Ligne confidentielle', hidden:true, q:'10', ref:'COUT', unit:'ml',
    disc:'0', tax, price:'100', supplies:'123'}]}],
});
const stage = (ref, quote, bps) => ({op:'progress', ref, party, date, first:date, count:1, bps, quote});
const receipt = {date, cashed:date, party, mode:'Virement', memo:'Note à exclure'};
const advance = (ref,quote) => ({ ...receipt, ref, op:'deposit', quote, amount:'24000'});
const market = {ref:'MAR-01',name:'Cour & jardin',quotes:['D1','D2']};
const replay = (docs,events=[]) => B.replay(instance.exports,docs,events);
const docs = [quote('D1'), quote('D2','10'), quote('D3'), quote('D4')];

test('FAC-017 · vérifier les références de marchés et l’unicité des rattachements', () => {
  const b = replay(docs), second = {...market,ref:'MAR-02',quotes:['D3','D4']};
  const validate = list => M.validate(list,docs,b);
  for (const invalid of [null, {total:100}, {...market,name:' '}, {...market,name:'X\nY'}, {...market,ref:'x'},
    {...market,billed:1}, {...market,quotes:['D1']}, {...market,quotes:['D1','D1']}, {...market,quotes:['D1','Z']}])
    assert.throws(() => validate([invalid]));
  assert.throws(() => validate([market,{...second,ref:market.ref}]), /référence/);
  assert.throws(() => validate([market,{...second,quotes:['D3','D1']}]), /une fois/);
  assert.doesNotThrow(() => validate([market,second]));
  assert.throws(() => M.report({...market,quotes:['D1','D1']},docs,b,today),/une fois/);
});

test('FAC-017 · isoler les comptes, émetteurs, factures ordinaires et indices d’un même devis', () => {
  function verify(patch,events=[]) {
    const rows = [docs[0],{...docs[1],...patch}];
    M.validate([{...market,quotes:rows.map(q => q.ref)}],rows,replay(rows,events));
  }
  for (const patch of [{client:'Autre'},{business:'Autre'},{clientAddress:'Autre rue'},{ref:'D1-R01'},
    {tracking:{refused:date}},{corrects:{invoice:'F1',reason:'Reprise'}},{direct:true}])
    assert.throws(() => verify(patch));
  assert.throws(() => verify({},[stage('S1','D1',5000),{...advance('AC1','D2'),party:'C-2'}]),/comptes/);
  assert.throws(() => verify({},[{op:'invoice',ref:'F1',party,date,first:date,count:1,quote:'D2'}]),/ordinaire/);
  const known = replay(docs,[stage('S1','D3',5000),{...advance('AC1','D4'),party:'C-2'}]);
  assert.throws(() => M.validate([market],docs,known),/Plusieurs comptes/);
  const emails = docs.map((q,i) => ({...q,clientEmail:'client'+i+'@example.invalid'}));
  assert.throws(() => M.validate([market],emails,replay(emails)),/Coordonnées/);
});

test('FAC-020 · un acompte repris suit son nouveau devis, même sans situation', () => {
  const b = replay(docs,[advance('AC1','D1'),{op:'version',ref:'VD1',source:'D1',quote:'D2',date}]);
  assert.throws(() => M.validate([market],docs,b),/remplacé/);
  const s = M.report({...market,quotes:['D2','D3']},docs,b,today);
  assert.equal(s.final,false);
  assert.equal(s.received,24000n);
  assert.equal(s.deposit,0n);
  assert.equal(s.outstanding,0n);
  assert.equal(s.remaining[2],230000n);
  assert.match(M.csv(s), /"C-1";"D2";/);
  assert.match(M.sheet(s),/Sans situation/);
});

test('FAC-020 · devis sans facture, acompte, retenue et travaux soldés ne se compensent pas', () => {
  const events = [advance('AC1','D1'),{...stage('S1','D1',5000),policy:'proportional',
    retention:{bp:500,date:'2027-03-10'}},stage('S2','D2',10000),advance('AC3','D3'),
    {...receipt,op:'payment',ref:'R1',amount:'30000',
      parts:[{id:'S1#1',amount:'20000'},{id:'S2#1',amount:'10000'}]},
    {op:'credit',ref:'AV1',quote:'D1',source:'S1',party,date,amount:'9000',reason:'Rectification'},
    {...receipt,op:'payment',ref:'R2',amount:'4000',parts:[{id:'S2#1',amount:'4000'}],mode:'Avoir',credit:'AV1'}];
  const before = JSON.stringify({docs,events});
  const b = replay(docs,events);
  const s = M.report({...market,name:'@cour',quotes:docs.map(q => q.ref)},docs,b,today);
  assert.equal(s.final,false);
  assert.deepEqual([...s.start],[400000n,70000n,470000n]);
  assert.deepEqual([...s.remaining],[250000n,50000n,300000n]);
  assert.deepEqual([...s.billed],[150000n,20000n,170000n]);
  assert.equal(s.received,48000n);
  assert.equal(s.deposit,12000n);
  assert.equal(s.paid,30000n);
  assert.equal(s.applied,4000n);
  assert.equal(s.available,5000n);
  assert.equal(s.outstanding,124000n);
  assert.equal(s.held,3000n);
  assert.equal(s.pending,3000n);
  assert.equal(s.overdue,121000n);
  const paper = M.sheet(s), csv = M.csv(s);
  assert.match(paper,/Mur &lt;nord&gt;/);
  assert.match(csv,/"'@cour";/);
  assert.match(csv,/"'=1\+2";"C-1";"D3";/);
  assert.equal(csv.trim().split('\r\n').length,5);
  assert.doesNotMatch(paper + csv,/Ligne confidentielle|COUT|Note à exclure/);
  assert.equal(before,JSON.stringify({docs,events}));
});

test('FAC-020 · distinguer un avenant négatif, un complément et une remise au solde', () => {
  const item = {ref:'AVT1',name:'Travaux <test>',q:'1',price:'100',unit:'ml',tax:'20',approved:date,proof:'Accord privé'};
  const events = [stage('S1','D1',4000),
    {...stage('S2','D1',6667),lineBps:[7000,10000],extras:[{...item,reduction:true}]},
    {...stage('S3','D2',10000),lineBps:[10000,10000],extras:[{...item,price:'200',tax:'10'}],
      deduction:{rate:'10',reason:'Ajustement',amount:'5000'}}];
  const s = M.report(market,docs,replay(docs,events),today);
  assert.deepEqual([...s.amendments],[10000n,0n,10000n]);
  assert.deepEqual([...s.deduction],[-5000n,-500n,-5500n]);
  assert.deepEqual([...s.billed],[175000n,23500n,198500n]);
  assert.deepEqual([...s.remaining],[30000n,6000n,36000n]);
  assert.deepEqual(Array.from(s.taxes,t => [t.label,t.ht,t.vat,t.ttc,t.remaining]), [
    ['10 %',115000n,11500n,126500n,0n],['20 %',60000n,12000n,72000n,30000n],
  ]);
  assert.match(M.sheet(s),/Ventilation de TVA des travaux/);
  assert.match(M.csv(s),/;-100,00;-20,00;-120,00;/);
  assert.match(M.sheet(s),/Travaux &lt;test&gt;/);
  assert.doesNotMatch(M.sheet(s) + M.csv(s),/Accord privé/);
  events.push(stage('S4','D1',10000));
  const final = M.report(market,docs,replay(docs,events),today);
  assert.equal(final.final,true);
  assert.equal(final.outstanding,234500n);
  assert.equal(final.remaining[0],0n);
});

test('FAC-020 · conserver les centimes de TVA arrondis sur deux devis au même taux', () => {
  const rows = [quote('D1'),quote('D2')];
  for (const q of rows) Object.assign(q.groups[0].rows[0],{q:'1',price:'0,03'});
  const book = replay(rows,[stage('S1','D1',10000),stage('S2','D2',10000)]);
  const s = M.report(market,rows,book,today);
  // 0,01 € par devis, alors qu'un seul arrondi sur 0,06 € ne donnerait que 0,01 €.
  assert.deepEqual(Array.from(s.taxes,t => [t.label,t.ht,t.vat,t.ttc,t.remaining]),
    [['20 %',6n,2n,8n,0n]]);
  book.papers.get('S2').taxes[0].vat = 0n;
  assert.throws(() => M.report(market,rows,book,today),/ventilation de TVA/);
});

test('FAC-020 · conserver les bases à réaliser distinctes à 0 %, en franchise et en autoliquidation', () => {
  const rows = ['normal','franchise','reverse'].map((vat,i) => ({
    ...quote('D' + (i+1),'0'),
    france:{...F.base,vat,kind:'pro',buyerId:'123456789',subcontract:vat === 'reverse',nature:'services'},
  }));
  const s = M.report({...market,quotes:rows.map(q => q.ref)},rows,replay(rows),today);
  assert.deepEqual(Array.from(s.taxes,t => [t.label,t.remaining]),
    [['0 %',100000n],['Autoliquidation',100000n],['Franchise',100000n]]);
  assert.equal(M.csv(s).trim().split('\r\n').length,4);
});
