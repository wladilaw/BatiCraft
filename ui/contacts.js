'use strict';
// TIE-001 à 003 et DOS-003. La référence du devis distingue les homonymes.
// Les informations commerciales restent en dehors du devis et de ses factures.
const Contacts = (() => {
  const { check } = SalesBook;
  const norm = (s) => s.trim().normalize('NFD').replace(/\p{M}/gu, '').toLocaleLowerCase('fr');
  const clean = { billing: '', delivery: '', custom: '', rep: '' };
  const action = (act, label, key = '', cls = 'btn', pic = '') =>
    btn(act, label, pic, cls, 'data-key="' + esc(key) + '"');
  const link = (act, key, label = key) => action(act, label, key, 'hubLink');
  const note = (text) => '<small>' + esc(text) + '</small>';
  const labels = { quote: 'Devis', site: 'Chantier', paper: 'Pièce de vente' };
  const select = (id, label, pairs) =>
    '<label>' +
    esc(label) +
    '<select id="' +
    id +
    '">' +
    pairs
      .map(([value, name]) => '<option value="' + esc(value) + '">' + esc(name) + '</option>')
      .join('') +
    '</select></label>';
  const optionsFor = (rows, key) =>
    [...new Set(rows.map((r) => r[key]).filter(Boolean))].sort((a, b) => a.localeCompare(b, 'fr'));
  const choices = (rows, key, all) => [['', all], ...optionsFor(rows, key).map((x) => [x, x])];
  const table = (title, heads, rows) =>
    '<div class="hubScroll" role="region" aria-label="' +
    esc(title) +
    '" tabindex="0"><table class="hubTable"><thead><tr>' +
    heads.map((h) => '<th scope="col">' + h + '</th>').join('') +
    '</tr></thead><tbody>' +
    rows
      .map((cells) => '<tr>' + cells.map((c) => '<td>' + c + '</td>').join('') + '</tr>')
      .join('') +
    '</tbody></table></div>';
  function profiles(quotes, contacts, chains) {
    return quotes
      .filter((q) => q.client.trim())
      .map((q) => {
        const entry = contacts.get(q.ref) || clean;
        const code = chains.get(q.ref)?.party || '';
        return {
          q,
          code,
          rep: entry.rep,
          billing: entry.billing,
          delivery: entry.delivery,
          custom: entry.custom,
          haystack: norm(
            [
              q.client,
              q.ref,
              q.title,
              q.site,
              code,
              entry.rep,
              entry.custom,
              entry.billing,
              entry.delivery,
            ].join(' '),
          ),
        };
      })
      .sort(
        (a, b) =>
          a.q.client.localeCompare(b.q.client, 'fr') || a.q.ref.localeCompare(b.q.ref, 'fr'),
      );
  }
  function filter(rows, term, rep, custom) {
    const tokens = norm(term).split(/\s+/);
    return rows.filter(
      (r) =>
        (!rep || r.rep === rep) &&
        (!custom || r.custom === custom) &&
        tokens.every((token) => r.haystack.includes(token)),
    );
  }
  function history(rows, sites, papers, quoteValue) {
    const refs = new Map(rows.map((r) => [r.q.ref, r]));
    const all = rows.map((r) => ({
      date: r.q.date,
      profile: r,
      type: 'quote',
      label: labels.quote,
      ref: r.q.ref,
      act: 'hubQuote',
      ht: quoteValue(r.q)?.ht,
    }));
    for (const s of sites)
      if (refs.has(s.ref)) {
        all.push({
          date: s.start,
          profile: refs.get(s.ref),
          type: 'site',
          label: s.status === 'done' ? 'Chantier terminé' : 'Chantier actif',
          ref: s.ref,
          act: 'siteOpen',
          ht: BigInt(s.sold),
        });
      }
    for (const p of papers.values())
      if (refs.has(p.quote.ref)) {
        const sign = ['credit', 'reversal'].includes(p.kind) ? -1n : 1n;
        all.push({
          date: p.date,
          profile: refs.get(p.quote.ref),
          type: 'paper',
          label: p.label,
          ref: p.ref,
          act: 'invoiceRow',
          ht: p.ht * sign,
        });
      }
    return all.sort((a, b) => b.date.localeCompare(a.date) || a.ref.localeCompare(b.ref, 'fr'));
  }
  const inPeriod = (events, type, start, end) =>
    events.filter(
      (e) => (!type || e.type === type) && (!start || e.date >= start) && (!end || e.date <= end),
    );
  const contactRows = () => profiles(docs, Sales.supply().contacts, Sales.snapshot().chains);
  let rows, selected, mode, draft;
  function directory(key = '') {
    closePanel();
    Sales.openArea('customers', 'Suivi commercial');
    rows = contactRows();
    selected = new Set();
    mode = 'directory';
    $('sales').innerHTML =
      '<div class="hubWrap ctPage"><div class="hubHeading"><div><h2>Fiches clients</h2><p>Une fiche par devis. Les adresses de suivi restent indépendantes des pièces de vente.</p></div>' +
      '<div class="hubTools">' +
      action('customers', 'Clients', '', 'btn', 'users') +
      action('contactSwitch', 'Historique commercial', '', 'btn', 'clock') +
      '<button class="btn primary" type="button" data-act="contactMail" disabled>' +
      icon('file') +
      'Préparer les courriers <span id="ctCount">0</span></button></div></div>' +
      '<section class="hubCard"><div class="ctFilters"><label>Rechercher<input id="ctSearch" type="search" placeholder="Nom, devis, adresse, référence chantier…"></label>' +
      select('ctRep', 'Représentant', choices(rows, 'rep', 'Tous les représentants')) +
      select('ctCustom', 'Référence chantier', choices(rows, 'custom', 'Toutes les références')) +
      '</div>' +
      '<div class="ctFilters" id="ctDates" hidden>' +
      select('ctType', 'Pièces', [['', 'Tous les types'], ...Object.entries(labels)]) +
      '<label>Du<input id="ctStart" type="date"></label><label>Au<input id="ctEnd" type="date"></label></div>' +
      '<div id="ctInfo" role="status"></div><div id="ctRows"></div></section></div>';
    $('ctSearch').oninput = refresh;
    for (const id of ['ctRep', 'ctCustom', 'ctType', 'ctStart', 'ctEnd']) $(id).onchange = refresh;
    $('ctRows').onchange = (e) => {
      if (e.target.id === 'ctAll') {
        for (const box of $('ctRows').querySelectorAll('.ctPick')) box.checked = e.target.checked;
      }
      selected = new Set(
        [...$('ctRows').querySelectorAll('.ctPick:checked')].map((box) => box.value),
      );
      updateSelection();
    };
    refresh();
    $('sales').focus({ preventScroll: true });
    if (key) editor(key);
  }
  function updateSelection() {
    const boxes = $('ctRows').querySelectorAll('.ctPick');
    $('ctCount').textContent = String(selected.size);
    $('sales').querySelector('[data-act=contactMail]').disabled = !selected.size;
    if ($('ctAll')) {
      $('ctAll').checked = !!selected.size && selected.size === boxes.length;
      $('ctAll').indeterminate = !!selected.size && !$('ctAll').checked;
    }
  }
  function selection() {
    return filter(rows, $('ctSearch').value, $('ctRep').value, $('ctCustom').value);
  }
  function refresh() {
    const shown = selection();
    const out = $('ctRows'),
      info = $('ctInfo');
    const timeline = mode === 'history';
    $('ctDates').hidden = !timeline;
    $('sales').querySelector('[data-act=contactSwitch]').innerHTML = timeline
      ? icon('users') + 'Fiches clients'
      : icon('clock') + 'Historique commercial';
    $('sales').querySelector('[data-act=contactMail]').hidden = timeline;
    $('sales').querySelector('.ctPage h2').textContent = timeline
      ? 'Historique commercial'
      : 'Fiches clients';
    out.replaceChildren();
    info.textContent = shown.length + ' fiche(s) sur ' + rows.length;
    if (timeline) {
      const start = $('ctStart').value,
        end = $('ctEnd').value;
      if (start && end && start > end) {
        info.textContent = 'La fin de période précède le début.';
        return;
      }
      const events = inPeriod(
        history(shown, Sales.ops().sites, Sales.snapshot().papers, Hub.quote),
        $('ctType').value,
        start,
        end,
      );
      info.textContent =
        events.length +
        ' pièce(s) · Affectation actuelle du représentant, selon la date de chaque pièce.';
      if (events.length)
        out.innerHTML = table(
          'Historique commercial',
          ['Date', 'Pièce', 'Client', 'Représentant', 'Chantier', 'Montant HT'],
          events.map((e) => {
            const { q, rep, custom } = e.profile;
            return [
              dateText(e.date),
              link(e.act, e.ref) + note(e.label),
              esc(q.client),
              esc(rep || '—'),
              esc(q.title) + note(custom),
              monetary(e.ht),
            ];
          }),
        );
    } else if (shown.length) {
      out.innerHTML = table(
        'Fiches clients',
        [
          '<input type="checkbox" id="ctAll" aria-label="Sélectionner toutes les fiches visibles">',
          'Client et devis',
          'Chantier',
          'Représentant',
          'Facturation',
          'Livraison',
          'Fiche',
        ],
        shown.map((r) => [
          '<input type="checkbox" class="ctPick" value="' +
            esc(r.q.ref) +
            '" aria-label="' +
            esc('Sélectionner ' + r.q.client + ' · ' + r.q.ref) +
            '"' +
            (selected.has(r.q.ref) ? ' checked' : '') +
            '>',
          '<strong>' + esc(r.q.client) + '</strong>' + note(r.code) + link('hubQuote', r.q.ref),
          esc(r.q.title) + note(r.custom || r.q.site),
          esc(r.rep || '—'),
          esc(r.billing || '—'),
          esc(r.delivery || '—'),
          action(
            'contactEdit',
            Sales.supply().contacts.has(r.q.ref) ? 'Modifier' : 'Compléter',
            r.q.ref,
            'btn',
            'edit',
          ),
        ]),
      );
    }
    if (!out.children.length)
      out.innerHTML = rows.length
        ? '<p class="hubEmpty">Aucun résultat pour cette sélection.</p>'
        : '<p class="hubEmpty">Renseignez le nom du client sur un devis pour accéder à sa fiche.</p>';
    selected = new Set(shown.map((r) => r.q.ref).filter((key) => selected.has(key)));
    updateSelection();
  }
  function input(id, title, value, options = []) {
    return (
      '<label>' +
      esc(title) +
      '<input id="' +
      id +
      '" maxlength="140" value="' +
      esc(value) +
      '"' +
      (options.length ? ' list="' + id + 'List"' : '') +
      '></label>' +
      (options.length
        ? '<datalist id="' +
          id +
          'List">' +
          options.map((v) => '<option value="' + esc(v) + '"></option>').join('') +
          '</datalist>'
        : '')
    );
  }
  function editor(key) {
    const r = rows.find((item) => item.q.ref === key);
    check(r, 'Indiquez le nom du client dans le devis avant de compléter sa fiche.');
    draft = r;
    const versions = Sales.supply()
      .log.filter((e) => e.op === 'contact' && e.source === key)
      .reverse();
    const previous = versions.length
      ? '<details><summary>Historique de la fiche · ' +
        versions.length +
        '</summary>' +
        versions
          .map(
            (e) =>
              '<p><b>' +
              esc(e.ref) +
              ' · ' +
              dateText(e.date) +
              '</b>' +
              note('Facturation · ' + (e.billing || '—')) +
              note('Livraison · ' + (e.delivery || '—')) +
              note('Représentant · ' + (e.rep || '—') + ' · Chantier · ' + (e.custom || '—')) +
              '</p>',
          )
          .join('') +
        '</details>'
      : '';
    show(
      'Fiche de ' + r.q.client,
      '<div class="ctForm"><p>' +
        esc(r.q.ref + ' · ' + r.q.title) +
        '<br>' +
        esc(r.q.site) +
        '</p>' +
        input('ctBilling', 'Adresse de facturation', r.billing) +
        input('ctDelivery', 'Adresse de livraison', r.delivery) +
        '<div class="hubTools">' +
        action('contactSame', 'Copier la facturation vers la livraison', '', 'hubLink') +
        (r.q.site ? action('contactSite', 'Utiliser le lieu du devis', '', 'hubLink') : '') +
        '</div>' +
        input('ctRepName', 'Représentant', r.rep, optionsFor(rows, 'rep')) +
        input(
          'ctCustomName',
          'Référence chantier personnalisée',
          r.custom,
          optionsFor(rows, 'custom'),
        ) +
        note('Seule cette fiche sera mise à jour. Le devis et les factures resteront inchangés.') +
        previous +
        '<p role="alert" id="ctError" class="error"></p></div>',
      'contactSave',
      'Enregistrer la fiche',
    );
    $('ctBilling').focus();
  }
  function save() {
    const data = {
      billing: $('ctBilling').value.trim(),
      delivery: $('ctDelivery').value.trim(),
      rep: $('ctRepName').value.trim(),
      custom: $('ctCustomName').value.trim(),
    };
    check(docs.includes(draft.q), 'Le devis associé a changé. Rouvrez la fiche.');
    check(
      Object.keys(data).some((k) => data[k] !== draft[k]),
      'Aucune modification à enregistrer.',
    );
    Sales.postSupply({
      op: 'contact',
      ref: Supply.next('TI'),
      date: day(),
      source: draft.q.ref,
      ...data,
    });
    const old = {
      term: $('ctSearch').value,
      custom: $('ctCustom').value,
      rep: $('ctRep').value,
      selected,
    };
    directory();
    selected = old.selected;
    $('ctSearch').value = old.term;
    $('ctRep').value = old.rep;
    $('ctCustom').value = old.custom;
    refresh();
    tell('Fiche client enregistrée.');
  }

  const tags = [
    'client',
    'devis',
    'chantier',
    'facturation',
    'livraison',
    'representant',
    'reference',
    'entreprise',
    'date',
  ];
  function merge(template, recipients, today) {
    check(recipients.length, 'Sélectionnez une fiche client.');
    check(
      template.trim() && template.length <= 4000,
      'Rédigez un courrier de 4 000 caractères au maximum.',
    );
    check(
      !/[{}]/.test(template.replace(/\{[a-z]+\}/g, '')),
      'Vérifiez les accolades des champs de fusion.',
    );
    return recipients.map((r) => {
      const fields = {
        client: r.q.client,
        devis: r.q.ref,
        chantier: r.q.title,
        facturation: r.billing,
        livraison: r.delivery,
        representant: r.rep,
        reference: r.custom,
        entreprise: r.q.business,
        date: dateText(today),
      };
      // Remplacement unique. Une valeur saisie par le client reste du texte.
      return template.replace(/\{([a-z]+)\}/g, (token, key) => {
        check(tags.includes(key), 'Champ de fusion inconnu · ' + token);
        check(
          fields[key]?.trim(),
          r.q.ref + ' · Complétez le champ ' + token + ' ou retirez-le du modèle.',
        );
        return fields[key];
      });
    });
  }
  function letters() {
    return merge($('ctTemplate').value, draft, day());
  }
  function examples() {
    const out = $('ctLetters');
    try {
      const data = letters();
      out.innerHTML = data.map((s) => '<article>' + esc(s) + '</article>').join('');
      $('ctError').textContent = '';
    } catch (error) {
      out.replaceChildren();
      $('ctError').textContent = error.message;
    }
  }
  function prepare() {
    draft = selection().filter((r) => selected.has(r.q.ref));
    check(draft.length, 'Sélectionnez au moins une fiche.');
    const template =
      '{client}\n{facturation}\n\nLe {date}\n\nBonjour,\n\nNous revenons vers vous concernant le devis {devis} pour le chantier « {chantier} ».\n\nNous restons disponibles pour en discuter.\n\nCordialement,\n{entreprise}';
    show(
      'Correspondance · ' + draft.length + ' fiche(s)',
      '<div class="ctForm"><p>Vérifiez les destinataires avant de télécharger les courriers. Chaque fiche produit une page distincte. Aucun envoi.</p>' +
        '<details><summary>Destinataires sélectionnés</summary>' +
        draft.map((r) => note(r.q.client + ' · ' + r.q.ref)).join('') +
        '</details>' +
        '<div class="ctMail"><div class="ctForm"><label>Modèle de courrier<textarea id="ctTemplate" rows="12" maxlength="4000">' +
        esc(template) +
        '</textarea></label>' +
        '<div class="hubTools">' +
        tags.map((k) => action('contactTag', '{' + k + '}', k, 'hubLink')).join('') +
        '</div><p role="alert" id="ctError" class="error"></p></div>' +
        '<section class="ctPreview"><h3>Aperçu des courriers</h3><div id="ctLetters"></div></section></div></div>',
      'contactDownload',
      'Télécharger les courriers HTML',
      true,
    );
    modal.className = 'ctDialog';
    $('ctTemplate').oninput = examples;
    examples();
  }
  function download() {
    const html =
      '<!doctype html><html lang="fr"><head><meta charset="utf-8"><title>Courriers</title>' +
      '<style>article{max-width:70ch;margin:3em auto;white-space:pre-wrap;overflow-wrap:anywhere;font:16px/1.6 system-ui}article+article{break-before:page}</style></head>' +
      '<body>' +
      letters()
        .map((s) => '<article>' + esc(s) + '</article>')
        .join('') +
      '</body></html>';
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([html], { type: 'text/html;charset=utf-8' }));
    a.download = 'Courriers-' + day() + '.html';
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 10000);
  }
  function handle(k, el) {
    const key = el?.dataset.key || '';
    try {
      switch (k) {
        case 'contacts':
          directory(key);
          break;
        case 'contactSwitch':
          mode = mode === 'history' ? 'directory' : 'history';
          refresh();
          break;
        case 'contactEdit':
          editor(key);
          break;
        case 'contactSame':
          $('ctDelivery').value = $('ctBilling').value;
          break;
        case 'contactSite':
          $('ctDelivery').value = draft.q.site;
          break;
        case 'contactSave':
          save();
          break;
        case 'contactMail':
          prepare();
          break;
        case 'contactTag': {
          const target = $('ctTemplate');
          target.setRangeText('{' + key + '}', target.selectionStart, target.selectionEnd, 'end');
          target.focus();
          examples();
          break;
        }
        case 'contactDownload':
          download();
          break;
        default:
          return false;
      }
    } catch (error) {
      if ($('ctError')) $('ctError').textContent = error.message;
      else tell(error.message);
    }
    return true;
  }
  return { handle, profiles, filter, history, inPeriod, merge };
})();
