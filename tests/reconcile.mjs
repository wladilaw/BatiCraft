// CAB-004. Contrôle du pointage temporaire des crédits en euros.
import { readFile } from 'node:fs/promises';
import { runInNewContext } from 'node:vm';
import { test } from 'node:test';
import assert from 'node:assert/strict';

const scripts=await Promise.all(['ledger','reconcile'].map(f=>readFile(new URL('../ui/'+f+'.js',import.meta.url),'utf8')));
const R=runInNewContext(scripts.join('\n')+'\nReconcile');
const period={from:'2026-12-01',to:'2026-12-31'};
const date='2026-12-23';
const row=(ref,data={})=>({ref,cashed:date,mode:'Virement',amount:125000n,party:'T-01',...data});
function payments(...rows){
  return {accounts:new Map([['T-01','Dupond']]),receipts:new Map(rows.map(r=>[r.ref,r])),remittances:[]};
}
const parse=(text)=>R.parse(text,period);
const lines=(...rows)=>parse(['Date;Libellé;Montant',...rows].join('\n'));
test('CAB-004 · à fin de mois, ne compter chaque remise qu’une fois et distinguer les annulations ultérieures',()=>{
  const book=payments(
    row('R1',{mode:'Carte bancaire'}),
    row('R2',{mode:'Chèque',bank:'RB-1',parts:[{invoice:'F-1'},{invoice:'F-2'}]}),
    row('R3',{mode:'Chèque',bank:'RB-1',parts:[{invoice:'F-2'}]}),
    row('R4',{mode:'Avoir'}),
    row('R5',{mode:'Espèces'}),
    row('R6',{voided:'AN-1',cancelDate:date}),
    row('R7',{voided:'AN-2',cancelDate:'2027-01-02'}),
    row('R8',{mode:'Chèque'}),
    row('R9',{cashed:'2027-01-01'}),
    row('R10',{cashed:'2026-11-30'})
  );
  book.remittances=[{ref:'RB-1',date:period.to,refs:['R2','R3'],amount:250000n}];
  const before=structuredClone(book);
  const receipts=R.entries(book,period);
  assert.equal(receipts.map(r=>r.ref).join(','),'R1,R7,RB-1');
  assert.equal(receipts[2].name,'R2, R3');
  assert.equal(receipts[2].invoices,'F-1, F-2');
  assert.equal(receipts[2].amount,250000n);
  assert.equal(receipts[2].date,period.to);
  assert.deepEqual(book,before);
  assert.throws(()=>R.entries(book,{from:'2026-13-01',to:period.to}),/Période/);
});
test('CAB-004 · relevé français, deux formats de date, guillemets, libellé et euros au centime',()=>{
  const input=parse('\uFEFFDate d’opération;Libellé;Débit;Crédit;Devise\r\n23/12/2026;"VIR ""AB""; École";;1\u202f250,00;EUR\r\n2026-12-01;Frais;-20;0;EUR\r\n2027-01-01;Janvier;;5;EUR\r\n2026-12-31;Solde;;0.01;EUR');
  assert.equal(input.rows.length,2);
  assert.equal(input.rows[0].label,'VIR "AB"; École');
  assert.equal(input.rows[0].date,date);
  assert.equal(input.rows[0].amount,125000n);
  assert.equal(input.rows[1].amount,1n);
  assert.equal(input.excluded,1);
  assert.equal(input.outside,1);
  assert.equal(parse('Date,Description,Montant\n'+date+',Facture,"+1 200,50 €"').rows[0].amount,120050n);
  assert.equal(parse('Date\tLibellé\tMontant\n'+date+'\tClient\t0.10').rows[0].amount,10n);
});
test('CAB-004 · exclure débits et rejeter en bloc colonnes ambiguës, devises et montants invalides',()=>{
  for(const s of ['0','-0,1','1,002','+1e4','1,2,0','1.200,00','9'.repeat(16),'=30','1 50,1','40USD']){
    assert.throws(()=>lines(date+';Compte;'+s));
  }
  assert.throws(()=>lines('31/11/2026;A;100'),/Date invalide/);
  assert.throws(()=>lines(date+';"A;100'),/seule ligne/);
  assert.throws(()=>parse('Date;Libellé;Montant;Crédit'),/Titres/);
  assert.throws(()=>parse('Date;Libellé;Montant;Montant EUR'),/deux colonnes/i);
  assert.throws(()=>parse('Date;Libellé;Crédit;Débit\n'+date+';A;300;100'),/débit/);
  assert.throws(()=>parse('Date;Libellé;Montant;Devise\n'+date+';A;30;USD'),/euros/);
  assert.throws(()=>lines(date+';Valide;100',date+';A;;100'),/Ligne 3/);
});
test('CAB-004 · une suggestion n’est pas un pointage. Validation, unicité et libération',()=>{
  const book=payments(row('R1'),row('R2',{amount:125001n}));
  const input=lines(date+';Client;1250','24/12/2026;Autre;1250','24/12/2026;Inconnu;80,15');
  const batch=R.session(R.entries(book,period),input);
  assert.equal(batch.suggest(input.rows[0]),'R1');
  assert.equal(batch.suggest(input.rows[1]),'');
  assert.equal(batch.stats().matched,0n);
  assert.throws(()=>batch.confirm(2,'R2'),/même montant/);
  assert.throws(()=>batch.confirm(4,'R1'),/même montant/);
  batch.confirm(3,'R1');
  assert.equal(batch.stats().matched,125000n);
  assert.equal(batch.stats().total,258015n);
  assert.equal(batch.stats().expected,250001n);
  assert.equal(batch.available(input.rows[0]).length,0);
  assert.equal(batch.suggest(input.rows[0]),'');
  assert.throws(()=>batch.confirm(2,'R1'),/déjà/);
  assert.equal(batch.unmatched().length,1);
  batch.undo(3);
  assert.throws(()=>batch.undo(3));
  assert.equal(batch.suggest(input.rows[0]),'R1');
  assert.equal(batch.unmatched().length,2);
  assert.equal(batch.stats().count,0);
});
test('CAB-004 · les doublons côté relevé ou livre imposent un choix explicite',()=>{
  const list=R.entries(payments(row('A'),row('B')),period);
  const input=lines(date+';Client;1250');
  const batch=R.session(list,input);
  assert.equal(batch.suggest(input.rows[0]),'');
  batch.confirm(2,'B');
  assert.throws(()=>batch.confirm(2,'A'),/déjà/);
  const two=lines(date+';Client;1250',date+';Client;1250');
  assert.equal(R.session(list.slice(0,1),two).suggest(two.rows[1]),'');
});
test('CAB-004 · export du contrôle, y compris les écarts et les cellules de tableur neutralisées',()=>{
  const book=payments(row('A'),row('B',{amount:25n,party:'@formule'}));
  const batch=R.session(R.entries(book,period),lines(date+';"=HYPERLINK(""test"")";1250',date+'; +autre;10'));
  batch.confirm(2,'A');
  const csv=R.csv(batch);
  assert.match(csv,/Rapproché;2;2026-12-23;"'=HYPERLINK\(""test""\)";1250,00;"A"/);
  assert.match(csv,/Crédit sans pièce;3;2026-12-23;"'\+autre";10,00/);
  assert.match(csv,/Livre sans crédit;.*"'@formule";"Virement";0,25/);
  assert.equal(csv.trim().split('\r\n').length,4);
});
