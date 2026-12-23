'use strict';
// FAC-011 / FAC-012. Les valeurs modifiables sont des cumuls. Seul SalesBook
// établit la pièce, ventile la TVA et impute les acomptes à la validation.
const SituationLines = (() => {
  const fmt = (n, decimals = 2) => {
    const s = String(n).padStart(decimals + 1, '0');
    const tail = s.slice(-decimals).replace(/0+$/, '');
    return s.slice(0, -decimals) + (tail ? ',' + tail : '');
  };
  const caption = r => r.offsetOnly
    ? '<small class="slCaption">Poste intégralement compensé par les moins-values du devis · net nul</small>'
    : '<small class="slCaption">Cumul · ' +
    fmt(r.fromBps) + ' % → ' + fmt(r.toBps) + ' %</small>';
  const part = (n, bps) => (n * BigInt(bps) + 5000n) / 10000n;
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
  function mount(q, chain, refresh, prior = null) {
    read = null;
    const host = $('slEditor');
    host.hidden = !q;
    host.replaceChildren();
    host.oninput = null;
    modal.classList.remove('slDialog');
    if (!q) return;
    const global = $('progress'), fixed = !!chain?.lineBps;
    let fallback = global.value;
    host.innerHTML = '<div class="slTop"><label><input id="slMode" type="checkbox" aria-controls="slPanel"' +
      (fixed ? ' checked disabled' : prior?.lineBps ? ' checked' : '') + '> Avancement par poste</label>' +
      '<span>Quantités réalisées ou pourcentages cumulés par tranche</span></div><div id="slPanel" hidden></div>';
    const mode = $('slMode'), panel = $('slPanel');
    function build() {
      const base = chain?.base || SalesBook.quotation(wasm, q);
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
            before: chain?.lineBps?.[id] ?? chain?.progress ?? 0 });
        }
        if (lot.items.length) groups.push(lot);
      }
      if (!posts.length || posts.length > 1500) throw Error('Saisissez entre 1 et 1 500 postes retenus.');
      const study = studyRates(q, posts);
      const rowHTML = i => {
        const p = posts[i];
        return '<tr><th scope="row">' + esc(p.name) + (p.hidden ? ' · poste masqué au client' : '') +
          '<small>' + esc(fmt(p.qty, 3) + ' ' + p.unit) + ' · ' + monetary(p.net) + ' HT</small></th>' +
          '<td>' + fmt(p.before) + ' %</td><td>' +
          input('slQty' + i, 'Quantité cumulée · ' + p.name, fmt(part(p.qty, p.before), 3), !p.qty) +
          '</td><td>' + input('slRate' + i, 'Cumul en % · ' + p.name, fmt(p.before)) +
          '</td><td id="slNet' + i + '"></td></tr>';
      };
      panel.innerHTML =
        '<div class="slControls"><label>Cumul à appliquer (%) ' + input('slTarget', 'Cumul à appliquer (%)', '100') +
        '</label>' + button('slAll', 'Appliquer partout') + button('slReset', 'Revenir au précédent') +
        (study.rates ? button('slStudy', 'Reprendre l’étude') : '') + '</div>' +
        '<p>La quantité est convertie en pourcentage au centième près. Le HT du poste tient compte des moins-values du devis. Les options non retenues sont exclues.</p>' +
        (study.rates ? '<p>La reprise compare les tranches, les désignations et les montants HT. Vérifiez les quantités, les unités et la TVA sur le devis actuel avant de valider.</p>' : '') +
        (study.issue ? '<p>' + esc(study.issue) + '</p>' : '') +
        '<div class="slTable" role="region" aria-label="Avancement des travaux" tabindex="0"><table>' +
        '<thead><tr><th>Travaux et marché</th><th>Précédent</th><th>Qté cumulée</th><th>Cumul (%)</th><th>HT période</th></tr></thead>' +
        groups.map((group, a) => '<tbody><tr class="slGroup"><th scope="rowgroup" colspan="5"><div><span>' +
          esc(group.title) + '</span>' + button('slLot' + a, 'Appliquer à la tranche') +
          '</div></th></tr>' + group.items.map(rowHTML).join('') + '</tbody>').join('') +
        '</table></div><p id="slNotice" role="status"></p><p id="slIssue" role="alert"></p>';
      const fields = posts.map((p, i) => ({ qty: $('slQty' + i), rate: $('slRate' + i), net: $('slNet' + i) }));
      const issue = $('slIssue'), notice = $('slNotice');
      function update(i, fromQty) {
        const p = posts[i], f = fields[i];
        let rate;
        if (fromQty) {
          const n = scaled(f.qty.value, 3);
          rate = n < 0n || n > p.qty || !p.qty ? null : Number((n * 10000n + p.qty / 2n) / p.qty);
          // Ne pas solder un poste par arrondi si la quantité n'est pas terminée.
          if (rate === 10000 && n < p.qty) rate = 9999;
          if (n < part(p.qty, p.before)) rate = null;
          f.rate.value = rate == null ? '' : fmt(rate);
        } else {
          rate = rateOf(f.rate.value);
          f.qty.value = rate == null ? '' : fmt(part(p.qty, rate), 3);
        }
        const ok = rate != null && rate >= p.before;
        f.qty.setAttribute('aria-invalid', String(!ok));
        f.rate.setAttribute('aria-invalid', String(!ok));
        f.net.textContent = ok ? monetary(part(p.net, rate) - part(p.net, p.before)) : 'À vérifier';
        p.rate = ok ? rate : null;
        p.rounded = ok && fromQty && part(p.qty, rate) !== scaled(f.qty.value, 3);
      }
      function apply(indices, rates, msg) {
        issue.textContent = '';
        if (indices.some(i => rates[i] == null || rates[i] < posts[i].before)) {
          issue.textContent = 'Vérifiez le cumul à appliquer. Il doit être compris entre les cumuls précédents et 100 %. Aucun poste modifié.';
          return;
        }
        for (const i of indices) {
          fields[i].rate.value = fmt(rates[i]);
          update(i, false);
        }
        notice.textContent = msg;
        refresh();
      }
      const all = posts.map((p, i) => i);
      const spread = ids => apply(ids, posts.map(() => rateOf($('slTarget').value)), 'Cumul appliqué à ' + ids.length + ' poste(s).');
      $('slAll').onclick = () => spread(all);
      $('slReset').onclick = () => apply(all, posts.map(p => p.before), 'Cumuls précédents rétablis.');
      if (study.rates) $('slStudy').onclick = () => apply(all, study.rates, 'Taux de la dernière étude repris. Vérifiez le montant avant de valider.');
      groups.forEach((g, a) => { $('slLot' + a).onclick = () => spread(g.items); });
      panel.oninput = e => {
        const m = /^sl(Qty|Rate)(\d+)$/.exec(e.target.id);
        issue.textContent = notice.textContent = '';
        if (m) update(Number(m[2]), m[1] === 'Qty');
      };
      all.forEach(i => {
        if (prior?.lineBps) fields[i].rate.value = fmt(prior.lineBps[i]);
        update(i, false);
      });
      read = () => {
        global.value = '';
        const bad = posts.find(p => p.rate == null);
        if (bad) throw Error('Vérifiez le cumul de « ' + bad.name + ' ». Il doit respecter la situation précédente et le marché.');
        const lineBps = posts.map(p => p.rate);
        const bps = SalesBook.lineProgress(base.rows, lineBps, chain?.progress || 0);
        global.value = fmt(bps);
        if (!posts.some(p => p.rate > p.before && p.net > 0n)) throw Error('Augmentez le cumul d’au moins un poste facturable.');
        const approx = posts.find(p => p.rounded);
        if (approx) notice.textContent = 'Quantité arrondie pour « ' + approx.name + ' ». Le calcul utilise ' + fmt(approx.rate) + ' %.';
        return { lineBps, bps };
      };
    }
    function toggle() {
      const on = mode.checked;
      modal.classList.toggle('slDialog', on);
      panel.hidden = !on;
      global.readOnly = on;
      if (!on) { global.value = fallback; return; }
      fallback = global.value;
      if (!read) {
        try { build(); }
        catch (e) {
          global.value = '';
          panel.textContent = e.message;
        }
      }
    }
    mode.oninput = toggle;
    if (mode.checked) toggle();
  }
  function entry() {
    if (!read) throw Error('Vérifiez les lignes du devis avant de préparer la situation détaillée.');
    return read();
  }
  return { mount, entry, caption };
})();
