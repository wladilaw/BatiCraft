'use strict';
// AOF-001 et DEV-008 · Échanges CSV locaux. La trame d’origine est conservée
// pendant la consultation. Pas de connexion à une place de marché ni de lecteur BIMétré.
const Tender = (() => {
  const { check } = SalesBook;
  const max = 9007199254740991n;
  const samples = {
    tenderExample: [
      'Lot;Type;Référence;Désignation;Unité;Quantité;PU HT;Montant HT',
      'Préparation;Poste;PRE-01;Protection des sols;forfait;3;;',
      'Préparation;Texte;;Conserver le passage libre.;;;;',
      'Préparation;Poste;PRE-02;Dépose du revêtement;m²;12,5;;',
    ],
    tenderMetric: [
      'Lot;Référence;Désignation;Unité;Quantité;PU HT',
      'Isolation;ISO-80;Panneaux isolants;u;36;21,70',
      'Revêtement;SOL-01;Parquet contrecollé;m²;12,5;52,00',
      'Revêtement;SOL-02;Plinthes;ml;10;17,20',
    ],
  };
  const names = {
    lot: ['lot', 'tranche', 'section'],
    kind: ['type', 'nature'],
    ref: ['reference', 'ref', 'code', 'poste', 'repere', 'codearticle'],
    name: ['designation', 'libelle', 'description', 'intitule', 'ouvrage'],
    unit: ['unite', 'u'],
    qty: ['quantite', 'qte', 'q', 'qt'],
    price: ['pu', 'puht', 'prixht', 'prixunitaire', 'prixunitaireht', 'prixdeventeht'],
    tax: ['tva', 'tauxtva'],
    total: ['montantht', 'totalht', 'ptht'],
  };
  const clean = (s) =>
    s
      .normalize('NFD')
      .replace(/\p{M}/gu, '')
      .toLowerCase()
      .replace(/[\s_€%./-]/g, '');
  const isoUnit = (s) =>
    ({ m2: 'm²', m3: 'm³', m: 'ml', unite: 'u', piece: 'u', heure: 'h', j: 'jour', ft: 'forfait' })[
      clean(s)
    ] || clean(s);
  const number = (s, digits) =>
    scaled(
      /^\d{1,3}(?:[ \u00A0\u202F]\d{3})+(?:[,.]\d+)?$/.test(s)
        ? s.replace(/[ \u00A0\u202F]/g, '')
        : s,
      digits,
    );
  const isNote = (r) =>
    r.textOnly === true &&
    r.ref === '' &&
    r.unit === 'forfait' &&
    scaled(r.q, 3) === 1000n &&
    scaled(r.price, 2) === 0n &&
    scaled(r.disc, 2) === 0n;
  function cells(source, sep, no) {
    const row = [];
    let field = '',
      inQuote = false,
      closed = false;
    const finish = () => {
      row.push(field.trim().replace(/^'(?=[=+@'\-])/, ''));
      field = '';
      closed = false;
    };
    for (let i = 0; i < source.length; i++) {
      const c = source[i];
      if (inQuote) {
        if (c !== '"') field += c;
        else if (source[i + 1] === '"') {
          field += '"';
          i++;
        } else {
          inQuote = false;
          closed = true;
        }
      } else if (c === sep) finish();
      else if (c === '"' && !field && !closed) inQuote = true;
      else {
        check(!closed && c !== '"', 'Ligne ' + no + ' · Vérifiez les guillemets.');
        field += c;
      }
    }
    check(!inQuote, 'Ligne ' + no + ' · Guillemet non fermé ou cellule sur plusieurs lignes.');
    finish();
    return row;
  }
  function parse(text, defaultTax = '20') {
    check(typeof text === 'string' && text.length <= 2000000, 'Limitez le fichier à 2 Mo.');
    check(vat.includes(defaultTax), 'Sélectionnez un taux de TVA valide.');
    const source = text.replace(/^\uFEFF/, '').trimEnd();
    check(
      !/[\x00-\x08\x0b\x0c\x0e-\x1f\x7f\ufffd]/.test(source),
      'Enregistrez le fichier en UTF-8, sans caractères de contrôle.',
    );
    const incoming = source.split(/\r\n|\n|\r/);
    const first = incoming.findIndex((s) => s.trim());
    check(first >= 0, 'Collez votre tableau avec les titres de colonnes.');
    const sep = incoming[first].includes('\t') ? '\t' : ';';
    check(incoming[first].length <= 8192, 'En-tête trop long.');
    const header = cells(incoming[first], sep, first + 1),
      map = {};
    check(header.length <= 60, 'Limitez le tableau à 60 colonnes.');
    header.forEach((v, i) => {
      const key = Object.keys(names).find((k) => names[k].includes(clean(v)));
      if (!key) return;
      check(map[key] === undefined, 'La colonne « ' + v + ' » est présente deux fois.');
      map[key] = i;
    });
    check(
      ['name', 'qty', 'unit'].every((k) => map[k] !== undefined),
      'Titres requis : Désignation, Quantité et Unité. Utilisez des tabulations ou des points-virgules.',
    );
    const rows = [];
    let lot = 'Consultation',
      posts = 0;
    for (let i = first + 1; i < incoming.length; i++) {
      const no = i + 1;
      if (!incoming[i].trim()) continue;
      const err = (message) => 'Ligne ' + no + ' · ' + message;
      check(
        incoming[i].length <= 8192 && rows.length < 1500,
        err('Limite de 1 500 lignes et 8 192 caractères par ligne.'),
      );
      const data = cells(incoming[i], sep, no);
      if (!data.some(Boolean)) continue;
      check(data.length <= header.length, err('Trop de colonnes.'));
      while (data.length < header.length) data.push('');
      const field = (k) => data[map[k]] || '';
      const name = field('name'),
        ref = field('ref'),
        raw = clean(field('kind'));
      const note = raw === 'texte' || raw === 'textelibre',
        section = raw === 'lot' || raw === 'tranche';
      check(
        note ||
          section ||
          [
            '',
            'poste',
            'ligne',
            'article',
            'ouvrage',
            'fourniture',
            'maind’œuvre',
            "maind'oeuvre",
            'prestation',
            'f',
            'o',
            'm',
            'd',
            'r',
            'a',
          ].includes(raw),
        err('Type inconnu. Indiquez Poste, Texte ou Lot.'),
      );
      check(
        name.length > 0 && name.length <= 220 && ref.length <= 140,
        err('Vérifiez la désignation (1 à 220 caractères) et la référence (140 maximum).'),
      );
      lot = section ? name : field('lot') || lot;
      check(lot.length <= 140, err('Nom de lot trop long.'));
      if (note || section) {
        check(
          !['qty', 'price', 'unit', 'total'].some(field),
          err('Laissez unité, quantité, prix et montant vides pour un texte ou un lot.'),
        );
        rows.push({ no, data, lot, name, kind: note ? 'note' : 'section' });
        continue;
      }
      const unit = isoUnit(field('unit')),
        qty = number(field('qty'), 3);
      check(
        units.includes(unit),
        err('Unité non reconnue. Unités disponibles : ' + units.join(', ') + '.'),
      );
      check(qty > 0n, err('Quantité positive attendue, avec trois décimales au plus.'));
      const rate = number((field('tax') || defaultTax).replace(/%$/, ''), 2);
      const tax = vat.find((v) => scaled(v, 2) === rate);
      check(tax !== undefined, err('Taux de TVA inconnu.'));
      const price = field('price').replace(/€$/, '').trim();
      check(
        !field('price') || (price && number(price, 2) >= 0n),
        err('Prix HT invalide. Saisissez un montant ou laissez la cellule vide.'),
      );
      rows.push({
        no,
        data,
        lot,
        kind: 'post',
        name,
        ref,
        unit,
        qty,
        tax,
        price: price ? Supply.eur(number(price, 2)) : '',
      });
      posts++;
    }
    check(posts > 0, 'Ajoutez au moins un poste avec une quantité et une unité.');
    return { header, map, rows, posts };
  }
  function evaluate(sheet, prices, zero = false) {
    check(prices.length === sheet.posts, 'Vérifiez le nombre de prix.');
    let total = 0n,
      index = 0;
    const rows = sheet.rows.map((row) => {
      if (row.kind !== 'post') return row;
      const input = prices[index++].trim();
      const p = zero && !input ? 0n : number(input, 2);
      check(
        p >= 0n,
        'Ligne ' +
          row.no +
          ' · Prix HT manquant ou incorrect. Saisissez un montant positif ou nul avec deux décimales au plus.',
      );
      const amount = Supply.line(row.qty, p);
      total += amount;
      check(total <= max, 'Montant total hors limites.');
      return { ...row, price: Supply.eur(p), amount };
    });
    return { ...sheet, rows, total };
  }
  function csvCell(value) {
    const s = String(value);
    return '"' + (/^[=+@'\-\t\r\n]/.test(s) ? "'" : '') + s.replace(/"/g, '""') + '"';
  }
  function response(sheet) {
    const header = [...sheet.header],
      map = { ...sheet.map };
    for (const [field, title] of [
      ['price', 'PU HT'],
      ['total', 'Montant HT'],
    ]) {
      if (map[field] === undefined) {
        map[field] = header.length;
        header.push(title);
      }
    }
    const rows = sheet.rows.map((row) => {
      const data = [...row.data];
      while (data.length < header.length) data.push('');
      if (row.kind === 'post') {
        data[map.price] = row.price;
        data[map.total] = Supply.eur(row.amount);
      }
      return data;
    });
    return (
      '\uFEFF' + [header, ...rows].map((row) => row.map(csvCell).join(';')).join('\r\n') + '\r\n'
    );
  }
  function groups(sheet) {
    const output = [];
    for (const row of sheet.rows) {
      if (row.kind === 'section' || output.at(-1)?.name !== row.lot) output.push(group(row.lot));
      if (row.kind === 'section') continue;
      const entry =
        row.kind === 'note'
          ? {
              ...line(),
              textOnly: true,
              name: row.name,
              unit: 'forfait',
              tax: '0',
              labour: '0',
              supplies: '0',
              fees: '0',
            }
          : {
              ...line(),
              name: row.name,
              ref: row.ref,
              q: Supply.qty(row.qty),
              unit: row.unit,
              price: row.price,
              tax: row.tax,
            };
      output.at(-1).rows.push(entry);
      check(output.at(-1).rows.length <= 500, 'Limitez chaque lot à 500 lignes.');
    }
    return output;
  }

  let pending;
  function message(text) {
    const area = $('tenderError');
    if (!area) return tell(text);
    area.textContent = text;
    if (text) area.scrollIntoView?.({ block: 'center' });
  }
  function open() {
    pending = { quote: doc };
    show(
      'Consultation et lignes de devis',
      '<div class="tenderPanel"><p><b>' +
        esc(doc.ref) +
        '</b> · Collez un tableau ou ouvrez un CSV UTF-8 de 2 Mo maximum. Les colonnes sont séparées par une tabulation ou un point-virgule.</p>' +
        '<div class="tenderActions"><label>Fichier local<input id="tenderFile" type="file" accept=".csv,.txt,.tsv"></label>' +
        btn('tenderExample', 'Exemple de DPGF', 'file', 'btn') +
        btn('tenderMetric', 'Exemple de métré CSV', 'ruler', 'btn') +
        '</div>' +
        '<label>Tableau avec en-têtes<textarea id="tenderSource" spellcheck="false" rows="6" placeholder="Lot;Type;Référence;Désignation;Unité;Quantité;PU HT"></textarea></label>' +
        '<details><summary>Colonnes acceptées</summary><p>Utilisez au minimum Désignation, Unité et Quantité. Ajoutez Lot, Type (Poste, Texte ou Lot), Référence, PU HT, TVA et Montant HT selon votre besoin. Une ligne Texte ne porte ni quantité ni prix. Utilisez une ligne par poste.</p>' +
        '<p>La réponse CSV conserve les colonnes supplémentaires et leur contenu. Les montants HT sont recalculés. Pour Excel ou un outil de métré, exportez d’abord un CSV. Les fichiers BIMétré et les classeurs ne sont pas lus directement.</p></details>' +
        '<div class="tenderActions"><label>TVA si absente<select id="tenderVat">' +
        options(vat, '20', ' %') +
        '</select></label>' +
        btn('tenderPreview', 'Contrôler les lignes', 'eye', 'btn primary') +
        '</div>' +
        '<p role="alert" class="error" id="tenderError"></p><div id="tenderReview"></div></div>',
      'tenderApply',
      'Ajouter au devis',
      true,
    );
    modal.className = 'tenderDialog';
    const picker = $('tenderFile');
    $('tenderSource').oninput = changed;
    $('tenderVat').onchange = changed;
    picker.onchange = async () => {
      const f = picker.files[0];
      if (!f) return;
      const reading = {};
      pending.reading = reading;
      try {
        check(f.size <= 2000000, 'Choisissez un CSV de 2 Mo maximum.');
        check(/\.(csv|tsv|txt)$/i.test(f.name), 'Ouvrez un fichier CSV, TSV ou TXT.');
        const bytes = await f.arrayBuffer();
        if (picker !== $('tenderFile') || pending.reading !== reading) return;
        let text;
        try {
          text = new TextDecoder('utf-8', { fatal: true }).decode(bytes);
        } catch {
          throw Error('Fichier illisible. Enregistrez-le en UTF-8 avant de recommencer.');
        }
        $('tenderSource').value = text;
        changed();
        preview();
      } catch (error) {
        if (picker === $('tenderFile')) message(error.message);
      } finally {
        picker.value = '';
      }
    };
    changed();
  }
  function changed() {
    delete pending.reading;
    pending.sheet = null;
    message('');
    $('tenderReview').replaceChildren();
    modal.querySelector('[data-act=tenderApply]').disabled = true;
  }
  function preview() {
    if (pending.sheet) {
      update();
      return;
    }
    const sheet = parse($('tenderSource').value, $('tenderVat').value);
    const locked = Sales.locked();
    pending.sheet = sheet;
    const rows = sheet.rows.map((r) => {
      const first = '<tr><td>' + r.no + '</td><td>' + esc(r.lot) + '</td>';
      if (r.kind !== 'post')
        return (
          first +
          '<td colspan="5"><em>' +
          esc(r.kind === 'section' ? 'Lot' : 'Texte') +
          ' · ' +
          esc(r.name) +
          '</em></td></tr>'
        );
      return (
        first +
        '<td>' +
        esc(r.name) +
        '<small>' +
        esc(r.ref) +
        '</small></td><td>' +
        esc(Supply.qty(r.qty) + ' ' + r.unit) +
        '</td><td>' +
        esc(France.tax(doc, r)) +
        ' %</td><td>' +
        '<input class="tenderPrice" inputmode="decimal" maxlength="17" aria-label="Prix HT de la ligne ' +
        r.no +
        '" value="' +
        esc(r.price) +
        '"></td><td><output class="tenderAmount"></output></td></tr>'
      );
    });
    $('tenderReview').innerHTML =
      '<h3>' +
      sheet.posts +
      ' poste(s) à chiffrer</h3>' +
      '<div class="hubScroll" role="region" aria-label="Postes de la consultation" tabindex="0"><table class="hubTable"><thead><tr>' +
      ['N°', 'Lot', 'Désignation', 'Quantité', 'TVA devis', 'PU HT (€)', 'Montant HT']
        .map((h) => '<th scope="col">' + h + '</th>')
        .join('') +
      '</tr></thead><tbody>' +
      rows.join('') +
      '</tbody></table></div>' +
      '<div class="tenderActions"><output id="tenderTotal" aria-live="polite"></output>' +
      btn('tenderExport', 'Télécharger la réponse CSV', 'download', 'btn') +
      '</div>' +
      '<p>La réponse reprend uniquement le tableau importé, dans le même ordre, avec les prix et les montants HT recalculés. Les autres colonnes, y compris les commentaires éventuels, sont conservées. Aucun envoi.</p>' +
      (locked
        ? '<p>Ce devis est verrouillé. Dupliquez-le pour y ajouter les lignes.</p>'
        : '<p>Vérifiez la TVA et les prix de vente. L’ajout crée de nouveaux lots à la fin du devis. Les textes libres sont enregistrés à 0 €.</p>' +
          '<label class="tenderCheck"><input id="tenderZero" type="checkbox">Importer les prix manquants à 0 € dans le devis uniquement</label>');
    modal.querySelector('[data-act=tenderApply]').disabled = !!locked;
    $('tenderReview').oninput = update;
    update();
    $('tenderReview').scrollIntoView?.({ block: 'start' });
  }
  const fields = () => [...modal.querySelectorAll('.tenderPrice')];
  function update() {
    message('');
    let incomplete = 0,
      total = 0n,
      index = 0;
    const prices = fields(),
      amounts = modal.querySelectorAll('.tenderAmount');
    for (const row of pending.sheet.rows) {
      if (row.kind !== 'post') continue;
      const field = prices[index],
        p = number(field.value.trim(), 2);
      let amount = null;
      if (p >= 0n)
        try {
          amount = Supply.line(row.qty, p);
        } catch {
          amount = null;
        }
      field.setAttribute('aria-invalid', String(!!field.value && amount === null));
      if (amount === null) incomplete++;
      else total += amount;
      amounts[index++].textContent = monetary(amount);
    }
    $('tenderTotal').textContent = incomplete
      ? incomplete + ' prix à compléter'
      : 'Total HT · ' + monetary(total);
  }
  function verified(importing) {
    check(pending?.sheet && pending.quote === doc, 'Contrôlez à nouveau le tableau.');
    return evaluate(
      pending.sheet,
      fields().map((el) => el.value),
      importing && $('tenderZero')?.checked,
    );
  }
  function saveFile() {
    const sheet = verified(false);
    message('');
    const anchor = document.createElement('a');
    anchor.download = 'Reponse-' + doc.ref.replace(/[^A-Za-z0-9._-]/g, '-') + '.csv';
    anchor.href = URL.createObjectURL(
      new Blob([response(sheet)], { type: 'text/csv;charset=utf-8' }),
    );
    anchor.click();
    setTimeout(() => URL.revokeObjectURL(anchor.href), 10000);
  }
  function validateQuote(candidate) {
    check(
      valid(candidate),
      'Vérifiez les libellés, les quantités et la limite de 100 lots et 1 500 lignes par devis.',
    );
    wasm.reset();
    for (const g of candidate.groups)
      for (const r of g.rows) {
        const net = wasm.add(
          scaled(r.q, 3),
          scaled(r.price, 2),
          scaled(r.disc, 2),
          scaled(France.tax(candidate, r), 2),
          Number(g.option || r.option),
        );
        check(net >= 0n, 'Vérifiez les lignes existantes et les montants à importer.');
      }
    for (const option of [0, 1])
      check(wasm.total(option, 2) >= 0n, 'Le total du devis dépasse la capacité de calcul.');
  }
  function apply() {
    check(!Sales.locked(), 'Ce devis est verrouillé. Dupliquez-le pour ajouter des lignes.');
    const sheet = verified(true);
    const imported = groups(sheet),
      start = doc.groups.length;
    const all = [...doc.groups, ...imported];
    validateQuote({ ...doc, groups: all });
    // Un seul point d’annulation. Le devis et le contrat doivent être
    // restaurés si la sauvegarde locale échoue.
    const previous = clone(doc),
      undo = [...past],
      redo = future;
    remember();
    doc.groups = all;
    if (!storeDoc()) {
      doc = docs[0] = previous;
      past = undo;
      future = redo;
      pending.quote = doc;
      $('undo').disabled = !past.length;
      $('redo').disabled = !future.length;
      throw Error('Aucune ligne ajoutée. Exportez votre devis et vérifiez le stockage local.');
    }
    pending = null;
    view = 'lines';
    foldedRoot = false;
    active = [start, 0];
    closePanel();
    render();
    focusField(start, 0);
    tell(
      sheet.posts +
        ' poste(s) ajouté(s) au devis.' +
        (previous.france?.contract?.signed ? ' Revérifiez le contrat et les justificatifs.' : ''),
    );
  }
  function handle(k) {
    try {
      switch (k) {
        case 'tender':
          open();
          break;
        case 'tenderExample':
        case 'tenderMetric':
          $('tenderSource').value = samples[k].join('\n');
          changed();
          break;
        case 'tenderPreview':
          preview();
          break;
        case 'tenderExport':
          saveFile();
          break;
        case 'tenderApply':
          apply();
          break;
        default:
          return false;
      }
    } catch (error) {
      message(error.message);
    }
    return true;
  }
  return { handle, isNote, parse, evaluate, groups, response };
})();
