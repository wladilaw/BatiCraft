'use strict';
// FIN-001 / FIN-002 · Immobilisations corporelles simples et OD de travail.
// PCG 2026, art. 214-11 à 214-13. Le prorata mensuel ci-dessous est une
// convention de simulation. Aucun achat ni résultat de sortie n’est généré.
const Assets = (() => {
  const {check, isDate, sum} = SalesBook;
  const types = Object.freeze({
    '215400': 'Matériel industriel', '215500': 'Outillage industriel',
    '218200': 'Matériel de transport', '218300': 'Bureau et informatique', '218400': 'Mobilier',
  });
  const charge = '681120';
  const correction = code => '28' + code.slice(1, 5);
  const marker = 'BC-AM/';
  const shape = (x, fields) => !!x && typeof x === 'object' && !Array.isArray(x) &&
    Object.keys(x).length === fields.length && fields.every(k => Object.hasOwn(x, k));
  const code = v => typeof v === 'string' && /^[A-Z0-9][A-Z0-9._-]{0,31}$/.test(v);
  const text = (v, size) => typeof v === 'string' && v.trim() === v && v.length && v.length <= size &&
    !/[\u0000-\u001f\u007f]/.test(v);
  const cents = v => typeof v === 'string' && /^(0|[1-9]\d{0,15})$/.test(v) && BigInt(v) <= 9007199254740991n;
  const key = value => value.toLocaleUpperCase('fr');
  const earlier = (a,b) => a < b ? a : b;
  const later = (a,b) => a > b ? a : b;
  const dateAt = ms => new Date(ms).toISOString().slice(0,10);
  const previous = date => dateAt(Date.parse(date) - 86400000);
  const next = date => dateAt(Date.parse(date) + 86400000);
  const days = (a,b) => BigInt((Date.parse(b) - Date.parse(a)) / 86400000);

  function anniversary(service, months) {
    const [y,m,day] = service.split('-').map(Number);
    const limit = new Date(Date.UTC(y,m + months,0)).getUTCDate();
    const result = dateAt(Date.UTC(y,m - 1 + months,Math.min(day,limit)));
    check(isDate(result), 'Terme du plan hors limites.');
    return result;
  }

  // Cumul à la date exclusive. Toujours repartir du jour de mise en service
  // pour éviter de décaler les 29, 30 et 31 après un mois plus court.
  function accrued(a, until) {
    if (until <= a.service) return 0n;
    if (until >= a.end) return a.base;
    const index = d => Number(d.slice(0,4)) * 12 + Number(d.slice(5,7));
    let months = index(until) - index(a.service);
    if (anniversary(a.service,months) > until) months--;
    const start = anniversary(a.service,months), stop = anniversary(a.service,months+1);
    const span = days(start,stop), denom = BigInt(a.months) * span;
    const numerator = a.base * (BigInt(months) * span + days(start,until));
    return (numerator + denom / 2n) / denom;
  }
  const dotation = (a,from,to) => from > to ? 0n :
    (to >= a.end ? a.base : accrued(a,next(to))) - accrued(a,from);

  function create() {
    return {records:new Map(), retired:new Map(), inventories:new Set(), postings:new Map()};
  }
  function apply(state,e,manual) {
    check(code(e.ref) && isDate(e.date), 'Référence ou date d’immobilisation incorrecte.');
    const x = e.data;
    if (e.op === 'assetRetire') {
      check(shape(x,['source','reason']) && code(x.source) && text(x.reason,140),
        'Indiquez le bien et le motif de sa sortie.');
      const a = state.records.get(x.source);
      check(a && !state.retired.has(x.source) && e.date >= a.date,
        'Bien introuvable, déjà sorti ou date antérieure à l’acquisition.');
      for (const p of state.postings.get(x.source)) {
        check(p.to < e.date || manual?.reversed.has(p.ref),
          'Une dotation couvre la date de sortie ou une date ultérieure. Contrepassez-la dans le grand livre.');
      }
      state.retired.set(x.source,{ref:e.ref,date:e.date,reason:x.reason});
      return;
    }
    check(e.op === 'assetNew' && !state.records.has(e.ref) &&
      shape(x,['inventory','label','piece','service','account','cost','residual','months']),
      'Fiche d’immobilisation incorrecte.');
    check(text(x.inventory,40) && text(x.label,90) && text(x.piece,80),
      'Renseignez le numéro d’inventaire, la désignation et la référence de la pièce.');
    check(!state.inventories.has(key(x.inventory)), 'Ce numéro d’inventaire existe déjà, même si le bien est sorti.');
    check(typeof x.account === 'string' && Object.hasOwn(types,x.account), 'Choisissez une catégorie de bien.');
    check(isDate(x.service) && x.service >= e.date, 'La mise en service doit suivre ou coïncider avec l’acquisition.');
    check(cents(x.cost) && cents(x.residual) && BigInt(x.cost) > BigInt(x.residual),
      'La valeur d’entrée doit dépasser la valeur résiduelle. Saisissez des montants positifs ou nuls au centime.');
    check(Number.isInteger(x.months) && x.months >= 1 && x.months <= 600,
      'Indiquez une durée de 1 à 600 mois entiers.');
    const cost = BigInt(x.cost), residual = BigInt(x.residual);
    const a = {...x,ref:e.ref,date:e.date,cost,residual,base:cost-residual,
      end:anniversary(x.service,x.months),contra:correction(x.account)};
    state.records.set(e.ref,a);
    state.inventories.add(key(x.inventory));
    state.postings.set(e.ref,[]);
  }

  // L’identifiant de la pièce générée relie le journal aux dates du plan.
  // Une contrepassation reste une ligne du journal. Elle libère le segment
  // seulement à compter de sa propre date.
  function checkPosting(state,manual,e) {
    const entry = e.data;
    if (!key(entry.piece).startsWith(marker)) return;
    const [,ref,from,to,n] = entry.piece.split('/');
    const a = state.records.get(ref);
    check(entry.journal === 'OD' && a && /^[1-9]\d{0,5}$/.test(n) &&
      entry.piece === marker+[ref,from,to,n].join('/'), 'Référence réservée aux dotations du registre.');
    const stop = state.retired.get(ref)?.date || a.end;
    check(isDate(from) && isDate(to) && from <= to && from >= a.service && to < a.end && to < stop &&
      e.date >= to && entry.pieceDate === e.date, 'Dates de dotation incompatibles avec le plan.');
    const value = dotation(a,from,to);
    const [dr,cr] = entry.lines;
    check(value > 0n && entry.lines.length === 2 && dr.account === charge && cr.account === a.contra &&
      !dr.party && !cr.party && dr.debit === String(value) && cr.credit === String(value),
      'Montant ou comptes de dotation incompatibles avec le plan.');
    const history = state.postings.get(ref);
    let booked = to;
    for (const old of history) {
      if (old.to < from || old.from > to) continue;
      const reversal = manual.records.get(manual.reversed.get(old.ref));
      check(reversal && reversal.date <= e.date, 'Cette dotation chevauche une période déjà enregistrée.');
      booked = later(booked,reversal.date);
    }
    check(booked === e.date, 'Date de dotation incohérente avec la dernière correction.');
    history.push({ref:e.ref,from,to,value,date:e.date});
  }

  function acquisitionKey(piece,account) {
    return JSON.stringify([key(piece),account]);
  }
  function acquisitionChecks(state,manual,to) {
    const costs = new Map(), booked = new Map(), other = new Set(), journals = new Map();
    for (const a of state.records.values()) {
      if (a.date > to) continue;
      const k = acquisitionKey(a.piece,a.account);
      costs.set(k,(costs.get(k)||0n)+a.cost);
    }
    for (const e of manual.records.values()) {
      if (e.source || e.date > to || manual.records.get(manual.reversed.get(e.ref))?.date <= to) continue;
      if (e.journal === 'OD') journals.set(key(e.piece),e);
      for (const line of e.lines) {
        const k = acquisitionKey(e.piece,line.account);
        if (costs.has(k)) booked.set(k,(booked.get(k)||0n)+line.debit-line.credit);
        if (e.journal === 'OD' && !key(e.piece).startsWith(marker) && line.account.startsWith('281'))
          other.add(line.account);
      }
    }
    return {costs,booked,other,journals};
  }
  function intervals(a,from,to,history,retired) {
    let cursor = later(from,a.service);
    const end = earlier(a.end,retired?.date || a.end);
    if (cursor >= end || cursor > to) return [];
    const stop = earlier(previous(end),to);
    const parts = [];
    function add(first,last) {
      const value = dotation(a,first,last);
      if (value) parts.push({from:first,to:last,value});
    }
    for (const p of history) {
      if ((p.reversal && p.reversal.date <= to) || p.to < cursor || p.from > stop) continue;
      if (p.from > cursor) add(cursor,previous(p.from));
      cursor = next(p.to);
      if (cursor > stop) break;
    }
    if (cursor <= stop) add(cursor,stop);
    return parts;
  }

  function build(d,supply) {
    const {from,to} = d;
    check(isDate(from) && isDate(to) && from <= to,'Vérifiez les dates de la période.');
    const state = supply.assets || create();
    const manual = supply.accounting || d.manual || General.create();
    const rows = [], issues = [];
    const {costs,booked,other,journals} = acquisitionChecks(state,manual,to);
    for (const a of state.records.values()) {
      if (a.date > to) continue;
      // Aucun motif, aucune date ni écriture de sortie postérieure à l’arrêté.
      const exit = state.retired.get(a.ref);
      const retired = exit && exit.date <= to ? exit : null;
      const active = !retired;
      const cutoff = active ? a.end : earlier(a.end,retired.date);
      const cumulative = to >= cutoff ? accrued(a,cutoff) : accrued(a,next(to));
      const expected = cumulative - accrued(a,earlier(from,cutoff));
      const history = state.postings.get(a.ref).filter(p=>p.date<=to).map(p=>{
        const reversal = manual.records.get(manual.reversed.get(p.ref));
        return {...p,reversal:reversal && reversal.date <= to ? reversal : null};
      }).sort((x,y)=>x.from.localeCompare(y.from));
      const posted = sum(history,p=>
        (p.date >= from && p.date <= to ? p.value : 0n) -
        (p.reversal && p.reversal.date >= from && p.reversal.date <= to ? p.value : 0n));
      const gaps = intervals(a,from,to,history,retired);
      const pending = sum(gaps,x=>x.value);
      const warnings = [];
      function warn(reason, blocking = true) {
        issues.push({ref:a.ref,reason,blocking});
        warnings.push(reason);
      }
      const group = acquisitionKey(a.piece,a.account);
      if (active && booked.get(group)!==costs.get(group))
        warn('Acquisition à rapprocher du compte '+a.account+' et de la pièce '+a.piece+'.');
      if (other.has(a.contra) && (active || expected))
        warn('Des OD hors registre utilisent le compte '+a.contra+'. Vérifiez les doubles emplois.',false);
      if (retired) {
        // Le cabinet identifie l’OD de sortie avec la référence SORT-… du registre.
        // On vérifie les seuls comptes d’actif et d’amortissement, sans estimer
        // le prix de cession ni confondre deux machines du même compte.
        const disposal = journals.get(retired.ref);
        const net = account => disposal && disposal.date >= retired.date
          ? sum(disposal.lines,r=>r.account===account ? r.debit-r.credit : 0n) : 0n;
        const accruedInBooks = sum(history,p=>p.reversal ? 0n : p.value);
        const grossOpen = (booked.get(group)||0n) > 0n && net(a.account) !== -a.cost;
        const amortOpen = accruedInBooks > 0n && net(a.contra) !== accruedInBooks;
        if (grossOpen || amortOpen)
          warn('Solde de sortie à justifier sur '+[grossOpen?a.account:'',amortOpen?a.contra:''].filter(Boolean).join(' et ')+
            '. Indiquez '+retired.ref+' en référence de pièce de l’OD de sortie ou corrigez les écritures concernées.');
        else if (retired.date >= from) warn('Écritures de sortie à examiner avec le cabinet.',false);
      }
      if (pending) warn('Une dotation reste à préparer sur la période.');
      if (expected !== posted + pending)
        warn('Écart entre le plan et les OD datées dans la période. Vérifiez les bornes et les contrepassations.');
      rows.push({...a,active,retired,expected,cumulative,net:a.cost-cumulative,posted,pending,gaps,history,warnings});
    }
    const active = rows.filter(r=>r.active);
    return {rows,issues,count:active.length,cost:sum(active,r=>r.cost),net:sum(active,r=>r.net),
      expected:sum(rows,r=>r.expected),posted:sum(rows,r=>r.posted),pending:sum(rows,r=>r.pending)};
  }

  function schedule(a) {
    const end = earlier(a.end,a.retired?.date || a.end);
    const plans = [];
    for (let from = a.service; from < end;) {
      const to = earlier(previous(end),from.slice(0,4)+'-12-31');
      const value = dotation(a,from,to), cumulative = accrued(a,next(to));
      plans.push({from,to,value,cumulative,net:a.cost-cumulative});
      from = next(to);
    }
    return plans;
  }

  function proposal(r,d) {
    const part = r.gaps[0];
    check(part, 'Aucune dotation à préparer.');
    const base = marker+[r.ref,part.from,part.to,''].join('/');
    let n=1;
    while (d.manual.pieces.has('OD/'+base+n)) n++;
    const line = (account,name,debit,credit) => ({
      account,accountName:d.names.get(account)||name,party:'',name:'',debit:String(debit),credit:String(credit),
    });
    // Une correction de fin d’exercice peut porter sur un bien déjà sorti.
    // Ne jamais antidater la nouvelle OD avant sa contrepassation.
    let pieceDate = part.to;
    for (const p of r.history)
      if (p.reversal && p.to >= part.from && p.from <= part.to)
        pieceDate = later(pieceDate,p.reversal.date);
    const data = {journal:'OD',piece:base+n,pieceDate,label:'Dotation · '+r.ref+' · '+r.label,lines:[
      line(charge,'Dotations aux amortissements des immobilisations corporelles',part.value,0n),
      line(r.contra,'Amortissements · '+types[r.account],0n,part.value),
    ]};
    General.checkEntry(data,pieceDate);
    return data;
  }

  function csv(d,supply) {
    const model = build(d,supply);
    return CabPack.csv([['Du','Au','Référence','Inventaire','Désignation','Compte','Pièce','Acquisition',
      'Mise en service','Durée en mois','Coût EUR','Valeur résiduelle EUR','Base EUR','Dotation prévue EUR',
      'OD nettes EUR','À préparer EUR','Cumul théorique EUR','VNC théorique à la date ou avant sortie EUR',
      'En parc à la fin','Référence de sortie','Date de sortie','Motif','Vérifications'],
      ...model.rows.map(a=>[d.from,d.to,a.ref,a.inventory,a.label,a.account,a.piece,a.date,a.service,a.months,a.cost,
        a.residual,a.base,a.expected,a.posted,a.pending,a.cumulative,a.net,a.active?'Oui':'Non',
        a.retired?.ref,a.retired?.date,a.retired?.reason,a.warnings.join(' · ')])]);
  }
  const planCsv = a => CabPack.csv([['Bien','Inventaire','Du','Au','Dotation EUR','Amortissement cumulé EUR','VNC EUR'],
    ...schedule(a).map(p=>[a.ref,a.inventory,p.from,p.to,p.value,p.cumulative,p.net])]);

  const button = (id,label,pic='',cls='btn') => '<button type="button" class="'+cls+'" id="'+id+'">'+
    (pic ? icon(pic) : '')+esc(label)+'</button>';
  const money = n => '<span class="imMoney">'+monetary(n)+'</span>';
  const period = p => dateText(p.from)+' – '+dateText(p.to);
  const warnings = items => items.length ? '<ul class="imWarnings">'+items.map(t=>'<li>'+esc(t)+'</li>').join('')+'</ul>' : '';
  const rowStatus = a => !a.active ? 'Sorti' : !a.net || a.cumulative === a.base ? 'Amorti' :
    a.pending ? 'À préparer' : a.posted ? 'OD saisie' : 'En parc';
  function mount(root,d,{account,download,refresh}) {
    const supply = Sales.supply();
    const model = build(d,supply);
    let mode='all', page=0;
    const find = selector => root.querySelector(selector);
    const guard = fn => event => {
      try { fn(event); } catch (e) {
        const out = $('imFormError') || find('#imError');
        if (out) out.textContent=e.message;
        else tell(e.message);
      }
    };
    const exportFile = (name,data) => download(name+'.csv',new Blob([data],{type:'text/csv;charset=utf-8'}));
    function post(event) {
      check(Sales.supply() === supply,'Le dossier a changé. Rouvrez le registre avant toute saisie.');
      Sales.postSupply(event);
      closePanel();
      refresh();
    }
    function popup(title,body,save='',submit) {
      show(title,'<form id="imForm" class="cabForm">'+body+
        '<p id="imFormError" class="error" role="alert"></p><div class="hubTools imActions">'+
        btn('close','Fermer','','btn')+(save ? '<button id="imSave" type="submit" class="btn primary">'+
        esc(save)+'</button>' : '')+'</div></form>');
      modal.className='financeDialog cabDialog imModal';
      $('imForm').onsubmit=guard(e=>{
        e.preventDefault();
        $('imFormError').textContent='';
        if(submit) submit();
      });
    }
    function entry() {
      const start = earlier(later(day(),d.from),d.to);
      const choices = Object.entries(types).map(([v,name])=>'<option value="'+v+'">'+v+' · '+esc(name)+'</option>').join('');
      popup('Ajouter une immobilisation',
        '<p>Un bien ou un composant par fiche. La facture et l’écriture d’acquisition doivent être traitées séparément.</p>'+
        '<div class="imFields"><label>N° d’inventaire<input required maxlength="40" id="imInventory" placeholder="Ex. ENG-12"></label>'+
        '<label>Désignation<input required maxlength="90" id="imLabel" placeholder="Ex. Mini-pelle"></label>'+
        '<label>Catégorie<select id="imAccount">'+choices+'</select></label>'+
        '<label>Pièce d’acquisition<input required maxlength="80" id="imPiece" placeholder="Référence de facture"></label>'+
        '<label>Date d’acquisition<input required type="date" id="imDate" max="'+d.to+'" value="'+start+'"></label>'+
        '<label>Mise en service<input required type="date" id="imService" value="'+start+'"></label></div>'+
        '<div class="imFields imValues"><label>Valeur d’entrée (€)<input required inputmode="decimal" id="imCost" maxlength="17" placeholder="0,00"></label>'+
        '<label>Résiduel (€)<input required inputmode="decimal" id="imResidual" maxlength="17" value="0,00"></label>'+
        '<label>Durée (mois)<input required id="imMonths" type="number" min="1" max="600" step="1" placeholder="1 à 600"></label></div>'+
        '<p id="imHint" role="status"></p><p>Utilisez la valeur immobilisée, après prise en compte de la TVA récupérable. Choisissez avec le cabinet la durée réelle d’utilisation et une valeur résiduelle justifiée. Le plan est linéaire.</p>',
        'Enregistrer la fiche',()=>{
          const event=read();
          check(event.date<=d.to,'L’acquisition est postérieure à la période.');
          post(event);
        });
      const ref=Supply.next('IM');
      function read() {
        const value = id => $('im'+id).value.trim();
        return {op:'assetNew',ref,date:value('Date'),data:{
          inventory:value('Inventory'),label:value('Label'),account:value('Account'),piece:value('Piece'),
          service:value('Service'),cost:String(scaled(value('Cost'),2)),residual:String(scaled(value('Residual'),2)),
          months:Number(value('Months')),
        }};
      }
      $('imForm').oninput=()=>{
        const x=read().data, box=$('imHint');
        box.textContent='';
        if (!cents(x.cost)||!cents(x.residual)||!isDate(x.service)||!Number.isInteger(x.months)||x.months<1||x.months>600) return;
        const base=BigInt(x.cost)-BigInt(x.residual);
        if (base<=0n) {box.textContent='Vérifiez la valeur résiduelle.';return;}
        try {
          const end=anniversary(x.service,x.months);
          const value=dotation({service:x.service,end,months:x.months,base},d.from,d.to);
          box.textContent='Base '+monetary(base)+' · Fin du plan '+dateText(previous(end))+' · Dotation sur la période '+monetary(value);
        } catch(e) { box.textContent=e.message; }
      };
    }
    function retire(a) {
      const ref=Supply.next('SORT');
      popup('Sortir le bien · '+a.inventory,
        '<p><b>'+esc(a.label)+'</b> · Acquis le '+dateText(a.date)+'</p>'+
        '<p>Le calcul s’arrête la veille de la date de sortie. L’historique est conservé. Les écritures de cession et de sortie restent à préparer avec le cabinet.</p>'+
        '<p>Pour rapprocher la sortie, indiquez <b>'+esc(ref)+'</b> en référence de pièce de l’OD. Le contrôle porte sur la valeur brute et les amortissements du registre.</p>'+
        '<label>Date de sortie<input type="date" required min="'+a.date+'" max="'+d.to+'" id="imRetireDate" value="'+earlier(later(a.date,day()),d.to)+'"></label>'+
        '<label>Motif de la sortie<input required maxlength="140" id="imReason"></label>',
        'Confirmer la sortie',()=>post({op:'assetRetire',ref,date:$('imRetireDate').value,
          data:{source:a.ref,reason:$('imReason').value.trim()}}));
    }
    function preview(a) {
      const data = proposal(a,d);
      const part = a.gaps[0];
      popup('Préparer la dotation · '+a.inventory,
        '<p><b>'+esc(a.label)+'</b> · '+period(part)+'</p>'+
        '<p>Journal OD · '+dateText(data.pieceDate)+' · '+esc(data.piece)+'</p>'+
        (data.pieceDate!==part.to?'<p>Date de l’OD reportée à la date de la contrepassation précédente.</p>':'')+
        '<div class="imLines">'+data.lines.map(r=>'<div><span><b>'+r.account+'</b> · '+esc(r.accountName)+'</span><strong>'+
          (r.debit!=='0'?'Débit ':'Crédit ')+money(part.value)+'</strong></div>').join('')+'</div>'+
        (a.gaps.length>1?'<p>Plusieurs intervalles sont libres. Seul le premier sera repris. Revoyez ensuite les suivants.</p>':'')+
        warnings(a.warnings.filter(t=>!t.includes('reste à préparer')))+
        '<label class="cabCheck"><input id="imConsent" type="checkbox" required>J’ai vérifié le plan, les comptes et l’absence de double saisie.</label>'+
        '<p>Cette OD de travail apparaîtra dans le grand livre. Une correction se fait par contrepassation.</p>',
        'Créer l’OD de travail',()=>post({op:'glEntry',ref:Supply.next('OD'),date:data.pieceDate,data}));
    }
    function detail(a) {
      const plans=schedule(a);
      const info=(title,n)=>'<div><span>'+title+'</span><strong>'+money(n)+'</strong></div>';
      const history=a.history.map(p=>'<div><span><b>'+esc(p.ref)+'</b> du '+dateText(p.date)+' · '+period(p)+
        (p.reversal?'<small>Contrepassée par '+esc(p.reversal.ref)+' le '+dateText(p.reversal.date)+'</small>':'')+
        '</span>'+money(p.value)+'</div>').join('');
      popup(a.inventory+' · '+a.label,
        '<p>'+esc(a.ref)+' · '+esc(types[a.account])+' · Pièce '+esc(a.piece)+' du '+dateText(a.date)+
        '</p><p>Mise en service le '+dateText(a.service)+' · '+a.months+' mois · Valeur résiduelle '+money(a.residual)+'</p>'+
        (a.retired?'<p class="cabNotice">Sortie '+esc(a.retired.ref)+' le '+dateText(a.retired.date)+' · '+esc(a.retired.reason)+'</p>':'')+
        '<div class="cabAmounts">'+info('Valeur d’entrée',a.cost)+info('Cumul théorique',a.cumulative)+
        info(a.active?'VNC théorique au '+dateText(d.to):'VNC avant sortie',a.net)+'</div>'+
        '<div class="imTop"><h3>Dotation sur la période</h3>'+(a.gaps.length?button('imPrepare','Préparer l’OD','edit','btn primary'):'')+'</div>'+
        '<p>Prévue '+money(a.expected)+' · OD nettes '+money(a.posted)+' · À préparer '+money(a.pending)+'</p>'+
        warnings(a.warnings)+
        (history?'<h3>Historique des dotations</h3><div id="imHistory" class="imLines">'+history+'</div>':'')+
        '<div class="imTop"><h3>Plan par année civile</h3>'+(plans.length?button('imPlanCsv','Plan CSV','download'):'')+'</div>'+
        (plans.length?'<div class="imScroll" tabindex="0"><table id="imSchedule" class="hubTable"><thead><tr>'+
          '<th>Période</th><th>Dotation</th><th>Cumul</th><th>VNC</th></tr></thead><tbody>'+
          plans.map(p=>'<tr><td>'+period(p)+'</td><td>'+money(p.value)+'</td><td>'+money(p.cumulative)+'</td><td>'+
            money(p.net)+'</td></tr>').join('')+'</tbody></table></div>':'<p>Sortie avant toute dotation.</p>')+
        '<p>Mois complets et prorata en jours réels entre deux dates anniversaires mensuelles. Le cumul est arrondi au centime. La sortie est exclue.</p>'+
        '<div class="hubTools">'+(d.rows.some(r=>r.account===a.contra)?
          button('imLedger','Grand livre · '+a.contra,'book'):'')+(!a.retired?button('imRetire','Sortir du parc','arrowLink'):'')+'</div>');
      if ($('imPrepare')) $('imPrepare').onclick=guard(()=>preview(a));
      if ($('imRetire')) $('imRetire').onclick=guard(()=>retire(a));
      if ($('imLedger')) $('imLedger').onclick=guard(()=>{closePanel();account(a.contra);});
      if ($('imPlanCsv')) $('imPlanCsv').onclick=guard(()=>exportFile('Plan-'+a.ref,planCsv(a)));
    }

    const metrics=[
      ['active','Biens en parc',String(model.count),'À la fin de la période'],
      ['active','Valeur nette théorique',monetary(model.net),'Valeur brute '+monetary(model.cost)],
      ['period','Dotations prévues',monetary(model.expected),'OD nettes '+monetary(model.posted)],
      ['pending','À préparer',monetary(model.pending),'Intervalles sans OD du registre'],
    ];
    root.innerHTML='<div class="imWrap"><div class="imTop"><div><h3>Immobilisations</h3>'+
      '<p class="hubNote">Matériel et véhicules · Plan linéaire de travail</p></div><div class="hubTools">'+
      button('imCsv','Registre CSV','download')+button('imAdd','Ajouter un bien','plus','btn primary')+'</div></div>'+
      '<div class="cabMetrics hubCard imMetrics">'+metrics.map(([view,title,value,sub])=>
        '<button type="button" data-im-mode="'+view+'" class="cabMetric"><span>'+title+'</span><strong>'+value+
        '</strong><small>'+sub+'</small></button>').join('')+'</div>'+
      '<p id="imError" role="alert" class="error"></p>'+
      '<section class="hubCard imRegister"><div class="cabRow"><h3>Registre des biens</h3><div class="hubTools">'+
      '<input type="search" id="imSearch" aria-label="Rechercher dans le registre" placeholder="N°, bien ou pièce…">'+
      '<select aria-label="Filtrer les biens" id="imFilter"><option value="all">Tous les biens</option>'+
      '<option value="active">En parc</option><option value="period">Dotations de la période</option>'+
      '<option value="pending">À préparer</option><option value="retired">Sortis</option></select></div></div>'+
      '<div id="imTable"></div><p class="cabHint">Ouvrez une fiche pour consulter le plan ou préparer une OD. Les acquisitions, sorties et amortissements hors registre sont à rapprocher avec le cabinet. Les montants théoriques ne modifient pas les comptes.</p></section></div>';
    const fold = value => String(value).normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase();
    const search=find('#imSearch'),filter=find('#imFilter');
    const pageSize=30;
    function list() {
      const q=fold(search.value.trim());
      const rows=model.rows.filter(a=>{
        const show=mode==='all'||(mode==='active'&&a.active)||(mode==='retired'&&!a.active)||
          (mode==='pending'&&a.pending)||(mode==='period'&&(a.expected||a.posted));
        return show && fold([a.ref,a.inventory,a.label,a.account,a.piece].join(' ')).includes(q);
      });
      const slice=rows.slice(page*pageSize,(page+1)*pageSize);
      const heads=['Bien','Mise en service','Valeur brute','Dotation prévue','VNC théorique','État'];
      const cell=(n,html)=>'<td data-label="'+heads[n]+'"><div>'+html+'</div></td>';
      find('#imTable').innerHTML=rows.length?'<div class="hubScroll" tabindex="0"><table class="hubTable cabTable"><thead><tr>'+
        heads.map(t=>'<th scope="col">'+t+'</th>').join('')+'</tr></thead><tbody>'+slice.map(a=>'<tr>'+
        cell(0,'<button type="button" class="hubLink" data-im-ref="'+esc(a.ref)+'">'+esc(a.label)+'</button>'+
          '<small>'+esc(a.inventory)+' · '+a.account+'</small>')+cell(1,dateText(a.service)+'<small>'+a.months+' mois</small>')+
        cell(2,money(a.cost))+cell(3,money(a.expected))+cell(4,money(a.net)+(a.active?'':'<small>Avant sortie</small>'))+
        cell(5,'<span class="cabBadge '+(a.pending?'missing':a.active?'ready':'')+'">'+rowStatus(a)+'</span>')+'</tr>').join('')+
        '</tbody></table></div>'+(rows.length>pageSize?'<div class="cabRow cabEnd">'+button('imPrev','Précédent')+
        (page+1)+' / '+Math.ceil(rows.length/pageSize)+button('imNext','Suivant')+'</div>':''):
        '<div class="imEmpty">'+icon('box')+'<b>'+(model.rows.length?'Aucun bien pour cette sélection':'Aucun bien enregistré à cette date')+
        '</b><p>'+(model.rows.length?'Modifiez le filtre ou la recherche.':'Ajoutez un engin, un véhicule ou de l’outillage pour calculer son plan d’amortissement.')+'</p></div>';
      for(const b of root.querySelectorAll('[data-im-ref]'))
        b.onclick=guard(()=>detail(slice.find(x=>x.ref===b.dataset.imRef)));
      if(find('#imPrev')) {
        find('#imPrev').disabled=page===0;
        find('#imNext').disabled=(page+1)*pageSize>=rows.length;
        find('#imPrev').onclick=()=>{page--;list();};
        find('#imNext').onclick=()=>{page++;list();};
      }
      for(const b of root.querySelectorAll('[data-im-mode]')) b.setAttribute('aria-pressed',String(b.dataset.imMode===mode));
    }
    filter.onchange=search.oninput=()=>{page=0;mode=filter.value;list();};
    for(const b of root.querySelectorAll('[data-im-mode]')) b.onclick=()=>{
      filter.value=mode===b.dataset.imMode?'all':b.dataset.imMode;
      search.value='';filter.onchange();
    };
    find('#imAdd').onclick=guard(entry);
    find('#imCsv').disabled=!model.rows.length;
    find('#imCsv').onclick=guard(()=>exportFile('Immobilisations-'+d.from+'_'+d.to,csv(d,supply)));
    list();
  }
  return {create,apply,build,csv,mount,checkPosting,proposal,schedule,accrued,dotation};
})();
