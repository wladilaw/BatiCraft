// FIN-004 · Revue d’exercice avec les vrais journaux, le pont WASM et la sauvegarde rejouée.
import assert from 'node:assert/strict';
import {webcrypto} from 'node:crypto';
import {readFile} from 'node:fs/promises';
import {test} from 'node:test';
import {runInNewContext} from 'node:vm';

const load=(file,encoding='utf8')=>readFile(new URL('../'+file,import.meta.url),encoding);
const {instance}=await WebAssembly.instantiate(await load('target/bridge.wasm',null),{});
const names=['app','acceptance','consumer','france','ledger','supply','postings','practice','cab-pack',
  'matching','general','statements','assets','vat-control','carry','cutoff','closing'];
const [app,...scripts]=await Promise.all(names.map(n=>load('ui/'+n+'.js')));
const {SalesBook,Supply,Closing,Assets,Cutoff}=runInNewContext([
  app.match(/^const units = .*$/m)[0],
  app.match(/^const vat = .*$/m)[0],
  app.match(/function scaled\([^]*?\n\}/)[0],
  ...scripts,'({SalesBook,Supply,Closing,Assets,Cutoff})',
].join('\n'),{wasm:instance.exports,crypto:webcrypto,TextEncoder,Blob,atob});

const from='2025-01-01', to='2025-12-31', today='2026-01-12';
const book=SalesBook.replay(instance.exports,[],[]);
const sites=['EX-D101','EX-D103'].map(ref=>({ref,status:'active'}));
function replay(events) {
  const log=JSON.parse(JSON.stringify(events));
  return Supply.replay(log,sites,sites,log.length,book);
}
const build=(events,start=from,asOf=today)=>Closing.build(book,replay(events),start,asOf);
const line=(account,accountName,n)=>({
  account,accountName,party:'',name:'',debit:String(n>0n?n:0n),credit:String(n<0n?-n:0n),
});
const cash=n=>line('512000','Banque',n);
const entry=(ref,lines,date=to)=>({
  op:'glEntry',ref,date,data:{journal:'OD',piece:ref,pieceDate:date,label:'Exemple fictif',lines},
});
const fees=entry('FRAIS',[line('627000','Frais de banque',2425n),cash(-2425n)]);
const payment=entry('PAIE',[line('641000','Rémunérations',10000n),cash(-10000n)]);
function checks(c,prefix='REV') {
  return c.steps.map(({key},i)=>({
    op:'clReview',ref:prefix+'-'+i,date:today,
    data:{from:c.d.from,stamp:c.stamp,task:key,done:true,memo:'Contrôle de démonstration'},
  }));
}
async function complete(events) {
  const initial=await build(events);
  const reviewed=[...events,...checks(initial)];
  const current=await build(reviewed);
  return [...reviewed,{op:'clFinish',ref:'FIN',date:today,data:Closing.finishData(current,'Examen terminé')}];
}
const reopen={op:'clReopen',ref:'REOUV',date:today,data:{from,source:'FIN',memo:'Pièce rectificative'}};

test('FIN-004 · exercice décalé, année bissextile et refus de périodes ambiguës',async()=>{
  assert.equal(Closing.period('2023-03-01').to,'2024-02-29');
  assert.equal(Closing.period('2025-07-01').to,'2026-06-30');
  assert.equal(Closing.period(from).to,to);
  for (const date of ['2025-07-02','2025-02-29','9999-12-01','2025-13-01','',null])
    assert.throws(()=>Closing.period(date));
  await assert.rejects(build([],from,'2025-02-31'));
  const empty=await build([]);
  assert.ok(empty.blockers.some(m=>m.includes('Aucune écriture')));
  const early=await build([fees],from,'2025-12-30');
  assert.ok(early.blockers.some(m=>m.includes('en cours')));
  assert.throws(()=>Closing.openingData(early));
});

test('FIN-004 · les six étapes valident la même version puis la perte passe une seule fois en AN',async()=>{
  const ready=await build([fees]);
  assert.match(ready.stamp,/^[a-f0-9]{64}$/);
  assert.equal(ready.checked,0);
  assert.equal(ready.steps.length,6);
  assert.equal(ready.blockers.length,0);
  assert.equal(ready.state,'À préparer');
  const log=[fees,...checks(ready)];
  const partial=await build(log.slice(0,-1));
  assert.equal(partial.checked,5);
  assert.throws(()=>Closing.finishData(partial,'Revue incomplète'));
  const checked=await build(log);
  assert.equal(checked.stamp,ready.stamp);
  assert.equal(checked.checked,6);
  const events=await complete([fees]);
  const c=await build(events);
  assert.equal(c.stale,false);
  assert.equal(c.state,'Revue terminée');
  assert.equal(c.history.length,7);
  assert.equal(c.carryIssues.length,0);
  assert.throws(()=>Closing.finishData(c,'Double clôture'));
  const data=Closing.openingData(c);
  assert.equal(data.journal,'AN');
  assert.equal(data.lines.find(r=>r.account==='129000').debit,'2425');
  const opening={op:'glEntry',ref:'AN1',date:c.plan.date,data};
  const replayed=await build([...events,opening]);
  assert.equal(replayed.stamp,c.stamp);
  assert.equal(replayed.generated.ref,opening.ref);
  assert.equal(replayed.openings.length,1);
  assert.throws(()=>Closing.openingData(replayed),/déjà/);
  const next=await build([...events,opening],c.plan.date,'2027-01-01');
  assert.equal(next.d.opening,true);
  assert.equal(next.d.debit,2425n);
  assert.equal(next.statements.result,0n);
  const alternate={...opening,data:{...data,piece:'REPRISE-MANUELLE'}};
  const existing=await build([...events,alternate]);
  assert.equal(existing.generated,undefined);
  assert.throws(()=>Closing.openingData(existing),/déjà/);
  const cancel={op:'glReverse',ref:'CP1',date:opening.date,data:{source:'AN1',memo:'Reprise corrigée'}};
  const corrected=await build([...events,opening,cancel]);
  assert.equal(corrected.openings.length,0);
  assert.notEqual(Closing.openingData(corrected).piece,data.piece);
});

test('FIN-004 · une opération rétroactive invalide les avis et suspend la reprise',async()=>{
  const before=await build([fees]);
  const reviewed=await build([fees,...checks(before),payment]);
  assert.notEqual(reviewed.stamp,before.stamp);
  assert.equal(reviewed.checked,0);
  assert.ok(reviewed.steps.every(s=>s.old&&!s.done));
  assert.throws(()=>Closing.finishData(reviewed,'À vérifier'));
  const events=await complete([fees]);
  const stale=await build([...events,payment]);
  assert.equal(stale.state,'À reprendre');
  assert.equal(stale.stale,true);
  assert.throws(()=>Closing.openingData(stale));
  const later=entry('APRES',payment.data.lines,'2026-01-03');
  const unchanged=await build([...events,later]);
  assert.equal(unchanged.stamp,before.stamp);
  assert.equal(unchanged.stale,false);
});

test('FIN-004 · clôture en fin de période, date d’ouverture et garde-fous du rejeu',async()=>{
  const events=await complete([fees]);
  const reviews=events.slice(0,-1), finish=events.at(-1);
  const dayEnd=await build(events.map(e=>({...e,date:to})),from,to);
  assert.throws(()=>Closing.openingData(dayEnd),/date/);
  assert.throws(()=>replay([...reviews,{...finish,date:'2025-12-30'}]));
  assert.throws(()=>replay([...reviews,{...finish,date:'2026-01-11'}]));
  assert.throws(()=>replay([...reviews,{...reviews[1],ref:'REV-TOT',date:to}]));
  assert.throws(()=>replay([...reviews,{...finish,data:{...finish.data,memo:''}}]));
  assert.throws(()=>replay([...reviews,{...finish,data:{...finish.data,stamp:'0'.repeat(64)}}]));
  assert.throws(()=>replay([...reviews.slice(0,-1),finish]));
  const undone={...reviews[1],ref:'REV-BIS',data:{...reviews[1].data,done:false}};
  assert.throws(()=>replay([...reviews,undone,finish]));
  assert.throws(()=>replay([...events,undone]));
  assert.throws(()=>replay([...events,{...finish,ref:'FIN-2'}]));
});

test('FIN-004 · réouverture motivée et conservée, aucun avis ancien réactivé',async()=>{
  const events=await complete([fees]);
  for (const data of [{memo:''},{memo:'  '},{source:'ABS'},{source:null},{other:0}])
    assert.throws(()=>replay([...events,{...reopen,data:{...reopen.data,...data}}]));
  assert.throws(()=>replay([...events,{...reopen,date:to}]));
  const reopened=await build([...events,reopen]);
  assert.equal(reopened.checked,0);
  assert.ok(!reopened.finish);
  assert.equal(reopened.history.length,8);
  assert.equal(reopened.history.at(-1).data.memo,'Pièce rectificative');
  assert.throws(()=>Closing.openingData(reopened));
  assert.throws(()=>replay([...events,reopen,{...reopen,ref:'REOUV2'}]));
  const applied=[...events,reopen,...checks(reopened,'AUTRE')];
  const second=await build(applied);
  assert.equal(second.checked,6);
  assert.equal(second.stamp,reopened.stamp);
  const done=await build([...applied,{op:'clFinish',date:today,ref:'FIN-2',data:Closing.finishData(second,'Rectifié')}]);
  assert.equal(done.finish.ref,'FIN-2');
});

test('FIN-004 · périodes chevauchantes refusées mais exercices contigus autorisés',async()=>{
  const events=await complete([fees]);
  const overlap=await build(events,'2024-07-01');
  assert.ok(overlap.blockers.some(m=>m.includes('recouvre')));
  const duplicate={op:'clFinish',ref:'FIN-B',date:today,data:{from:overlap.d.from,stamp:overlap.stamp,memo:'Double'}};
  assert.throws(()=>replay([...events,...checks(overlap,'CROISE'),duplicate]),/couvre/);
  const after=await build(events,'2026-01-01');
  assert.ok(!after.blockers.some(m=>m.includes('recouvre')));
});

test('FIN-004 · import strict des événements de revue',async()=>{
  const sample=checks(await build([fees]))[0];
  for (const patch of [
    {task:'autre'},{task:'toString'},{task:null},{done:1},{done:'true'},
    {memo:'retour\nligne'},{memo:'x'.repeat(241)},{memo:' note'},
    {stamp:'a'.repeat(63)},{stamp:'Z'.repeat(64)},{stamp:[]},
    {from:'2025-12-02'},{total:0},{from:''},
  ]) assert.throws(()=>replay([fees,{...sample,data:{...sample.data,...patch}}]));
  for (const patch of [{date:'impossible'},{ref:'?'},{status:true},{data:null}])
    assert.throws(()=>replay([fees,{...sample,...patch}]));
  assert.throws(()=>replay([fees,sample,sample]));
  const invalid=await build([fees,{...sample,data:{...sample.data,stamp:'0'.repeat(64)}}]);
  assert.equal(invalid.checked,0);
  assert.equal(invalid.steps.filter(s=>s.old).length,1);
});

const itemLog=Supply.example(from).filter(e=>['vendor','item','in'].includes(e.op));
const move={op:'transfer',ref:'T1',date:'2025-02-01',site:'',to:'EX-D101',code:'CIM-25',qty:'5000',note:''};
const outgoing={op:'out',ref:'S1',date:'2026-02-01',code:'CIM-25',site:'',qty:'2000',note:''};
test('FIN-006 · une régularisation faite pour la mauvaise clôture ne permet pas de terminer la revue',async()=>{
  const cost=entry('ASSUR',[line('616000','Assurances',109600n),cash(-109600n)],'2025-12-01');
  const {d}=await build([cost]);
  const p=Cutoff.prepare(d,Cutoff.sources(d)[0].id,cost.date,'2026-11-30',today);
  const log=[cost,...Cutoff.entries(d,p,today,prefix=>prefix+'-012')];
  assert.equal((await build(log)).blockers.length,0);
  const shifted=await build(log,'2025-07-01','2026-07-01');
  assert.ok(shifted.blockers.some(x=>x.includes('autre date de clôture')));
  const checked=await build([...log,...checks(shifted)],'2025-07-01','2026-07-01');
  assert.throws(()=>Closing.finishData(checked,'Vérifié'),/autre date de clôture/);
});

test('FIN-004 · inventaire à date et conservation des valeurs sur un transfert',()=>{
  const before=Closing.inventory(replay(itemLog),to);
  const stock=Closing.inventory(replay([...itemLog,move,outgoing]),to);
  const rows=stock.rows.filter(r=>r.code==='CIM-25');
  assert.equal(rows.length,2);
  assert.equal(stock.issues.length,0);
  assert.equal(stock.value,before.value);
  const depot=rows.find(r=>r.site==='Dépôt');
  assert.equal(depot.qty,15000n);
  assert.equal(depot.value,18000n);
  const site=rows.find(r=>r.site===move.to);
  assert.equal(site.qty,5000n);
  assert.equal(site.value,6000n);
  const sheet=Closing.countCsv({d:{to},stock});
  assert.ok(sheet.includes('Quantité comptée'));
  const detail=sheet.split('\r\n').find(row=>row.includes('"EX-D101";"CIM-25"'));
  assert.ok(detail.endsWith(';"5";60,00;"";"";"À compter";"";""'));
  assert.equal(Closing.inventory(replay([...itemLog,move,outgoing]),'2026-02-01').value,stock.value-2400n);
});

test('FIN-004 · les mouvements antidatés et annulations postérieures imposent un contrôle',async()=>{
  const late=await build([fees,...itemLog,outgoing,move]);
  assert.ok(late.stock.issues.some(m=>m.includes('antidaté')));
  assert.ok(late.blockers.some(m=>m.includes('stock')));
  const cancel={op:'void',ref:'A1',date:'2026-01-02',source:move.ref,note:'Mauvais chantier'};
  const after=await build([fees,...itemLog,move,cancel]);
  assert.ok(after.stock.issues.some(m=>m.includes('Annulation postérieure')));
  assert.ok(after.blockers.some(m=>m.includes('stock')));
});

test('FIN-004 · TVA, facture, état de revue et actualisation des justificatifs',async()=>{
  const purchases=Supply.example(from);
  const initial=await build(purchases);
  assert.equal(initial.unfinished.length,1);
  assert.equal(initial.vat.missing,1);
  assert.ok(initial.blockers.some(m=>m.includes('TVA')));
  const review={op:'cabReview',ref:'J1',date:to,source:'FA-001',side:'buy',tax:'6552',memo:'',
    file:{name:'exemple.pdf',data:'JVBERi0xLjQKJSBEZW1vCg=='},state:'ready'};
  const proof={op:'cabPayment',ref:'P1',date:to,source:'PA-001',piece:'REL-1',pieceDate:to,gross:'12000'};
  const prepared=await build([...purchases,review,proof]);
  assert.equal(prepared.blockers.length,0);
  assert.equal(prepared.unfinished.length,0);
  assert.equal(prepared.docs[0].proof,review.file.name);
  assert.notEqual(prepared.stamp,initial.stamp);
  const replacement={...review,file:{...review.file,data:'JVBERi0xLjQKJSBURVNUCg=='}};
  const replaced=[...purchases,replacement,proof,...checks(prepared)];
  const changed=await build(replaced);
  assert.notEqual(changed.stamp,prepared.stamp);
  assert.equal(changed.checked,0);
  assert.ok(!JSON.stringify(changed.history).includes(replacement.file.data));
  const bytes=Buffer.from(await Closing.archive(changed,replay(replaced)).arrayBuffer());
  assert.ok(!bytes.includes(replacement.file.data));
  assert.ok(!bytes.includes('%PDF-'));
  const change={...review,ref:'J2',file:'keep',memo:'Vérification complémentaire'};
  const updated=await build([...purchases,review,proof,...checks(prepared),change]);
  assert.equal(updated.checked,0);
  assert.ok(updated.steps.every(s=>s.old));
  assert.notEqual(updated.stamp,prepared.stamp);
});

test('FIN-004 · l’acquisition et sa dotation sont contrôlées avant la fin de la revue',async()=>{
  const asset={op:'assetNew',date:from,ref:'IM1',data:{inventory:'M1',label:'Scie',piece:'OU1',
    service:from,account:'215500',cost:'120000',residual:'0',months:24}};
  const purchase=entry('OU1',[line('215500','Outillage industriel',120000n),cash(-120000n)],from);
  const initial=await build([asset,purchase]);
  assert.equal(initial.assets.pending,60000n);
  assert.ok(initial.blockers.some(m=>m.includes('dotation')));
  const data=Assets.proposal(initial.assets.rows[0],initial.d);
  const posted=await build([asset,purchase,{op:'glEntry',ref:'DOT',date:to,data}]);
  assert.equal(posted.assets.posted,60000n);
  assert.equal(posted.assets.pending,0n);
  assert.equal(posted.blockers.length,0);
  assert.equal(posted.statements.result,-60000n);
  assert.notEqual(initial.stamp,posted.stamp);
});

test('FIN-004 · archive de travail sans pièces jointes ni données hors période',async()=>{
  const events=await complete([fees]);
  const unrelated=entry('HORS-PERIODE',payment.data.lines,'2027-01-01');
  const supply=replay([...events,unrelated]);
  const c=await Closing.build(book,supply,from,today);
  const archive=Closing.archive(c,supply);
  assert.equal(archive.type,'application/zip');
  const bytes=Buffer.from(await archive.arrayBuffer());
  assert.equal(bytes.readUInt32LE(0),0x04034b50);
  for (const name of ['Controles','Reserves','Historique','Inventaire','Grand-livre','Balance','Etats','TVA','Immobilisations','Reprise'])
    assert.ok(bytes.includes(name+'.csv'),name);
  assert.ok(bytes.includes('Examen terminé'));
  assert.ok(bytes.includes('FRAIS'));
  assert.ok(!bytes.includes('HORS-PERIODE'));
});

test('FIN-005 · reprise manquante, modification tardive et réouverture invalident la revue suivante',async()=>{
  const past=await complete([fees]);
  const c=await build(past),date=c.plan.date;
  const opening={op:'glEntry',ref:'AN1',date,data:Closing.openingData(c)};
  const missing=await build(past,date,'2027-01-03');
  assert.ok(missing.blockers.some(x=>x.includes('à-nouveaux diffèrent')));
  const clean=await build([...past,opening],date,'2027-01-03');
  assert.equal(clean.blockers.length,0);
  const old=await build([...past,opening,payment],date,'2027-01-03');
  assert.notEqual(clean.stamp,old.stamp);
  assert.ok(old.blockers.some(x=>x.includes('à-nouveaux diffèrent')));
  const undone=await build([...past,opening,reopen],date,'2027-01-03');
  assert.notEqual(clean.stamp,undone.stamp);
  assert.ok(undone.blockers.some(x=>x.includes('exercice précédent')));
  assert.equal(Closing.inventory({moves:[],items:new Map(),log:[
    {op:'freight',date:to,ref:'TRANSPORT'},{op:'void',date,source:'TRANSPORT'},
  ]},to).issues.length,0);
});

// Comptage physique de la revue. Les mouvements et valeurs du stock opérationnel
// doivent rester inchangés jusqu’à une éventuelle régularisation dans les stocks.
const counted=(ref,patch={},date=to)=>({
  op:'clCount',ref,date,data:{from,code:'CIM-25',site:move.to,
    theory:'5000',actual:'4321',memo:'Sac entamé à contrôler',...patch},
});
const physicalRow=(c,site=move.to)=>c.stock.rows.find(r=>r.code==='CIM-25'&&r.site===site);

test('FIN-004 · comptage par lieu et par exercice, sans modification du stock ni des comptes',async()=>{
  const base=[fees,...itemLog,move], before=await build(base);
  const site=counted('CPT-1',{},'2025-12-19');
  const depot=counted('CPT-2',{site:'Dépôt',theory:'15000',actual:'15000',memo:''});
  const events=[...base,site,depot];
  const c=await build(events);
  assert.notEqual(c.stamp,before.stamp);
  assert.equal(physicalRow(c).count.ref,site.ref);
  assert.equal(physicalRow(c).count.data.actual,'4321');
  assert.equal(physicalRow(c).stale,false);
  assert.equal(physicalRow(c,'Dépôt').count.ref,depot.ref);
  assert.equal(physicalRow(c,'Dépôt').stale,false);
  assert.equal(physicalRow(c).qty,5000n);
  assert.equal(physicalRow(c).value,6000n);
  assert.equal(c.stock.value,before.stock.value);
  assert.deepEqual(c.d.rows,before.d.rows);
  const restored=await build(JSON.parse(JSON.stringify(events)));
  assert.equal(restored.stamp,c.stamp);
  assert.equal(physicalRow(restored).count.data.memo,site.data.memo);
  const next=await build(events,'2026-01-01','2027-01-03');
  assert.ok(!physicalRow(next).count);
  assert.ok(!physicalRow(next,'Dépôt').count);
});

test('FIN-004 · quantité en millièmes, zéro réel et borne haute, rejet des valeurs non canoniques',()=>{
  const base=[fees,...itemLog,move];
  const attempt=patch=>replay([...base,counted('CPT-1',patch)]);
  for(const field of ['actual','theory']) {
    for(const value of [0,null,false,[],{},'', ' 1','1 ','01','-1','+1','1.2','1,2','1e3','1000000000000'])
      assert.throws(()=>attempt({[field]:value}),field+' '+JSON.stringify(value));
  }
  for(const patch of [
    {memo:''},{memo:'   '},{memo:null},{memo:'deux\nlignes'},
    {memo:'x'.repeat(241)},{from:'2025-01-02'},{site:null},{code:''},
    {value:'6000'},{stale:false},
  ]) assert.throws(()=>attempt(patch),JSON.stringify(patch));
  assert.doesNotThrow(()=>attempt({actual:'0',memo:'Lot entièrement consommé'}));
  assert.doesNotThrow(()=>attempt({actual:'999999999999',memo:'Recomptage demandé'}));
  assert.doesNotThrow(()=>attempt({actual:'5000',memo:''}));
});

test('FIN-004 · un mouvement antidaté rend le comptage obsolète, une nouvelle saisie le remplace',async()=>{
  const initial=[fees,...itemLog,counted('CPT-1',{site:'Dépôt',theory:'20000',actual:'20000',memo:''})];
  const valid=await build(initial);
  assert.equal(physicalRow(valid,'Dépôt').stale,false);
  const later=await build([...initial,outgoing]);
  assert.equal(physicalRow(later,'Dépôt').stale,false);
  const crossed=await build([...initial,move]);
  assert.equal(physicalRow(crossed,'Dépôt').qty,15000n);
  assert.equal(physicalRow(crossed,'Dépôt').count.data.theory,'20000');
  assert.equal(physicalRow(crossed,'Dépôt').stale,true);
  assert.notEqual(crossed.stamp,valid.stamp);
  const correction=counted('CPT-2',{site:'Dépôt',theory:'15000',actual:'15000',memo:''},today);
  const updated=await build([...initial,move,correction]);
  assert.equal(physicalRow(updated,'Dépôt').stale,false);
  assert.equal(physicalRow(updated,'Dépôt').count.ref,correction.ref);
  assert.ok(!physicalRow(updated).count);
  assert.notEqual(crossed.stamp,updated.stamp);
});

test('FIN-004 · la feuille exportée distingue un zéro compté d’une case encore vide',async()=>{
  const base=[fees,...itemLog,move];
  const parse=c=>{
    const [header,...lines]=Closing.countCsv(c).trim().split('\r\n').map(row=>row.split(';'));
    const index=header.indexOf('"Quantité comptée"');
    assert.ok(index>=0);
    return site=>lines.find(r=>r[1]==='"'+site+'"'&&r[2]==='"CIM-25"')[index];
  };
  const countedSheet=await build([...base,counted('CPT-1')]);
  assert.equal(parse(countedSheet)(move.to),'"4,321"');
  assert.equal(parse(countedSheet)('Dépôt'),'""');
  const zero=counted('CPT-2',{actual:'0',memo:'Lot manquant'});
  const adjusted=await build([...base,counted('CPT-1'),zero]);
  assert.equal(parse(adjusted)(move.to),'"0"');
  assert.equal(physicalRow(adjusted).qty,5000n);
});

test('FIN-004 · revue terminée, le comptage exige une réouverture motivée',async()=>{
  const base=[fees,...itemLog,move];
  const c=await build(base);
  const all=c.stock.rows.map((r,i)=>counted('CPT-'+i,{
    code:r.code,site:r.site,theory:String(r.qty),actual:String(r.qty),memo:'',
  }));
  const events=await complete([...base,...all]);
  const change=counted('CPT-FIN',{},today);
  assert.throws(()=>replay([...events,change]));
  const resumed=await build([...events,reopen,change]);
  assert.equal(physicalRow(resumed).count.ref,change.ref);
  assert.equal(resumed.checked,0);
});

test('FIN-004 · un chantier vidé après précomptage reste visible jusqu’à confirmation du zéro',async()=>{
  const past=counted('CPT-1',{},'2025-11-02');
  const log=[fees,...itemLog,move,past];
  const before=await build(log);
  assert.equal(before.stock.checked,1);
  assert.equal(before.stock.differences,1);
  assert.equal(physicalRow(before).delta,-679n);
  const empty=[...log,{...outgoing,date:'2025-12-01',site:move.to,qty:'5000'}];
  const review=await build(empty);
  assert.equal(physicalRow(review).qty,0n);
  assert.equal(physicalRow(review).count.ref,past.ref);
  assert.equal(physicalRow(review).stale,true);
  assert.equal(review.stock.checked,0);
  assert.equal(review.stock.differences,0);
  assert.ok(review.blockers.some(m=>m.includes('stock')));
  assert.ok(Closing.countCsv(review).includes('"4,321";"";"À reprendre";"2025-11-02"'));
  const corrected=await build([...empty,counted('CPT-2',{theory:'0',actual:'0',memo:''})]);
  assert.equal(physicalRow(corrected).stale,false);
  assert.equal(corrected.stock.checked,1);
  assert.equal(corrected.stock.differences,0);
  assert.equal(corrected.stock.issues.length,0);
});
