'use strict';
// Catalogue local des tarifs nets et conditions fournisseurs. Les montants sont
// exprimés en centimes et les quantités en millièmes de l'unité de base.
const CatalogUI = (() => {
  const vendorKinds = [
    ['supplier', 'Fournisseur'],
    ['subcontractor', 'Sous-traitant'],
  ];
  const itemKinds = [
    ['material', 'Matériau'],
    ['service', 'Prestation'],
  ];
  const channels = [
    ['manual', 'Manuel'],
    ['edi', 'EDI simulé'],
  ];
  const names = new Map([...vendorKinds, ...itemKinds, ...channels]);
  const codePattern = /^[A-Z0-9][A-Z0-9_.-]{0,31}$/;
  const validate = (ok, reason) => {
    if (!ok) throw Error(reason);
  };
  const tidy = (s) => s.trim().toUpperCase();
  const netPrice = (gross, discount) => (gross * (10000n - discount) + 5000n) / 10000n;
  const max = 9007199254740991n;
  function packSize(outer, inner) {
    validate(outer > 0n && inner > 0n, 'Les deux quantités doivent être positives.');
    const product = outer * inner;
    validate(
      product % 1000n === 0n && product <= max * 1000n,
      'Le conditionnement doit tenir dans trois décimales.',
    );
    return product / 1000n;
  }
  function familyDefaults(log) {
    const defaults = new Map();
    for (const e of log)
      if (e.op === 'item' && e.family && !defaults.has(e.family.toLocaleLowerCase('fr')))
        defaults.set(e.family.toLocaleLowerCase('fr'), [e.family, e.tax]);
    return defaults;
  }
  const source = (list, op) => (op === 'vendor' ? list.vendors : list.items);
  const suitable = (vendor, kind) =>
    vendor.kind === (kind === 'service' ? 'subcontractor' : 'supplier');
  const prefix = (op) => (op === 'vendor' ? 'FRS' : 'ART');
  const key = (code) => 'data-key="' + esc(code) + '"';
  const option = ([v, t], value) =>
    '<option value="' +
    esc(v) +
    '"' +
    (v === value ? ' selected' : '') +
    '>' +
    esc(t) +
    '</option>';
  const optionsFor = (values, value) => values.map((v) => option(v, value)).join('');
  const moneyStr = (cents) => Supply.eur(BigInt(cents));
  const amount = (cents) => monetary(BigInt(cents));
  const qty = (quantity) => Supply.qty(BigInt(quantity));
  const sortName = (a, b) => a.name.localeCompare(b.name, 'fr', { numeric: true });
  const fullVendor = (v) => v.name + ' · ' + v.code;
  const kinds = (op) => (op === 'vendor' ? vendorKinds : itemKinds);
  const dec = (value, places, label, min = 0n, limit = max) => {
    const n = scaled(value, places);
    validate(
      n >= min && n <= limit,
      'Vérifiez ' + label + ' (' + places + ' décimales au maximum).',
    );
    return String(n);
  };
  function checked(op, v, db) {
    const code = tidy(v.code),
      name = v.name.trim(),
      kind = v.kind;
    validate(
      codePattern.test(code),
      'Utilisez un code de 1 à 32 caractères commençant par une lettre ou un chiffre. Points, tirets et tirets bas sont admis.',
    );
    validate(name.length && name.length <= 120, 'Renseignez le nom (120 caractères maximum).');
    validate(
      kinds(op).some(([k]) => k === kind),
      'Vérifiez le type de fiche.',
    );
    const old = source(db, op).get(code);
    validate(!old || old.kind === kind, 'Impossible de changer le type de la fiche ' + code + '.');
    for (const field of Object.values(v))
      validate(
        !/[\x00-\x1f\x7f]/.test(field),
        'Retirez les sauts de ligne et les caractères de contrôle.',
      );
    if (op === 'vendor') {
      const email = v.email.trim(),
        channel = v.channel;
      validate(
        !email || (email.length <= 140 && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)),
        'Vérifiez l’adresse e-mail.',
      );
      validate(
        channels.some(([k]) => channel === k),
        'Choisissez le mode de commande.',
      );
      return {
        op,
        code,
        name,
        email,
        kind,
        discount: dec(v.discount, 2, 'la remise de 0 à 99,99 %', 0n, 9999n),
        channel,
      };
    }
    validate(
      typeof Assemblies === 'undefined' || !Assemblies.hasCode(code),
      'Le code ' + code + ' est déjà attribué à un ouvrage de la bibliothèque temporaire.',
    );
    const unit = v.unit,
      family = v.family.trim(),
      packName = v.packName.trim(),
      tax = v.tax,
      vendor = tidy(v.vendor);
    validate(
      units.includes(unit) && (!old || old.unit === unit),
      'Unité inconnue ou différente de celle de la fiche ' + code + '.',
    );
    validate(family.length <= 80, 'La famille est limitée à 80 caractères.');
    validate(vat.includes(tax), 'Sélectionnez un taux de TVA proposé.');
    validate(
      packName && packName.length <= 24,
      'Renseignez le conditionnement (24 caractères maximum).',
    );
    validate(
      !vendor || (db.vendors.has(vendor) && suitable(db.vendors.get(vendor), kind)),
      'Vérifiez le code du ' +
        (kind === 'service' ? 'sous-traitant' : 'fournisseur') +
        '. Importez les tiers avant les articles.',
    );
    const pack = dec(v.pack, 3, 'le contenu positif du conditionnement', 1n);
    const target = dec(v.target, 3, 'la cible de stock');
    const price = dec(v.price, 2, 'le prix net unitaire HT positif', 1n);
    validate(
      kind !== 'service' || (pack === '1000' && target === '0'),
      'Une prestation se saisit à l’unité et sans stock.',
    );
    Supply.line(BigInt(pack), BigInt(price));
    return { op, code, name, unit, pack, packName, price, vendor, target, family, tax, kind };
  }

  // Format d’échange UTF-8. Toujours traiter les codes comme du texte.
  const columns = {
    vendor: ['code', 'nom', 'type', 'email', 'remise_pct', 'canal'],
    item: [
      'code',
      'nom',
      'type',
      'unite',
      'conditionnement',
      'contenu',
      'net_ht',
      'fournisseur',
      'cible_depot',
      'famille',
      'tva_pct',
    ],
  };
  const keys = {
    vendor: ['code', 'name', 'kind', 'email', 'discount', 'channel'],
    item: [
      'code',
      'name',
      'kind',
      'unit',
      'packName',
      'pack',
      'price',
      'vendor',
      'target',
      'family',
      'tax',
    ],
  };
  function csvValue(v) {
    // Désactiver les formules dans un tableur, y compris si la donnée
    // commence déjà par une apostrophe. Décodage symétrique à l’import.
    const s = String(v);
    return '"' + (/^[=+@'\-\t\r\n]/.test(s) ? "'" : '') + s.replace(/"/g, '""') + '"';
  }
  function exportCsv(op, records) {
    const rows = records.map((record) =>
      keys[op].map((k) => {
        if (k === 'discount' || k === 'price') return moneyStr(record[k]);
        if (k === 'pack' || k === 'target') return qty(record[k]);
        return record[k];
      }),
    );
    return (
      '\ufeff' + [columns[op], ...rows].map((r) => r.map(csvValue).join(';')).join('\r\n') + '\r\n'
    );
  }
  function splitCsv(text) {
    validate(text.length <= 2000000, 'Importez un fichier UTF-8 de 2 Mo maximum.');
    const rows = [];
    const lines = text.replace(/^\ufeff/, '').split(/\r\n|\n|\r/);
    for (const [i, line] of lines.entries()) {
      if (!line.trim()) continue;
      validate(rows.length < 1001, 'Limitez chaque import à 1 000 fiches.');
      validate(line.length < 4096, 'Ligne ' + (i + 1) + ' trop longue.');
      const cells = [];
      let field = '',
        quoted = false,
        closed = false;
      const finish = () => {
        cells.push(field.trim().replace(/^'(?=[=+@'\-])/, ''));
        field = '';
        closed = false;
      };
      for (let j = 0; j < line.length; j++) {
        const c = line[j];
        if (quoted) {
          if (c !== '"') field += c;
          else if (line[j + 1] === '"') {
            field += '"';
            j++;
          } else {
            quoted = false;
            closed = true;
          }
        } else if (c === ';') finish();
        else if (c === '"' && !field && !closed) quoted = true;
        else {
          validate(!closed && c !== '"', 'Guillemets incorrects à la ligne ' + (i + 1) + '.');
          field += c;
        }
      }
      validate(!quoted, 'Guillemets non fermés à la ligne ' + (i + 1) + '.');
      finish();
      rows.push({ no: i + 1, cells });
    }
    return rows;
  }
  function previewCsv(op, text, db) {
    const [header, ...list] = splitCsv(text);
    validate(
      header &&
        header.cells.length === columns[op].length &&
        header.cells.every((c, i) => c.toLowerCase() === columns[op][i]),
      'En-tête inattendu. Utilisez le modèle CSV proposé.',
    );
    validate(list.length, 'Ajoutez au moins une fiche après l’en-tête.');
    const seen = new Set();
    return list.map(({ no, cells }) => {
      try {
        validate(cells.length === keys[op].length, 'Nombre de colonnes incorrect.');
        const raw = Object.fromEntries(keys[op].map((k, i) => [k, cells[i]]));
        const draft = checked(op, raw, db);
        validate(!seen.has(draft.code), 'Code en double dans le fichier, ' + draft.code + '.');
        seen.add(draft.code);
        const old = source(db, op).get(draft.code);
        const status = !old
          ? 'Création'
          : keys[op].every((k) => draft[k] === old[k])
            ? 'Identique'
            : 'Mise à jour';
        return { draft, status };
      } catch (e) {
        throw Error('Ligne ' + no + ' · ' + e.message);
      }
    });
  }
  function commit(drafts) {
    const reserved = new Set();
    const batch = drafts.map((draft) => {
      const ref = Supply.next(prefix(draft.op), reserved);
      reserved.add(ref);
      return { ...draft, date: day(), ref };
    });
    return Sales.postSupply(batch);
  }
  function download(op, records) {
    const link = document.createElement('a');
    link.href = URL.createObjectURL(
      new Blob([exportCsv(op, records)], { type: 'text/csv;charset=utf-8' }),
    );
    link.download =
      'BatiCraft-' +
      (op === 'vendor' ? 'fournisseurs' : 'articles') +
      (records.length ? '-' + day() : '-modele') +
      '.csv';
    link.click();
    setTimeout(() => URL.revokeObjectURL(link.href), 30000);
  }
  const action = (act, label, code = '', pic = '', cls = 'btn') =>
    btn(act, label, pic, cls, key(code));
  const card = (title, body, tools = '') =>
    '<section class="hubCard"><div class="hubCardHead"><h3>' +
    esc(title) +
    '</h3><div class="hubTools">' +
    tools +
    '</div></div>' +
    body +
    '</section>';
  function table(headers, rows) {
    return (
      '<div class="hubScroll" tabindex="0" role="region" aria-label="' +
      esc(headers[0]) +
      '"><table class="hubTable catTable"><thead><tr>' +
      headers.map((h) => '<th scope="col">' + esc(h) + '</th>').join('') +
      '</tr></thead><tbody>' +
      rows
        .map(
          (r) =>
            '<tr>' +
            r.map((v, i) => '<td data-caption="' + esc(headers[i]) + '">' + v + '</td>').join('') +
            '</tr>',
        )
        .join('') +
      '</tbody></table></div>'
    );
  }
  const errorBox = '<p id="catError" class="error" role="alert"></p>';
  function display(op, title, description, tools, body) {
    closePanel();
    Sales.openArea(
      op === 'vendor' ? 'vendors' : 'supplies',
      op === 'vendor' ? 'Fournisseurs et sous-traitants' : 'Catalogue d’achats',
    );
    $('sales').innerHTML =
      '<div class="hubWrap catWrap"><div class="hubHeading"><div><h2>' +
      esc(title) +
      '</h2><p>' +
      esc(description) +
      '</p></div><div class="hubTools">' +
      tools +
      '</div></div>' +
      body +
      '</div>';
    $('sales').focus({ preventScroll: true });
  }
  function directory(op) {
    const db = Sales.supply(),
      vendors = op === 'vendor';
    const list = Array.from(source(db, op).values()).sort(sortName);
    const tools =
      (vendors ? '' : action('assemblies', 'Ouvrages', '', 'layers')) +
      action('catImport', 'Importer', op, 'upload') +
      action('catDownload', 'Exporter', op, 'download') +
      action(op + 'New', vendors ? 'Nouveau tiers' : 'Nouvel article', '', 'plus', 'btn primary');
    const filters =
      '<div class="catFilter"><input id="catSearch" type="search" aria-label="Rechercher dans la liste" placeholder="' +
      (vendors ? 'Nom, e-mail ou code' : 'Désignation, fournisseur, code ou famille') +
      '"><select id="catFilter" aria-label="Type de fiche">' +
      optionsFor([['', 'Tous les types'], ...kinds(op)], '') +
      '</select><span id="catCount" role="status"></span></div>';
    display(
      op,
      vendors ? 'Fournisseurs et sous-traitants' : 'Catalogue d’achats',
      vendors
        ? 'Retrouvez les conditions négociées et les commandes de chaque entreprise.'
        : 'Les tarifs nets sont en euros HT par unité de base.',
      tools,
      '<section class="hubCard">' + filters + '<div id="catList"></div></section>',
    );
    const normalize = (s) =>
      s
        .normalize('NFD')
        .replace(/[\u0300-\u036f]/g, '')
        .toLocaleLowerCase('fr');
    const update = () => {
      const term = normalize($('catSearch').value.trim());
      const rows = list.filter(
        (e) =>
          (!$('catFilter').value || $('catFilter').value === e.kind) &&
          normalize(
            [e.code, e.name, e.email, e.family, e.vendor, db.vendors.get(e.vendor)?.name].join(' '),
          ).includes(term),
      );
      $('catCount').textContent = rows.length + ' / ' + list.length;
      if (!rows.length) {
        $('catList').innerHTML =
          '<div class="hubEmpty">' +
          (list.length
            ? 'Aucun résultat. Essayez un autre filtre.'
            : vendors
              ? 'Ajoutez une entreprise ou importez les tiers depuis un fichier CSV.'
              : 'Créez un article pour préparer une commande ou reprendre son tarif sur un devis.') +
          '</div>';
        return;
      }
      const title = (e) =>
        action(vendors ? 'vendorOpen' : 'itemOpen', e.name, e.code, '', 'hubLink') +
        '<small>' +
        esc(e.code) +
        '</small>';
      if (vendors) {
        const counts = new Map();
        for (const entry of db.orders.values())
          counts.set(entry.vendor, (counts.get(entry.vendor) || 0) + 1);
        $('catList').innerHTML = table(
          ['Entreprise', 'Type', 'Contact', 'Remise', 'Commandes', ''],
          rows.map((v) => [
            title(v),
            names.get(v.kind),
            esc(v.email || '—'),
            moneyStr(v.discount) + ' %',
            String(counts.get(v.code) || 0),
            action('vendorEdit', 'Modifier', v.code, 'edit', 'hubLink'),
          ]),
        );
      } else {
        $('catList').innerHTML =
          '<div class="catSelect"><label><input id="catAll" type="checkbox"> Tout sélectionner</label>' +
          action('catLabels', 'Étiquettes', '', 'print', 'hubLink') +
          '<small>Devis actif · ' +
          esc(doc.ref) +
          '</small></div>' +
          table(
            ['Article', 'Famille', 'Fournisseur', 'Conditionnement', 'Prix net HT', 'Devis'],
            rows.map((e) => [
              '<div class="catName"><input type="checkbox" class="catCheck" value="' +
                esc(e.code) +
                '" aria-label="Sélectionner ' +
                esc(e.code) +
                '"><div>' +
                title(e) +
                '</div></div>',
              esc(e.family || '—') + '<small>' + names.get(e.kind) + '</small>',
              esc(db.vendors.get(e.vendor)?.name || '—'),
              esc(e.packName) + '<small>' + qty(e.pack) + ' ' + esc(e.unit) + '</small>',
              '<b>' + amount(e.price) + '</b><small>par ' + esc(e.unit) + '</small>',
              action('materialAdd', 'Ajouter', e.code, 'plus', 'hubLink'),
            ]),
          );
        const checks = [...$('catList').querySelectorAll('.catCheck')];
        $('catAll').onchange = () => checks.forEach((c) => (c.checked = $('catAll').checked));
        checks.forEach(
          (c) =>
            (c.onchange = () => {
              $('catAll').checked = checks.every((v) => v.checked);
              $('catAll').indeterminate = !$('catAll').checked && checks.some((v) => v.checked);
            }),
        );
      }
    };
    $('catSearch').oninput = $('catFilter').onchange = update;
    update();
  }

  function priceLog(log, code) {
    const history = log.filter((e) => e.op === 'item' && e.code === code).reverse();
    const offers = new Map();
    for (const e of history) if (e.vendor && !offers.has(e.vendor)) offers.set(e.vendor, e);
    const comparison = [...offers.values()].sort((a, b) =>
      a.price === b.price ? 0 : BigInt(a.price) < BigInt(b.price) ? -1 : 1,
    );
    return { history, comparison };
  }
  function detail(op, code) {
    const db = Sales.supply(),
      v = source(db, op).get(code),
      vend = op === 'vendor';
    validate(v, 'Fiche absente. Revenez à la liste.');
    const tools =
      action(vend ? 'vendors' : 'supplies', 'Liste', '', 'folder') +
      action(op + 'Edit', 'Modifier', v.code, 'edit', 'btn primary');
    const pair = (t, value) => '<div><dt>' + esc(t) + '</dt><dd>' + esc(value) + '</dd></div>';
    const heading = v.code + ' · ' + names.get(v.kind);
    if (vend) {
      const rows = [...db.orders.values()].filter((o) => o.vendor === v.code).reverse();
      const materials = [...db.items.values()].filter((i) => i.vendor === v.code);
      const due = [...db.bills.values()]
        .filter((b) => b.vendor === v.code)
        .reduce((s, b) => s + b.balance, 0n);
      display(
        op,
        v.name,
        heading,
        tools,
        '<dl class="hubCard catStats">' +
          pair('Contact', v.email || 'Non renseigné') +
          pair('Remise', moneyStr(v.discount) + ' %') +
          pair('Commande', names.get(v.channel)) +
          pair('Reste à payer HT', monetary(due)) +
          '</dl>' +
          card(
            'Commandes de ce tiers',
            rows.length
              ? table(
                  ['Commande', 'Date', 'Engagé HT', 'Facturé HT'],
                  rows.map((o) => [
                    action('buyOpen', o.ref, o.ref, '', 'hubLink'),
                    dateText(o.date),
                    monetary(o.total),
                    monetary(o.billed),
                  ]),
                )
              : '<p class="hubEmpty">Aucune commande enregistrée.</p>',
            btn('purchases', 'Achats', 'folder', 'hubLink'),
          ) +
          card(
            'Articles associés',
            materials.length
              ? table(
                  ['Article', 'Unité', 'Prix net HT'],
                  materials.map((e) => [
                    action('itemOpen', e.code + ' · ' + e.name, e.code, '', 'hubLink'),
                    esc(e.unit),
                    amount(e.price),
                  ]),
                )
              : '<p class="hubEmpty">Aucun article associé.</p>',
            action('itemNew', 'Ajouter un article', code, 'plus', 'hubLink'),
          ),
      );
      return;
    }
    const { history, comparison } = priceLog(db.log, v.code);
    const vendor = (e) => db.vendors.get(e.vendor)?.name || 'Sans tiers';
    const offers = comparison.length
      ? table(
          ['Entreprise', 'Dernier tarif', 'Net / ' + v.unit, ''],
          comparison.map((e) => [
            action('vendorOpen', vendor(e), e.vendor, '', 'hubLink'),
            dateText(e.date),
            amount(e.price),
            e.vendor === v.vendor
              ? '<span class="hubTag">Retenu</span>'
              : action('catChoose', 'Reprendre', e.ref, '', 'hubLink'),
          ]),
        )
      : '<p class="hubEmpty">Associez un fournisseur et un tarif à la fiche pour comparer vos prochains prix.</p>';
    display(
      op,
      v.name,
      heading + (v.family ? ' · ' + v.family : ''),
      tools,
      '<dl class="hubCard catStats">' +
        pair('Net HT par ' + v.unit, amount(v.price)) +
        pair('Contenu du conditionnement', v.packName + ' · ' + qty(v.pack) + ' ' + v.unit) +
        pair('Net HT par conditionnement', monetary(Supply.line(BigInt(v.pack), BigInt(v.price)))) +
        pair('TVA proposée', v.tax + ' %') +
        '</dl>' +
        card(
          'Devis actif · ' + doc.ref,
          '<p class="catHint">' +
            (Sales.locked()
              ? 'Devis verrouillé. Dupliquez le devis avant de modifier ses coûts.'
              : 'L’actualisation ne modifie que le coût de cet article sur le devis actif. Le prix de vente et les autres devis sont conservés.') +
            '</p>',
          Sales.locked()
            ? btn('hubCurrent', 'Ouvrir', 'file', 'btn')
            : action('materialRefresh', 'Actualiser le coût', v.code, 'edit') +
                action('materialAdd', 'Ajouter au devis', v.code, 'plus', 'btn primary'),
        ) +
        card(
          'Comparer les derniers tarifs nets',
          offers,
          action('itemEdit', 'Saisir un tarif', v.code, 'plus', 'hubLink'),
        ) +
        card(
          'Historique de la fiche',
          table(
            ['Révision', 'Date', 'Entreprise', 'Conditionnement', 'Net HT par unité'],
            history.map((e) => [
              esc(e.ref),
              dateText(e.date),
              esc(vendor(e)),
              qty(e.pack) + ' ' + esc(v.unit),
              amount(e.price),
            ]),
          ),
        ),
    );
  }
  const input = (k, title, val, attrs = '', full = '') =>
    '<label class="' +
    full +
    '">' +
    esc(title) +
    '<input id="cat' +
    k +
    '" value="' +
    esc(val) +
    '" ' +
    attrs +
    '></label>';
  const select = (k, title, list, current, attrs = '', full = '') =>
    '<label class="' +
    full +
    '">' +
    esc(title) +
    '<select id="cat' +
    k +
    '" ' +
    attrs +
    '>' +
    optionsFor(list, current) +
    '</select></label>';
  const val = (k) => $('cat' + k).value.trim();
  const decimal = 'maxlength="17" inputmode="decimal"';
  function editor(op, oldCode = '', chosen = '', offer = null) {
    const db = Sales.supply(),
      old = source(db, op).get(oldCode),
      vend = op === 'vendor';
    validate(!oldCode || old, 'Fiche absente. Revenez à la liste.');
    const tier = offer?.vendor || old?.vendor || chosen;
    const kind =
      old?.kind ||
      (vend ? 'supplier' : db.vendors.get(tier)?.kind === 'subcontractor' ? 'service' : 'material');
    const disabled = old ? 'disabled' : '';
    const defaults = familyDefaults(db.log);
    const fields =
      input('Code', 'Code', oldCode, 'required maxlength="32" ' + disabled) +
      select('Kind', 'Type', kinds(op), kind, disabled) +
      input(
        'Name',
        vend ? 'Nom de l’entreprise' : 'Désignation',
        old?.name || '',
        'required maxlength="120"',
        'full',
      );
    const vendorFields = () =>
      input(
        'Email',
        'E-mail (facultatif)',
        old?.email || '',
        'maxlength="140" type="email"',
        'full',
      ) +
      input('Discount', 'Remise négociée (%)', old ? moneyStr(old.discount) : '0', decimal) +
      select('Channel', 'Canal de commande', channels, old?.channel || 'manual') +
      '<small class="full">La remise est proposée lors de la saisie des tarifs bruts. Elle ne modifie aucun tarif existant. Les commandes restent locales.</small>';
    const itemFields = () =>
      input(
        'Family',
        'Famille (facultatif)',
        old?.family || '',
        'maxlength="80" list="catFamilies"',
      ) +
      select(
        'Tax',
        'TVA proposée',
        vat.map((t) => [t, t + ' %']),
        old?.tax || '20',
      ) +
      '<datalist id="catFamilies">' +
      [...defaults.values()].map(([f]) => '<option value="' + esc(f) + '"></option>').join('') +
      '</datalist>' +
      '<small class="full" id="catTaxHelp" role="status"></small>' +
      select(
        'Unit',
        'Unité de base',
        units.map((u) => [u, u]),
        old?.unit || (kind === 'service' ? 'h' : 'u'),
        disabled,
      ) +
      input('Target', 'Stock cible au dépôt', old ? qty(old.target) : '0', decimal) +
      input(
        'PackName',
        'Conditionnement',
        offer?.packName || old?.packName || 'unité',
        'maxlength="24"',
      ) +
      input(
        'Pack',
        'Unités par conditionnement',
        qty(offer?.pack || old?.pack || '1000'),
        decimal,
      ) +
      '<details class="full catAssist" id="catConverter"><summary>Convertir une palette de boîtes</summary><div class="fields">' +
      input('Boxes', 'Boîtes par palette', '20', decimal) +
      input('Contents', 'Unités par boîte', '10', decimal) +
      btn('catMultiply', 'Appliquer au conditionnement', 'ok', 'btn full') +
      '</div></details>' +
      select('Vendor', 'Entreprise retenue', [], '', '', 'full') +
      input(
        'Price',
        'Prix net unitaire HT (€)',
        offer ? moneyStr(offer.price) : old ? moneyStr(old.price) : '',
        decimal,
      ) +
      '<div class="catResult" id="catTotal" role="status"></div>' +
      '<details class="full catAssist"><summary>Appliquer la remise sur un prix brut</summary><div class="fields">' +
      input('Gross', 'Prix unitaire brut HT (€)', '', decimal) +
      '<div id="catNet" class="catResult" role="status"></div>' +
      btn('catDiscounted', 'Reprendre ce prix net', 'ok', 'btn full') +
      '</div></details>' +
      '<small class="full">Enregistrez le prix net par unité de base, remise déduite. Les devis et commandes déjà saisis conservent leurs montants.</small>';
    const formTitle = vend
      ? old
        ? 'Modifier le tiers'
        : 'Nouveau tiers'
      : old
        ? 'Modifier l’article'
        : 'Nouvel article';
    show(
      formTitle,
      '<div class="fields catForm" data-op="' +
        op +
        '" data-origin="' +
        esc(oldCode) +
        '">' +
        fields +
        (vend ? vendorFields() : itemFields()) +
        '</div>' +
        errorBox,
      'catSave',
      'Enregistrer',
    );
    modal.className = 'catDialog';
    if (!vend) {
      const taxHint = (apply = false) => {
        const f = val('Family');
        const match = defaults.get(f.toLocaleLowerCase('fr'));
        if (apply && match) $('catTax').value = match[1];
        $('catTaxHelp').textContent = match
          ? 'Taux initial de la famille · ' +
            match[1] +
            ' %. Vérifiez le taux applicable à cet article.'
          : 'Le taux du premier article d’une famille sert de suggestion modifiable pour les articles suivants.';
      };
      $('catFamily').oninput = () => taxHint(true);
      taxHint();
      const conditions = () => {
        const service = val('Kind') === 'service';
        const list = [...db.vendors.values()]
          .filter((v) => suitable(v, val('Kind')))
          .sort(sortName)
          .map((v) => [v.code, fullVendor(v)]);
        $('catVendor').innerHTML = optionsFor([['', 'Sans tiers'], ...list], tier);
        for (const field of ['catTarget', 'catPack', 'catPackName']) $(field).disabled = service;
        $('catConverter').hidden = service;
        if (service) {
          $('catUnit').value = old?.unit || 'h';
          $('catPackName').value = old?.packName || 'unité';
          $('catPack').value = '1';
          $('catTarget').value = '0';
        } else if (!old) $('catUnit').value = 'u';
      };
      const review = () => {
        const unit = val('Unit'),
          n = scaled(val('Pack'), 3),
          p = scaled(val('Price'), 2);
        let info = 'Renseignez le prix net par ' + unit + '.';
        if (n > 0n && p > 0n)
          try {
            info = monetary(Supply.line(n, p)) + ' HT pour ' + qty(n) + ' ' + unit;
          } catch {
            info = 'Conditionnement hors limites.';
          }
        $('catTotal').textContent = info;
        const gross = scaled(val('Gross'), 2);
        const vendor = db.vendors.get(val('Vendor'));
        $('catNet').textContent = vendor
          ? 'Remise ' +
            moneyStr(vendor.discount) +
            ' %' +
            (gross > 0n
              ? ' · ' + monetary(netPrice(gross, BigInt(vendor.discount))) + ' net HT'
              : '')
          : 'Sélectionnez un tiers.';
      };
      $('catKind').onchange = () => {
        conditions();
        review();
      };
      modal.querySelector('.catForm').oninput = review;
      conditions();
      review();
    }
    $(old ? 'catName' : 'catCode').focus();
  }
  function discount() {
    const vendor = Sales.supply().vendors.get(val('Vendor'));
    validate(vendor, 'Sélectionnez le fournisseur du tarif.');
    const gross = BigInt(dec(val('Gross'), 2, 'le tarif brut positif', 1n));
    const net = netPrice(gross, BigInt(vendor.discount));
    validate(net > 0n, 'Le prix remisé doit atteindre un centime.');
    $('catPrice').value = moneyStr(net);
    $('catPrice').dispatchEvent(new Event('input', { bubbles: true }));
  }
  function convert() {
    const pack = packSize(scaled(val('Boxes'), 3), scaled(val('Contents'), 3));
    $('catPack').value = qty(pack);
    $('catPackName').value = 'palette';
    $('catPack').dispatchEvent(new Event('input', { bubbles: true }));
  }
  function save() {
    const { op, origin } = modal.querySelector('.catForm').dataset;
    const db = Sales.supply();
    const raw = Object.fromEntries(keys[op].map((k) => [k, val(k[0].toUpperCase() + k.slice(1))]));
    const entry = checked(op, raw, db);
    validate(
      origin ? origin === entry.code : !source(db, op).has(entry.code),
      'Ce code existe déjà. Modifiez la fiche existante ou changez le code.',
    );
    commit([entry]);
    detail(op, entry.code);
    tell('Fiche enregistrée.');
  }

  function labels() {
    const selected = [...$('catList').querySelectorAll('.catCheck:checked')];
    validate(selected.length, 'Cochez les articles à imprimer.');
    const { items } = Sales.supply();
    show(
      'Étiquettes des articles',
      '<div id="catLabels" class="catLabels">' +
        selected
          .map((c) => {
            const i = items.get(c.value);
            return (
              '<div><strong>' +
              esc(i.code) +
              '</strong><span>' +
              esc(i.name) +
              '</span><small>' +
              esc(i.packName) +
              ' · ' +
              qty(i.pack) +
              ' ' +
              esc(i.unit) +
              '</small></div>'
            );
          })
          .join('') +
        '</div>',
      'catPrint',
      'Imprimer',
      true,
    );
  }
  function printContent() {
    return modal.open && $('catLabels')
      ? '<div class="catLabels">' + $('catLabels').innerHTML + '</div>'
      : '';
  }
  let pending;
  function importFile(op) {
    pending = null;
    const vendor = op === 'vendor';
    const guide = vendor
      ? 'Indiquez le type supplier ou subcontractor et le canal manual ou edi. La remise s’exprime en %.'
      : 'Choisissez material ou service. Le prix net HT est en euros par unité de base, le contenu et la cible en unités. Importez d’abord les fournisseurs. Unités admises · ' +
        units.join(', ') +
        '. TVA en % · ' +
        vat.join(' / ') +
        '.';
    show(
      vendor ? 'Importer des tiers' : 'Importer des articles',
      '<div class="catImport"><div>' +
        action('catModel', 'Modèle CSV', op, 'download') +
        '</div><p>CSV UTF-8 séparé par des points-virgules, jusqu’à 1 000 fiches et 2 Mo. Conservez les codes au format texte pour garder les zéros en tête.</p><p>' +
        esc(guide) +
        '</p>' +
        '<label>Fichier CSV<input type="file" id="catFile" accept=".csv,text/csv"></label>' +
        errorBox +
        '<div role="status" id="catPreview"></div></div>',
      'catApply',
      'Importer',
    );
    modal.className = 'catDialog';
    const file = $('catFile'),
      preview = $('catPreview'),
      message = $('catError');
    const submit = modal.querySelector('[data-act=catApply]');
    submit.disabled = true;
    file.onchange = async () => {
      const selected = file.files[0];
      submit.disabled = true;
      pending = null;
      preview.textContent = message.textContent = '';
      if (!selected) return;
      try {
        validate(selected.size <= 2000000, 'Sélectionnez un fichier de 2 Mo maximum.');
        const buffer = await selected.arrayBuffer();
        if (!file.isConnected || file.files[0] !== selected) return;
        let data;
        try {
          data = new TextDecoder('utf-8', { fatal: true }).decode(buffer);
        } catch {
          throw Error('Enregistrez le fichier au format UTF-8.');
        }
        const entries = previewCsv(op, data, Sales.supply());
        const changed = entries.filter((e) => e.status !== 'Identique');
        const updates = changed.filter((e) => e.status === 'Mise à jour').length;
        const rows = entries
          .slice(0, 50)
          .map(({ draft: d, status }) => [
            esc(d.code),
            esc(d.name),
            vendor ? moneyStr(d.discount) + ' %' : amount(d.price),
            status,
          ]);
        preview.innerHTML =
          '<p><b>' +
          entries.length +
          ' fiches</b> · ' +
          (changed.length - updates) +
          ' à créer · ' +
          updates +
          ' à mettre à jour · ' +
          (entries.length - changed.length) +
          ' inchangées</p>' +
          (entries.length > 50 ? '<p>Aperçu des 50 premières fiches.</p>' : '') +
          table(['Code', 'Nom', vendor ? 'Remise' : 'Net HT', 'Opération'], rows) +
          (updates
            ? '<label class="catSelect"><input type="checkbox" id="catReplace"> Mettre à jour les ' +
              updates +
              ' fiches existantes concernées.</label>'
            : '');
        pending = { op, drafts: changed.map((e) => e.draft), updates };
        submit.disabled = !changed.length;
      } catch (e) {
        message.textContent = e.message;
      }
    };
  }
  function apply() {
    validate(pending?.drafts.length, 'Sélectionnez un fichier avec des modifications.');
    validate(
      !pending.updates || $('catReplace')?.checked,
      'Confirmez la mise à jour des fiches existantes.',
    );
    const { op, drafts } = pending;
    commit(drafts);
    pending = null;
    directory(op);
    tell('Import terminé · ' + drafts.length + ' fiches enregistrées.');
  }
  function handle(k, el) {
    const code = el?.dataset.key;
    try {
      switch (k) {
        case 'vendors':
          directory('vendor');
          break;
        case 'supplies':
          directory('item');
          break;
        case 'vendorNew':
          editor('vendor');
          break;
        case 'itemNew':
          editor('item', '', code);
          break;
        case 'vendorEdit':
          editor('vendor', code);
          break;
        case 'itemEdit':
          editor('item', code);
          break;
        case 'vendorOpen':
          detail('vendor', code);
          break;
        case 'itemOpen':
          detail('item', code);
          break;
        case 'catChoose': {
          const offer = Sales.supply().log.find((e) => e.op === 'item' && e.ref === code);
          validate(offer, 'Tarif introuvable.');
          editor('item', offer.code, '', offer);
          break;
        }
        case 'catSave':
          save();
          break;
        case 'catMultiply':
          convert();
          $('catError').textContent = '';
          break;
        case 'catDiscounted':
          discount();
          $('catError').textContent = '';
          break;
        case 'catImport':
          importFile(code);
          break;
        case 'catApply':
          apply();
          break;
        case 'catDownload':
          download(code, [...source(Sales.supply(), code).values()]);
          break;
        case 'catModel':
          download(code, []);
          break;
        case 'catLabels':
          labels();
          break;
        case 'catPrint':
          window.print();
          break;
        default:
          return false;
      }
    } catch (e) {
      if (modal.open && $('catError')) {
        $('catError').textContent = e.message;
        $('catError').scrollIntoView({ block: 'nearest' });
      } else tell(e.message);
    }
    return true;
  }
  return {
    handle,
    printContent,
    previewCsv,
    exportCsv,
    netPrice,
    packSize,
    familyDefaults,
    priceLog,
  };
})();
