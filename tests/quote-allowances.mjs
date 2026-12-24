// MV-001 · Aides de calcul sans lien dynamique avec les postes du devis.
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { test } from 'node:test';
import { runInNewContext } from 'node:vm';
const load=(path,encoding='utf8')=>readFile(new URL('../'+path,import.meta.url),encoding);
const {instance}=await WebAssembly.instantiate(await load('target/bridge.wasm',null));
const files=['acceptance','consumer','france','ledger','balance-allowance','amount-target','supply','variants','app'];
const scripts=await Promise.all(files.map(name=>load('ui/'+name+'.js')));
const {Variants:V,AmountTarget:T}=runInNewContext(scripts.join('\n').replace(/\nstart\(\);\s*$/,'')+'\nwasm=bridge; ({Variants,AmountTarget})',{
  bridge:instance.exports,
  document:{querySelectorAll:()=>[],getElementById:()=>({}),addEventListener(){}},
  window:{location:{hash:''},addEventListener(){}},
});
const line=(name,price,patch={})=>({name,price,unit:'ml',q:'1',disc:'0',tax:'20',...patch});
const quote=()=>({
  groups:[
    {name:'Mur',rows:[
      line('Mur','600'),
      line('Couvertines','48',{q:'10',disc:'10'}),
      line('Hydrofuge','500',{option:true}),
      line('Dallage','500',{tax:'10'}),
    ]},
    {name:'Option',option:true,rows:[line('Éclairage','200')]},
  ],
  deductions:[{reason:'Réduction initiale',rate:'20',amount:'10320'}],
});
const percent=(value,rate='20')=>({mode:'percent',percent:value,rate});
const removal=(qty,rate='20')=>({mode:'post',post:'0-1',qty,rate});

test('MV-001 · répartir sur le reste de chaque taux sans inclure les options',()=>{
  const q=quote(),original=structuredClone(q),base=V.allowanceBasis(q);
  assert.equal(base.rates.get('20'),92880n);
  assert.equal(base.rates.get('10'),50000n);
  assert.deepEqual(Array.from(base.posts,p=>p.available),[54000n,38880n,50000n]);
  const x=V.allowance(base,percent('25'));
  assert.equal(x.amount,'23220');
  assert.match(x.reason,/25 %/);
  assert.equal(base.before.gross,166456n);
  assert.equal(V.totals({...q,deductions:[...q.deductions,x]}).gross,138592n);
  assert.equal(V.allowance(base,percent('100','10')).amount,'50000');
  assert.deepEqual(q,original);
});

test('MV-001 · quantité après remise et déduction antérieure, montant fixe et modifiable',()=>{
  const q=quote(),base=V.allowanceBasis(q);
  assert.equal(V.allowance(base,removal('10')).amount,'38880');
  const x=V.allowance(base,removal('2,5'));
  assert.equal(x.amount,'9720');
  assert.equal(x.reason,'Retrait de 2,5 ml · Couvertines');
  assert.deepEqual(Object.keys(x).sort(),['amount','rate','reason']);
  q.deductions.push(x);
  assert.equal(V.allowanceBasis(q).rates.get('20'),83160n);
  assert.equal(V.allowanceBasis(q,1).rates.get('20'),92880n);
  assert.equal(V.allowanceBasis(q,1).before.gross,154792n);
  q.groups[0].rows[1].price='54';
  assert.equal(x.amount,'9720');
  assert.equal(V.allowance(V.allowanceBasis(q,1),{mode:'amount',amount:'100',rate:'10'}).amount,'10000');
});

test('MV-001 · respecter le plafond, les décimales et le taux effectif',()=>{
  const q=quote(),base=V.allowanceBasis(q);
  for(const input of [percent('0'),percent('1,111'),percent('100,01'),percent('99','0'),
    removal('0'),removal('10,001'),removal('1,0001'),removal('2','10'),{...removal('1'),post:'0-2'},
    {mode:'amount',rate:'20',amount:'928,81'},{mode:'amount',rate:'10',amount:'-1'}])
    assert.throws(()=>V.allowance(base,input));
  q.france={vat:'reverse'};
  const edit=V.allowanceBasis(q,0);
  assert.equal(edit.before,null);
  assert.equal(edit.rates.get('0'),153200n);
  assert.throws(()=>V.allowance(edit,percent('100','0')),/laisser/);
  assert.equal(V.allowance(edit,removal('1','0')).amount,'4320');
});

test('MV-001 · arrondir les demi-centimes et ne pas recopier une ligne masquée',()=>{
  const q={groups:[{name:'Essai',rows:[line('Interne','0,03',{hidden:true}),
    line('Finition','0,01',{q:'3',disc:'50'})]}]};
  const base=V.allowanceBasis(q);
  assert.equal(base.posts.length,1);
  assert.equal(base.rates.get('20'),5n);
  assert.equal(V.allowance(base,percent('10')).amount,'1');
  assert.equal(V.allowance(base,removal('1')).amount,'1');
  assert.equal(V.allowance(base,removal('3')).amount,'2');
  assert.throws(()=>V.allowance(base,percent('1')),/centime/);
  assert.throws(()=>V.allowance(base,{...removal('1'),post:'0-0'}));
});

test('MV-001 · rappel des moins-values, sans attribuer un motif libre à un poste',()=>{
  const q={groups:[{name:'Clôture',rows:[line('Mur','100'),line('Mur','100')]}]};
  const x=V.allowance(V.allowanceBasis(q),removal('1'));
  q.deductions=[{...x,reason:'Retrait personnalisé'}];
  const next=V.allowanceBasis(q);
  assert.deepEqual(Array.from(next.posts,p=>p.available),[5000n,5000n]);
  assert.deepEqual(next.previous,q.deductions);
  assert.equal(V.allowanceBasis(q,0).previous.length,0);
});

test('MV-001 · budget TTC du devis entier, hors options, avec remise et deux taux',()=>{
  const q=quote(),original=structuredClone(q),base=V.allowanceBasis(q);
  const target=(value,rate='20')=>V.allowance(base,{mode:'target',target:value,rate});
  const item=target('1544,56');
  assert.equal(item.amount,'10000');
  const next={...q,deductions:[...q.deductions,item]};
  assert.equal(V.totals(next).gross,154456n);
  assert.equal(V.allowanceBasis(next).rates.get('10'),50000n);
  const edit=V.allowanceBasis(next,1);
  assert.equal(V.allowance(edit,{mode:'target',target:'1544.56',rate:'20'}).amount,'10000');
  for(const s of ['0','1664,56','1664,57','-1','1,234',''])assert.throws(()=>target(s));
  assert.throws(()=>target('550','10'));
  assert.equal(target('550','20').amount,'92880');
  assert.deepEqual(q,original);
});

test('MV-002 · le montant HT annoncé reste identique après le choix du total voisin',()=>{
  const q={groups:[{name:'Mur',rows:[line('Mur','10')]}]};
  const plan=T.quotation(instance.exports,V.allowanceBasis(q));
  const result=T.solve(plan,'20',48n,500);
  assert.equal(result.amount,0n);
  assert.throws(()=>T.exact(result),/centime/);
  assert.equal(result.choices[1].value,47n);
  assert.equal(result.choices[1].ht,959n);
  for (const bp of [0,500,1250]) for (const count of [1,12]) {
    for(let n=0n;n<100n;n++) {
      const proposed=T.solve(plan,'20',n,bp,count);
      for(const {ht,value} of proposed.choices) {
        assert.equal(T.exact(T.solve(plan,'20',value,bp,count)),ht);
      }
    }
  }
});
