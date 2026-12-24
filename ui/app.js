'use strict';
const $ = (id) => document.getElementById(id);
const paths = {
  cart: 'M2 4h3l3 12h11l3-9H6M10 20a1 1 0 1 1-2 0 1 1 0 1 1 2 0m10 0a1 1 0 1 1-2 0 1 1 0 1 1 2 0',
  box: 'm3 7 9-5 9 5v10l-9 5-9-5zM3 7l9 5 9-5M12 12v10M7.5 4.5l9 5',
  truck:
    'M3 17V5h12v12H9m-6 0h2m10-9h4l3 5v4h-1m-4 0h-2M9 17a2 2 0 1 1-4 0 2 2 0 1 1 4 0m12 0a2 2 0 1 1-4 0 2 2 0 1 1 4 0',
  dashboard: 'M3 3h7v7H3zM14 3h7v7h-7zM3 14h7v7H3zM14 14h7v7h-7z',
  helmet: 'M3 16v-2a9 9 0 0 1 6-8m6 0a9 9 0 0 1 6 8v2M9 10V4h6v6M2 16h20v4H2z',
  chart: 'M4 20v-6h3v6zM11 20V9h3v11zM18 20V4h3v16z',
  users:
    'M14 8a4 4 0 1 1-8 0 4 4 0 1 1 8 0M3 20v-1a5 5 0 0 1 5-5h4a5 5 0 0 1 5 5v1M17 5a4 4 0 0 1 0 7m2 3q3 1 3 5',
  clock: 'M21 12a9 9 0 1 1-18 0 9 9 0 1 1 18 0M12 7v5l3 2',
  wallet: 'M20 9V7H5a2 2 0 1 1 0-4h13v4M3 5v14q0 2 2 2h15v-4M22 11h-6a2 2 0 0 0 0 4h6z',
  bank: 'M2 9l10-6 10 6zM5 12v6M12 12v6m7-6v6M2 21h20',
  upload: 'M12 16V3L7 8m5-5 5 5M4 16v5h16v-5',
  arrowLink: 'M5 12h14m-6-6 6 6-6 6',
  external: 'M6 18 18 6M6 6h12v12',
  alert: 'M12 3 2 20h20zM12 9v5m0 3v.1',
  trend: 'm3 17 6-6 4 4 8-9M14 6h7v7',
  search: 'M18 10a8 8 0 1 1-16 0 8 8 0 1 1 16 0m-2 6 6 6',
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
const storageKey = typeof Workspaces === 'undefined' ? 'baticraft.dossier.2' : Workspaces.localKey;
// Le mode reste fixe pendant toute la vie du document, même si le fragment change.
const trialHash = '#essai-prive';
let privateTrial = window.location.hash === trialHash;
let portfolio = false;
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
const costKeys = ['supplies', 'labour', 'fees'];
const descriptions = [
  ['Bâche de protection et ruban adhésif', 'Mise en protection du mobilier'],
  ['Sacs et consommables de dépose', 'Dépose et manutention'],
  ['Traitement des déchets', 'Chargement et évacuation'],
  ['Enduit de lissage et abrasifs', 'Rebouchage, ponçage et dépoussiérage'],
  ['Peinture acrylique blanc mat', 'Application de la finition mate'],
  ['Peinture satinée lessivable', 'Application de la finition satinée'],
  ['Peinture acrylique et consommables', 'Application au rouleau, deux passes'],
  ['Parquet contrecollé et sous-couche', 'Découpe et pose du parquet'],
  ['Plinthes et colle de fixation', 'Découpe des angles et fixation'],
  ['Mortier de ragréage et primaire', 'Préparation et coulage'],
  ['Prise murale et boîte', 'Dépose et raccordement'],
  ['Consommables', 'Main-d’œuvre qualifiée'],
];
const captions = ['Fournitures', 'Main-d’œuvre', 'Frais'];
// Déboursés unitaires fictifs de la bibliothèque de démonstration.
const examples = [
  ['48', '52', '10'],
  ['1', '7,50', '0,80'],
  ['60', '72', '6'],
  ['3', '7,20', '0,70'],
  ['5', '10', '0,80'],
  ['7', '11', '1'],
  ['6,40', '11,20', '1,50'],
  ['35', '14', '3'],
  ['6', '4', '1'],
  ['5', '8', '1'],
  ['18', '24', '3'],
  ['0', '32', '4'],
];
function seedStudy(i) {
  const [supplies, labour, fees] = examples[i] || ['', '', ''];
  return { supplies, labour, fees };
}
const line = (index = -1, q = '1', disc = '0', option = false) => {
  const [ref = '', name = '', unit = 'u', price = '0', extra = ''] = items[index] || [];
  return {
    ...seedStudy(index),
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
// Coordonnées du client, facultatives. Seule l’adresse est imprimée.
const clientKeys = ['clientAddress', 'clientEmail', 'clientPhone'];
const validMail = (s) => !s || /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(s);
function dropEmpty(q) {
  for (const k of clientKeys) if (!q[k]) delete q[k];
}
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
    ['terms', 'validity', 'clientAddress', 'clientEmail', 'clientPhone'].every(
      (k) => d[k] === undefined || text(d[k]),
    ) &&
    (typeof Quotes === 'undefined' || Quotes.valid(d.tracking)) &&
    (typeof Texts === 'undefined' || Texts.validSchedule(d.schedule)) &&
    (!Object.hasOwn(d, 'direct') || d.direct === true) &&
    France.valid(d.france) &&
    (!Object.hasOwn(d, 'corrects') ||
      (d.corrects &&
        text(d.corrects.invoice, 32) &&
        text(d.corrects.reason) &&
        Object.keys(d.corrects).length === 2)) &&
    (!Object.hasOwn(d,'letterhead') || Letterhead.valid(d.letterhead, d.business)) &&
    (!Object.hasOwn(d, 'printHeading') || text(d.printHeading)) &&
    text(d.notes, 1600) &&
    text(d.image, 900000) &&
    (!d.image || /^data:image\/(png|jpeg);base64,[a-zA-Z0-9+/]+=*$/.test(d.image)) &&
    Array.isArray(d.groups) &&
    d.groups.length &&
    d.groups.length <= 100 &&
    d.groups.every(
      (g) =>
        g &&
        (!Object.hasOwn(g, 'pageBreak') || typeof g.pageBreak === 'boolean') &&
        text(g.name) &&
        (!Object.hasOwn(g, 'path') ||
          (Array.isArray(g.path) &&
            g.path.length <= 5 &&
            g.path.every((t) => text(t) && t.trim() === t && t && !/[\x00-\x1f\x7f]/.test(t)))) &&
        typeof g.option === 'boolean' &&
        Array.isArray(g.rows) &&
        g.rows.length <= 500 &&
        g.rows.every(
          (r) =>
            r &&
            text(r.name, 220) &&
            text(r.ref) &&
            costKeys.every((k) => r[k] === undefined || text(r[k], 17)) &&
            (typeof Texts === 'undefined' || Texts.validDetail(r)) &&
            units.includes(r.unit) &&
            vat.includes(r.tax) &&
            typeof r.option === 'boolean' &&
            typeof r.hidden === 'boolean' &&
            ['q', 'price', 'disc'].every((k) => text(r[k], 17)),
        ),
    ) &&
    d.groups.reduce((n, g) => n + g.rows.length, 0) <= 1500 &&
    (typeof Metre === 'undefined' || Metre.valid(d)) &&
    Variants.valid(d)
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
    if (!privateTrial && localStorage.getItem(storageKey) !== previousSave) {
      persist = false;
      tell('Des devis ont changé dans un autre onglet. Exportez vos modifications puis rechargez.');
      throw Error();
    }
    const next = Sales.storage();
    if (!privateTrial && next !== previousSave) localStorage.setItem(storageKey, next);
    previousSave = next;
    storageOK = true;
  } catch {
    storageOK = false;
  }
  $('saved').className = storageOK ? '' : 'warn';
  $('saved').innerHTML = storageOK
    ? privateTrial
      ? 'En mémoire'
      : icon('ok') + 'Enregistré en local'
    : 'Export requis';
  $('saved').title = storageOK
    ? privateTrial
      ? $('trialNotice').textContent
      : 'Stockage de ce navigateur uniquement'
    : 'Stockage indisponible. Exportez votre devis.';
  $('undo').disabled = !past.length;
  $('redo').disabled = !future.length;
  return storageOK;
}
function remember(recheck = true) {
  past.push(clone(doc));
  if (recheck && doc.france?.contract?.signed) {
    Consumer.reset(doc.france);
    doc.france.reduced = '';
    tell('Devis modifié. Revérifiez le contrat et les justificatifs dans Mentions France.');
  }
  if (past.length > 25) past.shift();
  future = [];
  editing = false;
}
function linkedChange(patch) {
  const book = Sales.snapshot();
  if (patch.ref !== doc.ref && (Sales.supply().advanceRefs?.has(doc.ref) ||
      book.versions.has(doc.ref) || book.successors.has(doc.ref) || doc.corrects)) return true;
  if (book.advancesOf(doc.ref).length &&
      ['client', 'business', 'clientAddress'].some(k => (patch[k] || '') !== (doc[k] || '')))
    return true;
  if ((doc.tracking?.sent || doc.tracking?.refused || Sales.supply().touches?.has('quote:' + doc.ref)) &&
      ['date', 'ref', 'client', 'business', 'clientAddress'].some(k => (patch[k] || '') !== (doc[k] || '')))
    return true;
  return (
    Sales.supply().sources.has(doc.ref) &&
    ['ref', 'client', 'business'].some((k) => patch[k] !== doc[k])
  );
}
const linkedMessage =
  'Ce devis a un suivi, un acompte ou une pièce liée. Créez un nouvel indice pour modifier son identité ou sa date.';
function rewind(redo) {
  const from = redo ? future : past;
  if (!from.length) return;
  if (linkedChange(from.at(-1))) return tell(linkedMessage);
  (redo ? past : future).push(clone(doc));
  const previous = from.pop();
  // Annuler un poste ne doit jamais effacer un envoi ou rétablir un ancien refus.
  if (doc.tracking) previous.tracking = clone(doc.tracking);
  else delete previous.tracking;
  doc = docs[0] = previous;
  collapsed.clear();
  render();
}
function useDoc(d) {
  Sales.leave();
  view = 'lines';
  foldedRoot = false;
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
let view = 'lines',
  showParts = true,
  foldedRoot = false,
  matchCursor = -1;
const hiddenParts = new WeakSet();
function monetary(n) {
  return n == null ? '—' : (n < 0n ? '−' : '') + priceText(n < 0n ? -n : n);
}
const amt = (n) => monetary(n).replace(' €', '');
const formatRate = (n) => (n === -(2n ** 63n) ? '—' : amt(n) + ' %');
function costOf(r) {
  if (costKeys.some((k) => !r[k])) return null;
  const inputs = [scaled(r.q, 3), ...costKeys.map((k) => scaled(r[k], 2))];
  const totals = [0, 1, 2, 3].map((i) => wasm.cost_line(...inputs, i));
  if (totals.some((n) => n < 0n)) return null;
  return totals;
}
function changeView(key) {
  view = key;
  document.querySelectorAll('.view').forEach((el) => (el.hidden = el.id !== key));
  document
    .querySelectorAll('[data-view]')
    .forEach((el) => el.setAttribute('aria-pressed', el.dataset.view === key));
  if (key === 'head') headerForm();
  if (key === 'variants') Variants.renderPanel();
  if (key === 'france') France.editor(doc, Sales.locked());
  if (key === 'foot') $('statement').innerHTML = recapHTML();
  Sales.refreshLock();
}
function headerForm() {
  $('head').innerHTML =
    '<form class="formpage" id="headerForm"><h2>En-tête du devis</h2><div class="fields">' +
    field('reference', 'Numéro de devis', doc.ref, 'text', false, 'required') +
    field('issued', 'Date du devis', doc.date, 'date', false, 'required') +
    field('subject', 'Intitulé du chantier', doc.title, 'text', true, 'required') +
    field('customer', 'Client', doc.client) +
    field('postal', 'Adresse du client', doc.clientAddress || '') +
    field('mail', 'E-mail du client', doc.clientEmail || '', 'email') +
    field('tel', 'Téléphone du client', doc.clientPhone || '', 'tel') +
    field('address', 'Lieu des travaux', doc.site) +
    field('firm', 'Entreprise', doc.business) +
    field('validity', 'Durée de validité', doc.validity || '') +
    field('terms', 'Conditions de règlement', doc.terms || '', 'text', true) +
    '<div class="full scheduleLine"><span>' +
    (doc.schedule ? doc.schedule.map((s) => esc(s.label) + ' ' + String(s.bps / 100).replace('.', ',') + ' %').join(' · ') : 'Aucun échéancier de règlement.') +
    '</span>' +
    btn('schedule', doc.schedule ? 'Modifier l’échéancier' : 'Créer un échéancier', '', 'btn') +
    '</div>' +
    '</div><div class="topline"><button class="btn primary" type="submit">Appliquer et ouvrir les lignes</button><span class="error" id="headerror"></span></div></form>';
  Quotes.assist({ client: 'f-customer', address: 'f-postal', email: 'f-mail', phone: 'f-tel' });
  $('headerForm').onsubmit = (e) => {
    e.preventDefault();
    if (commitHeader()) changeView('lines');
  };
}
function changedHeader(q, patch) {
  const next = { ...q, ...patch };
  if (q.business !== patch.business) delete next.letterhead;
  return next;
}
// Le papier suit l’entreprise : repris s’il existe déjà, jamais prêté à une autre.
function adoptPaper(q, business) {
  if (q.business === business) return;
  const paper = Letterhead.company(business);
  if (paper) q.letterhead = paper;
  else delete q.letterhead;
}
function commitHeader() {
  if (view === 'france' && !Sales.locked()) return France.apply();
  if (view !== 'head' || Sales.locked()) return true;
  const vals = [
    'reference',
    'issued',
    'subject',
    'customer',
    'postal',
    'mail',
    'tel',
    'address',
    'firm',
    'validity',
    'terms',
  ].map((k) => $('f-' + k).value.trim());
  const keys = ['ref', 'date', 'title', 'client', ...clientKeys, 'site', 'business', 'validity', 'terms'];
  const patch = Object.fromEntries(keys.map((k, i) => [k, vals[i]]));
  if (linkedChange(patch)) {
    $('headerror').textContent = linkedMessage;
    return false;
  }
  if (!validMail(patch.clientEmail)) {
    $('headerror').textContent = 'Vérifiez l’adresse e-mail du client.';
    return false;
  }
  if (!valid(changedHeader(doc, patch)) || docs.some((d) => d !== doc && d.ref === patch.ref)) {
    $('headerror').textContent = 'Vérifiez la date, le titre et le numéro unique du devis.';
    return false;
  }
  if (keys.some((k) => (doc[k] || '') !== patch[k])) {
    remember(false);
    adoptPaper(doc, patch.business);
    France.updateHeader(doc, patch);
    Object.assign(doc, patch);
    dropEmpty(doc);
    render();
  } else storeDoc();
  return true;
}
function rowBlock(r, a, b, g) {
  const n = a + 1 + '.' + (b + 1),
    number = '1.' + n;
  const attrs = ' data-a="' + a + '" data-b="' + b + '"';
  const attr = (k, label) => 'data-field="' + k + '" aria-label="' + label + ' ' + number + '"';
  const input = (k, label, cls = '') =>
    '<input class="' +
    cls +
    '" ' +
    attr(k, label) +
    ' value="' +
    esc(r[k]) +
    '" maxlength="' +
    (k === 'name' ? 220 : k === 'ref' ? 140 : 17) +
    '" ' +
    (k === 'name'
      ? 'placeholder="Désignation" title="' + esc(r.name) + '"'
      : k === 'ref'
        ? 'placeholder="Code" title="Saisir une référence puis Entrée, ou F4"'
        : 'inputmode="decimal"' +
          (k === 'q' && r.metre ? ' title="Quantité calculée par métré · F8"' : '')) +
    '>';
  const opt = r.option || g.option;
  const attrsForPrice = 'aria-label="Prix ' + number + '" title="Modifier le déboursé et le prix"';
  const part = showParts && !hiddenParts.has(r);
  const hasDetails =
    r.supplies && r.labour && [r.supplies, r.labour].some((v) => scaled(v, 2) > 0n);
  const partButton = !hasDetails
    ? btn('price', '', 'edit', 'mini', 'aria-label="Chiffrer ' + number + '"')
    : btn(
        'partToggle',
        '',
        part ? 'down' : 'right',
        'mini',
        'aria-label="Composants ' + number + '" aria-expanded="' + part + '"',
      );
  const amountId = a + '-' + b;
  let html =
    '<div class="line row' +
    (opt ? ' option' : '') +
    (Texts.isText(r) ? ' textLine' : '') +
    '"' +
    attrs +
    '>' +
    partButton +
    '<div class="number">' +
    number +
    '</div>' +
    input('ref', 'Référence') +
    '<div class="name">' +
    input('name', 'Désignation') +
    (r.hidden ? '<span class="tag">Masqué</span>' : '') +
    (opt ? '<span class="tag">Option</span>' : '') +
    (Texts.isText(r) ? '<span class="tag">Texte</span>' : '') +
    '</div>' +
    btn('price', '—', '', 'cost', attrsForPrice + ' id="cost' + amountId + '"') +
    input('q', 'Quantité') +
    '<select ' +
    attr('unit', 'Unité') +
    '>' +
    options(units, r.unit) +
    '</select>' +
    input('price', 'Prix HT') +
    input('disc', 'Remise en %', 'taxcol') +
    (France.exempt(doc)
      ? '<div class="taxcol fr-rate" title="' +
        esc(France.vatNote(doc, doc.date)) +
        '">' +
        (doc.france.vat === 'reverse' ? 'Autoliq.' : 'Franch.') +
        '</div>'
      : '<select class="taxcol" ' +
        attr('tax', 'TVA') +
        '>' +
        options(vat, r.tax, ' %') +
        '</select>') +
    '<div class="amount" id="amount' +
    amountId +
    '"></div>' +
    btn('menu', '', 'more', 'mini', 'aria-label="Actions ligne ' + number + '"') +
    '</div>' +
    Texts.preview(r, attrs);
  if (part && r.supplies && r.labour) {
    const components = costKeys.slice(0, 2).map((k, i) => {
      const unitCost = scaled(r[k], 2);
      const ix = items.findIndex((it) => it[0] === r.ref && it[2] === r.unit);
      const label = descriptions[ix]?.[i] || captions[i] + ' par ' + r.unit;
      if (unitCost <= 0n) return '';
      return (
        '<div class="row component"' +
        attrs +
        '><div></div><div></div><div>' +
        ((i ? 'MO' : 'FOU') + (ix < 0 ? '' : '-' + String(ix + 1).padStart(2, '0'))) +
        '</div>' +
        btn('price', label, '', 'part') +
        '<div class="cost">' +
        amt(unitCost) +
        '</div><div class="cost">1,00</div><div>' +
        r.unit +
        '</div><div></div><div class="taxcol"></div><div class="taxcol"></div><div></div><div></div></div>'
      );
    });
    html += components.join('');
  }
  if (r.variants?.length)
    html += '<div class="varInline" id="varInline'+a+'-'+b+'" '+attrs+'></div>';
  return html;
}
function refreshQuoteMeta() {
  $('meta').textContent = [doc.business, doc.site, dateText(doc.date), Quotes.listState(doc).state]
    .filter(Boolean)
    .join('     ·     ');
}
function render() {
  editing = false;
  $('title').textContent = doc.title;
  $('ref').textContent = doc.ref;
  $('client').textContent = doc.client ? ' · ' + doc.client : '';
  refreshQuoteMeta();
  $('count').textContent = docs.filter((q) => !q.direct).length;
  $('docKind').textContent = doc.direct
    ? (Sales.snapshot().chains.get(doc.ref)?.final ? 'Facture validée' : 'Facture à valider')
    : 'Devis';
  document.body.dataset.doc = doc.direct ? 'invoice' : 'quote';
  Hub.company();
  $('notes').value = doc.notes;
  $('imageState').innerHTML = doc.image
    ? btn('removeImage', 'Retirer l’image', 'close', 'danger')
    : '';
  $('photo').innerHTML = doc.image
    ? '<img alt="Illustration du chantier" src="' + esc(doc.image) + '">'
    : '';
  active[0] = Math.max(0, Math.min(active[0], doc.groups.length - 1));
  active[1] = Math.min(active[1], doc.groups[active[0]].rows.length - 1);
  let n = 0;
  const tranche = (a, g) => {
    const root = a === -1,
      num = root ? '1' : '1.' + (a + 1),
      fold = root ? foldedRoot : collapsed.has(a);
    return (
      '<div class="row group' +
      (root ? ' root' : '') +
      '" ' +
      (root ? '' : 'data-a="' + a + '"') +
      '>' +
      btn(
        root ? 'foldRoot' : 'fold',
        '',
        fold ? 'right' : 'down',
        'mini',
        'aria-label="Déplier ou replier ' + num + '" aria-expanded="' + !fold + '"',
      ) +
      '<div>' +
      num +
      '</div><div>' +
      icon('folder') +
      '</div>' +
      btn(
        root ? 'info' : 'rename',
        root
          ? doc.title.toUpperCase()
          : [...(g.path || []), g.name].join(' › ') + (g.option ? ' · Variante' : ''),
        '',
        'label',
      ) +
      '<div class="cost" id="gc' +
      a +
      '"></div><div class="amount">1,00</div><div></div><div class="amount" id="gp' +
      a +
      '"></div><div class="taxcol"></div><div class="taxcol"></div><div class="amount" id="group' +
      a +
      '"></div>' +
      (root
        ? btn('sections', '', 'more', 'mini', 'aria-label="Toutes les tranches"')
        : btn('gmenu', '', 'more', 'mini', 'aria-label="Actions du lot ' + (a + 1) + '"')) +
      '</div>'
    );
  };
  $('rows').innerHTML =
    tranche(-1) +
    doc.groups
      .map((g, a) => {
        n += g.rows.length;
        if (foldedRoot) return '';
        let html = tranche(a, g);
        if (collapsed.has(a)) return html;
        if (!g.rows.length)
          return (
            html +
            '<div class="empty">' +
            btn('add', 'Ajouter un poste dans cette tranche', 'plus', '', 'data-a="' + a + '"') +
            '</div>'
          );
        return html + g.rows.map((r, b) => rowBlock(r, a, b, g)).join('');
      })
      .join('');
  $('linecount').textContent =
    doc.groups.length +
    ' tranche' +
    (doc.groups.length > 1 ? 's' : '') +
    ' · ' +
    n +
    ' ligne' +
    (n > 1 ? 's' : '');
  markSelection();
  calculate();
  storeDoc();
  changeView(view);
}
function markSelection() {
  document.querySelector('.line.selected')?.classList.remove('selected');
  document
    .querySelector('.line[data-a="' + active[0] + '"][data-b="' + active[1] + '"]')
    ?.classList.add('selected');
}
// Chiffrage complet d’un devis, sans toucher à l’écran. L’impression d’un autre
// devis que celui affiché emprunte exactement le même calcul.
function priced(quote) {
  wasm.reset();
  let issue = '',
    anyOptions = false,
    priceRows = [];
  quote.groups.forEach((g, a) => {
    priceRows[a] = [];
    g.rows.forEach((r, b) => {
      const q = scaled(r.q, 3),
        p = scaled(r.price, 2),
        disc = scaled(r.disc, 2),
        tax = scaled(France.tax(quote, r), 2),
        opt = g.option || r.option;
      anyOptions ||= opt;
      const net = wasm.add(q, p, disc, tax, Number(opt));
      if (net < 0n) {
        issue ||=
          'Ligne 1.' +
          (a + 1) +
          '.' +
          (b + 1) +
          ' incorrecte. Quantité positive, prix HT ≥ 0 et remise de 0 à 100 %.';
      }

      priceRows[a][b] = net;
    });
  });
  let deducted = 0n;
  for (const x of quote.deductions || []) {
    const n = BigInt(x.amount);
    if (wasm.deduct(n, scaled(x.rate, 2)) !== 0n)
      issue ||= 'La moins-value « '+x.reason+' » dépasse le HT retenu au même taux. Ouvrez Options et moins-values pour la corriger.';
    deducted += n;
  }
  const totals = [0, 1].map((o) => [0, 1, 2].map((field) => wasm.total(o, field)));
  if (deducted && totals[0][0] === 0n) issue ||= 'Les moins-values doivent laisser un montant à facturer.';
  if (totals.flat().some((t) => t < 0n)) issue ||= 'Le montant dépasse la capacité de calcul.';
  const pair = (label, t, cls = '') =>
    '<div class="pair ' + cls + '"><span>' + label + '</span><b>' + monetary(t) + '</b></div>';
  const html = issue
    ? '<p class="error">' + esc(issue) + '</p>'
    : (deducted ? pair('Avant déductions HT', totals[0][0]+deducted) + pair('Moins-values HT', -deducted, 'varMinus') : '') +
      pair('Total HT', totals[0][0]) +
      (France.exempt(quote)
        ? '<span>' + esc(France.vatLabel(quote, '')) + '</span>'
        : pair('TVA', totals[0][1])) +
      pair(France.exempt(quote) ? 'Total à payer' : 'Total TTC', totals[0][2], 'grand') +
      (anyOptions
        ? pair(
            France.exempt(quote) ? 'Options hors total' : 'Options hors total TTC',
            totals[1][2],
            'extra',
          )
        : '');
  return { issue, html, priceRows, totals, deducted };
}
function calculate() {
  lastResult = priced(doc);
  doc.groups.forEach((g, a) =>
    g.rows.forEach((r, b) => {
      const el = $('amount' + a + '-' + b);
      if (!el) return;
      const net = lastResult.priceRows[a][b],
        disc = scaled(r.disc, 2);
      el.textContent = net < 0n ? '—' : amt(net);
      for (const [k, v] of Object.entries({
        q: scaled(r.q, 3) <= 0n,
        price: scaled(r.price, 2) < 0n,
        disc: disc < 0n || disc > 10000n,
      })) {
        el.parentElement
          .querySelector('[data-field=' + k + ']')
          .setAttribute('aria-invalid', String(v));
      }
    }),
  );
  $('summary').innerHTML = lastResult.html;
  Variants.inline(doc);
  summaryCosts();
}
function summaryCosts() {
  const groups = [], portions = [], netRows = lastResult.priceRows.map(row => row.slice());
  const zero = () => ({ s: 0n, l: 0n, f: 0n, net: 0n, unknown: 0 });
  const all = zero();
  const update = (x, c, net) => {
    if (c) {
      x.s += c[0];
      x.l += c[1];
      x.f += c[2];
    } else x.unknown++;
    x.net += net;
  };
  const fill = (a, x) => {
    if (!$('gc' + a)) return;
    $('gc' + a).textContent = x.unknown ? '—' : amt(x.s + x.l);
    const val = lastResult.issue ? '—' : amt(x.net);
    $('gp' + a).textContent = val;
    $('group' + a).textContent = val;
  };
  doc.groups.forEach((g, a) => {
    const group = zero();
    groups.push(group);
    g.rows.forEach((r, b) => {
      if (Texts.isText(r)) return;
      const c = costOf(r);
      const cell = $('cost' + a + '-' + b);
      if (cell) cell.textContent = c ? amt(scaled(r.supplies, 2) + scaled(r.labour, 2)) : '—';
      const net = lastResult.priceRows[a][b];
      if (!r.option || g.option) update(group, c, net);
      if (!r.option && !g.option) {
        update(all, c, net);
        if (lastResult.deducted && !lastResult.issue)
          portions.push({ a, b, tax: France.tax(doc, r), row: { net } });
      }
    });
    fill(a, group);
  });
  // Le corps du devis reste au prix du poste. Les récapitulatifs internes
  // ventilent les moins-values au même centime que la situation de travaux.
  if (portions.length) {
    SalesBook.allocate(doc, portions);
    for (const { a, b, row } of portions) {
      const after = BigInt(row.net);
      groups[a].net -= netRows[a][b] - after;
      netRows[a][b] = after;
    }
  }
  lastResult.netRows = netRows;
  all.net -= lastResult.deducted;
  fill(-1, all);
  lastResult.groups = groups;
  lastResult.all = all;
}
const grid = (titles, rows, totals = []) => {
  const cells = (row, tag = 'td') =>
    '<tr>' + row.map((v) => '<' + tag + '>' + v + '</' + tag + '>').join('') + '</tr>';
  return (
    '<div class="scroll"><table class="data"><thead>' +
    cells(titles, 'th') +
    '</thead><tbody>' +
    rows.map((r) => cells(r)).join('') +
    '</tbody>' +
    (totals.length ? '<tfoot>' + cells(totals) + '</tfoot>' : '') +
    '</table></div>'
  );
};
function financials(x) {
  const cost = x.s + x.l + x.f;
  const known = !x.unknown && cost <= 9007199254740991n;
  return [x.s + x.l, x.f, cost, x.net, x.net - cost]
    .map((n, i) => (i === 3 || known ? monetary(n) : '—'))
    .concat(known ? formatRate(wasm.ratio(cost, x.net, 0)) : '—');
}
function recapHTML() {
  const { issue, groups, all, totals } = lastResult;
  if (issue) return '<p class="error">' + esc(issue) + '</p>';
  const fees = all.unknown
    ? 'Coûts incomplets pour ' +
      all.unknown +
      ' ligne(s). Renseignez les prix pour connaître la marge.'
    : 'Marge sur la vente HT après remises et moins-values. Les frais sont inclus dans le revient.';
  return (
    grid(
      ['Tranche', 'Déboursé', 'Frais', 'Revient', 'Vente HT', 'Marge', 'Marge nette'],
      groups.map((x, a) => [
        esc(doc.groups[a].name) + (doc.groups[a].option ? ' (option)' : ''),
        ...financials(x),
      ]),
      ['Retenu', ...financials(all)],
    ) +
    Variants.footer(doc) +
    '<small>' +
    fees +
    '</small><h3>TVA et règlement</h3>' +
    vatBreakdown() +
    '<p>Options hors total TTC <strong>' +
    monetary(totals[1][2]) +
    '</strong></p>'
  );
}
function vatBreakdown() {
  if (France.exempt(doc)) return '<p>' + esc(France.vatNote(doc, doc.date)) + '</p>';
  // Même agrégation par taux que le moteur, à partir des nets de ligne arrondis.
  const bases = new Map();
  doc.groups.forEach((g, a) =>
    g.rows.forEach((r, b) => {
      if (!g.option && !r.option)
        bases.set(r.tax, (bases.get(r.tax) || 0n) + lastResult.priceRows[a][b]);
    }),
  );
  for (const x of doc.deductions || []) bases.set(x.rate, bases.get(x.rate) - BigInt(x.amount));
  return grid(
    ['Taux', 'Base HT', 'TVA', 'TTC'],
    vat
      .filter((t) => bases.has(t))
      .map((t) => {
        const base = bases.get(t),
          tax = (base * scaled(t, 2) + 5000n) / 10000n;
        return [esc(t) + ' %', monetary(base), monetary(tax), monetary(base + tax)];
      }),
    ['Total', ...lastResult.totals[0].map(monetary)],
  );
}
function pricing(a, b) {
  const r = doc.groups[a]?.rows[b];
  if (!r) return tell('Sélectionnez une ligne à chiffrer.');
  const values = [...costKeys, 'price'];
  const names = [...captions, 'Prix de vente HT'];
  show(
    'Prix de la ligne 1.' + (a + 1) + '.' + (b + 1),
    '<p><b>' +
      esc(r.name || r.ref || 'Nouvelle ligne') +
      '</b></p><p>Montants unitaires HT en euros par ' +
      esc(r.unit) +
      '. Le prix de vente reste fixe quand les coûts changent.</p><div class="fields">' +
      values
        .map((k, i) => field(k, names[i], r[k] ?? '', 'text', false, 'inputmode="decimal"'))
        .join('') +
      '</div><div id="priceStudy"></div>',
    'applyPrice',
    'Appliquer',
  );
  const calc = () => {
    const patch = Object.fromEntries(values.map((k) => [k, $('f-' + k).value.trim()]));
    const c = costOf({ ...r, ...patch });
    wasm.reset();
    const net = wasm.add(
      scaled(r.q, 3),
      scaled(patch.price, 2),
      scaled(r.disc, 2),
      scaled(France.tax(doc, r), 2),
      0,
    );
    const partial = costKeys.some((k) => !patch[k]);
    const ok =
      net >= 0n &&
      (c || (partial && costKeys.every((k) => !patch[k] || scaled(patch[k], 2) >= 0n)));
    modal.querySelector('[data-act=applyPrice]').disabled = !ok;
    $('priceStudy').innerHTML =
      ok && partial
        ? '<p>Coût incomplet. Indiquez chaque coût, y compris les zéros, pour calculer la marge.</p>'
        : ok
          ? '<h3>Pour ' +
            esc(r.q) +
            ' ' +
            r.unit +
            ' après remise de ' +
            esc(r.disc) +
            ' %</h3>' +
            grid(
              ['Poste', 'Montant HT'],
              [
                ['Déboursé', monetary(c[0] + c[1])],
                ['Prix de revient', monetary(c[3])],
                ['Vente nette', monetary(net)],
                ['Marge en euros', monetary(net - c[3])],
                ['Marge nette sur vente', formatRate(wasm.ratio(c[3], net, 0))],
                ['Bénéfice sur revient', formatRate(wasm.ratio(c[3], net, 1))],
              ],
            )
          : '<p class="error">Vérifiez les coûts, le prix, la quantité et la remise. Deux décimales au maximum pour les montants.</p>';
  };
  // La simulation est isolée des totaux mémorisés. Le prochain calcul repart de zéro.
  modal.querySelectorAll('input').forEach((el) => {
    el.oninput = calc;
    el.maxLength = 17;
  });
  calc();
}
function study() {
  if (lastResult.issue) return tell(lastResult.issue);
  const rows = [];
  doc.groups.forEach((g, a) =>
    g.rows.forEach((r, b) => {
      if (Texts.isText(r)) return;
      const c = costOf(r),
        net = lastResult.netRows[a][b];
      rows.push([
        btn(
          'priceRow',
          '1.' +
            (a + 1) +
            '.' +
            (b + 1) +
            ' ' +
            (r.name || 'Ligne') +
            (r.option || g.option ? ' (option)' : ''),
          '',
          '',
          'data-pos="' + a + ',' + b + '"',
        ),
        ...[0, 1, 2, 3].map((i) => monetary(c?.[i])),
        monetary(net),
        c ? monetary(net - c[3]) : '—',
      ]);
    }),
  );
  const x = lastResult.all,
    c = x.s + x.l + x.f;
  show(
    'Étude de prix',
    '<p>Ouvrez une désignation pour chiffrer le poste. Les coûts internes restent exclus de l’impression client.</p>' +
      grid(['Ouvrage', 'Fournitures', 'Pose', 'Frais', 'Revient', 'Vente HT', 'Marge'], rows, [
        'Retenu',
        ...[x.s, x.l, x.f, c, x.net, x.net - c].map((v, i) =>
          x.unknown && i !== 4 ? '—' : monetary(v),
        ),
      ]) +
      '<small>Ventes après remises et moins-values. Les options sont exclues du total. Un tiret indique un coût incomplet.</small>',
    '',
    '',
    true,
  );
}
function revise() {
  const updates = [];
  doc.groups.forEach((g, a) =>
    g.rows.forEach((r, b) => {
      const item = items.find((it) => it[0] === r.ref);
      if (item && r.unit === item[2] && scaled(item[3], 2) !== scaled(r.price, 2))
        updates.push([a, b, item]);
    }),
  );
  if (!updates.length)
    return show(
      'Mise à jour des prix',
      'Tous les prix de vente liés à la bibliothèque sont à jour. Les références libres ou d’une autre unité sont ignorées.',
    );
  show(
    'Mise à jour des prix',
    '<p>Sélectionnez les prix de vente à reprendre de la bibliothèque de démonstration. Les autres devis et les coûts restent inchangés.</p>' +
      grid(
        ['Poste', 'Actuel', 'Catalogue'],
        updates.map(([a, b, it]) => [
          '<label><input type="checkbox" data-price="' +
            a +
            ',' +
            b +
            '"> ' +
            esc(it[0]) +
            ' · ' +
            esc(doc.groups[a].rows[b].name) +
            '</label>',
          esc(doc.groups[a].rows[b].price),
          esc(it[3]),
        ]),
      ),
    'applyRevision',
    'Appliquer',
    true,
  );
}
function findLine() {
  const q = $('find').value.trim().toLowerCase();
  const found = [];
  doc.groups.forEach((g, a) =>
    g.rows.forEach((r, b) => {
      if ((r.ref + ' ' + r.name).toLowerCase().includes(q)) found.push([a, b]);
    }),
  );
  if (!found.length) return tell('Aucune ligne trouvée.');
  matchCursor = (matchCursor + 1) % found.length;
  active = found[matchCursor];
  foldedRoot = false;
  collapsed.delete(active[0]);
  render();
  focusField(...active);
}
function toggleMenu(open) {
  $('side').classList.toggle('open', open);
  $('hamburger').setAttribute('aria-expanded', String(open));
  if (open) $('side').querySelector('[aria-current=page],.brand').focus();
}
function closePanel() {
  modal.close();
  modal.innerHTML = '';
  modal.className = '';
  pop.hidden = true;
  toggleMenu(false);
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
  // Un dialogue remplacé garde sinon le défilement du précédent.
  modal.scrollTop = 0;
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
function nextRef(prefix = 'DV') {
  let i = 1,
    s;
  do {
    s = prefix + '-' + day().slice(0, 4) + '-' + String(i++).padStart(3, '0');
  } while (docs.some((d) => d.ref === s));
  return s;
}
function info(newDoc) {
  const fresh = newDoc === 'fresh';
  // FAC-020 · Une facture sans devis se prépare avec les mêmes lignes, puis se valide.
  const direct = newDoc === 'invoice';
  const x = newDoc
    ? {
        ...blank(),
        ref: fresh ? 'DV-' + day().slice(0, 4) + '-001' : nextRef(direct ? 'BF' : 'DV'),
        business: fresh ? '' : doc.business,
        title: '',
        ...(direct ? { direct: true } : {}),
      }
    : doc;
  show(
    fresh ? 'Créer mon dossier local' : direct ? 'Nouvelle facture' : newDoc ? 'Nouveau devis' : 'Informations du devis',
    (fresh
      ? '<p>La création ouvre un nouveau dossier sur cet appareil et ferme la démo. Les essais temporaires seront perdus.</p>'
      : '') +
      '<form class="fields" id="form">' +
      field('title', 'Intitulé du chantier', x.title, 'text', true, 'required') +
      field('ref', direct ? 'Numéro provisoire' : 'Référence', x.ref, 'text', false, 'required') +
      field('date', 'Date', x.date, 'date', false, 'required') +
      field('client', 'Client', x.client) +
      field('clientAddress', 'Adresse du client', x.clientAddress || '') +
      field('clientEmail', 'E-mail du client', x.clientEmail || '', 'email') +
      field('clientPhone', 'Téléphone du client', x.clientPhone || '', 'tel') +
      field('site', 'Lieu des travaux', x.site, 'text', true) +
      field('business', 'Votre entreprise', x.business, 'text', true) +
      '<p id="formError" class="full error"></p></form>',
    'submit',
    direct ? 'Saisir les lignes' : newDoc ? 'Créer le devis' : 'Enregistrer',
  );
  $('form').onsubmit = (e) => {
    e.preventDefault();
    let data = {};
    for (const name of ['title', 'ref', 'date', 'client', ...clientKeys, 'site', 'business'])
      data[name] = $('f-' + name).value.trim();
    if (!validMail(data.clientEmail))
      return ($('formError').textContent = 'Vérifiez l’adresse e-mail du client.');
    if (newDoc) dropEmpty(data);
    if (!data.title || !data.ref || !valid(changedHeader(x, data)))
      return ($('formError').textContent = 'Vérifiez le titre, la référence et la date.');
    if (fresh) return Hub.start({ ...x, ...data });
    if (!newDoc && linkedChange(data)) return ($('formError').textContent = linkedMessage);
    if (docs.some((d) => d.ref === data.ref && (newDoc || d !== doc)))
      return ($('formError').textContent = 'Cette référence existe déjà.');
    const paper = newDoc ? Letterhead.company(data.business) : null;
    if (paper) x.letterhead = paper;
    if (newDoc) useDoc({ ...x, ...data });
    else {
      remember(false);
      adoptPaper(doc, data.business);
      France.updateHeader(doc, data);
      Object.assign(doc, data);
      dropEmpty(doc);
      closePanel();
      render();
    }
  };
  Quotes.assist({ client: 'f-client', address: 'f-clientAddress', email: 'f-clientEmail', phone: 'f-clientPhone' });
  $('f-title').focus();
}
function add(r, a = active[0], pos, focus = 'name') {
  const g = doc.groups[a];
  if (g.rows.length >= 500 || doc.groups.reduce((n, x) => n + x.rows.length, 0) >= 1500)
    return tell('Limite de lignes atteinte.');
  if (r.variants?.length && !Variants.canAdd(doc, r))
    return tell('Cette copie dépasserait 1 500 variantes. Retirez des variantes avant de dupliquer ce poste.');
  remember();
  view = 'lines';
  foldedRoot = false;
  collapsed.delete(a);
  const b = pos ?? g.rows.length;
  // Une ligne vierge reprend le taux de la précédente : un chantier change rarement de TVA.
  if (!r.ref && !r.name && g.rows[b - 1]) r.tax = g.rows[b - 1].tax;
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
    '<label class="full">Tranche de destination<select id="dest">' +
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
function catalog(replace = false) {
  show(
    'Bibliothèque de prix',
    '<div class="fields">' +
      (replace ? '<b>Remplacer la référence de la ligne sélectionnée</b>' : chooseLot()) +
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
            ? '<button class="choose" data-act="' +
              (replace ? 'replaceCode' : 'insert') +
              '" data-idx="' +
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
function chooseMaterial() {
  if (Sales.locked()) return tell('Dupliquez le devis avant de modifier un article.');
  const items = [...Sales.supply().items.values()];
  show(
    'Articles et tarifs',
    '<label class="fields"><input class="full" id="search" type="search" placeholder="Référence ou désignation…" aria-label="Rechercher un article"></label><div id="found"></div>',
  );
  $('search').oninput = () => {
    const query = $('search').value.toLocaleLowerCase('fr').trim();
    $('found').innerHTML =
      items
        .filter((i) => [i.code, i.family, i.name].join(' ').toLocaleLowerCase('fr').includes(query))
        .map(
          (i) =>
            '<button class="choose" data-act="replaceMaterial" data-key="' +
            esc(i.code) +
            '"><span>' +
            esc(i.name) +
            '<br><small>' +
            esc(i.code + ' · ' + i.unit) +
            '</small></span><span class="spacer"></span><b>' +
            monetary(BigInt(i.price)) +
            ' HT</b></button>',
        )
        .join('') ||
      '<p class="empty">Aucun article trouvé. Ajoutez une référence dans Articles et tarifs.</p>';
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
      (Texts.isText(v) ? '' : action('detail', v.detail ? 'Modifier le descriptif' : 'Ajouter un descriptif', 'edit')) +
      action('textLine', 'Insérer un texte après', 'file') +
      action('newVariant', 'Proposer une variante', 'layers') +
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
  return Letterhead.sheet();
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
  // Inviter à régler le papier une seule fois. Ce bandeau reste hors de l’impression.
  const invite = doc.letterhead || Sales.locked() ? '' : '<div class="lh-invite"><span>Ajoutez votre logo, vos couleurs et vos coordonnées.</span>' +
    btn('template', 'Créer mon papier à en-tête', 'edit', 'btn primary') + '</div>';
  show(doc.direct ? 'Aperçu de la facture' : 'Aperçu du devis', invite + sheet(), 'print', 'Imprimer / PDF', true);
}
function save() {
  const blob = new Blob([JSON.stringify({ format: France.format(doc), doc })], {
    type: 'application/json',
  });
  const link = document.createElement('a');
  link.href = URL.createObjectURL(blob);
  link.download = doc.ref.replace(/[^A-Za-z0-9._-]/g, '-') + '.json';
  link.click();
  setTimeout(() => URL.revokeObjectURL(link.href), 30000);
}
// Modifier en place pour conserver le focus et ne pas perdre le prochain clic.
function refreshLine(a, b) {
  const g = doc.groups[a],
    r = g.rows[b];
  const selector = '[data-a="' + a + '"][data-b="' + b + '"]';
  const row = document.querySelector('.line' + selector);
  if (!row) return;
  const temporary = document.createElement('div');
  temporary.innerHTML = rowBlock(r, a, b, g);
  document.querySelectorAll('.component' + selector).forEach((n) => n.remove());
  row.querySelector('.mini').replaceWith(temporary.querySelector('.line .mini'));
  row.after(...temporary.querySelectorAll('.component'));
  for (const input of row.querySelectorAll('[data-field]')) {
    const key = input.dataset.field;
    if (input.value !== r[key]) input.value = r[key];
    if (key === 'name') input.title = r.name;
  }
}
function commitReference(el) {
  if (!el?.dataset.pending) return;
  delete el.dataset.pending;
  const area = el.closest('.line'),
    a = +area.dataset.a,
    b = +area.dataset.b,
    r = doc.groups[a].rows[b];
  const ref = el.value.trim();
  if (ref !== r.ref) {
    remember();
    const i = items.findIndex((it) => it[0] === ref.toUpperCase());
    if (i >= 0)
      Object.assign(r, {
        ...line(i),
        q: r.q,
        disc: r.disc,
        tax: r.tax,
        hidden: r.hidden,
        option: r.option,
      });
    else {
      r.ref = ref;
      if (ref) tell('Référence libre. F4 ouvre la bibliothèque.');
    }
    refreshLine(a, b);
    calculate();
  }
  el.value = r.ref;
  storeDoc();
}
document.addEventListener('focusout', (e) => commitReference(e.target));
function applyCode(a, b, index, article) {
  const r = doc.groups[a].rows[b],
    item = article ? SupplyUI.entry(article) : line(index);
  remember();
  Object.assign(r, {
    ...item,
    q: r.q,
    disc: r.disc,
    tax: r.tax,
    hidden: r.hidden,
    option: r.option,
  });
  closePanel();
  render();
  focusField(a, b, 'q');
}
function act(k, el) {
  if (!modal.open && !Sales.active() && k !== 'nav' && !commitHeader()) return;
  const [a, b] = active,
    g = doc.groups[a],
    r = g.rows[b];
  if (k !== 'nav') toggleMenu(false);
  if (Hub.handle(k, el) || Sites.handle(k, el) || Planning.handle(k, el)) return;
  if (
    QuotePricing.handle(k, el) ||
    Markets.handle(k, el) ||
    MarketStatement.handle(k, el) ||
    Choices.handle(k, el) ||
    Collection.handle(k, el) ||
    FollowUp.handle(k, el) ||
    Revision.handle(k, el) ||
    Texts.handle(k, el) ||
    Quotes.handle(k, el) ||
    Advances.handle(k, el) ||
    ClosingUI.handle(k, el) ||
    GeneralUI.handle(k, el) ||
    Cabinet.handle(k, el) ||
    Field.handle(k, el) ||
    Reporting.handle(k, el) ||
    Paperwork.handle(k, el) ||
    Adjust.handle(k, el) ||
    Progress.handle(k, el) ||
    Service.handle(k, el) ||
    Fulfilment.handle(k, el) ||
    Einvoice.handle(k, el) ||
    Workspaces.handle(k, el) ||
    Sections.handle(k, el) ||
    Metre.handle(k, el) ||
    Contacts.handle(k, el) ||
    Journals.handle(k, el) ||
    Assemblies.handle(k, el) ||
    Tender.handle(k, el) ||
    SupplyUI.handle(k, el) ||
    Purchases.handle(k, el) ||
    StockUI.handle(k, el) ||
    CatalogUI.handle(k, el)
  )
    return;
  if (Versions.handle(k, el) || Sales.handle(k, el)) return;
  if (k === 'varPreview') return preview();
  if (k === 'varLine') return Variants.handle(k, el);
  if (Sales.protect(k)) return tell('Ce devis est verrouillé. Le bandeau au-dessus des lignes permet de le modifier.');
  if (Reuse.handle(k, el) || Variants.handle(k, el)) return;
  switch (k) {
    case 'frApply':
      return changeView('lines');
    case 'tab':
      return changeView(el.dataset.view);
    case 'copyQuote':
      return useDoc(France.copy(doc, nextRef(doc.direct ? 'BF' : 'DV'), day()));
    case 'findNext':
      return findLine();
    case 'validate': {
      if (view === 'head') return changeView('lines');
      const e = printError();
      if (e) return tell(e);
      if (view === 'lines') {
        changeView('foot');
        return;
      }
      if (view === 'foot') return preview();
      changeView('lines');
      return;
    }
    case 'study':
      return study();
    case 'recap':
      return show('Récapitulatif des tranches', recapHTML(), '', '', true);
    case 'revise':
      return revise();
    case 'applyRevision': {
      const boxes = [...modal.querySelectorAll('[data-price]:checked')];
      if (boxes.length) {
        remember();
        for (const box of boxes) {
          const [x, y] = box.dataset.price.split(',').map(Number),
            row = doc.groups[x].rows[y];
          row.price = items.find((it) => it[0] === row.ref)[3];
        }
      }
      closePanel();
      break;
    }
    case 'priceRow':
      active = el.dataset.pos.split(',').map(Number);
      return pricing(...active);
    case 'price':
      return pricing(a, b);
    case 'applyPrice': {
      remember();
      for (const key of [...costKeys, 'price']) r[key] = $('f-' + key).value.trim();
      closePanel();
      break;
    }
    case 'sections':
      return show(
        'Tranches du devis',
        doc.groups
          .map((g, i) =>
            btn(
              'jump',
              '1.' + (i + 1) + '   ' + g.name,
              'folder',
              'choose',
              'data-idx="' + i + '"',
            ),
          )
          .join(''),
        'section',
        'Ajouter une tranche',
      );
    case 'jump': {
      const x = +el.dataset.idx;
      foldedRoot = false;
      collapsed.delete(x);
      active = [x, 0];
      closePanel();
      changeView('lines');
      render();
      $('group' + x).scrollIntoView({ block: 'nearest' });
      return;
    }
    case 'details':
      showParts = !showParts;
      if (showParts) doc.groups.forEach((g) => g.rows.forEach((r) => hiddenParts.delete(r)));
      $('details').setAttribute('aria-pressed', showParts);
      break;
    case 'columns':
      $('columns').setAttribute(
        'aria-pressed',
        !document.querySelector('.table').classList.toggle('simple'),
      );
      return;
    case 'foldRoot':
      foldedRoot = !foldedRoot;
      break;
    case 'partToggle':
      if (!r?.supplies || !r?.labour) return pricing(a, b);
      if (!showParts) {
        showParts = true;
        $('details').setAttribute('aria-pressed', 'true');
        hiddenParts.delete(r);
      } else if (hiddenParts.has(r)) hiddenParts.delete(r);
      else hiddenParts.add(r);
      break;
    case 'replaceCode':
      return applyCode(a, b, +el.dataset.idx);
    case 'nav':
      toggleMenu(!$('side').classList.contains('open'));
      return;
    case 'new':
      return info(true);
    case 'newInvoice':
      return info('invoice');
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
    case 'replaceMaterial': {
      const material = Sales.supply().items.get(el.dataset.key);
      if (!material || !r) return;
      applyCode(a, b, null, material);
      tell('Vérifiez le prix de vente, l’unité et la TVA de la ligne.');
      return;
    }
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
        k === 'section' ? 'Ajouter une tranche' : 'Renommer le lot',
        '<form id="form">' +
          field(
            'lot',
            'Nom de la tranche',
            k === 'section' ? '' : g.name,
            'text',
            true,
            'required',
          ) +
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
          view = 'lines';
          foldedRoot = false;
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
      return add(clone(r), a, b + 1);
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
      const moved = Metre.relocate(doc, r, dest);
      if (!moved) return;
      remember();
      g.rows.splice(b, 1);
      if (g.option && !doc.groups[dest].option) moved.option = true;
      if (!moved.option && !g.option && doc.groups[dest].option)
        tell('Ligne transférée dans un lot en option, hors total.');
      doc.groups[dest].rows.push(moved);
      active = [dest, doc.groups[dest].rows.length - 1];
      collapsed.delete(dest);
      closePanel();
      break;
    }
    case 'help':
      show(
        'Travailler avec BatiCraft',
        '<p>Saisissez un code puis Entrée dans Référence. F4 ouvre la bibliothèque et Maj + F4 les articles du dossier. F8 ouvre la feuille de métré et Ctrl + F8 les variables générales. Ctrl + F2 télécharge le devis et Ctrl + F5 affiche son aperçu. Alt + P modifie le déboursé et le prix. Valider conduit au pied puis à l’aperçu. Le devis reste un brouillon. Dans Mentions France, indiquez le type de client, le régime de TVA et les informations du chantier pour préparer les contrôles. Transférer (F6) crée une facture de simulation, un acompte versé ou une situation. Exporter le dossier sauvegarde aussi les chantiers, les heures et le journal. Enregistrer exporte uniquement le devis actif. Enregistrer télécharge un JSON incluant les coûts internes. Le bouton à trois points donne accès aux options de chaque ligne et de chaque lot.</p><p><b>F9</b> ajoute une ligne après la sélection. <b>F10</b> la supprime. <b>Ctrl + N</b> change son inclusion au total. <b>Ctrl + E</b> change son impression. Certains navigateurs réservent ces raccourcis.</p><p><b>Quantités</b> jusqu’à trois décimales. <b>Prix et remises</b> jusqu’à deux. Utilisez une virgule ou un point. La TVA est arrondie par taux.</p>' +
          (privateTrial
            ? '<p><b>Essai privé.</b> BatiCraft travaille en mémoire dans cet onglet. Un rechargement ou une fermeture efface les modifications.</p>'
            : '<p>Le navigateur tente une sauvegarde locale en clair. Pour tester une autre opération sans toucher à ce dossier, cliquez sur <b>Essai privé</b>. Un nouvel onglet démarre sur le devis de démonstration sans lire ni écrire le stockage local.</p>') +
          '<p>Réservez les essais aux données fictives. Les fichiers exportés restent en clair sur votre appareil, même après la fermeture de l’onglet. Protégez ces copies.</p>',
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
  markSelection();
}
document.addEventListener('focusin', (e) => {
  selectRow(e.target);
  editing = false;
});
document.addEventListener('click', (e) => {
  const button = e.target.closest('button[data-act]');
  if (wasm && !e.target.closest('#side') && !e.target.closest('#hamburger')) toggleMenu(false);
  pop.hidden = true;
  if (button && wasm) {
    selectRow(button);
    act(button.dataset.act, button);
  }
});
document.addEventListener('input', (e) => {
  const el = e.target;
  if (el === $('find')) matchCursor = -1;
  if (el.closest('#headerForm')) {
    $('saved').className = 'warn';
    $('saved').textContent = 'En-tête modifié';
    return;
  }
  if (el.dataset.field === 'ref') {
    el.dataset.pending = 'true';
    $('saved').textContent = 'Référence modifiée';
    return;
  }
  if (!wasm || (!el.dataset.field && el !== $('notes'))) return;
  if (!editing) {
    remember();
    editing = true;
  }
  if (el === $('notes')) doc.notes = el.value;
  else {
    const area = el.closest('.line'),
      r = doc.groups[+area.dataset.a].rows[+area.dataset.b];
    if (el.dataset.field === 'q') delete r.metre;
    r[el.dataset.field] = el.value;
    if (el.dataset.field === 'unit') {
      refreshLine(+area.dataset.a, +area.dataset.b);
      tell('Unité modifiée. Vérifiez les prix et les coûts unitaires.');
    }
    if (el.dataset.field === 'name') {
      r.ref = '';
      area.querySelector('[data-field=ref]').value = '';
      el.title = r.name;
      refreshLine(+area.dataset.a, +area.dataset.b);
    }
    calculate();
  }
  storeDoc();
});
document.addEventListener('keydown', (e) => {
  if (!$('side')) return;
  if (e.target.dataset.field === 'ref' && e.target.dataset.pending) {
    if (e.key === 'Escape') {
      e.target.value = doc.groups[active[0]].rows[active[1]].ref;
      delete e.target.dataset.pending;
      storeDoc();
      return;
    }
    if (e.key === 'Enter' || e.key === 'Tab' || e.ctrlKey || e.metaKey || e.key === 'F4')
      commitReference(e.target);
    if (e.key === 'Enter') {
      e.preventDefault();
      return focusField(...active, 'q');
    }
  }
  if (e.key === 'Escape') {
    pop.hidden = true;
    if ($('side').classList.contains('open')) $('hamburger').focus();
    toggleMenu(false);
    return;
  }
  if (!wasm || modal.open) return;
  if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
    e.preventDefault();
    act('hubFind');
    return;
  }
  if (Sales.active()) {
    if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 's') {
      e.preventDefault();
      act('backup');
    }
    return;
  }
  if (e.key === 'F6' || (e.altKey && e.code === 'KeyT')) {
    e.preventDefault();
    if (!e.repeat) act('transferQuote');
    return;
  }
  if (e.key === 'F11' && view === 'foot') {
    e.preventDefault();
    act('deposit');
    return;
  }
  if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 's') {
    e.preventDefault();
    if (commitHeader()) save();
    return;
  }
  if ((e.ctrlKey || e.metaKey) && !e.altKey && e.key.toLowerCase() === 'z' &&
      !e.target.closest('input,textarea,select,[contenteditable]')) {
    e.preventDefault();
    return act(e.shiftKey ? 'redo' : 'undo');
  }
  if (e.target === $('find') && e.key === 'Enter') {
    e.preventDefault();
    return findLine();
  }
  if (e.ctrlKey && e.key === 'F2') {
    e.preventDefault();
    if (!e.repeat && commitHeader()) {
      storeDoc();
      save();
    }
    return;
  }
  if ((e.ctrlKey || e.shiftKey) && e.key === 'F5') {
    e.preventDefault();
    return act('preview');
  }
  if (!e.target.closest('.line')) return;
  const [a, b] = active;
  if (e.altKey && e.code === 'KeyP') {
    e.preventDefault();
    return pricing(a, b);
  }
  if (e.key === 'F8') {
    e.preventDefault();
    return act(e.ctrlKey ? 'metreGeneral' : 'metre');
  }
  if (e.key === 'F4') {
    e.preventDefault();
    return e.shiftKey ? chooseMaterial() : catalog(true);
  }
  if (e.key === 'Enter' && e.target.dataset.field === 'ref') {
    e.preventDefault();
    if (items.some((x) => x[0] === e.target.value.trim().toUpperCase()))
      return focusField(a, b, 'q');
    if (e.target.value.trim()) tell('Référence libre. F4 ouvre la bibliothèque.');
    return focusField(a, b);
  }
  if (e.key === 'Enter' && e.target.dataset.field) {
    e.preventDefault();
    const fields = [...document.querySelectorAll('.line [data-field]')].filter(
      (el) => el.offsetWidth > 0,
    );
    const next = fields[fields.indexOf(e.target) + (e.shiftKey ? -1 : 1)];
    next?.focus();
    next?.select?.();
    return;
  }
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
    if (file.size > 30000000) throw Error('Dossier limité à 30 Mo.');
    const data = JSON.parse(await file.text());
    if (portfolio) return Hub.restore(data, file.size);
    if (Sales.inspectArchive(data)) return;
    if (file.size > 6000000 || !valid(data.doc) || data.format !== France.format(data.doc))
      throw Error();
    const renamed = docs.some((x) => x.ref === data.doc.ref);
    useDoc(renamed ? France.copy(data.doc, nextRef(), data.doc.date) : data.doc);
    tell('Devis importé · ' + doc.ref + (renamed && doc.france ? ' · Copie à requalifier' : ''));
  } catch (error) {
    tell(
      'Fichier invalide. ' +
        (error instanceof SyntaxError
          ? 'JSON illisible.'
          : error.message || 'Sélectionnez un export BatiCraft.'),
    );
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
    if (target !== doc || Sales.locked() || !valid({ ...doc, image: data })) throw Error();
    remember();
    doc.image = data;
    render();
    tell('Image ajoutée à l’aperçu.');
  } catch {
    tell('Choisissez une image PNG ou JPEG de 650 Ko maximum.');
  }
};
// Le navigateur propose le titre de la fenêtre comme nom du PDF. Prendre celui de la pièce.
let windowTitle = '';
window.addEventListener('beforeprint', () => {
  if (!wasm) return;
  fillPaper();
  const file = $('paper').querySelector('[data-file]')?.dataset.file;
  if (!file) return;
  windowTitle ||= document.title;
  document.title = file;
});
window.addEventListener('afterprint', () => {
  if (windowTitle) document.title = windowTitle;
  windowTitle = '';
});
let pendingPrint = null;
function sheetOf(quote) {
  const result = priced(quote);
  return result.issue ? esc(result.issue) : Letterhead.sheet(quote, result);
}
function fillPaper() {
  if (pendingPrint) {
    $('paper').innerHTML = pendingPrint();
    return;
  }
  // L’impression native (⌘P / Ctrl+P) doit suivre le document affiché,
  // même si une autre facture est sélectionnée derrière le dialogue.
  const market = modal.open && modal.querySelector('.msPaper');
  if (market) {
    $('paper').innerHTML = market.outerHTML;
    return;
  }
  const editor = modal.open && $('adEditor');
  if (editor && !editor.hidden) {
    try { $('paper').innerHTML = editor.project(); }
    catch (e) { $('paper').textContent = 'Projet d’avenant incomplet. ' + e.message; }
    return;
  }
  const labels = CatalogUI.printContent();
  if (labels) {
    $('paper').innerHTML = labels;
    return;
  }
  if (Sales.active()) {
    $('paper').innerHTML = Sales.printContent();
    return;
  }
  const pending = document.querySelector('[data-pending]');
  if (pending) commitReference(pending);
  $('paper').innerHTML = commitHeader()
    ? esc(printError()) || sheet()
    : 'En-tête incomplet ou référence déjà utilisée.';
}
async function start() {
  if (privateTrial) {
    document.title = 'BatiCraft · Essai privé';
    $('trialNotice').hidden = false;
    $('openTrial').hidden = true;
  } else {
    $('openTrial').onclick = () => {
      const url = new URL(trialHash, window.location.href);
      window.open(url.href, '_blank', 'noopener,noreferrer');
    };
  }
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
  Sales.load(docs);
  if (privateTrial) {
    Sales.leave();
    render();
    return;
  }
  let raw;
  try {
    previousSave = localStorage.getItem(storageKey);
    raw =
      previousSave ??
      (Workspaces.current === Workspaces.main ? localStorage.getItem('baticraft.devis.1') : null);
    if (raw === null) {
      portfolio = true;
      privateTrial = true;
      docs = Sales.load(Hub.example());
      doc = docs[0];
      $('openTrial').hidden = true;
      $('tourNotice').hidden = false;
    } else {
      const data = JSON.parse(raw);
      docs = Sales.load(data);
      if (Array.isArray(data) && docs.length === 1) {
        const orig = demo();
        const plain = clone(orig);
        for (const g of plain.groups) for (const r of g.rows) for (const k of costKeys) delete r[k];
        plain.date = docs[0].date;
        if (JSON.stringify(docs[0]) === JSON.stringify(plain))
          docs[0] = { ...orig, date: plain.date };
      }
      doc = docs[0];
    }
  } catch {
    storageOK = false;
    persist = false;
    if (typeof raw === 'string') {
      // Ne pas substituer l'exemple au dossier illisible ni le réenregistrer.
      document.querySelector('.layout').innerHTML =
        '<section class="hubRecovery"><h1>Impossible d’ouvrir ce dossier</h1><p>Le fichier stocké est illisible ou requiert une autre version de BatiCraft. Aucune donnée n’a été remplacée. Conservez une copie brute avant de vérifier la version du logiciel.</p><button id="recover" class="btn primary">Télécharger le dossier brut</button></section>';
      $('recover').onclick = () => {
        const a = document.createElement('a');
        a.href = URL.createObjectURL(new Blob([raw], { type: 'application/json' }));
        a.download = 'BatiCraft-recuperation.json';
        a.click();
        setTimeout(() => URL.revokeObjectURL(a.href), 30000);
      };
      wasm = null;
      return;
    }
    $('trialNotice').textContent =
      'Stockage inaccessible. Cet exemple est temporaire. Autorisez le stockage local puis rechargez la page pour ouvrir votre dossier.';
    $('trialNotice').hidden = false;
    privateTrial = portfolio = false;
  }
  Workspaces.refresh();
  render();
  Hub.dashboard();
  if (!storageOK) tell('Stockage local indisponible. Exportez votre devis en JSON.');
}
let persist = true,
  previousSave = null;
start();
