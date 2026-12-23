'use strict';
// GL-001 à GL-005. Navigation et saisie, indépendantes du calcul des comptes.
const GeneralUI = (() => {
  const tabs={ledger:'Grand livre',trial:'Balance générale',match:'Lettrage',statements:'Bilan et résultat',fec:'Précontrôle FEC'};
  const {check,sum}=SalesBook;
  const fmt=n=>'<span class="cabMoney">'+monetary(n)+'</span>';
  const amount=n=>n?fmt(n):'<span class="glZero">—</span>';
  const signed=n=>fmt(n<0n?-n:n)+(n>0n?' D':n<0n?' C':'');
  const fold=s=>s.toLocaleLowerCase('fr').normalize('NFD').replace(/[\u0300-\u036f]/g,'');
  const year=()=>({from:day().slice(0,4)+'-01-01',to:day().slice(0,4)+'-12-31'});
  let d,tab,selected;
  function button(id,text,pic='',cls='btn') {
    return '<button type="button" class="'+cls+'" id="'+id+'">'+(pic?icon(pic):'')+esc(text)+'</button>';
  }
  function guard(fn) {
    return (...args)=>{
      try { return fn(...args); }
      catch(e) {
        const out=$('glFormError')||$('glError');
        if(out)out.textContent=e.message;
        else tell(e.message);
      }
    };
  }
  function table(titles,rows) {
    if(!rows.length)return '<p class="hubEmpty">Aucune ligne pour cette sélection.</p>';
    return '<div class="hubScroll" tabindex="0"><table class="hubTable cabTable glTable"><thead><tr>'+
      titles.map(t=>'<th scope="col">'+esc(t)+'</th>').join('')+'</tr></thead><tbody>'+
      rows.map(row=>'<tr>'+row.map((v,i)=>'<td data-label="'+esc(titles[i])+'"><div>'+v+'</div></td>').join('')+'</tr>').join('')+
      '</tbody></table></div>';
  }
  function download(name,blob) {
    check(privateTrial||localStorage.getItem(storageKey)===previousSave,'Dossier modifié dans un autre onglet. Rechargez la page.');
    const a=document.createElement('a');
    a.href=URL.createObjectURL(blob);
    a.download=name;
    a.click();
    setTimeout(()=>URL.revokeObjectURL(a.href),30000);
  }
  function csv(name,content) {
    download(name+'-'+d.from+'_'+d.to+'.csv',new Blob([content],{type:'text/csv;charset=utf-8'}));
  }
  function dialog(title,content,submit,save) {
    show(title,'<form id="glForm" class="cabForm">'+content+
      '<p id="glFormError" class="error" role="alert"></p>'+
      '<div class="hubTools glEnd">'+btn('close','Fermer','','btn')+
      (submit?'<button id="glSave" class="btn primary" type="submit">'+esc(submit)+'</button>':'')+'</div></form>');
    modal.className='financeDialog cabDialog glDialog';
    $('glForm').onsubmit=guard(e=>{e.preventDefault();if(save)save();});
  }
  function period() {
    dialog('Période comptable','<div class="glPair"><label>Du<input required type="date" id="glFrom" value="'+d.from+'"></label>'+
      '<label>Au inclus<input required type="date" id="glTo" value="'+d.to+'"></label></div>'+
      button('glYear','Année en cours','calendar')+'<p>Les soldes repartent de zéro au début de la sélection, sauf à-nouveaux saisis ce jour-là.</p>',
      'Appliquer',()=>open({from:$('glFrom').value,to:$('glTo').value},tab,selected));
    $('glYear').onclick=()=>{$('glFrom').value=year().from;$('glTo').value=year().to;};
  }
  function pack() {
    const problems=Statements.build(d).issues;
    dialog('Exporter les comptes','<p><b>'+esc(d.company)+'</b> · '+dateText(d.from)+' au '+dateText(d.to)+'</p>'+
      '<p>Le ZIP contient le grand livre, la balance générale, les états provisoires et les contrôles sur tous les comptes de la période, sans filtre. Les références et dates bancaires saisies figurent dans les CSV. Les fichiers justificatifs restent dans le dossier cabinet.</p>'+
      '<p>'+d.count+' écritures de travail · '+problems.length+' points à vérifier</p>'+
      '<p class="glWarning">Archive locale en clair, sans validation comptable ni FEC officiel. Vérifiez le contenu avant de le partager.</p>',
      'Télécharger le ZIP',()=>{download('BatiCraft-comptes-'+d.from+'_'+d.to+'.zip',General.archive(d));closePanel();});
  }
  function issues() {
    if(!d.issues.length)return '';
    const linked=new Set();
    function review(i) {
      const bill=i.journal==='AC'?i.ref:i.bill;
      if(!bill||linked.has(bill)||!Sales.supply().bills.has(bill))return '';
      linked.add(bill);
      return btn('cabBuy','Vérifier '+bill,'arrowLink','glReview','data-key="'+esc(bill)+'"');
    }
    return '<details class="cabIssues" id="glIssues"><summary>'+d.issues.length+' point'+(d.issues.length>1?'s':'')+
      ' à examiner avant utilisation des soldes</summary><ul>'+d.issues.map(i=>'<li><b>'+
      esc([i.journal,i.ref].filter(Boolean).join(' · '))+'</b> '+esc(i.reason)+review(i)+'</li>').join('')+'</ul></details>';
  }
  function open(range=year(),view='ledger',account='') {
    const data=General.build(Sales.snapshot(),Sales.supply(),range);
    closePanel();
    Sales.openArea('general','Comptabilité · '+tabs[view]);
    d=data;tab=view;
    selected=[account,d.accounts.client].find(code=>d.totals.some(g=>g.account===code))||d.totals[0]?.account||'';
    $('sales').innerHTML='<div class="hubWrap cabWrap glWrap"><div class="hubHeading"><div>'+
      '<h2>Comptabilité générale</h2><p>'+esc(d.company)+' · Simulation sans validation définitive</p></div>'+
      '<div class="hubTools">'+btn('clFromBook','Fin d’exercice','calendar','btn','data-key="'+d.from+'"')+
      button('glArchive','Exporter les comptes','download')+
      button('glNew','Nouvelle écriture','plus','btn primary')+'</div></div>'+
      '<div class="cabBar"><div id="glTabs" class="cabTabs" role="group" aria-label="Comptabilité générale">'+
      Object.entries(tabs).map(([v,t])=>'<button type="button" class="cabTab" data-gl="'+v+'" aria-pressed="'+(v===tab)+'">'+t+'</button>').join('')+
      '</div>'+button('glPeriod',dateText(d.from)+' – '+dateText(d.to),'calendar')+'</div>'+
      '<p id="glError" class="error" role="alert"></p><div id="glBody"></div></div>';
    for(const b of $('glTabs').children)b.onclick=guard(()=>open(d,b.dataset.gl,selected));
    $('glPeriod').onclick=guard(period);
    $('glNew').onclick=guard(entry);
    $('glArchive').disabled=!d.rows.length;
    $('glArchive').onclick=guard(pack);
    const root=$('glBody');
    if(tab==='ledger'||tab==='trial') {
      root.innerHTML=issues()+'<div id="glReport"></div>'+
        '<p class="glFoot">'+(d.opening?'À-nouveaux saisis au premier jour, à vérifier.':'Soldes antérieurs non repris. Aucun à-nouveau au premier jour.')+
        ' Les écritures proposées incluent des pièces encore en revue. Les règlements et factures se corrigent dans leur journal d’origine.</p>';
      if(tab==='ledger')ledger();else trial();
    } else {
      const component={match:Matching,statements:Statements,fec:Fec}[tab];
      if(tab==='match')root.innerHTML=issues()+'<div id="glMatching"></div>';
      component.mount(tab==='match'?$('glMatching'):root,d,{account:code=>open(d,'ledger',code),download:guard(download),refresh:guard(()=>open(d,tab,selected))});
    }
    $('sales').focus({preventScroll:true});
  }
  function ledger() {
    if(!selected){
      $('glReport').innerHTML='<p class="hubCard hubEmpty">Aucun mouvement sur cette période. Modifiez les dates ou saisissez une première écriture.</p>';
      return;
    }
    $('glReport').innerHTML='<div class="glSplit"><section class="hubCard glPlan"><div class="glAccountHead"><h3>Comptes <span>'+d.totals.length+
      '</span></h3><input type="search" id="glFind" placeholder="N° ou intitulé" aria-label="Rechercher un compte"></div>'+
      '<div id="glAccounts"></div></section><section class="hubCard" id="glMovement"></section></div>';
    function list() {
      const q=fold($('glFind').value.trim());
      $('glAccounts').innerHTML=d.totals.filter(g=>fold(g.account+' '+g.accountName).includes(q)).map(g=>
        '<button type="button" data-code="'+g.account+'" aria-pressed="'+(selected===g.account)+'"><span><b>'+g.account+
        '</b><small>'+esc(g.accountName)+'</small></span><span>'+signed(g.balance)+'</span></button>').join('')||
        '<p class="hubEmpty">Aucun compte trouvé.</p>';
    }
    list();
    $('glFind').oninput=list;
    $('glAccounts').onclick=guard(e=>{
      const item=e.target.closest('button[data-code]');
      if(!item)return;
      selected=item.dataset.code;
      list();movement();
      $('glAccounts').querySelector('[aria-pressed=true]').focus({preventScroll:true});
    });
    movement();
  }
  function movement() {
    const g=d.totals.find(t=>t.account===selected);
    const all=d.rows.filter(r=>r.account===selected);
    const rows=General.running(all);
    const journals=[...new Set(all.map(r=>r.journal))];
    let page=0;
    const size=50;
    $('glMovement').innerHTML='<div class="glHero"><div><h3 id="glAccountName">'+selected+' · '+esc(g.accountName)+'</h3>'+
      '<span>Solde de la période</span><strong id="glBalance">'+signed(g.balance)+'</strong></div>'+
      '<div class="glFlow"><span>Débit<b>'+fmt(g.debit)+'</b></span><span>Crédit<b>'+fmt(g.credit)+'</b></span></div></div>'+
      '<div class="cabRow"><div class="hubTools"><input type="search" id="glFindLine" placeholder="Pièce, libellé, tiers…" aria-label="Rechercher une écriture">'+
      '<select id="glJournal" aria-label="Filtrer par journal"><option value="">Tous les journaux</option>'+
      journals.map(j=>'<option value="'+j+'">'+esc(General.journals[j])+'</option>').join('')+'</select></div>'+
      button('glCsv','Compte CSV','download')+'</div><div id="glRows"></div>';
    $('glCsv').onclick=guard(()=>csv('Compte-'+selected,General.ledgerCsv(all)));
    function render() {
      const q=fold($('glFindLine').value.trim()),j=$('glJournal').value;
      const filtered=rows.filter(r=>(!j||r.journal===j)&&fold([r.ref,r.pieceRef,r.label,r.party,r.name,r.letter].join(' ')).includes(q));
      const slice=filtered.slice(page*size,(page+1)*size);
      $('glRows').innerHTML=table(['Date','Écriture et tiers','Débit','Crédit','Solde cumulé','Lettre'],slice.map((r,i)=>[
        dateText(r.date)+'<small>'+esc(r.journal)+'</small>',
        '<button type="button" class="hubLink" data-line="'+i+'">'+esc(r.ref)+'</button><small>'+esc(r.name||r.label)+'</small>',
        amount(r.debit),amount(r.credit),signed(r.balance),r.letter?'<span class="cabBadge ready">'+esc(r.letter)+'</span>':'—']))+
        '<div class="cabRow glSummary"><span>'+filtered.length+' / '+rows.length+' lignes · D débiteur, C créditeur</span>'+
        (filtered.length>size?'<div class="hubTools">'+button('glPrev','Précédent')+(page+1)+' / '+Math.ceil(filtered.length/size)+button('glNext','Suivant')+'</div>':'')+
        (q||j?'<span>Soldes et CSV sur le compte entier, avant filtrage.</span>':'')+'</div>';
      for(const b of $('glRows').querySelectorAll('[data-line]'))b.onclick=guard(()=>detail(slice[b.dataset.line]));
      if($('glPrev')) {
        $('glPrev').disabled=!page;$('glNext').disabled=(page+1)*size>=filtered.length;
        $('glPrev').onclick=()=>{page--;render();};$('glNext').onclick=()=>{page++;render();};
      }
    }
    $('glFindLine').oninput=$('glJournal').onchange=()=>{page=0;render();};
    render();
  }
  function trial() {
    const debit=sum(d.totals,g=>g.balance>0n?g.balance:0n);
    const credit=sum(d.totals,g=>g.balance<0n?-g.balance:0n);
    const metric=(title,val)=>'<div class="cabMetric"><span>'+title+'</span><strong>'+fmt(val)+'</strong></div>';
    $('glReport').innerHTML='<div class="cabMetrics hubCard">'+metric('Total débit',d.debit)+metric('Total crédit',d.credit)+
      metric('Soldes débiteurs',debit)+metric('Soldes créditeurs',credit)+'</div><section class="hubCard">'+
      '<div class="cabRow"><h3>'+d.totals.length+' comptes · '+d.count+' écritures</h3>'+button('glTrialCsv','Balance CSV','download')+'</div>'+
      table(['Compte','Intitulé','Débit','Crédit','Solde débiteur','Solde créditeur'],d.totals.map(g=>[
        '<button class="hubLink" type="button" data-trial="'+g.account+'">'+g.account+'</button>',esc(g.accountName),amount(g.debit),amount(g.credit),
        amount(g.balance>0n?g.balance:0n),amount(g.balance<0n?-g.balance:0n)]))+'</section>';
    $('glTrialCsv').disabled=!d.rows.length;
    $('glTrialCsv').onclick=guard(()=>csv('Balance',General.trialCsv(d)));
    for(const b of $('glReport').querySelectorAll('[data-trial]'))b.onclick=guard(()=>open(d,'ledger',b.dataset.trial));
  }
  function detail(r) {
    const rows=d.rows.filter(x=>x.ref===r.ref&&x.journal===r.journal);
    const manual=['AN','OD'].includes(r.journal)?d.manual.records.get(r.ref):null;
    const correction=manual&&d.manual.reversed.get(r.ref);
    const bill=r.journal==='AC'?r.ref:r.journal==='BQ'&&rows.some(x=>x.account===d.accounts.vendor)?
      Sales.supply().log.find(e=>e.op==='pay'&&e.ref===r.ref)?.bill:'';
    const order=Sales.supply().bills.get(bill)?.order;
    dialog(General.journals[r.journal]+' · '+r.ref,
      '<p><b>'+esc(r.label)+'</b> · '+dateText(r.date)+'</p><p>Pièce '+esc(r.pieceRef)+
      (r.pieceDate?' du '+dateText(r.pieceDate):' · date du justificatif inconnue')+'</p>'+
      table(['Compte','Tiers','Débit','Crédit','Lettre'],rows.map(x=>[
        '<button class="hubLink" type="button" data-leg="'+x.account+'">'+x.account+'</button><small>'+esc(x.accountName)+'</small>',
        esc([x.party,x.name].filter(Boolean).join(' · ')||'—'),amount(x.debit),amount(x.credit),esc(x.letter||'—')]))+
      '<p>Total de chaque côté · <b>'+fmt(sum(rows,x=>x.debit))+'</b></p>'+
      (manual?.source?'<p>Annule '+esc(manual.source)+'</p>':correction?
        '<p>Contrepassée par '+esc(correction)+' le '+dateText(d.manual.records.get(correction).date)+'</p>':
        manual?button('glCorrect','Contrepasser','undo'):r.journal==='VE'?button('glSource','Ouvrir la facture','file'):
        order?'<div class="hubTools">'+btn('cabBuy','Revoir la pièce','file','btn','data-key="'+esc(bill)+'"')+
          btn('buyOpen','Voir la commande','cart','btn','data-key="'+esc(order)+'"')+'</div>':''));
    for(const b of modal.querySelectorAll('[data-leg]'))b.onclick=guard(()=>open(d,'ledger',b.dataset.leg));
    if($('glSource'))$('glSource').onclick=guard(()=>{closePanel();Sales.detail(r.ref);});
    if($('glCorrect'))$('glCorrect').onclick=guard(()=>reverse(manual));
  }
  const inPeriod=()=>day()<d.from?d.from:day()>d.to?d.to:day();
  function reverse(src) {
    const opening=src.journal==='AN',date=opening||inPeriod()<src.date?src.date:inPeriod();
    dialog('Contrepasser '+src.ref,
      '<p>Les débits et crédits seront inversés. L’écriture initiale reste consultable. Revoyez le lettrage des comptes concernés.</p>'+
      '<label>Date de correction<input type="date" id="glReverseDate" value="'+date+'" required min="'+src.date+'" max="'+d.to+'"'+(opening?' readonly':'')+'></label>'+
      '<label>Motif<input id="glReason" required maxlength="120"></label>','Confirmer la contrepassation',()=>{
        const reserved=Array.from(d.manual.records.values(),v=>v.piece.toLocaleUpperCase('fr'));
        const ref=Supply.next('CP',reserved);
        Sales.postSupply({op:'glReverse',ref,date:$('glReverseDate').value,data:{source:src.ref,memo:$('glReason').value.trim()}});
        open(d,'ledger',selected);
        tell(ref+' · Contrepassation enregistrée');
      });
  }
  function entry() {
    const names=new Map(d.names);
    if(!names.has('627000'))names.set('627000','Services bancaires et assimilés');
    const parties=new Map(d.rows.filter(r=>r.party).map(r=>[r.party,r.name]));
    const options=m=>[...m].map(([code,label])=>'<option value="'+esc(code)+'">'+esc(label)+'</option>').join('');
    const input=(key,title,more)=>'<label>'+title+'<input data-gl-field="'+key+'" '+more+'></label>';
    const lines=()=>[...$('glInputs').children];
    const get=(line,key)=>line.querySelector('[data-gl-field='+key+']');
    const cents=(line,key)=>scaled(get(line,key).value.trim()||'0',2);
    const val=(line,key)=>get(line,key).value.trim();
    function total(items,key) {
      let n=0n;
      for(const line of items) {
        const v=cents(line,key);
        if(v<0n)return null;
        n+=v;
      }
      return n;
    }
    function update() {
      const debit=total(lines(),'debit'),credit=total(lines(),'credit');
      const valid=debit!==null&&credit!==null;
      $('glDelta').textContent=!valid?'Montant incorrect, deux décimales maximum.':
        'Débit '+monetary(debit)+' · Crédit '+monetary(credit)+' · '+
        (debit===credit&&debit?'Équilibrée':'Écart '+monetary(debit-credit));
      $('glDelta').classList.toggle('glGood',valid&&debit===credit&&debit>0n);
      for(const row of lines())row.querySelector('button').disabled=lines().length<=2;
      $('glAdd').disabled=lines().length>=100;
    }
    function add(account='') {
      const item=document.createElement('div');
      item.className='glInput';
      item.innerHTML=input('account','Compte','list="glNames" inputmode="numeric" maxlength="10" required')+
        input('accountName','Intitulé','maxlength="100" required')+
        input('party','Code tiers','list="glParties" maxlength="32"')+input('name','Nom du tiers','maxlength="100"')+
        input('debit','Débit (€)','inputmode="decimal" placeholder="0,00"')+
        input('credit','Crédit (€)','inputmode="decimal" placeholder="0,00"')+
        '<button type="button" class="mini" aria-label="Retirer la ligne">'+icon('trash')+'</button>';
      $('glInputs').append(item);
      const code=get(item,'account'),party=get(item,'party');
      code.value=account;
      code.oninput=()=>{get(item,'accountName').value=names.get(code.value)||'';};
      code.oninput();
      party.oninput=()=>{get(item,'name').value=parties.get(party.value)||'';};
      item.querySelector('button').onclick=()=>{item.remove();update();};
      item.oninput=update;
      update();
    }
    function save() {
      const journal=$('glKind').value,date=$('glDate').value;
      const data={journal,piece:$('glPiece').value.trim(),pieceDate:$('glPieceDate').value,
        label:$('glLabel').value.trim(),lines:lines().map(line=>({
          account:val(line,'account'),accountName:val(line,'accountName'),
          party:val(line,'party'),name:val(line,'name'),
          debit:String(cents(line,'debit')),credit:String(cents(line,'credit')),
        }))};
      check(date>=d.from&&date<=d.to&&(journal!=='AN'||date===d.from),'Vérifiez la période de saisie.');
      General.checkEntry(data,date);
      for(const r of data.lines) {
        check(!d.names.has(r.account)||d.names.get(r.account)===r.accountName,'Intitulé attendu pour '+r.account+' · '+d.names.get(r.account));
        check(![d.accounts.client,d.accounts.vendor].includes(r.account)||r.party,'Renseignez le tiers du compte '+r.account+'.');
        check(!parties.has(r.party)||parties.get(r.party)===r.name,'Vérifiez le nom du tiers '+r.party+'.');
      }
      const ref=Supply.next(journal);
      Sales.postSupply({op:'glEntry',ref,date,data});
      open(d,'ledger',data.lines[0].account);
      tell(ref+' · Écriture de travail enregistrée');
    }
    dialog('Nouvelle écriture de travail',
      '<div class="glPair"><label>Journal<select id="glKind"><option value="OD">OD · Opérations diverses</option><option value="AN">AN · À-nouveaux</option></select></label>'+
      '<label>Date d’écriture<input type="date" id="glDate" min="'+d.from+'" max="'+d.to+'" required value="'+inPeriod()+'"></label>'+
      '<label>Référence du justificatif<input id="glPiece" required maxlength="80"></label>'+
      '<label>Date du justificatif<input type="date" id="glPieceDate" required value="'+inPeriod()+'"></label></div>'+
      '<label>Libellé<input id="glLabel" required maxlength="160"></label>'+
      '<p id="glHelp"></p><datalist id="glNames">'+options(names)+'</datalist><datalist id="glParties">'+options(parties)+'</datalist>'+
      '<div id="glInputs"></div><div class="hubTools">'+button('glAdd','Ajouter une ligne','plus')+
      button('glEven','Équilibrer la dernière ligne')+button('glFees','Modèle de frais bancaires','bank')+'</div>'+
      '<p id="glDelta" role="status"></p><p>Contrôlez les comptes et la TVA avec le cabinet. La saisie n’affecte ni les règlements ni les stocks.</p>',
      'Enregistrer l’écriture',save);
    const journal=$('glKind'),date=$('glDate');
    journal.onchange=()=>{
      const opening=journal.value==='AN';
      date.readOnly=opening;date.value=opening?d.from:inPeriod();
      $('glPieceDate').value=date.value;
      $('glHelp').textContent=opening?'Reprise des soldes de bilan au premier jour. Évitez les doublons avec les écritures déjà présentes.':
        'Indiquez un seul montant par ligne. Précisez le tiers pour les comptes clients et fournisseurs.';
      $('glFees').hidden=opening;
    };
    journal.onchange();
    $('glAdd').onclick=()=>add();
    $('glFees').onclick=guard(()=>{
      check(lines().length===2&&lines().every(line=>[...line.querySelectorAll('input')].every(i=>!i.value))&&!$('glLabel').value,
        'Le modèle nécessite deux lignes et un libellé vides.');
      $('glLabel').value='Frais bancaires';
      $('glInputs').replaceChildren();add('627000');add(d.accounts.bank);
      $('glHelp').textContent='Saisissez les frais au débit, puis équilibrez la dernière ligne. Vérifiez le justificatif et ventilez la TVA si nécessaire.';
      get(lines()[0],'debit').focus();
    });
    $('glEven').onclick=guard(()=>{
      const items=lines(),last=items.pop();
      const left=total(items,'debit'),right=total(items,'credit');
      check(left!==null&&right!==null&&left!==right,'Vérifiez les montants des premières lignes.');
      check(!val(last,'debit')&&!val(last,'credit'),'Videz les montants de la dernière ligne avant de la compléter.');
      get(last,left>right?'credit':'debit').value=Supply.eur(left>right?left-right:right-left);
      $('glFormError').textContent='';update();
    });
    add();add();
  }
  function handle(k,el) {
    if(k!=='general'&&k!=='generalMonth')return false;
    guard(()=>open(k==='generalMonth'?Practice.period(el.dataset.key):year()))();
    return true;
  }
  return {handle, open};
})();
