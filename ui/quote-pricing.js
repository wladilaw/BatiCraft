'use strict';
// DEV-006 / DEV-028. La feuille de vente travaille sur les postes retenus.
// Les coûts restent internes. Seuls les prix unitaires cochés sont modifiés.
const QuotePricing = (() => {
  const {check, sum} = SalesBook;
  const max = 9007199254740991n;
  const titleOf = (g, a) => [...(g.path || []), g.name].filter(Boolean).join(' › ') || 'Lot ' + (a + 1);
  function subtotal(items) {
    const missing = items.filter(x => !x.cost).length;
    const known = sum(items, x => x.cost?.[3] ?? 0n);
    const net = sum(items, x => x.net);
    return {
      net, missing, known,
      margin: missing ? null : net - known,
      losses: items.filter(x => x.margin !== null && x.margin < 0n).length,
    };
  }
  function evaluate(q) {
    check(!q.direct && valid(q), 'Vérifiez les lignes du devis.');
    const {ht, gross} = Variants.totals(q);
    const items = [], lots = [];
    q.groups.forEach((g, a) => {
      if (g.option) return;
      const lines = [];
      g.rows.forEach((row, b) => {
        if (row.option || Texts.isText(row)) return;
        const cost = costOf(row);
        const reason = !cost ? 'Coût à compléter' : !cost[3] ? 'Revient nul' :
          scaled(row.disc,2) === 10000n ? 'Remise intégrale' : '';
        const item = {a, b, row, cost, reason, id: a + '-' + b, price: scaled(row.price,2),
          tax: France.tax(q,row), sale: Variants.net(row)};
        lines.push(item);
        items.push(item);
      });
      if (lines.length) lots.push({a, title: titleOf(g,a), lines});
    });
    check(items.length, 'Ajoutez au moins une prestation hors option sur le devis.');
    // Même ventilation au centime par taux que les situations de travaux.
    const allocated = items.map(x => ({tax:x.tax, row:{net:x.sale}}));
    SalesBook.allocate(q, allocated);
    items.forEach((x,i) => {
      x.net = BigInt(allocated[i].row.net);
      x.margin = x.cost ? x.net - x.cost[3] : null;
    });
    const total = subtotal(items);
    check(total.net === ht && total.known <= max, 'Vérifiez les prix de vente et les coûts du devis.');
    return {items, lots, ht, gross, total, deduction:sum(items, x => x.sale) - ht};
  }
  function criteria(input) {
    if (input.mode === 'margin' || input.mode === 'markup') {
      const rate = scaled(input.margin, 2);
      if (input.mode === 'margin')
        check(rate >= 0n && rate < 10000n, 'Indiquez une marge sur vente de 0 à 99,99 %.');
      else check(rate >= 0n, 'Indiquez un bénéfice positif ou nul avec deux décimales au maximum.');
      return [input.mode === 'margin' ? 0 : 2, rate, 0n, 0n];
    }
    check(input.mode === 'coefficients', 'Choisissez une méthode de calcul.');
    const factors = costKeys.map(k => scaled(input[k], 4));
    check(factors.every(n => n > 0n), 'Chaque coefficient doit être positif, avec quatre décimales au maximum.');
    return [1, ...factors];
  }
  function targetOf(x, rule) {
    const target = wasm.quote_target(...x.cost.slice(0,3), ...rule);
    check(target > 0n, 'Objectif de vente hors limites pour « ' + x.row.name + ' ».');
    return target;
  }
  function below(before, input) {
    const rule = criteria(input);
    return before.items.filter(x => !x.reason && x.sale < targetOf(x,rule)).map(x => x.id);
  }
  function propose(x, target) {
    const qty = scaled(x.row.q, 3), discount = scaled(x.row.disc, 2);
    const price = wasm.quote_price(qty, discount, target);
    check(price > 0n && wasm.variant_net(qty, price, discount) >= target,
      'Prix unitaire hors limites pour « ' + x.row.name + ' ».');
    return price;
  }
  function plan(q, input, before = evaluate(q)) {
    const rule = criteria(input);
    const groups = q.groups.map(g => ({...g, rows:[...g.rows]}));
    const selected = new Set(input.selected), targets = new Map();
    let changes = 0;
    for (const x of before.items) {
      if (!selected.delete(x.id)) continue;
      check(!x.reason, 'Poste indisponible pour le calcul des prix.');
      const target = targetOf(x, rule);
      targets.set(x.id,target);
      const price = propose(x,target);
      if (price === x.price || (input.onlyRaise && price < x.price)) continue;
      groups[x.a].rows[x.b] = {...x.row, price:Supply.eur(price)};
      changes++;
    }
    check(!selected.size, 'La sélection ne correspond plus au devis.');
    const after = changes ? evaluate({...q, groups}) : before;
    // Une déduction répartie peut ramener la vente nette sous l’objectif
    // malgré le prix proposé. Le devis n’est jamais renchéri en silence.
    const shortfalls = after.items.filter(x => targets.has(x.id) && x.net < targets.get(x.id));
    return {before, after, groups, changes, shortfalls, targets};
  }
  function draft(q) {
    const s = Sales.supply();
    return !Sales.locked(q) && !q.direct && !q.corrects && !q.france?.contract?.signed && Quotes.stateOf(q) === 'draft' &&
      !Choices.linkedWork(s,q.ref) && !s.touches?.has('quote:' + q.ref) &&
      !s.advanceRefs?.has(q.ref) && !Advances.pending(q).length;
  }
  function commit(q, original, input) {
    check(doc === q && docs.includes(q) && draft(q) && JSON.stringify(q) === original,
      'Le devis a changé ou il est engagé. Rouvrez la simulation.');
    const result = plan(q, input);
    check(result.changes, 'Aucun prix à modifier.');
    const saved = {groups:q.groups, past:past.slice(), future, editing};
    remember();
    q.groups = result.groups;
    if (!storeDoc()) {
      q.groups = saved.groups;
      ({past, future, editing} = saved);
      $('undo').disabled = !past.length;
      $('redo').disabled = !future.length;
      throw Error('Enregistrement impossible. Les prix et l’historique n’ont pas été modifiés.');
    }
    return result.changes;
  }
  const money = n => n == null ? '—' : monetary(n);
  const rate = (s,field=0) => s.missing ? '—' : formatRate(wasm.ratio(s.known, s.net, field));
  const signed = n => (n > 0n ? '+' : '') + money(n);
  function summary({before:b, after:a}) {
    const card = (name, old, updated) => '<div><span>' + name + '</span><b>' + updated +
      '</b><small>Avant · ' + old + '</small></div>';
    return card('Vente nette HT',money(b.ht),money(a.ht)) +
      card('Marge nette HT',money(b.total.margin),money(a.total.margin)) +
      card('Marge sur vente',rate(b.total),rate(a.total)) +
      card('Bénéfice sur coût',rate(b.total,1),rate(a.total,1)) +
      card('Devis TTC',money(b.gross),money(a.gross));
  }
  function lineHTML(x, editable) {
    const r = x.row, id = x.id, name = r.name || r.ref || 'Poste sans nom';
    const meta = esc(r.q + ' ' + r.unit + ' · Remise ' + r.disc + ' %') +
      (r.hidden ? ' · Masqué au client' : '');
    const expense = x.cost ? money(x.cost[3]) : editable
      ? btn('priceRow','Compléter','','qpLink','data-pos="' + x.a + ',' + x.b + '"')
      : 'Inconnu';
    const details = x.cost ? '<small>' + x.cost.slice(0,3).map(amt).join(' / ') + '</small>' : '';
    return '<tr><th scope="row"><label><input type="checkbox" class="qpPick" data-item="' + id + '"' +
      (x.reason ? ' disabled' : '') + '><span>' + esc(name) + '<small>' + meta + '</small>' +
      (x.reason ? '<small class="qpReason">' + x.reason + '</small>' : '') + '</span></label></th>' +
      '<td>' + expense + details + '</td><td>' + money(x.price) + '</td>' +
      '<td id="qpPrice' + id + '"></td><td id="qpNet' + id + '"></td>' +
      '<td' + (x.margin < 0n ? ' class="qpLoss"' : '') + '>' + money(x.margin) +
      '</td><td id="qpMargin' + id + '"></td></tr>';
  }
  function table(before, editable) {
    return '<div class="qpScroll" role="region" aria-label="Prix par lot et par poste" tabindex="0">' +
      '<table><thead><tr><th>Travaux retenus</th><th>Revient HT<small>Fournitures / Pose / Frais</small></th>' +
      '<th>PU actuel</th><th>PU proposé</th><th>Vente nette</th><th>Marge initiale</th><th>Marge prévue</th></tr></thead>' +
      before.lots.map(lot => {
        const s = subtotal(lot.lines);
        return '<tbody><tr class="qpLot"><th scope="rowgroup"><label><input type="checkbox" id="qpLot' + lot.a +
          '"' + (lot.lines.every(x => x.reason) ? ' disabled' : '') + '>' +
          esc(lot.title) + '</label></th><td>' + (s.missing ? 'Incomplet' : money(s.known)) +
          '</td><td colspan="2"></td><td id="qpLotNet' + lot.a + '"></td><td>' + money(s.margin) +
          '</td><td id="qpLotMargin' + lot.a + '"></td></tr>' +
          lot.lines.map(x => lineHTML(x,editable)).join('') + '</tbody>';
      }).join('') + '</table></div>';
  }
  const field = (k,label,v) => '<label>' + label + '<input id="qp-' + k + '" value="' +
    v + '" inputmode="decimal" maxlength="17"></label>';
  function open(q) {
    const before = evaluate(q), original = JSON.stringify(q), editable = draft(q);
    show('Prix et marges · ' + q.ref,
      '<div id="qpPanel"><div class="qpToolbar"><b>' + esc(q.title) + '</b><span>Étude interne · Hors options</span></div>' +
      (!editable ? '<div class="qpRead">Devis engagé ou suivi. Créez un indice pour réviser les prix. ' +
        btn('reviseQuote','Nouvel indice','','btn','data-key="' + esc(q.ref) + '"') + '</div>' : '') +
      '<div class="qpControls"><label>Méthode<select id="qpMode"><option value="margin">Marge sur vente</option>' +
      '<option value="markup">Bénéfice sur coût</option>' +
      '<option value="coefficients">Coefficients de vente</option></select></label>' +
      '<div id="qpTarget">' + field('margin','Objectif (%)','25') + '</div><div id="qpFactors" hidden>' +
      field('supplies','Fournitures ×','1,25') + field('labour','Pose ×','1,35') + field('fees','Frais ×','1') +
      '</div><label class="qpTick"><input type="checkbox" id="qpRaise" checked>Ne pas baisser les prix</label></div>' +
      '<p><span id="qpMethod"></span> La cible s’applique à chaque poste coché après remise et avant moins-values. Les ventes et marges affichées intègrent les déductions par taux de TVA.</p>' +
      '<div class="qpToolbar"><div><button class="btn" type="button" id="qpAll">Tout cocher</button> ' +
      '<button class="btn" type="button" id="qpBelow">Sous l’objectif</button> ' +
      '<button class="btn" type="button" id="qpLosses">Sous le revient</button> ' +
      '<button class="btn" type="button" id="qpClear">Décocher</button></div><span id="qpScope"></span></div>' +
      table(before,editable) + '<p>Revient connu · ' + money(before.total.known) +
      ' HT · Moins-values · ' + money(before.deduction) + ' HT' +
      (before.total.missing ? ' · ' + before.total.missing +
        ' coût(s) à compléter. La marge totale reste masquée.' : '') +
      '</p><div id="qpSummary"></div><div id="qpError" role="alert"></div><div id="qpStatus" role="status"></div>' +
      '<p id="qpWarning" role="status" hidden></p>' +
      (editable ? '<div class="qpToolbar"><label class="qpTick"><input type="checkbox" id="qpConfirm">' +
        'Je confirme les nouveaux prix unitaires.</label><button class="btn primary" id="qpApply" type="button" disabled>' +
        'Appliquer les prix</button></div>' : '') + '</div>');
    modal.className = 'qpDialog';
    const mode = $('qpMode'), confirm = $('qpConfirm'), apply = $('qpApply');
    const boxes = new Map([...modal.querySelectorAll('.qpPick')].map(b => [b.dataset.item,b]));
    const cells = modal.querySelectorAll('#qpPanel td[id]');
    function inputs() {
      const selected = [...boxes].filter(([,box]) => box.checked).map(([id]) => id);
      return {selected, mode:mode.value, onlyRaise:$('qpRaise').checked,
        ...Object.fromEntries(['margin', ...costKeys].map(k => [k,$('qp-' + k).value]))};
    }
    function fill(id, n, changed = false) {
      const el = $(id);
      el.textContent = money(n);
      el.className = n < 0n ? 'qpLoss' : changed ? 'qpChanged' : '';
    }
    function refresh() {
      if (editable) { confirm.checked = false; apply.disabled = confirm.disabled = true; }
      $('qpTarget').hidden = mode.value === 'coefficients';
      $('qpMethod').textContent = mode.value === 'margin'
        ? 'La marge est rapportée à la vente HT. Avec un coût de 100 €, une marge de 20 % exige 125 € de vente.'
        : mode.value === 'markup'
          ? 'Le bénéfice est rapporté au coût. Avec un coût de 100 €, un bénéfice de 20 % exige 120 € de vente.'
          : 'Chaque coefficient multiplie le coût de sa catégorie.';
      $('qpWarning').hidden = true;
      $('qpFactors').hidden = mode.value !== 'coefficients';
      $('qpError').textContent = $('qpStatus').textContent = '';
      for (const lot of before.lots) {
        const selectable = lot.lines.filter(x => !x.reason);
        const count = selectable.filter(x => boxes.get(x.id).checked).length;
        const checkbox = $('qpLot' + lot.a);
        checkbox.checked = count > 0 && count === selectable.length;
        checkbox.indeterminate = count > 0 && count < selectable.length;
      }
      const input = inputs();
      $('qpScope').textContent = input.selected.length + ' sélection(s) · ' +
        before.total.losses + ' poste(s) initialement sous le revient';
      try {
        const result = plan(q,input,before), after = result.after;
        after.items.forEach((x,i) => {
          fill('qpPrice' + x.id,x.price,x.price !== before.items[i].price);
          fill('qpNet' + x.id,x.net);
          fill('qpMargin' + x.id,x.margin);
          const target = result.targets.get(x.id);
          if (target && x.net < target) {
            const note = document.createElement('small');
            note.className = 'qpReason';
            note.textContent = 'Écart à la cible ' + money(x.net - target);
            $('qpNet' + x.id).append(note);
          }
        });
        for (const lot of after.lots) {
          const s = subtotal(lot.lines);
          fill('qpLotNet' + lot.a,s.net);
          fill('qpLotMargin' + lot.a,s.margin);
        }
        $('qpSummary').innerHTML = summary(result);
        $('qpStatus').textContent = result.changes + ' prix modifié(s) · Écart TTC ' + signed(after.gross - before.gross) +
          ' · ' + after.total.losses + ' poste(s) sous le revient après simulation.';
        if (result.shortfalls.length) {
          $('qpWarning').textContent = result.shortfalls.length +
            ' poste(s) coché(s) sous l’objectif après les moins-values. Vérifiez la colonne Vente nette.';
          $('qpWarning').hidden = false;
        }
        if (editable) confirm.disabled = !result.changes;
      } catch (error) {
        for (const cell of cells) cell.textContent = '—';
        $('qpSummary').replaceChildren();
        $('qpError').textContent = error.message;
      }
    }
    function select(filter) {
      for (const x of before.items) boxes.get(x.id).checked = !x.reason && filter(x);
      refresh();
    }
    $('qpAll').onclick = () => select(() => true);
    $('qpClear').onclick = () => select(() => false);
    $('qpLosses').onclick = () => select(x => x.margin < 0n);
    $('qpBelow').onclick = () => {
      try {
        const ids = new Set(below(before,inputs()));
        select(x => ids.has(x.id));
      } catch (error) {
        refresh();
        if (editable) apply.disabled = confirm.disabled = true;
        $('qpError').textContent = error.message;
      }
    };
    before.lots.forEach(lot => {
      const checkbox = $('qpLot' + lot.a);
      checkbox.oninput = () => {
        for (const x of lot.lines) if (!x.reason) boxes.get(x.id).checked = checkbox.checked;
      };
    });
    $('qpPanel').oninput = e => {
      if (e.target === confirm) apply.disabled = !confirm.checked || confirm.disabled;
      else refresh();
    };
    if (editable) apply.onclick = () => {
      try {
        check(confirm.checked && !confirm.disabled, 'Confirmez les prix avant application.');
        const count = commit(q,original,inputs());
        closePanel();
        render();
        tell(count + ' prix révisé(s). Annuler rétablit les prix en une fois.');
      } catch (error) {
        apply.disabled = confirm.disabled = true;
        $('qpError').textContent = error.message;
      }
    };
    refresh();
  }
  function handle(k) {
    if (k !== 'quotePricing') return false;
    try { open(doc); } catch (error) { tell(error.message); }
    return true;
  }
  return {handle, evaluate, plan, below, commit, draft};
})();
