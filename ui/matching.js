'use strict';
// GL-002 · Lettrage de travail. Aucun changement de solde, de facture ou de paiement.
const Matching = (() => {
  const { check, isDate, sum } = SalesBook;
  const code = (v) => typeof v === 'string' && /^[A-Z0-9][A-Z0-9._-]{0,31}$/.test(v);
  const number = (v) => typeof v === 'string' && /^[1-9]\d{5,9}$/.test(v);
  const cents = (v) =>
    typeof v === 'string' && /^(0|[1-9]\d{0,15})$/.test(v) && BigInt(v) <= 9007199254740991n;
  const shape = (v, keys) => v && typeof v === 'object' && !Array.isArray(v) &&
    Object.keys(v).length === keys.length && keys.every((k) => Object.hasOwn(v, k));
  const types = { client: 'Clients', vendor: 'Fournisseurs' };
  const maxLines = 1000;
  const signed = (r) => BigInt(r.debit) - BigInt(r.credit);

  function create() {
    return { groups: new Map(), active: new Map(), released: new Map(), refs: new Set() };
  }

  // Compteur global non recyclé, y compris si un groupe a été délettré.
  function letter(n) {
    let value = '';
    for (; n > 0; n = Math.floor((n - 1) / 26))
      value = String.fromCharCode(65 + (n - 1) % 26) + value;
    return value;
  }

  function apply(state, e) {
    check(shape(e, ['op', 'ref', 'date', 'data']) && code(e.ref) &&
      !state.refs.has(e.ref) && isDate(e.date), 'Référence de lettrage en double ou date incorrecte.');
    const data = e.data;
    if (e.op === 'glUnmatch') {
      check(shape(data, ['source', 'reason']) && code(data.source) &&
        typeof data.reason === 'string' && data.reason === data.reason.trim() &&
        data.reason.length > 0 && data.reason.length <= 160 && !/[\x00-\x1f\x7f]/.test(data.reason),
        'Précisez le motif du délettrage en 160 caractères maximum.');
      const group = state.groups.get(data.source);
      check(group && !group.undo && group.date <= e.date,
        'Lettrage absent, déjà annulé ou postérieur à la date choisie.');
      group.undo = { ref: e.ref, date: e.date, reason: data.reason };
      for (const row of group.lines) {
        state.active.delete(row.id);
        state.released.set(row.id, e.date);
      }
    } else {
      check(e.op === 'glMatch' && shape(data, ['account', 'side', 'party', 'lines']) &&
        number(data.account) && code(data.party) && ['client', 'vendor'].includes(data.side),
        'Vérifiez le compte et le tiers du lettrage.');
      check(Array.isArray(data.lines) && data.lines.length >= 2 && data.lines.length <= maxLines,
        'Sélectionnez entre 2 et 1 000 lignes par lettrage.');
      const seen = new Set();
      for (const r of data.lines) {
        check(shape(r, ['id', 'date', 'debit', 'credit']) &&
          typeof r.id === 'string' && /^(VE|AC|BQ|CA|OD|AN)\/[A-Z0-9][A-Z0-9._-]{0,31}\/[1-9]\d{0,5}$/.test(r.id) &&
          !(r.id.startsWith('VE/') && data.side !== 'client') &&
          !(r.id.startsWith('AC/') && data.side !== 'vendor') &&
          cents(r.debit) && cents(r.credit) && (r.debit === '0') !== (r.credit === '0') &&
          isDate(r.date) && r.date <= e.date, 'Ligne de lettrage invalide ou postérieure à la date choisie.');
        check(!seen.has(r.id) && !state.active.has(r.id), 'Ligne déjà lettrée ou présente deux fois.');
        check((state.released.get(r.id) || '') <= e.date,
          'La date du nouveau lettrage précède le délettrage.');
        seen.add(r.id);
      }
      check(sum(data.lines, signed) === 0n, 'Le débit et le crédit doivent être égaux au centime.');
      const group = {
        ref: e.ref, date: e.date, letter: letter(state.groups.size + 1),
        side: data.side, account: data.account, party: data.party,
        lines: data.lines.map((r) => ({ ...r })), undo: null,
      };
      state.groups.set(e.ref, group);
      for (const id of seen) state.active.set(id, group);
    }
    state.refs.add(e.ref);
  }

  function side(r, accounts) {
    if (!r || !code(r.party)) return '';
    if (r.account === accounts.client) return 'client';
    if (r.account === accounts.vendor) return 'vendor';
    return '';
  }

  function draft(rows, accounts) {
    const first = rows[0], type = side(first, accounts);
    check(type && rows.every((r) => side(r, accounts) === type && r.party === first.party),
      'Sélectionnez un seul compte client ou fournisseur et un seul code tiers.');
    return {
      account: first.account, side: type, party: first.party,
      lines: rows.map((r) => ({
        id: r.id, date: r.date, debit: String(r.debit), credit: String(r.credit),
      })),
    };
  }

  function agrees(group, snapshot, current) {
    return current && current.account === group.account && current.party === group.party &&
      current.date === snapshot.date && current.debit === BigInt(snapshot.debit) &&
      current.credit === BigInt(snapshot.credit);
  }

  // Les propositions sont recalculées avec les réglages courants. Une modification de
  // compte, de tiers, de date ou de montant invalide l'ensemble et jamais une seule ligne.
  function annotate(state, rows, accounts, to, from) {
    const annotated = rows.map((r) => ({ ...r, letter: '', letterDate: '' }));
    const byId = new Map(annotated.map((r) => [r.id, r]));
    check(byId.size === rows.length, 'Identifiants de lignes comptables en double.');
    const issues = [];
    for (const group of state.groups.values()) {
      if (group.date > to || (group.undo && group.undo.date <= to)) continue;
      if (!group.lines.some((r) => byId.has(r.id)) && !(from && group.date >= from)) continue;
      if (accounts[group.side] !== group.account ||
          !group.lines.every((r) => agrees(group, r, byId.get(r.id)))) {
        issues.push({
          ref: group.ref,
          reason: 'Lettrage ' + group.letter + ' suspendu. Vérifiez la période, le compte et les pièces de ' +
            group.party + '. Aucune ligne du groupe n’est lettrée dans cette vue.',
        });
        continue;
      }
      for (const snapshot of group.lines) {
        const r = byId.get(snapshot.id);
        check(!r.letter, 'Une ligne correspond à deux lettrages à la même date.');
        r.letter = group.letter;
        r.letterDate = group.date;
      }
    }
    return { rows: annotated, issues };
  }

  // Proposer une seule paire dont le montant est unique de chaque côté.
  // Une correspondance de montant ne vaut jamais confirmation.
  function suggest(rows) {
    const counts = new Map();
    const key = (r, n) => [r.account, r.party, n].join('/');
    for (const r of rows) {
      const k = key(r, signed(r));
      counts.set(k, counts.has(k) ? null : r);
    }
    for (const r of rows) {
      if (!r.debit || !counts.get(key(r, signed(r)))) continue;
      const opposite = counts.get(key(r, -signed(r)));
      if (opposite) return [r, opposite];
    }
    return [];
  }

  function mount(root, d, { refresh }) {
    const { rows, accounts, from, to, matching: state } = d;
    const parties = new Map();
    const available = rows.filter((r) =>
      side(r, accounts) && !r.letter && !state.active.has(r.id));
    const key = (r) => r.account + '/' + r.party;
    for (const r of available) {
      if (!parties.has(key(r))) parties.set(key(r), []);
      parties.get(key(r)).push(r);
    }
    const byId = new Map(rows.map((r) => [r.id, r]));
    const all = [...parties.values()];
    const hint = suggest(available);
    const lastDate = day() < to ? day() : to;
    const query = (selector) => root.querySelector(selector);
    const amount = (n) => n ? esc(monetary(n)) : '—';
    const options = all.map(([r]) =>
      '<option value="' + esc(key(r)) + '">' + types[side(r, accounts)] + ' · ' + esc(r.party) +
      (r.name ? ' · ' + esc(r.name) : '') + ' · ' + esc(r.account) + '</option>').join('');
    root.innerHTML =
      '<div class="mtWrap"><section class="hubCard mtCard">' +
      '<div class="mtLine"><h3>Lettrage des tiers</h3>' +
      '<label>Date d’effet<input type="date" id="mtDate" min="' + from +
      '" max="' + lastDate + '" value="' + lastDate + '"></label></div>' +
      '<p class="hubNote">Rapprochez des débits et des crédits du même tiers. Le lettrage de travail ne change aucun règlement.</p>' +
      '<div id="mtChoice" class="mtLine"><label>Compte et tiers<select id="mtParty">' + options +
      '</select></label><button type="button" class="btn" id="mtSuggest">Proposer une paire</button></div>' +
      '<div id="mtDetails"></div><p id="mtStatus" role="status"></p>' +
      '<p id="mtError" role="alert"></p></section>' +
      '<section class="hubCard mtCard"><h3>Historique des lettrages</h3>' +
      '<p class="hubNote">Les groupes sont présentés à la fin de la période. Un groupe incomplet ou modifié est suspendu en entier.</p>' +
      '<div id="mtHistory"></div></section></div>';
    const picker = query('#mtParty'), details = query('#mtDetails');
    const status = query('#mtStatus'), error = query('#mtError');
    const dateInput = query('#mtDate');
    if (hint.length) picker.value = key(hint[0]);
    const current = () => parties.get(picker.value) || [];
    const selected = () => [...details.querySelectorAll('input:checked')].map((x) => byId.get(x.value));
    const report = (message) => {
      error.textContent = message;
      if (message) error.scrollIntoView({ block: 'nearest' });
    };

    function totals() {
      const chosen = selected();
      const debit = sum(chosen, (r) => r.debit), credit = sum(chosen, (r) => r.credit);
      query('#mtCount').textContent = chosen.length + ' / ' + current().length;
      query('#mtDebit').textContent = monetary(debit);
      query('#mtCredit').textContent = monetary(credit);
      query('#mtDiff').textContent = monetary(debit - credit);
      query('#mtConfirm').disabled = chosen.length < 2 || chosen.length > maxLines || debit !== credit;
      status.textContent = chosen.length > maxLines ? 'Sélection limitée à 1 000 lignes.' :
        chosen.length && debit !== credit ? 'La sélection doit être équilibrée pour valider le lettrage.' : '';
      report('');
    }

    function render() {
      const list = current();
      query('#mtChoice').hidden = !list.length;
      if (!list.length) {
        details.innerHTML = '<p class="hubEmpty">Aucune ligne disponible pour un nouveau lettrage sur cette période.</p>';
        return;
      }
      query('#mtSuggest').disabled = !suggest(list).length;
      details.innerHTML =
        '<div class="mtRows">' +
        list.map((r) =>
          '<label class="mtEntry"><input type="checkbox" value="' + esc(r.id) + '">' +
          '<span><b>' + esc(r.ref) + '</b><small>' + esc(r.journal) + ' · ' + dateText(r.date) + '</small></span>' +
          '<span class="mtLabel">' + esc(r.label) + '</span>' +
          '<span class="mtValue"><small>Débit</small>' + amount(r.debit) + '</span>' +
          '<span class="mtValue"><small>Crédit</small>' + amount(r.credit) + '</span></label>'
        ).join('') + '</div>' +
        '<div class="mtLine mtSummary"><dl>' +
        '<div><dt>Lignes</dt><dd id="mtCount"></dd></div>' +
        '<div><dt>Débit</dt><dd id="mtDebit"></dd></div>' +
        '<div><dt>Crédit</dt><dd id="mtCredit"></dd></div>' +
        '<div><dt>Écart</dt><dd id="mtDiff"></dd></div></dl>' +
        '<button type="button" class="btn primary" id="mtConfirm">Valider le lettrage</button></div>';
      details.onchange = totals;
      query('#mtConfirm').onclick = () => {
        try {
          const chosen = selected();
          check(chosen.every((r) => r && current().includes(r)), 'Sélection hors du compte choisi.');
          commit('glMatch', draft(chosen, accounts));
        } catch (e) { report(e.message); }
      };
      totals();
    }

    function commit(op, data) {
      const date = dateInput.value;
      check(isDate(date) && date >= from && date <= lastDate,
        'Saisissez une date dans la période, au plus tard aujourd’hui.');
      check(Sales.supply().matching === state, 'Le dossier a changé. Rouvrez le lettrage.');
      Sales.postSupply({ op, ref: Supply.next(op === 'glMatch' ? 'LT' : 'DL'), date, data });
      const previous = picker.value;
      refresh();
      const next = document.getElementById('mtParty');
      if (next && previous && [...next.options].some((o) => o.value === previous)) {
        next.value = previous;
        next.dispatchEvent(new Event('change'));
      }
      tell(op === 'glMatch' ? 'Lettrage enregistré.' : 'Délettrage enregistré.');
    }

    function history(group) {
      const undone = group.undo && group.undo.date <= to;
      const active = !undone && group.lines.every((r) => byId.get(r.id)?.letter === group.letter);
      const label = undone ? 'Délettré le ' + dateText(group.undo.date) :
        active ? 'Lettré' : 'Suspendu';
      const text = group.lines.map((s) => s.id.split('/')[1]).join(' · ');
      return '<div class="mtHistoryRow" data-mt-group="' + esc(group.ref) + '">' +
        '<span class="mtLetter">' + group.letter + '</span><div><b>' +
        esc(group.party) + ' · ' + group.account + '</b><small>' + dateText(group.date) +
        ' · ' + esc(group.ref) + ' · ' + esc(text) + '</small>' +
        (undone ? '<small>' + esc(group.undo.reason) + '</small>' : '') + '</div>' +
        '<div class="mtValue"><b>' + amount(sum(group.lines, (l) => BigInt(l.debit))) +
        '</b><small>' + label + '</small></div>' +
        (group.undo ? '' : '<details><summary>Délettrer</summary>' +
          '<label>Motif<input type="text" maxlength="160" placeholder="Indiquez le motif"></label>' +
          '<button type="button" class="btn" data-mt-undo="' + esc(group.ref) + '">Confirmer le délettrage</button></details>') +
        '</div>';
    }

    const groups = [...state.groups.values()].reverse().filter((g) =>
      g.date <= to && (g.date >= from || g.lines.some((s) => byId.has(s.id)) ||
        (g.undo && g.undo.date >= from && g.undo.date <= to)));
    const historyList = query('#mtHistory');
    historyList.innerHTML = groups.length ? groups.map(history).join('') :
      '<p class="hubEmpty">Aucun lettrage pour cette période.</p>';
    historyList.onclick = (event) => {
      const trigger = event.target.closest('button[data-mt-undo]');
      if (!trigger) return;
      try {
        const reason = trigger.closest('details').querySelector('input').value.trim();
        commit('glUnmatch', { source: trigger.dataset.mtUndo, reason });
      } catch (e) { report(e.message); }
    };

    picker.onchange = render;
    query('#mtSuggest').onclick = () => {
      const pair = suggest(current());
      for (const input of details.querySelectorAll('input'))
        input.checked = pair.some((r) => r.id === input.value);
      totals();
      status.textContent = 'Paire proposée par égalité des montants. Vérifiez les références avant de valider.';
    };
    render();
  }

  return { create, apply, annotate, draft, suggest, mount };
})();
