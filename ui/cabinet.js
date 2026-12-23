'use strict';
// Dossier mensuel du cabinet. Les filtres de consultation n'affectent pas l'archive.
const Cabinet = (() => {
 const {check,sum}=SalesBook;
 let period='', tab='pieces', current=null, selected=null, page=0;
 const tabs={pieces:'Pièces du mois',entries:'Écritures',aged:'Balance âgée',bank:'Banque'};
 const journals={VE:'Ventes', AC:'Achats',BQ:'Banque',CA:'Caisse'};
 const action=(act,label,id='',pic='',cls='btn',attrs='')=>btn(act,label,pic,cls,'data-key="'+esc(id)+'" '+attrs);
 const small=t=>'<small>'+esc(t)+'</small>';
 const money=n=>'<span class="cabMoney">'+monetary(n)+'</span>';
 const add=(a,f)=>sum(a,r=>r[f]);
 const choices=(o,value='')=>Object.entries(o).map(([v,s])=>'<option value="'+esc(v)+'"'+(v===value?' selected':'')+'>'+esc(s)+'</option>').join('');
 const badge=(s,label)=>'<span class="cabBadge '+s+'">'+esc(label)+'</span>';
 const metric=(title,val,more,cls='')=>'<div class="cabMetric '+cls+'"><span>'+esc(title)+'</span><strong>'+esc(val)+'</strong>'+more+'</div>';
 const plate=(s)=>'<section class="hubCard cabSection">'+s+'</section>';
 function issues(list){
  if(!list.length)return '';
  return '<details class="cabIssues"><summary>'+list.length+' point'+(list.length>1?'s':'')+' à examiner</summary><ul>'+list.map(x=>'<li><b>'+esc([x.journal,x.ref].filter(Boolean).join(' · '))+'</b> '+esc(x.reason)+'</li>').join('')+'</ul></details>';
 }
 function table(heads,rows){
  if(!rows.length)return '<p class="hubEmpty">Aucune ligne pour cette sélection.</p>';
  const total=Math.ceil(rows.length/60);
  page=Math.max(0,Math.min(page,total-1));
  return '<div class="hubScroll" tabindex="0"><table class="hubTable cabTable"><thead><tr>'+heads.map(h=>'<th scope="col">'+esc(h)+'</th>').join('')+'</tr></thead><tbody>'+
    rows.slice(60*page,60*page+60).map(r=>'<tr>'+r.map((v,i)=>'<td data-label="'+esc(heads[i])+'"><div>'+v+'</div></td>').join('')+'</tr>').join('')+'</tbody></table></div>'+
    (total>1?'<div class="cabRow cabEnd">'+action('cabPage','Précédent','-1','','btn',page?'':'disabled')+(page+1)+' / '+total+action('cabPage','Suivant','1','','btn',page<total-1?'':'disabled')+'</div>':'');
 }
 function browse(title,first,second,body){
  return plate('<div class="cabRow"><h3>'+esc(title)+'</h3><div class="hubTools"><input id="cabSearch" type="search" placeholder="N° de pièce, tiers…" aria-label="Rechercher dans les lignes"><select id="cabFilter" aria-label="Filtrer la liste">'+choices(first)+'</select>'+(second?'<select id="cabFilter2" aria-label="Affiner la liste">'+choices(second)+'</select>':'')+'</div></div><div id="cabResults"></div>'+body);
 }
 const fold=s=>String(s).normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase();
 function refresh(reset=true){
  if(reset)page=0;
  const f=$('cabFilter').value, g=$('cabFilter2')?.value, q=fold($('cabSearch').value.trim());
  const includes=r=>fold([r.ref,r.party,r.name,r.ext,r.source,r.memo,r.account,r.label,r.pieceRef].join(' ')).includes(q);
  const c=current;
  let html='';
  if(tab==='pieces'){
   const docs=c.items.filter(x=>(!f||x.side===f)&&(!g||x.state===g)&&includes(x));
   html=table(['Pièce','Tiers','HT','TVA','TTC','Revue',''],docs.map(r=>[
    action('cabReview',r.ref,r.id,'','hubLink')+small(r.type+' · '+dateText(r.date)),
    esc(r.name)+small((r.ext?r.ext+' · ':'')+r.source),
    money(r.ht),r.tax===null?badge('missing','À saisir'):money(r.tax),money(r.ttc),
    badge(r.state,Practice.states[r.state])+(r.file?small('Justificatif joint'):''),
    action('cabReview','Ouvrir',r.id,'right','btn','aria-label="Ouvrir '+esc(r.ref)+'"')
   ]));
  }else if(tab==='entries'){
   const lines=c.lines.rows.filter(x=>(!f||x.journal===f)&&includes(x));
   html=table(['Pièce','Jnl','Compte','Tiers et libellé','TVA','Débit','Crédit'],lines.map(r=>[
    '<b>'+esc(r.ref)+'</b>'+small(dateText(r.date)),esc(r.journal),esc(r.account),
    esc(r.name)+small(r.label)+(r.pieceRef?small('Relevé '+r.pieceRef+' · '+dateText(r.pieceDate)):''),
    r.rate?esc(r.rate)+' %':'—',r.debit?money(r.debit):'—',r.credit?money(r.credit):'—'
   ]))+'<div class="cabRow cabEnd"><span>Sélection · '+lines.length+' lignes</span><b>Débit '+money(add(lines,'debit'))+'</b><b>Crédit '+money(add(lines,'credit'))+'</b></div>';
  }else{
   const balances=c.aged.rows.filter(x=>(!f||x.kind===f)&&(!g||x.bucket===g)&&includes(x));
   html=table(['Pièce','Tiers','Échéance','Ancienneté','Initial','Reste'],balances.map(r=>[
    action(r.kind==='client'?'cabOrigin':'buyOpen',r.ref,r.kind==='client'?r.ref:Sales.supply().bills.get(r.ref).order,'','hubLink')+small(dateText(r.date)),
    esc(r.name)+small(r.kind==='client'?'Client · TTC':'Fournisseur · HT'),
    r.due?dateText(r.due):'—',badge(r.days?'missing':'todo',r.bucket)+(r.days?small(r.days+' j de retard'):''),money(r.amount),money(r.balance)
   ]));
  }
  $('cabResults').innerHTML=html;
 }
 function body(c){
  if(tab==='bank')return '<div id="cabBank"></div>';
  const grid=(s)=>'<div class="cabMetrics hubCard">'+s+'</div>';
  if(tab==='pieces'){
   const pct=Math.round(c.ready*100/Math.max(1,c.items.length));
   const buys=c.items.filter(r=>r.side==='buy'), questions=c.items.filter(r=>r.state==='ask').length;
   return grid(metric('Ventes HT',monetary(c.sales),small('Avoirs déduits · hors acomptes'))+
    metric('Achats HT',monetary(c.purchases),small(buys.length+' facture(s) fournisseur'))+
    metric('TVA achat à renseigner',String(c.missingTax),small(questions+' question(s) au cabinet'),c.missingTax?'warn':'')+
    metric('Pièces préparées',c.ready+' / '+c.items.length,'<progress aria-label="Pièces préparées" max="100" value="'+pct+'"></progress>','highlight'))+
    browse('Revue des factures',{'':'Tous les tiers',sale:'Clients',buy:'Fournisseurs'},{'':'Tous les états',...Practice.states},
    '<p class="cabHint">Ouvrez une pièce pour la vérifier, joindre un justificatif ou poser une question. Les statuts sont internes et ne modifient aucun règlement.</p>');
  }
  if(tab==='entries')return grid(metric('Total débit',monetary(c.debit),small('Période complète'))+metric('Total crédit',monetary(c.credit),small('Période complète'))+
   metric('Lignes proposées',String(c.lines.rows.length),small('Hors cas signalés'))+metric('Écart',monetary(c.debit-c.credit),small('Débit − crédit'),'highlight'))+
   issues(c.lines.issues)+browse('Journal de travail',{'':'Tous les journaux',...journals},null,
    '<p class="cabHint">Écritures proposées sur la TVA facturée, y compris les pièces encore en revue. Les régimes de TVA et les comptes sont à valider avec le cabinet. Les propositions ne constituent pas un FEC.</p>')+
   '<div class="hubTools">'+action('generalMonth','Ouvrir au grand livre',c.month,'book')+action('cabCsv','Exporter les écritures CSV','entries','download')+action('reports','TVA mensuelle','','chart')+action('journals','Journaux d’essai','','book')+'</div>';
  const ar=c.aged.rows.filter(r=>r.kind==='client'&&!r.credit), ap=c.aged.rows.filter(r=>r.kind==='vendor');
  return grid(metric('À recevoir TTC',monetary(add(ar,'balance')),small('Clients · hors avoirs'))+
   metric('Dont en retard TTC',monetary(add(ar.filter(r=>r.days),'balance')),small('Créances clients'),'warn')+
   metric('Avoirs disponibles TTC',monetary(-add(c.aged.rows.filter(r=>r.credit),'balance')),small('À imputer séparément'))+
   metric('À régler HT',monetary(add(ap,'balance')),small('Fournisseurs · hors TVA'),'highlight'))+
   issues(c.aged.issues)+browse('Soldes au '+dateText(c.to),{'':'Tous les tiers',client:'Clients TTC',vendor:'Fournisseurs HT'},
    {'':'Toutes les tranches',...Object.fromEntries(Aged.buckets.map(b=>[b,b]))},
    '<p class="cabHint">Échéances encore ouvertes à la fin du mois, périodes antérieures comprises. Les règlements sont déduits à la date d’encaissement. Pour les chèques, le journal de banque attend la remise. Les liens ouvrent les pièces actuelles.</p>')+
   '<div class="hubTools">'+action('cabCsv','Exporter la balance CSV','aged','download')+'</div>';
 }
 function fail(e){
  const node=modal.open?$('cabDialogError'):$('cabError');
  if(node)node.textContent=e.message;else tell(e.message);
 }
 function open(next=tab,month=period||day().slice(0,7)){
  check(Object.hasOwn(tabs,next),'Vue inconnue.');
  const book=Sales.snapshot();
  const c=Practice.build(book,Sales.supply(),month);
  current=c;tab=next;period=month;page=0;selected=null;
  closePanel();
  Sales.openArea('cabinet','Comptabilité');
  $('sales').innerHTML='<div class="hubWrap cabWrap">'+
   '<div class="hubHeading"><div><h2>Dossier comptable</h2><p>'+esc(c.profile.name?[c.profile.name,c.profile.folder].filter(Boolean).join(' · '):'Préparez vos pièces pour votre expert-comptable.')+'</p></div>'+
   '<div class="hubTools">'+action('cabProfile','Mon cabinet','','users')+action('cabPack','Préparer le dossier','','download','btn primary')+'</div></div>'+
   '<div class="cabBar"><div class="cabTabs" role="group" aria-label="Vues comptables">'+Object.entries(tabs).map(([k,name])=>action('cabTab',name,k,'','cabTab','aria-pressed="'+(k===tab)+'"')).join('')+'</div>'+
   '<div class="cabPeriod">'+action('cabMonthStep','','-1','right','mini','aria-label="Mois précédent"')+'<input id="cabMonth" type="month" placeholder="AAAA-MM" aria-label="Mois comptable" value="'+month+'">'+action('cabMonthStep','','1','right','mini','aria-label="Mois suivant"')+'</div></div><p role="alert" id="cabError" class="error"></p>'+
   body(c)+'</div>';
  $('cabMonth').onchange=()=>{
   try{open(tab,$('cabMonth').value);}
   catch(e){$('cabMonth').value=period;fail(e);}
  };
  if(tab==='bank') Reconcile.mount($('cabBank'),book,{from:c.from,to:c.to});
  else {
   $('cabFilter').onchange=$('cabSearch').oninput=()=>refresh();
   if($('cabFilter2'))$('cabFilter2').onchange=()=>refresh();
   refresh();
  }
  $('sales').focus({preventScroll:true});
 }
 function dialog(title,content,act,label){
  show(title,'<div class="cabForm">'+content+'<p class="error" id="cabDialogError" role="alert"></p></div>',act,label);
  modal.className='financeDialog cabDialog';
 }
 function profile(){
  const p=current.profile;
  const fields=(k,title,v,n)=>'<label>'+esc(title)+'<input type="text" id="cab-'+k+'" value="'+esc(v)+'" maxlength="'+n+'"></label>';
  dialog('Mon cabinet comptable',
   '<p>Ces réglages s’appliquent à toutes les périodes du dossier actif. Aucun message ne sera envoyé.</p>'+
   '<div class="cabFields">'+fields('name','Nom du cabinet',p.name,100)+fields('folder','Code dossier',p.folder,40)+fields('email','E-mail du contact',p.email,160)+'</div>'+
   '<h3>Comptes proposés</h3><div class="cabFields">'+Object.keys(Postings.labels).map(k=>fields(k,Postings.labels[k],p.accounts[k],10)).join('')+'</div>'+
   '<p>Comptes généraux de 6 à 10 chiffres, distincts. Vérifiez le plan, la nature des travaux et les règles de TVA avec le cabinet. Les codes tiers restent séparés.</p>'+
   action('cabReset','Reprendre les comptes proposés','','undo'),'cabSaveProfile','Enregistrer');
 }
 function saveProfile(){
  const read=k=>$('cab-'+k).value.trim();
  const accounts=Object.fromEntries(Object.keys(Postings.labels).map(k=>[k,read(k)]));
  Sales.postSupply({op:'cabProfile',ref:Supply.next('CAB'),date:day(),name:read('name'),folder:read('folder'),email:read('email'),accounts});
  open();tell('Réglages enregistrés pour ce dossier.');
 }
 // GL-006 · Le suivi des achats reste en HT. Seul le relevé peut fournir le TTC du paiement.
 function paymentFields(r){
  const supply=Sales.supply(), payments=supply.log.filter(e=>e.op==='pay'&&e.bill===r.ref);
  if(!payments.length)return '';
  const rows=payments.map((pay,i)=>{
   const proof=supply.cabinet.payments.get(pay.ref);
   return '<div class="cabPayment" role="group" data-cab-pay="'+esc(pay.ref)+'" aria-labelledby="cabPayTitle-'+i+'">'+
    '<div class="cabPayHead"><div id="cabPayTitle-'+i+'"><b>'+esc(pay.ref)+'</b> · '+dateText(pay.date)+' · <strong>'+money(BigInt(pay.amount))+' HT</strong></div>'+
    '<span class="cabBadge'+(proof?' ready':'')+'" role="status">'+(proof?'Renseigné':'Sans justificatif')+'</span>'+
    (proof?'<button type="button" class="cabPayClear">Retirer</button>':'')+'</div>'+
    '<div class="cabFields"><label>TTC payé (€)<input name="gross" inputmode="decimal" maxlength="17" placeholder="Montant débité" value="'+(proof?Supply.eur(proof.gross):'')+'"></label>'+
    '<label>Date du justificatif<input name="pieceDate" type="date" min="'+pay.date+'" max="'+day()+'" value="'+(proof?.pieceDate||'')+'"></label>'+
    '<label>Référence bancaire<input name="piece" maxlength="80" placeholder="Ex. REL-12-01" value="'+esc(proof?.piece||'')+'"></label></div></div>';
  });
  return '<section id="cabPayments" aria-labelledby="cabPaymentsTitle">'+
   '<div class="cabPayHead"><h3 id="cabPaymentsTitle">Règlements TTC</h3><span>Facultatif</span></div>'+
   '<p>Après avoir renseigné la TVA de la facture, recopiez les montants réellement débités sur le relevé bancaire. Les montants HT d’origine restent inchangés.</p>'+
   rows.join('')+'<p class="cabPayHelp">Videz les trois champs pour retirer un justificatif de règlement. Les versions précédentes restent dans l’historique.</p></section>';
 }
 function bindPayments(){
  for(const row of $('cabPayments').querySelectorAll('[data-cab-pay]')){
   const inputs=Array.from(row.querySelectorAll('input'));
   const badge=row.querySelector('.cabBadge'), clear=row.querySelector('.cabPayClear');
   const update=()=>{
    const empty=inputs.every(el=>!el.value);
    const changed=inputs.some(el=>el.value!==el.defaultValue);
    const saved=clear&&!changed;
    badge.className='cabBadge'+(saved?' ready':changed?' missing':'');
    badge.textContent=saved?'Renseigné':!changed?'Sans justificatif':empty?'Retrait à enregistrer':'À enregistrer';
    if(clear)clear.textContent=empty?'Rétablir':'Retirer';
   };
   row.oninput=update;
   if(clear)clear.onclick=()=>{
    const restore=inputs.every(el=>!el.value);
    for(const input of inputs)input.value=restore?input.defaultValue:'';
    update();
   };
  }
 }
 function paymentEvents(r,date){
  if(r.side!=='buy'||!$('cabPayments'))return [];
  const previous=Sales.supply().cabinet.payments, changes=[];
  for(const row of $('cabPayments').querySelectorAll('[data-cab-pay]')){
   const source=row.dataset.cabPay, old=previous.get(source);
   const read=key=>row.querySelector('[name="'+key+'"]').value.trim();
   const raw=read('gross'), piece=read('piece'), pieceDate=read('pieceDate');
   const empty=!raw&&!piece&&!pieceDate;
   check(!row.querySelector('[name="pieceDate"]').validity.badInput,source+' · Vérifiez la date du justificatif.');
   check(empty||(raw&&piece&&pieceDate),source+' · Renseignez les trois champs du règlement ou laissez-les tous vides.');
   const amount=empty?0n:scaled(raw,2);
   check(empty||amount>0n,source+' · Saisissez un montant TTC positif en euros, au centime près.');
   const gross=empty?'':String(amount);
   if(old?old.gross===gross&&old.piece===piece&&old.pieceDate===pieceDate:empty)continue;
   changes.push({source,gross,piece,pieceDate});
  }
  // Le rejeu contrôle la TVA après chaque événement. Libérer d’abord les anciennes
  // répartitions modifiées évite un dépassement transitoire entre deux remplacements.
  const removed=[], added=[], reserved=[];
  for(const change of changes){
   const {source,gross}=change;
   if(previous.has(source)&&(!gross||changes.length>1))
    removed.push({source,gross:'',piece:'',pieceDate:''});
   if(gross)added.push(change);
  }
  return [...removed,...added].map(data=>{
   const ref=Supply.next('RGT',reserved);
   reserved.push(ref);
   return {op:'cabPayment',ref,date,...data};
  });
 }
 function review(id){
  const r=current.items.find(r=>r.id===id);
  check(r,'Pièce introuvable.');
  selected=r;
  const buy=r.side==='buy';
  dialog('Revue · '+r.ref,
   '<div class="cabParty"><div><h3>'+esc(r.name)+'</h3><p>'+esc([r.type,r.ext,r.source,dateText(r.date)].filter(Boolean).join(' · '))+'</p></div>'+
   action(buy?'buyOpen':'cabOrigin',buy?'Voir la commande':'Voir la facture',buy?r.source:r.ref,'eye')+'</div>'+
   '<div class="cabAmounts"><div><span>Montant HT</span><strong>'+money(r.ht)+'</strong></div>'+
   (buy?'<label>TVA facturée (€)<input id="cabTax" inputmode="decimal" maxlength="17" placeholder="À renseigner" value="'+(r.tax===null?'':Supply.eur(r.tax))+'"></label>':'<div><span>TVA facturée</span><strong>'+money(r.tax)+'</strong></div>')+
   '<div><span>Total TTC</span><strong id="cabGross">'+monetary(r.ttc)+'</strong></div></div>'+
   (buy?'<p>Relevez la TVA sur la facture, y compris si elle est nulle. Laissez le champ vide si vous ne la connaissez pas.</p>'+paymentFields(r):'')+
   '<label>État de la pièce<select id="cabState">'+choices(Practice.states,r.state)+'</select></label>'+
   '<label>Commentaire pour le cabinet<input id="cabMemo" maxlength="360" placeholder="Question ou indication utile au traitement" value="'+esc(r.memo)+'"></label>'+
   '<label>Joindre un justificatif · PDF, PNG ou JPEG, 750 Ko maximum<input type="file" id="cabFile" accept=".pdf,.png,.jpeg,.jpg"></label>'+
   (r.file?'<div class="cabParty">'+action('cabProof','Télécharger · '+r.file.name,'','download')+'<label class="cabCheck"><input type="checkbox" id="cabDetach">Détacher du prochain envoi</label></div>':'')+
   '<p>Utilisez des pièces fictives. Les fichiers et les notes restent en clair dans l’historique des sauvegardes, même après remplacement ou détachement.</p>'+
   (r.stamp?'<p>Dernière revue le '+dateText(r.stamp)+'</p>':''),'cabSaveReview','Enregistrer la revue');
  if($('cabPayments'))bindPayments();
  if(buy)$('cabTax').oninput=()=>{
   const s=$('cabTax').value.trim(),n=scaled(s,2);
   $('cabGross').textContent=!s?'—':n<0n||n>r.ht?'À vérifier':monetary(n+r.ht);
  };
 }
 function readProof(f){
  check(f.size<=768000,'Le justificatif dépasse 750 Ko.');
  return new Promise((resolve,reject)=>{
   const reader=new FileReader();
   reader.onload=()=>resolve({name:f.name,data:String(reader.result).split(',').at(-1)});
   reader.onerror=reader.onabort=()=>reject(Error('Impossible de lire ce justificatif.'));
   reader.readAsDataURL(f);
  });
 }
 async function saveReview(trigger){
  const r=selected;
  const input=$('cabFile'), proof=input.files[0];
  const s=$('cabTax')?.value.trim();
  const values={state:$('cabState').value,memo:$('cabMemo').value.trim(),tax:s?String(scaled(s,2)):''};
  const keep=r.file&&!$('cabDetach').checked;
  trigger.disabled=true;
  try{
   check(!(r.file && !keep && proof),'Choisissez entre remplacer le justificatif et le détacher.');
   const date=day(), payments=paymentEvents(r,date);
   const file=proof?await readProof(proof):keep?'keep':null;
   if(!modal.open||input!==$('cabFile')||r!==selected)return;
   Sales.postSupply([{op:'cabReview',ref:Supply.next('REV'),date,side:r.side,source:r.ref,...values,file},...payments]);
   const filters=['cabFilter','cabFilter2','cabSearch'].map(id=>[id,$(id).value]);
   const oldPage=page,scroll=$('sales').scrollTop;
   open('pieces');page=oldPage;
   for(const [id,value] of filters)$(id).value=value;
   refresh(false);$('sales').scrollTop=scroll;
   tell(payments.length?'Revue enregistrée. Règlements HT inchangés.':'Revue enregistrée. Aucun envoi effectué.');
  }catch(e){
   if(input===$('cabFile')){
    fail(e);
    $('cabDialogError')?.scrollIntoView({block:'center'});
   }
  }
  finally{trigger.disabled=false;}
 }
 function download(name,blob){
  check(privateTrial || localStorage.getItem(storageKey) === previousSave, 'Le dossier a changé dans un autre onglet. Rechargez la page avant tout téléchargement.');
  const a=document.createElement('a');
  a.href=URL.createObjectURL(blob);a.download=name;a.click();
  setTimeout(()=>URL.revokeObjectURL(a.href),30000);
 }
 function preview(){
  const c=current;
  const count=c.items.filter(x=>x.file).length;
  dialog('Dossier du '+dateText(c.from)+' au '+dateText(c.to),
   '<h3>'+esc(c.company)+'</h3><p>'+esc([c.profile.name||'Cabinet à renseigner',c.profile.folder,c.profile.email].filter(Boolean).join(' · '))+'</p>'+
   '<div class="cabAmounts"><div><span>Pièces préparées</span><strong>'+c.ready+' / '+c.items.length+'</strong></div><div><span>Écritures proposées</span><strong>'+c.lines.rows.length+' lignes</strong></div><div><span>Échéances et avoirs</span><strong>'+c.aged.rows.length+'</strong></div></div>'+
   issues([...c.items.filter(x=>x.state!=='ready').map(x=>({ref:x.ref,reason:Practice.states[x.state]+(x.memo?' · '+x.memo:'')})),...c.lines.issues,...c.aged.issues])+
   '<p>Le ZIP contient le registre des pièces, les commentaires, les propositions, les comptes, les points à vérifier et la balance âgée. Toutes les pièces du mois sont incluses, même celles encore à vérifier. Les références et dates bancaires saisies figurent dans les propositions. Les filtres de la liste et les fichiers de relevés bancaires sont exclus.</p>'+
   (count?'<label class="cabCheck"><input type="checkbox" id="cabInclude">Inclure les justificatifs joints ('+count+')</label>':'<p>Aucun fichier justificatif joint pour ce mois.</p>')+
   '<p class="cabNotice">Archive en clair, à télécharger localement. Vérifiez son contenu avant partage. Ce dossier d’essai ne constitue pas un FEC. Aucun envoi automatique.</p>','cabZip','Télécharger le ZIP');
 }
 function handle(k,el){
  if(k!=='cabinet'&&!k.startsWith('cab'))return false;
  const id=el?.dataset.key;
  try{
   switch(k){
    case 'cabinet':open('pieces',day().slice(0,7));break;
    case 'cabProfile':profile();break;
    case 'cabSaveProfile':saveProfile();break;
    case 'cabReset':for(const [k,v] of Object.entries(Postings.defaults))$('cab-'+k).value=v;break;
    case 'cabTab':open(id);break;
    case 'cabMonthStep':{
     const d=new Date(current.from+'T00:00:00Z');d.setUTCMonth(d.getUTCMonth()+Number(id));
     open(tab,d.toISOString().slice(0,7));break;
    }
    case 'cabPage':page+=Number(id);refresh(false);break;
    case 'cabReview':review(id);break;
    case 'cabBuy':case 'cabSale':{
     const buy=k==='cabBuy';
     const item=buy?Sales.supply().bills.get(id):Sales.snapshot().papers.get(id);
     open('pieces',item.date.slice(0,7));review(Practice.key(buy?'buy':'sale',id));break;
    }
    case 'cabOrigin':Sales.detail(id);break;
    case 'cabSaveReview':saveReview(el);break;
    case 'cabProof':{
     const f=selected.file;
     download(f.name,new Blob([Uint8Array.from(atob(f.data),c=>c.charCodeAt(0))],{type:'application/octet-stream'}));
     break;
    }
    case 'cabPack':preview();break;
    case 'cabZip':{
     const data=CabPack.zip(CabPack.files(current,!!$('cabInclude')?.checked));
     download('BatiCraft-cabinet-'+period+'.zip',data);closePanel();break;
    }
    case 'cabCsv':download('BatiCraft-'+(id==='aged'?'balance':'ecritures')+'-'+period+'.csv',new Blob([CabPack[id](current)],{type:'text/csv;charset=utf-8'}));break;
    default:return false;
   }
  }catch(e){fail(e);}
  return true;
 }
 return {handle};
})();
