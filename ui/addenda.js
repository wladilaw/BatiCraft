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
    const vatAt = n => n < 0n ? -vatAt(-n) : (n * rate + 5000n) / 10000n;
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
      const billed = (net * BigInt(before) + 5000n) / 10000n;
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
    const amount = (source.remaining * fraction + 5000n) / 10000n;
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

  function edit({ q, chain, added, index, rate, done, cancel }) {
    const box = $('adEditor'), date = $('saleDate').value;
    const existing = chain?.extras || [];
    const old = added[index], study = Sales.supply()?.progress?.studies.get(q.ref);
    const candidates = (study?.pending || study?.prior)?.extras || [];
    const base = chain?.base || SalesBook.quotation(wasm, q);
    const posts = sources(base, chain, added, index);
    const remaining = remainingMarket(q, base, chain, added, index);
    const rates = France.exempt(q) ? ['0'] : vat.filter(t => t !== '0' || base.taxes.some(x => x.rate === t));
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
  return { edit, recap, sheet, sources, proposal, remainingMarket };
})();
