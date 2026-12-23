'use strict';
// Profils d'affichage locaux. Ils ne constituent pas une authentification.
const Workspaces = (() => {
  const prefix = 'baticraft.dossier.2',
    main = 'PRINCIPAL';
  const localName = (value) => typeof value === 'string' && /^[A-Z0-9][A-Z0-9_-]{0,29}$/.test(value);
  function selected(hash) {
    const code = hash?.match(/^#dossier-([A-Z0-9][A-Z0-9_-]{0,29})$/)?.[1];
    return localName(code) ? code : main;
  }
  const current = selected(window.location.hash);
  const slot = (id) => prefix + (id === main ? '' : '.' + id);
  const localKey = slot(current);
  const columns = {
    ref: 'N° de devis',
    date: 'Date',
    client: 'Client',
    title: 'Chantier',
    site: 'Lieu',
    state: 'État',
  };
  const names = Object.keys(columns);
  const empty = () => ({
    profile: 'BUREAU',
    sort: 'recent',
    descending: false,
    columns: names,
    query: '',
    shortcut: false,
  });
  let memory = empty();
  const clean = (v) =>
    v &&
    localName(v.profile) &&
    ['recent', ...names].includes(v.sort) &&
    typeof v.descending === 'boolean' &&
    typeof v.shortcut === 'boolean' &&
    Array.isArray(v.columns) &&
    v.columns.includes('ref') &&
    v.columns.every((k) => names.includes(k)) &&
    new Set(v.columns).size === v.columns.length &&
    typeof v.query === 'string' &&
    v.query.length <= 140;
  const pref = (name = '') => 'baticraft.vues.' + current + '.' + name;
  function load(name) {
    if (privateTrial) return memory.profile === name || !name ? memory : { ...empty(), profile: name };
    try {
      const id = name || localStorage.getItem(pref()) || 'BUREAU';
      if (!localName(id)) return empty();
      const saved = JSON.parse(localStorage.getItem(pref(id)) || 'null');
      return clean(saved) && saved.profile === id ? saved : { ...empty(), profile: id };
    } catch {
      return empty();
    }
  }
  function write(p) {
    if (!clean(p)) throw Error('Indiquez un profil avec 1 à 30 lettres, chiffres, tirets ou soulignés.');
    if (privateTrial) {
      memory = p;
      return;
    }
    localStorage.setItem(pref(p.profile), JSON.stringify(p));
    localStorage.setItem(pref(), p.profile);
  }
  function refresh() {
    const p = load();
    $('favoriteQuotes').hidden = !p.shortcut;
    $('favoriteQuotes').title = 'Devis favoris · ' + p.profile;
  }
  function folders() {
    const list = new Set([main]);
    for (let i = 0; i < localStorage.length; i++) {
      const k = localStorage.key(i);
      if (k?.startsWith(prefix + '.') && localName(k.slice(prefix.length + 1)))
        list.add(k.slice(prefix.length + 1));
    }
    list.add(current);
    show(
      'Dossiers locaux',
      '<p>Chaque dossier a ses propres devis, ventes, achats et chantiers. Les données restent en clair dans ce navigateur et sont accessibles à toute personne qui utilise ce profil.</p>' +
        '<div class="hubSetup">' +
        [...list]
          .map((id) =>
            btn(
              'folderOpen',
              id + (id === current ? ' · actif' : ''),
              'folder',
              'btn',
              'data-key="' + id + '"' + (id === current ? ' disabled' : ''),
            ),
          )
          .join('') +
        '</div>' +
        '<label class="workCode">Nouveau dossier<input id="folderName" placeholder="ATELIER" maxlength="30" autocomplete="off"></label>' +
        '<p>La création ouvre une démo temporaire dans ce dossier. Cliquez sur « Mon dossier local » pour y créer ou importer vos données. Exportez les essais en cours avant de changer de dossier.</p><p id="workError" class="error" role="alert"></p>',
      'folderNew',
      'Ouvrir ce dossier',
    );
  }
  function switchTo(id, fresh = false) {
    if (!localName(id))
      throw Error('Choisissez un identifiant de 1 à 30 caractères sans accents ni espaces.');
    if (fresh && (id === main || id === current || localStorage.getItem(slot(id)) !== null))
      throw Error('Ce dossier existe déjà. Choisissez un autre identifiant.');
    if (!privateTrial && !storeDoc()) throw Error('Exportez votre dossier avant de changer de société.');
    window.location.hash = 'dossier-' + id;
    window.location.reload();
  }
  function settings() {
    const p = load();
    show(
      'Ma vue des devis',
      '<p>Les profils mémorisent la présentation de cette liste sur cet appareil. Ils partagent les mêmes données et droits.</p>' +
        '<div class="fields"><label>Profil local<input maxlength="30" value="' +
        p.profile +
        '" id="viewProfile"></label>' +
        btn('viewSwitch', 'Charger ce profil', 'user', 'btn') +
        '<label>Classer par<select id="viewSort"><option value="recent">Dernier devis ouvert</option>' +
        names
          .map(
            (k) =>
              '<option value="' +
              k +
              '" ' +
              (p.sort === k ? 'selected' : '') +
              '>' +
              columns[k] +
              '</option>',
          )
          .join('') +
        '</select></label>' +
        '<label>Ordre<select id="viewDirection"><option value="asc">Croissant</option><option value="desc" ' +
        (p.descending ? 'selected' : '') +
        '>Décroissant</option></select></label>' +
        '<label class="full">Filtre initial<input id="viewFilter" value="' +
        esc(p.query) +
        '" maxlength="140"></label></div>' +
        '<div class="viewChoices">' +
        names
          .map(
            (k) =>
              '<label><input type="checkbox" value="' +
              k +
              '" ' +
              (p.columns.includes(k) ? 'checked' : '') +
              (k === 'ref' ? ' disabled' : '') +
              '>' +
              columns[k] +
              '</label>',
          )
          .join('') +
        '</div>' +
        '<label class="viewStar"><input type="checkbox" id="viewStar" ' +
        (p.shortcut ? 'checked' : '') +
        '>Ajouter ma liste aux favoris du menu</label>' +
        '<p class="error" role="alert" id="workError"></p>',
      'viewSave',
      'Appliquer',
    );
  }
  function filter(rows, p, search, status) {
    const q = FollowUp.normalize(search.trim());
    const visible = rows
      .map((d, i) => ({ d, i, state: status(d) }))
      .filter(({ d, state }) =>
        FollowUp.normalize([d.ref, d.title, d.client, d.site, state].join(' ')).includes(q),
      );
    const field = (x) => (p.sort === 'state' ? x.state : x.d[p.sort]);
    return visible.sort(
      (a, b) =>
        (p.descending ? -1 : 1) *
        (p.sort === 'recent' ? a.i - b.i : field(a).localeCompare(field(b), 'fr', { numeric: true })),
    );
  }
  function quotesCSV(list) {
    const rows = [
      ['Devis', 'Date', 'Client', 'Chantier', 'Lieu', 'État', 'HT retenu', 'TTC retenu', 'Prochain rappel'],
      ...list.map(({ d, state, price, next }) => [
        d.ref,
        d.date,
        d.client,
        d.title,
        d.site,
        state,
        price?.ht,
        price?.ttc,
        next,
      ]),
    ];
    return '\uFEFF' + rows.map((row) => row.map(InvoiceBatch.cell).join(';')).join('\r\n') + '\r\n';
  }
  function quotes() {
    const p = load();
    show(
      'Devis clients',
      '<div class="workFilters"><input type="search" id="filterDoc" maxlength="140" placeholder="Numéro, chantier ou client" aria-label="Filtrer les devis" value="' +
        esc(p.query) +
        '">' +
        '<select id="qState" aria-label="État des devis"><option value="all">Tous les états</option><option value="draft">Brouillons</option><option value="waiting">En attente du client</option><option value="ready">À relancer</option><option value="accepted">Acceptés</option><option value="ongoing">En cours de réalisation</option><option value="billed">Facturés</option><option value="declined">Refusés</option></select>' +
        btn('viewEdit', 'Ma vue · ' + p.profile, 'menu', 'btn') +
        '<button class="btn" type="button" id="qCSV" title="Exporter les devis filtrés">' +
        icon('download') +
        'CSV</button></div>' +
        '<div class="fuFilters"><label>Du <input type="date" id="qFrom"></label><label>au <input type="date" id="qUntil"></label>' +
        '<select id="qSort" aria-label="Ordre de la liste"><option value="profile">Tri du profil</option><option value="ttc">TTC décroissant</option><option value="date">Plus récents</option><option value="reminder">Prochain rappel</option></select>' +
        '<span class="spacer"></span><span id="qAmount" aria-live="polite"></span></div><div id="results"></div>',
      'new',
      'Nouveau devis',
      true,
    );
    modal.className = 'qDirectory';
    const details = new Map(docs.map((d) => [d, { ...FollowUp.quoteState(d), price: Hub.quote(d) }]));
    let found = [];
    const update = () => {
      const state = $('qState').value,
        from = $('qFrom').value,
        until = $('qUntil').value;
      const invalid = from && until && from > until;
      found = filter(docs, p, $('filterDoc').value, (d) => details.get(d).state)
        .map((row) => ({ ...row, ...details.get(row.d) }))
        .filter(
          (x) =>
            (state === 'all' || state === x.group || (state === 'ready' && x.ready)) &&
            (!from || x.d.date >= from) &&
            (!until || x.d.date <= until),
        );
      const sort = $('qSort').value;
      if (sort === 'ttc') found.sort((a, b) => Number((b.price?.ttc ?? -1n) - (a.price?.ttc ?? -1n)));
      if (sort === 'date') found.sort((a, b) => b.d.date.localeCompare(a.d.date));
      if (sort === 'reminder') found.sort((a, b) => (a.next || 'z').localeCompare(b.next || 'z'));
      const incomplete = found.filter((x) => !x.price).length;
      $('qCSV').disabled = !found.length;
      $('qAmount').textContent =
        found.length +
        ' devis · ' +
        monetary(SalesBook.sum(found, (x) => x.price?.ttc || 0n)) +
        ' TTC cumulés' +
        (incomplete ? ' · ' + incomplete + ' à compléter' : '');
      $('results').innerHTML = found.length
        ? grid(
            [...p.columns.map((k) => columns[k]), 'HT / TTC', 'Actions'],
            found.map(({ d, i, state, group, price, next, ready }) => {
              const attr = 'data-key="' + esc(d.ref) + '"';
              return [
                ...p.columns.map((k) =>
                  k === 'ref'
                    ? btn('switch', d.ref, '', '', 'data-idx="' + i + '"') +
                      (next
                        ? '<small class="fuHint ' +
                          (ready ? 'fuDue' : '') +
                          '">Rappel ' +
                          dateText(next) +
                          '</small>'
                        : '')
                    : k === 'date'
                      ? dateText(d.date)
                      : k === 'state'
                        ? '<span class="fuTag fu-' + group + '">' + esc(state) + '</span>'
                        : esc(d[k]),
                ),
                price
                  ? '<span class="qPrice">' + monetary(price.ht) + '<b>' + monetary(price.ttc) + '</b></span>'
                  : 'À compléter',
                '<div class="qActs">' +
                  btn('followQuote', 'Suivi', '', '', attr) +
                  btn(
                    'transferIndex',
                    Sales.snapshot().chains.get(d.ref)?.final ? 'Facture' : 'Transférer',
                    '',
                    '',
                    'data-key="' + i + '"',
                  ) +
                  btn('reviseQuote', 'Nouvel indice', '', '', attr) +
                  btn('compareQuote', 'Comparer', '', '', attr) +
                  '</div>',
              ];
            }),
          )
        : '<p class="empty">' +
          (invalid ? 'La date de début dépasse la date de fin.' : 'Aucun devis ne correspond à ce filtre.') +
          '</p>';
    };
    $('filterDoc').oninput = update;
    for (const id of ['qState', 'qFrom', 'qUntil', 'qSort']) $(id).onchange = update;
    $('qCSV').onclick = () => {
      const a = document.createElement('a');
      a.href = URL.createObjectURL(new Blob([quotesCSV(found)], { type: 'text/csv;charset=utf-8' }));
      a.download = 'BatiCraft-devis-' + day() + '.csv';
      a.click();
      setTimeout(() => URL.revokeObjectURL(a.href), 30000);
    };
    update();
    $('filterDoc').focus();
  }
  function handle(k, el) {
    try {
      switch (k) {
        case 'folders':
          if (!privateTrial || portfolio) folders();
          break;
        case 'folderOpen':
          switchTo(el.dataset.key);
          break;
        case 'folderNew':
          switchTo($('folderName').value.trim().toUpperCase(), true);
          break;
        case 'viewEdit':
          settings();
          break;
        case 'viewSwitch':
        case 'viewSave': {
          const profile = $('viewProfile').value.trim().toUpperCase();
          if (!localName(profile)) throw Error('Saisissez un nom de profil sans espaces ni accents.');
          const value =
            k === 'viewSwitch'
              ? load(profile)
              : {
                  profile,
                  sort: $('viewSort').value,
                  descending: $('viewDirection').value === 'desc',
                  query: $('viewFilter').value.trim(),
                  shortcut: $('viewStar').checked,
                  columns: [...modal.querySelectorAll('.viewChoices input:checked')].map((e) => e.value),
                };
          write(value);
          refresh();
          quotes();
          break;
        }
        case 'favoriteQuotes':
          quotes();
          break;
        default:
          return false;
      }
    } catch (e) {
      if ($('workError')) $('workError').textContent = e.message;
      else tell('Stockage local inaccessible. Exportez le dossier.');
    }
    return true;
  }
  return { handle, refresh, quotes, selected, slot, localKey, current, main, filter, quotesCSV };
})();
