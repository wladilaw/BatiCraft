'use strict';
// DEV-024 · Descriptif sous une ligne et texte libre entre deux prestations.
// DEV-025 · Échéancier de règlement chiffré sur le devis, repris pour l’acompte.
const Texts = (() => {
  const { check } = SalesBook;
  const limit = 1500;
  const clean = (s, n) =>
    typeof s === 'string' && s.length <= n && s === s.trim() && !!s && !/[\x00-\x09\x0b-\x1f\x7f]/.test(s);
  const validDetail = (r) => r.detail === undefined || clean(r.detail, limit);
  const block = (r) => (r.detail ? '<div class="lh-detail">' + esc(r.detail) + '</div>' : '');
  const isText = (r) => typeof Tender !== 'undefined' && Tender.isNote(r);
  const newText = () => ({ ...line(), name: '', unit: 'forfait', q: '1', price: '0', disc: '0', textOnly: true });
  const preview = (r, attrs) => {
    if (!r.detail) return '';
    const first = r.detail.split('\n').slice(0, 2).join(' · ');
    return '<div class="row component detailRow"' + attrs + '><div></div><div></div><div></div>' +
      btn('detail', first.length > 150 ? first.slice(0, 150) + '…' : first, '', 'part', 'title="Modifier le descriptif"') + '</div>';
  };

  // --- Échéancier : des parts entières de 10 000, arrondies par cumul jusqu’au TTC exact
  function validSchedule(steps) {
    return (
      steps === undefined ||
      (Array.isArray(steps) && steps.length >= 1 && steps.length <= 8 &&
        steps.every((s) => s && typeof s === 'object' && !Array.isArray(s) && Object.keys(s).length === 2 &&
          clean(s.label, 80) && !s.label.includes('\n') && Number.isInteger(s.bps) && s.bps > 0 && s.bps <= 10000) &&
        steps.reduce((n, s) => n + s.bps, 0) === 10000)
    );
  }
  function amounts(steps, total) {
    let done = 0n,
      paid = 0n;
    return steps.map((s) => {
      done += BigInt(s.bps);
      const until = (total * done + 5000n) / 10000n,
        amount = until - paid;
      paid = until;
      return amount;
    });
  }
  const percent = (bps) => String(bps / 100).replace('.', ',') + ' %';
  function schedule(q, result) {
    if (!q.schedule || !result.totals) return '';
    const due = amounts(q.schedule, result.totals[0][2]);
    return '<div class="lh-schedule"><b>Échéancier de règlement</b>' +
      q.schedule.map((s, i) => '<div><span>' + esc(s.label) + ', ' + percent(s.bps) + '</span><b>' + monetary(due[i]) + '</b></div>').join('') + '</div>';
  }
  // Première échéance non encore couverte : le montant proposé pour l’acompte.
  function nextDeposit(q) {
    const v = q.schedule?.length > 1 && Hub.quote(q);
    if (!v) return null;
    let paid = Versions.received(q);
    for (const [i, n] of amounts(q.schedule, v.ttc).slice(0, -1).entries()) {
      if (paid < n) return { amount: n - paid, label: q.schedule[i].label };
      paid -= n;
    }
    return null;
  }

  // DEV-026 · Demande d’acompte au papier de l’entreprise. Ce n’est pas une facture :
  // la facture d’acompte suit l’encaissement, comme dans le reste du dossier.
  function requestSheet(q) {
    const next = nextDeposit(q),
      v = Hub.quote(q);
    check(next, 'Créez d’abord un échéancier avec un versement avant la fin des travaux.');
    const paid = Versions.received(q);
    const pair = (label, n, cls = '') => '<div class="pair ' + cls + '"><span>' + esc(label) + '</span><b>' + monetary(n) + '</b></div>';
    const bank = q.letterhead?.bank;
    return '<article class="page lh-page lh-request ' + documentAccent(q) + '" data-file="' + esc('Demande d’acompte ' + q.ref + ' ' + q.client) + '"' + documentTone(q) + '>' +
      documentHeading(q, null, false, 'Demande d’acompte') +
      '<div class="lh-ask"><p>Merci de votre confiance. Le versement ci-dessous nous permet de réserver votre chantier et de commander les fournitures.</p>' +
      '<p>Une facture d’acompte vous sera remise dès réception du règlement. Cette demande n’est pas une facture.</p></div>' +
      '<div class="lh-summary"><div>' + (bank ? '<p><b>Règlement par virement</b><br>' + esc(bank) + '<br>Référence à indiquer : ' + esc(q.ref) + '</p>' : '') +
      '</div><div class="printTotals">' + pair('Total TTC du devis', v.ttc) + (paid ? pair('Déjà versé', -paid) : '') + pair(next.label, next.amount, 'grand') +
      pair('Reste à payer ensuite', v.ttc - paid - next.amount) + '</div></div>' + documentFoot(q) + '</article>';
  }

  const presets = {
    '30-70': [['À la commande', 3000], ['À la fin des travaux', 7000]],
    '30-40-30': [['À la commande', 3000], ['En cours de travaux', 4000], ['À la fin des travaux', 3000]],
    '50-50': [['À la commande', 5000], ['À la fin des travaux', 5000]],
    100: [['À réception de la facture', 10000]],
  };
  const rowOf = (label = '', bps = 0) =>
    '<div class="stepRow"><input class="stepLabel" maxlength="80" aria-label="Moment du règlement" placeholder="Ex. Au démarrage du chantier" value="' + esc(label) +
    '"><input class="stepRate" inputmode="decimal" maxlength="6" aria-label="Part en %" value="' + (bps ? String(bps / 100).replace('.', ',') : '') +
    '"><span>%</span><output></output>' + btn('stepRemove', '', 'close', 'mini', 'aria-label="Retirer cette échéance"') + '</div>';
  const read = () =>
    [...modal.querySelectorAll('.stepRow')].map((el) => ({
      label: el.querySelector('.stepLabel').value.trim(),
      bps: Number(scaled(el.querySelector('.stepRate').value.trim() || '0', 2)),
    }));
  function refresh() {
    const steps = read(),
      total = steps.reduce((n, s) => n + Math.max(0, s.bps), 0),
      v = Hub.quote(doc);
    const ok = total === 10000 && steps.every((s) => s.bps > 0);
    const due = ok && v ? amounts(steps, v.ttc) : [];
    modal.querySelectorAll('.stepRow output').forEach((el, i) => (el.textContent = due[i] === undefined ? '' : monetary(due[i])));
    $('stepTotal').textContent = ok ? 'Total 100 %' : 'Total ' + percent(total) + '. Il doit faire 100 %.';
    $('stepTotal').className = ok ? '' : 'error';
  }
  function openSchedule() {
    const steps = doc.schedule?.map((s) => [s.label, s.bps]) || presets['30-70'];
    show(
      'Échéancier de règlement',
      '<div class="stepPresets">' + Object.keys(presets).map((k) =>
        btn('stepPreset', k === '100' ? 'Paiement en une fois' : k.split('-').join(' / ') + ' %', '', 'btn', 'data-key="' + k + '"')).join('') + '</div>' +
        '<div id="stepRows">' + steps.map((s) => rowOf(...s)).join('') + '</div>' + btn('stepAdd', 'Ajouter une échéance', 'plus', 'btn') +
        '<p id="stepTotal" role="status"></p><p>Les montants TTC sont imprimés sur le devis. Le premier est proposé quand vous saisissez l’acompte.</p>' +
        (doc.schedule ? btn('stepClear', 'Retirer l’échéancier', '', 'hubLink') : '') +
        '<p class="error" role="alert" id="textError"></p>',
      'stepSave',
      'Enregistrer',
    );
    modal.querySelector('.content').oninput = refresh;
    refresh();
  }

  function openDetail(a, b) {
    const r = doc.groups[a]?.rows[b];
    check(r && !isText(r), 'Choisissez une prestation.');
    show(
      'Descriptif · ' + (r.name || 'Ligne sans désignation'),
      '<label class="detailField">Détail imprimé sous la désignation, sur le devis et la facture<textarea id="detailText" rows="9" maxlength="' + limit +
        '" placeholder="Ex. Parpaings creux de 20 cm, montés au mortier.&#10;Fondation 50 x 25 cm, béton armé.&#10;Joints tirés deux faces.">' + esc(r.detail || '') +
        '</textarea></label><p class="error" role="alert" id="textError"></p>',
      'detailSave',
      'Enregistrer',
    );
    modal.dataset.key = a + ',' + b;
    $('detailText').focus();
  }
  function saveDetail() {
    const [a, b] = modal.dataset.key.split(',').map(Number),
      r = doc.groups[a].rows[b],
      text = $('detailText').value.replace(/\r\n?/g, '\n').replace(/[\x00-\x09\x0b-\x1f\x7f]/g, ' ').trim();
    if (text === (r.detail || '')) return closePanel();
    remember();
    if (text) r.detail = text;
    else delete r.detail;
    closePanel();
    render();
  }

  function handle(k, el) {
    if (!['detail', 'detailSave', 'textLine', 'schedule', 'stepAdd', 'stepRemove', 'stepPreset', 'stepSave', 'stepClear'].includes(k)) return false;
    try {
      check(!Sales.locked(), 'Ce devis est verrouillé. Le bandeau au-dessus des lignes permet de le modifier.');
      const [a, b] = active;
      if (k === 'detail') openDetail(a, b);
      else if (k === 'detailSave') saveDetail();
      else if (k === 'textLine') add(newText(), a, b < 0 ? undefined : b + 1);
      else if (k === 'schedule') openSchedule();
      else if (k === 'stepAdd') {
        check(modal.querySelectorAll('.stepRow').length < 8, 'Huit échéances au maximum.');
        $('stepRows').insertAdjacentHTML('beforeend', rowOf());
        refresh();
        $('stepRows').lastElementChild.querySelector('input').focus();
      } else if (k === 'stepRemove') {
        el.closest('.stepRow').remove();
        refresh();
      } else if (k === 'stepPreset') {
        $('stepRows').innerHTML = presets[el.dataset.key].map((s) => rowOf(...s)).join('');
        refresh();
      } else {
        const steps = k === 'stepClear' ? undefined : read();
        check(validSchedule(steps), 'Nommez chaque échéance et répartissez exactement 100 %.');
        remember();
        if (steps) doc.schedule = steps;
        else delete doc.schedule;
        closePanel();
        render();
        tell(steps ? 'Échéancier imprimé sur le devis.' : 'Échéancier retiré.');
      }
    } catch (error) {
      if ($('textError')) $('textError').textContent = error.message;
      else tell(error.message);
    }
    return true;
  }
  return { validDetail, validSchedule, block, isText, preview, amounts, schedule, nextDeposit, requestSheet, handle };
})();
