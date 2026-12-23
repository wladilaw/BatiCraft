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
  function estimate(x) {
    const qty = scaled(x.q, 3), price = scaled(x.price, 2), rate = scaled(x.tax, 2);
    check(qty > 0n && price > 0n && rate >= 0n, 'Vérifiez la quantité, le prix unitaire et la TVA.');
    const ht = wasm.variant_net(qty, price, 0n);
    check(ht > 0n, 'Montant de l’avenant nul ou hors limites.');
    return { ht, tax: (ht * rate + 5000n) / 10000n };
  }
  function sheet(q, x) {
    const { ht, tax } = estimate(x);
    check(/^[A-Z0-9][A-Z0-9._-]{0,31}$/.test(x.ref) && x.name, 'Indiquez une référence et une désignation.');
    return '<article class="page lh-page adPaper ' + documentAccent(q) + '" data-file="' +
      esc('Projet avenant ' + x.ref + ' ' + q.ref) + '"' + documentTone(q) + '>' +
      documentHeading(q, null, false, 'Projet d’avenant ' + x.ref) +
      '<p class="adLead">Travaux complémentaires au devis ' + esc(q.ref) +
      ' · Simulation avant accord</p><table><thead><tr><th>Travaux proposés</th><th>Quantité</th>' +
      '<th>PU HT</th><th>TVA</th><th>Montant HT</th></tr></thead><tbody><tr><td>' +
      esc(x.name) + '</td><td>' + esc(x.q + ' ' + x.unit) + '</td><td>' + monetary(scaled(x.price, 2)) +
      '</td><td>' + esc(France.vatLabel(q, x.tax)) + '</td><td>' + monetary(ht) +
      '</td></tr></tbody></table><div class="adSum">' +
      (France.exempt(q) ? esc(France.vatNote(q, day())) : 'TVA sur le complément · ' + monetary(tax)) +
      '<strong>Supplément ' + (France.exempt(q) ? '' : 'TTC ') + monetary(ht + tax) + '</strong></div>' +
      '<p>Cette simulation porte sur le seul complément proposé. Elle ne modifie pas le devis ' +
      'et ne constitue ni une facture ni une preuve d’accord.</p></article>';
  }
  function recap(q, base, extras, previous, added, chain) {
    if (!extras.length) return '';
    const original = SalesBook.quotation(wasm, q);
    const cell = (name, n) => '<div><small>' + name + '</small><strong>' + monetary(n) + '</strong></div>';
    return '<div class="adRecap">' + cell('Devis initial HT', total(original)) +
      cell('Avenants HT · ' + extras.length, total(base) - total(original)) +
      cell('Marché révisé HT', total(base)) + cell('Marché révisé TTC', base.gross) + '</div>' +
      (added && chain?.progress
        ? '<p>Sur le marché révisé, les travaux déjà facturés représentent ' +
          String(previous / 100).replace('.', ',') + ' %. Les montants des situations précédentes restent inchangés.</p>'
        : '');
  }

  function edit({ q, chain, added, index, rate, done, cancel }) {
    const box = $('adEditor'), date = $('saleDate').value;
    const existing = chain?.extras || [];
    const old = added[index], study = Sales.supply()?.progress?.studies.get(q.ref);
    const candidates = (study?.pending || study?.prior)?.extras || [];
    const rates = France.exempt(q) ? ['0'] : vat.filter(t => t !== '0');
    const x = old || {
      ref: nextRef([...existing, ...added]), name: '', q: '1', unit: 'forfait',
      price: '', tax: rates.length === 1 ? rates[0] : '20', approved: '', proof: '',
    };
    const numeric = 'inputmode="decimal" autocomplete="off"';
    box.hidden = false;
    box.innerHTML = '<div class="adHead"><h3>' + (old ? 'Modifier le poste' : 'Travaux complémentaires') +
      '</h3>' + (candidates.length && !old ? '<label>Reprendre une ligne de l’étude<select id="adStudy">' +
        option('', 'Saisie libre', '') + candidates.map((r, i) => option(String(i), r.name + ' · ' +
        monetary(BigInt(r.net)) + ' HT', '')).join('') + '</select></label>' : '') + '</div>' +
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
      input('Rate', 'Cumul réalisé (%)', String(rate / 100).replace('.', ','), 6, numeric) +
      '</div><p>Vérifiez l’accord du client avant d’intégrer ce poste. La référence interne reste dans le dossier. ' +
      'Pour plusieurs postes, utilisez une référence distincte par poste.</p><div id="adError" class="error" role="alert"></div>' +
      '<div class="adBar">' + button('Cancel', 'Annuler') + button('Insert', old ? 'Mettre à jour' : 'Intégrer à la situation', 'primary') +
      '</div>';
    const value = id => $('ad' + id).value.trim();
    const read = () => ({
      ref: value('Ref').toUpperCase(), name: value('Name'), q: value('Qty'), unit: value('Unit'),
      price: value('Price'), tax: value('Tax'), approved: value('Approved'), proof: value('Proof'),
    });
    const error = msg => { $('adError').textContent = msg; };
    function render() {
      error('');
      try {
        const { ht, tax } = estimate(read());
        $('adQuote').textContent = monetary(ht) + ' HT · ' + monetary(ht + tax) + ' TTC';
      } catch {
        $('adQuote').textContent = 'Saisissez la quantité et le prix du complément.';
      }
    }
    box.oninput = render;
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
      return sheet(q, item);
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
        next[index] = item;
        const market = SalesBook.amend(wasm, q, chain, next, $('saleDate').value);
        done(next, market, Number(bps));
      } catch (e) { error(e.message); }
    };
    render();
    $('adName').focus();
  }
  return { edit, recap, sheet };
})();
