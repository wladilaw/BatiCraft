'use strict';
// FIN-004 · Revue de fin d’exercice. L’état « terminée » porte uniquement
// sur le dossier de travail. Aucune validation fiscale ni clôture irréversible.
const Closing = (() => {
  const {check,isDate,sum}=SalesBook;
  const tasks={
    docs:'Factures et justificatifs',
    bank:'Banque, caisse et tiers',
    stock:'Inventaire et travaux en cours',
    assets:'Immobilisations et dotations',
    vat:'Contrôle de TVA',
    books:'Balance et résultat',
  };
  const clean=(v,n)=>typeof v==='string'&&v.trim()===v&&v.length<=n&&!/[\x00-\x1f\x7f]/.test(v);
  const fields=(v,keys)=>v&&typeof v==='object'&&!Array.isArray(v)&&
    Object.keys(v).length===keys.length&&keys.every(k=>Object.hasOwn(v,k));
  const create=()=>({periods:new Map(),refs:new Set()});
  function period(from) {
    check(isDate(from)&&from.endsWith('-01')&&Number(from.slice(0,4))<9999,
      'Indiquez le premier jour du mois qui ouvre l’exercice.');
    const end=new Date(from+'T00:00:00Z');
    end.setUTCFullYear(end.getUTCFullYear()+1);
    end.setUTCDate(0);
    return {from,to:end.toISOString().slice(0,10)};
  }
  function apply(state,e) {
    const x=e.data;
    const review=e.op==='clReview',finish=e.op==='clFinish',count=e.op==='clCount';
    const keys=count?['from','code','site','theory','actual','memo']:review?['from','stamp','task','done','memo']:finish?
      ['from','stamp','memo']:['from','source','memo'];
    check((count||review||finish||e.op==='clReopen')&&fields(x,keys)&&clean(x.memo,240)&&
      isDate(e.date)&&typeof e.ref==='string'&&/^[A-Z0-9][A-Z0-9._-]{0,31}$/.test(e.ref)&&!state.refs.has(e.ref),
      'Événement de revue invalide.');
    const {from,to}=period(x.from);
    const p=state.periods.get(from)||{history:[],checks:new Map(),counts:new Map(),finish:null};
    check(!p.history.length||e.date>=p.history.at(-1).date,'Date antérieure à la dernière étape de revue.');
    if(count) {
      check(!p.finish,'Rouvrez la revue avant de modifier le comptage.');
      const valid=n=>typeof n==='string'&&/^(0|[1-9]\d{0,11})$/.test(n);
      check(clean(x.code,32)&&x.code&&clean(x.site,140)&&x.site&&valid(x.actual)&&valid(x.theory),
        'Vérifiez l’article, l’emplacement et les quantités du comptage.');
      check(x.actual===x.theory||x.memo,'Expliquez l’écart entre le comptage et le stock théorique.');
      p.counts.set(JSON.stringify([x.code,x.site]),e);
    } else if(review||finish) {
      check(!p.finish,'Rouvrez la revue avant de la modifier.');
      check(typeof x.stamp==='string'&&/^[a-f0-9]{64}$/.test(x.stamp),'Version du dossier invalide.');
      if(review) {
        check(typeof x.task==='string'&&Object.hasOwn(tasks,x.task)&&typeof x.done==='boolean',
          'Contrôle d’exercice inconnu.');
        p.checks.set(x.task,e);
      } else {
        check(e.date>=to&&x.memo,'Attendez la fin de la période et précisez votre conclusion.');
        check(Object.keys(tasks).every(k=>{
          const item=p.checks.get(k);
          return item?.data.done&&item.data.stamp===x.stamp;
        }),'Reprenez les contrôles sur la version actuelle.');
        for(const [start,other] of state.periods)
          check(!other.finish||from>period(start).to||to<start,'Une autre revue terminée couvre déjà une partie de cet exercice.');
        p.finish=e;
      }
    } else {
      check(p.finish&&p.finish.ref===x.source&&x.memo&&e.date>=p.finish.date,
        'Précisez le motif et la revue à rouvrir.');
      p.finish=null;
      p.checks.clear();
    }
    p.history.push(e);
    state.periods.set(from,p);
    state.refs.add(e.ref);
  }

  // Contrôle de fraîcheur hors ligne. Cette empreinte ne signe aucune pièce.
  async function version(value) {
    check(globalThis.crypto?.subtle,'Le navigateur ne permet pas la vérification locale. Ouvrez le fichier dans Chrome.');
    const bytes=new TextEncoder().encode(JSON.stringify(value,(_k,v)=>typeof v==='bigint'?String(v):v));
    const hash=await crypto.subtle.digest('SHA-256',bytes);
    return Array.from(new Uint8Array(hash),n=>n.toString(16).padStart(2,'0')).join('');
  }

  function documents(d,book,supply) {
    const list=[];
    for(const [side,papers] of [['sale',book.papers],['buy',supply.bills]]) {
      for(const inv of papers.values()) {
        if(inv.date<d.from||inv.date>d.to)continue;
        const review=supply.cabinet.reviews.get(side+'-'+inv.ref);
        list.push({ref:inv.ref,date:inv.date,side,state:review?.state||'todo',review:review?.ref||'',
          tax:review?.tax??'',amount:inv.gross??inv.amount,proof:review?.file?.name||'',note:review?.memo||''});
      }
    }
    return list.sort((a,b)=>a.date.localeCompare(b.date)||a.ref.localeCompare(b.ref));
  }

  // Les quantités et valeurs proviennent des mouvements rejoués, sans recopier
  // le stock actuel à une date passée. Un ordre incohérent doit rester visible.
  function inventory(supply,to) {
    const balances=new Map(),warnings=new Set(),crossed=new Set();
    for(const m of supply.moves) {
      const key=m.code+'/'+m.site;
      if(m.date>to) { crossed.add(key);continue; }
      if(crossed.has(key)) warnings.add('Mouvement antidaté sur '+m.code+'. Contrôlez sa valeur à la date retenue.');
      const item=supply.items.get(m.code);
      if(!balances.has(key))balances.set(key,{code:m.code,label:item?.name||m.code,site:m.site||'Dépôt',
        unit:item?.unit||'',qty:0n,value:0n});
      const p=balances.get(key);
      p.qty+=m.delta;
      p.value+=m.delta>0n?m.amount:-m.amount;
      if(p.qty<0n||p.value<0n)warnings.add('Quantité ou valeur négative sur '+p.code+' à vérifier.');
    }
    const originals=new Map(supply.log.filter(e=>e.date<=to).map(e=>[e.ref,e]));
    for(const e of supply.log)
      if(e.op==='void'&&e.date>to&&originals.has(e.source)&&originals.get(e.source).op!=='freight')
        warnings.add('Annulation postérieure de '+e.source+'. Vérifiez l’inventaire historique avec le mouvement initial.');
    const counts=new Map();
    for(const [from,p] of supply.closing?.periods||[]){
      if(period(from).to===to)for(const [k,e] of p.counts)counts.set(k,e);
    }
    // Une annulation ou une sortie ultérieure peut faire disparaître la ligne
    // théorique. Conserver alors le constat physique pour pouvoir le revoir.
    for(const {data:{site,code}} of counts.values()){
      const k=code+'/'+(site==='Dépôt'?'':site),item=supply.items.get(code);
      if(!balances.has(k))balances.set(k,{code,label:item?.name||code,site,unit:item?.unit||'',qty:0n,value:0n});
    }
    const rows=[];
    let checked=0,differences=0;
    for(const r of balances.values()){
      const count=counts.get(JSON.stringify([r.code,r.site]))||null;
      if(!r.qty&&!r.value&&!count)continue;
      const stale=!!count&&count.data.theory!==String(r.qty);
      const delta=count?BigInt(count.data.actual)-r.qty:null;
      if(stale)warnings.add('Nouveau comptage à confirmer pour '+r.code+' · '+r.site+'. Le stock théorique a changé.');
      if(count&&!stale){checked++;if(delta)differences++;}
      rows.push({...r,count,stale,delta});
    }
    return {rows,checked,differences,value:sum(rows,r=>r.value),issues:[...warnings]};
  }
  function existingOpening(d,plan) {
    return [...d.manual.records.values()].filter(e=>e.journal==='AN'&&e.date===plan.date&&
      !e.source&&!d.manual.reversed.has(e.ref));
  }
  async function build(book,supply,from,today) {
    check(isDate(today),'Date de revue invalide.');
    period(from);
    // Recalculer les exercices contigus déjà revus, du plus ancien au plus récent.
    // Les soldes d’un premier dossier peuvent être saisis manuellement.
    const chain=[from];
    for(let year=Number(from.slice(0,4))-1;year>=1000;year--){
      const start=year+from.slice(4);
      const older=supply.closing.periods.get(start);
      if(!older?.history.some(e=>e.op==='clFinish'))break;
      chain.push(start);
    }
    let prior=null;
    for(const start of chain.reverse())prior=await buildYear(book,supply,start,today,prior);
    return prior;
  }

  function coherence(d,prior) {
    const actual=d.rows.filter(r=>r.journal==='AN');
    if(!prior)return actual.some(r=>r.pieceRef.startsWith('REPRISE-'+d.from))?
      ['La revue d’origine des à-nouveaux est introuvable. Vérifiez le dossier de l’exercice précédent.']:[];
    const problems=[];
    if(!prior.finish||prior.stale)problems.push('Reprenez la revue de l’exercice précédent avant de valider les soldes d’ouverture.');
    const balances=new Map();
    function add(r,sign){
      const k=r.account+'/'+(r.party||'');
      balances.set(k,(balances.get(k)||0n)+sign*(r.debit-r.credit));
    }
    for(const r of prior.plan.lines)add(r,1n);
    for(const r of actual)add(r,-1n);
    if([...balances.values()].some(n=>n!==0n))
      problems.push('Les à-nouveaux diffèrent des soldes de l’exercice précédent. Vérifiez la reprise par compte et par tiers.');
    return problems;
  }

  async function buildYear(book,supply,from,today,prior) {
    const range=period(from);
    const d=General.build(book,supply,range);
    const statements=Statements.build(d),vat=VatControl.build(d,book,supply);
    statements.issues=[...new Map(statements.issues.map(x=>[JSON.stringify([x.ref,x.reason]),x])).values()];
    const assets=Assets.build(d,supply),stock=inventory(supply,d.to);
    const docs=documents(d,book,supply),unfinished=docs.filter(x=>x.state!=='ready');
    const unmatched=d.rows.filter(r=>[d.accounts.client,d.accounts.vendor].includes(r.account)&&!r.letter);
    const plan=Carry.build(d);
    const previous=supply.closing.periods.get(from);
    const history=previous?.history||[],finish=previous?.finish;
    const continuity=coherence(d,prior);
    const stamp=await version([range,continuity,prior?.stamp,prior?.finish?.ref,d.company,d.accounts,d.rows,d.issues,docs,stock,
      docs.map(x=>supply.cabinet.reviews.get(x.side+'-'+x.ref)?.file?.data||''),
      supply.log.filter(e=>['assetNew','assetRetire'].includes(e.op)&&e.date<=d.to),
      assets.expected,assets.posted,assets.issues,vat.lines,vat.issues]);
    const steps=Object.entries(tasks).map(([key,title])=>{
      const item=previous?.checks.get(key);
      const old=!!item&&item.data.stamp!==stamp;
      return {key,title,done:!!item?.data.done&&!old,old,memo:item?.data.memo||'',date:item?.date||''};
    });
    const checked=steps.filter(s=>s.done).length;
    const blockers=[...continuity];
    for(const entry of Cutoff.history(d)){
      if(entry.date>=d.from&&entry.date<d.to&&entry.end>d.to)
        blockers.push('La régularisation '+entry.ref+' vise une autre date de clôture. Vérifiez la période et le montant à reporter avec le cabinet.');
    }
    if(!d.rows.length)blockers.push('Aucune écriture sur cette période.');
    if(d.to>today)blockers.push('Exercice en cours jusqu’au '+d.to.split('-').reverse().join('/')+'.');
    if(unfinished.length)blockers.push(unfinished.length+(unfinished.length===1?' pièce reste':' pièces restent')+' à préparer dans le dossier cabinet.');
    if(statements.issues.length)blockers.push(statements.issues.length+(statements.issues.length===1?' anomalie':' anomalies')+' dans le grand livre ou les états.');
    if(vat.missing||vat.saleGap||vat.buyGap)blockers.push('TVA à compléter ou à rapprocher avec les comptes.');
    if(assets.pending||assets.issues.some(x=>x.blocking!==false))blockers.push('Vérifiez les biens et les dotations restant à justifier.');
    if(stock.issues.length)blockers.push('Contrôlez les dates et valeurs des mouvements de stock.');
    for(const [start,p] of supply.closing.periods)
      if(start!==from&&p.finish&&from<=period(start).to&&d.to>=start)
        blockers.push('Une autre revue terminée recouvre cet exercice.');
    const stale=!!finish&&(finish.data.stamp!==stamp||blockers.length>0);
    const openings=existingOpening(d,plan);
    const generated=openings.find(e=>e.piece==='REPRISE-'+plan.date||e.piece.startsWith('REPRISE-'+plan.date+'-'));
    const carryIssues=[...plan.issues];
    if(!finish||stale||blockers.length)carryIssues.push('Terminez la revue sur des données à jour avant la reprise.');
    if(openings.length)carryIssues.push('À-nouveaux déjà présents à l’ouverture · '+openings.map(e=>e.ref).join(', ')+'.');
    if(plan.date>today)carryIssues.push('La date d’ouverture du nouvel exercice n’est pas encore atteinte.');
    const state=stale?'À reprendre':finish?'Revue terminée':history.length?'Revue en cours':'À préparer';
    return {d,statements,vat,assets,stock,docs,unfinished,unmatched,plan,history,finish,stamp,stale,steps,
      checked,blockers,carryIssues,openings,generated,state};
  }

  function finishData(c,memo) {
    check(!c.finish&&c.checked===c.steps.length,'Vérifiez les six étapes sur le dossier actuel.');
    check(!c.blockers.length,c.blockers[0]);
    return {from:c.d.from,stamp:c.stamp,memo};
  }
  function openingData(c) {
    check(c.finish&&!c.stale&&!c.carryIssues.length,c.carryIssues[0]||'Revue à terminer.');
    return Carry.entries(c.d,c.plan)[0];
  }

  const countCsv=c=>CabPack.csv([['Au','Lieu','Code','Article','Unité','Quantité théorique','Valeur HT EUR','Quantité comptée',
      'Écart quantité','Contrôle','Saisi le','Note'],
    ...c.stock.rows.map(r=>[c.d.to,r.site,r.code,r.label,r.unit,Supply.qty(r.qty),r.value,
      r.count?Supply.qty(r.count.data.actual):'',r.count&&!r.stale?Supply.qty(r.delta):'',
      !r.count?'À compter':r.stale?'À reprendre':r.delta?'Écart expliqué':'Concordant',r.count?.date,r.count?.data.memo]),
    ...c.stock.issues.map(note=>[c.d.to,'À vérifier','',note,'','','','','','','',''])]);
  function archive(c,supply) {
    const {d,plan,vat,statements}=c;
    const csv=CabPack.csv;
    const report=['BatiCraft · Préparation de fin d’exercice',d.company,d.from+' / '+d.to,c.state,
      'Les données sont issues du dossier local à la date de préparation du lot.',
      'Ouvrir en premier Controles.csv et Reserves.csv. Les états et la reprise avant affectation sont provisoires.',
      'Inventaire théorique à vérifier par comptage, sans écritures automatiques de variation.',
      'Aucun FEC officiel, aucune validation définitive, aucune déclaration de TVA.',
      'Les noms, références, dates bancaires et notes sont inclus. Aucune pièce jointe ni fichier de relevé.'].join('\r\n');
    return CabPack.zip([
      ['Lire-moi.txt',report],
      ['Controles.csv',csv([['Du','Au','Contrôle','État','Date','Commentaire'],
        ...c.steps.map(s=>[d.from,d.to,s.title,s.old?'À revoir':s.done?'Vérifié':'À faire',s.date,s.memo])])],
      ['Reserves.csv',csv([['Rubrique','Référence','Point à examiner'],
        ...c.blockers.map(v=>['Revue','',v]),...c.carryIssues.map(v=>['Ouverture','',v]),
        ...c.unfinished.map(x=>['Pièce',x.ref,Practice.states[x.state]]),
        ...statements.issues.map(x=>['Comptes',x.ref,x.reason]),...vat.issues.map(x=>['TVA',x.ref,x.reason]),
        ...c.assets.issues.map(x=>['Immobilisations',x.ref,x.reason]),...c.stock.issues.map(x=>['Inventaire','',x])])],
      ['Historique.csv',csv([['Date','Référence','Action','Contrôle','Note'],
        ...c.history.map(e=>[e.date,e.ref,e.op==='clFinish'?'Revue terminée':e.op==='clReopen'?'Réouverture':
          e.op==='clCount'?'Comptage':e.data.done?'Contrôle effectué':'Contrôle à reprendre',
          e.op==='clCount'?e.data.code+' · '+e.data.site+' · '+Supply.qty(e.data.actual)+' sur '+Supply.qty(e.data.theory):tasks[e.data.task]||'',e.data.memo])])],
      ['Inventaire.csv',countCsv(c)],
      ['Grand-livre.csv',General.ledgerCsv(d.rows)],['Balance.csv',General.trialCsv(d)],
      ['Etats.csv',Statements.csv(d)],['TVA.csv',VatControl.csv(d,vat)],
      ['Immobilisations.csv',Assets.csv(d,supply)],['Reprise.csv',Carry.csv(d,plan)],
    ]);
  }
  return {create,apply,period,build,version,tasks,inventory,documents,finishData,openingData,countCsv,archive};
})();
