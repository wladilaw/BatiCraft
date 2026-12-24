// DEV-028. Vérifier la feuille de vente avec le même pont Rust que les devis.
import { readFile } from 'node:fs/promises';
import { test } from 'node:test';
import { runInNewContext } from 'node:vm';
import assert from 'node:assert/strict';

const read = (file, enc='utf8') => readFile(new URL('../' + file, import.meta.url), enc);
const {instance} = await WebAssembly.instantiate(await read('target/bridge.wasm', null));
const files = ['acceptance', 'consumer', 'france', 'ledger', 'tender', 'texts', 'variants',
  'supply', 'quotes', 'choices', 'quote-pricing', 'app'];
const scripts = await Promise.all(files.map(name => read('ui/' + name + '.js')));
const supply = { sources:new Set(), contacts:new Map(), parties:new Map(), orders:new Map(),
  touches:new Map(), advanceRefs:new Set() };
const api = runInNewContext(scripts.join('\n').replace(/\nstart\(\);\s*$/,'') +
  '\nwasm=bridge; ({...QuotePricing, scaled, set(q,save) {doc=q;docs=[q];past=[];future=[q];storeDoc=()=>save;},' +
  ' summary(q){doc=q;lastResult=priced(doc);summaryCosts();return lastResult;}, current:()=>[doc,past,future]})', {
  bridge:instance.exports,
  document:{querySelectorAll:()=>[],getElementById:()=>({}),addEventListener(){}},
  window:{location:{hash:''},addEventListener(){}},
  Sales:{supply:()=>supply, locked:()=>false, snapshot:()=>({chains:new Map(),successors:new Map(),advancesOf:()=>[]})},
  Advances:{pending:()=>[]}, Versions:{correction:()=>null},
});
const item = {ref:'M1',name:'Mur',q:'2',unit:'m²',tax:'20',disc:'10',price:'100',
  supplies:'50',labour:'30',fees:'10',option:false,hidden:false};
function quote() {
  const tile = {...item,ref:'C1',name:'Couvertines',unit:'ml',q:'1',disc:'0',tax:'10',supplies:'40',labour:'20',fees:'5'};
  return {title:'Maçonnerie',ref:'DP-01',date:'2026-12-11',client:'Client fictif',business:'Entreprise fictive',
    site:'Rue du test',notes:'',image:'',deductions:[{reason:'Nettoyage assuré par le client',amount:'2000',rate:'20'}],
    groups:[
      {name:'Mur',option:false,rows:[{...item},{...item,option:true,price:'400'}]},
      {name:'Finition',option:false,rows:[tile,{...tile,ref:'',unit:'forfait',price:'0',textOnly:true}]},
      {name:'Travaux facultatifs',option:true,rows:[{...item}]}]};
}
const goal = {mode:'margin',margin:'25',selected:['0-0','1-0'],onlyRaise:true};
const coeffs = {mode:'coefficients',supplies:'1,2',labour:'1.50',fees:'1',selected:['0-0','1-0']};

test('DEV-028 · coûts et marges après remise et moins-value, jamais sur les options ni les notes', () => {
  const q = quote(), original = JSON.stringify(q);
  const {before,after,groups,changes} = api.plan(q,goal);
  assert.equal(before.items.length,2);
  assert.equal(before.lots.length,2);
  assert.equal(before.ht,26000n);
  assert.equal(before.gross,30200n);
  assert.equal(before.total.known,24500n);
  assert.equal(before.total.margin,1500n);
  assert.equal(before.items[0].margin,-2000n);
  assert.equal(before.total.losses,1);
  assert.equal(changes,1);
  assert.equal(groups[0].rows[0].price,'133,34');
  assert.equal(groups[0].rows[0].disc,'10');
  assert.equal(groups[0].rows[1],q.groups[0].rows[1]);
  assert.equal(groups[1].rows[0],q.groups[1].rows[0]);
  assert.equal(groups[2].rows[0],q.groups[2].rows[0]);
  assert.equal(after.ht,32001n);
  assert.equal(after.gross,37401n);
  assert.equal(after.total.margin,7501n);
  assert.equal(after.total.losses,0);
  assert.equal(after.deduction,2000n);
  assert.equal(JSON.stringify(q),original);
});

test('DEV-028 · le récapitulatif et l’étude de prix partagent la marge de chaque lot', () => {
  const q = quote();
  const result = api.summary(q), before = api.evaluate(q);
  assert.equal(result.issue, '');
  assert.equal(result.all.unknown, 0);
  assert.equal(result.priceRows[0][0], 18000n);
  assert.equal(result.netRows[0][0], 16000n);
  assert.equal(result.groups[0].net, 16000n);
  assert.equal(result.groups[1].net, 10000n);
  assert.equal(result.all.net, before.ht);
  assert.equal(result.all.net - result.all.s - result.all.l - result.all.f, before.total.margin);
});

test('DEV-028 · coefficients distincts, application par poste et baisse explicite', () => {
  const q = quote();
  const result = api.plan(q,coeffs);
  assert.equal(result.changes,2);
  assert.equal(result.after.items[0].sale,23000n);
  assert.equal(result.after.items[1].sale,8300n);
  assert.equal(result.after.total.margin,4800n);
  assert.equal(result.after.gross,34330n);
  assert.equal(api.plan(q,{...coeffs,onlyRaise:true}).changes,1);
  assert.equal(api.plan(q,{...coeffs,selected:['1-0']}).after.items[0].price,10000n);
  assert.equal(api.plan(q,{...goal,selected:[]}).changes,0);
});

test('DEV-028 · coûts incomplets, ligne masquée comprise, remise intégrale et ventilation après modification', () => {
  const q = quote();
  q.groups[1].rows[0].fees = '';
  q.groups[0].rows.push({...item,hidden:true},{...item,disc:'100'});
  const {after} = api.plan(q,{...goal,selected:['0-0']});
  assert.equal(after.total.missing,1);
  assert.equal(after.total.margin,null);
  assert.equal(after.total.known,54000n);
  assert.equal(after.items[2].margin,-18000n);
  assert.ok(after.items[1].net < 18000n);
  assert.equal(after.items[0].net + after.items[1].net,40001n);
  for (const id of ['0-1','1-0','0-3','9-2']) {
    assert.throws(() => api.plan(q,{...goal,selected:[id]}), /indisponible|sélection/);
  }
  assert.throws(() => api.plan({...q,direct:true},goal),/devis/);
});

test('DEV-028 · refuser les valeurs invalides et conserver les moins-values au bon taux', () => {
  const q = quote();
  for (const margin of ['100','-3','0,001','']) assert.throws(() => api.plan(q,{...goal,margin}), /marge/);
  for (const fees of ['0','1,00001','-1','']) assert.throws(() => api.plan(q,{...coeffs,fees}), /coefficient/);
  q.deductions[0].amount = '17000';
  const original = JSON.stringify(q);
  assert.throws(() => api.plan(q,{...coeffs,supplies:'0,1',labour:'0,3'}),/taux/);
  assert.equal(JSON.stringify(q),original);
});

test('DEV-028 · le centime proposé atteint la marge, le centime inférieur la manque', () => {
  for (const qty of ['0,001','0,17','1','2,333','98,02']) {
    for (const disc of ['0','0,01','10','32,1','99,99']) {
      const q = quote();
      delete q.deductions;
      Object.assign(q.groups[0].rows[0], {q:qty,disc});
      const {after} = api.plan(q,{...goal,onlyRaise:false});
      const x = after.items[0];
      assert.ok(x.sale * 7500n >= x.cost[3] * 10000n);
      const lower = instance.exports.variant_net(api.scaled(qty,3),x.price-1n,api.scaled(disc,2));
      assert.ok(lower * 7500n < x.cost[3] * 10000n);
    }
  }
});

test('DEV-028 · prix et annulation indivisibles, protection des devis engagés et des consultations anciennes', () => {
  const q = quote(), original = JSON.stringify(q);
  api.set(q,false);
  assert.throws(() => api.commit(q,original,goal), /Enregistrement impossible/);
  assert.equal(JSON.stringify(q),original);
  assert.equal(api.current()[1].length,0);
  assert.equal(api.current()[2].length,1);
  api.set(q,true);
  supply.advanceRefs.add(q.ref);
  assert.throws(() => api.commit(q,original,goal), /engagé/);
  supply.advanceRefs.clear();
  supply.touches.set('quote:'+q.ref,[]);
  assert.equal(api.draft(q),false);
  supply.touches.clear();
  assert.equal(api.draft({...q,tracking:{sent:'2026-12-20',last:'2026-12-20'}}),false);
  q.title = 'Modification concurrente';
  assert.throws(() => api.commit(q,original,goal), /changé/);
  q.title = 'Maçonnerie';
  assert.equal(api.commit(q,original,coeffs),2);
  assert.equal(api.current()[1].length,1);
  assert.equal(JSON.stringify(api.current()[1][0]),original);
  assert.equal(api.current()[2].length,0);
  assert.equal(q.groups[0].rows[0].price,'127,78');
});

test('PRX-002 · coût et vente ont des bases distinctes, sélection automatique et alerte après déduction', () => {
  const q = quote(), before = api.evaluate(q), markup = {...goal,mode:'markup'};
  const selected = api.below(before,markup);
  assert.deepEqual([...selected],['0-0']);
  const result = api.plan(q,{...markup,selected},before);
  assert.equal(result.groups[0].rows[0].price,'125,00');
  assert.equal(result.groups[1].rows[0],q.groups[1].rows[0]);
  assert.equal(result.groups[0].rows[1],q.groups[0].rows[1]);
  assert.equal(result.targets.get('0-0'),22500n);
  assert.equal(result.after.items[0].net,20500n);
  assert.deepEqual([...result.shortfalls].map(x => x.id),['0-0']);
  assert.equal(api.plan(q,{...goal,margin:'20'}).groups[0].rows[0].price,'125,00');
  assert.equal(api.plan(q,{...markup,margin:'100'}).groups[0].rows[0].price,'200,00');
  assert.throws(() => api.plan(q,{...markup,margin:'-1'}),/bénéfice/);
  assert.throws(() => api.below(before,{...markup,margin:'1,001'}),/bénéfice/);
  assert.equal(q.groups[0].rows[0].price,'100');
});

test('PRX-003 · un prix imposé inchangé expose la perte même si la vente est positive', () => {
  const q = quote();
  delete q.deductions;
  Object.assign(q.groups[0].rows[0],{q:'1',disc:'0',price:'115',supplies:'80'});
  const before = api.evaluate(q);
  const x = before.items[0];
  assert.equal(x.margin,-500n);
  assert.equal(instance.exports.ratio(x.cost[3],x.net,0),-435n);
  assert.equal(instance.exports.ratio(x.cost[3],x.net,1),-417n);
  const preserved = api.plan(q,{...goal,selected:[]},before);
  assert.equal(preserved.after.items[0].price,11500n);
  assert.deepEqual([...api.below(before,goal)],['0-0']);
});

test('PRX-002 · le pont vérifie les bornes, les coefficients, les unités et les demi-centimes', () => {
  const {quote_target:target, quote_price:price} = instance.exports;
  assert.equal(target(1n,1n,1n,1,12500n,15000n,10000n),4n);
  assert.equal(target(10000n,0n,0n,2,2500n,0n,0n),12500n);
  assert.equal(target(10000n,0n,0n,0,2000n,0n,0n),12500n);
  assert.equal(target(10000n,0n,0n,0,10000n,0n,0n),-1n);
  assert.equal(target(100n,0n,0n,1,10000n,0n,10000n),-1n);
  assert.equal(target(-1n,0n,0n,2,2500n,0n,0n),-1n);
  assert.equal(target(1n,0n,0n,3,2000n,0n,0n),-1n);
  assert.equal(target(9007199254740991n,0n,0n,2,1n,0n,0n),-1n);
  assert.equal(price(500n,0n,1n),1n);
  assert.equal(price(1n,9999n,9007199254740991n),-1n);
  assert.equal(price(1n,10000n,1n),-1n);
  assert.equal(price(0n,0n,1n),-1n);
  assert.equal(price(1n,0n,0n),-1n);
});
