'use strict';
const $ = (id) => document.getElementById(id);
const paths = {
  plus: 'M12 5v14M5 12h14',
  file: 'M5 3h10l4 4v14H5zM14 3v5h5M9 12h6M9 16h4',
  book: 'M12 6Q7 3 2 5v14q5-2 10 1 5-3 10-1V5q-5-2-10 1v14',
  ruler: 'm3 16 13-13 5 5-13 13zM7 12l2 2m1-5 2 2m1-5 2 2',
  folder: 'M3 19V5h7l2 3h9v3M3 19h16l3-8H6z',
  help: 'M21 12a9 9 0 1 1-18 0 9 9 0 1 1 18 0M9 9a3 3 0 1 1 5 2l-2 2v1m0 3h.01',
  menu: 'M3 6h18M3 12h18M3 18h18',
  right: 'm9 6 6 6-6 6',
  download: 'M12 3v12m-5-5 5 5 5-5M4 15v5h16v-5',
  print: 'M6 9V3h12v6M6 17H3V9h18v8h-3M6 14h12v7H6zM17 11h1',
  edit: 'M15 5l4 4M4 20l5-1L21 7l-4-4L5 15z',
  undo: 'M8 5 3 10l5 5M3 10h11q7 0 7 8',
  redo: 'm16 5 5 5-5 5M21 10H10q-7 0-7 8',
  layers: 'M2 8l10-5 10 5-10 5zM2 12l10 5 10-5M2 16l10 5 10-5',
  note: 'M5 3h14v12l-6 6H5zM13 21v-6h6M8 8h8M8 12h4',
  image: 'M3 4h18v16H3zM3 17l6-6 4 4 3-3 5 5M16 8h.1',
  user: 'M16 8a4 4 0 1 1-8 0 4 4 0 1 1 8 0M4 21q0-7 8-7t8 7',
  calendar: 'M4 5h16v16H4zM8 3v4m8-4v4M4 10h16',
  pin: 'M12 22S4 14 4 9a8 8 0 0 1 16 0q0 5-8 13zM15 9a3 3 0 1 1-6 0 3 3 0 1 1 6 0',
  ok: 'm4 12 5 5L20 6',
  down: 'm6 9 6 6 6-6',
  more: 'M5 12h.2M12 12h.2M19 12h.2',
  close: 'M6 6l12 12M6 18 18 6',
  trash: 'M3 6h18M9 6V3h6v3M6 6l1 15h10l1-15M10 10v7m4-7v7',
  copy: 'M8 8h12v13H8zM15 8V3H3v12h5',
  up: 'M12 20V4m-6 6 6-6 6 6',
  arrow: 'M12 4v16m-6-6 6 6 6-6',
  eye: 'M2 12q10-15 20 0-10 15-20 0ZM15 12a3 3 0 1 1-6 0 3 3 0 1 1 6 0',
};
function icon(k) {
  return (
    '<i><svg aria-hidden="true" viewBox="0 0 24 24"><path d="' +
    paths[k] +
    '"' +
    (k === 'more' ? ' style="stroke-width:3"' : '') +
    ' /></svg></i>'
  );
}
document.querySelectorAll('[data-icon]').forEach((i) => (i.outerHTML = icon(i.dataset.icon)));
const esc = (s) =>
  String(s).replace(
    /[&<>"']/g,
    (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c],
  );
function btn(action, label, pic = '', cls = '', attrs = '') {
  return (
    '<button type="button" class="' +
    cls +
    '" data-act="' +
    action +
    '" ' +
    attrs +
    '>' +
    (pic ? icon(pic) : '') +
    esc(label) +
    '</button>'
  );
}
const units = ['m²', 'm³', 'ml', 'u', 'h', 'jour', 'forfait', 'kg', 'lot'];
const vat = ['0', '2,1', '5,5', '10', '20'];
const items = [
  ['PRE-01', 'Protection des sols et du mobilier', 'forfait', '145'],
  ['PRE-02', 'Dépose du revêtement existant', 'm²', '12,50'],
  ['PRE-03', 'Évacuation des gravats', 'forfait', '185'],
  ['MUR-01', 'Préparation des supports', 'm²', '14,50'],
  ['PNT-01', 'Peinture de finition', 'm²', '22', 'Blanc mat'],
  ['PNT-02', 'Peinture de finition', 'm²', '26', 'Satin lessivable'],
  ['PNT-03', 'Application de deux couches de peinture', 'm²', '24'],
  ['SOL-01', 'Pose de parquet contrecollé', 'm²', '68'],
  ['SOL-02', 'Fourniture et pose de plinthes', 'ml', '15,50'],
  ['SOL-03', 'Ragréage du sol', 'm²', '18'],
  ['ELE-01', 'Remplacement de prise murale', 'u', '62'],
  ['MO-01', 'Main-d’œuvre qualifiée', 'h', '52'],
];
const storageKey = 'baticraft.devis.1';
const clone = (obj) => JSON.parse(JSON.stringify(obj));
const day = () => {
  let d = new Date();
  return new Date(+d - d.getTimezoneOffset() * 60000).toISOString().slice(0, 10);
};
const dateText = (s) => s.split('-').reverse().join('/');
const priceText = (n) =>
  (n / 100n).toLocaleString('fr-FR') + ',' + String(n % 100n).padStart(2, '0') + ' €';
function scaled(value, places) {
  const s = value.trim().replace(',', '.');
  if (!/^\d+(?:\.\d+)?$/.test(s) || s.length > 17) return -1n;
  const [a, b = ''] = s.split('.');
  if (b.length > places) return -1n;
  const n = BigInt(a + b.padEnd(places, '0'));
  return n > 9007199254740991n ? -1n : n;
}
const line = (index = -1, q = '1', disc = '0', option = false) => {
  const [ref = '', name = '', unit = 'u', price = '0', extra = ''] = items[index] || [];
  return {
    ref,
    name: name + (extra ? ' · ' + extra : ''),
    unit,
    price,
    q,
    disc,
    tax: '10',
    option,
    hidden: false,
  };
};
const group = (name, rows = []) => ({ name, rows, option: false });
const blank = () => ({
  title: 'Nouveau devis',
  ref: '',
  client: '',
  site: '',
  date: day(),
  business: '',
  notes: '',
  image: '',
  groups: [group('Travaux')],
});
const demo = () => ({
  ...blank(),
  title: 'Rénovation d’un séjour',
  ref: 'DV-2026-001',
  client: 'Camille Martin',
  site: 'Reims',
  business: 'Atelier Modèle',
  notes: 'Protection du mobilier incluse.\nTeintes à confirmer avant le début des travaux.',
  groups: [
    group('Préparation du chantier', [line(0), line(1, '32')]),
    group('Peinture et finitions', [line(3, '64'), line(6, '64', '5')]),
    group('Revêtement de sol', [line(7, '32'), line(8, '22', '0', true)]),
  ],
});
function valid(d) {
  const text = (x, n = 140) => typeof x === 'string' && x.length <= n;
  return (
    d &&
    ['title', 'client', 'site', 'business', 'ref'].every((k) => text(d[k])) &&
    d.title.trim() &&
    d.ref.trim() &&
    text(d.date, 10) &&
    /^\d{4}-\d\d-\d\d$/.test(d.date) &&
    Number.isFinite(Date.parse(d.date)) &&
    new Date(d.date).toISOString().slice(0, 10) === d.date &&
    text(d.notes, 1600) &&
    text(d.image, 900000) &&
    (!d.image || /^data:image\/(png|jpeg);base64,[a-zA-Z0-9+/]+=*$/.test(d.image)) &&
    Array.isArray(d.groups) &&
    d.groups.length &&
    d.groups.length <= 100 &&
    d.groups.every(
      (g) =>
        g &&
        text(g.name) &&
        typeof g.option === 'boolean' &&
        Array.isArray(g.rows) &&
        g.rows.length <= 500 &&
        g.rows.every(
          (r) =>
            r &&
            text(r.name, 220) &&
            text(r.ref) &&
            units.includes(r.unit) &&
            vat.includes(r.tax) &&
            typeof r.option === 'boolean' &&
            typeof r.hidden === 'boolean' &&
            ['q', 'price', 'disc'].every((k) => text(r[k], 17)),
        ),
    ) &&
    d.groups.reduce((n, g) => n + g.rows.length, 0) <= 1500
  );
}
let docs = [demo()],
  doc = docs[0],
  past = [],
  future = [],
  collapsed = new Set(),
  active = [0, 0],
  wasm,
  lastResult,
  timer,
  editing = false,
  storageOK = true;
const modal = $('modal'),
  pop = $('pop');
function tell(t) {
  clearTimeout(timer);
  $('toast').hidden = false;
  $('toast').textContent = t;
  timer = setTimeout(() => ($('toast').hidden = true), 3600);
}
function storeDoc() {
  try {
    if (!persist) throw Error();
    if (localStorage.getItem(storageKey) !== previousSave) {
      persist = false;
      tell('Des devis ont changé dans un autre onglet. Exportez vos modifications puis rechargez.');
      throw Error();
    }
    const next = JSON.stringify(docs);
    if (next !== previousSave) localStorage.setItem(storageKey, next);
    previousSave = next;
    storageOK = true;
  } catch {
    storageOK = false;
  }
  $('saved').className = storageOK ? '' : 'warn';
  $('saved').innerHTML = storageOK ? icon('ok') + 'Enregistré en local' : 'Export requis';
  $('saved').title = storageOK
    ? 'Stockage de ce navigateur uniquement'
    : 'Stockage indisponible. Exportez votre devis.';
  $('undo').disabled = !past.length;
  $('redo').disabled = !future.length;
}
function remember() {
  past.push(clone(doc));
  if (past.length > 25) past.shift();
  future = [];
  editing = false;
}
function rewind(redo) {
  const from = redo ? future : past;
  if (!from.length) return;
  (redo ? past : future).push(clone(doc));
  doc = docs[0] = from.pop();
  collapsed.clear();
  render();
}
function useDoc(d) {
  docs = [d, ...docs.filter((x) => x !== d)];
  doc = d;
  past = [];
  future = [];
  collapsed.clear();
  active = [0, 0];
  closePanel();
  render();
  window.scrollTo(0, 0);
}
function options(list, selected, suffix = '') {
  return list
    .map(
      (x) =>
        '<option value="' +
        esc(x) +
        '"' +
        (selected === x ? ' selected' : '') +
        '>' +
        esc(x + suffix) +
        '</option>',
    )
    .join('');
}
function render() {
  editing = false;
  $('title').textContent = doc.title;
  $('ref').textContent = doc.ref;
  $('count').textContent = docs.length;
  $('recent').innerHTML = docs
    .slice(0, 5)
    .map(
      (d, i) =>
        '<button data-act="switch" data-idx="' +
        i +
        '" class="' +
        (i ? '' : 'current') +
        '">' +
        esc(d.title) +
        '<small>' +
        esc(d.ref) +
        '</small></button>',
    )
    .join('');
  $('meta').innerHTML =
    btn('info', doc.client || 'Ajouter un client', 'user') +
    btn('info', doc.site || 'Lieu du chantier', 'pin') +
    btn('info', dateText(doc.date), 'calendar');
  $('notes').value = doc.notes;
  $('imageState').innerHTML = doc.image
    ? btn('removeImage', 'Retirer l’image', 'close', 'danger')
    : '';
  active[0] = Math.max(0, Math.min(active[0], doc.groups.length - 1));
  active[1] = Math.min(active[1], doc.groups[active[0]].rows.length - 1);
  let n = 0;
  $('rows').innerHTML = doc.groups
    .map((g, a) => {
      const attrs = 'data-a="' + a + '"';
      let html =
        '<div class="group" ' +
        attrs +
        '>' +
        btn(
          'fold',
          '',
          collapsed.has(a) ? 'right' : 'down',
          'mini',
          'aria-label="Déplier ou replier le lot" aria-expanded="' + !collapsed.has(a) + '"',
        ) +
        '<span class="index">' +
        String(a + 1).padStart(2, '0') +
        '</span><strong>' +
        esc(g.name) +
        '</strong>' +
        (g.option ? '<span class="tag">Variante</span>' : '') +
        '<span class="amount" id="group' +
        a +
        '"></span><span class="iconend">' +
        btn('gmenu', '', 'more', 'mini', 'aria-label="Actions du lot ' + (a + 1) + '"') +
        '</span></div>';
      n += g.rows.length;
      if (collapsed.has(a)) return html;
      if (!g.rows.length)
        return (
          html +
          '<div class="empty">' +
          btn('add', 'Ajouter un poste dans ce lot', 'plus').replace(
            '<button',
            '<button ' + attrs,
          ) +
          '</div>'
        );
      return (
        html +
        g.rows
          .map((r, b) => {
            const no = a + 1 + '.' + (b + 1);
            const attr = (k, label) =>
              'data-field="' + k + '" aria-label="' + label + ' ' + no + '"';
            const field = (k, label) =>
              '<input ' +
              attr(k, label) +
              ' value="' +
              esc(r[k]) +
              '" maxlength="' +
              (k === 'name' ? 220 : 17) +
              '" ' +
              (k === 'name'
                ? 'placeholder="Désignation" title="' + esc(r.ref + ' ' + r[k]) + '"'
                : 'inputmode="decimal"') +
              '>';
            const opt = r.option || g.option;
            return (
              '<div class="line row' +
              (opt ? ' option' : '') +
              '" ' +
              attrs +
              ' data-b="' +
              b +
              '"><div>' +
              no +
              '</div><div class="name">' +
              field('name', 'Désignation') +
              (r.hidden ? '<span class="tag">Masqué</span>' : '') +
              (opt ? '<span class="tag">Option</span>' : '') +
              '</div>' +
              field('q', 'Quantité') +
              '<select ' +
              attr('unit', 'Unité') +
              '>' +
              options(units, r.unit) +
              '</select>' +
              field('price', 'Prix HT') +
              field('disc', 'Remise en %') +
              '<select ' +
              attr('tax', 'TVA') +
              '>' +
              options(vat, r.tax, ' %') +
              '</select><div class="amount" id="amount' +
              a +
              '-' +
              b +
              '"></div>' +
              btn('menu', '', 'more', 'mini', 'aria-label="Actions ligne ' + no + '"') +
              '</div>'
            );
          })
          .join('')
      );
    })
    .join('');
  $('linecount').textContent = n + (n === 1 ? ' ligne' : ' lignes');
  calculate();
  storeDoc();
}
function calculate() {
  wasm.reset();
  let issue = '',
    anyOptions = false,
    priceRows = [];
  doc.groups.forEach((g, a) => {
    let sub = 0n,
      bad = false;
    priceRows[a] = [];
    g.rows.forEach((r, b) => {
      const q = scaled(r.q, 3),
        p = scaled(r.price, 2),
        disc = scaled(r.disc, 2),
        tax = scaled(r.tax, 2),
        opt = g.option || r.option;
      anyOptions ||= opt;
      const net = wasm.add(q, p, disc, tax, Number(opt));
      const el = $('amount' + a + '-' + b);
      if (el) {
        el.textContent = net < 0n ? '—' : priceText(net);
        for (const [k, v] of Object.entries({
          q: q <= 0n,
          price: p < 0n,
          disc: disc < 0n || disc > 10000n,
        })) {
          el.parentElement
            .querySelector('[data-field=' + k + ']')
            .setAttribute('aria-invalid', String(v));
        }
      }
      if (net < 0n) {
        bad = true;
        issue ||=
          'Ligne ' +
          (a + 1) +
          '.' +
          (b + 1) +
          ' incorrecte. Quantité positive, prix HT ≥ 0 et remise de 0 à 100 %.';
      }
      if (!r.option || g.option) sub += net;
      priceRows[a][b] = net;
    });
    $('group' + a).textContent = bad ? '—' : priceText(sub);
  });
  const totals = [0, 1].map((o) => [0, 1, 2].map((field) => wasm.total(o, field)));
  if (totals.flat().some((t) => t < 0n)) issue ||= 'Le montant dépasse la capacité de calcul.';
  const pair = (label, t, cls = '') =>
    '<div class="pair ' + cls + '"><span>' + label + '</span><b>' + priceText(t) + '</b></div>';
  const html = issue
    ? '<p class="error">' + esc(issue) + '</p>'
    : pair('Total HT', totals[0][0]) +
      pair('TVA', totals[0][1]) +
      pair('Total TTC', totals[0][2], 'grand') +
      (anyOptions ? pair('Options hors total TTC', totals[1][2], 'extra') : '');
  $('summary').innerHTML = html;
  lastResult = { issue, html, priceRows };
}
function closePanel() {
  modal.close();
  modal.innerHTML = '';
  modal.className = '';
  pop.hidden = true;
  $('side').classList.remove('open');
}
function show(title, body, action = '', label = '', wide = false) {
  closePanel();
  modal.className = wide ? 'preview' : '';
  modal.innerHTML =
    '<div class="dialogbar"><h2 id="modalTitle">' +
    esc(title) +
    '</h2><div class="spacer"></div>' +
    btn('close', '', 'close', 'mini', 'aria-label="Fermer"') +
    '</div><div class="content">' +
    body +
    '</div>' +
    (action
      ? '<div class="actions">' +
        btn('close', 'Fermer', '', 'btn') +
        btn(action, label, '', 'btn ink') +
        '</div>'
      : '');
  modal.showModal();
}
function field(key, label, val = '', type = 'text', full = false, extra = '') {
  return (
    '<label class="' +
    (full ? 'full' : '') +
    '">' +
    label +
    '<input id="f-' +
    key +
    '" type="' +
    type +
    '" maxlength="140" value="' +
    esc(val) +
    '" ' +
    extra +
    '></label>'
  );
}
function nextRef() {
  let i = 1,
    s;
  do {
    s = 'DV-' + day().slice(0, 4) + '-' + String(i++).padStart(3, '0');
  } while (docs.some((d) => d.ref === s));
  return s;
}
function info(newDoc) {
  const x = newDoc ? { ...blank(), ref: nextRef(), business: doc.business, title: '' } : doc;
  show(
    newDoc ? 'Nouveau devis' : 'Informations du devis',
    '<form class="fields" id="form">' +
      field('title', 'Intitulé du chantier', x.title, 'text', true, 'required') +
      field('ref', 'Référence', x.ref, 'text', false, 'required') +
      field('date', 'Date', x.date, 'date', false, 'required') +
      field('client', 'Client', x.client) +
      field('site', 'Lieu des travaux', x.site) +
      field('business', 'Votre entreprise', x.business, 'text', true) +
      '<p id="formError" class="full error"></p></form>',
    'submit',
    newDoc ? 'Créer le devis' : 'Enregistrer',
  );
  $('form').onsubmit = (e) => {
    e.preventDefault();
    let data = {};
    for (const name of ['title', 'ref', 'date', 'client', 'site', 'business'])
      data[name] = $('f-' + name).value.trim();
    if (!data.title || !data.ref || !valid({ ...x, ...data }))
      return ($('formError').textContent = 'Vérifiez le titre, la référence et la date.');
    if (docs.some((d) => d.ref === data.ref && (newDoc || d !== doc)))
      return ($('formError').textContent = 'Cette référence existe déjà.');
    if (newDoc) useDoc({ ...x, ...data });
    else {
      remember();
      Object.assign(doc, data);
      closePanel();
      render();
    }
  };
  $('f-title').focus();
}
function add(r, a = active[0], pos, focus = 'name') {
  const g = doc.groups[a];
  if (g.rows.length >= 500 || doc.groups.reduce((n, x) => n + x.rows.length, 0) >= 1500)
    return tell('Limite de lignes atteinte.');
  remember();
  collapsed.delete(a);
  const b = pos ?? g.rows.length;
  g.rows.splice(b, 0, r);
  active = [a, b];
  closePanel();
  render();
  focusField(a, b, focus);
}
function focusField(a, b, k = 'name') {
  const el = document.querySelector(
    '.line[data-a="' + a + '"][data-b="' + b + '"] [data-field="' + k + '"]',
  );
  el?.focus();
  el?.select?.();
}
function chooseLot() {
  return (
    '<label class="full">Lot de destination<select id="dest">' +
    doc.groups
      .map(
        (g, a) =>
          '<option value="' +
          a +
          '" ' +
          (a === active[0] ? 'selected' : '') +
          '>' +
          esc(g.name) +
          '</option>',
      )
      .join('') +
    '</select></label>'
  );
}
function catalog() {
  show(
    'Bibliothèque de prix',
    '<div class="fields">' +
      chooseLot() +
      '<input class="full" id="search" type="search" placeholder="Référence ou désignation…" aria-label="Rechercher un article"></div><div id="found"></div>',
  );
  const norm = (s) =>
    s
      .toLowerCase()
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '');
  $('search').oninput = () => {
    $('found').innerHTML =
      items
        .map((item, i) =>
          norm(item.join(' ')).includes(norm($('search').value.trim()))
            ? '<button class="choose" data-act="insert" data-idx="' +
              i +
              '"><span>' +
              esc(item[1]) +
              '<br><small>' +
              esc(item[0] + ' ' + (item[4] || '')) +
              '</small></span><span class="spacer"></span><b>' +
              esc(item[3]) +
              ' € / ' +
              item[2] +
              '</b></button>'
            : '',
        )
        .join('') || '<p class="empty">Aucun article trouvé.</p>';
  };
  $('search').oninput();
  $('search').focus();
}
function measure() {
  show(
    'Métré d’un mur',
    '<div class="fields">' +
      chooseLot() +
      field('w', 'Largeur (m)', '5') +
      field('h', 'Hauteur (m)', '3') +
      field('ow', 'Largeur à déduire (m)', '1') +
      field('oh', 'Hauteur à déduire (m)', '2') +
      '<small class="full">Pour un mur sans ouverture, saisir zéro dans les deux déductions.</small><b class="full" id="surface"></b></div>',
    'addarea',
    'Créer une ligne au m²',
  );
  const calc = () => {
    const vals = ['w', 'h', 'ow', 'oh'].map((k) => scaled($('f-' + k).value, 3));
    const result = wasm.wall(...vals);
    $('surface').textContent =
      result <= 0n
        ? 'Surface nulle ou dimensions invalides.'
        : 'Surface nette · ' + areaText(result) + ' m²';
    modal.querySelector('[data-act=addarea]').disabled = result <= 0n;
    $('surface').dataset.value = String(result);
  };
  modal.querySelectorAll('input').forEach((el) => {
    el.inputMode = 'decimal';
    el.oninput = calc;
  });
  calc();
}
function areaText(n) {
  return n / 1000n + ',' + String(n % 1000n).padStart(3, '0');
}
function menu(el, lot) {
  const [a, b] = active,
    g = doc.groups[a],
    v = lot ? g : g.rows[b];
  const action = (act, label, pic, cls = '') => btn(act, label, pic, cls);
  pop.innerHTML = lot
    ? action('rename', 'Renommer le lot', 'edit') +
      action('add', 'Ajouter une ligne', 'plus') +
      action('toggleLot', v.option ? 'Inclure le lot' : 'Lot en option', 'layers') +
      (a ? action('gup', 'Monter le lot', 'up') : '') +
      (a + 1 < doc.groups.length ? action('gdown', 'Descendre le lot', 'arrow') : '') +
      (doc.groups.length > 1 ? action('gdelete', 'Supprimer le lot', 'trash', 'danger') : '')
    : action('after', 'Insérer après · F9', 'plus') +
      action('duplicate', 'Dupliquer la ligne', 'copy') +
      action('toggle', v.option ? 'Inclure dans le devis' : 'Passer en option', 'layers') +
      action('hide', v.hidden ? 'Afficher à l’impression' : 'Masquer à l’impression', 'eye') +
      (b ? action('up', 'Monter', 'up') : '') +
      (b < g.rows.length - 1 ? action('down', 'Descendre', 'arrow') : '') +
      (doc.groups.length > 1 ? action('transfer', 'Déplacer vers un lot', 'folder') : '') +
      action('delete', 'Supprimer · F10', 'trash', 'danger');
  pop.hidden = false;
  const rect = el.getBoundingClientRect();
  pop.style.left = Math.max(4, rect.right - pop.offsetWidth) + 'px';
  pop.style.top = Math.max(4, Math.min(innerHeight - pop.offsetHeight - 8, rect.bottom + 3)) + 'px';
  pop.querySelector('button').focus({ preventScroll: true });
}
function sheet() {
  const { html, priceRows } = lastResult;
  let body = '';
  doc.groups.forEach((g, a) => {
    const fields = g.rows
      .map((r, b) =>
        r.hidden
          ? ''
          : '<tr><td>' +
            esc(r.name) +
            (g.option || r.option ? ' <b>(option)</b>' : '') +
            '</td><td>' +
            esc(r.q) +
            '</td><td>' +
            esc(r.unit) +
            '</td><td>' +
            priceText(scaled(r.price, 2)) +
            '</td><td>' +
            esc(r.disc) +
            ' %</td><td>' +
            esc(r.tax) +
            ' %</td><td>' +
            priceText(priceRows[a][b]) +
            '</td></tr>',
      )
      .join('');
    if (fields) body += '<tr class="sub"><td colspan="7">' + esc(g.name) + '</td></tr>' + fields;
  });
  return (
    '<article class="page"><div class="pair"><b>' +
    esc(doc.business || 'BatiCraft') +
    '</b><span>' +
    dateText(doc.date) +
    '</span></div><h2>' +
    esc(doc.title) +
    '</h2><p>Devis ' +
    esc(doc.ref) +
    ' · Brouillon</p><p>' +
    esc([doc.client, doc.site].filter(Boolean).join(' · ')) +
    '</p>' +
    '<table><thead><tr><th>Désignation</th><th>Qté</th><th>Unité</th><th>PU HT</th><th>Rem.</th><th>TVA</th><th>Total HT</th></tr></thead><tbody>' +
    body +
    '</tbody></table>' +
    (doc.groups.some((g) => g.rows.some((r) => r.hidden))
      ? '<p><small>Certaines lignes sont masquées. Les totaux tiennent compte de tous les postes retenus.</small></p>'
      : '') +
    '<div class="printTotals">' +
    html +
    '</div><section class="breaks">' +
    esc(doc.notes) +
    '</section>' +
    (doc.image ? '<img alt="Illustration du chantier" src="' + esc(doc.image) + '">' : '') +
    '<footer>BatiCraft · Simulation de devis · Document de travail</footer></article>'
  );
}
function printError() {
  if (!lastResult) return 'Le moteur est en cours de chargement.';
  if (lastResult.issue) return lastResult.issue;
  if (!doc.groups.some((g) => g.rows.length)) return 'Ajoutez une ligne pour générer un aperçu.';
  if (doc.groups.some((g) => g.rows.some((r) => !r.name.trim())))
    return 'Complétez la désignation de chaque ligne.';
  return '';
}
function preview() {
  const error = printError();
  if (error) return tell(error);
  show('Aperçu du devis', sheet(), 'print', 'Imprimer / PDF', true);
}
function save() {
  const blob = new Blob([JSON.stringify({ format: 'BatiCraft/1', doc })], {
    type: 'application/json',
  });
  const link = document.createElement('a');
  link.href = URL.createObjectURL(blob);
  link.download = doc.ref.replace(/[^A-Za-z0-9._-]/g, '-') + '.json';
  link.click();
  setTimeout(() => URL.revokeObjectURL(link.href), 30000);
}
function list() {
  show(
    'Mes devis',
    docs
      .map(
        (d, i) =>
          '<button data-act="switch" class="choose" data-idx="' +
          i +
          '"><span>' +
          esc(d.title) +
          '<br><small>' +
          esc(d.ref) +
          ' · ' +
          dateText(d.date) +
          '</small></span><span class="spacer"></span>' +
          icon('right') +
          '</button>',
      )
      .join('') +
      '<br>' +
      btn('open', 'Ouvrir un fichier JSON', 'folder', 'btn'),
    'new',
    'Nouveau devis',
  );
}
function act(k, el) {
  const [a, b] = active,
    g = doc.groups[a],
    r = g.rows[b];
  if (k !== 'nav') $('side').classList.remove('open');
  switch (k) {
    case 'nav':
      $('side').classList.toggle('open');
      return;
    case 'documents':
      return list();
    case 'new':
      return info(true);
    case 'info':
      return info(false);
    case 'submit':
      return $('form').requestSubmit();
    case 'undo':
      return rewind(false);
    case 'redo':
      return rewind(true);
    case 'switch':
      return useDoc(docs[Number(el.dataset.idx)]);
    case 'open':
      closePanel();
      return $('loadfile').click();
    case 'image':
      return $('loadimage').click();
    case 'removeImage':
      remember();
      doc.image = '';
      break;
    case 'close':
      return closePanel();
    case 'save':
      return save();
    case 'preview':
      return preview();
    case 'print':
      $('paper').innerHTML = sheet();
      closePanel();
      return window.print();
    case 'add':
      return add(line());
    case 'catalog':
      return catalog();
    case 'insert':
      return add(line(+el.dataset.idx), +$('dest').value, undefined, 'q');
    case 'measure':
      return measure();
    case 'addarea': {
      const v = BigInt($('surface').dataset.value);
      if (v > 0n)
        return add(
          { ...line(), unit: 'm²', q: areaText(v), name: 'Surface de mur nette' },
          +$('dest').value,
          undefined,
          'price',
        );
      return;
    }
    case 'menu':
      return menu(el, false);
    case 'gmenu':
      return menu(el, true);
    case 'section':
    case 'rename': {
      if (k === 'section' && doc.groups.length >= 100) return tell('Limite de 100 lots atteinte.');
      show(
        k === 'section' ? 'Ajouter un lot' : 'Renommer le lot',
        '<form id="form">' +
          field('lot', 'Nom du lot', k === 'section' ? '' : g.name, 'text', true, 'required') +
          '</form>',
        'submit',
        'Valider',
      );
      $('form').onsubmit = (e) => {
        e.preventDefault();
        const title = $('f-lot').value.trim();
        if (!title) return;
        remember();
        if (k === 'section') {
          doc.groups.push(group(title));
          active = [doc.groups.length - 1, -1];
        } else g.name = title;
        closePanel();
        render();
        $('group' + active[0]).scrollIntoView({ block: 'nearest' });
      };
      $('f-lot').focus();
      return;
    }
    case 'toggleLot':
      remember();
      g.option = !g.option;
      break;
    case 'gdelete':
      show(
        'Supprimer ce lot ?',
        'Le lot « ' + esc(g.name) + ' » contient ' + g.rows.length + ' ligne(s).',
        'removeLot',
        'Supprimer',
      );
      return;
    case 'removeLot':
      if (doc.groups.length <= 1) return;
      remember();
      doc.groups.splice(a, 1);
      collapsed.clear();
      closePanel();
      break;
    case 'gup':
    case 'gdown': {
      const to = a + (k === 'gup' ? -1 : 1);
      remember();
      doc.groups.splice(a, 1);
      doc.groups.splice(to, 0, g);
      collapsed.clear();
      active = [to, b];
      break;
    }
    case 'fold':
      if (collapsed.has(a)) collapsed.delete(a);
      else collapsed.add(a);
      break;
    case 'after':
      return add(line(), a, b + 1);
    case 'duplicate':
      return add({ ...r }, a, b + 1);
    case 'delete':
      if (!r) return;
      remember();
      g.rows.splice(b, 1);
      render();
      focusField(a, Math.min(b, g.rows.length - 1));
      return;
    case 'toggle':
      if (!r) return;
      if (g.option) return tell('Incluez d’abord le lot entier.');
      remember();
      r.option = !r.option;
      break;
    case 'hide':
      if (!r) return;
      remember();
      r.hidden = !r.hidden;
      break;
    case 'up':
    case 'down': {
      const to = b + (k === 'up' ? -1 : 1);
      remember();
      g.rows.splice(b, 1);
      g.rows.splice(to, 0, r);
      active = [a, to];
      break;
    }
    case 'transfer':
      show(
        'Déplacer la ligne',
        chooseLot() +
          '<p>Les lignes d’un lot en option sont hors total. Elles restent en option après transfert dans un lot ordinaire.</p>',
        'move',
        'Déplacer',
      );
      return;
    case 'move': {
      const dest = +$('dest').value;
      if (dest === a) return closePanel();
      if (doc.groups[dest].rows.length >= 500) return tell('Le lot de destination est plein.');
      remember();
      g.rows.splice(b, 1);
      if (g.option && !doc.groups[dest].option) r.option = true;
      if (!r.option && !g.option && doc.groups[dest].option)
        tell('Ligne transférée dans un lot en option, hors total.');
      doc.groups[dest].rows.push(r);
      active = [dest, doc.groups[dest].rows.length - 1];
      collapsed.delete(dest);
      closePanel();
      break;
    }
    case 'help':
      show(
        'Travailler avec BatiCraft',
        '<p>Modifiez les cellules directement. Le bouton à trois points donne accès aux options de chaque ligne et de chaque lot.</p><p><b>F9</b> ajoute une ligne après la sélection. <b>F10</b> la supprime. <b>Ctrl + N</b> change son inclusion au total. <b>Ctrl + E</b> change son impression. Certains navigateurs réservent ces raccourcis.</p><p><b>Quantités</b> jusqu’à trois décimales. <b>Prix et remises</b> jusqu’à deux. Utilisez une virgule ou un point. La TVA est arrondie par taux.</p><p>Le navigateur tente une sauvegarde locale. Exportez régulièrement un fichier JSON pour conserver le devis. Les données restent sur votre appareil, en clair. Cette version est réservée aux essais sur données fictives.</p>',
      );
      return;
    default:
      return;
  }
  render();
  if (['toggle', 'hide', 'up', 'down', 'move'].includes(k)) focusField(...active);
}
function selectRow(el) {
  const area = el.closest('[data-a]');
  if (!area) return;
  const a = Number(area.dataset.a);
  active = [
    a,
    area.dataset.b !== undefined ? Number(area.dataset.b) : doc.groups[a].rows.length - 1,
  ];
}
document.addEventListener('focusin', (e) => {
  selectRow(e.target);
  editing = false;
});
document.addEventListener('click', (e) => {
  const button = e.target.closest('button[data-act]');
  if (!e.target.closest('#side') && !e.target.closest('#hamburger'))
    $('side').classList.remove('open');
  pop.hidden = true;
  if (button && wasm) {
    selectRow(button);
    act(button.dataset.act, button);
  }
});
document.addEventListener('input', (e) => {
  const el = e.target;
  if (!wasm || (!el.dataset.field && el !== $('notes'))) return;
  if (!editing) {
    remember();
    editing = true;
  }
  if (el === $('notes')) doc.notes = el.value;
  else {
    const area = el.closest('.line'),
      r = doc.groups[+area.dataset.a].rows[+area.dataset.b];
    r[el.dataset.field] = el.value;
    if (el.dataset.field === 'name') {
      r.ref = '';
      el.title = r.name;
    }
    calculate();
  }
  storeDoc();
});
document.addEventListener('keydown', (e) => {
  if (e.key === 'Escape') {
    pop.hidden = true;
    $('side').classList.remove('open');
    return;
  }
  if (!wasm || modal.open) return;
  if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 's') {
    e.preventDefault();
    save();
    return;
  }
  if (!e.target.closest('.line')) return;
  const command =
    { F9: 'after', F10: 'delete' }[e.key] ||
    (e.ctrlKey && { e: 'hide', n: 'toggle' }[e.key.toLowerCase()]);
  if (command) {
    e.preventDefault();
    if (!e.repeat) act(command);
  }
});
$('loadfile').onchange = async (e) => {
  const file = e.target.files[0];
  e.target.value = '';
  if (!file) return;
  try {
    if (file.size > 6000000) throw Error();
    const data = JSON.parse(await file.text());
    if (data.format !== 'BatiCraft/1' || !valid(data.doc)) throw Error();
    if (docs.some((x) => x.ref === data.doc.ref)) data.doc.ref = nextRef();
    useDoc(data.doc);
    tell('Devis importé · ' + doc.ref);
  } catch {
    tell('Fichier invalide. Choisissez un export JSON BatiCraft de 6 Mo maximum.');
  }
};
$('loadimage').onchange = async (e) => {
  const file = e.target.files[0],
    target = doc;
  e.target.value = '';
  if (!file) return;
  try {
    if (!['image/png', 'image/jpeg'].includes(file.type) || file.size > 650000) throw Error();
    const data = await new Promise((ok, fail) => {
      const reader = new FileReader();
      reader.onload = () => ok(reader.result);
      reader.onerror = fail;
      reader.readAsDataURL(file);
    });
    const img = new Image();
    img.src = data;
    await img.decode();
    if (target !== doc || !valid({ ...doc, image: data })) throw Error();
    remember();
    doc.image = data;
    render();
    tell('Image ajoutée à l’aperçu.');
  } catch {
    tell('Choisissez une image PNG ou JPEG de 650 Ko maximum.');
  }
};
window.addEventListener('beforeprint', () => {
  $('paper').innerHTML = esc(printError()) || sheet();
});
async function start() {
  try {
    const loaded = await WebAssembly.instantiate(
      Uint8Array.from(atob(WASM), (c) => c.charCodeAt(0)),
      {},
    );
    wasm = loaded.instance.exports;
  } catch {
    $('workspace').textContent =
      'Le moteur Rust ne peut pas démarrer. Ouvrez le fichier HTML complet dans une version récente de Safari, Firefox ou Chrome.';
    return;
  }
  try {
    const raw = localStorage.getItem(storageKey);
    previousSave = raw;
    if (raw) {
      const data = JSON.parse(raw);
      if (
        !Array.isArray(data) ||
        !data.length ||
        !data.every(valid) ||
        new Set(data.map((d) => d.ref)).size !== data.length
      )
        throw Error();
      docs = data;
      doc = docs[0];
    }
  } catch {
    storageOK = false;
    persist = false;
  }
  render();
  if (!storageOK) tell('Stockage local indisponible. Exportez votre devis en JSON.');
}
let persist = true,
  previousSave = null;
start();
