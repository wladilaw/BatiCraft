'use strict';
// FIN-006 · PCG art. 1214-48. Projet de charge constatée d’avance, puis
// extourne à l’ouverture. Aucun calcul de TVA ou de règlement.
const Cutoff=(()=>{
  const {check,isDate}=SalesBook;
  const marker='BC-CCA/',account='486000';
  const days=date=>Date.parse(date)/86400000;
  const tomorrow=date=>new Date(Date.parse(date)+86400000).toISOString().split('T')[0];
  const tagged=piece=>piece.toUpperCase().startsWith(marker);
  function compute(amount,start,end,cutoff){
    check(typeof amount==='bigint'&&amount>0n&&amount<=9007199254740991n,'Montant de charge hors limites.');
    check(isDate(start)&&isDate(end)&&isDate(cutoff)&&start<=end,'Vérifiez les dates de couverture.');
    const total=days(end)-days(start)+1;
    const future=Math.max(0,Math.min(total,days(end)-days(cutoff)));
    const deferred=wasm.deferred(amount,days(start),days(end),days(cutoff));
    check(deferred>=0n&&deferred<=amount,'Prorata impossible.');
    return {start,end,cutoff,total,future,amount,deferred,retained:amount-deferred,reverse:tomorrow(cutoff)};
  }
  // Les dotations et extournes ne constituent pas une nouvelle facture à étaler.
  function sources(d){
    return d.rows.filter(r=>r.debit>0n&&/^6\d{5,9}$/.test(r.account)&&
      ((r.journal==='AC'&&r.id==='AC/'+r.ref+'/1')||(r.journal==='OD'&&!r.source&&!d.manual.reversed.has(r.ref)&&
        !/^(?:BC-AM|BC-CCA)\//i.test(r.pieceRef))));
  }
  function allowed(code){
    return /^6[012]/.test(code)&&!code.startsWith('603');
  }
  function history(d){
    return [...d.manual.records.values()].filter(e=>e.journal==='OD'&&tagged(e.piece)&&!e.source).map(e=>{
      const [,journal,ref,index,start,end]=e.piece.split('/');
      const reverse=d.manual.records.get(d.manual.reversed.get(e.ref));
      return {id:[journal,ref,index].join('/'),ref:e.ref,start,end,date:e.date,amount:e.lines[0].debit,
        account:e.lines[1].account,reverse:reverse?.date,reverseRef:reverse?.ref};
    });
  }
  // L’extourne est intégrale. Une couverture plus longue nécessiterait une
  // nouvelle régularisation lors de la deuxième clôture.
  const multiple='Couverture au-delà de l’exercice suivant. Faites répartir la charge par le cabinet.';
  function spansMoreYears(p){
    if(!isDate(p.reverse))return true;
    const boundary=new Date(p.reverse+'T00:00:00Z');
    boundary.setUTCFullYear(boundary.getUTCFullYear()+1);
    return Date.parse(p.end)>=boundary.getTime();
  }
  function prepare(d,id,start,end,today){
    const row=sources(d).find(r=>r.id===id);
    check(row,'Charge d’origine indisponible ou déjà contrepassée.');
    const p=compute(row.debit,start,end,d.to),issues=[];
    if(!allowed(row.account))issues.push('Saisie assistée limitée aux achats et services extérieurs, hors variations de stock.');
    if(d.to>today)issues.push('Simulation avant la date de clôture.');
    if(!p.deferred)issues.push('Aucun montant à reporter après la clôture.');
    if(!isDate(p.reverse))issues.push('Date d’extourne non prise en charge.');
    if(spansMoreYears(p))issues.push(multiple);
    if(history(d).some(e=>e.id===id))issues.push('Cette ligne a déjà fait l’objet d’une régularisation.');
    if(d.issues.some(i=>i.ref===row.ref))issues.push('Vérifiez d’abord les anomalies de la pièce d’origine.');
    if(Object.values(d.accounts).includes(account))issues.push('Le compte 486000 est déjà affecté dans le paramétrage du cabinet.');
    return {...p,row,issues};
  }
  function entries(d,p,today,next){
    const current=prepare(d,p.row.id,p.start,p.end,today);
    check(!current.issues.length,current.issues[0]);
    check(current.deferred===p.deferred&&current.amount===p.amount&&current.cutoff===p.cutoff&&
      current.row.account===p.row.account,'Données modifiées. Reprenez le calcul.');
    const {row,deferred,cutoff,reverse,start,end}=current;
    const line=(code,label,dr,cr)=>({account:code,accountName:label,party:'',name:'',debit:String(dr),credit:String(cr)});
    const data={journal:'OD',piece:marker+row.id+'/'+start+'/'+end,pieceDate:cutoff,
      label:'Charge constatée d’avance · '+row.ref+' · '+start+' au '+end,
      lines:[line(account,d.names.get(account)||'Charges constatées d’avance',deferred,0n),
        line(row.account,row.accountName,0n,deferred)]};
    General.checkEntry(data,cutoff);
    const ref=next('OD');
    const reserved=[ref,...Array.from(d.manual.records.values(),e=>e.piece.toLocaleUpperCase('fr'))];
    return [
      {op:'glEntry',ref,date:cutoff,data},
      {op:'glReverse',ref:next('CP',reserved),date:reverse,data:{source:ref,memo:'Extourne de la charge constatée d’avance'}},
    ];
  }
  // À l’import, retrouver la ligne primaire dans le journal, jamais dans
  // les totaux de l’interface. Les deux événements doivent rester adjacents.
  function checkPairs(log,manual){
    if(!manual||!log.some(e=>e.op==='glEntry'&&tagged(e.data.piece)))return;
    const used=new Set(),origins=new Map(),vendors=new Map(),orders=new Map(),taxes=new Map();
    let accounts=Postings.defaults;
    for(const [i,e] of log.entries()){
      // Reconstituer le compte et la revue disponibles à la saisie de la
      // charge, même si le plan de comptes a été modifié par la suite.
      if(e.op==='cabProfile')accounts=e.accounts;
      if(e.op==='vendor')vendors.set(e.code,e.kind);
      if(e.op==='order')orders.set(e.ref,vendors.get(e.vendor)==='subcontractor'?'service':'material');
      if(e.op==='cabReview'&&e.side==='buy')taxes.set(e.source,e.tax);
      if(e.op==='bill'||e.op==='glEntry')origins.set(e.ref,e);
      if(e.op!=='glEntry'||!tagged(e.data.piece))continue;
      const [,journal,ref,index,start,end]=e.data.piece.split('/');
      const id=[journal,ref,index].join('/');
      const src=origins.get(ref), pair=log[i+1];
      check(src&&src!==e&&src.date<=e.date&&/^[1-9]\d{0,2}$/.test(index)&&
        e.data.piece===marker+id+'/'+start+'/'+end&&!used.has(id),
        'Charge constatée d’avance en double ou référence de pièce invalide.');
      used.add(id);
      const [dr,cr]=e.data.lines;
      let amount;
      if(journal==='AC'){
        check(src.op==='bill'&&index==='1','Facture d’achat d’origine introuvable.');
        const type=orders.get(src.order),tax=taxes.get(ref);
        check(cr.account===accounts[type]&&tax&&!(type==='service'&&tax==='0'),
          'Vérifiez le compte de la facture fournisseur et sa revue de TVA.');
        amount=BigInt(src.amount);
      }else{
        check(journal==='OD'&&src.op==='glEntry'&&src.data.journal==='OD'&&
          !/^(?:BC-AM|BC-CCA)\//i.test(src.data.piece),'Charge d’origine invalide.');
        const line=src.data.lines[Number(index)-1];
        const correction=manual.records.get(manual.reversed.get(src.ref));
        check(line&&line.account===cr.account&&(!correction||correction.date>e.date),
          'Charge absente ou déjà contrepassée. Vérifiez la régularisation.');
        amount=BigInt(line.debit);
      }
      const p=compute(amount,start,end,e.date);
      check(!spansMoreYears(p),multiple);
      check(e.data.journal==='OD'&&e.data.pieceDate===e.date&&e.data.lines.length===2&&
        dr.account===account&&!Object.values(accounts).includes(account)&&allowed(cr.account)&&!dr.party&&!cr.party&&p.deferred>0n&&
        dr.debit===String(p.deferred)&&cr.credit===dr.debit,'Comptes ou montant de régularisation invalides.');
      check(pair?.op==='glReverse'&&pair.data.source===e.ref&&pair.date===p.reverse,
        'L’extourne est attendue le lendemain de la clôture.');
    }
  }
  function csv(p){
    return CabPack.csv([
      ['Journal','Écriture','Pièce','Compte de charge','Début','Fin','Clôture','Jours','Jours reportés',
        'Charge EUR','Conservé EUR','À reporter EUR','Extourne','Observation'],
      [p.row.journal,p.row.ref,p.row.pieceRef,p.row.account,p.start,p.end,p.cutoff,p.total,p.future,
        p.amount,p.retained,p.deferred,p.reverse,'Simulation avant contrôle du cabinet. '+p.issues.join(' ')],
    ]);
  }
  function mount(root,d,{account:openAccount,download,refresh}){
    const supply=Sales.supply(), candidates=sources(d);
    const old=history(d).filter(h=>h.date>=d.from&&h.date<=d.to);
    const find=id=>root.querySelector('#'+id);
    const btn=(id,title,pic)=>'<button type="button" class="btn" id="'+id+'">'+icon(pic)+esc(title)+'</button>';
    root.innerHTML='<div class="coWrap"><section class="hubCard coPanel"><div class="coHead"><h3>Charges constatées d’avance</h3>'+
      btn('coLedger','Grand livre','book')+'</div><p>Répartissez une charge déjà comptabilisée selon sa période de couverture, par exemple une assurance annuelle.</p>'+
      (candidates.length?'<div class="coFields"><label>Charge d’origine<select id="coSource">'+candidates.map(r=>
        '<option value="'+esc(r.id)+'">'+esc([r.ref,r.account,r.label,monetary(r.debit)].join(' · '))+'</option>').join('')+
        '</select></label><label>Début inclus<input type="date" id="coStart"></label>'+
        '<label>Fin incluse<input type="date" id="coEnd"></label></div>'+
        '<div class="coHead"><small id="coDetail"></small>'+btn('coYear','Un an à partir de la pièce','calendar')+'</div>'+
        '<div id="coPreview" aria-live="polite"></div><p>Prorata sur les jours calendaires, bornes incluses. Confirmez la répartition avec le cabinet. Aucune TVA ni sortie de trésorerie générée.</p>'+
        '<label class="coCheck"><input id="coConfirm" type="checkbox">J’ai contrôlé la base hors taxe, la couverture uniforme, les comptes et l’absence de double saisie.</label>'+
        '<div class="coHead">'+btn('coCsv','Simulation CSV','download')+
        '<button type="button" class="btn primary" id="coPost" disabled>Enregistrer les deux écritures</button></div>':
        '<p class="hubEmpty">Aucune charge disponible. Vérifiez les factures d’achat du dossier cabinet ou saisissez une charge en opération diverse au grand livre.</p>'+
        btnHelp())+'<p class="error" id="coError" role="alert"></p></section>'+
      '<section class="hubCard coPanel" id="coHistory"><h3>Régularisations de l’exercice</h3>'+
      (old.length?old.map(h=>'<div class="coHistoryRow"><div><b>'+esc(h.ref)+' · '+esc(h.account)+'</b><small>'+esc(h.id)+
        ' · '+dateText(h.start)+' au '+dateText(h.end)+'</small></div><div><b>'+monetary(h.amount)+'</b><small>Extourne '+
        esc(h.reverseRef)+' le '+dateText(h.reverse)+'</small></div></div>').join(''):
        '<p>Aucune régularisation créée avec cet outil sur la période.</p>')+'</section></div>';
    function btnHelp(){
      return '<button class="btn" type="button" data-act="cabinet">Ouvrir le dossier cabinet</button>';
    }
    const selected=()=>candidates.find(r=>r.id===find('coSource')?.value);
    find('coLedger').onclick=()=>openAccount(selected()?.account||'');
    if(!candidates.length)return;
    let plan=null;
    const info=(title,value,id)=>'<div><small>'+title+'</small><strong id="'+id+'">'+monetary(value)+'</strong></div>';
    function render(){
      const r=selected(),start=find('coStart').value,end=find('coEnd').value;
      find('coError').textContent='';
      find('coDetail').textContent=r.pieceRef+' · '+dateText(r.pieceDate||r.date)+' · '+r.accountName;
      find('coConfirm').checked=false;
      find('coPost').disabled=find('coCsv').disabled=find('coConfirm').disabled=true;
      plan=null;
      find('coPreview').innerHTML='<p class="coHint">Sélectionnez les dates de couverture pour calculer la part à reporter.</p>';
      if(!start||!end)return;
      try{
        const p=prepare(d,r.id,start,end,day());
        plan=p;
        find('coPreview').innerHTML='<div class="coMetrics">'+info('Charge initiale',p.amount,'coBase')+
          info('Conservé sur l’exercice',p.retained,'coRetained')+info('À reporter',p.deferred,'coDeferred')+
          '</div><p>'+p.future+' jours après la clôture sur '+p.total+' jours de couverture.</p>'+
          (p.deferred?'<div class="coPair"><span>'+dateText(p.cutoff)+' · Débit 486000, crédit '+r.account+'</span>'+
          '<span>'+dateText(p.reverse)+' · Débit '+r.account+', crédit 486000</span></div>':'')+
          p.issues.map(m=>'<p class="coHint">'+esc(m)+'</p>').join('');
        find('coCsv').disabled=false;
        find('coConfirm').disabled=!!p.issues.length;
      }catch(e){find('coError').textContent=e.message;}
    }
    find('coSource').onchange=()=>{
      find('coStart').value=find('coEnd').value='';render();
    };
    find('coStart').oninput=find('coEnd').oninput=render;
    find('coYear').onclick=()=>{
      const row=selected(),start=row.pieceDate||row.date;
      const date=new Date(start+'T00:00:00Z');
      date.setUTCFullYear(date.getUTCFullYear()+1);
      date.setUTCDate(date.getUTCDate()-1);
      find('coStart').value=start;
      find('coEnd').value=date.toISOString().slice(0,10);
      render();
    };
    find('coConfirm').onchange=()=>{find('coPost').disabled=!plan||plan.issues.length>0||!find('coConfirm').checked;};
    find('coCsv').onclick=()=>{
      if(plan)download('Regularisation-'+d.to+'.csv',new Blob([csv(plan)],{type:'text/csv;charset=utf-8'}));
    };
    find('coPost').onclick=()=>{
      try{
        check(plan&&find('coConfirm').checked&&selected().id===plan.row.id&&find('coStart').value===plan.start&&
          find('coEnd').value===plan.end,'Vérifiez les dates et confirmez la simulation.');
        check(Sales.supply()===supply,'Dossier modifié. Rouvrez l’exercice.');
        const events=entries(d,plan,day(),Supply.next);
        Sales.postSupply(events);
        find('coPost').disabled=true;
        refresh();
        tell('Régularisation et extourne enregistrées ensemble.');
      }catch(e){find('coError').textContent=e.message;}
    };
    render();
  }
  return {compute,sources,history,prepare,entries,checkPairs,csv,mount};
})();
