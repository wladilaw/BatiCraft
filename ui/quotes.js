'use strict';
// DEV-022 · Liste et suivi des devis : montants, état, relances et suppression d’un brouillon.
// DEV-023 · Message prêt à envoyer. Le navigateur ouvre la messagerie, il n’envoie rien lui-même.
const Quotes = (() => {
  const { check, isDate, sum } = SalesBook;
  const action = (act, label, key = '', cls = 'btn', pic = '') =>
    btn(act, label, pic, cls, 'data-key="' + esc(key) + '"');
  const shift = (date, days) => {
    const d = new Date(date + 'T00:00:00Z');
    d.setUTCDate(d.getUTCDate() + days);
    return d.toISOString().slice(0, 10);
  };
  const quoteOf = (ref) => docs.find((q) => q.ref === ref);
  const wait = 10;

  // --- Suivi conservé sur le devis tant qu’il reste modifiable
  const empty = { sent: '', last: '', count: 0, refused: '', reason: '' };
  function valid(t) {
    return (
      t === undefined ||
      (!!t && typeof t === 'object' && !Array.isArray(t) &&
        Object.keys(t).length === 5 &&
        Object.keys(empty).every((k) => Object.hasOwn(t, k)) &&
        ['sent', 'last', 'refused'].every((k) => t[k] === '' || isDate(t[k])) &&
        Number.isInteger(t.count) && t.count >= 0 && t.count <= 99 &&
        typeof t.reason === 'string' && t.reason.length <= 140)
    );
  }
  // « 30 jours », « 2 mois » ou une date écrite en toutes lettres du calendrier.
  function expiry(q) {
    const text = (q.validity || '').toLowerCase();
    const exact = /\b(\d{1,2})\/(\d{1,2})\/(\d{4})\b/.exec(text);
    if (exact) {
      const date = [exact[3], exact[2].padStart(2, '0'), exact[1].padStart(2, '0')].join('-');
      return isDate(date) ? date : '';
    }
    const m = /\b(\d{1,3})\s*(jour|semaine|mois)/.exec(text);
    if (!m || !+m[1] || !isDate(q.date)) return '';
    if (m[2] === 'mois') return +m[1] <= 24 ? SalesBook.month(q.date, +m[1]) : '';
    return shift(q.date, +m[1] * (m[2] === 'semaine' ? 7 : 1));
  }
  const states = {
    draft: ['Brouillon', ''],
    sent: ['Envoyé', 'partial'],
    remind: ['À relancer', 'late'],
    expired: ['Expiré', 'late'],
    refused: ['Refusé', ''],
    accepted: ['Accepté', 'ok'],
    fix: ['Correction en cours', 'partial'],
    billing: ['En situations', 'partial'],
    billed: ['Facturé', 'ok'],
    old: ['Remplacé', ''],
  };
  function stateOf(q, today = day()) {
    const b = Sales.snapshot(),
      chain = b.chains.get(q.ref),
      t = q.tracking || empty;
    if (b.successors.has(q.ref)) return 'old';
    if (Versions.correction(q)) return 'fix';
    if (chain?.final) return 'billed';
    if (chain?.progress) return 'billing';
    if (Sales.locked(q, false) || b.advancesOf(q.ref).length) return 'accepted';
    if (t.refused) return 'refused';
    if (!t.sent) return 'draft';
    const end = expiry(q);
    if (end && end < today) return 'expired';
    return shift(t.last, wait) <= today ? 'remind' : 'sent';
  }
  const tag = (state) => '<span class="saleTag ' + states[state][1] + '">' + states[state][0] + '</span>';
  function track(q, patch) {
    check(!Sales.locked(q), 'Ce devis est verrouillé. Son suivi ne change plus.');
    const before = q.tracking;
    q.tracking = { ...empty, ...before, ...patch };
    if (!valid(q.tracking)) {
      if (before) q.tracking = before;
      else delete q.tracking;
      throw Error('Vérifiez la date et le motif du suivi.');
    }
    if (storeDoc()) return;
    if (before) q.tracking = before;
    else delete q.tracking;
    throw Error('Suivi non enregistré. Vérifiez le stockage du navigateur.');
  }
  const contacted = (q) => {
    const t = q.tracking || empty;
    return t.sent
      ? { last: day(), count: Math.min(99, t.count + 1), refused: '', reason: '' }
      : { sent: day(), last: day(), refused: '', reason: '' };
  };

  // --- Clients déjà connus, du devis le plus récent au plus ancien
  function clients(forAutofill = false) {
    const known = new Map(), identities = new Map(), ambiguous = new Set();
    for (const q of docs.slice().sort((a, b) => b.date.localeCompare(a.date))) {
      const name = q.client.trim();
      if (!name) continue;
      // Un nom seul ne suffit pas pour réunir les coordonnées de deux dossiers.
      const identity = identities.get(name) || {};
      const values = {
        issuer: q.business?.trim(), seller: q.france?.sellerId, buyer: q.france?.buyerId,
        type: q.france?.kind, email: q.clientEmail?.trim().toLowerCase(),
        phone: q.clientPhone?.replace(/[ .-]/g, ''), address: q.france?.buyerAddress,
        ...(forAutofill ? {postal: q.clientAddress || q.france?.buyerAddress, site: q.site} : {}),
      };
      for (const [key, value] of Object.entries(values)) {
        if (!value) continue;
        if (identity[key] && identity[key] !== value) ambiguous.add(name);
        identity[key] = value;
      }
      identities.set(name, identity);
      const row = known.get(name) || { address: '', email: '', phone: '', site: '' };
      row.address ||= q.clientAddress || q.france?.buyerAddress || '';
      row.email ||= q.clientEmail || '';
      row.phone ||= q.clientPhone || '';
      row.site ||= q.site || '';
      known.set(name, row);
    }
    for (const name of ambiguous) known.delete(name);
    return known;
  }
  // Choisir un client connu complète les champs encore vides, sans rien écraser.
  function assist(ids) {
    const name = $(ids.client);
    if (!name || name.list) return;
    const known = clients(true);
    const list = document.createElement('datalist');
    list.id = ids.client + '-known';
    list.innerHTML = [...known].map(([n, c]) => '<option value="' + esc(n) + '">' + esc(c.address || c.site) + '</option>').join('');
    name.after(list);
    name.setAttribute('list', list.id);
    name.setAttribute('autocomplete', 'off');
    const automatic = new Map();
    name.addEventListener('change', () => {
      // Si le nom est corrigé, retirer uniquement les valeurs encore
      // identiques à celles que nous venons de proposer pour ce contact.
      for (const [field, value] of automatic) if (field.value === value) field.value = '';
      automatic.clear();
      const c = known.get(name.value.trim());
      if (!c) return;
      const fields = ['address', 'email', 'phone', 'site'].filter(k => ids[k] && $(ids[k]));
      if (fields.some(k => c[k] && $(ids[k]).value.trim() && $(ids[k]).value.trim() !== c[k])) return;
      for (const key of fields) {
        const field = $(ids[key]);
        if (field.value.trim() || !c[key]) continue;
        field.value = c[key];
        automatic.set(field,c[key]);
      }
    });
  }

  // --- Liste
  let filterState = '', filterClient = '';
  function listState(q, today = day()) {
    const raw = stateOf(q, today);
    const follow = typeof FollowUp === 'undefined' ? null : FollowUp.quoteState(q, Sales.snapshot(), Sales.supply(), today);
    let key = raw, state = states[raw][0];
    if (follow && !['old', 'fix', 'billed', 'billing', 'accepted'].includes(raw)) {
      if (follow.group === 'declined') key = 'refused';
      else if (follow.group === 'waiting' && (raw === 'draft' || (!follow.ready && raw === 'remind'))) key = 'sent';
      else if (follow.group === 'ongoing') key = 'billing';
      else if (follow.group === 'accepted') key = 'accepted';
      state = key === 'sent' && follow.group === 'waiting' ? follow.state : states[key][0];
    }
    const next = ['draft', 'sent', 'remind', 'expired'].includes(key) ? follow?.next || '' : '';
    return { key, state, next, ready: !!next && follow.ready, sent: q.tracking?.sent ||
      follow?.rows.find(e => e.data.action === 'sent')?.date || '' };
  }
  const needsReminder = ({ ready, sent, key }) => (ready && !!sent) || key === 'expired';
  function rowsFor(view) {
    const search = $('filterDoc').value, from = $('qFrom').value, until = $('qUntil').value, sort = $('qSort').value;
    const amounts = new Map();
    const value = (q) => {
      if (!amounts.has(q)) amounts.set(q, Hub.quote(q));
      return amounts.get(q);
    };
    const info = new Map(docs.filter(q => !q.direct).map(q => [q, listState(q)]));
    const groups = { waiting: ['sent', 'remind', 'expired'], ongoing: ['billing', 'fix'] };
    // Conserver les indices de docs pour ouvrir le bon devis, même après une facture directe.
    const found = Workspaces.filter(docs, view, search, q => info.get(q)?.state || '', value)
      .filter(row => !row.d.direct)
      .map(row => ({ ...row, ...info.get(row.d) }))
      .filter(r => (!filterClient || r.d.client === filterClient) && (!from || r.d.date >= from) &&
        (!until || r.d.date <= until) && (!filterState ||
          (filterState === 'ready' ? r.ready : filterState === 'remind' ?
            needsReminder(r) : (groups[filterState] || [filterState]).includes(r.key))))
      .map(row => ({ ...row, price: value(row.d) }));
    if (sort === 'ttc') found.sort((a,b) => Number((b.price?.ttc ?? -1n) - (a.price?.ttc ?? -1n)));
    if (sort === 'date') found.sort((a,b) => b.d.date.localeCompare(a.d.date));
    if (sort === 'reminder') found.sort((a,b) => (a.next || 'z').localeCompare(b.next || 'z'));
    return found;
  }
  function directory(preset) {
    if (preset !== undefined) filterState = preset;
    const view = Workspaces.view();
    closePanel();
    Sales.openArea('documents', 'Devis clients');
    const names = [...new Set(docs.filter((q) => !q.direct).map((q) => q.client).filter(Boolean))].sort((a, b) => a.localeCompare(b, 'fr'));
    if (!names.includes(filterClient)) filterClient = '';
    const select = (id, label, pairs, current) =>
      '<label>' + label + '<select id="' + id + '">' +
      pairs.map(([v, t]) => '<option value="' + esc(v) + '"' + (v === current ? ' selected' : '') + '>' + esc(t) + '</option>').join('') +
      '</select></label>';
    $('sales').innerHTML =
      '<div class="saleTools"><h2>Devis clients</h2><div class="spacer"></div>' +
      btn('markets', 'Marchés multi-devis', 'layers', 'btn') +
      btn('viewEdit', 'Ma vue · ' + view.profile, 'menu', 'btn') +
      btn('quotesCsv', 'CSV', 'download', 'btn', 'id="qCSV" title="Exporter les devis filtrés au format CSV"') +
      btn('new', 'Nouveau devis', 'plus', 'btn primary') + '</div>' +
      '<div class="filterBar quoteFilters"><label>Recherche<input type="search" id="filterDoc" maxlength="140" placeholder="Numéro, chantier ou client" value="' +
      esc(view.query) + '"></label>' +
      select('quoteState', 'État', [
        ['', 'Tous les devis'], ['draft', 'Brouillons'], ['waiting', 'En attente de réponse'], ['remind', 'À relancer'],
        ['ready', 'Rappels à traiter'], ['ongoing', 'En cours'], ['accepted', 'Acceptés'], ['refused', 'Refusés'], ['billed', 'Facturés'], ['old', 'Remplacés'],
      ], filterState) +
      select('quoteClient', 'Client', [['', 'Tous les clients'], ...names.map((n) => [n, n])], filterClient) +
      '<label>Du<input type="date" id="qFrom"></label><label>Au<input type="date" id="qUntil"></label>' +
      select('qSort', 'Trier par', [['profile','Tri du profil'],['ttc','TTC décroissant'],['date','Plus récents'],['reminder','Prochain rappel']], 'profile') +
      '</div><div class="saleList" id="results"></div><div class="footTotal" id="quoteTotals"></div>';
    const draw = () => {
      filterState = $('quoteState').value;
      filterClient = $('quoteClient').value;
      const from = $('qFrom').value, until = $('qUntil').value;
      const invalid = from && until && from > until;
      const found = invalid ? [] : rowsFor(view);
      $('qCSV').disabled = !found.length;
      const cell = (r, k) => {
        if (k === 'ref') return btn('switch', r.d.ref, '', 'saleLink', 'data-idx="' + r.i + '"') +
          (r.next ? '<small class="fuHint '+(r.ready?'fuDue':'')+'">Rappel '+dateText(r.next)+'</small>' : '');
        if (k === 'date') return dateText(r.d.date);
        if (k === 'state') return '<span class="saleTag '+states[r.key][1]+'">'+esc(r.state)+'</span>';
        if (k === 'ht' || k === 'ttc') return r.price ? monetary(r.price[k]) : '<span class="error">À compléter</span>';
        return esc(r.d[k]);
      };
      $('results').innerHTML = found.length
        ? grid(
            [...view.columns.map((k) => Workspaces.columns[k]), ''],
            found.map((r) => [
              ...view.columns.map((k) => cell(r, k)),
              '<span class="quoteActions">' +
                (['billed', 'billing', 'accepted', 'fix'].includes(r.key)
                  ? action('transferIndex', r.key === 'billed' ? 'Voir la facture' : 'Facturer', r.i, 'saleLink')
                  : ['old', 'refused'].includes(r.key) ? '' : action('quoteMail', r.sent && r.ready ? 'Relancer' : 'Envoyer', r.d.ref, 'saleLink')) +
                (['draft','sent','remind','expired'].includes(r.key)
                  ? action('transferIndex','Transférer',r.i,'saleLink') : '') +
                action('quoteFollow', 'Suivi', r.d.ref, 'saleLink') +
                action('followQuote', 'Échanges', r.d.ref, 'saleLink') +
                action('reviseQuote', 'Nouvel indice', r.d.ref, 'saleLink') +
                (!r.d.direct && r.d.groups.some(g => g.option || g.rows.some(x => x.option || x.variants?.length))
                  ? action('clientChoices', 'Choix du client', r.d.ref, 'saleLink') : '') +
                action('compareQuote', 'Comparer', r.d.ref, 'saleLink') + '</span>',
            ]),
          )
        : '<p class="empty">' + (invalid ? 'La date de début dépasse la date de fin.' : docs.length ? 'Aucun devis ne correspond à ce filtre.' : 'Créez votre premier devis.') + '</p>';
      const live = found.filter((r) => r.price && r.key !== 'old');
      const total = (keys) => sum(live.filter((r) => !keys || keys.includes(r.key)), (r) => r.price.ttc);
      const box = (label, n) => '<span>' + label + ' <b>' + monetary(n) + '</b></span>';
      $('quoteTotals').innerHTML =
        '<small>' + found.length + ' devis</small><div class="spacer"></div>' +
        box('En attente de réponse', total(['sent', 'remind', 'expired'])) +
        box('Acceptés à facturer', total(['accepted', 'billing'])) + box('Total TTC affiché', total());
    };
    for (const id of ['filterDoc','quoteState','quoteClient','qFrom','qUntil','qSort']) $(id).oninput = draw;
    draw();
    $('filterDoc').focus({ preventScroll: true });
  }

  // Rappel sur le tableau de bord : devis restés sans réponse et factures à valider.
  function reminder() {
    const book = Sales.snapshot();
    const wake = docs.filter(q => !q.direct && needsReminder(listState(q)));
    const drafts = docs.filter(q => q.direct && !book.chains.has(q.ref) && !book.successors.has(q.ref));
    const strip = (act, pic, label, list) =>
      list.length
        ? '<button data-act="' + act + '">' + icon(pic) + '<span>' + list.length + ' ' + label + '</span><strong>' +
          monetary(sum(list, (q) => Hub.quote(q)?.ttc ?? 0n)) + ' TTC</strong>' + icon('right') + '</button>'
        : '';
    const html =
      strip('quotesLate', 'clock', 'devis à relancer', wake) +
      strip('invoicesDraft', 'file', drafts.length > 1 ? 'factures à valider' : 'facture à valider', drafts);
    return html && '<div class="supDash quoteDash" aria-label="Devis et factures à suivre">' + html + '</div>';
  }

  // --- Suivi d’un devis
  function follow(ref) {
    const q = quoteOf(ref);
    if (!q) return;
    const state = listState(q);
    const key = state.key,
      t = q.tracking || empty,
      v = Hub.quote(q),
      end = expiry(q),
      b = Sales.snapshot(),
      open = !Sales.locked(q) && key !== 'old' && (key !== 'refused' || !!t.refused);
    const step = (label, date) => (date ? '<li><b>' + label + '</b> ' + date + '</li>' : '');
    show(
      'Suivi du devis ' + ref,
      '<p class="quoteHead"><span>' + esc(q.client || 'Client à renseigner') + ' · ' + esc(q.title) + '</span>' + tag(key) + '</p>' +
        '<ul class="quoteSteps">' +
        step('Établi le', dateText(q.date)) +
        step('Montant TTC', v ? monetary(v.ttc) : 'à compléter') +
        step('Envoyé le', state.sent && dateText(state.sent)) +
        step('Relancé', t.count && t.count + ' fois, la dernière le ' + dateText(t.last)) +
        step('Valable jusqu’au', end && dateText(end)) +
        step('Prochain rappel', state.next && dateText(state.next)) +
        step('Refusé le', t.refused && dateText(t.refused) + (t.reason ? ' · ' + esc(t.reason) : '')) +
        step('Remplacé par', b.successors.has(ref) && esc(b.successors.get(ref))) +
        '</ul><div class="hubSetup">' +
        (!['refused', 'old'].includes(key) ? action('quoteMail', state.sent && state.ready ? 'Préparer une relance' : 'Préparer l’e-mail', ref, 'btn primary', 'upload') : '') +
        (['sent', 'remind', 'accepted'].includes(key) && !b.chains.get(ref)?.final && Texts.nextDeposit(q)
          ? action('depositMail', 'Demander l’acompte', ref, 'btn', 'wallet') : '') +
        (open && !state.sent ? action('quoteSent', 'Déjà remis au client', ref) : '') +
        (open || (!Sales.locked(q, false) && Sales.marketOf?.(ref)) ?
          action('agreement', 'Accepté par le client', ref, 'btn', 'ok') : '') +
        (open && !t.refused ? action('quoteRefuse', 'Refusé', ref) : '') +
        (open && t.refused ? action('quoteReopen', 'Rouvrir', ref) : '') +
        (Sales.marketOf?.(ref) ? action('markets', 'Ouvrir le marché', ref) : '') +
        action('followQuote', 'Échanges', ref) +
        action('quoteCopy', 'Dupliquer', ref, 'btn', 'file') +
        (open && !b.versions.has(ref) && !q.corrects && !Sales.supply().touches?.has('quote:' + ref) ? action('quoteDelete', 'Supprimer', ref, 'btn danger') : '') +
        '</div><p id="followError" class="error" role="alert"></p>',
    );
  }
  function refuse(ref) {
    show('Devis refusé · ' + ref,
      '<div class="fields">' + field('refusal', 'Motif, si le client l’a donné', '', 'text', true, 'placeholder="Ex. Trop cher, autre artisan retenu"') +
        '</div><p id="followError" class="error" role="alert"></p>', 'quoteRefused', 'Enregistrer');
    modal.dataset.key = ref;
  }
  function askDelete(ref) {
    show('Supprimer le devis ' + ref + ' ?',
      '<p>Ce brouillon sera retiré du dossier. Cette action est définitive. Exportez d’abord le dossier si vous voulez en garder une trace.</p>' +
        '<p id="followError" class="error" role="alert"></p>', 'quoteDeleted', 'Supprimer définitivement');
    modal.dataset.key = ref;
  }
  function remove(ref) {
    const q = quoteOf(ref),
      supply = Sales.supply(),
      was = { docs, doc };
    check(q && !Sales.locked(q), 'Ce devis porte une pièce, un accord ou un chantier. Il ne se supprime pas.');
    check(!supply.touches?.has('quote:' + ref), 'Les échanges de ce devis doivent être conservés.');
    check(
      !supply.sources.has(ref) && !supply.advanceRefs?.has(ref),
      'Une fiche client, un achat ou un acompte préparé cite ce devis. Retirez ce lien avant de le supprimer.',
    );
    docs = docs.filter((d) => d !== q);
    if (!docs.length) docs = [{ ...blank(), ref, business: q.business }];
    if (doc === q) doc = docs[0];
    try {
      Sales.record([], true);
    } catch (error) {
      ({ docs, doc } = was);
      storeDoc();
      throw Error(/version/i.test(error.message) ? 'Ce devis est la version d’un autre. Il garde la trace de l’acompte repris.' : error.message);
    }
  }

  // --- Messages
  const sign = (q) => {
    const p = q.letterhead || {};
    return ['Cordialement,', p.contact, q.business, p.phone].filter(Boolean).join('\n');
  };
  function quoteMessage(q) {
    const v = Hub.quote(q),
      end = expiry(q),
      again = !!q.tracking?.sent;
    const what = 'devis ' + q.ref + (q.title ? ' pour « ' + q.title + ' »' : '');
    return {
      to: q.clientEmail || '',
      subject: (again ? 'Relance · ' : '') + 'Devis ' + q.ref + (q.title ? ' · ' + q.title : ''),
      body: again
        ? 'Bonjour,\n\nJe reviens vers vous au sujet du ' + what + (v ? ', d’un montant de ' + monetary(v.ttc) + ' TTC' : '') +
          ', transmis le ' + dateText(q.tracking.sent) + '.\n\nAvez-vous des questions ou un point à ajuster ? ' +
          (end ? 'Il reste valable jusqu’au ' + dateText(end) + '.' : 'Je reste à votre disposition.') + '\n\n' + sign(q)
        : 'Bonjour,\n\nVous trouverez en pièce jointe le ' + what + (v ? ', d’un montant de ' + monetary(v.ttc) + ' TTC' : '') + '.' +
          (end ? '\nIl est valable jusqu’au ' + dateText(end) + '.' : '') +
          '\n\nPour donner votre accord, renvoyez-le daté et signé avec la mention « Bon pour accord ».\n\n' + sign(q),
    };
  }
  function invoiceMessage(inv, today = day(), follow = null) {
    check(!inv.canceled && !inv.voided, 'Cette pièce est annulée.');
    const q = inv.quote,
      open = inv.dues.filter((d) => d.balance > 0n && !d.pending).sort((a,b) => a.date.localeCompare(b.date)),
      late = open.filter((d) => d.date < today),
      sent = inv.sent?.length || follow?.rows?.some(e => ['sent', 'remind'].includes(e.data.action)),
      again = late.length && sent && (!follow || follow.ready);
    const amount = sum(again ? late : open, (d) => d.balance);
    const deadline = open.length > 1 ? ' selon l’échéancier joint' : open.length ? ' avant le ' + dateText(open[0].date) : '';
    const bank = q.letterhead?.bank && amount ? '\n\nRèglement par virement : ' + q.letterhead.bank : '';
    const name = (inv.kind === 'credit' ? 'l’avoir ' : inv.kind === 'deposit' ? 'la facture d’acompte ' : 'la facture ') + inv.ref;
    return {
      to: q.clientEmail || '',
      subject: (again ? 'Relance · Facture ' : inv.kind === 'credit' ? 'Avoir ' : 'Facture ') + inv.ref + (q.title ? ' · ' + q.title : ''),
      body: again
        ? 'Bonjour,\n\nSauf erreur de notre part, ' + name + ' du ' + dateText(inv.date) + ' n’est pas encore réglée. Il reste ' +
          monetary(amount) + ' à payer, échéance du ' + dateText(open[0].date) +
          '.\n\nMerci de procéder au règlement, ou de me prévenir si un point vous bloque. Si votre paiement est parti entre-temps, ne tenez pas compte de ce message.' +
          bank + '\n\n' + sign(q)
        : 'Bonjour,\n\nVous trouverez en pièce jointe ' + name + ' du ' + dateText(inv.date) +
          (q.title ? ', chantier « ' + q.title + ' »' : '') + ', d’un montant de ' + monetary(inv.gross) + ' TTC.' +
          (amount ? '\nIl reste ' + monetary(amount) + ' à régler' + deadline + '.' : '') + bank + '\n\n' + sign(q),
    };
  }
  function depositMessage(q) {
    const next = Texts.nextDeposit(q);
    check(next, 'Créez d’abord un échéancier de règlement sur ce devis.');
    const bank = q.letterhead?.bank;
    return {
      to: q.clientEmail || '',
      subject: 'Acompte à verser · Devis ' + q.ref + (q.title ? ' · ' + q.title : ''),
      body: 'Bonjour,\n\nMerci pour votre accord sur le devis ' + q.ref + '. Pour réserver votre chantier, il reste à régler l’acompte prévu (' +
        next.label.toLocaleLowerCase('fr') + ') de ' + monetary(next.amount) + ' TTC. La demande est en pièce jointe.' +
        (bank ? '\n\nRèglement par virement : ' + bank + '\nRéférence à indiquer : ' + q.ref : '') +
        '\n\nVous recevrez une facture d’acompte dès réception.\n\n' + sign(q),
    };
  }
  function csv(name, content) {
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([content], { type: 'text/csv;charset=utf-8' }));
    a.download = name + '-' + day() + '.csv';
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 30000);
  }
  const invoiceLines = () => [
    ['Pièce', 'Type', 'Date', 'Devis', 'Client', 'Chantier', 'HT', 'TVA', 'TTC', 'Acompte déduit', 'Réglé', 'Reste dû'],
    ...[...Sales.snapshot().papers.values()].map((p) => {
      const s = ['credit', 'reversal'].includes(p.kind) ? -1n : 1n;
      return [p.ref, p.label, dateText(p.date), p.quote.direct ? '' : p.quote.ref, p.quote.client, p.quote.title, s * p.ht, s * p.vat,
        s * p.gross, p.deposit, p.kind === 'credit' ? 0n : p.paid, p.kind === 'credit' ? 0n : p.balance];
    }),
  ];
  let mailing;
  function compose(kind, ref) {
    const paper = kind === 'invoice' && Sales.snapshot().papers.get(ref),
      q = kind === 'invoice' ? paper?.quote : quoteOf(ref);
    check(q && (paper || !q.direct), 'Pièce introuvable.');
    const state = !paper && listState(q);
    if (!paper) {
      check(Hub.quote(q), 'Complétez les prix de ce devis avant de l’envoyer.');
      check(!['old', 'refused'].includes(state.key), 'Rouvrez le suivi ou choisissez le devis en cours.');
    }
    const m = paper ? invoiceMessage(paper, day(), FollowUp.invoiceState(paper)) :
      kind === 'deposit' ? depositMessage(q) :
      quoteMessage({ ...q, tracking: state.sent && state.ready ? { sent: state.sent } : undefined });
    mailing = { kind, ref };
    show(
      paper ? 'Envoyer ' + ref : kind === 'deposit' ? 'Demander l’acompte du devis ' + ref : 'Envoyer le devis ' + ref,
      '<div class="mailForm">' + field('mailTo', 'E-mail du client', m.to, 'email', true) + field('mailSubject', 'Objet', m.subject, 'text', true) +
        '<label>Message<textarea id="mailBody" rows="12" maxlength="1500">' + esc(m.body) + '</textarea></label></div>' +
        '<ol class="mailSteps"><li>' + action('mailPdf', 'Enregistrer le PDF', '', 'btn', 'print') + '</li><li>' +
        action('mailOpen', 'Ouvrir ma messagerie', '', 'btn', 'upload') + '<small>Joignez-y le PDF que vous venez d’enregistrer.</small></li><li>' +
        (kind === 'deposit' ? action('close', 'Terminer', '', 'btn primary', 'ok') : action('mailDone', 'Noter l’envoi', '', 'btn primary', 'ok')) + '</li></ol><p id="followError" class="error" role="alert"></p>',
    );
    modal.classList.add('mailModal');
  }
  function openMail() {
    const to = $('f-mailTo').value.trim();
    check(!to || /^[^@\s,;?&]+@[^@\s,;?&]+\.[^@\s,;?&]+$/.test(to), 'Vérifiez l’adresse e-mail.');
    const a = document.createElement('a');
    a.href = 'mailto:' + encodeURIComponent(to).replace('%40', '@') + '?subject=' + encodeURIComponent($('f-mailSubject').value) +
      '&body=' + encodeURIComponent($('mailBody').value.replace(/\n/g, '\r\n'));
    a.click();
  }
  function done() {
    const { kind, ref } = mailing,
      to = $('f-mailTo').value.trim();
    if (kind === 'invoice') {
      const inv = Sales.snapshot().papers.get(ref);
      const last = inv.sent?.at(-1)?.date || inv.date;
      Sales.record([{ op: 'dispatch', ref: Sales.next('EN'), date: last > day() ? last : day(), source: ref, to }]);
      Sales.detail(ref);
      tell('Envoi de ' + ref + ' noté.');
      return;
    }
    const q = quoteOf(ref);
    if (!Sales.locked(q)) {
      check(to.length <= 140 && validMail(to), 'Vérifiez l’adresse e-mail du client.');
      const previous = q.clientEmail;
      if (to) q.clientEmail = to;
      try {
        track(q, contacted(q));
      } catch (error) {
        if (previous === undefined) delete q.clientEmail;
        else q.clientEmail = previous;
        throw error;
      }
    }
    closePanel();
    back();
    tell('Envoi du devis ' + ref + ' noté.');
  }
  // Après une action, revenir à la liste si elle était ouverte, sinon au devis.
  const back = () => (Sales.onscreen() === 'documents' ? directory() : render());

  function handle(k, el) {
    const key = el?.dataset?.key || doc.ref;
    try {
      switch (k) {
        case 'documents':
        case 'favoriteQuotes':
          filterState = filterClient = '';
          directory();
          break;
        case 'quotesLate':
          filterClient = '';
          directory('remind');
          break;
        case 'invoicesDraft':
          Sales.directory('invoices', 'draft');
          break;
        case 'quoteFollow':
          follow(key);
          break;
        case 'quoteMail':
          compose('quote', key);
          break;
        case 'depositMail':
          compose('deposit', key);
          break;
        case 'quotesCsv':
          csv('BatiCraft-devis', Workspaces.quotesCSV(rowsFor(Workspaces.view())));
          break;
        case 'invoicesCsv':
          csv('BatiCraft-factures', CabPack.csv(invoiceLines()));
          break;
        case 'invoiceMail':
          compose('invoice', key);
          break;
        case 'mailPdf':
          printOne(mailing);
          break;
        case 'mailOpen':
          openMail();
          break;
        case 'mailDone':
          done();
          break;
        case 'quoteSent': {
          const q = quoteOf(key);
          track(q, contacted(q));
          closePanel();
          back();
          break;
        }
        case 'quoteRefuse':
          refuse(key);
          break;
        case 'quoteRefused':
          track(quoteOf(modal.dataset.key), { refused: day(), reason: $('f-refusal').value.trim() });
          closePanel();
          back();
          break;
        case 'quoteReopen':
          track(quoteOf(key), { refused: '', reason: '' });
          closePanel();
          back();
          break;
        case 'invoiceCopy': {
          // Même contenu pour un autre client ou une autre date : une nouvelle facture à valider.
          const copy = France.copy(Sales.snapshot().papers.get(key).quote, nextRef('BF'), day());
          delete copy.schedule;
          useDoc({ ...copy, direct: true });
          tell('Facture dupliquée. Vérifiez le client et les lignes, puis validez.');
          break;
        }
        case 'quoteCopy':
          useDoc(France.copy(quoteOf(key), nextRef(), day()));
          break;
        case 'quoteDelete':
          askDelete(key);
          break;
        case 'quoteDeleted': {
          const ref = modal.dataset.key,
            listed = Sales.onscreen() === 'documents';
          remove(ref);
          if (listed) directory();
          else useDoc(doc);
          tell('Devis ' + ref + ' supprimé.');
          break;
        }
        default:
          return false;
      }
    } catch (error) {
      if ($('followError')) $('followError').textContent = error.message;
      else tell(error.message);
    }
    return true;
  }
  // Le dialogue reste ouvert : on enregistre le PDF, puis on ouvre la messagerie.
  function printOne({ kind, ref }) {
    pendingPrint = () =>
      kind === 'invoice' ? invoiceSheet(Sales.snapshot().papers.get(ref)) : kind === 'deposit' ? Texts.requestSheet(quoteOf(ref)) : sheetOf(quoteOf(ref));
    window.print();
    pendingPrint = null;
  }
  return { valid, expiry, stateOf, listState, states, directory, reminder, handle, assist, clients, quoteMessage, invoiceMessage };
})();
