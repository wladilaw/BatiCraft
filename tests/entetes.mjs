// DOC-001 · Aucune donnée interne, URL distante ou ligne masquée dans la sortie client.
import assert from 'node:assert/strict';
import {test} from 'node:test';
import {readFile} from 'node:fs/promises';
import {runInNewContext} from 'node:vm';
const load=name=>readFile(new URL('../ui/'+name+'.js',import.meta.url),'utf8');
const app=await load('app');
const helpers=[/^const esc = [\s\S]*?;$/m,/^const dateText = .*;$/m,/^const priceText = [\s\S]*?;$/m,
  /^function scaled\([^)]*\)\s*\{[\s\S]*?^\}/m,/^function monetary\([^)]*\)\s*\{[\s\S]*?^\}/m];
const {instance}=await WebAssembly.instantiate(await readFile(new URL('../target/bridge.wasm',import.meta.url)));
const modules=['acceptance','consumer','ledger','france','tender','variants','invoice-print','letterhead'];
const {Letterhead,invoiceSheet,France}=runInNewContext([
  ...helpers.map(re=>app.match(re)[0]),...(await Promise.all(modules.map(load))),
  '({Letterhead,invoiceSheet,France})',
].join('\n'),{atob,wasm:instance.exports});
const identity={business:'Entreprise fictive',trade:'Gros œuvre <test>',address:'1 rue de Démo',accent:'clay',
  phone:'03 00 00 00 00',email:'bureau@example.invalid',contact:'Chargé fictif',logo:''};
const line={name:'Couvertines béton',ref:'COUV',q:'1',unit:'forfait',price:'240',disc:'0',tax:'10'};
const q={business:identity.business,letterhead:identity,ref:'D1',title:'Mur en parpaings',site:'Chantier B',
  france:{...France.base,kind:'pro',vat:'normal',sellerId:'000123455',buyerAddress:'Adresse client fictive'},
  client:'Client <fictif>',date:'2026-01-03',terms:'Virement',validity:'30 jours',notes:'Note <test>',image:'',
  groups:[{name:'Maçonnerie',rows:[
    {...line,variants:[{...line,name:'Couvertines en tuiles',price:'200',supplies:'ne pas imprimer'}]},
    {...line,option:true,name:'Peinture',price:'70'},
    {...line,name:'Ligne interne',hidden:true,price:'100'}]}],
  deductions:[{reason:'Récupération <client>',amount:'4000',rate:'10'}]};
const result={priceRows:[[24000n,7000n,10000n]],html:'<div class="grand">330,00 €</div>'};
test('DOC-001 · le modèle est validé à l’import et attaché à son entreprise',()=>{
  const valid=p=>Letterhead.valid(p,identity.business);
  assert.ok(valid(identity));
  assert.ok(valid({...identity,logo:'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII='}));
  for(const p of [null,[],{},...[
    {trade:'A\nB'},{accent:'constructor'},{accent:['clay']},{email:'invalide'},{business:'Autre'},
    {logo:'https://example.invalid/logo.png'},{logo:'data:image/svg+xml;base64,MTIz'},
    {logo:'data:image/png;base64,MTIz'},{phone:'x'.repeat(141)},{extra:true},{address:null}
  ].map(patch=>({...identity,...patch}))]) assert.equal(valid(p),false);
});
test('DOC-001 · options et variantes séparées, une seule déduction et une seule assiette',()=>{
  const printed=Letterhead.sheet(q,result,false);
  assert.match(printed,/Gros œuvre &lt;test&gt;/);
  assert.match(printed,/Client &lt;fictif&gt;/);
  assert.match(printed,/Récupération &lt;client&gt;/);
  assert.doesNotMatch(printed,/Ligne interne|ne pas imprimer/);
  const retained=printed.split('class="lh-extra"')[0];
  assert.match(retained,/−40,00 €/);
  assert.doesNotMatch(retained,/tuiles|Peinture/);
  assert.match(printed,/Peinture/);
  assert.match(printed,/Écart −40,00 € HT/);
  assert.match(printed,/sur 300,00 € HT/);
  assert.match(printed,/30,00 €<\/b>/);
  assert.match(printed,/330,00 €/);
  assert.match(printed,/SIREN 000123455/);
  assert.match(printed,/Adresse client fictive/);
  assert.match(printed,/Brouillon/);
  assert.match(Letterhead.sheet({...q,letterhead:undefined},result,true),/Accord consigné/);
});
test('DOC-001 · la facture conserve son identité, la ligne signée et les totaux de la pièce',()=>{
  const inv={quote:q,ref:'F1',label:'Facture',kind:'invoice',date:q.date,advances:[],dues:[],taxes:[],
    rows:[{...line,net:24000n},{...line,name:'Moins-value · Récupération',deduction:true,
      price:'40,00',net:-4000n}],ht:20000n,vat:2000n,gross:22000n,due:22000n,paid:0n,balance:22000n};
  const printed=invoiceSheet(inv);
  assert.match(printed,/lh-clay/);
  assert.match(printed,/bureau@example\.invalid/);
  assert.match(printed,/−40,00 €/);
  assert.match(printed,/−40,00 €/);
  assert.match(printed,/220,00 €/);
  assert.match(printed,/Ne pas émettre/);
  assert.doesNotMatch(printed,/Peinture|tuiles|ne pas imprimer/);
});
