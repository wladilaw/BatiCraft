'use strict';
// CAB-004. La session ne contient que des copies de travail et vit dans l'onglet Banque.
const Reconcile = (() => {
  const {check,isDate,sum}=SalesBook;
  const inside = (date,period)=> date>=period.from && date<=period.to;
  const decimal = n=>String(n/100n)+','+String(n%100n).padStart(2,'0');
  function entries(book,period) {
    check(isDate(period.from)&&isDate(period.to)&&period.from<=period.to,'Période de rapprochement invalide.');
    const list=[];
    const invoices=payments=>[...new Set(payments.flatMap(r=>(r?.parts||[]).map(p=>p.invoice)))].join(', ');
    for(const r of book.receipts.values()) {
      if(!inside(r.cashed,period)|| (r.voided && r.cancelDate<=period.to) ||
         ['Avoir','Espèces','Chèque'].includes(r.mode)) continue;
      list.push({ref:r.ref,date:r.cashed,amount:r.amount,name:book.accounts.get(r.party)||r.party,mode:r.mode,invoices:invoices([r])});
    }
    // Une remise constitue un seul crédit bancaire, même pour plusieurs clients.
    for(const r of book.remittances) if(inside(r.date,period)) {
      list.push({ref:r.ref,date:r.date,amount:r.amount,name:r.refs.join(', '),mode:'Remise de chèques',
        invoices:invoices(r.refs.map(ref=>book.receipts.get(ref)))});
    }
    return list.sort((a,b)=>a.date.localeCompare(b.date)||a.ref.localeCompare(b.ref,'fr'));
  }
  function cells(line,sep,no) {
    const row=[];
    let field='',quoted=false,closed=false;
    const finish=()=>{row.push(field.trim());field='';closed=false;};
    for(let i=0;i<line.length;i++){
      const c=line[i];
      if(quoted){
        if(c!=='"')field+=c;
        else if(line[i+1]==='"'){field+='"';i++;}
        else{quoted=false;closed=true;}
      }else if(c===sep)finish();
      else if(c==='"'&&!field&&!closed)quoted=true;
      else{
        check(!closed&&c!=='"', 'Ligne '+no+' · Vérifiez les guillemets.');
        field+=c;
      }
    }
    check(!quoted,'Ligne '+no+' · Une opération doit tenir sur une seule ligne.');
    finish();
    return row;
  }
  function cents(input, no) {
    const str=input.replace(/\s*(€|EUR)$/i,'').replace(/^−/,'-');
    check(/^[+-]?(?:\d{1,16}|\d{1,3}(?:[ \u00a0\u202f]\d{3}){1,5})(?:[,.]\d{1,2})?$/.test(str),
      'Ligne '+no+' · Saisissez un montant en euros avec deux décimales au maximum.');
    const [whole,fraction='']=str.replace(/[-+\s]/g,'').split(/[,.]/);
    const value=BigInt(whole+fraction.padEnd(2,'0'));
    check(value<=9007199254740991n,'Ligne '+no+' · Montant trop élevé.');
    return str[0]==='-'?-value:value;
  }
  const clean = s=>s.toLowerCase().normalize('NFD').replace(/\p{M}/gu,'').replace(/[\s.€()’'_-]/g,'');
  const columns = {
    date:['date','dateoperation','datedoperation','datecomptable','datecomptabilisation','dateecriture','datedecriture'],
    label:['libelle','libelleoperation','libelledoperation','libelledeloperation','description','operation','intitule'],
    amount:['montant','montanteur','montanteneuros','amount'],
    credit:['credit','crediteur','montantcredit'],
    debit:['debit','debiteur','montantdebit'], currency:['devise','currency'],
  };
  function parse(text,period) {
    check(isDate(period.from)&&isDate(period.to)&&period.from<=period.to,'Période de rapprochement invalide.');
    check(typeof text==='string' && text.length<=1000000,'Limitez le relevé à 1 Mo.');
    check(!/[\x00-\x08\x0b\x0c\x0e-\x1f\x7f\ufffd]/.test(text),'Vérifiez l’encodage UTF-8 du relevé.');
    const lines=text.replace(/^\uFEFF/,'').split(/\r\n?|\n/);
    const start=lines.findIndex(l=>l.trim());
    check(start>=0&&lines[start].length<=4096,'Collez les titres de colonnes puis les opérations.');
    const sep=lines[start].includes('\t')?'\t':lines[start].includes(';')?';':',';
    const header=cells(lines[start],sep,start+1), index={};
    check(header.length<=50,'Le relevé dépasse 50 colonnes.');
    header.forEach((v,i)=>{
      const key=Object.keys(columns).find(k=>columns[k].includes(clean(v)));
      if(!key)return;
      check(index[key]===undefined,'Deux colonnes de même type. Précisez les titres.');
      index[key]=i;
    });
    const combined=index.amount!==undefined;
    check(index.date!==undefined&&index.label!==undefined&&
      (combined?index.credit===undefined&&index.debit===undefined:index.credit!==undefined),
      'Titres requis · Date, Libellé et Montant signé ou colonnes Débit et Crédit.');
    let excluded=0, outside=0;
    const rows=[];
    for(let n=start+1;n<lines.length;n++){
      if(!lines[n].trim())continue;
      const no=n+1;
      check(lines[n].length<=4096 && rows.length+excluded+outside<5000,
        'Limite de 5 000 opérations et de 4 096 caractères par ligne.');
      const vals=cells(lines[n],sep,no);
      check(vals.length===header.length,'Ligne '+no+' · Vérifiez le nombre de colonnes et le séparateur.');
      const get=k=>vals[index[k]]||'';
      const date=get('date').replace(/^(\d\d)\/(\d\d)\/(\d{4})$/,'$3-$2-$1');
      check(isDate(date),'Ligne '+no+' · Date invalide. Utilisez JJ/MM/AAAA ou AAAA-MM-JJ.');
      const label=get('label');
      check(label&&label.length<=300,'Ligne '+no+' · Libellé requis, limité à 300 caractères.');
      check(!get('currency')||/^(EUR|€)$/i.test(get('currency')),'Ligne '+no+' · Utilisez un relevé en euros.');
      let amount;
      if(combined)amount=cents(get('amount'),no);
      else {
        const debit=cents(get('debit')||'0',no), credit=cents(get('credit')||'0',no);
        check((get('credit')||get('debit'))&&credit>=0n&&!(credit&&debit),
          'Ligne '+no+' · Vérifiez le débit et le crédit.');
        amount=credit;
      }
      if(!inside(date,period)){outside++;continue;}
      if(amount<=0n){excluded++;continue;}
      rows.push({no,date,label,amount});
    }
    check(rows.length,'Aucun crédit positif sur la période. Vérifiez le mois et les dates du relevé.');
    return {rows,excluded,outside};
  }
  function session(list,statement) {
    const {rows}=statement;
    const payments=new Map(list.map(r=>[r.ref,r]));
    const lines=new Map(rows.map(r=>[r.no,r]));
    const matches=new Map(), reserved=new Set();
    const counts=new Map(), candidates=new Map();
    const key=r=>r.date+'/'+r.amount;
    for(const line of rows)counts.set(key(line),(counts.get(key(line))||0)+1);
    for(const r of list){
      if(!candidates.has(r.amount))candidates.set(r.amount,[]);
      candidates.get(r.amount).push(r);
    }
    const available=line=>(candidates.get(line.amount)||[]).filter(r=>!reserved.has(r.ref));
    function suggest(line) {
      if(matches.has(line.no)||counts.get(key(line))!==1)return '';
      const exact=(candidates.get(line.amount)||[]).filter(r=>line.date===r.date);
      return exact.length===1&&!reserved.has(exact[0].ref)?exact[0].ref:'';
    }
    function confirm(no,ref) {
      const row=lines.get(no), receipt=payments.get(ref);
      check(row&&receipt&&receipt.amount===row.amount,'Choisissez un encaissement du même montant.');
      check(!matches.has(no)&&!reserved.has(ref),'Cette ligne ou cet encaissement est déjà rapproché.');
      matches.set(no,receipt);
      reserved.add(ref);
    }
    function undo(no) {
      const receipt=matches.get(no);
      check(receipt,'Sélectionnez un rapprochement validé.');
      matches.delete(no);
      reserved.delete(receipt.ref);
    }
    const unmatched=()=>list.filter(r=>!reserved.has(r.ref));
    const total=sum(rows,r=>r.amount),expected=sum(list,r=>r.amount);
    const stats=()=>({total,expected,matched:sum([...matches.values()],r=>r.amount),count:matches.size});
    const lookup=no=>matches.get(no);
    return {rows,unmatched,available,suggest,confirm,undo,lookup,stats};
  }
  function quote(s) {
    const value=String(s).replace(/[\x00-\x1f\x7f]/g,' ').replace(/\p{Cf}/gu,'').trim();
    return '"'+(/^[=+@'\-]/.test(value)?"'":'')+value.replace(/"/g,'""')+'"';
  }
  function csv(batch) {
    const lines=['statut;ligne;date_banque;libelle;credit_eur;piece;date_livre;tiers_ou_cheques;mode;encaissement_eur;pieces_clients'];
    function add(row,r){
      lines.push([!row?'Livre sans crédit':r?'Rapproché':'Crédit sans pièce',row?.no||'',row?.date||'',
        quote(row?.label||''),row?decimal(row.amount):'',quote(r?.ref||''),r?.date||'',quote(r?.name||''),
        quote(r?.mode||''),r?decimal(r.amount):'',quote(r?.invoices||'')].join(';'));
    }
    for(const row of batch.rows)add(row,batch.lookup(row.no));
    for(const r of batch.unmatched())add(null,r);
    return '\ufeff'+lines.join('\r\n')+'\r\n';
  }
  function mount(root,book,period) {
    const list=entries(book,period);
    const get=id=>root.querySelector('#rc'+id);
    const size=12;
    let batch=null,page=0;
    const button=(id,label,pic,primary=false)=>'<button type="button" class="btn'+(primary?' primary':'')+'" id="rc'+id+'">'+(pic?icon(pic):'')+label+'</button>';
    root.innerHTML=`
      <section class="hubCard rcSection">
        <div class="hubCardHead"><div><h3>Rapprocher les encaissements</h3>
          <p class="hubNote">${list.length} opération(s) à contrôler · ${monetary(sum(list,r=>r.amount))} du ${dateText(period.from)} au ${dateText(period.to)}</p></div>
          <div class="hubTools" id="rcTools">${button('Sample','Charger un exemple','file')}${button('Open','Ouvrir un CSV','upload')}</div>
        </div>
        <div class="rcBody">
          <p class="rcInfo"><strong>Session temporaire.</strong> Le pointage ne modifie aucun règlement. Exportez votre contrôle avant de quitter cet onglet ou de changer de mois. Le relevé reste sur cet appareil. Utilisez des données fictives.</p>
          <div id="rcImport">
            <label for="rcInput">Coller un relevé en euros</label>
            <textarea id="rcInput" rows="5" spellcheck="false" autocomplete="off" placeholder="Date;Libellé;Montant&#10;${dateText(period.from)};Virement client;1250,00"></textarea>
            <input id="rcFile" type="file" accept=".csv,.tsv,.txt,text/csv" hidden>
            <div class="rcLine"><p class="hubNote">CSV UTF-8 ou tableau copié · 1 Mo, 5 000 opérations maximum. Utilisez un montant signé ou des colonnes Débit et Crédit.</p>
            ${button('Run','Comparer au livre','search',true)}</div>
          </div>
          <div id="rcResults" hidden>
            <dl class="rcFigures" id="rcStats"></dl>
            <div id="rcMeta" class="hubNote"></div>
            <div id="rcList"></div>
            <div class="rcLine" id="rcPages">${button('Previous','Précédent')}<span id="rcIndex"></span>${button('Next','Suivant')}</div>
            <details><summary id="rcMissing"></summary><div id="rcPending"></div></details>
            <p class="hubNote">Le CSV contient les libellés, les noms et les références en clair. Les opérations écartées du relevé restent hors export.</p>
            <div class="hubTools">${button('Reset','Nouveau relevé')}${button('Export','Exporter le contrôle CSV','download',true)}</div>
            <div id="rcConfirm" hidden><div class="hubTools">Effacer ce pointage temporaire ? ${button('Keep','Conserver')}${button('Clear','Effacer le pointage')}</div></div>
          </div>
          <p id="rcError" role="alert"></p>
          <p id="rcStatus" role="status"></p>
        </div>
      </section>
      <details class="hubCard rcRules"><summary>Quelles opérations sont comparées ?</summary>
      <p>Les crédits positifs sont comparés aux règlements clients encaissés sur la période. Les chèques sont regroupés par remise à sa date. Espèces, avoirs, chèques sans remise, règlements annulés à la fin de période et paiements fournisseurs HT sont exclus.</p>
      <p>Une date et un montant identiques sur une seule ligne de chaque côté donnent une suggestion. Vérifiez le libellé et le tiers avant de valider. Un décalage de date sur la même période peut être pointé manuellement à montant égal. Les frais, montants partiels et virements groupés restent à vérifier.</p></details>`;
    function report(message,error=false){
      get('Status').textContent=error?'':message;
      get('Error').textContent=error?message:'';
    }
    const label=r=>[r.ref,r.name.length>64?r.name.slice(0,63)+'…':r.name,r.mode,dateText(r.date),
      r.invoices.length>72?r.invoices.slice(0,71)+'…':r.invoices].filter(Boolean).join(' · ');
    function row(line) {
      const current=batch.lookup(line.no), choices=current?[]:batch.available(line);
      const suggestion=batch.suggest(line);
      const prompt=suggestion?'Suggestion à confirmer':choices.length?'Choisir le règlement':'Sans correspondance';
      const options=choices.map(r=>'<option value="'+esc(r.ref)+'"'+(suggestion===r.ref?' selected':'')+'>'+esc(label(r))+'</option>').join('');
      const control=current?'<b>Rapproché</b><span>'+esc(label(current))+'</span>':
       '<span>'+prompt+'</span>'+(choices.length?'<select aria-label="Règlement de la ligne '+line.no+'"><option value="">Sélectionner…</option>'+options+'</select>':'');
      const action=current?'<button type="button" class="btn" data-rc="undo">Annuler</button>':
        choices.length?'<button type="button" class="btn" data-rc="match"'+(suggestion?'':' disabled')+'>Valider</button>':'';
      return '<div class="rcEntry" data-line="'+line.no+'"><div><small>Ligne '+line.no+' · '+dateText(line.date)+'</small><strong>'+esc(line.label)+'</strong></div><strong>'+monetary(line.amount)+'</strong><div>'+control+'</div><div>'+action+'</div></div>';
    }
    function render() {
      const {total,expected,matched,count}=batch.stats();
      const figure=(title,n)=>'<div><dt>'+title+'</dt><dd>'+monetary(n)+'</dd></div>';
      get('Stats').innerHTML=figure('Crédits du relevé',total)+figure('Écart relevé − livre',total-expected)+
        figure('Rapprochés · '+count+' / '+batch.rows.length,matched)+figure('Crédits à vérifier',total-matched)+figure('Livre à vérifier',expected-matched);
      const first=page*size;
      get('List').innerHTML=batch.rows.slice(first,first+size).map(row).join('');
      get('Previous').disabled=!page;
      get('Next').disabled=first+size>=batch.rows.length;
      get('Index').textContent='Page '+(page+1)+' sur '+Math.ceil(batch.rows.length/size);
      get('Pages').hidden=batch.rows.length<=size;
      const left=batch.unmatched();
      get('Missing').textContent=left.length+' encaissement(s) du livre sans rapprochement';
      get('Pending').innerHTML=left.map(r=>'<p class="rcLine"><span>'+esc(label(r))+'</span><strong>'+monetary(r.amount)+'</strong></p>').join('');
    }
    function reset(){
      batch=null;
      get('Input').value='';
      get('List').innerHTML=get('Pending').innerHTML=get('Stats').innerHTML='';
      get('Results').hidden=get('Confirm').hidden=true;
      get('Import').hidden=get('Tools').hidden=false;
      get('Input').focus();
    }
    const input=get('Input');
    get('File').onchange=async e=>{
      const file=e.target.files[0];
      if(!file)return;
      e.target.value='';
      input.value='';
      report('Lecture du relevé…');
      get('Open').disabled=get('Sample').disabled=get('Run').disabled=input.disabled=true;
      try{
        check(file.size<=1000000,'Limitez le relevé à 1 Mo.');
        const contents=new TextDecoder('utf-8',{fatal:true}).decode(await file.arrayBuffer());
        if(input!==get('Input'))return;
        input.value=contents;
        report('Fichier chargé. Vérifiez les colonnes avant de le comparer au livre.');
      }catch(error){if(input===get('Input'))report('Lecture impossible. Vérifiez la taille et l’encodage UTF-8 du fichier.',true);}
      finally{if(input===get('Input'))get('Open').disabled=get('Sample').disabled=get('Run').disabled=input.disabled=false;}
    };
    get('List').onchange=e=>{
      if(e.target.matches('select'))e.target.closest('.rcEntry').querySelector('button').disabled=!e.target.value;
    };
    root.onclick=e=>{
      const b=e.target.closest('button');
      if(!b||b.disabled)return;
      report('');
      try{
        if(b.dataset.rc){
          const line=b.closest('.rcEntry'),no=Number(line.dataset.line);
          if(b.dataset.rc==='undo')batch.undo(no);
          else batch.confirm(no,line.querySelector('select').value);
          render();
          report('Ligne '+no+(b.dataset.rc==='undo'?' · Pointage annulé.':' · Pointage validé.'));
          get('List').querySelector('[data-line="'+no+'"] button')?.focus({preventScroll:true});
          return;
        }
        switch(b.id){
          case 'rcSample':
            get('Input').value=['Date;Libellé;Montant',...list.slice(0,4).map(r=>dateText(r.date)+';Exemple '+r.ref+';'+decimal(r.amount)),dateText(period.from)+';Crédit à identifier;37,42',dateText(period.from)+';Frais de tenue de compte;-5,00'].join('\n');
            report('Exemple fictif basé sur les premiers montants de la période.');
            break;
          case 'rcOpen':get('File').click();break;
          case 'rcRun':{
            const statement=parse(get('Input').value,period);
            batch=session(list,statement);
            page=0;
            get('Meta').textContent='Hors période · '+statement.outside+'   /   Débits ou lignes à zéro · '+statement.excluded;
            render();
            get('Input').value='';
            get('Import').hidden=get('Tools').hidden=true;
            get('Results').hidden=false;
            break;
          }
          case 'rcReset':get('Confirm').hidden=false;break;
          case 'rcClear':reset();break;
          case 'rcKeep':get('Confirm').hidden=true;break;
          case 'rcPrevious':case 'rcNext':
            page+=b.id==='rcNext'?1:-1;render();get('List').scrollIntoView({block:'start'});break;
          case 'rcExport':{
            const link=document.createElement('a');
            link.href=URL.createObjectURL(new Blob([csv(batch)],{type:'text/csv;charset=utf-8'}));
            link.download='BatiCraft-Pointage-'+period.from+'-'+period.to+'.csv';
            link.click();
            setTimeout(()=>URL.revokeObjectURL(link.href),30000);
            break;
          }
        }
      }catch(error){report(error.message,true);}
    };
  }
  return {entries,parse,session,csv,mount};
})();
