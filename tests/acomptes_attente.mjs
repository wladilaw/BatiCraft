// ACO-001 · Acomptes préparés sur un devis incomplet, hors facturation.
import assert from 'node:assert/strict';
import {test} from 'node:test';
import {readFile} from 'node:fs/promises';
import {runInNewContext} from 'node:vm';
const load=(file,encoding='utf8')=>readFile(new URL('../'+file,import.meta.url),encoding);
const {instance}=await WebAssembly.instantiate(await load('target/bridge.wasm',null),{});
const names=['app','acceptance','consumer','france','ledger','sales','supply','advances'];
const [app,...scripts]=await Promise.all(names.map(n=>load('ui/'+n+'.js')));
const {Sales,Supply,Advances,France,restore}=runInNewContext([
  app.match(/^const units = .*$/m)[0],
  app.match(/^const vat = .*$/m)[0],
  app.match(/function scaled\([^]*?\n\}/)[0],
  'let docs=[]; const valid=q=>!!q.ref;',
  ...scripts,'({Sales,Supply,Advances,France,restore:data=>{docs=Sales.load(data);return JSON.parse(Sales.serialize())}})',
].join('\n'),{wasm:instance.exports,TextEncoder,Blob,atob});
const quote='D-01',date='2026-12-01',planned='2026-12-03',memo='Versement prévu',mode='Virement';
const q={ref:quote,date,client:'Client fictif',business:'Entreprise fictive',
  groups:[{name:'Maçonnerie',rows:[{name:'Mur en parpaings',q:'1',unit:'ml',price:'1000',disc:'0',tax:'20'},
    {name:'Option',option:true,q:'1',unit:'ml',price:'9999',disc:'0',tax:'20'}]}]};
const plan={op:'preDeposit',date,ref:'PREAC-001',data:{quote,source:'',planned,memo,amount:'15000',mode}};
const update={...plan,ref:'PREAC-002',data:{...plan.data,source:plan.ref,amount:'10000'}};
const drop={op:'dropDeposit',ref:'ANAC-001',date,data:{quote,source:update.ref}};
const deposit={op:'deposit',quote,ref:'AC-1',preDeposit:update.ref,date:planned,cashed:planned,
  memo,mode,amount:'10000',party:'C1'};
const invoice={op:'invoice',quote,date:planned,ref:'FA-1',party:'C1',first:planned,count:1};
const pack=(purchases=[plan,update],events=[],docs=[q])=>({
  format:'BatiCraft/Dossier-9',docs,events,purchases,sites:[],slots:[],
});
const loadPack=(...args)=>Sales.init(pack(...args));
const mutate=data=>({...plan,data:{...plan.data,...data}});

test('ACO-001 · préparation sans société, client ou ligne, modification puis abandon sans avoir',()=>{
  const docs=[{...q,client:'',business:'',groups:[]}];
  const saved=restore(pack([plan,update],[],docs));
  assert.equal(saved.format,'BatiCraft/Dossier-9');
  assert.equal(saved.events.length,0);
  assert.equal(Sales.locked(docs[0]),false);
  assert.equal(Sales.supply().advanceRefs.has(quote),true);
  assert.equal(Sales.snapshot().papers.size,0);
  assert.equal(Sales.snapshot().receipts.size,0);
  assert.equal(Sales.snapshot().chains.size,0);
  const reopened=Sales.init(saved);
  assert.equal(reopened.inventory.moves.length,0);
  assert.equal(reopened.inventory.bills.size,0);
  const notes=[...saved.purchases,drop];
  assert.equal(Advances.verify([],notes).rows[0].removed,drop.ref);
  assert.equal(loadPack(notes).inventory.advanceRefs.size,0);
  assert.throws(()=>loadPack([plan,update,drop],[deposit]));
  assert.throws(()=>loadPack([plan,update,drop,{...update,ref:'A3',data:{...update.data,source:update.ref}}]));
  assert.throws(()=>loadPack([plan,update,drop,{...drop,ref:'D2'}]));
});

test('ACO-001 · un seul transfert, retenu une fois dans le solde de la facture hors options',()=>{
  const previews=Advances.verify([],[plan,update]);
  restore(pack());
  const forecast=Advances.projection(q,previews.rows);
  assert.equal(forecast.total,120000n);
  assert.equal(forecast.left,110000n);
  const saved=restore(pack([plan,update],[deposit,invoice]));
  const {parsed,inventory}=Sales.init(saved);
  assert.equal(Advances.verify(saved.events,saved.purchases).rows[0].issued,deposit.ref);
  assert.equal(parsed.receipts.size,1);
  assert.equal(parsed.papers.get(invoice.ref).deposit,10000n);
  assert.equal(parsed.papers.get(invoice.ref).due,110000n);
  assert.equal(parsed.papers.get(invoice.ref).balance,110000n);
  assert.equal(Sales.locked(q),true);
  assert.throws(()=>loadPack([plan,update],[deposit,{...deposit,ref:'AC-2'}]));
  assert.throws(()=>Supply.replay([...inventory.log,drop],[],[q],2,parsed));
  assert.throws(()=>Supply.replay([...inventory.log,{...update,ref:'P3',data:{...update.data,source:update.ref}}],[],[q],2,parsed));
});

test('ACO-001 · un acompte non confirmé ne minore jamais la somme exigible',()=>{
  const {parsed}=loadPack([plan,update],[invoice]);
  assert.equal(parsed.receipts.size,0);
  assert.equal(parsed.papers.get(invoice.ref).deposit,0n);
  assert.equal(parsed.papers.get(invoice.ref).balance,120000n);
  assert.throws(()=>loadPack([plan,update],[invoice,deposit]));
  assert.equal(loadPack([plan,update,drop],[invoice]).parsed.receipts.size,0);
});

test('ACO-001 · import strict des montants, dates, références et liens à la facture d’acompte',()=>{
  for(const amount of ['0','00','01','1,50','-1','9007199254740992',' 1',1,[],null])
    assert.throws(()=>loadPack([mutate({amount})]));
  for(const patch of [{planned:'2026-02-29'},{mode:'Avoir'},{memo:'x\nx'},{memo:'a'.repeat(141)},
    {source:'BAD'},{quote:'ABSENT'},{receipt:'AC-1'},{paid:true}])
    assert.throws(()=>loadPack([mutate(patch)]));
  for(const patch of [{mode:'Chèque'},{cashed:'2026-12-05'},{memo:'Modifié'},{amount:'10001'},
    {preDeposit:plan.ref},{preDeposit:null},{preDeposit:['PREAC-002']}])
    assert.throws(()=>loadPack([plan,update],[{...deposit,...patch}]));
  assert.throws(()=>loadPack([], [deposit]));
  assert.throws(()=>loadPack([plan,update], [{...invoice,preDeposit:update.ref}]));
  assert.throws(()=>Sales.init({...pack(),format:'BatiCraft/Dossier-8'}));
});

test('ACO-001 · les données anciennes restent lisibles et les plafonds du devis sont vérifiés à l’émission',()=>{
  const prior={...deposit};
  delete prior.preDeposit;
  const before=Sales.init({format:'BatiCraft/Dossier-2',docs:[q],events:[prior]});
  assert.equal(before.parsed.receipts.size,1);
  const tooMuch=mutate({amount:'120001'});
  assert.equal(loadPack([tooMuch]).parsed.receipts.size,0);
  assert.throws(()=>loadPack([tooMuch],[{...deposit,preDeposit:plan.ref,amount:'120001'}]),/dépassent/);
});

test('ACO-001 · un import qui lie une préparation ne contourne pas les contrôles du versement',()=>{
  const customer={...q,france:{...France.base,kind:'person'}};
  assert.equal(loadPack([plan,update],[],[customer]).parsed.papers.size,0);
  assert.throws(()=>loadPack([plan,update],[deposit],[customer]),/cadre de conclusion/);
  const business={...q,france:{...France.base,kind:'pro'}};
  const cash={...deposit,mode:'Espèces'};
  const draft={...update,data:{...update.data,mode:cash.mode}};
  assert.equal(loadPack([plan,draft],[],[business]).parsed.receipts.size,0);
  assert.throws(()=>loadPack([plan,draft],[cash],[business]),/Espèces/);
});
