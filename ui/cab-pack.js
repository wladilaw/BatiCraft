'use strict';
// CAB-005. Archive ZIP sans compression, noms ASCII générés localement.
// Le dossier complet, les relevés bancaires et les versions antérieures n'y entrent jamais.
const CabPack = (() => {
 const {check}=SalesBook;
 const amount=n=>n==null?'':Supply.eur(n);
 function csv(rows){
  const cell=v=>{
   if(typeof v==='bigint')return amount(v);
   const s=String(v??'').replace(/[\u0000-\u001f\u007f]/g,' ');
   return '"'+(/^[\s\uFEFF]*[=+@\-＝＋＠－]/u.test(s)?"'":'')+s.replace(/"/g,'""')+'"';
  };
  return '\uFEFF'+rows.map(row=>row.map(cell).join(';')).join('\r\n')+'\r\n';
 }
 const docs=(d,files)=>csv([
  ['Nature','Date','Pièce','N° fournisseur','Origine','Code tiers','Tiers','HT EUR','TVA facturée EUR','TTC EUR','Revue','Note au cabinet','Justificatif inclus','Dernière revue'],
  ...d.items.map(r=>[r.type,r.date,r.ref,r.ext,r.source,r.party,r.name,r.ht,r.tax,r.ttc,Practice.states[r.state],r.memo,files.get(r.id),r.stamp])
 ]);
 const entries=d=>csv([
  ['Journal','Date','Pièce','Code tiers','Tiers','Compte proposé','Libellé','Taux TVA (%)','Débit EUR','Crédit EUR','Statut','Justificatif bancaire','Date du justificatif bancaire'],
  ...d.lines.rows.map(r=>[r.journal,r.date,r.ref,r.party,r.name,r.account,r.label,r.rate,r.debit,r.credit,'Simulation',r.pieceRef,r.pieceDate])
 ]);
 const aged=d=>csv([
  ['Arrêté au','Type','Code tiers','Tiers','Pièce','Émission','Échéance','Base','Montant EUR','Solde EUR','Jours de retard','Tranche'],
  ...d.aged.rows.map(r=>[d.to,r.kind==='client'?'Client':'Fournisseur',r.party,r.name,r.ref,r.date,r.due,r.kind==='client'?'TTC':'HT',r.amount,r.balance,r.days,r.bucket])
 ]);
 const issues=d=>csv([
  ['Domaine','Pièce','Point à examiner'],
  ...d.items.filter(x=>x.state!=='ready').map(x=>[x.type,x.ref,[Practice.states[x.state],x.memo].filter(Boolean).join(' · ')]),
  ...d.lines.issues.map(x=>[x.journal,x.ref,x.reason]),
  ...d.aged.issues.map(x=>['Balance',x.ref,x.reason])
 ]);
 const mapping=d=>csv([['Usage','Compte proposé'],...Object.entries(Postings.labels).map(([k,v])=>[v,d.profile.accounts[k]])]);
 function files(d,withProof){
  const included=new Map(),parts=[];
  if(withProof) for(const [i,x] of d.items.entries()){
   if(!x.file)continue;
   Practice.validateFile(x.file);
   const path='Justificatifs/'+(x.side==='buy'?'Achat':'Vente')+'-'+String(i+1).padStart(4,'0')+'.'+x.file.name.split('.').at(-1).toLowerCase();
   included.set(x.id,path);
   parts.push([path,Uint8Array.from(atob(x.file.data),c=>c.charCodeAt(0))]);
  }
  const summary=[
   'BatiCraft · Préparation comptable · SIMULATION',
   d.company+' · '+d.month,
   'Cabinet · '+(d.profile.name||'à préciser'),
   'Dossier · '+(d.profile.folder||'à préciser'),
   '',
   d.ready+' / '+d.items.length+' pièces préparées · '+included.size+' justificatif(s) joint(s)',
   'Ventes HT hors acomptes, avoirs déduits · '+amount(d.sales)+' EUR',
   'Achats HT · '+amount(d.purchases)+' EUR',
   'Factures d’achat sans TVA renseignée · '+d.missingTax,
   'Total des débits et des crédits proposés · '+amount(d.debit)+' EUR chacun',
   '',
   'Ouvrir en premier Points-a-verifier.csv. Les montants sont en euros, avec virgule décimale.',
   'Les pièces et écritures du mois incluent les éléments encore en revue. Les filtres d’écran ne limitent pas cet export.',
   'Les cas sans proposition figurent dans les points à vérifier. Valider les comptes, l’exigibilité et la déductibilité de la TVA.',
   'La balance reprend les soldes antérieurs ouverts au '+d.to+'. Clients en TTC et fournisseurs en HT. Les avoirs disponibles sont isolés.',
   'Les pièces de vente sont recensées dans le registre. Seuls les justificatifs explicitement joints et sélectionnés pour le lot sont inclus.',
   'Les références et dates des justificatifs bancaires saisis pour les règlements fournisseurs repris figurent dans Propositions.csv.',
   'Les fichiers de banque et les anciennes versions des pièces jointes restent hors de ce lot.',
   'Dossier de travail en clair. Ce fichier ne constitue ni un FEC, ni une déclaration fiscale, ni un ordre de paiement.'
  ].join('\r\n');
  return [['Lire-moi.txt',summary],['Pieces.csv',docs(d,included)],['Propositions.csv',entries(d)],['Balance-agee.csv',aged(d)],['Points-a-verifier.csv',issues(d)],['Comptes.csv',mapping(d)],...parts];
 }
 // ZIP 2.0, entrées stockées et horodatage déterministe au 01/01/1980.
 const crcTable=Uint32Array.from({length:256},(_,i)=>{
  let x=i;
  for(let n=0;n<8;n++)x=(x>>>1)^((x&1)?0xedb88320:0);
  return x;
 });
 function crc(data){
  let x=0xffffffff;
  for(const byte of data)x=(x>>>8)^crcTable[(x^byte)&255];
  return (x^0xffffffff)>>>0;
 }
 function zip(parts){
  const enc=new TextEncoder(),locals=[],centers=[];
  let offset=0,size=0;
  check(parts.length<=60000,'Trop de fichiers pour une archive.');
  for(const [path,payload] of parts){
   check(/^(Justificatifs\/)?[A-Za-z0-9-]+\.[A-Za-z0-9]+$/.test(path),'Nom de pièce invalide.');
   const name=enc.encode(path),data=typeof payload==='string'?enc.encode(payload):payload;
   const local=new Uint8Array(30),v=new DataView(local.buffer);
   v.setUint32(0,0x04034b50,true);v.setUint16(4,20,true);v.setUint16(12,33,true);
   v.setUint32(14,crc(data),true);v.setUint32(18,data.length,true);
   v.setUint32(22,data.length,true);v.setUint16(26,name.length,true);
   const central=new Uint8Array(46),c=new DataView(central.buffer);
   c.setUint32(0,0x02014b50,true);c.setUint16(4,20,true);
   central.set(local.subarray(4),6);c.setUint32(42,offset,true);
   locals.push(local,name,data);centers.push(central,name);
   offset+=local.length+name.length+data.length;size+=central.length+name.length;
   check(offset+size<=100000000,'Archive trop volumineuse.');
  }
  const end=new Uint8Array(22),v=new DataView(end.buffer);
  v.setUint32(0,0x06054b50,true);v.setUint16(8,parts.length,true);v.setUint16(10,parts.length,true);
  v.setUint32(12,size,true);v.setUint32(16,offset,true);
  return new Blob([...locals,...centers,end],{type:'application/zip'});
 }
 return {csv,files,zip,entries,aged};
})();
