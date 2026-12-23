'use strict';
// FIN-001 à 006 · L’utilisateur choisit sa période et confirme chaque écriture.
const ClosingUI=(()=>{
  const {check}=SalesBook;
  const tabs={review:'Revue',assets:'Immobilisations',stock:'Inventaire',vat:'TVA',cutoff:'Régularisations',carry:'À-nouveaux'};
  const n=(v,one,many=one+'s')=>v+' '+(v<=1?one:many);
  const number=v=>'<span class="clMoney">'+monetary(v)+'</span>';
  const badge=(s,k='')=>'<span class="clBadge '+k+'">'+esc(s)+'</span>';
  const btnId=(id,label,pic='',cls='btn')=>'<button type="button" class="'+cls+'" id="'+id+'">'+(pic?icon(pic):'')+esc(label)+'</button>';
  const key=v=>'data-key="'+esc(v)+'"';
  const zero=(v)=>v?number(v):'—';
  const initial=()=>day().slice(0,4)+'-01-01';
  let c,tab,month='',serial=0,from='',source=null;
  function showError(err){
    const out=$('clFormError')||$('clError');
    if(out)out.textContent=err.message;
    else tell(err.message);
  }
  function guard(fn){
    return async (...args)=>{try{await fn(...args);}catch(e){showError(e);}};
  }
  const listen=(id,fn)=>{if($(id))$(id).onclick=guard(fn);};
  function download(name,blob) {
    check(privateTrial||localStorage.getItem(storageKey)===previousSave,'Dossier modifié dans un autre onglet. Rechargez la page.');
    const a=document.createElement('a');
    a.href=URL.createObjectURL(blob);a.download=name;a.click();
    setTimeout(()=>URL.revokeObjectURL(a.href),30000);
  }
  function panel(title,body,button,save) {
    show(title,'<form id="clForm" class="cabForm">'+body+
      '<p id="clFormError" class="error" role="alert"></p><div class="hubTools clEnd">'+
      btn('close','Fermer','','btn')+(button?'<button class="btn primary" type="submit" id="clSave">'+esc(button)+'</button>':'')+
      '</div></form>');
    modal.className='financeDialog cabDialog clDialog';
    $('clForm').onsubmit=guard(async e=>{
      e.preventDefault();
      if(!save||$('clSave').disabled)return;
      const submit=$('clSave');submit.disabled=true;
      try{await save();}finally{submit.disabled=false;}
    });
  }
  function grid(labels,rows,empty='Aucune ligne sur la période.') {
    if(!rows.length)return '<p class="hubEmpty">'+esc(empty)+'</p>';
    return '<div class="hubScroll" tabindex="0"><table class="hubTable cabTable clGrid"><thead><tr>'+
      labels.map(t=>'<th scope="col">'+esc(t)+'</th>').join('')+'</tr></thead><tbody>'+
      rows.map(row=>'<tr>'+row.map((v,i)=>'<td data-label="'+esc(labels[i])+'"><div>'+v+'</div></td>').join('')+'</tr>').join('')+
      '</tbody></table></div>';
  }
  const bullets=points=>points.length?'<ul class="clWarnings">'+points.map(x=>'<li>'+esc(x)+'</li>').join('')+'</ul>':'';
  function choosePeriod(){
    panel('Début de l’exercice','<label>Mois d’ouverture<input id="clStart" type="month" required min="1000-01" max="9998-12" value="'+from.slice(0,7)+'"></label>'+
      '<p>La revue porte sur douze mois complets. Pour une période différente, utilisez les dates libres du grand livre.</p>',
      'Afficher l’exercice',()=>open($('clStart').value+'-01',tab));
  }
  function shift(step){
    const date=new Date(from+'T00:00:00Z');
    date.setUTCFullYear(date.getUTCFullYear()+step);
    return open(date.toISOString().slice(0,10),tab);
  }
  async function open(wanted,view='review',vatMonth=''){
    const range=Closing.period(wanted);
    const token=++serial,book=Sales.snapshot(),supply=Sales.supply();
    closePanel();
    Sales.openArea('closing','Comptabilité · Fin d’exercice');
    $('sales').innerHTML='<div class="hubWrap"><p class="hubEmpty" role="status">Calcul des contrôles…</p></div>';
    let next;
    try{next=await Closing.build(book,supply,range.from,day());}
    catch(e){
      if(token===serial&&Sales.onscreen()==='closing')
        $('sales').innerHTML='<div class="hubWrap"><p class="cabIssues" role="alert">'+esc(e.message)+'</p></div>';
      return;
    }
    if(token!==serial||Sales.onscreen()!=='closing'||supply!==Sales.supply()||book!==Sales.snapshot())return;
    c=next;from=wanted;source=supply;month=vatMonth;tab=Object.hasOwn(tabs,view)?view:'review';
    const d=c.d;
    $('sales').innerHTML='<div class="hubWrap cabWrap clWrap"><div class="hubHeading"><div>'+
      '<h2>Fin d’exercice</h2><p>'+esc(d.company)+' · Dossier de travail pour le cabinet</p></div>'+
      '<div class="hubTools"><div class="clPicker">'+
      '<button class="mini" id="clPrev" aria-label="Exercice précédent">'+icon('right')+'</button>'+
      btnId('clPeriod',dateText(d.from)+' – '+dateText(d.to),'calendar','clDate')+
      '<button class="mini" id="clNext" aria-label="Exercice suivant">'+icon('right')+'</button></div>'+
      btnId('clDownload','Exporter le dossier','download','btn primary')+'</div></div>'+
      '<div class="cabBar"><div id="clTabs" class="cabTabs" role="group" aria-label="Vues de fin d’exercice">'+
      Object.entries(tabs).map(([v,t])=>'<button type="button" class="cabTab" data-cl="'+v+'" aria-pressed="'+(v===tab)+'">'+t+'</button>').join('')+
      '</div>'+badge(c.state,c.stale?'warn':c.finish?'good':'')+'</div>'+
      '<p role="alert" id="clError" class="error"></p>'+
      (c.stale?'<div class="clNotice" role="alert"><b>Des données ont changé depuis la revue.</b> Rouvrez-la et vérifiez les mouvements avant utilisation.'+
        (c.generated?' Contrôlez aussi la reprise '+esc(c.generated.ref)+' sur l’exercice suivant.':'')+'</div>':'')+
      '<div id="clScope"></div><div id="clContent"></div>'+
      '<p class="clFooter">Simulation locale · Les contrôles et les états restent provisoires. Aucune clôture définitive ni déclaration fiscale.</p></div>';
    $('clPrev').disabled=from.startsWith('1000');$('clNext').disabled=from.startsWith('9998');
    listen('clPrev',()=>shift(-1));listen('clNext',()=>shift(1));listen('clPeriod',choosePeriod);
    listen('clDownload',exportDialog);
    for(const b of $('clTabs').children)b.onclick=guard(()=>open(from,b.dataset.cl));
    const root=$('clContent');
    const actions=scope=>({account:code=>GeneralUI.open(scope,'ledger',code),
      download:guard(download),refresh:guard(()=>open(from,tab,month))});
    if(tab==='review')review(root);
    if(tab==='assets')Assets.mount(root,d,actions(d));
    if(tab==='stock')inventory(root);
    if(tab==='cutoff')Cutoff.mount(root,d,actions(d));
    if(tab==='carry')carry(root);
    if(tab==='vat'){
      let options='<option value="">Exercice entier</option>';
      const date=new Date(d.from+'T00:00:00Z');
      for(let i=0;i<12;i++){
        const value=date.toISOString().slice(0,7);
        const title=date.toLocaleDateString('fr-FR',{month:'long',year:'numeric',timeZone:'UTC'});
        options+='<option value="'+value+'">'+esc(title)+'</option>';date.setUTCMonth(date.getUTCMonth()+1);
      }
      $('clScope').innerHTML='<label class="clSelect">Période de TVA<select id="clVatMonth">'+options+'</select></label>';
      $('clVatMonth').value=month;
      $('clVatMonth').onchange=guard(()=>open(from,'vat',$('clVatMonth').value));
      const scope=month?General.build(book,supply,Practice.period(month)):d;
      VatControl.mount(root,scope,actions(scope));
    }
    $('sales').focus({preventScroll:true});
  }
  function documents(){
    const items=c.unfinished;
    panel('Pièces à préparer',grid(['Pièce','Date','État','Action'],items.map(x=>[
      '<b>'+esc(x.ref)+'</b>',dateText(x.date),esc(Practice.states[x.state]),
      btn(x.side==='sale'?'cabSale':'cabBuy','Vérifier','arrowLink','btn',key(x.ref))])),
      '',null);
  }
  const memo=(title,value='',required=true)=>'<label>'+title+
    '<textarea id="clMemo" rows="3" maxlength="240" '+(required?'required':'')+'>'+esc(value)+'</textarea></label>';
  function verifySource(){
    check(source===Sales.supply()&&Sales.onscreen()==='closing','Dossier modifié. Rouvrez l’exercice.');
  }
  async function post(op,data,message,view='review'){
    verifySource();
    Sales.postSupply({op,ref:Supply.next('REVF'),date:day(),data});
    await open(from,view);tell(message);
  }
  const guidance={
    docs:'Comparez le dossier aux factures clients et fournisseurs, avoirs, acomptes et pièces à obtenir.',
    bank:'Vérifiez les relevés, les espèces, les chèques en attente et les écarts des comptes clients et fournisseurs. Un reste ouvert peut être justifié.',
    stock:'Comparez le comptage réel au stock théorique du dépôt et des chantiers. Contrôlez les travaux en cours et les livraisons à rattacher.',
    assets:'Rapprochez le registre des factures d’acquisition, des sorties et des comptes 2 et 28. Examinez les dotations déjà saisies.',
    vat:'Confirmez le régime et les dates avec le cabinet. Examinez les achats, les encaissements partiels et les cas d’autoliquidation.',
    books:'Contrôlez les à-nouveaux, le personnel, les charges et produits à rattacher, les provisions et la cohérence du résultat.',
  };
  function editStep(step) {
    panel(step.title,'<p>'+guidance[step.key]+'</p>'+
      (step.old?'<p class="clNotice">Les données ont changé. Vérifiez à nouveau cette étape.</p>':'')+
      memo('Note pour le cabinet (facultatif)',step.memo,false)+
      '<label class="cabCheck"><input id="clDone" type="checkbox" '+(step.done?'checked':'')+'>J’ai effectué ce contrôle sur les données affichées</label>',
      'Enregistrer',()=>post('clReview',{from,stamp:c.stamp,task:step.key,done:$('clDone').checked,
        memo:$('clMemo').value.trim()},'Contrôle enregistré.'));
  }
  function finishReview(){
    panel('Terminer la revue','<p>Les six contrôles seront rattachés à la version actuelle des données. Toute modification du calcul demandera une nouvelle vérification.</p>'+
      '<p>Les journaux restent modifiables. Cette étape ne vaut pas validation des comptes.</p>'+memo('Conclusion de la revue'),
      'Terminer la revue',()=>post('clFinish',Closing.finishData(c,$('clMemo').value.trim()),'Revue terminée.'));
  }
  function reopen(){
    panel('Rouvrir la revue','<p>L’historique est conservé. Les six contrôles repasseront à vérifier.</p>'+
      (c.generated?'<p class="clNotice">La reprise '+esc(c.generated.ref)+' existe déjà. Si les soldes ont changé, vérifiez-la et contrepassez-la dans le grand livre avant de la remplacer.</p>':'')+
      memo('Motif de la réouverture'),'Rouvrir',()=>post('clReopen',{from,source:c.finish.ref,memo:$('clMemo').value.trim()},'Revue rouverte.'));
  }
  function review(root){
    const {d,stock,assets,vat,docs,unfinished,unmatched,checked,steps,finish,statements}=c;
    const complete=checked===steps.length;
    const details={
      docs:(docs.length-unfinished.length)+' / '+n(docs.length,'pièce préparée','pièces préparées'),
      bank:n(unmatched.length,'ligne de tiers non lettrée','lignes de tiers non lettrées'),
      stock:stock.rows.length?stock.checked+' / '+stock.rows.length+' lignes comptées · '+n(stock.differences,'écart'):'Aucun stock théorique à cette date',
      assets:n(assets.count,'bien actif','biens actifs')+' · '+monetary(assets.pending)+' de dotations à examiner',
      vat:n(vat.issues.length,'point à examiner','points à examiner')+' · '+n(vat.missing,'achat sans TVA renseignée','achats sans TVA renseignée'),
      books:n(d.count,'écriture')+' · '+(d.opening?'À-nouveaux saisis':'Soldes antérieurs non repris'),
    };
    const targets={docs:unfinished.length?'Voir les pièces':'Dossier cabinet',bank:'Lettrage',stock:'Inventaire',
      assets:'Registre',vat:'Contrôle TVA',books:'Voir les états'};
    const recommendations=steps.filter(s=>!s.done);
    const next=recommendations[0];
    const blocks=c.blockers;
    const pct=Math.round(checked*100/steps.length);
    const stat=(label,value,detail)=>'<div><span>'+label+'</span><strong>'+esc(value)+'</strong><small>'+esc(detail)+'</small></div>';
    root.innerHTML='<div class="clOverview hubCard"><div class="clProgress"><div class="clRing" style="--pct:'+pct+'%"><b>'+checked+' / 6</b></div>'+
      '<div><strong>Contrôles effectués</strong><small>'+(next?'À suivre · '+esc(next.title):'Toutes les étapes ont été revues')+'</small></div></div>'+
      stat('Pièces à préparer',String(unfinished.length),n(docs.length,'pièce')+' sur l’exercice')+
      stat('Dotations restantes',monetary(assets.pending),n(assets.count,'bien actif','biens actifs'))+
      stat('Résultat provisoire',d.rows.length&&!statements.issues.length?monetary(statements.result):'—',
        statements.issues.length?'Écritures à compléter':!statements.sections.expenses.length?'Charges à vérifier':'Avant affectation')+'</div>'+
      '<div class="clSplit"><section class="hubCard clChecks"><div class="cabRow"><h3>Feuille de révision</h3>'+
      '<span>'+pct+' % vérifié</span></div>'+steps.map((s,i)=>
        '<div class="clLine"><div class="clRank '+(s.done?'good':s.old?'old':'')+'">'+(s.done?icon('ok'):String(i+1).padStart(2,'0'))+'</div>'+
        '<div><b>'+esc(s.title)+'</b><small>'+esc(details[s.key])+'</small>'+
        (s.memo?'<small class="clNote">'+esc(s.memo)+'</small>':'')+'</div>'+
        '<button type="button" class="clLink" data-target="'+s.key+'">'+targets[s.key]+icon('arrowLink')+'</button>'+
        '<button type="button" class="btn clMark '+(s.done?'done':'')+'" data-step="'+s.key+'" '+(finish?'disabled':'')+'>'+
        (s.done?'Vérifié':s.old?'À revoir':s.memo?'En cours':'Vérifier')+'</button></div>').join('')+'</section>'+
      '<div class="clAside"><section class="hubCard clBox"><h3>'+icon('calendar')+'Revue de clôture</h3>'+
      (finish?'<p>Terminée le '+dateText(finish.date)+' · '+esc(finish.ref)+'</p><p>'+esc(finish.data.memo)+'</p>':
        '<p>'+(!complete?n(steps.length-checked,'contrôle restant','contrôles restants')+'. ':'')+'Les soldes seront proposés pour l’exercice suivant après revue.</p>')+
      bullets(blocks)+(finish?btnId('clReopen','Rouvrir la revue','undo'):btnId('clFinish','Terminer la revue','ok','btn primary'))+
      '</section><section class="hubCard clBox"><h3>'+icon('book')+'Points de contrôle</h3>'+
      (statements.issues.length?'<ul class="clWarnings">'+statements.issues.slice(0,4).map(x=>
        '<li><b>'+esc(x.ref)+'</b> '+esc(x.reason)+'</li>').join('')+'</ul>'+
        (docs.some(x=>x.ref===statements.issues[0].ref)?btn(docs.find(x=>x.ref===statements.issues[0].ref).side==='buy'?'cabBuy':'cabSale',
          'Vérifier '+statements.issues[0].ref,'arrowLink','btn',key(statements.issues[0].ref)):''):
        '<p>Vérifiez les comptes et les pièces de la période avec le cabinet.</p>')+
        btnId('clLedger','Ouvrir le grand livre','arrowLink','clLink')+'</section></div></div>'+
      '<details class="hubCard clHistory"><summary>Historique de la revue · '+c.history.length+'</summary>'+
        grid(['Date','Action','Note'],[...c.history].reverse().map(e=>[dateText(e.date)+'<small>'+esc(e.ref)+'</small>',
          e.op==='clFinish'?'Revue terminée':e.op==='clReopen'?'Réouverture':
          e.op==='clCount'?'Comptage · '+esc(e.data.code)+' · '+esc(e.data.site)+' · '+Supply.qty(e.data.actual)+' sur '+Supply.qty(e.data.theory):
          esc(Closing.tasks[e.data.task])+' · '+(e.data.done?'Vérifié':'À revoir'),
          esc(e.data.memo||'—')]))+'</details>';
    if($('clFinish'))$('clFinish').disabled=!complete||!!blocks.length;
    listen('clFinish',finishReview);listen('clReopen',reopen);
    listen('clLedger',()=>GeneralUI.open(d));
    for(const b of root.querySelectorAll('[data-step]'))b.onclick=guard(()=>editStep(steps.find(s=>s.key===b.dataset.step)));
    for(const b of root.querySelectorAll('[data-target]'))b.onclick=guard(()=>{
      const k=b.dataset.target;
      if(k==='docs')return unfinished.length?documents():Cabinet.handle('cabinet');
      if(k==='bank'||k==='books')return GeneralUI.open(d,k==='bank'?'match':'statements');
      return open(from,k);
    });
  }
  function countStock(r){
    const qty=q=>Supply.qty(q)+' '+r.unit;
    panel('Comptage physique','<p><b>'+esc(r.code)+' · '+esc(r.label)+'</b><br>'+esc(r.site)+' · Théorique au '+
      dateText(c.d.to)+' · '+esc(qty(r.qty))+'</p>'+
      (r.stale?'<p class="clNotice">Le stock théorique a changé depuis le dernier comptage. Vérifiez la quantité relevée.</p>':'')+
      '<label>Quantité comptée en '+esc(r.unit)+'<input id="clActual" type="text" inputmode="decimal" autocomplete="off" '+
      'maxlength="13" placeholder="0,000" required value="'+(r.count?Supply.qty(r.count.data.actual):'')+'"></label>'+
      '<p id="clDelta" class="clNotice" role="status"></p>'+memo('Explication (obligatoire en cas d’écart)',r.count?.data.memo||'',false)+
      '<p>Cette saisie documente l’inventaire. Les mouvements et les comptes restent inchangés.</p>',
      'Enregistrer le comptage',()=>{
        const actual=scaled($('clActual').value,3);
        check(actual>=0n&&actual<=999999999999n,'Quantité invalide. Saisissez jusqu’à trois décimales.');
        const note=$('clMemo').value.trim().replace(/\s+/g,' ');
        check(actual===r.qty||note,'Expliquez l’écart entre le comptage et le stock théorique.');
        return post('clCount',{from,code:r.code,site:r.site,theory:String(r.qty),actual:String(actual),memo:note},
          'Comptage enregistré.','stock');
      });
    const input=$('clActual');
    input.oninput=()=>{
      const v=scaled(input.value,3),delta=v-r.qty,valid=v>=0n&&v<=999999999999n;
      $('clMemo').required=valid&&delta!==0n;
      $('clDelta').textContent=!input.value?'Saisissez la quantité observée, y compris si elle est nulle.':
        !valid?'Quantité positive ou nulle, trois décimales au maximum.':delta===0n?'Le comptage correspond au stock théorique.':
        'Écart de '+(delta>0n?'+':'')+qty(delta)+' par rapport au stock théorique.';
    };
    input.oninput();input.select();
  }
  function inventory(root){
    const {rows,issues,checked,differences,value}=c.stock;
    root.innerHTML='<section class="hubCard"><div class="cabRow"><div><h3>Inventaire au '+dateText(c.d.to)+'</h3>'+
      '<p class="hubNote" id="clStockSummary">'+checked+' / '+rows.length+' lignes comptées · '+n(differences,'écart')+
      ' · Valeur théorique '+number(value)+' HT</p></div>'+
      '<div class="hubTools">'+btn('stock','Voir les mouvements','box','btn')+btnId('clCount','Feuille de comptage','download')+'</div></div>'+
      bullets(issues)+grid(['Article','Emplacement','Théorique','Valeur HT','Compté','Écart','Saisie'],rows.map((r,i)=>[
        '<b>'+esc(r.code)+'</b><small>'+esc(r.label)+'</small>',esc(r.site),Supply.qty(r.qty)+' '+esc(r.unit),number(r.value),
        r.count?Supply.qty(r.count.data.actual):'—',r.stale?badge('À reprendre','warn'):!r.count?'—':
        (r.delta?badge((r.delta>0n?'+':'')+Supply.qty(r.delta),'warn'):badge('Conforme','good'))+
        (r.count.data.memo?'<small class="clCountNote">'+esc(r.count.data.memo)+'</small>':''),
        c.finish?'Revue terminée':r.qty<0n||r.qty>999999999999n?'À vérifier':
        '<button type="button" class="clLink" data-count-row="'+i+'" aria-label="Compter '+esc(r.code)+' · '+esc(r.site)+'">'+
        (r.count?'Recompter':'Compter')+icon('arrowLink')+'</button>']),
        'Aucune quantité à compter à cette date.')+'</section>'+
      '<p class="clFooter">Les quantités relevées et les écarts figurent dans la feuille de comptage. Les variations de stock et les travaux en cours restent à évaluer avec le cabinet.</p>';
    for(const b of root.querySelectorAll('[data-count-row]'))b.onclick=guard(()=>countStock(rows[Number(b.dataset.countRow)]));
    listen('clCount',()=>download('Comptage-'+c.d.to+'.csv',new Blob([Closing.countCsv(c)],{type:'text/csv;charset=utf-8'})));
  }
  function carry(root){
    const p=c.plan;
    root.innerHTML='<section class="hubCard"><div class="cabRow"><div><h3>Soldes au '+dateText(p.date)+'</h3>'+
      '<p class="hubNote">Projet avant affectation du résultat · '+n(p.lines.length,'ligne')+'</p></div><div class="hubTools">'+
      btnId('clCarryCsv','Reprise CSV','download')+btnId('clCarry','Préparer l’écriture','plus','btn primary')+'</div></div>'+
      '<div class="clTotals"><div>Débit<strong>'+number(p.debit)+'</strong></div><div>Crédit<strong>'+number(p.credit)+'</strong></div>'+
      '<div>Résultat de l’exercice<strong>'+number(p.result)+'</strong></div></div>'+
      (c.openings.length?'<div class="cabRow">'+btnId('clSeeOpening','Voir l’ouverture existante','arrowLink','clLink')+'</div>':'')+
      bullets(c.carryIssues)+grid(['Compte','Intitulé','Tiers','Débit','Crédit'],p.lines.map(r=>[
        '<button type="button" class="clLink" data-carry-code="'+r.account+'">'+r.account+'</button>',
        esc(r.accountName),esc([r.party,r.name].filter(Boolean).join(' · ')||'—'),zero(r.debit),zero(r.credit)]))+'</section>'+
      '<p class="clFooter">Contrôlez ces soldes avec le cabinet avant reprise. Un compte de résultat antérieur non affecté ou une ouverture déjà présente bloque l’enregistrement.</p>';
    for(const b of root.querySelectorAll('[data-carry-code]')){
      if(!c.d.totals.some(g=>g.account===b.dataset.carryCode))b.replaceWith(b.textContent);
      else b.onclick=guard(()=>GeneralUI.open(c.d,'ledger',b.dataset.carryCode));
    }
    $('clCarry').disabled=!!c.carryIssues.length;
    listen('clSeeOpening',()=>GeneralUI.open({from:p.date,to:p.date},'ledger',c.openings[0].lines[0].account));
    listen('clCarryCsv',()=>download('Reprise-'+p.date+'.csv',new Blob([Carry.csv(c.d,p)],{type:'text/csv;charset=utf-8'})));
    listen('clCarry',()=>{
      panel('Préparer les à-nouveaux','<p>Le journal AN du '+dateText(p.date)+' recevra '+p.lines.length+
        ' lignes pour un total de '+number(p.debit)+' de chaque côté. Le résultat reste à affecter.</p>'+
        '<label class="cabCheck"><input id="clAccept" type="checkbox" required>J’ai vérifié les soldes à reprendre et l’absence de doublon.</label>',
        'Enregistrer la reprise',async()=>{
          verifySource();
          const fresh=await Closing.build(Sales.snapshot(),source,from,day());
          verifySource();
          check(fresh.stamp===c.stamp,'Données modifiées depuis la simulation.');
          const data=Closing.openingData(fresh);
          const ref=Supply.next('AN');
          Sales.postSupply({op:'glEntry',ref,date:p.date,data});
          await open(from,'carry');tell(ref+' · À-nouveaux enregistrés');
        });
    });
  }
  function exportDialog(){
    panel('Dossier annuel du cabinet','<p><b>'+esc(c.d.company)+'</b> · '+dateText(from)+' au '+dateText(c.d.to)+'</p>'+
      '<p>Le ZIP contient les contrôles et les notes, le grand livre, la balance, les états, la TVA, les immobilisations, la feuille de comptage et la proposition de reprise.</p>'+
      '<p class="clNotice">'+esc(c.state)+' · '+n(c.blockers.length,'point bloquant')+
      '. Les données, noms et références bancaires sont en clair. Les fichiers justificatifs sont exclus.</p>'+
      '<p>Le téléchargement est local. Aucun envoi automatique au cabinet.</p>',
      'Télécharger le ZIP',()=>{
        verifySource();
        download('BatiCraft-exercice-'+from+'_'+c.d.to+'.zip',Closing.archive(c,source));
        closePanel();
      });
  }
  function handle(k,el){
    if(k==='clFromBook'){
      guard(()=>open(el.dataset.key.slice(0,7)+'-01'))();
      return true;
    }
    if(k!=='closing'&&k!=='clModule')return false;
    const same=source&&Sales.supply()===source;
    guard(()=>open(same&&from?from:initial(),k==='clModule'?el.dataset.key:'review'))();
    return true;
  }
  return {handle};
})();
