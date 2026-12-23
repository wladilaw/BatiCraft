'use strict';
// Bibliothèque de session, distincte du dossier. Les lignes de devis reçoivent
// un instantané des prix, sans dépendance au prochain chargement du catalogue.
const Assemblies = (() => {
  const format = 'BatiCraft-Ouvrages-1';
  const kinds = new Map([
    ['item', 'Article du catalogue'],
    ['supply', 'Fourniture libre'],
    ['labour', 'Main-d’œuvre (h)'],
    ['pose', 'Pose (minutes)'],
    ['share', 'Frais à répartir'],
    ['work', 'Sous-ouvrage'],
  ]);
  const modes = new Map([
    ['global', 'Majoration globale'],
    ['parts', 'Par composante'],
  ]);
  const validCode = /^[A-Z0-9][A-Z0-9_.-]{0,31}$/;
  const max = 9007199254740991n;
  const validate = (ok, reason) => {
    if (!ok) throw Error(reason);
  };
  function decimal(s, n, label, min = 0n, limit = max) {
    const value = typeof s === 'string' ? scaled(s, n) : -1n;
    validate(
      value >= min && value <= limit,
      'Vérifiez ' + label + ' (jusqu’à ' + n + ' décimales).',
    );
    return value;
  }
  function safe(n) {
    validate(n >= 0n && n <= max, 'Résultat hors limites. Réduisez les quantités ou les montants.');
    return n;
  }
  function checkFields(data, fields) {
    validate(
      data &&
        typeof data === 'object' &&
        !Array.isArray(data) &&
        Object.keys(data).length === fields.length &&
        fields.every((k) => Object.hasOwn(data, k)),
      'Structure d’ouvrage incorrecte.',
    );
  }
  const clean = (s, n) =>
    typeof s === 'string' &&
    s.trim() === s &&
    s.length > 0 &&
    s.length <= n &&
    !/[\x00-\x1f\x7f]/.test(s);
  function component(kind = 'supply') {
    const base = { kind, qty: '1', rate: '0', fixed: '' };
    if (kind === 'item' || kind === 'work') return { ...base, source: '', unit: '' };
    if (kind === 'share')
      return { ...base, name: 'Frais', cost: '', materials: '50', labour: '50' };
    return {
      ...base,
      name: kind === 'pose' ? 'Pose' : kind === 'labour' ? 'Main-d’œuvre' : '',
      cost: '',
    };
  }
  const fresh = () => ({
    code: '',
    name: '',
    unit: 'u',
    tax: '20',
    mode: 'global',
    rate: '0',
    fees: '0',
    price: '',
    parts: [component()],
  });
  const plus = (cents, bps) => safe(cents + (cents * bps + 5000n) / 10000n);
  const optional = (value) => (value === '' ? null : decimal(value, 2, 'le prix fixe'));
  const rate = (s) => decimal(s, 2, 'la majoration', 0n, 999999n);
  // La valorisation utilise les mêmes centimes et millièmes que le stock.
  // Une référence imbriquée est évaluée une seule fois par calcul.
  function evaluate(works, catalog) {
    validate(works.size <= 250, 'La bibliothèque accepte jusqu’à 250 ouvrages.');
    const visiting = new Set(),
      memo = new Map();
    function visit(code) {
      if (memo.has(code)) return memo.get(code);
      validate(!visiting.has(code), 'Boucle entre ouvrages à partir de ' + code + '.');
      validate(visiting.size < 12, 'Limitez les sous-ouvrages à 12 niveaux.');
      visiting.add(code);
      const w = works.get(code);
      checkFields(w, Object.keys(fresh()));
      validate(
        clean(w.code, 32) && validCode.test(w.code) && w.code === code,
        'Code d’ouvrage invalide. Utilisez des lettres majuscules ou chiffres, puis des tirets, points ou tirets bas si nécessaire.',
      );
      validate(!catalog.has(code), 'Le code ' + code + ' est déjà utilisé par un article.');
      validate(clean(w.name, 120), 'Renseignez le nom de l’ouvrage (120 caractères maximum).');
      validate(
        units.includes(w.unit) && vat.includes(w.tax) && modes.has(w.mode),
        'Vérifiez l’unité, la TVA et le mode de calcul.',
      );
      validate(
        Array.isArray(w.parts) && w.parts.length >= 1 && w.parts.length <= 100,
        'Prévoyez de 1 à 100 composantes par ouvrage.',
      );
      let supplies = 0n,
        labour = 0n,
        minutes = 0n,
        depth = 1;
      const extra = decimal(w.fees, 2, 'les frais généraux');
      let fees = extra,
        parts = extra;
      const details = w.parts.map((p, index) => {
        try {
          validate(kinds.has(p?.kind), 'Nature de composante inconnue.');
          checkFields(p, Object.keys(component(p.kind)));
          const qty = decimal(p.qty, 3, 'la quantité positive', 1n);
          const isPose = p.kind === 'pose';
          const value = (unit) =>
            isPose ? safe((unit * qty + 30000n) / 60000n) : Supply.line(qty, unit);
          let cost,
            material = 0n,
            hoursCost = 0n,
            overhead = 0n,
            time = 0n,
            normalSale;
          if (p.kind === 'item' || p.kind === 'work') {
            validate(clean(p.source, 32) && validCode.test(p.source), 'Choisissez une référence.');
            const record = (p.kind === 'work' ? works : catalog).get(p.source);
            validate(record, 'Référence introuvable, ' + p.source + '.');
            validate(
              record.unit === p.unit,
              'L’unité a changé pour ' + p.source + '. Choisissez à nouveau la référence.',
            );
            if (p.kind === 'work') {
              const nested = visit(p.source);
              depth = Math.max(depth, 1 + nested.depth);
              validate(depth <= 12, 'Limitez les sous-ouvrages à 12 niveaux.');
              cost = nested.cost;
              material = value(nested.supplies);
              hoursCost = value(nested.labour);
              overhead = value(nested.fees);
              time = value(nested.minutes);
              normalSale = value(nested.sale);
            } else {
              cost = BigInt(record.price);
              if (record.kind === 'material') material = value(cost);
              else {
                hoursCost = value(cost);
                if (record.unit === 'h') time = safe(qty * 60n);
              }
            }
          } else {
            validate(clean(p.name, 120), 'Renseignez la désignation de la composante.');
            cost = decimal(p.cost, 2, isPose ? 'le coût horaire de pose' : 'le coût unitaire');
            const total = value(cost);
            if (p.kind === 'share') {
              const m = decimal(p.materials, 2, 'la part fournitures', 0n, 10000n);
              const l = decimal(p.labour, 2, 'la part main-d’œuvre', 0n, 10000n);
              validate(
                m + l === 10000n,
                'La répartition des frais doit atteindre exactement 100 %.',
              );
              hoursCost = (total * l + 5000n) / 10000n;
              material = total - hoursCost;
            } else if (p.kind === 'supply') material = total;
            else {
              hoursCost = total;
              time = isPose ? qty : safe(qty * 60n);
            }
          }
          const subtotal = safe(material + hoursCost + overhead);
          const fixed = optional(p.fixed),
            majoration = rate(p.rate);
          const sale = fixed === null ? plus(normalSale ?? subtotal, majoration) : value(fixed);
          supplies += material;
          labour += hoursCost;
          fees += overhead;
          minutes += time;
          parts += sale;
          return { cost, subtotal, sale };
        } catch (e) {
          throw Error(w.code + ' · composante ' + (index + 1) + ' · ' + e.message);
        }
      });
      const direct = safe(supplies + labour),
        cost = safe(direct + fees);
      const global = plus(cost, rate(w.rate));
      const sale = optional(w.price) ?? (w.mode === 'global' ? global : parts);
      const result = {
        supplies,
        labour,
        fees,
        direct,
        cost,
        global,
        parts: safe(parts),
        sale,
        minutes: safe(minutes),
        details,
        depth,
      };
      memo.set(code, result);
      visiting.delete(code);
      return result;
    }
    for (const code of works.keys()) visit(code);
    return memo;
  }
  function quote(w, result, q) {
    const qty = decimal(q, 3, 'la quantité de l’ouvrage', 1n);
    const total = Supply.line(qty, result.sale),
      cost = Supply.line(qty, result.cost);
    const hours = safe((qty * result.minutes + 30000n) / 60000n);
    const row = {
      ref: w.code,
      name: w.name,
      unit: w.unit,
      tax: w.tax,
      q: Supply.qty(qty),
      price: Supply.eur(result.sale),
      supplies: Supply.eur(result.supplies),
      labour: Supply.eur(result.labour),
      fees: Supply.eur(result.fees),
    };
    return { row, total, cost, hours };
  }
  function exportText(works) {
    return JSON.stringify({ format, works: [...works.values()] }, null, 2);
  }
  function importText(s, catalog) {
    validate(typeof s === 'string' && s.length <= 12000000, 'Bibliothèque trop volumineuse.');
    let data;
    try {
      data = JSON.parse(s);
    } catch {
      throw Error('Fichier JSON illisible.');
    }
    checkFields(data, ['format', 'works']);
    validate(
      data.format === format &&
        Array.isArray(data.works) &&
        data.works.length &&
        data.works.length <= 250,
      'Choisissez une bibliothèque BatiCraft de 1 à 250 ouvrages.',
    );
    const works = new Map();
    for (const work of data.works) {
      validate(
        typeof work?.code === 'string' && !works.has(work.code),
        'Code d’ouvrage manquant ou en double.',
      );
      works.set(work.code, work);
    }
    evaluate(works, catalog);
    return works;
  }

  let library = new Map(),
    draft = null,
    quantity = '1',
    origin = '',
    pending = null;
  function reset() {
    library = new Map();
    draft = pending = null;
    origin = '';
    quantity = '1';
  }
  const action = (act, label, key = '', pic = '', cls = 'btn') =>
    btn(act, label, pic, cls, 'data-key="' + esc(key) + '"');
  const message = '<p id="asmError" role="alert" class="error"></p>';
  const listTitle = 'Ouvrages composés';
  function list() {
    closePanel();
    draft = pending = null;
    Sales.openArea('supplies', listTitle);
    let results,
      issue = '';
    try {
      results = evaluate(library, Sales.supply().items);
    } catch (e) {
      issue = e.message;
    }
    const rows = [...library.values()]
      .map((w) => {
        const r = results?.get(w.code);
        return (
          '<div class="asmEntry">' +
          '<div>' +
          action('asmEdit', w.name, w.code, '', 'hubLink') +
          '<small>' +
          esc(w.code) +
          ' · ' +
          w.parts.length +
          ' composante(s) · ' +
          esc(w.unit) +
          '</small></div>' +
          '<div>Déboursé <b>' +
          monetary(r?.direct) +
          '</b></div><div>Vente HT <b>' +
          monetary(r?.sale) +
          '</b></div>' +
          '<div class="hubTools">' +
          action('asmEdit', 'Ouvrir', w.code, 'edit') +
          action('asmDuplicate', 'Dupliquer', w.code, 'copy') +
          '</div></div>'
        );
      })
      .join('');
    $('sales').innerHTML =
      '<div class="hubWrap asmWrap"><div class="hubHeading"><div><h2>' +
      listTitle +
      '</h2><p>Combinez fournitures, temps de pose et sous-ouvrages pour établir vos prix HT.</p></div>' +
      '<div class="hubTools">' +
      btn('supplies', 'Articles et tarifs', 'layers', 'btn') +
      btn('asmImport', 'Importer', 'upload', 'btn') +
      (library.size ? btn('asmExport', 'Exporter', 'download', 'btn') : '') +
      btn('asmNew', 'Nouvel ouvrage', 'plus', 'btn primary') +
      '</div></div>' +
      '<p class="asmNotice"><b>Bibliothèque temporaire.</b> Exportez le fichier JSON avant de fermer, de recharger la page ou de changer de dossier. Le devis conserve les montants repris, sans la composition. Réimportez les articles liés avant les ouvrages.</p>' +
      (issue ? '<p role="alert" class="error">' + esc(issue) + '</p>' : '') +
      '<section class="hubCard"><div class="hubCardHead"><h3>Ma bibliothèque · ' +
      library.size +
      '</h3></div>' +
      (rows ||
        '<p class="hubEmpty">Créez un ouvrage pour une unité de vente, puis précisez la quantité à ajouter au devis.</p>') +
      '</section></div>';
    $('sales').focus({ preventScroll: true });
  }
  const control = (name, label, content) => '<label>' + esc(label) + content + '</label>';
  const field = (record, key, label, attrs = 'inputmode="decimal" maxlength="17"') =>
    control(
      key,
      label,
      '<input data-asm="' + key + '" value="' + esc(record[key]) + '" ' + attrs + '>',
    );
  const select = (record, key, label, choices, attrs = '') =>
    control(
      key,
      label,
      '<select data-asm="' +
        key +
        '" ' +
        attrs +
        '>' +
        [...choices]
          .map(
            ([value, title]) =>
              '<option value="' +
              esc(value) +
              '"' +
              (record[key] === value ? ' selected' : '') +
              '>' +
              esc(title) +
              '</option>',
          )
          .join('') +
        '</select>',
    );
  const options = (values) => values.map((v) => [v, v]);
  const sources = (kind) => (kind === 'item' ? Sales.supply().items : library);
  function compose(p, i) {
    const isPose = p.kind === 'pose',
      linked = p.kind === 'work' || p.kind === 'item';
    const choices = linked
      ? [
          ['', 'Sélectionner…'],
          ...[...sources(p.kind).values()]
            .filter((r) => p.kind === 'item' || r.code !== origin)
            .map((r) => [r.code, r.code + ' · ' + r.name + ' / ' + r.unit]),
        ]
      : [];
    const description = linked
      ? select(p, 'source', p.kind === 'item' ? 'Article lié' : 'Ouvrage lié', choices)
      : field(p, 'name', 'Désignation', 'maxlength="120"');
    return (
      '<fieldset class="asmPart" data-index="' +
      i +
      '"><legend>Composante ' +
      (i + 1) +
      '</legend>' +
      '<div class="asmGrid">' +
      select(p, 'kind', 'Nature', kinds) +
      description +
      field(
        p,
        'qty',
        isPose ? 'Durée en minutes' : p.kind === 'labour' ? 'Temps en heures' : 'Quantité',
      ) +
      (linked
        ? '<div class="asmLink">Coût lié <output data-role="unit">—</output></div>'
        : field(
            p,
            'cost',
            isPose || p.kind === 'labour' ? 'Coût horaire (€)' : 'Coût unitaire (€)',
          )) +
      (p.kind === 'share'
        ? field(p, 'materials', 'Fournitures (%)') + field(p, 'labour', 'Main-d’œuvre (%)')
        : '') +
      field(p, 'rate', 'Majoration (%)') +
      field(
        p,
        'fixed',
        isPose || p.kind === 'labour' ? 'Vente fixe / h (€)' : 'Vente fixe / unité (€)',
        'inputmode="decimal" maxlength="17" placeholder="Automatique"',
      ) +
      '<div class="asmLineTotal"><output data-role="line"></output></div></div>' +
      '<div class="asmRemove">' +
      action('asmRemove', 'Retirer', i, 'trash', 'hubLink') +
      '</div></fieldset>'
    );
  }
  function drawParts() {
    $('asmParts').innerHTML = draft.parts.map(compose).join('');
    preview();
  }
  function compute() {
    validate(
      origin || !library.has(draft.code),
      'Ce code existe déjà. Modifiez l’ouvrage correspondant ou changez de code.',
    );
    validate(!origin || draft.code === origin, 'Le code doit rester identique.');
    const works = new Map(library);
    works.set(draft.code, draft);
    const result = evaluate(works, Sales.supply().items).get(draft.code);
    const proposal = quote(draft, result, quantity);
    return { result, works, proposal };
  }
  function preview() {
    const pair = (title, value) =>
      '<div><dt>' + esc(title) + '</dt><dd>' + esc(value) + '</dd></div>';
    const lines = [...$('asmParts').querySelectorAll('.asmPart')];
    const fail = $('asmError');
    const submit = modal.querySelector('[data-act=asmSave]'),
      insert = modal.querySelector('[data-act=asmAdd]');
    const quoteLocked = Sales.locked();
    fail.textContent = '';
    try {
      const { result: r, proposal: q } = compute();
      lines.forEach((section, i) => {
        const unit = section.querySelector('[data-role=unit]'),
          p = r.details[i];
        if (unit) unit.textContent = monetary(p.cost);
        section.querySelector('[data-role=line]').textContent =
          'Coût ' + monetary(p.subtotal) + ' · Vente ' + monetary(p.sale);
      });
      $('asmSummary').innerHTML =
        '<dl>' +
        pair('Fournitures', monetary(r.supplies)) +
        pair('Main-d’œuvre', monetary(r.labour)) +
        pair('Déboursé unitaire', monetary(r.direct)) +
        pair('Frais, sous-ouvrages inclus', monetary(r.fees)) +
        pair('Revient unitaire', monetary(r.cost)) +
        pair('Vente globale', monetary(r.global)) +
        pair('Vente par composante', monetary(r.parts)) +
        pair('Écart avec la vente globale', monetary(r.parts - r.global)) +
        pair('Vente retenue par ' + draft.unit, monetary(r.sale)) +
        '</dl><div class="asmFooter"><b>Devis ' +
        esc(doc.ref) +
        '</b><dl>' +
        pair('Temps total estimé', Supply.qty(q.hours) + ' h') +
        pair('Total HT', monetary(q.total)) +
        pair('Marge avant remise', monetary(q.total - q.cost)) +
        '</dl></div>';
      submit.disabled = false;
      insert.disabled = !!quoteLocked;
    } catch (e) {
      fail.textContent = e.message;
      for (const row of lines)
        row.querySelectorAll('output').forEach((out) => (out.textContent = '—'));
      $('asmSummary').innerHTML = '';
      submit.disabled = insert.disabled = true;
    }
  }
  function edit(code = '', copy = false) {
    const prev = library.get(code);
    validate(!code || prev, 'Ouvrage introuvable.');
    origin = copy ? '' : code;
    quantity = '1';
    draft = prev ? clone(prev) : fresh();
    if (copy) draft.code = '';
    show(
      prev && !copy ? 'Modifier l’ouvrage' : 'Nouvel ouvrage',
      '<div class="asmEditor"><div><section class="asmInfo">' +
        field(draft, 'code', 'Code', 'maxlength="32" ' + (origin ? 'disabled' : '')) +
        field(draft, 'name', 'Nom de l’ouvrage', 'maxlength="120"') +
        select(draft, 'unit', 'Unité', options(units), origin ? 'disabled' : '') +
        select(draft, 'tax', 'TVA (%)', options(vat)) +
        '</section><h3>Composition d’une unité</h3><div id="asmParts"></div><div class="hubTools">' +
        action('asmMore', 'Ajouter une composante', 'supply', 'plus') +
        action('asmMore', 'Poser en minutes', 'pose', 'clock') +
        '</div>' +
        '<p class="asmHelp">Le prix fixe remplace la majoration de la composante. Une fourniture et sa pose peuvent ainsi avoir des tarifs indépendants. Les articles liés reprennent le dernier tarif net du catalogue.</p></div>' +
        '<section class="asmSide"><h3>Prix de vente HT</h3><div class="asmRules">' +
        select(draft, 'mode', 'Mode de calcul', modes) +
        field(draft, 'fees', 'Frais / unité (€)') +
        field(draft, 'rate', 'Majoration globale (%)') +
        field(
          draft,
          'price',
          'Vente imposée / unité (€)',
          'inputmode="decimal" maxlength="17" placeholder="Automatique"',
        ) +
        field({ quantity }, 'quantity', 'Quantité sur le devis') +
        '</div>' +
        '<p class="asmHelp">Le mode global majore le prix de revient. Le calcul par composante additionne les ventes des lignes et les frais propres, sans majorer ces frais. Une vente imposée remplace le calcul choisi.</p>' +
        message +
        '<div id="asmSummary" aria-live="polite"></div>' +
        (Sales.locked()
          ? '<p class="asmHelp">Devis verrouillé. Dupliquez-le pour insérer un ouvrage.</p>'
          : '') +
        '</section></div>',
      'asmSave',
      'Conserver en session',
      true,
    );
    modal.className = 'asmDialog';
    modal
      .querySelector('[data-act=asmSave]')
      .insertAdjacentHTML(
        'beforebegin',
        btn('asmAdd', 'Conserver et ajouter au devis', 'plus', 'btn primary'),
      );
    modal.querySelector('.asmEditor').oninput = (e) => {
      const key = e.target.dataset.asm;
      if (!key) return;
      const index = e.target.closest('.asmPart')?.dataset.index;
      const record = index === undefined ? draft : draft.parts[index];
      const value = e.target.value.trim();
      if (key === 'quantity') quantity = value;
      else if (key === 'kind') {
        draft.parts[index] = component(value);
        drawParts();
        $('asmParts')
          .querySelector('[data-index="' + index + '"] [data-asm=kind]')
          .focus();
        return;
      } else if (key === 'source') {
        record.source = value;
        record.unit = sources(record.kind).get(value)?.unit || '';
      } else {
        record[key] = key === 'code' ? value.toUpperCase() : value;
        if (key === 'code') e.target.value = record[key];
      }
      preview();
    };
    drawParts();
    modal.querySelector(origin ? '[data-asm=name]' : '[data-asm=code]').focus();
  }

  function save(insert) {
    const { works, proposal } = compute();
    if (insert) {
      validate(!Sales.locked(), 'Dupliquez le devis verrouillé avant d’ajouter un ouvrage.');
      validate(
        doc.groups[active[0]].rows.length < 500 &&
          doc.groups.reduce((n, g) => n + g.rows.length, 0) < 1500,
        'Le devis a atteint sa limite de lignes.',
      );
      const row = { ...line(), ...proposal.row };
      validate(costOf(row), 'Le coût dépasse les limites du devis.');
      library = works;
      Sales.leave();
      add(row);
      tell('Ligne ajoutée. Exportez la bibliothèque pour retrouver la composition.');
    } else {
      library = works;
      list();
    }
  }
  function download() {
    validate(library.size, 'Ajoutez un ouvrage avant l’export.');
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([exportText(library)], { type: 'application/json' }));
    a.download = 'BatiCraft-ouvrages-' + day() + '.json';
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 30000);
  }
  function upload() {
    pending = null;
    show(
      'Charger une bibliothèque',
      '<p>Sélectionnez un JSON d’ouvrages. Les articles liés seront évalués aux tarifs du catalogue actif. La bibliothèque importée remplacera celle de cette session.</p>' +
        '<label>Fichier des ouvrages<input type="file" id="asmFile" accept=".json,application/json"></label>' +
        message +
        '<p id="asmPreview" role="status"></p>' +
        (library.size
          ? '<label class="asmConfirm"><input type="checkbox" id="asmReplace"> Remplacer les ' +
            library.size +
            ' ouvrages en mémoire</label>'
          : ''),
      'asmAdopt',
      'Charger',
    );
    const input = $('asmFile'),
      button = modal.querySelector('[data-act=asmAdopt]');
    button.disabled = true;
    input.onchange = async () => {
      const file = input.files[0];
      pending = null;
      button.disabled = true;
      $('asmError').textContent = $('asmPreview').textContent = '';
      if (!file) return;
      try {
        validate(file.size <= 36000000, 'Fichier trop volumineux.');
        const bytes = await file.arrayBuffer();
        if (!input.isConnected || file !== input.files[0]) return;
        pending = importText(
          new TextDecoder('utf-8', { fatal: true }).decode(bytes),
          Sales.supply().items,
        );
        $('asmPreview').textContent = pending.size + ' ouvrage(s) contrôlé(s).';
        button.disabled = false;
      } catch (e) {
        if (input.isConnected) $('asmError').textContent = e.message;
      }
    };
  }
  function handle(k, el) {
    const key = el?.dataset.key;
    try {
      switch (k) {
        case 'assemblies':
          list();
          break;
        case 'asmNew':
          edit();
          break;
        case 'asmEdit':
          edit(key);
          break;
        case 'asmDuplicate':
          edit(key, true);
          break;
        case 'asmSave':
          save(false);
          break;
        case 'asmAdd':
          save(true);
          break;
        case 'asmMore':
          validate(draft.parts.length < 100, 'Limite de 100 composantes.');
          draft.parts.push(component(key));
          drawParts();
          $('asmParts').lastElementChild.querySelector('select').focus();
          break;
        case 'asmRemove':
          validate(draft.parts.length > 1, 'Conservez au moins une composante.');
          draft.parts.splice(Number(key), 1);
          drawParts();
          break;
        case 'asmExport':
          download();
          break;
        case 'asmImport':
          upload();
          break;
        case 'asmAdopt':
          validate(
            pending && (!library.size || $('asmReplace').checked),
            'Confirmez le remplacement.',
          );
          library = pending;
          list();
          break;
        default:
          return false;
      }
    } catch (e) {
      if (modal.open && $('asmError')) $('asmError').textContent = e.message;
      else tell(e.message);
    }
    return true;
  }
  // Quantités relatives à une seule unité du parent, sans modifier la bibliothèque.
  function measure(code, works = library, catalog = Sales.supply().items) {
    if (!works.has(code)) return [];
    const rows = [];
    function walk(work, parent = -1) {
      for (const p of work.parts) {
        validate(rows.length < 1500, 'Ce métré dépasse les 1 500 composantes dépliées.');
        const child = p.kind === 'work' ? works.get(p.source) : null;
        const article = p.kind === 'item' ? catalog.get(p.source) : null;
        const unit = p.unit || { pose: 'min', labour: 'h', supply: 'u', share: 'forfait' }[p.kind];
        const name = child?.name || article?.name || p.name || p.source;
        const qty = Supply.qty(scaled(p.qty, 3));
        const index = rows.push({ name, unit, qty, parent }) - 1;
        if (child) walk(child, index);
      }
    }
    walk(works.get(code));
    return rows;
  }
  const hasCode = (code) => library.has(code);
  return {
    handle,
    reset,
    evaluate,
    quote,
    importText,
    exportText,
    fresh,
    component,
    measure,
    hasCode,
  };
})();
