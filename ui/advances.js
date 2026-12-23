'use strict';
// ACO-001 · Un projet est une note de travail. Seul l’événement « deposit »
// crée la pièce et le règlement. L’identifiant de la dernière révision les relie.
const Advances = (() => {
  const {check,isDate,modes,sum}=SalesBook;
  const code=v=>typeof v==='string'&&/^[A-Z0-9][A-Z0-9._-]{0,31}$/.test(v);
  const text=(x,size)=>typeof x==='string'&&x.length<=size&&x===x.trim()&&!/[\x00-\x1f\x7f]/.test(x);
  const fields=(x,keys)=>x&&typeof x==='object'&&!Array.isArray(x)&&
    Object.keys(x).length===keys.length&&keys.every(k=>Object.hasOwn(x,k));
  const minor=x=>typeof x==='string'&&/^[1-9]\d{0,15}$/.test(x)&&BigInt(x)<=9007199254740991n;
  const decimal=n=>String(n/100n)+','+String(n%100n).padStart(2,'0');
  // Une modification remplace une seule révision. L’import ne peut réactiver
  // une annulation, transférer deux fois, ni réécrire un acompte déjà émis.
  function verify(events,log,quotes,ledger) {
    const current=new Map(),used=new Set(),refs=new Set();
    for(const e of log){
      if(e.op!=='preDeposit'&&e.op!=='dropDeposit')continue;
      const x=e.data,drop=e.op==='dropDeposit';
      check(code(e.ref)&&!used.has(e.ref)&&isDate(e.date)&&
        fields(x,drop?['source','quote']:['source','quote','amount','mode','planned','memo'])&&
        typeof x.quote==='string'&&x.quote.trim()&&x.quote.length<=140&&
        (code(x.source)||(!drop&&x.source==='')),'Préparation d’acompte incorrecte.');
      used.add(e.ref);
      const old=current.get(x.source);
      if(x.source){
        check(old&&!old.removed&&old.data.quote===x.quote&&old.date<=e.date,
          'Préparation déjà remplacée ou annulée, ou devis différent.');
        if(drop){
          old.removed=e.ref;
          continue;
        }
        current.delete(x.source);
      }
      check(minor(x.amount)&&modes.includes(x.mode)&&isDate(x.planned)&&text(x.memo,140),
        'Vérifiez le montant TTC, la date, le mode et la référence de la préparation.');
      current.set(e.ref,{ref:e.ref,date:e.date,data:x,removed:'',issued:''});
    }
    for(const e of events){
      if(!Object.hasOwn(e,'preDeposit'))continue;
      const row=current.get(e.preDeposit), x=row?.data;
      check(e.op==='deposit'&&code(e.preDeposit)&&row&&!row.removed&&!row.issued&&
        x.quote===e.quote&&x.planned===e.date&&e.cashed===e.date&&x.mode===e.mode&&
        (typeof e.amount==='bigint'?e.amount===BigInt(x.amount):e.amount===x.amount)&&x.memo===e.memo,
        'Cette préparation est introuvable, modifiée, annulée ou déjà transférée.');
      if(ledger){
        // Un dossier historique sans contrat reste lisible. Ce nouveau lien de
        // conversion, lui, doit avoir passé les contrôles d’un encaissement.
        const q=ledger.papers.get(e.ref)?.quote;
        check(q,'Facture d’acompte absente.');
        const issue=e.cashIssue||Consumer.payment(wasm,q,e.date,true);
        check(!issue,issue);
      }
      row.issued=e.ref;
    }
    for(const r of current.values()){
      if(r.removed)continue;
      check(!quotes||quotes.has(r.data.quote),'Devis de la préparation d’acompte introuvable.');
      refs.add(r.data.quote);
    }
    return {rows:[...current.values()],refs};
  }
  function records(){
    return verify(Sales.snapshot().receipts.values(),Sales.supply().log).rows;
  }
  const open=r=>!r.issued&&!r.removed;
  const pending=q=>records().filter(r=>r.data.quote===q.ref&&open(r));
  const transferable=q=>{
    const c=Sales.snapshot().chains.get(q.ref);
    return !c?.progress&&!c?.final;
  };
  const button=(act,label,ref='',cls='btn')=>
    btn(act,label,'',cls,'data-key="'+esc(ref)+'"');
  const label=q=>q.ref+' · '+(q.client||'Client à préciser')+' · '+q.title;
  const rowOf=ref=>{
    const row=records().find(r=>r.ref===ref&&open(r));
    check(row,'Acompte préparé indisponible. Rouvrez la liste.');
    return row;
  };
  const quoteOf=ref=>{
    const q=docs.find(q=>q.ref===ref);
    check(q,'Devis introuvable.');
    return q;
  };
  const count=n=>n+' préparation'+(n>1?'s':'');
  let scope='',history=false;
  function refresh(q,chain){
    const rows=records().filter(open),linked=rows.filter(r=>r.data.quote===q.ref);
    const command=$('advanceButton');
    if(command)command.textContent='Acomptes'+(linked.length?' · '+linked.length:'');
    const side=$('advanceDirectory');
    if(side){
      side.querySelector('.advCount')?.remove();
      if(rows.length)side.insertAdjacentHTML('beforeend','<small class="advCount">'+rows.length+'</small>');
    }
    const box=$('quoteSales');
    if(box&&(!chain?.progress||linked.length)){
      const message=linked.length?count(linked.length)+' · '+monetary(sum(linked,r=>BigInt(r.data.amount)))+' TTC':
        'Préparer un acompte';
      box.insertAdjacentHTML('beforeend',button('advances',message,'','btn advFoot'));
    }
  }
  function dialog(title,html){
    show(title,'<div class="advWrap">'+html+'<p class="error" id="advError" role="alert"></p></div>');
    modal.className='financeDialog advDialog';
  }
  function error(e){
    const el=$('advError')||$('salesError');
    if(el)el.textContent=e.message;
    else tell(e.message);
  }
  function projection(q,rows){
    const chain=Sales.snapshot().chains.get(q.ref);
    let total=chain?.base.gross;
    if(total==null){
      try{total=SalesBook.quotation(wasm,q).gross;}catch{total=null;}
    }
    const paid=sum((chain?.advances||[]).filter(a=>!a.voided),a=>a.gross);
    const planned=sum(rows,r=>BigInt(r.data.amount));
    return {total,paid,planned,left:total==null?null:total-paid-planned};
  }
  function stats(q,rows){
    const {total,paid,planned,left}=projection(q,rows);
    const cell=(title,n)=>'<div>'+title+'<strong>'+esc(monetary(n))+'</strong></div>';
    return '<div class="advStats">'+cell('Devis TTC',total)+cell('Acomptes émis',paid)+
      cell('En préparation',planned)+cell('Solde prévisionnel',left)+'</div>'+
      (total==null?'<p class="notice">Complétez le devis pour calculer le solde. La préparation reste possible.</p>':
        left<0n?'<p class="notice">Les acomptes dépassent le total actuel. Vérifiez le montant avant tout transfert.</p>':'');
  }
  function list(){
    const q=scope?quoteOf(scope):null;
    const all=records().filter(r=>!q||r.data.quote===q.ref);
    const current=all.filter(open), archived=all.filter(r=>!open(r));
    const rows=(history?archived:current).reverse();
    const available=q?transferable(q):docs.some(transferable);
    const title=q?'Acomptes du devis '+q.ref:'Acomptes préparés';
    dialog(title,
      (q?'<div class="advContext">'+esc(label(q))+'</div>':'')+
      '<div class="advTools"><div>'+
        button('advPending','En attente · '+current.length,'','btn'+(!history?' advChosen':''))+
        button('advHistory','Historique · '+archived.length,'','btn'+(history?' advChosen':''))+'</div>'+
        (available?button('advCreate','Préparer un acompte','','btn primary'):'')+'</div>'+
      (q&&available&&!history?stats(q,current):'')+
      '<p class="advInfo">Une préparation reste modifiable et annulable. Seul un acompte transféré est déduit de la facture et inscrit dans les règlements.</p>'+
      '<div id="advRows">'+(rows.length?rows.map(r=>{
        const x=r.data,source=docs.find(d=>d.ref===x.quote);
        const available=source&&transferable(source);
        return '<article class="advRow" data-plan="'+esc(r.ref)+'"><div><b>'+
          esc(r.removed?x.quote:label(source))+'</b><small>'+esc(r.ref)+' · '+dateText(x.planned)+' · '+esc(x.mode)+'</small>'+
          (x.memo?'<small>'+esc(x.memo)+'</small>':'')+
          (open(r)&&!available?'<small>Facturation commencée. Cette préparation reste hors solde.</small>':'')+
          '</div><strong>'+esc(monetary(BigInt(x.amount)))+'</strong><div class="advActions">'+
          (r.removed?'<span>Annulée sans émission</span>':r.issued?
            button('advIssued','Pièce '+r.issued,r.issued):
            (available?button('advEdit','Modifier',r.ref):'')+
            button('advRemove','Annuler',r.ref,'btn advCancel')+
            (available?button('advTransfer','Transférer',r.ref,'btn primary'):''))
          +'</div></article>';
      }).join(''):'<p class="advEmpty">'+(history?'Aucun transfert ni annulation.':
        'Aucune préparation en attente.')+'</p>')+'</div>'+
      '<div class="advTools"><span>Conservez vos préparations avec l’export du dossier complet.</span>'+
      button('close','Fermer')+'</div>');
  }
  function edit(row,seed){
    const x=row?.data;
    const options=(x||scope)?[quoteOf(x?.quote||scope)]:docs.filter(transferable);
    const q=options[0];
    check(q&&transferable(q),'Ce devis a déjà fait l’objet d’une facture ou d’une situation.');
    const candidates=records().filter(r=>open(r)&&r.ref!==row?.ref);
    dialog(row?'Modifier la préparation':'Préparer un acompte',
      '<form id="advForm">'+(options.length===1?'<div class="advContext">'+esc(label(q))+'</div>':
        '<label>Devis<select id="advQuote">'+options.map((q,i)=>'<option value="'+i+'">'+esc(label(q))+'</option>').join('')+'</select></label>')+
      '<div class="saleFields"><label>Montant TTC (€)<input id="advAmount" inputmode="decimal" maxlength="17" required autocomplete="off" placeholder="0,00" value="'+
      (x?decimal(BigInt(x.amount)):'')+'"></label><label>Date prévue<input id="advDate" type="date" required value="'+
      (x?.planned||day())+'"></label><label>Mode de règlement<select id="advMode">'+modes.map(m=>'<option>'+esc(m)+'</option>').join('')+
      '</select></label></div><label>Référence ou note<input id="advMemo" maxlength="140" autocomplete="off" placeholder="Ex. acompte à la commande" value="'+esc(x?.memo||'')+'"></label>'+
      '<div id="advPreview" aria-live="polite"></div>'+
      '<p class="advInfo">Le devis reste modifiable jusqu’à son accord ou son transfert. Aucune facture ni aucun encaissement ne sera créé par cette préparation.</p>'+
      '<div class="advActions">'+button('advBack','Retour')+'<button type="submit" class="btn primary" id="advSave">Enregistrer la préparation</button></div></form>');
    if(x)$('advMode').value=x.mode;
    if(seed){
      $('advAmount').value=seed.amount;
      $('advDate').value=seed.planned;
      $('advMode').value=seed.mode;
      $('advMemo').value=seed.memo;
    }
    const selected=()=>options[Number($('advQuote')?.value||0)];
    const amount=()=>scaled($('advAmount').value,2);
    function preview(){
      const target=selected(),n=amount();
      const others=candidates.filter(r=>r.data.quote===target.ref);
      if(n>0n)others.push({data:{amount:String(n)}});
      $('advPreview').innerHTML=stats(target,others);
    }
    $('advForm').oninput=preview;
    $('advForm').onsubmit=e=>{
      e.preventDefault();
      try{
        const target=selected(),n=amount();
        check(target&&transferable(target),'Sélectionnez un devis avant facturation.');
        check(n>0n,'Indiquez un montant TTC positif avec deux décimales au maximum.');
        const data={source:row?.ref||'',quote:target.ref,amount:String(n),
          planned:$('advDate').value,mode:$('advMode').value,memo:$('advMemo').value.trim()};
        Sales.postSupply({op:'preDeposit',date:day(),ref:Supply.next('PREAC'),data});
        history=false;
        list();
        tell('Préparation enregistrée, sans encaissement.');
      }catch(err){error(err);}
    };
    preview();
    $('advAmount').focus();
  }
  function remove(row){
    const x=row.data;
    dialog('Annuler cette préparation ?','<p><b>'+esc(monetary(BigInt(x.amount)))+' TTC · '+esc(x.quote)+'</b></p>'+
      '<p>La préparation passera dans l’historique. Aucune pièce n’a été émise pour cette préparation. Aucun avoir ne sera créé.</p>'+
      '<div class="advActions">'+button('advBack','Conserver')+button('advDrop','Confirmer l’annulation',row.ref,'btn advCancel')+'</div>');
  }

  // Réutiliser le transfert standard pour conserver ses contrôles et les
  // écritures atomiques. Une tentative refusée ne consomme jamais la préparation.
  function mount(q,ref){
    const drafts=pending(q);
    if(!ref&&transferable(q)){
      $('saleFields').insertAdjacentHTML('afterend',
        '<div id="advKeep">'+button('advKeep','Garder en préparation',q.ref)+
        '<small>Reprendre cette saisie sans émettre de pièce ni verrouiller le devis.</small></div>');
      const showKeep=()=>{$('advKeep').hidden=$('saleKind').value!=='deposit';};
      $('saleKind').addEventListener('change',showKeep);
      showKeep();
    }
    if(!drafts.length&&!ref)return;
    const chosen=ref?rowOf(ref):null;
    const amount=sum(drafts,r=>BigInt(r.data.amount));
    let body;
    if(chosen){
      check(chosen.data.quote===q.ref&&transferable(q),'Cette préparation ne correspond pas au devis.');
      $('saleKind').disabled=true;
      $('saleDate').value=chosen.data.planned;
      $('saleDate').readOnly=true;
      body='<b>Préparation '+esc(ref)+'</b> · '+button('advEdit','Corriger avant transfert',ref)+
        '<label><input id="advReceived" type="checkbox">Je confirme la réception du versement à la date indiquée.</label>';
    }else{
      body='<b>'+count(drafts.length)+' en attente · '+esc(monetary(amount))+' TTC</b>'+
        button('advOpenQuote','Voir les préparations',q.ref)+
        '<label><input id="advSeparate" type="checkbox">Poursuivre sans ces préparations. Elles ne seront ni encaissées ni déduites. Après facturation, leur transfert sera impossible.</label>';
    }
    $('saleFields').insertAdjacentHTML('beforebegin','<aside class="advTransferNote" id="advTransferNote" data-ref="'+esc(ref||'')+'">'+body+'</aside>');
  }
  function attach(q,e){
    const info=$('advTransferNote');
    if(!info)return;
    const ref=info.dataset.ref;
    if(!ref){
      check($('advSeparate').checked,'Vérifiez les préparations en attente avant de continuer.');
      return;
    }
    const row=rowOf(ref),x=row.data;
    check(e.op==='deposit'&&q.ref===x.quote&&e.date===x.planned&&transferable(q),
      'Vérifiez le devis, la date et la préparation à transférer.');
    $('depositAmount').value=decimal(BigInt(x.amount));
    $('depositAmount').readOnly=true;
    $('depositMode').value=x.mode;
    $('depositMode').disabled=true;
    $('depositMemo').value=x.memo;
    $('depositMemo').readOnly=true;
    check(e.date<=day(),'La date prévue est future. Corrigez la préparation ou attendez le versement.');
    check($('advReceived').checked,'Confirmez la réception effective du versement pour continuer.');
    e.preDeposit=ref;
  }
  function handle(k,el){
    const ref=el?.dataset?.key;
    try{
      switch(k){
        case 'advances':
        case 'advancesAll':
        case 'advOpenQuote':
          scope=k==='advancesAll'?'':k==='advOpenQuote'?ref:doc.ref;
          history=false;
          list();
          break;
        case 'advBack':case 'advHistory':case 'advPending':
          history=k==='advHistory';
          list();
          break;
        case 'advKeep':
          scope=ref;history=false;
          edit(null,{amount:$('depositAmount').value,planned:$('saleDate').value,mode:$('depositMode').value,memo:$('depositMemo').value});
          break;
        case 'advCreate': edit(); break;
        case 'advEdit': edit(rowOf(ref)); break;
        case 'advRemove': remove(rowOf(ref)); break;
        case 'advDrop': {
          const row=rowOf(ref);
          Sales.postSupply({op:'dropDeposit',date:day(),ref:Supply.next('ANAC'),
            data:{source:row.ref,quote:row.data.quote}});
          list();
          tell('Préparation annulée sans avoir.');
          break;
        }
        case 'advTransfer': {
          const row=rowOf(ref),q=quoteOf(row.data.quote);
          check(transferable(q),'La facturation a commencé. Cette préparation reste hors solde.');
          Sales.transfer(q,'deposit',ref);
          break;
        }
        case 'advIssued': closePanel(); Sales.detail(ref); break;
        default: return false;
      }
    }catch(err){error(err);}
    return true;
  }
  return {pending,verify,projection,handle,refresh,mount,attach};
})();
