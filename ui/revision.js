'use strict';
// DEV-003, DEV-004, DEV-020. Un indice est un devis indépendant. La racine de
// la référence sert seulement à présélectionner deux devis à comparer.
const Revision = (() => {
  const {check} = SalesBook;
  const family = ref => ref.replace(/-R[0-9]{2,}$/i, '') || ref;
  const index = ref => BigInt(ref.match(/-R([0-9]{2,})$/i)?.[1] || 0);
  const same = (a,b) => a.trim() && a.trim() === b.trim();
  function compatible(a,b) {
    return !!(!a.direct && !b.direct && a.ref !== b.ref && same(a.client,b.client) && same(a.business,b.business) &&
      a.france?.sellerId === b.france?.sellerId && France.contactKey(a) === France.contactKey(b));
  }
  function nextReference(source, list) {
    const root = family(source.ref.trim());
    let largest = index(source.ref);
    for (const q of list) {
      if (family(q.ref.trim()).toUpperCase() === root.toUpperCase() && index(q.ref.trim()) > largest)
        largest = index(q.ref.trim());
    }
    const ref = root + '-R' + String(largest+1n).padStart(2,'0');
    check(ref.length <= 140 && !/[\x00-\x1f]/.test(ref),
      'La référence ne permet pas d’ajouter un indice. Dupliquez le devis avec une référence plus courte.');
    check(!list.some(q=>q.ref.trim().toUpperCase()===ref.toUpperCase()), 'Cet indice existe déjà.');
    return ref;
  }
  function create(source, list, today) {
    check(list.includes(source) && !source.direct && valid(source), 'Rouvrez le devis à réviser.');
    check(source.client.trim() && source.business.trim(), 'Complétez le client et l’entreprise dans l’en-tête du devis.');
    const ref = nextReference(source, list);
    const copy = France.copy(source,ref,source.date > today ? source.date : today);
    check(valid(copy), 'Vérifiez les données du devis avant de créer un indice.');
    return copy;
  }
  // L’autoliquidation et le justificatif de sous-traitance ne sont pas
  // transmis par France.copy. Chaque déduction conserve son taux d’origine.
  function review(q, reason) {
    const attr = 'data-key="'+esc(q.ref)+'"';
    return '<div class="notice" role="alert" id="revTaxNotice"><b>'+esc(q.ref)+' · TVA à vérifier</b>'+
      '<p>'+esc(reason)+'</p><p>Dans Mentions France, vérifiez le régime de TVA. Confirmez à nouveau la sous-traitance si nécessaire.</p>'+
      (q.deductions?.length ? '<p>Les moins-values conservent leurs taux d’origine. Si le régime change, ouvrez Options et moins-values puis Modifier pour choisir le taux de chaque déduction avant de comparer.</p>' : '')+
      '</div><div class="revFooter">'+btn('revFixTax','Mentions France','','btn ink',attr)+
      (q.deductions?.length ? btn('revFixDeductions','Options et moins-values','','btn',attr) : '')+'</div>';
  }
  function prices(q) {
    try { return Variants.totals(q); }
    catch (error) {
      if (!q.deductions?.length) throw error;
      const issue = new Error(q.ref+' · Vérifiez la TVA et les moins-values. '+error.message);
      issue.quote = q;
      throw issue;
    }
  }
  // Ne collecter que les données de vente visibles. Les prestations
  // masquées sont regroupées dans un seul montant sans désignation.
  function snapshot(q) {
    check(valid(q), 'Vérifiez le devis ' + q.ref + '.');
    const {ht,gross} = prices(q);
    let optional = 0n, hidden = 0n, deducted = 0n;
    const items = [];
    function add(row,group,kind) {
      const net = Variants.net(row);
      check(net >= 0n, 'Une quantité, un prix ou une remise doit être corrigé sur ' + q.ref + '.');
      if (kind === 'Option') optional += net;
      if (row.hidden) {
        if (kind === 'Retenu') hidden += net;
        return;
      }
      if (Texts.isText(row)) {
        items.push({name:row.name,group,kind:'Texte libre',net:0n,counted:0n});
        return;
      }
      items.push({
        detail: row.detail || '',
        name: row.name.trim() || 'Sans désignation', ref: row.ref.trim(), group, kind,
        qty: scaled(row.q,3), unit: row.unit, price: scaled(row.price,2),
        discount: scaled(row.disc,2), tax: France.vatLabel(q,France.tax(q,row)),
        net, counted: kind === 'Retenu' ? net : 0n,
      });
    }
    for (const g of q.groups) {
      const group = [...(g.path||[]),g.name].join(' › ');
      for (const row of g.rows) {
        add(row,group,g.option || row.option ? 'Option' : 'Retenu');
        if (!row.hidden) for (const v of row.variants || [])
          add(v,group + ' · En remplacement de ' + row.name,'Variante');
      }
    }
    if (hidden) items.push({name:'Prestations masquées',kind:'Regroupement',net:hidden,counted:hidden});
    for (const d of q.deductions || []) {
      const net = -BigInt(d.amount);
      deducted += net;
      items.push({name:d.reason,kind:'Moins-value',tax:France.vatLabel(q,d.rate),net,counted:net});
    }
    return {items, totals:{ht,vat:gross-ht,gross,optional,deducted}};
  }
  const key = x => x.kind === 'Texte libre' ? [x.kind,x.group] : [x.kind === 'Moins-value' || x.kind === 'Regroupement' ? x.kind : 'ouvrage',
    x.ref || '', x.ref ? '' : x.name];
  const signature = x => JSON.stringify(x,(_,v) => typeof v === 'bigint' ? String(v) : v);
  function compare(a,b) {
    check(compatible(a,b), 'Choisissez deux devis du même client et de la même entreprise.');
    const left = snapshot(a), right = snapshot(b);
    const remaining = new Set(left.items);
    const pairs = right.items.map(after => ({after}));
    // Réserver d’abord les lignes identiques. Une insertion dans un lot
    // contenant plusieurs articles de même référence ne décale pas la suite.
    for (const groupBy of [signature, x=>signature([key(x),x.group]), x=>signature(key(x))]) {
      const buckets = new Map();
      for (const x of remaining) {
        const id = groupBy(x);
        if (!buckets.has(id)) buckets.set(id,[]);
        buckets.get(id).push(x);
      }
      for (const pair of pairs) {
        if (pair.before) continue;
        const before = buckets.get(groupBy(pair.after))?.shift();
        if (before) {
          pair.before = before;
          remaining.delete(before);
        }
      }
    }
    for (const before of remaining) pairs.push({before});
    const changes = pairs.filter(p => signature(p.before) !== signature(p.after)).map(({before,after}) => ({
      before,after,
      action: !before ? 'Ajout' : !after ? 'Retrait' : 'Modification',
      delta: (after?.counted || 0n) - (before?.counted || 0n),
    }));
    return {before:left.totals,after:right.totals,changes};
  }
  const signed = n => (n>0n?'+':'')+monetary(n);
  function fixed(n,k) {
    const s = String(n).padStart(k+1,'0'), digits = s.slice(-k).replace(/0+$/,'');
    return s.slice(0,-k)+(digits ? ','+digits : '');
  }
  function describe(x) {
    if (!x) return '<span class="revMissing">—</span>';
    const title = '<strong>'+esc(x.name)+'</strong>'+Texts.block(x)+(x.group?'<small>'+esc(x.group)+'</small>':'')+
      '<span class="revMeta">'+esc([x.ref,x.kind,x.tax && 'TVA '+x.tax].filter(Boolean).join(' · '))+'</span>';
    return x.kind === 'Texte libre' ? title : title+'<span>'+(x.qty!==undefined ? fixed(x.qty,3)+' '+esc(x.unit)+' × '+monetary(x.price)+
        (x.discount?' · remise '+fixed(x.discount,2)+' %':'')+' = ':'')+'<b>'+monetary(x.net)+'</b></span>';
  }
  function summary(report) {
    const rows = [['deducted','Dont moins-values HT'],['ht','Total HT'],['vat','TVA'],['gross','Total TTC'],
      ['optional','Options HT hors total']];
    return '<div class="revTotals"><div><b>Prix</b><b>Départ</b><b>Comparé</b><b>Écart</b></div>'+
      rows.filter(([key])=>key!=='deducted'||report.before.deducted||report.after.deducted)
        .map(([key,title])=>'<div class="rev-'+key+'"><span>'+title+'</span><span>'+
          monetary(report.before[key])+'</span><span>'+monetary(report.after[key])+'</span><strong>'+
          signed(report.after[key]-report.before[key])+'</strong></div>').join('')+'</div>';
  }
  function detail(change) {
    const {before,after,action,delta} = change;
    return '<li><div><small>Départ</small>'+describe(before)+'</div><div><small>Comparé</small>'+
      describe(after)+'</div><div class="revImpact"><b>'+action+'</b><span>'+
      (delta ? signed(delta)+' HT' : 'HT retenu inchangé')+'</span></div></li>';
  }
  function revision(source) {
    const draft = create(source,docs,day());
    const locked = Sales.locked(source);
    const reset = source.france?.vat === 'reverse';
    const reason = 'Le brouillon reprend la TVA des lignes. L’autoliquidation du devis de départ doit être confirmée à nouveau si elle reste applicable.';
    show('Nouvel indice de devis',
      '<form id="revCreate"><p><b>'+esc(source.title)+'</b> · '+esc(source.client)+'</p>'+
      '<div class="revPair"><div><small>Devis de départ'+(locked?' · verrouillé':'')+'</small><b>'+
      esc(source.ref)+'</b></div><div><small>Nouveau brouillon</small><b id="revNext">'+esc(draft.ref)+'</b></div></div>'+
      '<p>La copie reprend les travaux, les options et les moins-values. Les accords, acomptes et factures restent sur le devis de départ.</p>'+
      (reset ? '<p class="notice">'+reason+'</p>' :
        source.france ? '<p>Revérifiez les mentions, le contrat et le régime de TVA avant de présenter cette version.</p>' : '')+
      '<p class="error" role="alert" id="revError"></p><button class="btn primary" type="submit" id="revConfirm">Créer le brouillon</button></form>');
    $('revCreate').onsubmit = e => {
      e.preventDefault();
      try {
        const fresh = create(source,docs,day());
        check(fresh.ref === draft.ref && Sales.locked(source) === locked && !Sales.locked(fresh),
          'Le dossier a changé. Rouvrez le devis.');
        useDoc(fresh);
        if (reset) return show('Brouillon créé · vérifications nécessaires',review(fresh,reason));
        if (storageOK) tell('Nouvel indice '+fresh.ref+' · Vérifiez le devis avant de le transmettre.');
      } catch (error) {
        if ($('revError')) $('revError').textContent = error.message;
        else tell(error.message);
      }
    };
  }
  function comparison(source) {
    const candidates = docs.filter(q=>compatible(q,source));
    const keyAttr = 'data-key="'+esc(source.ref)+'"';
    if (!candidates.length) {
      try { prices(source); } catch (error) {
        if (error.quote) return show('Comparer les devis',review(source,error.message));
      }
      show('Comparer les devis','<p>Il faut deux devis de la même entreprise pour le même client. Vérifiez le nom et les identifiants dans l’en-tête et les mentions France.</p>'+
        '<div class="revFooter">'+btn('reviseQuote','Créer un indice','','btn primary',keyAttr)+'</div>');
      return;
    }
    const root = family(source.ref.trim());
    const series = [...candidates,source].filter(q=>family(q.ref.trim())===root)
      .sort((a,b)=>Number(index(a.ref.trim())-index(b.ref.trim())));
    const pos = series.indexOf(source);
    const initial = pos>0 ? series[pos-1] : source;
    const target = pos>0 ? source : series.at(-1)!==source ? series.at(-1) : candidates[0];
    const list = [source,...candidates];
    function picker(id,label,selected) {
      return '<label>'+label+'<select id="'+id+'">'+list.map((q,i)=>
        '<option value="'+i+'"'+(q===selected?' selected':'')+'>'+esc([q.ref,dateText(q.date),q.title].join(' · '))+
        '</option>').join('')+'</select></label>';
    }
    show('Comparer les devis',
      '<div id="revView"><p>'+esc(source.business)+' · <b>'+esc(source.client)+'</b></p>'+
      '<div class="revPickers">'+picker('revFrom','Devis de départ',initial)+
      btn('revSwap','Permuter','','btn')+picker('revTo','Devis comparé',target)+'</div>'+
      '<div id="revReport"></div></div>');
    modal.className = 'revDialog';
    const from = $('revFrom'), to = $('revTo'), rootReport = $('revReport');
    function draw() {
      try {
        const a = list[from.selectedIndex], b = list[to.selectedIndex];
        check(a && b && a!==b && docs.includes(a) && docs.includes(b),'Choisissez deux devis distincts.');
        const result = compare(a,b);
        rootReport.innerHTML = summary(result)+
          '<div class="revFilters"><label>Écarts de chiffrage<select id="revFilter"><option value="">Tous les écarts</option>'+
          ['Ajout','Retrait','Modification'].map(s=>'<option>'+s+'</option>').join('')+
          '</select></label><span id="revCount" role="status"></span>'+
          btn('revOpen','Ouvrir '+b.ref,'','btn ink','data-key="'+esc(b.ref)+'"')+
          '</div><ul id="revList"></ul><div id="revMore"></div>';
        const filter = $('revFilter');
        function display() {
          const changes = result.changes.filter(x=>!filter.value || filter.value===x.action);
          $('revCount').textContent = changes.length ? changes.length+' écart'+(changes.length>1?'s':'') : 'Aucun écart de chiffrage';
          $('revList').innerHTML = '';
          let limit = 0;
          function more() {
            $('revList').insertAdjacentHTML('beforeend',changes.slice(limit,limit+50).map(detail).join(''));
            limit += 50;
            $('revMore').innerHTML = limit < changes.length ? '<button type="button" class="btn">Afficher la suite</button>' : '';
          }
          $('revMore').onclick = more;
          more();
        }
        filter.onchange = display;
        display();
      } catch (error) {
        rootReport.innerHTML = error.quote ? review(error.quote,error.message) :
          '<p class="error" role="alert">'+esc(error.message)+'</p>';
      }
    }
    from.onchange = to.onchange = draw;
    modal.querySelector('[data-act=revSwap]').onclick = e => {
      e.stopPropagation();
      const old = from.value;
      from.value = to.value;
      to.value = old;
      draw();
    };
    draw();
  }
  function handle(k,el) {
    if (!['reviseQuote','compareQuote','revOpen','revFixTax','revFixDeductions'].includes(k)) return false;
    try {
      const ref = el?.dataset?.key ?? doc.ref;
      const source = docs.find(q=>q.ref===ref);
      check(source, 'Devis introuvable. Rouvrez la liste.');
      if (k === 'revFixTax' || k === 'revFixDeductions') {
        if (source !== doc || Sales.active()) useDoc(source);
        else closePanel();
        changeView(k === 'revFixTax' ? 'france' : 'variants');
      } else if (k === 'revOpen') useDoc(source);
      else if (k === 'reviseQuote') revision(source);
      else comparison(source);
    } catch (error) {
      show('Révision du devis','<p role="alert">'+esc(error.message)+'</p>');
    }
    return true;
  }
  return {handle,create,compatible,compare};
})();
