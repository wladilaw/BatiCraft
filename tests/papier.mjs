// DOC-002 · Papier à en-tête réglable, mentions en pied et options à cocher.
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
const source=[...helpers.map(re=>app.match(re)[0]),...(await Promise.all(modules.map(load))),
  '({Letterhead,invoiceSheet,documentFoot,addressLines})'].join('\n');
const run=(globals={})=>runInNewContext(source,{atob,wasm:instance.exports,...globals});
const {Letterhead,invoiceSheet,documentFoot,addressLines}=run();
const old={business:'Maçonnerie fictive',accent:'forest',logo:'',trade:'Murs et clôtures',address:'1 rue Modèle, 10000 Troyes',
  phone:'',email:'',contact:''};
const full={...old,color:'#1d4e9e',style:'classic',show:'both',legal:'SARL fictive, SIRET 000 000 000 00000',
  cover:'Garantie décennale : Assureur Exemple',bank:'IBAN FR00 0000, BIC XXXXXXXX'};
const line=(name,q,price,more={})=>({name,ref:'',q,unit:'ml',price,disc:'0',tax:'20',option:false,hidden:false,...more});
const quote=(more={})=>({business:old.business,letterhead:full,ref:'DV-1',title:'Mur de clôture',site:'',client:'Client fictif',
  clientAddress:'12 rue de l’Exemple, 10000 Troyes',date:'2026-12-23',validity:'30 jours',terms:'',notes:'',image:'',
  groups:[{name:'Mur',option:false,rows:[line('Mur en parpaings','36','95',{unit:'m²'}),
    line('Couvertine en béton','20','28',{variants:[line('Couvertine en tuiles','20','46')]}),
    line('Enduit gratté','36','32',{unit:'m²',option:true})]}],
  deductions:[{reason:'Enduit non réalisé',amount:'45000',rate:'20'}],...more});
const result={priceRows:[[342000n,56000n,115200n]],totals:[[353000n,70600n,423600n]],html:'<div class="pair grand">4 236,00 €</div>'};
const plain=s=>s.replace(/[\u00a0\u202f]/g,' ');

test('DOC-002 · anciens profils lisibles, nouveaux réglages complets et bornés',()=>{
  const valid=p=>Letterhead.valid(p,old.business);
  assert.ok(valid(old));
  assert.ok(valid(full));
  assert.ok(valid({...full,color:'',style:'band',show:'logo'}));
  const {bank,...partial}=full;
  for(const p of [partial,...[{style:'autre'},{style:['band']},{show:'constructor'},{color:'#FFFFFF'},{color:'#f5d90a'},
    {color:'red'},{legal:'x'.repeat(221)},{cover:'a\nb'},{bank:null},{extra:''}].map(patch=>({...full,...patch}))])
    assert.equal(valid(p),false,JSON.stringify(p).slice(-90));
});
test('DOC-002 · une couleur trop claire est assombrie jusqu’à un texte lisible',()=>{
  const channel=n=>n/255<=.04045?n/255/12.92:((n/255+.055)/1.055)**2.4;
  const contrast=c=>{const [r,g,b]=[1,3,5].map(i=>channel(parseInt(c.slice(i,i+2),16)));return 1.05/(.2126*r+.7152*g+.0722*b+.05);};
  for(const c of ['#f5d90a','#ffffff','#7fd1c7','#ff7f00','#9ad0f5']){
    const out=Letterhead.readable(c);
    assert.match(out,/^#[0-9a-f]{6}$/);
    assert.ok(contrast(out)>=4.5,c+' → '+out);
    assert.equal(Letterhead.readable(out),out);
  }
  assert.equal(Letterhead.readable('#1d4e9e'),'#1d4e9e');
  for(const c of ['','red','#fff','#GGGGGG',null,12])assert.equal(Letterhead.readable(c),'');
});
test('DOC-002 · les teintes viennent du logo, sans blanc, gris ni transparence',()=>{
  const paint=(n,rgba)=>Array.from({length:n},()=>rgba).flat();
  const pixels=[...paint(400,[255,255,255,255]),...paint(300,[90,90,90,255]),...paint(200,[29,78,158,255]),
    ...paint(60,[176,64,32,255]),...paint(500,[0,200,0,0]),...paint(3,[120,20,120,255])];
  assert.deepEqual([...Letterhead.tones(pixels)],['#1d4e9e','#b04020']);
  assert.deepEqual([...Letterhead.tones(paint(50,[255,255,255,255]))],[]);
});
test('DOC-002 · options et variante à cocher, hors total, avec leur écart HT et TTC',()=>{
  const printed=plain(Letterhead.sheet(quote(),result,false));
  assert.equal(printed.match(/<table/g).length,1);
  const [retained,offers]=printed.split('class="lh-extra"');
  assert.doesNotMatch(retained,/tuiles|gratté/);
  assert.match(retained,/lh-num">1\.2</);
  assert.match(retained,/−450,00 €/);
  assert.match(offers,/gratté <span class="lh-muted">\(option\)/);
  assert.match(offers,/À la place de : Couvertine en béton \(ligne 1\.2\)/);
  assert.match(offers,/Écart \+360,00 € HT, \+432,00 € TTC/);
  assert.equal(offers.match(/lh-tick/g).length,2);
  assert.match(printed,/Bon pour accord/);
  assert.match(printed,/Cochez les options/);
  assert.doesNotMatch(printed,/<th>Remise|<th>TVA/);
  const agreed=plain(Letterhead.sheet(quote(),result,true));
  assert.doesNotMatch(agreed,/lh-tick|Bon pour accord/);
  assert.match(agreed,/Écart \+360,00 € HT/);
});
test('DOC-002 · remise et taux ont leur colonne seulement quand ils varient',()=>{
  const q=quote({deductions:[]});
  q.groups[0].rows[0].disc='5';
  q.groups[0].rows[1].tax='10';
  const printed=Letterhead.sheet(q,result,false);
  assert.match(printed,/<th>Remise<\/th><th>TVA<\/th>/);
  assert.match(printed,/<td>5 %<\/td><td>20 %<\/td>/);
});
test('DOC-002 · le papier de l’entreprise remplace la mention du logiciel sur le devis seulement',()=>{
  const owned=Letterhead.sheet(quote(),result,false);
  assert.doesNotMatch(owned,/BatiCraft|Simulation/);
  assert.match(owned,/SIRET 000 000 000 00000/);
  assert.match(owned,/Assureur Exemple/);
  assert.match(owned,/data-file="Devis DV-1 Client fictif"/);
  assert.match(Letterhead.sheet(quote({letterhead:undefined}),result,false),/BatiCraft · Simulation de devis/);
  assert.match(run({privateTrial:true}).Letterhead.sheet(quote(),result,false),/Simulation de devis/);
  const inv={quote:quote(),ref:'FA-1',label:'Facture directe',kind:'invoice',date:'2026-12-23',advances:[],dues:[],taxes:[],
    rows:[{...line('Mur','36','95'),net:342000n}],ht:342000n,vat:68400n,gross:410400n,deposit:0n,due:410400n,paid:0n,balance:410400n};
  const unpaid=plain(invoiceSheet(inv));
  assert.match(unpaid,/Ne pas émettre/);
  assert.match(unpaid,/IBAN FR00 0000/);
  assert.match(unpaid,/bp-final"><dt>Net à payer/);
  assert.doesNotMatch(unpaid,/Reste dû/);
  const paid=plain(invoiceSheet({...inv,paid:410400n,balance:0n}));
  assert.match(paid,/bp-final"><dt>Reste dû/);
  assert.doesNotMatch(paid,/IBAN/);
});
test('DOC-002 · aucun texte saisi ne sort du pied imprimé dans la marge',()=>{
  const business='A"}</style><script>x</script>\\';
  const foot=documentFoot(quote({business,letterhead:{...full,business,legal:'"} body{display:none}'}}));
  const style=foot.match(/<style>([\s\S]*)<\/style>$/)[1];
  assert.doesNotMatch(style,/<|script|display/);
  assert.equal(style.match(/content:"(?:\\[0-9a-f]+ )*"/g).length,3);
  assert.doesNotMatch(foot,/<script/);
});
test('DOC-002 · l’adresse se coupe avant le code postal',()=>{
  assert.deepEqual([...addressLines('12 rue du Port, 51100 Reims')],['12 rue du Port','51100 Reims']);
  assert.deepEqual([...addressLines('Lieu-dit La Plaine')],['Lieu-dit La Plaine']);
  assert.deepEqual([...addressLines('')],[]);
});
