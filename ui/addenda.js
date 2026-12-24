'use strict';
// FAC-013. Le projet peut être imprimé avant accord. Seule la situation
// validée inscrit des postes acceptés dans le journal de ce marché.
const Addenda = (() => {
  const { check, sum } = SalesBook;
  const total = base => sum(base.taxes, t => t.ht);
  const input = (id, label, value, max, attrs = '') =>
    '<label>' + label + '<input id="ad' + id + '" maxlength="' + max + '" value="' +
    esc(value) + '" ' + attrs + '></label>';
  const option = (k, label, value) =>
    '<option value="' + esc(k) + '"' + (k === value ? ' selected' : '') + '>' + esc(label) + '</option>';
  const button = (id, label, cls = '') => '<button type="button" class="btn ' + cls +
    '" id="ad' + id + '">' + label + '</button>';
  function nextRef(extras) {
    const used = new Set(extras.map(x => x.ref));
    for (let n = 1; ; n++) {
      const ref = 'AVT-' + String(n).padStart(2, '0');
      if (!used.has(ref)) return ref;
    }
  }
  function estimate(x, basis = 0n) {
    const qty = scaled(x.q, 3), price = scaled(x.price, 2), rate = scaled(x.tax, 2);
    check(qty > 0n && price > 0n && rate >= 0n, 'Vérifiez la quantité, le prix unitaire et la TVA.');
    const ht = wasm.variant_net(qty, price, 0n);
    check(ht > 0n, 'Montant de l’avenant nul ou hors limites.');
    // La variation de TVA correspond au nouveau cumul moins l’ancien.
    // Sur un demi-centime, arrondir isolément le complément serait différent.
    const delta = x.reduction ? -ht : ht;
    const vatAt = n => {
      check(rate <= 10000n && n >= -9007199254740991n && n <= 9007199254740991n,
        'Base ou taux de TVA hors limites.');
      return wasm.progress_at(n, Number(rate));
    };
    return { ht: delta, tax: vatAt(basis + delta) - vatAt(basis) };
  }
  function sheet(q, x, basis = SalesBook.quotation(wasm, q).taxes.find(t => t.rate === x.tax)?.ht || 0n) {
    const { ht, tax } = estimate(x, basis);
    const reduction = x.reduction, sign = reduction ? -1n : 1n;
    check(/^[A-Z0-9][A-Z0-9._-]{0,31}$/.test(x.ref) && x.name, 'Indiquez une référence et une désignation.');
    return '<article class="page lh-page adPaper ' + documentAccent(q) + '" data-file="' +
      esc('Projet avenant ' + x.ref + ' ' + q.ref) + '"' + documentTone(q) + '>' +
      documentHeading(q, null, false, 'Projet d’avenant ' + x.ref) +
      '<p class="adLead">' + (reduction ? 'Moins-value sur le devis ' : 'Travaux complémentaires au devis ') + esc(q.ref) +
      ' · Simulation avant accord</p><table><thead><tr><th>' +
      (reduction ? 'Travaux à déduire' : 'Travaux proposés') + '</th><th>Quantité</th>' +
      '<th>PU HT</th><th>TVA</th><th>Montant HT</th></tr></thead><tbody><tr><td>' +
      esc(x.name) + '</td><td>' + esc(x.q + ' ' + x.unit) + '</td><td>' + monetary(sign * scaled(x.price, 2)) +
      '</td><td>' + esc(France.vatLabel(q, x.tax)) + '</td><td>' + monetary(ht) +
      '</td></tr></tbody></table><div class="adSum">' +
      (France.exempt(q) ? esc(France.vatNote(q, day())) : 'TVA sur l’avenant · ' + monetary(tax)) +
      '<strong>' + (reduction ? 'Moins-value ' : 'Supplément ') +
      (France.exempt(q) ? '' : 'TTC ') + monetary(ht + tax) + '</strong></div>' +
      '<p>Cette simulation porte sur le seul avenant proposé. Elle ne modifie pas le devis ' +
      'et ne constitue ni une facture ni une preuve d’accord.</p></article>';
  }
  function recap(q, base, extras, previous, added, chain) {
    if (!extras.length) return '';
    const original = SalesBook.quotation(wasm, q);
    const reductions = sum(base.rows, r => r.reduction ? r.net : 0n);
    const change = total(base) - total(original);
    const cell = (name, n) => '<div><small>' + name + '</small><strong>' + monetary(n) + '</strong></div>';
    return '<div class="adRecap">' + cell('Devis initial HT', total(original)) +
      cell('Avenants HT · ' + extras.length, change) +
      cell('Marché révisé HT', total(base)) + cell('Marché révisé TTC', base.gross) + '</div>' +
      (reductions ? '<p>Travaux complémentaires HT · ' + monetary(change - reductions) +
        ' &nbsp; Moins-values sur avenants HT · ' + monetary(reductions) + '</p>' : '') +
      (added && chain?.progress
        ? '<p>Sur le marché révisé, les travaux déjà facturés représentent ' +
          String(previous / 100).replace('.', ',') + ' %. Les montants des situations précédentes restent inchangés.</p>'
        : '');
  }

  // Une aide de saisie n'altère ni l'avancement ni le poste d'origine.
  // Réserver les reports effectués dans la situation en préparation sans
  // ajouter de champ au dossier ni déduire un lien d'un simple libellé.
  const sourceOf = new WeakMap();
  function sources(base, chain, added = [], index = -1) {
    const reserved = new Map(), list = [];
    for (const [i, x] of added.entries()) {
      if (i === index || !sourceOf.has(x)) continue;
      const id = sourceOf.get(x);
      reserved.set(id, (reserved.get(id) || 0n) - estimate(x).ht);
    }
    let position = 0;
    for (const row of base.rows) {
      if (row.note || row.deduction) continue;
      const id = position++;
      if (row.reduction) continue;
      const before = chain?.lineBps?.[id] ?? chain?.progress ?? 0;
      const net = row.net - (row.share || 0n);
      // Arrondir le cumul avant soustraction, comme dans la situation.
      const billed = wasm.progress_at(net, before);
      const held = reserved.get(id) || 0n;
      const remaining = net - billed - held;
      if (remaining > 0n)
        list.push({ id, name: row.name, group: row.group, tax: row.tax, net, billed, held, remaining });
    }
    return list;
  }
  function remainingMarket(q, base, chain, added, index) {
    // Les autres réductions sont réservées. Les compléments de cette
    // saisie ne relèvent pas le plafond par taux, mais font partie du marché.
    return sum(base.taxes, t => SalesBook.reductionLimit(wasm, q, chain, t.rate)) +
      sum(added.filter((_, i) => i !== index), y => estimate(y).ht);
  }
  function proposal(source, percent, limit, remaining) {
    check(source, 'Choisissez un poste du marché.');
    const fraction = scaled(percent, 2);
    check(fraction > 0n && fraction <= 10000n, 'Indiquez une part entre 0,01 % et 100 %.');
    const amount = wasm.progress_at(source.remaining, Number(fraction));
    check(amount > 0n, 'Cette part vaut moins d’un centime après arrondi.');
    check(amount <= limit, 'Le retrait dépasse le plafond HT à ce taux. Diminuez la part à retirer.');
    const adjusted = amount === remaining;
    check(!adjusted || amount > 1n, 'Conservez au moins 0,01 € HT à facturer sur le marché.');
    const name = 'Retrait · ' + source.name;
    return {
      name: name.length > 220 ? name.slice(0, 218).trimEnd() + '…' : name,
      price: Supply.eur(adjusted ? amount - 1n : amount), q: '1', unit: 'forfait', tax: source.tax,
      ...(adjusted ? { adjusted: true } : {}),
    };
  }

  // Un remplacement utilise deux postes ordinaires du journal. Leur lien
  // n'existe que pendant la préparation de la situation. Le cumul soldé
  // de l'ancien poste l'exclut des remplacements suivants.
  function amendmentTaxes(q, base) {
    return France.exempt(q) ? ['0'] : vat.filter(t => t !== '0' || base.taxes.some(x => x.rate === t));
  }
  function replacementSources(q, chain, added) {
    const base = chain?.base || SalesBook.quotation(wasm, q);
    const rows = base.rows.filter(r => !r.note && !r.deduction);
    const origin = q.groups.filter(g => !g.option).flatMap(g => g.rows.filter(r => !r.option));
    const variants = origin.filter((_, i) => !base.rows[i].note);
    return sources(base, chain, added).filter(p => !p.held).map(p => {
      const row = rows[p.id], before = chain?.lineBps?.[p.id] ?? chain?.progress ?? 0;
      const withdrawals = [...(chain?.extras || []), ...added].filter(x => x.reduction && x.tax === p.tax);
      return { ...p, before, row, withdrawals, variants: row.q ? variants[p.id]?.variants || [] : [] };
    });
  }
  function fromVariant(q, p, v) {
    const ordered = scaled(v.q, 3);
    const left = ordered - wasm.progress_at(ordered, p.before);
    check(left > 0n, 'Quantité restante trop faible. Renseignez la nouvelle prestation manuellement.');
    const disc = scaled(v.disc, 2), net = wasm.variant_net(left, scaled(v.price, 2), disc);
    check(net > 0n, 'Variante sans prix net positif. Renseignez la nouvelle prestation manuellement.');
    return { name: v.name, tax: France.tax(q, v),
      ...(disc ? { q: '1', unit: 'forfait', price: Supply.eur(net) }
        : { q: Supply.qty(left), unit: v.unit, price: v.price }) };
  }
  function swapPreview(q, chain, added, p, item) {
    check(p && !p.held, 'Choisissez un poste avec un reliquat encore disponible.');
    check(/^[A-Z0-9][A-Z0-9._-]{0,29}$/.test(item.ref), 'Indiquez une référence de 1 à 30 caractères.');
    check(!item.reduction && item.name && units.includes(item.unit), 'Précisez la nouvelle prestation et son unité.');
    const ref = item.ref + '-R';
    check(![...(chain?.extras || []), ...added].some(x => x.ref === item.ref || x.ref === ref),
      'La référence ou sa déclinaison de retrait est déjà utilisée.');
    const minus = { ref, name: ('Retrait · ' + p.name).slice(0, 220).trim(), reduction: true,
      q: '1', unit: 'forfait', tax: p.tax, price: Supply.eur(p.remaining), approved: item.approved, proof: item.proof };
    const base = chain?.base || SalesBook.quotation(wasm, q);
    check(amendmentTaxes(q, base).includes(item.tax), 'Choisissez un taux de TVA applicable au marché.');
    const available = SalesBook.reductionLimit(wasm, q, chain, p.tax) +
      sum(added.filter(y => y.tax === p.tax && y.reduction), y => estimate(y).ht);
    check(p.remaining <= available, 'Les autres retraits ne permettent plus de remplacer tout ce poste à ce taux.');
    const basis = rate => (base.taxes.find(t => t.rate === rate)?.ht || 0n) +
      sum(added.filter(y => y.tax === rate), y => estimate(y).ht);
    const removed = estimate(minus, basis(p.tax));
    const incoming = estimate(item, basis(item.tax) + (item.tax === p.tax ? removed.ht : 0n));
    const tax = removed.tax + incoming.tax, ht = removed.ht + incoming.ht;
    return { minus, item, ht, tax, gross: ht + tax, removed: removed.ht, incoming: incoming.ht };
  }
  function replacement(q, chain, added, rates, source, item, rate, date, checked) {
    const p = replacementSources(q, chain, added).find(x => x.id === source);
    const preview = swapPreview(q, chain, added, p, item);
    check(!p.withdrawals.length || checked, 'Vérifiez les retraits précédents pour éviter une double déduction.');
    const bps = scaled(rate, 2);
    check(bps >= 0n && bps <= 10000n, 'Indiquez un cumul de 0 à 100 % pour le nouveau poste.');
    const next = [...added, preview.minus, item];
    const market = SalesBook.amend(wasm, q, chain, next, date);
    const current = [...rates, 10000, Number(bps)];
    current[source] = 10000;
    SalesBook.lineProgress(market.base.rows, current, market.previous);
    sourceOf.set(preview.minus, source);
    return { next, market, current, preview };
  }
  function swapSheet(q, preview) {
    const { minus, item, ht, gross, tax, removed, incoming } = preview;
    const line = (x, amount) => '<tr><td>' + esc(x.ref + ' · ' + x.name) +
      '</td><td>' + esc(x.q + ' ' + x.unit) + '</td><td>' + monetary(scaled(x.price, 2) * (x.reduction ? -1n : 1n)) +
      '</td><td>' + esc(France.vatLabel(q, x.tax)) + '</td><td>' + monetary(amount) + '</td></tr>';
    return '<article class="page lh-page adPaper ' + documentAccent(q) + '" data-file="' +
      esc('Remplacement ' + item.ref + ' ' + q.ref) + '"' + documentTone(q) + '>' +
      documentHeading(q, null, false, 'Projet de remplacement ' + item.ref) +
      '<p class="adLead">Devis ' + esc(q.ref) + ' · Simulation avant accord</p>' +
      '<table><thead><tr><th>Travaux</th><th>Quantité</th><th>PU HT</th><th>TVA</th><th>Montant HT</th></tr></thead><tbody>' +
      line(minus, removed) + line(item, incoming) + '</tbody></table><div class="adSum">Variation HT · ' + monetary(ht) +
      ' · ' + (France.exempt(q) ? esc(France.vatNote(q, day())) : 'TVA · ' + monetary(tax)) +
      '<strong>Variation du marché ' + (France.exempt(q) ? '' : 'TTC ') + monetary(gross) +
      '</strong></div><p>Seule la part restant à facturer est remplacée. Les situations déjà établies sont inchangées. ' +
      'Cette proposition ne vaut ni accord ni facture.</p></article>';
  }
  function swap({ q, chain, added, rates, done, cancel, draft }) {
    const box = $('adEditor'), choices = replacementSources(q, chain, added);
    box.classList.remove('adMinus');
    box.hidden = false;
    box.oninput = null;
    box.project = () => { throw Error('Aucun poste à remplacer.'); };
    if (!choices.length) {
      box.innerHTML = '<p>Aucun poste restant à remplacer. Vérifiez les retraits en cours.</p>' + button('Cancel', 'Retour');
      $('adCancel').onclick = cancel;
      return;
    }
    const taxes = amendmentTaxes(q, chain?.base || SalesBook.quotation(wasm, q));
    const refs = [...(chain?.extras || []), ...added];
    const ref = nextRef([...refs, ...refs.filter(x => x.ref.endsWith('-R')).map(x => ({ref:x.ref.slice(0,-2)}))]);
    const numeric = 'inputmode="decimal" autocomplete="off"';
    box.innerHTML = '<div class="adHead"><h3>' + (draft ? 'Modifier le remplacement' : 'Remplacer le reste d’un poste') + '</h3></div>' +
      '<div class="adSwap"><label>Poste à retirer<select id="adFrom">' +
      choices.map(p => option(String(p.id), [p.group, p.name, monetary(p.remaining) + ' HT'].filter(Boolean).join(' · '), '')).join('') +
      '</select></label><label>Nouvelle prestation<select id="adChoice"></select></label></div>' +
      '<p id="adBasis"></p><p id="adVariant"></p><div id="adPrior" hidden><p></p><label>' +
      '<input type="checkbox" id="adCheck"> J’ai vérifié que ces travaux n’ont pas déjà été retirés.</label></div>' +
      '<div class="adGrid">' + input('Ref', 'Référence', ref, 30) +
      input('Name', 'Désignation de la nouvelle prestation', '', 220) +
      input('Qty', 'Nouvelle quantité', '1', 17, numeric) +
      '<label>Unité<select id="adUnit">' + units.map(u => option(u, u, 'forfait')).join('') + '</select></label>' +
      input('Price', 'Prix unitaire HT (€)', '', 17, numeric) +
      '<label>TVA<select id="adTax">' + taxes.map(t => option(t, France.vatLabel(q, t), '')).join('') + '</select></label></div>' +
      '<div id="adSwapPreview" aria-live="polite"></div><div class="adBar">' +
      button('Print', 'Imprimer le projet') + '</div><div class="adApproval">' +
      input('Approved', 'Date de l’accord', '', 10, 'type="date" min="' + esc(q.date) +
        '" max="' + esc($('saleDate').value) + '"') +
      input('Proof', 'Référence interne de l’accord', '', 240, 'placeholder="E-mail ou référence de signature"') +
      input('Rate', 'Nouveau cumul réalisé (%)', '0', 6, numeric) +
      '</div><p>L’ancien poste et son retrait sont portés ensemble à 100 % et se compensent sur la période. ' +
      'L’accord couvre les deux lignes. Vérifiez l’avancement du nouveau poste avant de valider la situation.</p>' +
      '<div id="adError" class="error" role="alert"></div><div class="adBar">' +
      button('Cancel', 'Annuler') + button('Insert', draft ? 'Mettre à jour les deux postes' : 'Intégrer les deux postes', 'primary') + '</div>';
    const value = id => $('ad' + id).value.trim();
    const read = () => ({ ref: value('Ref').toUpperCase(), name: value('Name'), q: value('Qty'), unit: value('Unit'),
      price: value('Price'), tax: value('Tax'), approved: value('Approved'), proof: value('Proof') });
    const error = msg => { $('adError').textContent = msg; };
    const source = () => choices.find(x => x.id === Number(value('From')));
    const preview = () => swapPreview(q, chain, added, source(), read());
    function render() {
      error('');
      const out = $('adSwapPreview');
      $('adPrint').disabled = $('adInsert').disabled = true;
      try {
        const x = preview();
        const cell = (label, amount) => '<div><small>' + label + '</small><strong>' + monetary(amount) + '</strong></div>';
        out.innerHTML = '<div class="adRecap">' + cell('Retrait ' + esc(x.minus.ref) + ' HT', x.removed) +
          cell('Nouvelle prestation HT', x.incoming) + cell('Écart HT', x.ht) +
          cell('Écart sur le marché TTC', x.gross) + '</div>';
        $('adPrint').disabled = false;
        $('adInsert').disabled = !$('adPrior').hidden && !$('adCheck').checked;
      } catch (e) { out.textContent = e.message; }
    }
    function populate() {
      const p = source(), v = value('Choice') && p.variants[Number(value('Choice'))];
      let fields = {name:'', q:'1', unit:'forfait', price:'', tax:p.tax};
      $('adVariant').textContent = '';
      if (v) {
        try {
          fields = fromVariant(q, p, v);
          check(taxes.includes(fields.tax), 'Taux de la variante indisponible sur ce marché. Vérifiez le taux de TVA.');
          $('adVariant').textContent = 'Proposition au prorata du reste de la variante, au millième d’unité. ' +
            (scaled(v.disc,2) ? 'Remise incluse dans un forfait net. ' : '') +
            'Vérifiez la quantité et le tarif convenus.';
        } catch (e) { $('adVariant').textContent = e.message; }
      }
      for (const [id, key] of Object.entries({Name:'name',Qty:'q',Unit:'unit',Price:'price',Tax:'tax'}))
        $('ad' + id).value = fields[key];
      $('adApproved').value = $('adProof').value = '';
      $('adRate').value = '0';
      render();
    }
    function choose() {
      const p = source();
      $('adChoice').innerHTML = option('', 'Saisie libre', '') +
        p.variants.map((v, i) => option(String(i), 'Variante · ' + v.name, '')).join('');
      $('adChoice').disabled = !p.variants.length;
      $('adBasis').textContent = 'Déjà facturé · ' + monetary(p.billed) + ' HT sur ' + monetary(p.net) +
        ' HT. Retrait de ' + monetary(p.remaining) + ' HT · ' + France.vatLabel(q, p.tax) + '.' +
        (rates[p.id] !== p.before ? ' Le cumul en préparation sur ce poste sera remplacé.' : '');
      $('adPrior').hidden = !p.withdrawals.length;
      $('adPrior').querySelector('p').textContent = 'Retraits au même taux à vérifier · ' +
        p.withdrawals.map(x => x.ref + ' · ' + x.name + ' (' + monetary(estimate(x).ht) + ' HT)').join(', ');
      $('adCheck').checked = false;
      populate();
    }
    box.oninput = e => {
      if (e.target.id === 'adFrom') return choose();
      if (e.target.id === 'adChoice') return populate();
      if (['adName','adTax','adUnit','adPrice','adQty','adRef'].includes(e.target.id)) {
        $('adApproved').value = $('adProof').value = '';
        if (e.target.id !== 'adRef') {
          $('adChoice').value = '';
          $('adVariant').textContent = '';
        }
      }
      render();
    };
    $('adCancel').onclick = cancel;
    box.project = () => swapSheet(q, preview());
    $('adPrint').onclick = () => {
      try { box.project(); window.print(); } catch (e) { error(e.message); }
    };
    $('adInsert').onclick = () => {
      try {
        const p = source();
        done(replacement(q, chain, added, rates, p.id, read(), value('Rate'), $('saleDate').value, $('adCheck').checked), p.id);
      } catch (e) { error(e.message); }
    };
    if (draft) $('adFrom').value = String(draft.source);
    choose();
    if (draft) {
      const fields = draft.item;
      for (const [id, key] of Object.entries({Ref:'ref',Name:'name',Qty:'q',Unit:'unit',
        Price:'price',Tax:'tax',Proof:'proof',Approved:'approved'}))
        $('ad' + id).value = fields[key];
      $('adRate').value = String(draft.rate / 100).replace('.', ',');
      render();
    }
    $('adFrom').focus();
  }

  function edit({ q, chain, added, index, rate, done, cancel }) {
    const box = $('adEditor'), date = $('saleDate').value;
    const existing = chain?.extras || [];
    const old = added[index], study = Sales.supply()?.progress?.studies.get(q.ref);
    const candidates = (study?.pending || study?.prior)?.extras || [];
    const base = chain?.base || SalesBook.quotation(wasm, q);
    const posts = sources(base, chain, added, index);
    const remaining = remainingMarket(q, base, chain, added, index);
    const rates = amendmentTaxes(q, base);
    const x = old || {
      ref: nextRef([...existing, ...added]), name: '', q: '1', unit: 'forfait',
      price: '', tax: rates.length === 1 ? rates[0] : '20', approved: '', proof: '',
    };
    const numeric = 'inputmode="decimal" autocomplete="off"';
    box.hidden = false;
    const kind = x.reduction ? 'reduction' : 'extra';
    box.innerHTML = '<div class="adHead"><h3>' + (old ? 'Modifier l’avenant' : 'Nouvel avenant') +
      '</h3><label>Nature de l’avenant<select id="adKind">' +
      option('extra', '+ Travaux complémentaires', kind) + option('reduction', '− Moins-value', kind) +
      '</select></label>' + (candidates.length && !old ? '<label>Reprendre une ligne de l’étude<select id="adStudy">' +
        option('', 'Saisie libre', '') + candidates.map((r, i) => option(String(i), r.name + ' · ' +
        monetary(BigInt(r.net)) + ' HT', '')).join('') + '</select></label>' : '') + '</div>' +
      '<div id="adHint" hidden><strong id="adAvailable" aria-live="polite"></strong>' +
      '<p>Indiquez une quantité et un prix positifs. À 100 %, toute la moins-value est déduite sur cette situation. ' +
      'Pour l’étaler, réduisez le cumul déduit. La situation doit rester positive et chaque base de TVA au moins nulle.</p></div>' +
      '<div id="adCalculator" hidden><div class="adCalcRow">' +
      '<label>Calculer depuis un poste<select id="adSource">' +
      option('', 'Saisie libre', '') + posts.map(p => option(String(p.id),
        [p.group, p.name, monetary(p.remaining) + ' HT restants', France.vatLabel(q, p.tax)].filter(Boolean).join(' · '), '')).join('') +
      '</select></label>' + input('Fraction', 'Part à retirer (%)', '100', 6, numeric) +
      button('Use', 'Reporter le montant') + '</div>' +
      '<p id="adSourceInfo" role="status"></p><p id="adReported" hidden></p></div>' +
      '<div class="adGrid">' +
      input('Ref', 'Référence unique', x.ref, 32) +
      input('Name', 'Désignation des travaux', x.name, 220, 'placeholder="Ex. Prolongement du mur"') +
      input('Qty', 'Quantité au marché', x.q, 17, numeric) +
      '<label>Unité<select id="adUnit">' + units.map(u => option(u, u, x.unit)).join('') + '</select></label>' +
      input('Price', 'Prix unitaire HT (€)', x.price, 17, numeric) +
      '<label>TVA<select id="adTax">' + rates.map(t => option(t, France.vatLabel(q, t), x.tax)).join('') + '</select></label>' +
      '</div><div class="adBar"><output id="adQuote" aria-live="polite"></output>' +
      button('Print', 'Imprimer le projet') + '</div><div class="adApproval">' +
      input('Approved', 'Date de l’accord', x.approved, 10, 'type="date" min="' + esc(q.date) + '" max="' + esc(date) + '"') +
      input('Proof', 'Référence interne de l’accord', x.proof, 240, 'placeholder="E-mail ou référence de signature"') +
      input('Rate', '<span id="adRateLabel">Cumul réalisé (%)</span>', String(rate / 100).replace('.', ','), 6, numeric) +
      '</div><p>Vérifiez l’accord du client avant d’intégrer ce poste. La référence interne reste dans le dossier. ' +
      'Pour plusieurs postes, utilisez une référence distincte par poste.</p><div id="adError" class="error" role="alert"></div>' +
      '<div class="adBar">' + button('Cancel', 'Annuler') + button('Insert', old ? 'Mettre à jour' : 'Intégrer à la situation', 'primary') +
      '</div>';
    const value = id => $('ad' + id).value.trim();
    const read = () => ({
      ref: value('Ref').toUpperCase(), name: value('Name'), q: value('Qty'), unit: value('Unit'),
      price: value('Price'), tax: value('Tax'), approved: value('Approved'), proof: value('Proof'),
      ...(value('Kind') === 'reduction' ? { reduction: true } : {}),
    });
    const error = msg => { $('adError').textContent = msg; };
    // Seuls le devis et les avenants déjà validés ouvrent un plafond.
    // Les autres réductions de cette saisie en consomment une partie.
    const limits = new Map();
    const basis = rate => (base.taxes.find(t => t.rate === rate)?.ht || 0n) +
      sum(added.filter((y, i) => i !== index && y.tax === rate), y => estimate(y).ht);
    function available(tax) {
      if (!limits.has(tax)) {
        const reserved = added.filter((y, i) => i !== index && y.reduction && y.tax === tax);
        limits.set(tax, SalesBook.reductionLimit(wasm, q, chain, tax) + sum(reserved, y => estimate(y).ht));
      }
      return limits.get(tax);
    }
    function checkLimit(item) {
      if (!item.reduction) return;
      const amount = -estimate(item).ht;
      check(amount <= available(item.tax), 'La moins-value dépasse le montant restant à facturer à ce taux de TVA.');
      check(amount < remaining, 'Conservez au moins 0,01 € HT à facturer pour valider une situation positive.');
    }
    let sourceId = sourceOf.get(old);
    function previewSource() {
      const choice = posts.find(p => String(p.id) === value('Source'));
      const info = $('adSourceInfo');
      $('adFraction').disabled = !choice;
      $('adUse').disabled = true;
      if (!choice) {
        info.classList.remove('adWarning');
        info.textContent = posts.length
          ? 'Le calcul utilise les cumuls de la dernière situation validée.'
          : 'Aucun poste du marché ne présente de reste HT.';
        return;
      }
      const limit = available(choice.tax);
      const unlinked = existing.some(y => y.reduction && y.tax === choice.tax) ||
        added.some((y, i) => i !== index && y.reduction && y.tax === choice.tax && !sourceOf.has(y));
      let label = 'Net HT ' + monetary(choice.net) + ' · Facturé ' + monetary(choice.billed) +
        (choice.held ? ' · Déjà reporté ' + monetary(choice.held) : '') +
        ' · Reste ' + monetary(choice.remaining) + ' · Plafond ' + monetary(limit) + '. ';
      info.classList.toggle('adWarning', unlinked);
      if (unlinked) label += 'Des retraits à ce taux sont sans lien au poste. Vérifiez les avenants pour éviter une double déduction. ';
      try {
        const proposed = proposal(choice, value('Fraction'), limit, remaining);
        if (proposed.adjusted) {
          info.classList.add('adWarning');
          label += 'Le retrait est réduit de 0,01 € HT pour garder une situation positive. Vérifiez ce montant avant accord. ';
        }
        info.textContent = label + 'Retrait proposé de ' + monetary(scaled(proposed.price, 2)) + ' HT.';
        $('adUse').disabled = false;
        return { choice, proposed };
      } catch (e) { info.textContent = label + e.message; }
    }
    $('adUse').onclick = () => {
      const result = previewSource();
      if (!result || value('Kind') !== 'reduction') return;
      const { choice, proposed } = result;
      $('adName').value = proposed.name;
      $('adQty').value = proposed.q;
      $('adUnit').value = proposed.unit;
      $('adPrice').value = proposed.price;
      $('adTax').value = proposed.tax;
      $('adProof').value = $('adApproved').value = '';
      sourceId = choice.id;
      const full = scaled(proposed.price, 2) === choice.remaining;
      $('adReported').hidden = false;
      $('adReported').textContent = 'Montant fixe reporté. Aucun lien au poste ne sera enregistré. ' +
        (proposed.adjusted ? 'Pour solder la période à 0,01 € HT, vérifiez que le poste et la déduction sont à 100 %.' :
          full ? 'Pour un retrait complet, vérifiez ensemble les cumuls du poste et de la moins-value. ' +
          'À 100 % sur les deux lignes, prévoyez aussi des travaux facturables sur la période.' :
          'Vérifiez les cumuls de travaux et la part de la moins-value à déduire sur cette période.');
      render();
    };
    function render() {
      error('');
      const item = read(), minus = !!item.reduction;
      box.classList.toggle('adMinus', minus);
      $('adHint').hidden = !minus;
      $('adCalculator').hidden = !minus;
      if (minus) previewSource();
      $('adRateLabel').textContent = minus ? 'Cumul déduit (%)' : 'Cumul réalisé (%)';
      $('adName').placeholder = minus ? 'Ex. Suppression du portillon' : 'Ex. Prolongement du mur';
      if ($('adStudy')) $('adStudy').closest('label').hidden = minus;
      if (minus) {
        try {
          const limit = available(item.tax);
          $('adAvailable').textContent = 'Plafond HT restant à ce taux · ' + monetary(limit) +
            (limit === remaining && remaining > 0n ? ' · Retrait maximal de ' + monetary(limit - 1n) +
              ' HT pour conserver une situation positive.' : '');
        } catch (e) { $('adAvailable').textContent = e.message; }
      }
      try {
        const { ht, tax } = estimate(item, basis(item.tax));
        $('adQuote').textContent = (minus ? 'Moins-value · ' : '') + monetary(ht) + ' HT · ' + monetary(ht + tax) + ' TTC';
      } catch {
        $('adQuote').textContent = 'Saisissez une quantité et un prix unitaire positifs.';
        return;
      }
      try { checkLimit(item); } catch (e) { error(e.message); }
    }
    const cumuls = { extra: '0', reduction: '100' };
    let direction = kind;
    $('adKind').onchange = () => {
      cumuls[direction] = value('Rate');
      direction = value('Kind');
      $('adRate').value = cumuls[direction];
      // Un accord de supplément ne vaut pas accord pour une déduction.
      $('adProof').value = $('adApproved').value = '';
      render();
    };
    box.oninput = e => {
      if (['adKind','adTax','adUnit','adPrice','adQty','adStudy'].includes(e.target.id)) {
        sourceId = undefined;
        $('adReported').hidden = true;
      }
      render();
    };
    if ($('adStudy')) $('adStudy').onchange = () => {
      const source = candidates[value('Study')];
      $('adName').value = source?.name || '';
      $('adQty').value = '1';
      $('adUnit').value = 'forfait';
      $('adPrice').value = source ? Supply.eur(BigInt(source.net)) : '';
      $('adRate').value = source ? Supply.eur(BigInt(source.rate)) : '0';
      $('adProof').value = $('adApproved').value = '';
      render();
    };
    $('adCancel').onclick = cancel;
    box.project = () => {
      const item = read();
      check(!existing.concat(added.filter((_, i) => i !== index)).some(y => y.ref === item.ref),
        'Cette référence est déjà utilisée.');
      checkLimit(item);
      return sheet(q, item, basis(item.tax));
    };
    $('adPrint').onclick = () => {
      try {
        const paper = box.project();
        pendingPrint = () => paper;
        try { window.print(); } finally { pendingPrint = null; }
      } catch (e) { error(e.message); }
    };
    $('adInsert').onclick = () => {
      try {
        const item = read(), next = added.slice(), bps = scaled(value('Rate'), 2);
        check(bps >= 0n && bps <= 10000n, 'Saisissez un cumul entre 0 et 100 %.');
        checkLimit(item);
        next[index] = item;
        const market = SalesBook.amend(wasm, q, chain, next, $('saleDate').value);
        if (item.reduction && sourceId != null) sourceOf.set(item, sourceId);
        done(next, market, Number(bps));
      } catch (e) { error(e.message); }
    };
    render();
    $('adName').focus();
  }
  return { edit, recap, sheet, sources, proposal, remainingMarket, swap, replacementSources, fromVariant, swapPreview, replacement };
})();
