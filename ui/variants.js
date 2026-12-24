'use strict';
// DEV-004 / MV-001. Une variante reste liée à la prestation qu’elle remplace.
// Une option indépendante utilise le drapeau option existant, comme les lots.
const Variants=(()=>{
  const {check}=SalesBook;
  const keys=['ref','name','q','unit','price','disc','tax','supplies','labour','fees'];
  const present=(r)=>({...Object.fromEntries(keys.map(k=>[k,r[k]??''])),...(r.detail?{detail:r.detail}:{})});
  const net=r=>wasm.variant_net(scaled(r.q,3),scaled(r.price,2),scaled(r.disc,2));
  function checkVariant(r){
    check(r&&typeof r==='object'&&!Array.isArray(r)&&Object.keys(r).filter(k=>k!=='detail').length===keys.length&&
      (typeof Texts==='undefined'||Texts.validDetail(r))&&
      keys.every(k=>Object.hasOwn(r,k)&&typeof r[k]==='string'&&
        r[k].length<=(k==='name'?220:k==='ref'?140:17)),
      'Vérifiez les champs de la variante.');
    check(r.name.trim()&&units.includes(r.unit)&&vat.includes(r.tax),
      'Indiquez une désignation, une unité et un taux de TVA.');
    check(net(r)>=0n&&['supplies','labour','fees'].every(k=>!r[k]||scaled(r[k],2)>=0n),
      'Vérifiez les quantités, le prix et la remise de la variante.');
  }
  const maxChoices=1500;
  function canAdd(q,row){
    let count=row.variants?.length||0;
    for(const g of q.groups)for(const r of g.rows)count+=r.variants?.length||0;
    return count<=maxChoices;
  }
  function valid(q){
    try{
      if(Object.hasOwn(q,'deductions')){
        if(!Array.isArray(q.deductions)||q.deductions.length>30)return false;
        q.deductions.forEach(SalesBook.checkDeduction);
      }
      let total=0;
      for(const g of q.groups)for(const r of g.rows)if(Object.hasOwn(r,'variants')){
        if(!Array.isArray(r.variants)||r.variants.length>12)return false;
        total+=r.variants.length;
        if(total>maxChoices)return false;
        r.variants.forEach(checkVariant);
      }
      return true;
    }catch{return false;}
  }
  function replace(r,i){
    const choices=r.variants?.slice();
    check(choices?.[i],'Variante introuvable.');
    checkVariant(r.variants[i]);
    checkVariant(present(r));
    const choice=choices[i];
    if(r.metre)check(scaled(choice.q,3)===scaled(r.q,3)&&choice.unit===r.unit,
      'Cette ligne a un métré. Conservez sa quantité et son unité ou corrigez le métré dans les lignes.');
    choices[i]=present(r);
    // Le descriptif appartient à la finition, pas au poste.
    const next={...r,...choice,variants:choices};
    if(!choice.detail)delete next.detail;
    return next;
  }
  function totals(q){
    wasm.reset();
    for(const g of q.groups)for(const r of g.rows){
      if(g.option||r.option)continue;
      check(wasm.add(scaled(r.q,3),scaled(r.price,2),scaled(r.disc,2),scaled(France.tax(q,r),2),0)>=0n,
        'Corrigez la quantité ou le prix des lignes du devis.');
    }
    for(const x of q.deductions||[]){
      check(wasm.deduct(SalesBook.checkDeduction(x),scaled(x.rate,2))===0n,
        'Le montant dépasse le HT retenu au même taux de TVA.');
    }
    const ht=wasm.total(0,0),gross=wasm.total(0,2);
    check(ht>=0n&&gross>=0n,'Montant du devis trop élevé.');
    if(q.deductions?.length)check(ht>0n,'Les moins-values doivent laisser un montant à facturer.');
    return {ht,gross};
  }
  const pos=(a,b,i=-1)=>'data-vpos="'+a+','+b+','+i+'"';
  const display=n=>n===null?'—':(n>0n?'+':'')+monetary(n);
  const delta=(r,v)=>net(r)<0n||net(v)<0n?null:net(v)-net(r);
  const signed=x=>'<b class="varDiff">'+display(x)+'</b>';
  const button=(k,label,p='',style='btn')=>btn(k,label,'',style,p);
  const modify=(k,label,p)=>Sales.locked()?'':button(k,label,p);
  const where=(g,a,b)=>esc(g.name)+' · Poste '+(a+1)+'.'+(b+1);
  function inline(q){
    q.groups.forEach((g,a)=>g.rows.forEach((r,b)=>{
      if(!r.variants?.length)return;
      const out=$('varInline'+a+'-'+b);
      if(!out)return;
      out.innerHTML=r.variants.map((v,i)=>'<div><span class="varLabel">Variante hors total</span>'+
        '<span class="varText">'+esc(v.name)+'</span><span>'+monetary(net(v))+' HT</span>'+
        signed(delta(r,v))+(Sales.locked()?'':button('varPick','Remplacer',pos(a,b,i),'varLink'))+'</div>').join('');
    }));
  }
  function footer(q){
    if(!q.deductions?.length)return '';
    return '<div class="varFoot"><h3>Moins-values sur le devis</h3>'+q.deductions.map(x=>
      '<p><span>'+esc(x.reason)+' · '+esc(France.vatLabel(q,x.rate))+'</span><b>'+monetary(-BigInt(x.amount))+
      ' HT</b></p>').join('')+'</div>';
  }
  function renderPanel(){
    const choices=[],options=[],allowances=[];
    doc.groups.forEach((g,a)=>g.rows.forEach((r,b)=>{
      const opt=r.option||g.option;
      if(opt)options.push('<div class="varItem"><div><small>'+where(g,a,b)+'</small><b>'+esc(r.name||'Ligne sans désignation')+
        '</b></div><strong>'+(net(r)<0n?'—':monetary(net(r))+' HT')+'</strong><div class="varActions">'+
        (g.option?'<small>Lot en option</small>':modify('varInclude','Inclure',pos(a,b)))+
        button('varLine','Voir la ligne',pos(a,b),'varLink')+'</div></div>');
      if(r.variants?.length)choices.push('<section class="varChoice"><div class="varItem varBase"><div><small>'+
        where(g,a,b)+' · '+(opt?'Option':'Prestation retenue')+'</small><b>'+esc(r.name)+'</b></div><strong>'+
        (net(r)<0n?'—':monetary(net(r))+' HT')+'</strong>'+button('varLine','Voir la ligne',pos(a,b),'varLink')+'</div>'+
        r.variants.map((v,i)=>'<div class="varItem"><div><b>'+esc(v.name)+'</b><small>'+esc(v.q)+' '+esc(v.unit)+
          ' × '+monetary(scaled(v.price,2))+' HT · '+(r.hidden?'Masquée à l’impression':'Hors total')+'</small></div>'+
          '<div class="varValue"><strong>'+monetary(net(v))+' HT</strong>'+signed(delta(r,v))+'</div>'+
          '<div class="varActions">'+modify('varPick','Remplacer',pos(a,b,i))+modify('varEdit','Modifier',pos(a,b,i))+
          modify('varRemove','Retirer',pos(a,b,i))+'</div></div>').join('')+'</section>');
    }));
    (doc.deductions||[]).forEach((x,i)=>allowances.push('<div class="varItem"><div><small>TVA · '+
      esc(France.vatLabel(doc,x.rate))+'</small><b>'+esc(x.reason)+'</b></div><strong class="varDiff">'+monetary(-BigInt(x.amount))+
      ' HT</strong><div class="varActions">'+modify('varDeduct','Modifier',pos(0,0,i))+modify('varRemoveDeduction','Retirer',pos(0,0,i))+'</div></div>'));
    const card=(id,title,sub,items,k,label)=>'<section id="'+id+'" class="hubCard varCard"><div class="varHead"><div><h3>'+
      title+'</h3><p>'+sub+'</p></div>'+modify(k,label,'')+'</div>'+items.join('')+'</section>';
    $('variants').innerHTML='<div class="varPage"><div class="varHead"><div><h2>Options et moins-values</h2><p>'+
      esc(doc.ref)+' · '+esc(doc.title)+'</p></div><div class="varActions">'+
      (doc.direct?'':button('clientChoices','Choix du client'))+
      (Sales.locked()?'':button('varExample','Exemple mur et couvertines'))+
      btn('varPreview','Aperçu du devis','print','btn primary')+'</div></div>'+
      (lastResult.issue?'<div role="alert" class="varError">'+esc(lastResult.issue)+'</div>':'')+
      card('varChoices','Variantes de remplacement','Comparez deux finitions. Une seule entre dans le prix du poste.',choices,'varChoose','Créer une variante')+
      card('varOptions','Options supplémentaires','Ces prestations sont chiffrées à part jusqu’à leur inclusion.',options,'newOption','Ajouter une option')+
      card('varDeductions','Moins-values','Ces montants réduisent le devis et sa TVA. Une déduction réservée à la facture se saisit lors du transfert.',
        allowances,'varDeduct','Ajouter une moins-value')+'</div>';
  }
  function message(error){
    const out=$('varError');
    if(out)out.textContent=error.message;
    else tell(error.message);
  }
  function dialog(title,body,save,submit){
    show(title,'<form id="varForm">'+body+'<p class="error" role="alert" id="varError"></p>'+
      '<div class="varActions">'+button('close','Annuler')+'<button class="btn primary" id="varSave" type="submit">'+esc(save)+'</button></div></form>');
    modal.className='varDialog';
    $('varForm').onsubmit=e=>{
      e.preventDefault();
      try{check(!Sales.locked(),'Devis verrouillé.');submit();}catch(err){message(err);}
    };
  }
  function commit(q,notice){
    check(!Sales.locked()&&valid(q),'Le devis ne peut pas recevoir cette modification.');
    check(q.groups.length<=100&&q.groups.every(g=>g.rows.length<=500)&&q.groups.reduce((n,g)=>n+g.rows.length,0)<=1500,
      'Le devis a atteint sa limite de lignes ou de lots.');
    remember();
    doc.groups=q.groups;
    if(q.deductions?.length)doc.deductions=q.deductions;
    else delete doc.deductions;
    closePanel();
    render();
    if(storageOK)tell(notice);
  }
  const rateTitle=(rate)=>France.exempt(doc)?France.vatLabel(doc,rate):rate+' %';
  const entry=(id,label,value='',attrs='')=>'<label>'+esc(label)+'<input id="'+id+'" value="'+esc(value)+'" '+attrs+' required></label>';
  const pick=(id,label,items)=>'<label>'+label+'<select id="'+id+'">'+items+'</select></label>';
  const hint=(x)=>'<div class="varCalc" id="varCalc" aria-live="polite">'+x+'</div>';
  function preview(q){
    const current=totals(q);
    return '<span>Après modification</span><strong>'+monetary(current.ht)+' HT</strong><strong>'+monetary(current.gross)+' TTC</strong>';
  }
  function listen(calc,ready=()=>true){
    const refresh=()=>{
      try{$('varCalc').innerHTML=calc();$('varSave').disabled=!ready();}
      catch(err){$('varCalc').textContent=err.message;$('varSave').disabled=true;}
    };
    $('varForm').oninput=refresh;
    // Une perte de focus peut émettre change entre mousedown et click.
    // Ne pas reconstruire les suggestions déjà calculées pendant la saisie.
    $('varForm').onchange=()=>{if($('varMode')?.value!=='target')refresh();};
    refresh();
  }
  // MV-001. Retirer provisoirement la déduction en cours d’édition.
  // Les postes utilisés pour le calcul restent ceux du devis, sans les options.
  function allowanceBasis(q,index=-1){
    const original=q.deductions||[];
    check(original.length<30||original[index],'Le devis comporte déjà 30 moins-values.');
    const base={...q,deductions:original.filter((_,i)=>i!==index)};
    const free=totals(base),rows=[],rates=new Map();
    q.groups.forEach((g,a)=>g.rows.forEach((r,b)=>{
      if(g.option||r.option)return;
      const full=net(r);
      if(full<=0n)return;
      rows.push({id:a+'-'+b,source:r,lot:g.name,tax:France.tax(q,r),full,row:{net:full}});
    }));
    SalesBook.allocate(base,rows);
    const posts=[];
    for(const item of rows){
      const {source:r,tax}=item,available=BigInt(item.row.net);
      if(!available)continue;
      rates.set(tax,(rates.get(tax)||0n)+available);
      // Une désignation masquée ne doit pas être recopiée dans un motif imprimé.
      if(!r.hidden&&r.name.trim())posts.push({...item,available});
    }
    check(rates.size,'Saisissez d’abord un poste retenu avec un prix positif.');
    let before=free;
    if(original[index]){
      // L’ancien taux peut avoir disparu après un changement de régime.
      try{before=totals(q);}catch{before=null;}
    }
    return {rates,posts,before,free,previous:base.deductions};
  }
  function allowance(basis,input){
    const {mode,rate}=input,limit=basis.rates.get(rate);
    check(limit,'Choisissez un taux avec un reste à déduire.');
    let amount,reason='';
    if(mode==='target'){
      const total=scaled(input.target,2);
      const result=AmountTarget.solve(AmountTarget.quotation(wasm,basis),rate,total);
      if(input.suggest)input.suggest(result);
      amount=AmountTarget.exact(result);
      reason='Ajustement du devis au budget convenu';
    }else if(mode==='percent'){
      const bp=scaled(input.percent,2);
      check(bp>0n&&bp<=10000n,'Saisissez un pourcentage entre 0,01 et 100 %.');
      amount=wasm.progress_at(limit,Number(bp));
      reason='Réduction de '+Supply.eur(bp).replace(/,00$/,'')+' % sur le solde HT';
    }else if(mode==='post'){
      const post=basis.posts.find(x=>x.id===input.post);
      check(post&&post.tax===rate,'Choisissez un poste retenu au taux indiqué.');
      const r=post.source,qty=scaled(input.qty,3);
      check(qty>0n&&qty<=scaled(r.q,3),'Quantité attendue entre 0,001 et '+r.q+' '+r.unit+'.');
      const partial=wasm.variant_net(qty,scaled(r.price,2),scaled(r.disc,2));
      check(partial>=0n&&partial<=post.full,'Vérifiez la quantité et le prix du poste.');
      // Le moteur applique d’abord la remise de ligne. Seule la fraction
      // restant après ventilation des déductions antérieures est disponible.
      amount=wasm.prorata(post.available,0n,partial,post.full);
      reason='Retrait de '+Supply.qty(qty)+' '+r.unit+' · '+r.name;
    }else{
      check(mode==='amount','Choisissez un mode de calcul.');
      amount=scaled(input.amount,2);
    }
    check(amount>0n,'La moins-value doit atteindre au moins un centime HT.');
    check(amount<=limit,'Le montant dépasse les '+monetary(limit)+' HT disponibles à ce taux.');
    check(amount<basis.free.ht,'Les moins-values doivent laisser un montant à facturer.');
    return {amount:String(amount),rate,reason:reason.replace(/[\x00-\x1f\x7f]/g,' ').slice(0,140).trim()};
  }
  function allowancePreview(basis,after){
    const row=(name,v)=>'<tr><th scope="row">'+name+'</th><td>'+monetary(v.ht)+'</td><td>'+
      monetary(v.gross-v.ht)+'</td><td>'+monetary(v.gross)+'</td></tr>';
    const from=basis.before||basis.free;
    return '<table class="varImpact"><thead><tr><th>Devis</th><th>HT</th><th>TVA</th><th>TTC</th></tr></thead>'+
      '<tbody>'+row(basis.before?'Avant':'Sans cette déduction',from)+
      row('Écart',{ht:after.ht-from.ht,gross:after.gross-from.gross})+row('Après',after)+'</tbody></table>';
  }
  function deduct(i){
    const old=doc.deductions?.[i],basis=allowanceBasis(doc,i);
    const {rates,posts}=basis;
    const option=(value,label,selected=false)=>'<option value="'+esc(value)+'"'+(selected?' selected':'')+'>'+esc(label)+'</option>';
    const decimal='inputmode="decimal" maxlength="17"';
    const selected=posts.find(p=>p.id===active.join('-'))||posts[0];
    const content=pick('varMode','Calcul de la moins-value',
      option('amount','Montant HT')+option('percent','Pourcentage du reste HT')+
      option('target',France.exempt(doc)?'Total souhaité':'Total TTC souhaité')+
      (posts.length?option('post','Quantité d’un poste'):''))+
      '<div id="varByPost" hidden>'+pick('varPost','Poste de référence',posts.map(p=>
        option(p.id,p.lot+' · '+p.source.name+' · '+monetary(p.available)+' HT',p===selected)).join(''))+'</div>'+
      '<div class="varCols">'+pick('varRate','Taux concerné · reste HT',
        [...rates].map(([t,v])=>option(t,rateTitle(t)+' · '+monetary(v)+' HT',old?.rate===t)).join(''))+
      entry('varAmount','Montant HT à déduire (€)',old?Supply.eur(old.amount):'',decimal+' placeholder="0,00"')+
      entry('varPercent','Pourcentage à déduire (%)','',decimal+' placeholder="Ex. 10"')+
      entry('varPostQty','Quantité à retirer','',decimal)+
      entry('varTarget',France.exempt(doc)?'Total souhaité (€)':'Budget TTC du client (€)','',decimal)+'</div>'+
      '<p class="varHelp" id="varHelp"></p>'+
      '<div id="varPrior" hidden><strong>Risque de double déduction</strong>'+
      '<p>Les montants ci-dessous sont répartis sur tous les postes au même taux. '+
      'Les quantités déjà retirées ne sont pas suivies par poste.</p>'+
      '<ul id="varPriorList"></ul><label><input id="varChecked" type="checkbox" required disabled>'+
      'J’ai vérifié que cette quantité n’a pas déjà été déduite.</label></div>'+
      entry('varReason','Motif imprimé sur le devis',old?.reason||'','maxlength="140" placeholder="Ex. Fourniture prise en charge par le client"')+
      hint('')+'<div id="varSuggestions" class="amountChoices" hidden></div>';
    dialog(old?'Modifier la moins-value':'Moins-value sur le devis',content,
      old?'Mettre à jour':'Déduire du devis',()=>{
        const q=candidate();
        const result=totals(q);
        if(mode.value==='target')check(result.gross===scaled(target.value,2),
          'Le total du devis diffère du budget. Vérifiez le montant avant de confirmer.');
        commit(q,'Moins-value appliquée au devis.');
      });
    const mode=$('varMode'),rate=$('varRate'),post=$('varPost'),qty=$('varPostQty'),reason=$('varReason');
    const amount=$('varAmount'),percent=$('varPercent'),target=$('varTarget'),suggestions=$('varSuggestions');
    const prior=$('varPrior'),verified=$('varChecked');
    const ready=()=>prior.hidden||verified.checked;
    let custom=!!old;
    reason.oninput=()=>{custom=true;};
    function configure(){
      const fromPost=mode.value==='post';
      $('varByPost').hidden=post.disabled=!fromPost;
      for(const [key,field] of [['amount',amount],['percent',percent],['post',qty],['target',target]])
        field.parentElement.hidden=field.disabled=mode.value!==key;
      rate.disabled=fromPost;
      let help='Le calcul exclut les options. Saisissez un montant positif.';
      if(fromPost){
        const p=posts.find(x=>x.id===post.value),r=p.source;
        rate.value=p.tax;
        qty.value=r.q;
        help=r.q+' '+r.unit+' à '+monetary(scaled(r.price,2))+' HT par '+r.unit+
          (scaled(r.disc,2)?' · Remise de '+r.disc+' %':'')+' · Base nette répartie '+monetary(p.available)+
          ' HT. La quantité du poste reste inchangée.';
      }else if(mode.value==='target'){
        help='Total hors options avant cette déduction · '+monetary(basis.free.gross)+
          '. Saisissez le budget du devis entier. Seuls les postes au taux choisi seront réduits.';
      }else if(mode.value==='percent'){
        help='Le pourcentage s’applique au reste HT au taux choisi, après remises et autres moins-values.';
      }
      // Les libellés restent libres. Ne déduire aucune identité de poste du motif.
      const previous=fromPost?basis.previous.filter(x=>x.rate===rate.value):[];
      prior.hidden=verified.disabled=!previous.length;
      verified.checked=false;
      $('varPriorList').innerHTML=previous.map(x=>'<li>'+esc(x.reason)+' · <b>'+
        monetary(-BigInt(x.amount))+' HT</b></li>').join('');
      $('varHelp').textContent=help+' Le montant enregistré reste fixe si le devis change.';
      if(!custom)reason.value='';
    }
    function candidate(previewOnly=false){
      check(previewOnly||ready(),'Vérifiez les déductions précédentes avant de valider.');
      const suggest=previewOnly?result=>AmountTarget.suggestions(suggestions,result,v=>{
        target.value=Supply.eur(v);
        target.dispatchEvent(new Event('input',{bubbles:true}));
      }):null;
      const item=allowance(basis,{mode:mode.value,rate:rate.value,amount:amount.value,
        percent:percent.value,post:post.value,qty:qty.value,target:target.value,suggest});
      if(!custom)reason.value=item.reason;
      item.reason=reason.value.trim()||(previewOnly?'Simulation':'');
      SalesBook.checkDeduction(item);
      const deductions=(doc.deductions||[]).slice();
      if(old)deductions[i]=item;else deductions.push(item);
      return {...doc,deductions};
    }
    qty.oninput=()=>{verified.checked=false;};
    mode.oninput=post.oninput=configure;
    configure();
    listen(()=>{
      suggestions.hidden=true;
      suggestions.replaceChildren();
      if(mode.value==='target'&&!custom)reason.value='';
      if((mode.value==='amount'&&!amount.value)||(mode.value==='percent'&&!percent.value)||
        (mode.value==='target'&&!target.value)){
        if(!custom)reason.value='';
        return 'Indiquez la déduction pour comparer les totaux du devis.';
      }
      const q=candidate(true),item=q.deductions[old?i:q.deductions.length-1];
      return '<b>Moins-value · '+monetary(-BigInt(item.amount))+' HT</b>'+allowancePreview(basis,totals(q));
    },ready);
    (old?reason:amount).focus();
  }
  function choice(a,b,i){
    const row=doc.groups[a]?.rows[b];
    check(row&&!row.hidden&&!Tender.isNote(row),'Choisissez une prestation visible, avec une désignation et un prix.');
    checkVariant(present(row));
    const old=row.variants?.[i];
    const value=old||{...row,name:'',ref:'',price:'',disc:'0'};
    function input(){
      const item={...present(value),name:$('varName').value.trim(),price:$('varPrice').value.trim(),
        q:$('varQty').value.trim(),unit:$('varUnit').value,disc:$('varDisc').value.trim(),tax:$('varTax').value};
      if(!old||item.name!==old.name||item.unit!==old.unit){
        item.ref='';item.supplies=item.labour=item.fees='';
      }
      checkVariant(item);
      return item;
    }
    dialog(old?'Modifier la variante':'Nouvelle variante de remplacement',
      '<p><b>'+esc(row.name)+'</b> · '+monetary(net(row))+' HT</p>'+
      '<p>La variante figurera à part sur le devis. Le total restera inchangé tant que vous ne la retiendrez pas.</p>'+
      entry('varName','Autre prestation',value.name,'maxlength="220" placeholder="Ex. Couvertines en tuiles"')+
      '<div class="varCols">'+entry('varQty','Quantité',value.q,'inputmode="decimal" maxlength="17"')+
      pick('varUnit','Unité',options(units,value.unit))+
      entry('varPrice','Prix unitaire HT (€)',value.price,'inputmode="decimal" maxlength="17"')+
      entry('varDisc','Remise (%)',value.disc,'inputmode="decimal" maxlength="17"')+
      pick('varTax','TVA',France.exempt(doc)?'<option value="'+esc(value.tax)+'">'+esc(rateTitle(value.tax))+'</option>':options(vat,value.tax,' %'))+
      '</div>'+hint(''),old?'Mettre à jour':'Ajouter hors total',()=>{
        const q=clone(doc),r=q.groups[a].rows[b],v=input();
        if(r.metre)check(scaled(v.q,3)===scaled(r.q,3)&&v.unit===r.unit,'Conservez la quantité et l’unité calculées par le métré.');
        if(!r.variants)r.variants=[];
        if(old)r.variants[i]=v;
        else{
          check(r.variants.length<12,'Douze variantes maximum par ligne.');
          r.variants.push(v);
        }
        commit(q,'Variante enregistrée hors total.');
      });
    listen(()=>{
      if(!$('varPrice').value||!$('varName').value.trim())return 'Indiquez le prix et la désignation pour comparer les deux prestations.';
      const v=input();
      return '<span>Prix de la variante</span><strong>'+monetary(net(v))+' HT</strong><span>Écart HT</span>'+signed(delta(row,v));
    });
    $('varName').focus();
  }
  function choose(){
    const items=[];
    doc.groups.forEach((g,a)=>g.rows.forEach((r,b)=>{
      if(r.name.trim()&&!r.hidden&&!Tender.isNote(r)&&net(r)>=0n)
        items.push('<option value="'+a+','+b+'" '+(a===active[0]&&b===active[1]?'selected':'')+'>'+
          esc(g.name)+' · '+esc(r.name)+' · '+monetary(net(r))+' HT</option>');
    }));
    check(items.length,'Ajoutez d’abord une prestation dans Lignes.');
    dialog('Choisir la prestation de base',pick('varSource','Poste à remplacer',items.join('')),
      'Décrire la variante',()=>choice(...$('varSource').value.split(',').map(Number),-1));
  }
  function addOption(){
    const lots=doc.groups.map((g,a)=>'<option value="'+a+'" '+(a===active[0]?'selected':'')+'>'+esc(g.name)+'</option>').join('');
    function input(){
      const r={...line(),name:$('varName').value.trim(),q:$('varQty').value.trim(),unit:$('varUnit').value,
        tax:$('varTax').value,price:$('varPrice').value.trim(),option:true};
      checkVariant(present(r));
      return r;
    }
    dialog('Option supplémentaire',
      '<p>Cette prestation apparaît séparément. Elle ne modifie ni le total du devis ni le montant de la facture.</p>'+
      pick('varLot','Lot',lots)+entry('varName','Désignation','','maxlength="220"')+
      '<div class="varCols">'+entry('varQty','Quantité','1','inputmode="decimal" maxlength="17"')+
      pick('varUnit','Unité',options(units,'u'))+entry('varPrice','Prix unitaire HT (€)','','inputmode="decimal" maxlength="17"')+
      pick('varTax','TVA',France.exempt(doc)?'<option value="0">'+esc(rateTitle('0'))+'</option>':options(vat,doc.groups[active[0]]?.rows[active[1]]?.tax||'10',' %'))+'</div>'+hint(''),
      'Ajouter hors total',()=>{
        const q=clone(doc),a=Number($('varLot').value);
        q.groups[a].rows.push(input());
        active=[a,q.groups[a].rows.length-1];
        commit(q,'Option ajoutée hors total.');
        if(view==='lines')$('amount'+active.join('-'))?.scrollIntoView({block:'nearest'});
      });
    listen(()=>$('varPrice').value&&$('varName').value.trim()?'<span>Option hors total</span><strong>'+monetary(net(input()))+' HT</strong>':'Complétez la désignation et le prix.');
    $('varName').focus();
  }
  function example(){
    const q=clone(doc);
    const post=(name,qty,unit,price)=>({...line(),name,q:qty,unit,price,tax:'20'});
    const cap=post('Couvertines en béton','10','ml','48');
    cap.variants=[present(post('Couvertines en tuiles','10','ml','42'))];
    const g=group('Maçonnerie · Mur de clôture',[post('Mur en parpaings creux de 20 cm','20','m²','95'),cap]);
    q.groups.push(g);
    dialog('Ajouter un exemple au devis',
      '<p>Ce lot fictif ajoute 20 m² de mur à 95 € et 10 ml de couvertines en béton à 48 €.</p>'+
      '<p>Les couvertines en tuiles à 42 € le mètre restent hors total. Les choisir réduira le prix de 60 € HT.</p>'+
      '<p>Montants fictifs. Vérifiez le taux de TVA et les coûts avant utilisation.</p>'+hint('<span>Lot ajouté</span><strong>2 380,00 € HT</strong>'),
      'Ajouter ce lot fictif',()=>{
        active=[q.groups.length-1,1];
        commit(q,'Lot de démonstration ajouté. Vous pouvez l’annuler depuis Lignes.');
      });
  }
  function handle(k,el){
    if(!['newOption','newVariant','varEdit','varChoose','varPick','varRemove','varDeduct','varRemoveDeduction',
      'varInclude','varLine','varExample'].includes(k))return false;
    const [a,b,i=-1]=el?.dataset.vpos?.split(',').map(Number)||active;
    try{
      if(k==='varLine'){
        active=[a,b];foldedRoot=false;collapsed.delete(a);view='lines';render();focusField(a,b,'name');
        return true;
      }
      check(!Sales.locked(),'Devis verrouillé. Dupliquez-le pour modifier l’offre.');
      if(k==='newOption')addOption();
      else if(k==='newVariant'||k==='varEdit')choice(a,b,i);
      else if(k==='varChoose')choose();
      else if(k==='varDeduct')deduct(i);
      else if(k==='varExample')example();
      else {
        const q=clone(doc),g=q.groups[a],r=g?.rows[b];
        if(k==='varPick'){
          const match=replace(r,i);
          g.rows[b]=match;
          const opt=g.option||r.option;
          dialog('Remplacer la prestation',
            '<p>'+esc(r.name)+' · '+monetary(net(r))+' HT</p><p><b>'+esc(match.name)+' · '+monetary(net(match))+' HT</b></p>'+
            '<p>Écart HT '+signed(net(match)-net(r))+'. L’ancienne prestation reste disponible comme variante.</p>'+
            hint(opt?'La ligne restera en option, hors total.':preview(q)),
            'Confirmer le remplacement',()=>commit(q,'Prestation remplacée. L’ancienne reste hors total.'));
        }else if(k==='varInclude'){
          r.option=false;
          dialog('Inclure cette option','<p>'+esc(r.name)+' · '+monetary(net(r))+' HT</p>'+hint(preview(q)),
            'Inclure dans le devis',()=>commit(q,'Option incluse dans le total.'));
        }else if(k==='varRemove'){
          const [old]=r.variants.splice(i,1);
          if(!r.variants.length)delete r.variants;
          dialog('Retirer cette variante','<p>'+esc(old.name)+' ne figurera plus sur le devis. Le total restera inchangé.</p>',
            'Retirer',()=>commit(q,'Variante retirée.'));
        }else if(k==='varRemoveDeduction'){
          const [old]=q.deductions.splice(i,1);
          dialog('Retirer cette moins-value','<p>'+esc(old.reason)+' · '+monetary(BigInt(old.amount))+' HT</p>',
            'Retirer la déduction',()=>commit(q,'Moins-value retirée.'));
        }
      }
    }catch(error){message(error);}
    return true;
  }
  return {valid,canAdd,net,replace,totals,allowanceBasis,allowance,inline,footer,renderPanel,handle};
})();
