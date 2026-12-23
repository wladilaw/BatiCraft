'use strict';
// REG-010 · Un relevé limité aux échéances choisies. Aucun envoi, aucune écriture de vente.
const Collection = (() => {
  const { check, sum, isDate } = SalesBook;
  const levels = ['Rappel courtois', 'Relance de suivi', 'Relance ferme'];
  const channels = ['E-mail', 'Courrier', 'Téléphone'];
  const addDays = (d, n) => new Date(Date.parse(d) + 86400000 * n).toISOString().slice(0, 10);
  const total = lines => sum(lines, l => l.amount);
  const address = q => q.france?.buyerBill || q.france?.buyerAddress || q.clientAddress || '';
  // Le nom n’est jamais une clé suffisante, même dans un dossier ancien sans profil fiscal.
  function account(inv) {
    const q = inv.quote;
    return JSON.stringify([inv.party, q.business.trim(), q.france?.sellerId, q.client.trim(),
      France.contactKey(q), address(q).trim(), (q.clientEmail || '').trim()]);
  }
  function batches(book, supply, today) {
    const groups = new Map();
    for (const s of FollowUp.schedule([], book, supply, today)) {
      if (!s.ready || s.amount <= 0n) continue;
      const inv = book.papers.get(s.ref);
      if (inv.voided || inv.replacedBy || inv.date > today || s.rows.at(-1)?.date > today) continue;
      // Une note interne ne lève ni une promesse en cours ni un rendez-vous à venir.
      const last = s.rows.findLast(e => e.data.action !== 'note');
      const promised = s.rows.findLast(e => e.data.action === 'promise');
      const reminders = s.rows.filter(e => e.data.action === 'remind');
      if (last?.data.next > today || promised?.data.next >= today || reminders.at(-1)?.date === today) continue;
      const key = account(inv);
      if (!groups.has(key)) groups.set(key, { key, party: inv.party, q: s.q, lines: [] });
      groups.get(key).lines.push({ ref: s.ref, date: inv.date, title: s.q.title, amount: s.amount,
        overdue: s.overdue, count: reminders.length, last: reminders.at(-1)?.date });
    }
    return [...groups.values()].sort((a, b) => a.q.client.localeCompare(b.q.client, 'fr'));
  }
  // Pour une sélection hétérogène, ne pas durcir le ton pour une première relance.
  const suggest = lines => lines.reduce((level, l) => Math.min(level, l.count), 2);
  function compose(group, lines, level, today) {
    const intro = [
      'Pourriez-vous nous confirmer la date de règlement prévue pour les échéances ci-dessous ?',
      'Merci de nous indiquer la date de paiement prévue ou de nous signaler toute difficulté.',
      'Nous vous demandons de régulariser les échéances ci-dessous au plus vite et de nous confirmer le règlement.',
    ];
    const detail = lines.map(l => l.ref + ' du ' + dateText(l.date) + ' · ' + l.title + '\n' +
      l.overdue.map(d => '• Échéance du ' + dateText(d.date) + ' — ' + monetary(d.balance)).join('\n'));
    return ['Objet : ' + levels[level] + ' — ' + lines.map(l => l.ref).join(', '),
      'Bonjour,', 'Sauf erreur de notre part, un montant de ' + monetary(total(lines)) +
        ' reste à régler au ' + dateText(today) + '. ' + intro[level],
      ...detail, 'Si votre règlement vient de partir, merci de ne pas tenir compte de ce message.',
      'Cordialement,\n' + group.q.business].join('\n\n');
  }
  function statement(group, lines, today) {
    const q = group.q;
    return '<article class="page collectionPaper ' + documentAccent(q) + '" data-file="' +
      esc('Relevé des échéances ' + group.party + ' ' + today) + '"' + documentTone(q) + '>' +
      '<div><b>' + esc(q.business) + '</b><span>Simulation · Ne pas émettre</span></div>' +
      '<h2>Relevé de compte au ' + dateText(today) + '</h2><p><strong>' +
      esc(q.client) + '</strong> · ' + esc(group.party) + '<br>' + esc(address(q)) +
      '</p><p>Échéances en retard sélectionnées, après déduction des règlements imputés.</p>' +
      '<table><thead><tr><th>Facture</th><th>Émission</th><th>Chantier</th><th>Échéance</th>' +
      '<th>Reste échu</th></tr></thead><tbody>' +
      lines.map(l => l.overdue.map(d => '<tr><td>' + esc(l.ref) + '</td><td>' + dateText(l.date) +
        '</td><td>' + esc(l.title) + '</td><td>' + dateText(d.date) + '</td><td>' +
        monetary(d.balance) + '</td></tr>').join('')).join('') +
      '</tbody></table><strong>Total échu sélectionné · ' + monetary(total(lines)) + '</strong>' +
      '<p>Sous réserve des règlements en cours. Ce relevé partiel ne vaut pas facture.</p></article>';
  }
  function prepare(group, lines, today, { confirmed, next, channel, level }) {
    check(confirmed === true, 'Confirmez que vous avez effectué la relance.');
    check(isDate(today) && isDate(next) && next > today, 'Indiquez une prochaine date après aujourd’hui.');
    check(channels.includes(channel) && Number.isInteger(level) && levels[level], 'Vérifiez le canal et le ton.');
    check(lines.length && new Set(lines).size === lines.length && lines.every(l => group.lines.includes(l)),
      'Sélectionnez des factures du même compte.');
    const reserved = [], amount = total(lines);
    return lines.map(l => {
      const ref = Supply.next('SUI', reserved);
      reserved.push(ref);
      return { op: 'clientTouch', ref, date: today, data: { kind: 'invoice', source: l.ref,
        action: 'remind', channel, next, note: levels[level] + ' · ' + monetary(l.amount) +
          ' échus sur cette facture · ' + lines.length + ' pièce(s) · Total ' + monetary(amount) +
          ' · Suivi ' + reserved[0] } };
    });
  }

  let state;
  function open() {
    const today = day(), book = Sales.snapshot(), supply = Sales.supply();
    const groups = batches(book, supply, today);
    if (!groups.length) {
      show('Relance groupée', '<p>Aucune facture à relancer aujourd’hui.</p><p>Vérifiez dans le suivi ' +
        'les promesses, rappels à venir, suspensions, avoirs à imputer et retenues à confirmer.</p>');
      return;
    }
    state = { groups, book, supply, today };
    const options = entries => entries.map((s, i) => '<option value="' + i + '">' + esc(s) + '</option>').join('');
    show('Relance groupée', '<div class="fuWrap collectWrap"><div class="collectFields">' +
      '<label>Compte client<select id="collectAccount">' + options(groups.map(g =>
        [g.q.client, g.party, address(g.q), g.q.clientEmail, monetary(total(g.lines))].filter(Boolean).join(' · '))) +
      '</select></label><label>Minimum échu par facture (€)<input id="collectMin" inputmode="decimal" ' +
      'maxlength="17" placeholder="0,00"></label></div><div class="collectCols"><section>' +
      '<div class="collectBar"><b>Retards au ' + dateText(today) + '</b>' +
      btn('collectAll', 'Tout cocher', '', 'btn') + btn('collectNone', 'Décocher', '', 'btn') +
      '</div><div id="collectList"></div><div id="collectTotal" role="status"></div>' +
      '<p class="fuQuiet">Seules les échéances en retard des pièces sélectionnées figurent sur le relevé. ' +
      'Les promesses en cours, suspensions, rappels différés, retenues à confirmer et comptes avec avoir disponible sont exclus.</p>' +
      btn('collectPrint', 'Imprimer le relevé', 'print', 'btn') + '</section><section>' +
      '<label>Ton du message<select id="collectLevel">' + options(levels) + '</select></label>' +
      '<label>Message à copier<textarea id="collectText" readonly rows="10"></textarea></label>' +
      '<div class="collectBar">' + btn('collectCopy', 'Copier le texte', '', 'btn') +
      '<small id="collectCopied" role="status"></small></div></section></div>' +
      '<div class="collectFields"><label>Canal utilisé<select id="collectChannel">' +
      channels.map(s => '<option>' + s + '</option>').join('') + '</select></label>' +
      '<label>Prochain contact<input type="date" id="collectNext" min="' + addDays(today, 1) +
      '" value="' + addDays(today, 7) + '"></label></div>' +
      '<label class="collectConfirm"><input type="checkbox" id="collectDone">Je confirme avoir effectué cette relance hors de BatiCraft.</label>' +
      '<div class="collectBar">' + btn('collectSave', 'Consigner la relance', '', 'btn ink') +
      '<small>Simulation locale · Aucun message envoyé</small></div><div id="collectError" role="alert"></div></div>');
    modal.className = 'collectDialog';
    $('collectAccount').onchange = render;
    $('collectList').onchange = $('collectMin').oninput = () => refresh();
    $('collectLevel').onchange = $('collectChannel').onchange = $('collectNext').oninput = () => refresh(false);
    render();
  }
  function render() {
    const g = state.group = state.groups[Number($('collectAccount').value)];
    $('collectList').innerHTML = g.lines.map(l =>
      '<label><input class="collectPick" type="checkbox" checked><span><b>' + esc(l.ref) + '</b> · ' +
      esc(l.title) + '<small>' + (l.last ? l.count + ' relance(s) · Dernière le ' + dateText(l.last) :
        'Aucune relance') + '</small>' + l.overdue.map(d => '<small>' + dateText(d.date) +
        ' · ' + monetary(d.balance) + '</small>').join('') + '</span><b>' + monetary(l.amount) + '</b></label>').join('');
    refresh();
  }
  const picks = () => [...$('collectList').querySelectorAll('input')];
  function selection() {
    const min = scaled($('collectMin').value.trim() || '0', 2);
    check(min >= 0n, 'Indiquez un minimum positif ou nul avec deux décimales au plus.');
    const boxes = picks();
    return state.group.lines.filter((l, i) => {
      boxes[i].disabled = l.amount < min;
      return boxes[i].checked && !boxes[i].disabled;
    });
  }
  function refresh(auto = true) {
    $('collectDone').checked = false;
    $('collectCopied').textContent = $('collectError').textContent = '';
    let lines = [];
    try { lines = selection(); } catch (e) { $('collectError').textContent = e.message; }
    if (auto) $('collectLevel').value = String(lines.length ? suggest(lines) : 0);
    $('collectTotal').textContent = lines.length + ' facture(s) · ' + monetary(total(lines)) + ' échus';
    $('collectText').value = lines.length ? compose(state.group, lines, Number($('collectLevel').value), state.today) : '';
    for (const act of ['collectPrint', 'collectCopy', 'collectSave'])
      modal.querySelector('[data-act="' + act + '"]').disabled = !lines.length;
  }
  async function copy() {
    const field = $('collectText'), feedback = $('collectCopied');
    try {
      await navigator.clipboard.writeText(field.value);
      feedback.textContent = 'Texte copié.';
    } catch {
      field.focus();
      field.select();
      feedback.textContent = 'Utilisez ⌘ C ou Ctrl C.';
    }
  }
  function handle(k) {
    if (k === 'collectInvoices') { open(); return true; }
    if (!['collectAll', 'collectNone', 'collectCopy', 'collectPrint', 'collectSave'].includes(k)) return false;
    try {
      if (k === 'collectAll' || k === 'collectNone') {
        for (const box of picks()) if (!box.disabled) box.checked = k === 'collectAll';
        refresh();
        return true;
      }
      const { group, today, book, supply } = state;
      check(day() === today && book === Sales.snapshot() && supply === Sales.supply(),
        'La situation a changé. Rouvrez la relance.');
      const lines = selection();
      check(lines.length, 'Sélectionnez une facture.');
      if (k === 'collectCopy') copy();
      else if (k === 'collectPrint') {
        pendingPrint = () => statement(group, lines, today);
        try { window.print(); } finally { pendingPrint = null; }
      } else {
        const events = prepare(group, lines, today, { confirmed: $('collectDone').checked,
          next: $('collectNext').value, channel: $('collectChannel').value, level: Number($('collectLevel').value) });
        Sales.postSupply(events);
        if (Sales.onscreen() === 'followLedger') FollowUp.handle('followLedger');
        else Sales.directory('invoices');
        tell('Relance consignée pour ' + lines.length + ' facture(s).');
      }
    } catch (e) {
      $('collectError').textContent = e.message;
    }
    return true;
  }
  return { handle, batches, prepare, compose, suggest, statement };
})();
