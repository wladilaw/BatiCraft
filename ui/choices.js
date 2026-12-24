'use strict';
// DEV-027 · Combiner les choix sans modifier le devis pendant la simulation.
const Choices = (() => {
  const {check} = SalesBook;
  const visible = r => !r.hidden && !Texts.isText(r);
  const initial = q => q.groups.map(g => ({
    include: !g.option,
    rows: g.rows.map(r => ({include: !r.option, pick: 0})),
  }));

  // Repartir des postes d’origine à chaque calcul. Les sélections d’un lot
  // décoché restent dans le formulaire, jamais dans le document enregistré.
  function plan(base, selection) {
    check(!base.direct && valid(base), 'Vérifiez le devis avant de choisir les prestations.');
    const next = clone(base);
    let changes = 0;
    for (const [a,g] of next.groups.entries()) {
      if (!g.rows.some(visible)) continue;
      const lot = selection[a];
      check(typeof lot?.include === 'boolean', 'Lot introuvable.');
      if (g.option === lot.include) changes++;
      g.option = !lot.include;
      if (g.option) continue;
      for (const [b,row] of g.rows.entries()) {
        if (!visible(row)) continue;
        const line = lot.rows[b];
        check(typeof line?.include === 'boolean' && Number.isInteger(line.pick) && line.pick >= 0,
          'Sélection de prestation incorrecte.');
        row.option = !line.include;
        if (row.option !== base.groups[a].rows[b].option || (line.include && line.pick)) changes++;
        if (line.include && line.pick) g.rows[b] = Variants.replace(row,line.pick-1);
      }
    }
    check(valid(next), 'Ces choix ne sont pas compatibles avec le devis.');
    const totals = Variants.totals(next);
    check(totals.ht > 0n, 'Conservez au moins une prestation à facturer.');
    return {next, totals, changes};
  }
  // sources contient aussi les simples fiches contact. Une commande et
  // une étude de situation figent les travaux, même sans accord consigné.
  function linkedWork(supply,ref) {
    if (!supply.sources.has(ref)) return false;
    if (!supply.contacts.has(ref) || supply.parties.has(ref) ||
        supply.progress?.sources.has(ref) || supply.maintenance?.sources.has(ref)) return true;
    for (const order of supply.orders.values()) if (order.source === ref) return true;
    return false;
  }
  function separate(q) {
    const supply = Sales.supply();
    return !!(Sales.locked(q) || linkedWork(supply,q.ref) || q.tracking?.sent || q.tracking?.refused || q.france?.contract?.signed ||
      Sales.snapshot().advancesOf(q.ref).length || Advances.pending(q).length ||
      supply.advanceRefs?.has(q.ref) || supply.touches?.has('quote:'+q.ref));
  }
  function save(source, next, independent) {
    const before = {docs, doc, past:past.slice(), future, editing, groups:source.groups};
    if (!independent) {
      if (source !== doc) {
        doc = source;
        past = [];
        future = [];
      }
      remember();
      source.groups = next.groups;
    }
    const current = independent ? next : source;
    docs = [current,...docs.filter(q=>q !== current)];
    if (!storeDoc()) {
      source.groups = before.groups;
      ({docs,doc,past,future,editing} = before);
      $('undo').disabled = !past.length;
      $('redo').disabled = !future.length;
      throw Error('Enregistrement impossible. Les choix sont restés en simulation. Vérifiez le stockage et les autres onglets.');
    }
    if (independent) useDoc(current);
    else {
      Sales.leave();
      view = 'lines';
      foldedRoot = false;
      collapsed.clear();
      active = [0,0];
      closePanel();
      render();
    }
    tell(independent ? 'Nouvel indice '+next.ref+' · Revérifiez les mentions et la TVA.' :
      'Choix appliqués au devis. Annuler rétablit toutes les prestations précédentes.');
  }
  const checked = enabled => enabled ? ' checked' : '';
  function list(q) {
    return q.groups.map((g,a)=>{
      if (!g.rows.some(visible)) return '';
      return '<section><label class="choiceLot"><input type="checkbox" id="choiceLot'+a+'"'+checked(!g.option)+
        '><span>'+esc([...(g.path||[]),g.name].join(' › ') || 'Lot '+(a+1))+
        (g.option?' · en option':'')+'</span></label>'+
        (g.rows.some(r=>r.hidden)?'<small>Le lot comprend des lignes masquées. Elles suivent le choix du lot.</small>':'')+
        g.rows.map((r,b)=>{
          if (!visible(r)) return '';
          const id = a+'-'+b, title = esc(r.name||'Poste '+(b+1));
          const select = r.variants?.length ?
            '<select id="choicePick'+id+'" aria-label="Finition de '+title+'">'+
            [r,...r.variants].map((v,i)=>'<option value="'+i+'">'+(i?'Variante '+i:'Base')+' · '+
              esc(v.name)+' · '+monetary(Variants.net(v))+' HT</option>').join('')+'</select>' : '';
          return '<div class="choiceItem"><label><input type="checkbox" id="choiceRow'+id+'"'+checked(!r.option)+
            '><span>'+title+(r.option?' · en option':'')+'</span></label>'+select+
            '<b id="choiceNet'+id+'"></b><small id="choiceDesc'+id+'"></small></div>';
        }).join('')+'</section>';
    }).join('');
  }
  function read(q) {
    const selected = initial(q);
    q.groups.forEach((g,a)=>{
      const lot = $('choiceLot'+a);
      if (!lot) return;
      selected[a].include = lot.checked;
      g.rows.forEach((r,b)=>{
        if (!visible(r)) return;
        const id = a+'-'+b, box = $('choiceRow'+id), pick = $('choicePick'+id);
        box.disabled = !lot.checked;
        const included = lot.checked && box.checked;
        if (pick) pick.disabled = !included;
        const index = pick ? Number(pick.value) : 0;
        selected[a].rows[b] = {include:box.checked, pick:index};
        const v = included && index ? r.variants[index-1] : r;
        $('choiceNet'+id).textContent = monetary(Variants.net(v))+' HT'+(included?'':' · hors total');
        $('choiceDesc'+id).textContent = (v !== r ? v.name+' · ' : '')+
          v.q+' '+v.unit+' · '+France.vatLabel(q,France.tax(q,v))+(v.detail?' · '+v.detail:'');
      });
    });
    return selected;
  }
  function summary(before, after) {
    const values = t => [t.ht,t.gross-t.ht,t.gross];
    const row = (title,vals,delta=false) => '<div><b>'+title+'</b>'+vals.map(n=>
      '<span>'+(delta && n>0n?'+':'')+monetary(n)+'</span>').join('')+'</div>';
    const prev = values(before), now = values(after);
    return '<div><b>Prix</b><b>HT</b><b>TVA</b><b>TTC</b></div>'+
      row('Départ',prev)+row('Choix',now)+row('Écart',now.map((n,i)=>n-prev[i]),true);
  }
  // Le devis client garde ses références et son papier à en-tête. Les coûts,
  // les références internes et les finitions non choisies restent à l’atelier.
  function sheet(source,{next,totals}) {
    const before = Variants.totals(source);
    const heading = {...source,france:source.france && {...source.france,order:''}};
    const cell = (q,row,included,label) =>
      '<td><small>'+label+'</small><b>'+esc(row.name || 'Poste sans désignation')+'</b>'+
      Texts.block(row)+'<span>'+esc(row.q+' '+row.unit)+' · '+esc(France.vatLabel(q,France.tax(q,row)))+'</span>'+
      '<strong>'+(included ? monetary(Variants.net(row)) : 'Hors total')+'</strong></td>';
    let hidden = false;
    const items = source.groups.map((group,a)=>{
      const lot = next.groups[a];
      const rows = group.rows.map((row,b)=>{
        const proposed = lot.rows[b];
        if (row.hidden || proposed.hidden) { hidden = true; return ''; }
        if (!visible(row) || !visible(proposed)) return '';
        const was = !group.option && !row.option, now = !lot.option && !proposed.option;
        const changed = ['name','q','unit','price','disc','tax','detail'].some(k=>row[k]!==proposed[k]);
        const label = !now ? (was?'Écarté':'Option non retenue') :
          changed ? 'Variante retenue' : was ? 'Conservé' : 'Option retenue';
        const delta = (now?Variants.net(proposed):0n)-(was?Variants.net(row):0n);
        return '<tr>'+cell(source,row,was,was?'Retenu':'En option')+
          cell(next,proposed,now,label)+'<td>'+(delta>0n?'+':'')+monetary(delta)+'</td></tr>';
      }).join('');
      if (!rows) return '';
      return '<tbody><tr class="sub"><th colspan="3" scope="rowgroup">'+
        esc([...(group.path||[]),group.name].join(' › ')||'Prestations')+'</th></tr>'+rows+'</tbody>';
    }).join('');
    const deductions = (next.deductions||[]).map(d=>{
      const amount = monetary(-BigInt(d.amount));
      const deduction = q => '<td><b>'+esc(d.reason)+'</b><span>'+esc(France.vatLabel(q,d.rate))+'</span>'+
        '<strong>'+amount+'</strong></td>';
      return '<tr>'+deduction(source)+deduction(next)+'<td>'+monetary(0n)+'</td></tr>';
    }).join('');
    return '<article class="page lh-page choicePaper '+documentAccent(source)+'" data-file="'+
      esc('Simulation des choix · '+source.ref+' · '+day())+'"'+documentTone(source)+'>'+
      documentHeading(heading,null,false,'Fiche de choix')+
      '<p class="choiceWarning">Simulation sans accord client · Ce document ne modifie pas le devis et ne vaut ni commande ni facture.</p>'+
      '<table><thead><tr class="choiceRunning"><th colspan="3">Simulation · Devis '+esc(source.ref)+'</th></tr>'+
      '<tr><th>Devis de départ HT</th><th>Sélection simulée HT</th><th>Écart HT</th></tr></thead>'+
      items+(deductions?'<tbody><tr class="sub"><th colspan="3" scope="rowgroup">Moins-values déduites des deux totaux HT</th></tr>'+
        deductions+'</tbody>':'')+'</table>'+
      '<div class="choiceFinal">'+
      (hidden?'<p>Les totaux tiennent compte des prestations retenues non détaillées sur cette fiche.</p>':'')+
      (source.france?.vat==='reverse' && next.france?.vat==='normal'?
        '<p>La simulation reprend la TVA des lignes. L’autoliquidation du devis de départ reste à vérifier.</p>':'')+
      '<div class="choiceSummary">'+summary(before,totals)+'</div>'+
      '<p>Montants en euros, avant déduction des acomptes. Aucun envoi ni accord n’est enregistré.</p></div></article>';
  }
  function taxHelp(source,base) {
    if (source.france?.vat!=='reverse' || base.france?.vat!=='normal' || !base.deductions?.length) return '';
    return '<div id="choiceTaxHelp" hidden><p>Les moins-values conservent leur taux d’origine. '+
      'Si le nouveau régime empêche le calcul, créez un indice sans appliquer ces choix. '+
      'Dans « Mentions France », vérifiez la sous-traitance. Dans « Options et moins-values », '+
      'vérifiez les taux des déductions, puis rouvrez « Choix du client ».</p>'+
      btn('reviseQuote','Préparer un nouvel indice','','btn','data-key="'+esc(source.ref)+'"')+'</div>';
  }
  function open(source) {
    check(source && !source.direct && valid(source), 'Rouvrez le devis à comparer.');
    check(source.groups.some(g=>g.rows.some(visible)), 'Ajoutez une prestation visible au devis.');
    const independent = separate(source);
    const base = independent ? Revision.create(source,docs,day()) : source;
    const before = Variants.totals(source);
    const original = JSON.stringify(source);
    const action = independent ? 'Créer l’indice '+esc(base.ref) : 'Appliquer au brouillon';
    show('Choix du client','<form id="choicePanel"><div class="choiceTools"><b>'+esc(source.ref)+' · '+
      esc(source.client || source.title)+'</b><button type="button" class="btn" id="choiceReset">Réinitialiser</button></div>'+
      '<p>Cochez les travaux à retenir et choisissez la finition. Les postes décochés restent en option, hors total.</p>'+
      '<div id="choiceList">'+list(base)+'</div>'+Variants.footer(base)+
      '<div id="choiceTotals" class="choiceSummary" aria-live="polite"></div><div class="error" role="alert" id="choiceError"></div>'+
      (independent?'<p class="notice">Nouveau brouillon indépendant. Les accords, acomptes et factures restent sur '+
        esc(source.ref)+'. '+(source.france?.vat==='reverse'?'Autoliquidation à confirmer de nouveau. Les prix proposés reprennent la TVA des lignes.':'Revérifiez les mentions et la TVA.')+'</p>':'')+
      taxHelp(source,base)+
      '<label><input type="checkbox" id="choiceConfirm" required>Je confirme cette sélection. Aucun accord client ne sera enregistré.</label>'+
      '<div class="choiceTools">'+btn('close','Annuler','','btn')+
      '<button type="button" class="btn" id="choicePrint" disabled>Imprimer la simulation</button>'+
      '<button class="btn primary" type="submit" id="choiceApply" disabled>'+action+'</button></div></form>');
    modal.className = 'choicesDialog';
    const form = $('choicePanel'), confirm = $('choiceConfirm'), apply = $('choiceApply');
    const help = $('choiceTaxHelp'), print = $('choicePrint');
    function refresh() {
      if (help) help.hidden = true;
      print.disabled = apply.disabled = confirm.disabled = true;
      $('choiceTotals').innerHTML = '';
      $('choiceError').textContent = '';
      try {
        const result = plan(base,read(base));
        $('choiceTotals').innerHTML = summary(before,result.totals);
        print.disabled = false;
        confirm.disabled = !result.changes;
        apply.disabled = !result.changes || !confirm.checked;
        return result;
      } catch (error) {
        if (help) help.hidden = false;
        $('choiceError').textContent = error.message;
      }
    }
    form.onchange = event => {
      if (event.target !== confirm) confirm.checked = false;
      refresh();
    };
    $('choiceReset').onclick = () => { form.reset(); refresh(); };
    function ensureCurrent() {
      check(docs.includes(source) && JSON.stringify(source)===original && independent===separate(source) &&
        (!independent || (Revision.create(source,docs,day()).ref===base.ref && !Sales.locked(base))),
        'Le dossier a changé. Rouvrez les choix du client.');
    }
    print.onclick = () => {
      try {
        const result = refresh();
        if (!result) return;
        ensureCurrent();
        const paper = sheet(source,result);
        pendingPrint = () => paper;
        try { window.print(); } finally { pendingPrint = null; }
      } catch (error) {
        $('choiceError').textContent = error.message;
      }
    };
    form.onsubmit = event => {
      event.preventDefault();
      try {
        const result = refresh();
        if (!result || apply.disabled) return;
        ensureCurrent();
        save(source,result.next,independent);
      } catch (error) {
        if ($('choiceError')) $('choiceError').textContent = error.message;
        else tell(error.message);
      }
    };
    refresh();
  }
  function handle(k,el) {
    if (k!=='clientChoices') return false;
    try { open(el?.dataset?.key ? docs.find(q=>q.ref===el.dataset.key) : doc); }
    catch (error) { tell(error.message); }
    return true;
  }
  return {initial,plan,linkedWork,taxHelp,sheet,handle};
})();
