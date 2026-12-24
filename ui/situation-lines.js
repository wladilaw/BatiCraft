'use strict';
// FAC-011 / FAC-012. Le journal conserve les seuls cumuls. SalesBook
// établit la pièce, ventile la TVA et impute les acomptes à la validation.
const SituationLines = (() => {
  const fmt = (n, decimals = 2) => {
    const s = String(n).padStart(decimals + 1, '0');
    const tail = s.slice(-decimals).replace(/0+$/, '');
    return s.slice(0, -decimals) + (tail ? ',' + tail : '');
  };
  const caption = r => r.offsetOnly
    ? '<small class="slCaption">Poste intégralement compensé par les moins-values du devis · net nul</small>'
    : '<small class="slCaption">' + (r.reduction ? 'Moins-value · Cumul déduit' : 'Cumul') + ' · ' +
    fmt(r.fromBps) + ' % → ' + fmt(r.toBps) + ' %</small>';
  // Arrondir la déduction en valeur absolue avant de rétablir son signe.
  const part = (n, bps) => {
    const value = wasm.progress_at(n, bps);
    if (value === -(2n ** 63n)) throw Error('Montant ou avancement hors limites.');
    return value;
  };
  const rateOf = (value) => {
    const bps = scaled(value, 2);
    return bps < 0n || bps > 10000n ? null : Number(bps);
  };
  const button = (id, label) => '<button type="button" class="btn" id="' + id + '">' + label + '</button>';
  const input = (id, label, value, disabled = false) =>
    '<input id="' + id + '" type="text" inputmode="decimal" autocomplete="off" aria-label="' +
    esc(label) + '" value="' + value + '"' + (disabled ? ' disabled' : '') + '>';
  // Les notes occupent une position dans l'étude historique mais n'ont pas de taux à facturer.
  function studyRates(q, posts) {
    const study = Sales.supply()?.progress?.studies.get(q.ref);
    if (!study) return {};
    const v = study.pending || study.prior;
    if (v.extras.length || ['advance', 'paid', 'credit', 'prorata', 'direct'].some(k => BigInt(v[k])))
      return { issue: 'L’étude contient des avenants ou des ajustements. Renseignez les postes et vérifiez ces montants séparément.' };
    let match = false;
    try {
      match = JSON.stringify(study.base) === JSON.stringify(Progress.basis(q));
    } catch { /* Ne jamais reporter une base différente ou incomplète. */ }
    if (!match) return { issue: 'Le marché a changé depuis l’étude. Saisissez les cumuls ci-dessous.' };
    const rates = posts.map(p => Number(v.rates[p.index]));
    if (rates.some((p, i) => p < posts[i].before))
      return { issue: 'L’étude précède une situation déjà facturée. Ses taux ne sont plus applicables.' };
    return { rates };
  }
  let read;
  function mount(q, chain, refresh, prior = null, refreshDeduction) {
    read = null;
    const host = $('slEditor');
    host.hidden = !q;
    host.replaceChildren();
    host.oninput = null;
    modal.classList.remove('slDialog');
    if (!q) return;
    const global = $('progress'), fixed = !!chain?.lineBps;
    let fallback = global.value, added = prior?.extras?.slice() || [], edit, swap;
    // Garder les deux lignes solidaires dans le brouillon. Une fois la
    // situation validée les cumuls de retrait et de source sont définitifs.
    const pairs = new Map();
    let period = false;
    // Un taux saisi est un choix de l’utilisateur. Le taux suggéré au transfert
    // (souvent 100 %) ne doit pas solder d’office les postes du marché.
    let carryRate = prior && !prior.lineBps ? prior.bps : null;
    global.oninput = () => { if (!global.readOnly) carryRate = rateOf(global.value); };
    const kind = $('saleKind'), kindFixed = kind.disabled;
    host.innerHTML = '<div class="slTop"><label><input id="slMode" type="checkbox" aria-controls="slPanel"' +
      (fixed ? ' checked disabled' : prior?.lineBps ? ' checked' : '') + '> Avancement par poste</label>' +
      button('slSwap', 'Remplacer un poste') + button('slAdd', 'Ajouter un avenant') + '</div><div id="adEditor" hidden></div><div id="slPanel" hidden></div>';
    const mode = $('slMode'), panel = $('slPanel');
    const editor = $('adEditor');
    function lock() {
      mode.disabled = fixed || !!added.length || !editor.hidden;
      kind.disabled = kindFixed || !!added.length || !editor.hidden;
      $('slAdd').disabled = !editor.hidden || (chain?.extras?.length || 0) + added.length >= 50;
      $('slSwap').disabled = !editor.hidden || (chain?.extras?.length || 0) + added.length > 48;
      panel.inert = !editor.hidden;
    }
    function build(current = prior?.lineBps || [], market) {
      const { base, prior: before, previous, extras } = market ||
        SalesBook.amend(wasm, q, chain, added, $('saleDate').value);
      lock();
      const posts = [], groups = [];
      let index = 0;
      for (const [a, group] of q.groups.entries()) {
        if (group.option) continue;
        const lot = { title: group.name || 'Tranche ' + (a + 1), items: [] };
        for (const row of group.rows) {
          if (row.option) continue;
          const i = index++, r = base.rows[i];
          if (r.note) continue;
          const id = posts.length;
          lot.items.push(id);
          posts.push({ index: i, name: row.name, unit: row.unit, hidden: row.hidden,
            qty: scaled(row.q, 3), net: r.net - (r.share || 0n),
            before: before[id] });
        }
        if (lot.items.length) groups.push(lot);
      }
      if (!posts.length || posts.length > 1500) throw Error('Saisissez entre 1 et 1 500 postes retenus.');
      const study = extras.length ? {} : studyRates(q, posts);
      const initialCount = posts.length, frozen = chain?.extras?.length || 0;
      if (extras.length) {
        const lot = { title: 'Avenants au marché', items: [] };
        for (const [j, x] of extras.entries()) {
          const id = posts.length;
          lot.items.push(id);
          const row = base.rows[base.rows.length - extras.length + j];
          posts.push({ name: x.name, unit: x.unit, qty: scaled(x.q, 3), net: row.net,
            before: before[id], amendment: x, draft: j >= frozen ? j - frozen : null });
        }
        groups.push(lot);
      }
      const locked = new Set();
      for (const [minus, pair] of pairs) {
        const pos = added.indexOf(minus);
        if (pos < 0) continue;
        locked.add(pair.source);
        locked.add(initialCount + frozen + pos);
      }
      const rowHTML = i => {
        const p = posts[i];
        const extra = p.amendment;
        const start = pairs.has(added[p.draft]), end = pairs.has(added[p.draft - 1]) && p.draft != null;
        const actions = start ? '<div class="adActions">' + button('adRevise' + p.draft, 'Modifier le remplacement') +
          button('adUndo' + p.draft, 'Annuler le remplacement') + '</div>' :
          end ? '<small>Nouvelle prestation du remplacement</small>' :
          p.draft != null ? '<div class="adActions">' +
          button('adEdit' + p.draft, 'Modifier') + button('adRemove' + p.draft, 'Retirer') + '</div>' : '';
        const minus = extra?.reduction;
        return '<tr' + (minus ? ' class="adMinus"' : '') + '><th scope="row">' +
          (extra ? '<small>' + (minus ? 'Moins-value · ' : '') + esc(extra.ref) + ' · Accord du ' +
          dateText(extra.approved) + (p.draft != null ? ' · À intégrer' : '') + '</small>' : '') +
          esc(p.name) + (p.hidden ? ' · poste masqué au client' : '') +
          '<small>' + esc(fmt(p.qty, 3) + ' ' + p.unit) + ' · ' + monetary(p.net) + ' HT</small>' + actions + '</th>' +
          '<td>' + fmt(p.before) + ' %</td><td>' +
          input('slQty' + i, (minus ? 'Quantité déduite cumulée · ' : 'Quantité cumulée · ') +
            p.name, fmt(part(p.qty, p.before), 3), !p.qty || locked.has(i)) +
          '</td><td>' + input('slRate' + i, (minus ? 'Cumul déduit en % · ' : 'Cumul en % · ') +
            p.name, fmt(p.before), locked.has(i)) +
          '</td><td id="slNet' + i + '"></td></tr>';
      };
      panel.innerHTML = Addenda.recap(q, base, extras, previous, added.length, chain) +
        '<div class="slControls"><label>Saisie<select id="slBasis">' +
        '<option value="total">Cumul du chantier</option><option value="period">Cette période</option></select></label>' +
        '<label><span id="slTargetLabel">Cumul à appliquer (%)</span>' + input('slTarget', 'Cumul à appliquer (%)', '100') +
        '</label>' + button('slAll', 'Appliquer partout') + button('slReset', 'Revenir au précédent') +
        (study.rates ? button('slStudy', 'Reprendre l’étude') : '') + '</div>' +
        '<p id="slPeriodHelp" hidden>Saisissez uniquement ce qui a changé depuis la dernière situation. ' +
        'Le pourcentage porte sur le poste entier. Les quantités et les pourcentages déjà facturés s’ajoutent automatiquement.</p>' +
        '<p>La quantité est convertie en pourcentage au centième près. Le HT du poste tient compte des moins-values du devis. Les options non retenues sont exclues.</p>' +
        (prior?.extras?.some(x => x.reduction) ?
          '<p class="adLock">Situation reprise. Les retraits et les nouvelles prestations sont indépendants. Vérifiez les deux lignes de chaque remplacement et le cumul de l’ancien poste.</p>' : '') +
        (locked.size ? '<p class="adLock">Les postes remplacés et les retraits associés restent à 100 %. Les commandes groupées conservent ces cumuls.</p>' : '') +
        (extras.some(x => x.reduction) ?
          '<p>Sur les lignes de moins-value, le cumul indique la part déjà déduite, situation en cours comprise. Le bouton « Appliquer partout » ajuste aussi ces lignes.</p>' : '') +
        (study.rates ? '<p>La reprise compare les tranches, les désignations et les montants HT. Vérifiez les quantités, les unités et la TVA sur le devis actuel avant de valider.</p>' : '') +
        (study.issue ? '<p>' + esc(study.issue) + '</p>' : '') +
        '<div class="slTable" role="region" aria-label="Avancement des travaux" tabindex="0"><table>' +
        '<thead><tr><th>Travaux et marché</th><th>Précédent</th><th id="slQtyHead">Qté cumulée</th><th id="slRateHead">Cumul (%)</th><th>HT période</th></tr></thead>' +
        groups.map((group, a) => '<tbody><tr class="slGroup"><th scope="rowgroup" colspan="5"><div><span>' +
          esc(group.title) + '</span>' + button('slLot' + a, 'Appliquer à la tranche') +
          '</div></th></tr>' + group.items.map(rowHTML).join('') + '</tbody>').join('') +
        '</table></div><div id="slSummary" aria-live="polite"></div><p id="slNotice" role="status"></p><p id="slIssue" role="alert"></p>';
      const fields = posts.map((p, i) => ({ qty: $('slQty' + i), rate: $('slRate' + i), net: $('slNet' + i) }));
      const issue = $('slIssue'), notice = $('slNotice');
      const basis = $('slBasis');
      const shownRate = (p, value) => period ? value - p.before : value;
      const shownQty = (p, value) => part(p.qty, value) - (period ? part(p.qty, p.before) : 0n);
      function display(i) {
        const p = posts[i], f = fields[i];
        f.rate.value = fmt(shownRate(p, p.rate));
        f.qty.value = fmt(shownQty(p, p.rate), 3);
      }
      function update(i, fromQty) {
        const p = posts[i], f = fields[i];
        const value = fromQty ? scaled(f.qty.value, 3) : scaled(f.rate.value, 2);
        const rate = wasm.entry_rate(p.qty, p.before, value, (fromQty ? 2 : 0) + (period ? 1 : 0));
        const ok = rate >= 0;
        if (fromQty) f.rate.value = ok ? fmt(shownRate(p, rate)) : '';
        else f.qty.value = ok ? fmt(shownQty(p, rate), 3) : '';
        f.qty.setAttribute('aria-invalid', String(!ok));
        f.rate.setAttribute('aria-invalid', String(!ok));
        f.net.textContent = ok ? monetary(part(p.net, rate) - part(p.net, p.before)) : 'À vérifier';
        p.rate = ok ? rate : null;
        p.rounded = ok && fromQty && shownQty(p, rate) !== value;
      }
      function headings() {
        basis.value = period ? 'period' : 'total';
        $('slPeriodHelp').hidden = !period;
        $('slQtyHead').textContent = period ? 'Qté période' : 'Qté cumulée';
        $('slRateHead').textContent = period ? 'Période (%)' : 'Cumul (%)';
        const label = period ? 'Part de la période (%)' : 'Cumul à appliquer (%)';
        $('slTargetLabel').textContent = label;
        $('slTarget').setAttribute('aria-label', label);
        $('slTarget').value = period ? '' : '100';
        fields.forEach((f,i) => {
          const p = posts[i], minus = p.amendment?.reduction;
          const name = (minus ? ' à déduire' : '') + ' · ' + p.name;
          f.qty.setAttribute('aria-label', (period ? 'Quantité de la période' : 'Quantité cumulée') + name);
          f.rate.setAttribute('aria-label', (period ? 'Part de la période en %' : 'Cumul en %') + name);
        });
      }
      basis.oninput = () => {
        if (posts.some(p => p.rate == null)) {
          basis.value = period ? 'period' : 'total';
          issue.textContent = 'Corrigez la saisie en rouge avant de changer de mode.';
          return;
        }
        period = basis.value === 'period';
        headings();
        posts.forEach((p,i) => { display(i); p.rounded = false; });
        notice.textContent = 'Les cumuls et les montants de la situation sont conservés.';
      };
      function apply(indices, rates, msg) {
        issue.textContent = '';
        indices = indices.filter(i => !locked.has(i));
        if (indices.some(i => rates[i] == null || rates[i] < posts[i].before)) {
          issue.textContent = period
            ? 'La part de la période doit tenir dans le reste de chaque poste. Aucun poste modifié.'
            : 'Vérifiez le cumul à appliquer. Il doit être compris entre les cumuls précédents et 100 %. Aucun poste modifié.';
          return;
        }
        for (const i of indices) {
          fields[i].rate.value = fmt(shownRate(posts[i], rates[i]));
          update(i, false);
        }
        notice.textContent = msg;
        refresh();
      }
      const all = posts.map((p, i) => i);
      const spread = ids => {
        const value = scaled($('slTarget').value, 2);
        const rates = posts.map(p => wasm.entry_rate(p.qty, p.before, value, period ? 1 : 0));
        const count = ids.filter(i => !locked.has(i)).length;
        apply(ids, rates, (period ? 'Période appliquée à ' : 'Cumul appliqué à ') + count + ' poste(s).');
      };
      $('slAll').onclick = () => spread(all);
      $('slReset').onclick = () => apply(all, posts.map(p => p.before), 'Cumuls précédents rétablis.');
      if (study.rates) $('slStudy').onclick = () => apply(all, study.rates, 'Taux de la dernière étude repris. Vérifiez le montant avant de valider.');
      groups.forEach((g, a) => { $('slLot' + a).onclick = () => spread(g.items); });
      panel.oninput = e => {
        if (e.target === basis) return;
        const m = /^sl(Qty|Rate)(\d+)$/.exec(e.target.id);
        issue.textContent = notice.textContent = '';
        if (m) update(Number(m[2]), m[1] === 'Qty');
      };
      all.forEach(i => {
        fields[i].rate.value = fmt(shownRate(posts[i], current[i] ?? posts[i].before));
        update(i, false);
      });
      headings();
      function replace(next, revised, rates) {
        added = next;
        editor.hidden = true;
        editor.replaceChildren();
        build(rates, revised);
        refreshDeduction(revised.base);
        refresh();
      }
      function snapshot() {
        if (!posts.some(p => p.rate == null)) return posts.map(p => p.rate);
        issue.textContent = 'Corrigez les cumuls invalides avant de modifier les avenants.';
        return null;
      }
      edit = index => {
        const rates = snapshot();
        if (!rates) return;
        const position = initialCount + frozen + index;
        Addenda.edit({ q, chain, added, index, rate: rates[position] ?? 0,
          done(next, revised, bps) {
            rates[position] = bps;
            replace(next, revised, rates);
            $('slRate' + position).focus();
          },
          cancel() {
            editor.hidden = true;
            editor.replaceChildren();
            lock();
            refresh();
            $('slAdd').focus();
          },
        });
        lock();
        refresh();
      };
      swap = (index = added.length) => {
        const rates = snapshot();
        if (!rates) return;
        const previous = pairs.get(added[index]);
        const position = initialCount + frozen + index;
        const rest = added.slice();
        let draft;
        if (previous) {
          // Réouvrir sans modifier le brouillon. Une annulation ou une
          // erreur conserve l'ancienne paire et tous les autres cumuls.
          draft = {source:previous.source, item:added[index+1], rate:rates[position+1]};
          rates[previous.source] = previous.previous;
          rates.splice(position,2);
          rest.splice(index,2);
        }
        Addenda.swap({ q, chain, added:rest, rates, draft,
          done({ next, market, current, preview }, source) {
            if (previous) {
              // L'assistant prépare sa paire en fin de liste. Restaurer
              // l'ordre initial des postes et vérifier le marché avant écriture.
              next.splice(index,0,...next.splice(-2));
              current.splice(position,0,...current.splice(-2));
              market = SalesBook.amend(wasm,q,chain,next,$('saleDate').value);
              SalesBook.lineProgress(market.base.rows,current,market.previous);
              pairs.delete(added[index]);
            }
            pairs.set(preview.minus, { source, previous: rates[source] });
            replace(next, market, current);
            $('slRate' + (position + 1)).focus();
          },
          cancel() {
            editor.hidden = true;
            editor.replaceChildren();
            lock();
            refresh();
            $(previous ? 'adRevise' + index : 'slSwap').focus();
          },
        });
        lock();
        refresh();
      };
      added.forEach((item, i) => {
        if (pairs.has(added[i - 1])) return;
        if (pairs.has(item)) {
          $('adRevise' + i).onclick = () => swap(i);
          $('adUndo' + i).onclick = () => {
            const rates = snapshot();
            if (!rates) return;
            const pair = pairs.get(item);
            rates[pair.source] = pair.previous;
            rates.splice(initialCount + frozen + i, 2);
            const next = added.slice();
            next.splice(i, 2);
            try {
              const market = SalesBook.amend(wasm, q, chain, next, $('saleDate').value);
              pairs.delete(item);
              replace(next, market, rates);
              $('slRate' + pair.source).focus();
            } catch (e) { issue.textContent = e.message; }
          };
          return;
        }
        $('adEdit' + i).onclick = () => edit(i);
        $('adRemove' + i).onclick = () => {
          const rates = snapshot();
          if (!rates) return;
          const next = added.filter((_, n) => n !== i);
          rates.splice(initialCount + frozen + i, 1);
          try {
            replace(next, SalesBook.amend(wasm, q, chain, next, $('saleDate').value), rates);
          } catch (e) { issue.textContent = e.message; }
        };
      });
      read = () => {
        global.value = '';
        const summary = $('slSummary');
        summary.replaceChildren();
        if (!editor.hidden) throw Error('Intégrez le poste ou annulez sa saisie avant de valider la situation.');
        const bad = posts.find(p => p.rate == null);
        if (bad) throw Error(period
          ? 'Vérifiez « ' + bad.name + ' ». La période ne peut pas dépasser les ' + fmt(10000-bad.before) + ' % restants.'
          : 'Vérifiez le cumul de « ' + bad.name + ' ». Il doit respecter la situation précédente et le marché.');
        const lineBps = posts.map(p => p.rate);
        let beforeHT = 0n, currentHT = 0n, totalHT = 0n;
        for (const p of posts) {
          beforeHT += part(p.net, p.before);
          currentHT += part(p.net, p.rate);
          totalHT += p.net;
        }
        const cell = (label,n) => '<span>' + label + '<b>' + monetary(n) + '</b></span>';
        summary.innerHTML = cell('Précédent HT',beforeHT) + cell('Période HT',currentHT-beforeHT) +
          cell('Cumul HT',currentHT) + cell('Reste au marché HT',totalHT-currentHT);
        if ([...locked].some(i => lineBps[i] !== 10000))
          throw Error('Vérifiez les deux cumuls de compensation du remplacement.');
        const bps = SalesBook.lineProgress(base.rows, lineBps, previous);
        global.value = fmt(bps);
        if (!posts.some(p => p.rate > p.before && p.net > 0n)) throw Error('Augmentez le cumul d’au moins un poste facturable.');
        const approx = posts.find(p => p.rounded);
        if (approx) notice.textContent = 'Quantité arrondie pour « ' + approx.name + ' ». Le calcul utilise ' + fmt(approx.rate) + ' %.';
        return added.length ? { lineBps, bps, extras: added } : { lineBps, bps };
      };
    }
    function toggle() {
      const on = mode.checked;
      modal.classList.toggle('slDialog', on);
      panel.hidden = !on;
      global.readOnly = on;
      if (!on) { global.value = fallback; return; }
      fallback = global.value;
      if (!read || carryRate != null) {
        try {
          if (carryRate == null) build();
          else {
            const market = SalesBook.amend(wasm, q, chain, added, $('saleDate').value);
            build(market.prior.map(() => carryRate), market);
            carryRate = null;
          }
        } catch (e) {
          read = edit = swap = null;
          global.value = '';
          panel.textContent = e.message;
        }
      }
    }
    $('slSwap').onclick = () => {
      if (!mode.checked) { mode.checked = true; toggle(); }
      if (swap) swap();
    };
    $('slAdd').onclick = () => {
      if (!mode.checked) { mode.checked = true; toggle(); }
      if (edit) edit(added.length);
    };
    mode.oninput = toggle;
    if (mode.checked) toggle();
  }
  function entry() {
    if (!read) throw Error('Vérifiez les lignes du devis avant de préparer la situation détaillée.');
    return read();
  }
  return { mount, entry, caption };
})();
