'use strict';
// FAC-017 / FAC-020. Un marché référence ses devis. Les pièces, cumuls,
// règlements et règles d'arrondi restent ceux de chaque chaîne de situations.
const Markets = (() => {
  const {check, sum} = SalesBook;
  const total = (list, key) => sum(list, row => row[key]);
  const family = ref => ref.trim().toUpperCase().replace(/-R\d{2,}$/, '');
  const customer = q => JSON.stringify([q.business.trim(), q.france?.sellerId,
    q.client.trim(), France.contactKey(q)]);
  const account = (book, ref) => book.chains.get(ref)?.party || book.carried.get(ref)?.party || '';

  function context(rows, book, inventory) {
    const ordinary = new Set(), parties = new Map(), latest = new Map();
    for (const inv of book.papers.values()) {
      if (inv.kind === 'invoice') ordinary.add(inv.quote.ref);
      if (inv.kind === 'progress') latest.set(inv.quote.ref, inv.ref);
    }
    for (const {quote, party} of book.chains.values()) {
      const key = customer(quote);
      if (!parties.has(key)) parties.set(key, new Set());
      parties.get(key).add(party);
    }
    return {book, ordinary, parties, latest, inventory, byRef: new Map(rows.map(q => [q.ref,q]))};
  }
  function candidate(ctx, ref) {
    const q = ctx.byRef.get(ref), {book} = ctx;
    check(q, 'Devis du marché introuvable.');
    check(!q.direct && !q.corrects && !ctx.ordinary.has(ref),
      'Seuls les devis sans facture ordinaire ni remplacement peuvent entrer dans ce marché.');
    check(!book.successors.has(ref) && !q.tracking?.refused, 'Devis remplacé ou refusé.');
    const history = ctx.inventory?.touches?.get('quote:' + ref);
    check(!history || !FollowUp.declined(history),
      'Ce devis a été refusé. Rouvrez d’abord son suivi dans Échanges ou retirez-le du marché.');
    const key = customer(q), party = account(book, ref);
    check(party || !(ctx.parties.get(key)?.size > 1),
      'Plusieurs comptes pour ce client. Précisez le code tiers sur une situation ou un acompte.');
    const base = book.chains.get(ref)?.base || SalesBook.quotation(wasm, q);
    return {q, party, key, base, last:ctx.latest.get(ref), family:family(ref)};
  }
  function group(items) {
    check(items.every(x => x.key === items[0].key), 'Sélectionnez le même client et la même entreprise.');
    const unique = f => new Set(items.map(f).filter(Boolean));
    const accounts = unique(x => x.party);
    check(accounts.size <= 1, 'Les devis relèvent de comptes clients différents.');
    if (items.some(x => !x.party) && !items[0].q.france) {
      check(unique(x => x.q.clientEmail?.trim().toLowerCase()).size <= 1 &&
        unique(x => x.q.clientPhone?.replace(/[ .-]/g, '')).size <= 1,
        'Coordonnées contradictoires. Vérifiez le client et affectez un code tiers.');
    }
    check(new Set(items.map(x => x.family)).size === items.length,
      'Un seul indice du même devis est autorisé par marché.');
    return [...accounts][0] || '';
  }
  function resolve(m, ctx, used) {
    check(m && typeof m === 'object' && !Array.isArray(m) && Object.keys(m).length === 3 &&
      ['ref','name','quotes'].every(k => Object.hasOwn(m,k)), 'Marché incomplet ou champs inattendus.');
    check(typeof m.ref === 'string' && /^[A-Z0-9][A-Z0-9._-]{0,31}$/.test(m.ref),
      'Choisissez une référence de 1 à 32 caractères, en lettres majuscules et chiffres.');
    check(typeof m.name === 'string' && m.name && m.name.length <= 140 && m.name === m.name.trim() &&
      !/[\x00-\x1f\x7f]/.test(m.name), 'Donnez un nom au marché, en 140 caractères au plus.');
    check(Array.isArray(m.quotes) && m.quotes.length >= 2 && m.quotes.length <= ctx.byRef.size,
      'Sélectionnez au moins deux devis distincts.');
    const items = Array.from(m.quotes, ref => {
      check(!used.has(ref), 'Un devis ne peut figurer qu’une fois et dans un seul marché.');
      used.add(ref);
      return candidate(ctx, ref);
    });
    return {items, party:group(items)};
  }
  function validate(markets, rows, book, inventory) {
    check(Array.isArray(markets), 'Liste des marchés invalide.');
    if (!markets.length) return;
    const ctx = context(rows, book, inventory), used = new Set(), refs = new Set();
    for (const m of markets) {
      resolve(m,ctx,used);
      check(!refs.has(m.ref), 'Cette référence de marché existe déjà.');
      refs.add(m.ref);
    }
  }

  // Réutiliser les soldes ventilés sur les échéances. Un acompte reçu ne
  // diminue le solde d'une situation que lorsqu'il a effectivement été déduit.
  function position({q, last, base}, book, today) {
    if (last) return MarketStatement.report(book,last,today);
    const start = [total(base.taxes,'ht'), total(base.taxes,'vat'), base.gross];
    const advances = book.advancesOf(q.ref).map(a => ({ref:a.ref, date:a.date, received:a.gross, deducted:0n}));
    return {
      q, final:false, start, revised:start, remaining:start,
      amendments:[0n,0n,0n], deduction:[0n,0n,0n], billed:[0n,0n,0n],
      advances, received:total(advances,'received'), extras:[], stages:[], credits:[],
      deposit:0n, paid:0n, applied:0n, outstanding:0n, held:0n, pending:0n, overdue:0n, available:0n,
    };
  }
  // Les arrondis appartiennent à chaque chaîne. Additionner les taxes
  // des situations sans recalculer la TVA sur une assiette consolidée.
  function breakdown(s, items) {
    const groups = new Map(), issue = 'La ventilation de TVA du marché ne concorde pas.';
    for (const [i,line] of s.lines.entries()) {
      const byRate = new Map(items[i].base.taxes.map(t => [t.rate,
        {ht:0n,vat:0n,ttc:0n,remaining:t.ht}]));
      for (const {inv} of line.stages) {
        check(total(inv.taxes,'ht') === inv.ht && total(inv.taxes,'vat') === inv.vat &&
          total(inv.taxes,'ttc') === inv.gross,issue);
        for (const t of inv.taxes) {
          const bucket = byRate.get(t.rate);
          check(bucket && t.ht + t.vat === t.ttc,issue);
          bucket.ht += t.ht;
          bucket.vat += t.vat;
          bucket.ttc += t.ttc;
          bucket.remaining -= t.ht;
        }
        if (inv.deduction) byRate.get(inv.deduction.rate).remaining -= inv.deduction.amount;
      }
      for (const [rate,bucket] of byRate) {
        check(bucket.remaining >= 0n && (!line.final || !bucket.remaining),issue);
        const label = France.vatLabel(line.q,rate);
        const group = groups.get(label) || {label,rate,ht:0n,vat:0n,ttc:0n,remaining:0n};
        for (const k of ['ht','vat','ttc','remaining']) group[k] += bucket[k];
        groups.set(label,group);
      }
    }
    const taxes = [...groups.values()].sort((a,b) => vat.indexOf(a.rate) - vat.indexOf(b.rate) ||
      a.label.localeCompare(b.label,'fr'));
    check(['ht','vat','ttc'].every((k,i) => total(taxes,k) === s.billed[i]) &&
      total(taxes,'remaining') === s.remaining[0],issue);
    return taxes;
  }
  function report(market, rows, book, today) {
    const {items,party} = resolve(market,context(rows,book),new Set());
    const lines = items.map(x => ({...position(x,book,today), party:x.party}));
    const s = {market, lines, party, today, final:lines.every(x => x.final)};
    for (const k of ['start','amendments','revised','deduction','billed','remaining'])
      s[k] = [0,1,2].map(i => sum(lines,x => x[k][i]));
    for (const k of ['received','deposit','paid','applied','outstanding','held','pending','overdue','available'])
      s[k] = total(lines,k);
    check(s.billed.every((v,i) => v + s.remaining[i] === s.revised[i] + s.deduction[i]) &&
      s.billed[2] === s.deposit + s.paid + s.applied + s.outstanding && s.received >= s.deposit,
      'Les travaux ou les imputations du marché ne concordent pas.');
    s.taxes = breakdown(s,items);
    return s;
  }

  const status = x => x.final ? 'Facturation terminée' : x.stages.length ? 'En cours' :
    x.received ? 'Acompte reçu' : 'Sans situation';
  // Une ligne par devis, sans total ni duplication des versements communs.
  function csv(s) {
    const rows = [
      ['Marché','Intitulé','Date de contrôle','Client','Code tiers du devis','Devis','Travaux','État',
        ...['Devis initial','Avenants','Révisé','Déduction au solde','Facturé','Reste à réaliser']
          .flatMap(t => ['HT','TVA','TTC'].map(k => t + ' ' + k)),
        'Acomptes reçus TTC','Acomptes déduits TTC','Versements TTC','Avoirs imputés TTC',
        'Solde des situations TTC','Dont retenues','Dont retenues à confirmer','Dont échu hors retenues à confirmer',
        'Avoirs disponibles TTC'],
      ...s.lines.map(x => [s.market.ref,s.market.name,s.today,x.q.client,x.party,x.q.ref,x.q.title,status(x),...x.start,...x.amendments,...x.revised,
        ...x.deduction,...x.billed,...x.remaining,x.received,x.deposit,x.paid,x.applied,x.outstanding,
        x.held,x.pending,x.overdue,x.available]),
    ];
    return '\uFEFF' + rows.map(row => row.map(InvoiceBatch.cell).join(';')).join('\r\n') + '\r\n';
  }
  function download(s) {
    const a = document.createElement('a');
    a.download = 'BatiCraft-marche-' + s.market.ref + '.csv';
    a.href = URL.createObjectURL(new Blob([csv(s)], {type:'text/csv;charset=utf-8'}));
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 30000);
  }

  const button = (id,label,style='') => '<button type="button" class="btn ' + style +
    '" id="mk' + id + '">' + label + '</button>';
  function table(title, cols, rows, links) {
    if (!rows.length) return '';
    return '<div class="msTable" tabindex="0" role="region" aria-label="' + title +
      '"><table><caption>' + title + '</caption><thead><tr>' +
      cols.map(t => '<th scope="col">' + t + '</th>').join('') + '</tr></thead><tbody>' +
      rows.map(([first, ...rest],i) => '<tr><th scope="row">' + esc(first) + (links?.(i) || '') +
        '</th>' + rest.map(v => '<td>' + (typeof v === 'bigint' ? monetary(v) : esc(v)) +
          '</td>').join('') + '</tr>').join('') + '</tbody></table></div>';
  }
  function sheet(s, interactive = false) {
    const {market:m,lines} = s, q = lines[0].q;
    const card = (name,value) => '<div>' + name + '<strong>' + monetary(value) + '</strong></div>';
    const link = (x,k,label) => btn(k,label,'','saleLink mkLink','data-key="' + esc(x) + '"');
    const quotes = (f) => [...lines.map(x => [x.q.ref,...f(x)]), ['Total',...f(s)]];
    const stages = lines.flatMap(x => x.stages.map(t => t.inv));
    const state = s.final ? 'Facturation terminée' : 'Décompte provisoire';
    return '<article class="page lh-page msPaper mkPaper ' + documentAccent(q) + '" data-file="' +
      esc('Marché ' + m.ref + ' ' + s.today) + '"' + documentTone(q) + '>' +
      documentHeading(q,null,false,'Marché ' + m.ref,{name:m.name,date:s.today,party:s.party}) +
      '<p>' + lines.length + ' devis · ' + state + '</p>' +
      '<div class="msCards">' + card('Travaux facturés TTC',s.billed[2]) +
      card('Reste à réaliser HT',s.remaining[0]) + card('Reste à encaisser TTC',s.outstanding) + '</div>' +
      table('Travaux par devis', ['Devis','Travaux','État','Facturé HT','À réaliser HT','Facturé TTC'],
        lines.map(x => [x.q.ref,x.q.title,status(x),x.billed[0],x.remaining[0],x.billed[2]]), i => {
          if (!interactive) return '';
          const x = lines[i], last = x.stages.at(-1)?.inv;
          return (last ? link(last.ref,'marketStatement','Décompte') : '') +
            (x.final ? '' : '<button type="button" class="saleLink mkLink mkStart" data-ref="' +
              esc(x.q.ref) + '">' + (last ? 'Situation suivante' : 'Créer une situation') + '</button>');
        }) +
      table('Évolution du marché HT', ['Devis','Initial net','Avenants','Révisé','Déduction au solde','Net prévu'],
        quotes(x => [x.start[0],x.amendments[0],x.revised[0],x.deduction[0],x.revised[0]+x.deduction[0]])) +
      table('Avenants approuvés HT', ['Devis','Avenant','Accord','Travaux','Montant'],
        lines.flatMap(x => x.extras.map(a => [x.q.ref,a.ref,dateText(a.date),a.name,a.ht]))) +
      table('Synthèse du marché', ['Périmètre','HT','TVA','TTC'],
        [['Devis initiaux nets',...s.start],['Avenants',...s.amendments],['Marché révisé',...s.revised],
          ['Déductions au solde',...s.deduction],['Travaux facturés',...s.billed],['Reste à réaliser',...s.remaining]]) +
      table('Ventilation de TVA des travaux', ['Taux ou régime','HT facturé','TVA facturée','TTC facturé','HT à réaliser'],
        [...s.taxes.map(t => [t.label,t.ht,t.vat,t.ttc,t.remaining]),['Total',...s.billed,s.remaining[0]]]) +
      table('Situations de travaux', ['Situation','Devis','Date','Cumul du devis','TTC de la période','Solde TTC'],
        stages.map(i => [i.ref,i.quote.ref,dateText(i.date),i.percent + ' %',i.gross,i.balance]),
        interactive ? i => link(stages[i].ref,'invoiceRow','Ouvrir') : null) +
      table('Acomptes TTC', ['Devis','Reçus','Déduits','À déduire'],
        quotes(x => [x.received,x.deposit,x.received-x.deposit])) +
      table('Soldes des situations TTC', ['Devis','Facturé','Acomptes déduits','Versements','Avoirs imputés','Solde'],
        quotes(x => [x.billed[2],x.deposit,x.paid,x.applied,x.outstanding])) +
      table('Échéances encore ouvertes TTC', ['Devis','Solde','Dont retenues','Dont à confirmer','Dont échu¹'],
        quotes(x => [x.outstanding,x.held,x.pending,x.overdue])) +
      '<p>¹ Hors retenues à confirmer. Les acomptes reçus restent sur leur devis. Seules les sommes imputées ' +
      'diminuent le solde des situations. Les travaux à réaliser en sont exclus.</p>' +
      (s.available ? '<p class="msAlert">Avoirs disponibles sur ces situations · ' +
        monetary(s.available) + '. Vérifiez le compte client avant relance.</p>' : '') +
      '<p>État du journal, opérations à date future comprises. Chaque cumul concerne son propre devis ' +
      'à la date de sa situation. Ce récapitulatif ne vaut ni facture ni accord du client.</p></article>';
  }

  const alert = '<p id="mkError" class="error" role="alert"></p>';
  function dialog(title, body, actions) {
    show(title,body);
    modal.className = 'mkDialog';
    modal.insertAdjacentHTML('beforeend','<div class="actions">' + actions + '</div>');
  }
  function safe(f) {
    try { f(); }
    catch (e) {
      const field = modal.querySelector('#mkError');
      if (field) field.textContent = e.message;
      else show('Marchés multi-devis','<p role="alert">' + esc(e.message) + '</p>');
    }
  }
  function list(source) {
    const markets = Sales.markets(), ctx = context(docs,Sales.snapshot(),Sales.supply());
    dialog('Marchés multi-devis',
      '<p>Suivez les travaux et les paiements d’un même chantier. Chaque devis conserve ses propres situations.</p>' +
      (markets.length ? '<div class="mkList">' + markets.map(m => {
        const {items,party} = resolve(m,ctx,new Set());
        return '<button type="button" class="mkOpen" data-ref="' + esc(m.ref) + '"><span><strong>' +
          esc(m.ref + ' · ' + m.name) + '</strong><small>' + esc(items[0].q.client) +
          (party ? ' · ' + esc(party) : '') + ' · ' + items.length + ' devis</small></span><span>' +
          monetary(sum(items,x => x.base.gross)) + '<small>Marché révisé TTC</small></span></button>';
      }).join('') + '</div>' : '<div class="mkEmpty">Créez un marché avec au moins deux devis du même client.</div>') + alert,
      btn('close','Fermer','','btn') + button('New','Nouveau marché','ink'));
    $('mkNew').onclick = () => safe(() => edit(null,source));
    modal.querySelectorAll('.mkOpen').forEach(b => {
      b.onclick = () => safe(() => detail(markets.find(m => m.ref === b.dataset.ref)));
    });
  }
  function detail(m) {
    const s = report(m,docs,Sales.snapshot(),day());
    dialog('Décompte multi-devis · ' + m.ref, '<div id="mkPaper">' + sheet(s,true) + '</div>',
      button('Back','Marchés') + button('Edit','Modifier') + button('Unlink','Dissocier','danger') +
      '<div class="spacer"></div>' + button('Csv','Exporter en CSV') + button('Print','Imprimer / PDF','ink'));
    modal.classList.add('msDialog');
    $('mkBack').onclick = () => safe(() => list());
    $('mkEdit').onclick = () => safe(() => edit(m));
    $('mkUnlink').onclick = () => safe(() => unlink(m));
    $('mkCsv').onclick = () => download(s);
    $('mkPrint').onclick = () => {
      pendingPrint = () => sheet(s);
      try { window.print(); } finally { pendingPrint = null; }
    };
    modal.querySelectorAll('.mkStart').forEach(b => {
      b.onclick = () => safe(() => Sales.transfer(docs.find(q => q.ref === b.dataset.ref),'progress'));
    });
  }
  function unlink(m) {
    dialog('Dissocier le marché ' + m.ref + ' ?',
      '<p>Le regroupement « ' + esc(m.name) + ' » sera supprimé. Les devis, avenants, situations, ' +
      'acomptes et règlements resteront dans le dossier.</p>' + alert,
      button('Cancel','Annuler') + button('Confirm','Dissocier les devis','danger'));
    $('mkCancel').onclick = () => safe(() => detail(m));
    $('mkConfirm').onclick = () => safe(() => {
      Sales.saveMarkets(Sales.markets().filter(x => x.ref !== m.ref));
      list();
    });
  }

  function nextRef(markets) {
    const used = new Set(markets.map(m => m.ref));
    for (let n = 1; ; n++) {
      const ref = 'MAR-' + String(n).padStart(3,'0');
      if (!used.has(ref)) return ref;
    }
  }
  function edit(m, source) {
    const markets = Sales.markets(), ctx = context(docs,Sales.snapshot(),Sales.supply());
    const occupied = new Set(markets.filter(x => x.ref !== m?.ref).flatMap(x => x.quotes));
    // L'ordre de lecture des devis change dès qu'on en ouvre un. Un simple
    // renommage doit conserver l'ordre du décompte et son premier en-tête.
    const picks = new Map((m?.quotes || [source]).map((ref,i) => [ref,i]));
    const links = Sales.supply().parties, principal = source || m?.quotes[0];
    const site = links.get(principal) || principal;
    const sourceQuote = ctx.byRef.get(principal);
    const entries = docs.filter(q => !q.direct).map(q => {
      const linked = sourceQuote && (q.ref === site || links.get(q.ref) === site) &&
        customer(q) === customer(sourceQuote);
      let item, reason = '';
      try {
        check(!occupied.has(q.ref),'Déjà rattaché à un autre marché.');
        item = candidate(ctx,q.ref);
      } catch (e) { reason = e.message; }
      return {q,item,linked,reason,selected:!!item && picks.has(q.ref)};
    }).sort((a,b) => (picks.get(a.q.ref) ?? picks.size) - (picks.get(b.q.ref) ?? picks.size) ||
      Number(!!b.linked) - Number(!!a.linked));
    const suggest = entries.filter(e => e.linked).length > 1;
    dialog(m ? 'Modifier le marché ' + m.ref : 'Nouveau marché multi-devis',
      '<div class="fields mkFields"><label>Référence<input id="mkRef" maxlength="32" value="' +
      esc(m?.ref || nextRef(markets)) + '"' + (m ? ' readonly' : '') + '></label>' +
      '<label>Nom du marché<input id="mkName" maxlength="140" placeholder="Ex. Réfection de la cour" value="' +
      esc(m?.name || sourceQuote?.title?.trim() || '') + '"></label></div>' +
      '<p>Choisissez au moins deux devis du même client. Le rattachement fige les devis sans valoir accord. ' +
      'Vous pourrez modifier la sélection ou dissocier les devis sans toucher aux pièces de vente.</p>' +
      '<div class="mkBar"><input id="mkFind" type="search" aria-label="Filtrer les devis" placeholder="Devis, client ou chantier">' +
      (suggest ? button('Site','Ajouter les devis du chantier') : '') + button('Clear','Tout décocher') + '</div>' +
      '<div class="mkChoices">' + entries.map(({q,item,linked,selected,reason}) =>
        '<label><input type="checkbox" class="mkPick" value="' + esc(q.ref) + '" ' +
        (selected ? 'checked ' : '') + (item ? '' : 'disabled ') + '><span><b>' +
        esc(q.ref + ' · ' + q.title) + '</b><small>' +
        esc([q.client,item?.party,q.site,linked && suggest && 'Chantier ' + site].filter(Boolean).join(' · ')) +
        '</small><small class="mkReason">' + esc(reason) + '</small></span><strong>' +
        (item ? monetary(item.base.gross) : '—') + '</strong></label>').join('') +
      '<p id="mkEmpty" hidden>Aucun devis correspondant.</p></div>' +
      '<div id="mkSummary" role="status"></div>' + alert,
      button('Cancel','Annuler') + button('Save',m ? 'Enregistrer' : 'Créer le marché','ink'));
    const selected = () => entries.filter(e => e.input.checked).map(e => e.item);
    function disabled(items,item) {
      try { group([...items,item]); return ''; }
      catch (e) { return e.message; }
    }
    function refresh() {
      const chosen = selected();
      let available = 0;
      for (const e of entries) {
        if (!e.item) continue;
        const reason = e.input.checked ? '' : disabled(chosen,e.item);
        e.input.disabled = !!reason;
        e.input.parentElement.querySelector('.mkReason').textContent = reason;
        if (e.linked && !e.input.checked && !reason) available++;
      }
      if (suggest) $('mkSite').disabled = !available;
      $('mkSummary').textContent = chosen.length + ' devis sélectionné' + (chosen.length > 1 ? 's' : '') +
        ' · Marché révisé ' + monetary(sum(chosen,x => x.base.gross)) + ' TTC';
      $('mkError').textContent = '';
    }
    modal.querySelectorAll('.mkPick').forEach((input,i) => {
      entries[i].input = input;
      input.onchange = refresh;
    });
    $('mkFind').oninput = () => {
      const words = $('mkFind').value.trim().toLowerCase();
      for (const {q,input} of entries)
        input.parentElement.hidden = ![q.ref,q.title,q.client,q.site].join(' ').toLowerCase().includes(words);
      $('mkEmpty').hidden = entries.some(e => !e.input.parentElement.hidden);
    };
    $('mkClear').onclick = () => {
      for (const {input} of entries) input.checked = false;
      refresh();
    };
    if (suggest) $('mkSite').onclick = () => {
      const chosen = selected();
      for (const {linked,item,input} of entries) {
        if (linked && item && !input.checked && !disabled(chosen,item)) {
          input.checked = true;
          chosen.push(item);
        }
      }
      $('mkFind').value = '';
      $('mkFind').oninput();
      refresh();
    };
    $('mkCancel').onclick = () => safe(() => m ? detail(m) : list(source));
    $('mkSave').onclick = () => safe(() => {
      const updated = {ref:$('mkRef').value.trim().toUpperCase(),name:$('mkName').value.trim(),
        quotes:selected().map(x => x.q.ref)};
      const next = m ? markets.map(x => x.ref === m.ref ? updated : x) : [...markets,updated];
      Sales.saveMarkets(next);
      detail(updated);
    });
    refresh();
    $('mkFind').oninput();
    $('mkName').focus();
  }
  function handle(k, el) {
    if (k !== 'markets') return false;
    safe(() => {
      const source = el?.dataset?.key;
      const m = Sales.markets().find(x => x.quotes.includes(source));
      if (m) detail(m);
      else list(source);
    });
    return true;
  }
  return {validate,report,sheet,csv,handle};
})();
