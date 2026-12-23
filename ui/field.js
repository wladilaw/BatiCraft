'use strict';
// MOB-004, FOL-001 et FOL-002. Deux vues de démonstration d'un seul dossier
// local. La lecture sur copie et les rôles ne sont pas un contrôle d'accès.
const Field = (() => {
  const { check } = SalesBook;
  const maxBytes = 120 * 1024;
  const normal = (s) =>
    s
      .normalize('NFD')
      .replace(/\p{M}/gu, '')
      .toLowerCase()
      .replace(/[\u00A0\u202F]/g, ' ');
  const validPhoto = (s) =>
    typeof s === 'string' &&
    s.length <= 165000 &&
    /^data:image\/png;base64,iVBORw0KGgo[A-Za-z0-9+/]+={0,2}$/.test(s);
  function sharedNote(n) {
    return { date: n.date, content: n.content, photo: validPhoto(n.photo) ? n.photo : '' };
  }
  // Liste blanche commune à la lecture sur copie, à la recherche et à
  // l’export. Aucune référence aux objets du dossier dans le résultat.
  function teamCopy(model) {
    return {
      title: model.title,
      tasks: model.tasks.map((t) => ({
        name: t.name,
        date: t.date,
        time: t.time,
        done: t.done,
        notes: t.notes.filter((n) => !n.private).map(sharedNote),
      })),
    };
  }
  function project(title, site, slots, notes, charges, role = 'team') {
    const office = role === 'office';
    const byId = new Map();
    const tasks = slots
      .filter((s) => s.ref === site.ref)
      .map((s) => {
        const task = { name: s.task, date: s.date, time: s.time, done: s.done, notes: [] };
        if (office) task.id = s.id;
        byId.set(s.id, task);
        return task;
      });
    for (const n of notes) {
      if (n.source !== site.ref || !byId.has(n.task) || (n.audience !== 'team' && !office))
        continue;
      const note = sharedNote(n);
      if (office) note.private = n.audience === 'office';
      byId.get(n.task).notes.push(note);
    }
    for (const task of tasks) task.notes.sort((a, b) => a.date.localeCompare(b.date)).reverse();
    tasks.sort((a, b) => (a.date + a.time).localeCompare(b.date + b.time));
    if (!office) return { title, tasks };
    const costs = site.expenses.map((e) => ({
      label: e.label,
      date: e.date,
      amount: Supply.line(BigInt(e.qty), BigInt(e.price)),
    }));
    for (const item of charges)
      costs.push({
        label: item.note || item.code || 'Imputation',
        date: item.date,
        amount: item.amount,
      });
    return { title, tasks, costs, active: site.status === 'active' };
  }
  function search(model, query) {
    const tokens = normal(query.trim()).split(/\s+/);
    const matches = (fields) => {
      const index = normal(fields.join(' '));
      return tokens.every((word) => index.includes(word));
    };
    const tasks = model.tasks.filter((t) =>
      matches([t.name, dateText(t.date), t.time, ...t.notes.map((n) => n.content)]),
    );
    if (!model.costs) return { title: model.title, tasks };
    const costs = model.costs.filter((c) =>
      matches([c.label, dateText(c.date), monetary(c.amount)]),
    );
    return { title: model.title, tasks, costs, active: model.active };
  }
  const noteHtml = (n) =>
    '<div class="fieldNote"><small>' +
    esc(dateText(n.date)) +
    (n.private ? ' · Bureau uniquement' : ' · Équipe') +
    '</small>' +
    '<p>' +
    esc(n.content) +
    '</p>' +
    (n.photo
      ? '<img loading="lazy" src="' + esc(n.photo) + '" alt="Photo jointe à la note">'
      : '') +
    '</div>';
  function timeline(model) {
    const list = model.tasks.map(
      (t) =>
        '<article class="fieldTask"><div class="fieldHeading"><span>' +
        esc(dateText(t.date) + ' · ' + t.time) +
        '</span>' +
        '<span class="hubTag' +
        (t.done ? '' : ' soon') +
        '">' +
        (t.done ? 'Pointée' : 'Prévue') +
        '</span></div><h3>' +
        esc(t.name) +
        '</h3>' +
        t.notes.map(noteHtml).join('') +
        (model.active
          ? btn('fieldWrite', 'Ajouter une note', 'plus', 'btn', 'data-key="' + esc(t.id) + '"')
          : '') +
        '</article>',
    );
    if (model.costs?.length)
      list.push(
        '<article class="fieldCosts"><h3>Dépenses et imputations HT</h3>' +
          model.costs
            .map(
              (c) =>
                '<div class="fieldHeading"><span>' +
                esc(c.label) +
                '<small>' +
                dateText(c.date) +
                '</small></span><b>' +
                monetary(c.amount) +
                '</b></div>',
            )
            .join('') +
          '</article>',
      );
    return (
      list.join('') || '<p class="fieldEmpty">Aucune intervention ou note pour cette sélection.</p>'
    );
  }
  function snapshotHtml(model, date) {
    const copy = teamCopy(model);
    return (
      '<!doctype html><html lang="fr"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">' +
      "<meta http-equiv=\"Content-Security-Policy\" content=\"default-src 'none'; img-src data:; style-src 'unsafe-inline'; base-uri 'none'\">" +
      '<title>Journal de chantier</title><style>body{font:15px/1.5 system-ui;color:#192f34;background:#f5f8f7;margin:auto;padding:16px;max-width:660px;overflow-wrap:anywhere}article{padding:16px;background:white;border-radius:10px;margin-bottom:12px;break-inside:avoid}small{color:#526773}h1{font-size:22px}img{max-width:100%;max-height:300px}.fieldHeading{display:flex;justify-content:space-between;gap:12px;color:#11684e}.fieldNote{border-top:1px solid #dfe6e9;padding-top:12px}</style></head>' +
      '<body><p>Copie de l’équipe · ' +
      esc(dateText(date)) +
      ' · Lecture seule</p><h1>' +
      esc(copy.title) +
      '</h1>' +
      timeline(copy) +
      '</body></html>'
    );
  }

  let state;
  function refresh(role) {
    const { sites, slots } = Sales.ops(),
      site = sites.find((s) => s.ref === state.ref);
    check(site, 'Chantier introuvable.');
    const { fieldNotes, costs } = Sales.supply();
    const title = docs.find((q) => q.ref === site.ref).title;
    state.model = project(
      title,
      site,
      slots,
      fieldNotes,
      role === 'office' ? costs.get(site.ref) || [] : [],
      role,
    );
    state.role = role;
    state.offline = false;
    state.asOf = day();
  }
  function render() {
    const { model, role, offline } = state;
    const office = role === 'office' && !offline;
    const pane =
      '<div id="fieldView"><div class="fieldHeading"><h2>' +
      esc(model.title) +
      '</h2>' +
      '<span id="fieldStatus" class="hubTag' +
      (offline ? ' soon' : '') +
      '">' +
      (offline ? 'Sur copie · Lecture seule' : 'Dossier local') +
      '</span></div>' +
      '<div class="fieldTools"><label>Vue simulée<select id="fieldRole"' +
      (offline ? ' disabled' : '') +
      '><option value="team">Compagnon</option><option value="office"' +
      (office ? ' selected' : '') +
      '>Bureau</option></select></label>' +
      btn(
        'fieldToggle',
        offline ? 'Reprendre' : 'Simuler une coupure',
        offline ? 'redo' : 'clock',
        'btn',
      ) +
      btn('fieldExport', 'Copie équipe', 'download', 'btn') +
      '</div>' +
      '<p class="fieldHint">' +
      (offline
        ? 'La consultation repose sur la copie des tâches et notes d’équipe du ' +
          esc(dateText(state.asOf)) +
          '. À la reprise, le journal est relu dans le dossier.'
        : 'Ces deux vues sont accessibles depuis ce poste. Aucun compte distant ni synchronisation. La copie HTML en clair contient toutes les tâches et notes d’équipe.') +
      '</p>' +
      '<label class="fieldSearch">' +
      icon('search') +
      '<input type="search" id="fieldSearch" autocomplete="off" aria-label="Rechercher dans le journal" placeholder="Rechercher dans ce journal"></label>' +
      (office && !model.active
        ? '<p class="fieldHint">Le chantier est terminé. Le journal reste consultable.</p>'
        : '') +
      '<p id="fieldError" role="alert" class="error"></p><div id="fieldResults"></div></div>';
    show('Journal de chantier', pane);
    modal.className = 'fieldDialog';
    $('fieldRole').onchange = () => {
      if (state.offline) return;
      refresh($('fieldRole').value);
      render();
    };
    const filter = () => {
      $('fieldResults').innerHTML = timeline(search(state.model, $('fieldSearch').value));
    };
    $('fieldSearch').oninput = filter;
    filter();
  }
  function toggle() {
    if (state.offline) refresh(state.role);
    else {
      state.model = teamCopy(state.model);
      state.offline = true;
    }
    render();
  }
  function download() {
    const a = document.createElement('a');
    a.href = URL.createObjectURL(
      new Blob([snapshotHtml(state.model, state.asOf)], { type: 'text/html;charset=utf-8' }),
    );
    a.download = 'Journal-equipe-' + state.asOf + '.html';
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 10000);
  }
  function writable() {
    check(
      state && !state.offline && state.role === 'office' && state.model.active,
      'Saisie réservée à la vue Bureau du chantier actif, hors coupure simulée.',
    );
  }
  function dimensions(bytes) {
    check(
      bytes.byteLength >= 33 && bytes.byteLength <= maxBytes,
      'Ajoutez un fichier PNG de 120 Kio maximum.',
    );
    const info = new DataView(bytes);
    check(
      info.getUint32(0) === 0x89504e47 &&
        info.getUint32(4) === 0x0d0a1a0a &&
        info.getUint32(8) === 13 &&
        info.getUint32(12) === 0x49484452,
      'Le fichier ne contient pas une image PNG valide.',
    );
    const w = info.getUint32(16),
      h = info.getUint32(20);
    check(w && h && w <= 2048 && h <= 2048, 'Utilisez une image de 2 048 pixels par côté maximum.');
    return { w, h };
  }
  async function picture(file) {
    check(file.size <= maxBytes, 'Choisissez une image PNG de 120 Kio maximum.');
    const { w, h } = dimensions(await file.arrayBuffer());
    const bitmap = await createImageBitmap(file);
    try {
      check(bitmap.width === w && bitmap.height === h, 'Dimensions du PNG incohérentes.');
      // Réencoder uniquement les pixels, sans métadonnées ni nom original.
      const canvas = document.createElement('canvas');
      canvas.width = w;
      canvas.height = h;
      canvas.getContext('2d').drawImage(bitmap, 0, 0);
      const data = canvas.toDataURL('image/png');
      check(
        validPhoto(data) && data.length <= 22 + 4 * Math.ceil(maxBytes / 3),
        'Réduisez les dimensions de l’image pour conserver un PNG de 120 Kio maximum.',
      );
      return data;
    } finally {
      bitmap.close();
    }
  }
  function editor(taskId) {
    writable();
    const task = state.model.tasks.find((t) => t.id === taskId);
    check(task, 'Intervention introuvable.');
    state.draft = { taskId, photo: '', loading: false };
    show(
      'Ajouter une note',
      '<div class="fieldEditor"><b>' +
        esc(task.name) +
        '</b><label>Commentaire<input id="fieldContent" maxlength="140" required></label>' +
        '<label>Visibilité<select id="fieldAudience"><option value="office">Bureau uniquement</option><option value="team">Bureau et équipe</option></select></label>' +
        '<p class="fieldHint">Les notes d’équipe et leurs photos figurent dans les copies HTML. Vérifiez le contenu avant de les partager.</p>' +
        '<label>Photo facultative · PNG, 120 Kio maximum<input type="file" id="fieldPhoto" accept="image/png"></label>' +
        '<div id="fieldPicture"></div><p id="fieldError" role="alert" class="error"></p>' +
        btn('fieldCancel', 'Revenir au journal', '', 'hubLink') +
        '</div>',
      'fieldSave',
      'Enregistrer la note',
    );
    modal.className = 'fieldDialog';
    const picker = $('fieldPhoto'),
      draft = state.draft;
    picker.onchange = async () => {
      const file = picker.files[0];
      if (!file) return;
      draft.loading = true;
      picker.disabled = true;
      const save = modal.querySelector('[data-act=fieldSave]');
      save.disabled = true;
      $('fieldError').textContent = '';
      try {
        const photo = await picture(file);
        if (picker !== $('fieldPhoto')) return;
        draft.photo = photo;
        $('fieldPicture').innerHTML =
          '<img alt="Photo à enregistrer" src="' +
          esc(photo) +
          '">' +
          btn('fieldClear', 'Retirer la photo', 'trash', 'btn');
      } catch (error) {
        if (picker === $('fieldPhoto'))
          $('fieldError').textContent = error.message || 'Photo illisible.';
      } finally {
        draft.loading = false;
        picker.value = '';
        picker.disabled = false;
        save.disabled = false;
      }
    };
    $('fieldContent').focus();
  }
  function save() {
    writable();
    const { taskId, photo, loading } = state.draft;
    const content = $('fieldContent').value.trim(),
      audience = $('fieldAudience').value;
    check(!loading && content, 'Renseignez le commentaire avant de valider la note.');
    Sales.postSupply({
      op: 'field',
      ref: Supply.next('NOTE'),
      date: day(),
      source: state.ref,
      task: taskId,
      content,
      photo,
      audience,
    });
    delete state.draft;
    refresh('office');
    render();
  }
  function handle(k, el) {
    try {
      switch (k) {
        case 'fieldView':
          state = { ref: el.dataset.key };
          refresh('team');
          render();
          break;
        case 'fieldToggle':
          toggle();
          break;
        case 'fieldExport':
          download();
          break;
        case 'fieldWrite':
          editor(el.dataset.key);
          break;
        case 'fieldCancel':
          delete state.draft;
          render();
          break;
        case 'fieldClear':
          state.draft.photo = '';
          $('fieldPicture').replaceChildren();
          break;
        case 'fieldSave':
          save();
          break;
        default:
          return false;
      }
    } catch (error) {
      if ($('fieldError')) $('fieldError').textContent = error.message;
      else tell(error.message);
    }
    return true;
  }
  return { handle, project, search, teamCopy, snapshotHtml, dimensions };
})();
