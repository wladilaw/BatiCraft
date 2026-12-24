'use strict';
// DEV-011 / REG-004. Un contact n’est ni un accord, ni une vente, ni un encaissement.
const FollowUp = (() => {
  const { check, sum, isDate } = SalesBook;
  const actions = {
    note: 'Note interne',
    sent: 'Envoi effectué',
    call: 'Appel',
    remind: 'Relance effectuée',
    waiting: 'En discussion',
    decline: 'Devis refusé',
    reopen: 'Rouvrir le suivi',
    promise: 'Promesse de paiement',
    pause: 'Suspendre les relances',
    resume: 'Reprendre les relances',
  };
  const shared = ['note', 'sent', 'call', 'remind'];
  const choices = {
    quote: [...shared, 'waiting', 'decline', 'reopen'],
    invoice: [...shared, 'promise', 'pause', 'resume'],
  };
  const channels = ['E-mail', 'Téléphone', 'Courrier', 'Signature en ligne', 'Sur place', 'Interne'];
  const key = (kind, ref) => kind + ':' + ref;
  const history = (kind, ref, supply = Sales.supply()) => supply.touches?.get(key(kind, ref)) || [];
  const label = (kind) => (kind === 'quote' ? 'Devis' : 'Facture');
  const paused = (rows) =>
    rows.findLast((r) => ['pause', 'resume'].includes(r.data.action))?.data.action === 'pause';
  const declined = (rows) =>
    rows.findLast((r) => ['decline', 'reopen'].includes(r.data.action))?.data.action === 'decline';
  function apply(map, e, quotes, book) {
    const x = e.data;
    check(
      x &&
        typeof x === 'object' &&
        !Array.isArray(x) &&
        Object.keys(x).sort().join(',') === 'action,channel,kind,next,note,source' &&
        typeof x.kind === 'string' &&
        Object.hasOwn(choices, x.kind) &&
        choices[x.kind].includes(x.action) &&
        typeof x.source === 'string' &&
        channels.includes(x.channel) &&
        typeof x.note === 'string' &&
        x.note.length <= 600 &&
        x.note === x.note.trim() &&
        !/[\x00-\x08\x0b-\x1f\x7f]/.test(x.note),
      'Contact client invalide.',
    );
    const src = x.kind === 'quote' ? quotes.get(x.source) : book?.papers.get(x.source);
    check(src && src.date <= e.date && isDate(e.date), 'Vérifiez la pièce et la date du contact.');
    check(
      x.next === '' || (isDate(x.next) && x.next >= e.date),
      'Le prochain contact doit suivre la date saisie.',
    );
    check(
      x.note || !['note', 'pause', 'decline'].includes(x.action),
      'Précisez le motif dans la note interne.',
    );
    check(x.action !== 'promise' || x.next, 'Indiquez la date de paiement annoncée.');
    const id = key(x.kind, x.source);
    const rows = map.get(id) || [];
    check(
      !rows.length || e.date >= rows.at(-1).date,
      'Ce contact est antérieur au dernier échange enregistré.',
    );
    const stop = x.kind === 'quote' ? 'decline' : 'pause',
      resume = x.kind === 'quote' ? 'reopen' : 'resume';
    const suspended = x.kind === 'quote' ? declined(rows) : paused(rows);
    check(!suspended || x.action === resume || x.action === 'note', 'Rouvrez d’abord le suivi.');
    check(suspended || x.action !== resume, 'Le suivi est déjà actif.');
    check(!x.next || !(x.action === stop || (suspended && x.action === 'note')), 'Le suivi est suspendu.');
    rows.push(e);
    map.set(id, rows);
  }
  function quoteState(q, book = Sales.snapshot(), supply = Sales.supply(), today = day()) {
    const c = book.chains.get(q.ref),
      rows = history('quote', q.ref, supply),
      last = rows.at(-1);
    const recent = rows.findLast((e) => e.data.action !== 'note')?.data.action;
    let state = 'Brouillon',
      group = 'draft';
    const correction = q.corrects && book.papers.get(q.corrects.invoice);
    const tracked = q.tracking?.last || q.tracking?.sent || '';
    if (book.successors?.has(q.ref)) {
      state = 'Remplacé';
      group = 'old';
    } else if (correction && !correction.canceled) {
      state = 'Correction en cours';
      group = 'ongoing';
    } else if (c?.final) {
      state = 'Facturé';
      group = 'billed';
    } else if (c?.progress) {
      state = 'Situation ' + String(c.progress / 100).replace('.', ',') + ' %';
      group = 'ongoing';
    } else if (book.advancesOf?.(q.ref).length || c?.advances.some((a) => !a.voided)) {
      state = 'Acompte reçu';
      group = 'ongoing';
    } else if (supply.approvals.has(q.ref)) {
      state = 'Accepté';
      group = 'accepted';
    } else if (supply.deliveries?.sources.has(q.ref)) {
      state = 'En commande';
      group = 'ongoing';
    } else if (typeof Sales !== 'undefined' && Sales.snapshot() === book && Sales.locked(q, false)) {
      state = 'Chantier ouvert';
      group = 'ongoing';
    } else if (q.tracking?.refused || declined(rows)) {
      state = 'Refusé';
      group = 'declined';
    } else if (tracked && (!last || tracked > last.date || !recent)) {
      state = q.tracking.count ? 'Relancé' : 'Envoyé';
      group = 'waiting';
    } else if (recent && recent !== 'reopen') {
      state = recent === 'sent' ? 'Envoyé' : recent === 'remind' ? 'Relancé' : 'En discussion';
      group = 'waiting';
    }
    const active = ['draft', 'waiting'].includes(group);
    // Une date choisie dans Échanges prime sur le rappel automatique du dernier envoi.
    const suggested = tracked && (!last || tracked > last.date) ? addDays(tracked, 10) : '';
    const next = active ? suggested || last?.data.next || '' : '';
    return { state, group, active, next, ready: !!next && next <= today, rows };
  }
  // REG-004 / REG-010. Les trois parcours (courrier individuel, échéancier et
  // relevé groupé) appliquent le même calendrier, y compris après une note.
  function invoicePlan(inv, rows, today) {
    const last = rows.findLast((e) => e.data.action !== 'note' || e.data.next);
    const decision = rows.findLast((e) => ['promise', 'resume'].includes(e.data.action));
    const promise = decision?.data.action === 'promise' && decision.data.next >= today
      ? decision.data.next : '';
    const mailed = rows.findLast((e) => ['sent', 'remind'].includes(e.data.action));
    // Un envoi confirmé dans la messagerie est aussi un contact, même si
    // aucune relance n'a été saisie dans la fiche de suivi.
    const contacted = mailed?.date >= today || inv.sent?.at(-1)?.date >= today;
    let next = last?.data.next || '';
    if (promise > next) next = promise;
    const deferred = contacted || !!promise || inv.date > today || rows.at(-1)?.date > today;
    return { next, promise, deferred };
  }
  function invoiceState(inv, book = Sales.snapshot(), supply = Sales.supply(), today = day(), creditParties) {
    const open = !inv.canceled && !inv.voided && !inv.replacedBy &&
      ['invoice', 'progress'].includes(inv.kind) && inv.balance > 0n;
    const rows = history('invoice', inv.ref, supply);
    const overdue = !open ? [] : inv.dues.filter((d) => d.balance > 0n && !d.pending && d.date < today);
    const amount = sum(overdue, (d) => d.balance);
    const credit =
      open &&
      (creditParties
        ? creditParties.has(inv.party)
        : [...book.papers.values()].some(
            (p) => p.kind === 'credit' && p.party === inv.party && p.balance > 0n,
          ));
    const hold = open && paused(rows);
    const active = open && !hold && !credit;
    const plan = invoicePlan(inv, rows, today);
    const next = open && !hold ? plan.next : '';
    const ready = active && !plan.deferred && (next ? next <= today : amount > 0n);
    const state = inv.canceled ? 'Annulée' : !open
      ? inv.kind === 'credit'
        ? 'Avoir'
        : inv.kind === 'reversal'
          ? 'Annulation'
          : inv.voided
            ? 'Annulé'
            : 'Soldé'
      : hold
        ? 'Suspendu'
        : credit
          ? 'Avoir à vérifier'
          : amount
            ? 'En retard'
            : 'À échoir';
    return { active, open, rows, ready, hold, credit, amount, overdue, next, state,
      promise: open ? plan.promise : '' };
  }
  function hint(kind, ref) {
    const rows = history(kind, ref);
    if (!rows.length) return '';
    let next = rows.at(-1).data.next;
    if (kind === 'invoice') {
      const inv = Sales.snapshot().papers.get(ref);
      if (!inv?.balance || inv.canceled) return '';
      if (paused(rows)) return '<small class="fuHint">Relances suspendues</small>';
      const plan = invoicePlan(inv, rows, day());
      if (plan.promise) return '<small class="fuHint">Paiement annoncé le ' + dateText(plan.promise) + '</small>';
      next = plan.next;
    }
    return next ? '<small class="fuHint">Rappel le ' + dateText(next) + '</small>' : '';
  }
  function draft(q, inv, s, mode) {
    check(!inv?.canceled && !inv?.voided && s.group !== 'old', 'Cette pièce est annulée ou remplacée.');
    const ref = inv?.ref || q.ref;
    const name = inv ? inv.label : 'Devis';
    const greeting = 'Bonjour,\n\n',
      signature = '\n\nCordialement,\n' + q.business;
    const job = q.title + ' · ' + (q.site || q.client);
    if (mode === 'remind' && inv) {
      check(s.ready && s.amount > 0n, 'Aucun retard à relancer.');
      const dues = s.overdue
        .map((d) => '• Échéance du ' + dateText(d.date) + ' — ' + monetary(d.balance))
        .join('\n');
      return (
        'Objet : Règlement de la pièce ' +
        ref +
        ' — ' +
        q.title +
        '\n\n' +
        greeting +
        'Sauf erreur de notre part, un montant de ' +
        monetary(s.amount) +
        ' reste à régler sur la pièce ' +
        ref +
        ' pour ' +
        job +
        '.\n\n' +
        dues +
        '\n\nPourriez-vous nous confirmer la date de règlement prévue ? Si votre règlement vient de partir, merci de ne pas tenir compte de ce message.' +
        signature
      );
    }
    if (mode === 'remind') {
      check(s.active, 'Le suivi commercial est terminé.');
      return (
        'Objet : Suite au devis ' +
        ref +
        ' — ' +
        q.title +
        '\n\n' +
        greeting +
        'Avez-vous pu prendre connaissance de notre devis ' +
        ref +
        ' du ' +
        dateText(q.date) +
        ' pour ' +
        job +
        ' ? Je reste disponible pour préciser les travaux ou revoir les options avec vous.' +
        signature
      );
    }
    const amount = inv ? inv.gross : Hub.quote(q)?.ttc;
    check(amount != null, 'Complétez le chiffrage avant de préparer le courrier.');
    return (
      'Objet : ' +
      name +
      ' ' +
      ref +
      ' — ' +
      q.title +
      '\n\n' +
      greeting +
      'Vous trouverez ci-joint notre ' +
      name.toLocaleLowerCase('fr') +
      ' ' +
      ref +
      ' du ' +
      dateText(inv?.date || q.date) +
      ' pour ' +
      job +
      '.\nMontant TTC' +
      (inv ? '' : ' hors options') +
      ' : ' +
      monetary(amount) +
      '.' +
      (inv && ['invoice', 'progress'].includes(inv.kind)
        ? '\nSolde à ce jour : ' + monetary(inv.balance) + '.'
        : '') +
      (inv
        ? ''
        : '\nMerci de nous indiquer les éventuelles options ou variantes que vous souhaitez retenir.') +
      signature
    );
  }
  const button = (act, caption, ref = '', extra = '') =>
    btn(act, caption, '', 'btn', 'data-key="' + esc(ref) + '" ' + extra);
  const optionsFor = (values, selected) =>
    values
      .map(
        ([k, v]) =>
          '<option value="' + esc(k) + '" ' + (k === selected ? 'selected' : '') + '>' + esc(v) + '</option>',
      )
      .join('');
  const addDays = (d, n) => new Date(Date.parse(d) + 86400000 * n).toISOString().slice(0, 10);
  let current;
  function detail(kind, ref) {
    const book = Sales.snapshot();
    const inv = kind === 'invoice' ? book.papers.get(ref) : null;
    const q = inv ? inv.quote : kind === 'quote' ? docs.find((d) => d.ref === ref) : null;
    check(q, 'Document introuvable.');
    const s = inv ? invoiceState(inv) : quoteState(q);
    const held = inv ? s.hold : s.group === 'declined';
    const available = inv ? s.open : s.active || held;
    const canRemind = s.active && (inv ? s.ready && s.amount > 0n : !s.next || s.ready);
    const list = choices[kind].filter((k) => {
      if (k === 'note') return true;
      if (!available) return false;
      if (!inv && q.tracking?.refused) return false;
      if (!inv && k === 'decline' && (q.tracking?.sent || Sales.marketOf?.(ref))) return false;
      if (held) return k === 'reopen' || k === 'resume';
      if (['reopen', 'resume'].includes(k)) return false;
      return k !== 'remind' || canRemind;
    });
    const last = s.rows.at(-1);
    const planned = s.next >= day() ? s.next : '';
    const amount = inv ? inv.gross : Hub.quote(q)?.ttc;
    current = { kind, ref, inv, q, s };
    const facts = (k, val) => '<div><small>' + k + '</small><b>' + esc(val) + '</b></div>';
    const pieces = inv ? [] : [...book.papers.values()].filter((i) => i.quote.ref === ref);
    const links = inv
      ? (q.direct ? '' : button('followQuote', 'Devis ' + q.ref, q.ref))
      : button('quoteFollow', 'Statut du devis', q.ref) + pieces.map((i) => button('followInvoice', i.ref, i.ref)).join('');
    show(
      'Suivi · ' + (inv?.label || 'Devis') + ' ' + ref,
      '<div class="fuWrap"><div class="fuClient"><div><b>' +
        esc(q.client || 'Client à compléter') +
        '</b><small>' +
        esc(q.title) +
        '</small></div>' +
        button('fuSource', 'Ouvrir la pièce', ref) +
        '</div><div class="fuStats">' +
        facts('État', s.state) +
        facts('Montant TTC', monetary(amount)) +
        (inv
          ? inv.kind === 'credit' ? facts('Avoir disponible', monetary(inv.balance)) :
            ['invoice','progress'].includes(inv.kind) ? facts('Reste dû', monetary(inv.balance)) + facts('Échu', monetary(s.amount)) : ''
          : facts('Prochain rappel', s.next ? dateText(s.next) : '—')) +
        '</div>' +
        (links ? '<div class="fuLinks"><small>Pièces liées</small>' + links + '</div>' : '') +
        (inv && s.credit
          ? '<p class="fuWarning">Un avoir client reste disponible. Vérifiez son imputation avant toute relance.</p>'
          : '') +
        (s.promise
          ? '<p class="fuWarning">Paiement annoncé le ' + dateText(s.promise) +
            '. Les relances sont différées jusqu’à cette date incluse. ' +
            (held ? 'Reprendre les relances lèvera cette promesse.' :
              'Une nouvelle promesse remplace la précédente. Pour la lever, suspendez puis reprenez les relances.') + '</p>'
          : '') +
        (s.next && s.next < day()
          ? '<p class="fuWarning">Rappel prévu le ' +
            dateText(s.next) +
            '. Choisissez une nouvelle date ou laissez le champ vide pour le lever.</p>'
          : '') +
        '<div class="fuColumns"><section><h3>Consigner un échange</h3><div class="fuGrid">' +
        '<label>Action<select id="fuAction">' +
        optionsFor(
          list.map((k) => [k, actions[k]]),
          'note',
        ) +
        '</select></label>' +
        '<label>Canal<select id="fuChannel">' +
        optionsFor(
          channels.map((k) => [k, k]),
          'Interne',
        ) +
        '</select></label>' +
        '<label>Date de l’échange<input type="date" id="fuDate" value="' +
        day() +
        '" min="' +
        (last?.date || inv?.date || q.date) +
        '" max="' +
        day() +
        '"></label>' +
        '<label id="fuNextLabel">Prochain contact<input type="date" id="fuNext" value="' +
        planned +
        '"></label></div>' +
        '<div id="fuQuick">' +
        [3, 7, 14, 30].map((n) => button('fuDays', '+' + n + ' j', String(n))).join('') +
        button('fuDays', 'Effacer') +
        '</div>' +
        '<label>Note interne<textarea id="fuNote" rows="3" maxlength="600" placeholder="Ex. Le client souhaite revoir la finition du mur."></textarea></label>' +
        '<p class="error" id="fuError" role="alert"></p>' +
        button('fuSave', 'Enregistrer le suivi') +
        '<p class="fuQuiet">Ces échanges restent dans le dossier. Un accord client ou un règlement se saisit séparément.</p></section>' +
        '<section><h3>Courrier à préparer</h3><label>Modèle<select id="fuTemplate">' +
        optionsFor(
          [
            ['send', 'Accompagnement de la pièce'],
            ...(canRemind ? [['remind', inv ? 'Relance des échéances passées' : 'Relance du devis']] : []),
          ],
          canRemind && (inv || s.ready) ? 'remind' : 'send',
        ) +
        '</select></label><textarea rows="9" id="fuText" aria-label="Brouillon du courrier"></textarea>' +
        button('fuCopy', 'Copier le texte') +
        '<span id="fuCopied" role="status"></span>' +
        '<p class="fuQuiet">Joignez vous-même le PDF vérifié. Aucun courriel ne part de BatiCraft. Les notes internes restent privées dans le dossier.</p></section></div>' +
        '<section id="fuHistory"><h3>Historique des échanges · ' +
        s.rows.length +
        '</h3>' +
        (s.rows.length
          ? s.rows
              .slice()
              .reverse()
              .map(
                (e) =>
                  '<article><div><b>' +
                  esc(actions[e.data.action]) +
                  '</b> · ' +
                  esc(e.data.channel) +
                  ' · ' +
                  dateText(e.date) +
                  (e.data.next ? ' · Rappel le ' + dateText(e.data.next) : '') +
                  '</div><p>' +
                  esc(e.data.note) +
                  '</p></article>',
              )
              .join('')
          : '<small>Aucun échange consigné.</small>') +
        '</section></div>',
    );
    modal.className = 'fuDialog';
    const template = () => {
      $('fuCopied').textContent = '';
      try {
        $('fuText').value = draft(q, inv, s, $('fuTemplate').value);
        $('fuCopy').disabled = false;
      } catch (err) {
        $('fuText').value = err.message;
        $('fuCopy').disabled = true;
      }
    };
    $('fuTemplate').onchange = template;
    template();
    const adapt = () => {
      const k = $('fuAction').value;
      const freeze = !available || ['decline', 'pause'].includes(k) || (held && k === 'note');
      $('fuNext').disabled = freeze;
      $('fuQuick').hidden = freeze;
      $('fuNextLabel').firstChild.textContent = k === 'promise' ? 'Paiement annoncé le' : 'Prochain contact';
      $('fuChannel').value =
        k === 'call' ? 'Téléphone' : ['sent', 'remind'].includes(k) ? 'E-mail' : 'Interne';
      $('fuError').textContent = '';
    };
    $('fuAction').onchange = adapt;
    adapt();
  }

  function reminders(book, supply, today) {
    return new Set(schedule([], book, supply, today).filter(s=>s.ready&&s.amount>0n).map(s=>s.ref));
  }
  function schedule(docs, book, supply, today) {
    const lines = [];
    const credits = new Set();
    for (const inv of book.papers.values())
      if (inv.kind === 'credit' && inv.balance > 0n) credits.add(inv.party);
    for (const q of docs) {
      if (q.direct) continue;
      const s = quoteState(q, book, supply, today);
      if (!s.rows.length && !q.tracking?.sent && !q.tracking?.refused) continue;
      lines.push({ ...s, kind: 'quote', ref: q.ref, q, amount: null, when: s.next });
    }
    for (const inv of book.papers.values()) {
      const s = invoiceState(inv, book, supply, today, credits);
      if (!s.rows.length && !s.amount) continue;
      lines.push({
        ...s,
        kind: 'invoice',
        ref: inv.ref,
        q: inv.quote,
        when: s.next || (s.ready ? [...s.overdue].sort((a, b) => a.date.localeCompare(b.date))[0].date : ''),
      });
    }
    return lines.sort(
      (a, b) =>
        Number(b.ready) - Number(a.ready) ||
        (a.when || 'z').localeCompare(b.when || 'z') ||
        a.ref.localeCompare(b.ref, 'fr', { numeric: true }),
    );
  }
  const normalize = (x) => x.toLocaleLowerCase('fr').normalize('NFD').replace(/\p{M}/gu, '');
  function directory() {
    closePanel();
    Sales.openArea('followLedger', 'Suivi et relances');
    $('sales').innerHTML =
      '<div class="fuBoard"><div class="fuBoardTitle"><div><h2>Suivi et relances</h2><p>Propositions commerciales et échéances clients au ' +
      dateText(day()) +
      '</p></div>' +
      button('collectInvoices', 'Relance groupée') +
      button('documents', 'Devis clients') +
      button('invoices', 'Factures clients') +
      '</div>' +
      '<div id="fuCounters"></div><div class="fuFilters"><input id="fuQuery" type="search" aria-label="Rechercher une pièce" placeholder="Client, référence, chantier…" maxlength="140">' +
      '<select id="fuScope" aria-label="Période de suivi">' +
      optionsFor(
        [
          ['todo', 'À traiter'],
          ['later', 'À venir'],
          ['hold', 'En attente de vérification'],
          ['all', 'Tout l’historique'],
        ],
        'todo',
      ) +
      '</select><select id="fuKind" aria-label="Type de pièce">' +
      optionsFor(
        [
          ['all', 'Devis et factures'],
          ['quote', 'Devis'],
          ['invoice', 'Factures'],
        ],
        'all',
      ) +
      '</select></div>' +
      '<div id="fuList"></div><p class="fuQuiet">Les échéances futures et les retenues non confirmées sont exclues des montants échus. Les rappels sont locaux. Aucun envoi automatique.</p></div>';
    $('fuScope').onchange = $('fuKind').onchange = $('fuQuery').oninput = renderBoard;
    renderBoard();
  }
  function renderBoard() {
    if (!$('fuList')) return;
    const query = normalize($('fuQuery').value.trim()),
      type = $('fuKind').value;
    const all = schedule(docs, Sales.snapshot(), Sales.supply(), day()).filter(
      (row) =>
        (type === 'all' || type === row.kind) &&
        normalize([row.ref, row.q.ref, row.q.client, row.q.title, row.q.site].join(' ')).includes(query),
    );
    const todo = all.filter((x) => x.ready),
      later = all.filter((x) => x.active && x.next && !x.ready);
    const hold = all.filter((x) => x.credit || x.hold);
    const groups = { todo, later, hold, all };
    const lines = groups[$('fuScope').value];
    const stat = (k, v, filter) =>
      '<button data-act="fuScope" data-key="' +
      filter +
      '" aria-pressed="' +
      ($('fuScope').value === filter) +
      '"><span>' +
      k +
      '</span><b>' +
      esc(v) +
      '</b></button>';
    $('fuCounters').innerHTML =
      stat('À traiter', todo.length, 'todo') +
      stat('À venir', later.length, 'later') +
      stat('À vérifier', hold.length, 'hold') +
      '<div><span>Échu à relancer</span><b>' +
      monetary(sum(todo, (x) => x.amount || 0n)) +
      '</b></div>';
    $('fuList').innerHTML = lines.length
      ? grid(
          ['Suivi', 'Pièce', 'Client et chantier', 'État', 'Dernier échange', 'Échu', ''],
          lines.map((item) => {
            const x = item.rows.at(-1),
              d = item.when;
            return [
              '<span class="fuTag ' +
                (item.ready ? 'fuDue' : '') +
                '">' +
                (d ? dateText(d) : '—') +
                '</span>',
              '<b>' + esc(item.ref) + '</b><small>' + label(item.kind) + '</small>',
              esc(item.q.client) + '<small>' + esc(item.q.title) + '</small>',
              esc(item.state),
              x
                ? esc(actions[x.data.action]) +
                  '<small>' +
                  dateText(x.date) +
                  ' · ' +
                  esc(x.data.channel) +
                  '</small>'
                : '—',
              monetary(item.amount),
              button(item.kind === 'quote' ? 'followQuote' : 'followInvoice', 'Ouvrir', item.ref),
            ];
          }),
        )
      : '<div class="fuEmpty"><b>Aucune pièce pour cette sélection</b><p>Ouvrez le suivi d’un devis ou d’une facture pour y consigner un échange et planifier un rappel.</p></div>';
  }
  function save() {
    const { kind, ref, q } = current;
    check(q.client.trim() && q.business.trim(), 'Renseignez le client et l’entreprise sur le devis.');
    const date = $('fuDate').value;
    check(isDate(date) && date <= day(), 'Indiquez une date d’échange au plus tard aujourd’hui.');
    const data = {
      kind,
      source: ref,
      action: $('fuAction').value,
      channel: $('fuChannel').value,
      note: $('fuNote').value.trim(),
      next: $('fuNext').disabled ? '' : $('fuNext').value,
    };
    if (kind === 'invoice' && data.action === 'remind') {
      const s = invoiceState(current.inv, Sales.snapshot(), Sales.supply(), date);
      check(
        s.ready && s.amount > 0n && invoiceState(current.inv).ready,
        'Vérifiez les échéances et la date de relance.',
      );
    }
    Sales.postSupply({ op: 'clientTouch', ref: Supply.next('SUI'), date, data });
    renderBoard();
    if (kind === 'quote') {
      $('quoteState')?.dispatchEvent(new Event('input'));
      if (doc === q) refreshQuoteMeta();
    }
    detail(kind, ref);
    $('fuCopied').textContent = 'Échange enregistré.';
  }
  async function copy() {
    const text = $('fuText'),
      feedback = $('fuCopied');
    try {
      await navigator.clipboard.writeText(text.value);
      feedback.textContent = 'Texte copié.';
    } catch {
      text.focus();
      text.select();
      feedback.textContent = 'Utilisez ⌘ C ou Ctrl C.';
    }
  }
  function handle(k, el) {
    const ref = el?.dataset?.key;
    try {
      switch (k) {
        case 'followLedger':
          directory();
          break;
        case 'followQuote':
          detail('quote', ref || doc.ref);
          break;
        case 'followInvoice':
          detail('invoice', ref);
          break;
        case 'fuCopy':
          copy();
          break;
        case 'fuDays':
          $('fuNext').value = ref ? addDays(day(), Number(ref)) : '';
          break;
        case 'fuScope':
          $('fuScope').value = ref;
          renderBoard();
          break;
        case 'fuSave':
          save();
          break;
        case 'fuSource':
          closePanel();
          if (current.inv) Sales.detail(current.ref);
          else useDoc(current.q);
          break;
        default:
          return false;
      }
    } catch (err) {
      if ($('fuError')) $('fuError').textContent = err.message;
      else tell(err.message);
    }
    return true;
  }
  return { handle, apply, hint, declined, quoteState, invoiceState, draft, schedule, reminders, normalize };
})();
