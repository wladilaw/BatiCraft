'use strict';
// DEV-017 à 019. Simulation de prix du devis. Les prix de vente proposés
// sont relus par le moteur de devis avant toute modification des lignes.
const Adjust = (() => {
  const max = 9007199254740991n,
    divisor = 1000n * 10000n,
    precision = 1000000n;
  const check = (ok, message) => {
    if (!ok) throw Error(message);
  };
  const round = (n, d) => (n + d / 2n) / d;
  const sum = (rows, value) => rows.reduce((n, x) => n + value(x), 0n);
  const net = (x, p) => round(x.weight * p, divisor);
  const rate = (n) =>
    String(n / precision) +
    ',' +
    String(n % precision)
      .padStart(6, '0')
      .replace(/0{1,4}$/, '');
  const label = (x) => x.a + 1 + '.' + (x.b + 1) + ' · ' + (x.row.name || x.row.ref || 'Poste');
  const money = (raw, field) => {
    const value = scaled(raw || '0', 2);
    check(
      value >= 0n,
      field + ' · Utilisez un montant positif ou nul avec deux décimales au maximum.',
    );
    return value;
  };
  function criteria(input) {
    const mode = input.mode || 'factor';
    check(['factor', 'total', 'net'].includes(mode), 'Choisissez une méthode d’actualisation.');
    const post = money(input.post, 'Poste complémentaire');
    check(
      !post || mode !== 'net',
      'Avec un poste complémentaire, choisissez le HT avant poste ou un coefficient pour actualiser les prix.',
    );
    const fee = money(input.fee, 'Frais par unité');
    const escompte = money(input.escompte, 'Escompte');
    check(escompte <= 10000n, 'L’escompte ne peut pas dépasser 100 %.');
    const granted = input.granted ? escompte : 0n;
    const target = mode === 'factor' ? null : scaled(input.target || '', 2);
    if (target !== null)
      check(target > 0n, 'Indiquez un montant HT à atteindre, positif et en centimes.');
    const factor = mode === 'factor' ? scaled(input.factor ?? '1', 6) : null;
    if (factor !== null)
      check(factor > 0n, 'Saisissez un coefficient positif avec six décimales au maximum.');
    check(
      mode !== 'net' || granted < 10000n,
      'Un escompte intégral est incompatible avec un objectif net positif.',
    );
    const goal = mode === 'net' ? round(target * 10000n, 10000n - granted) : target;
    return {
      mode,
      fee,
      escompte,
      granted,
      goal,
      factor,
      post: input.kind === 'add' ? post : -post,
    };
  }
  // Pour corriger les centimes dus à l'arrondi du prix unitaire, tenter une
  // seule ligne. Privilégier la quantité 1, puis le plus gros poste. Un prix
  // à davantage de décimales ne serait pas reproductible dans le devis.
  function reconcile(rows, goal, min, stage) {
    const difference = goal - sum(rows, (x) => net(x, x.proposed));
    if (!difference) return null;
    const sorted = [...rows].sort((a, b) => {
      const first = Number(b.qty === 1000n) - Number(a.qty === 1000n);
      return first || (a.base > b.base ? -1 : a.base < b.base ? 1 : 0);
    });
    for (const x of sorted) {
      const target = net(x, x.proposed) + difference;
      if (target < 0n) continue;
      const price = round(target * divisor, x.weight);
      if (price < min || price > max || net(x, price) !== target) continue;
      x.proposed = price;
      return { stage, line: label(x), difference };
    }
    throw Error(
      'Ajustement impossible au centime sur une seule ligne. Il reste ' +
        monetary(difference) +
        '. Modifiez le montant ou utilisez un poste de quantité 1.',
    );
  }

  function plan(q, input) {
    const { mode, fee, escompte, granted, goal, factor, post } = criteria(input);
    const before = Sections.tree(q),
      selected = before.nodes[input.scope ?? 0];
    const deduction = selected?.kind==='root'?sum(q.deductions||[],x=>BigInt(x.amount)):0n;
    const scope = deduction ? {...selected,net:selected.net+deduction} : selected;
    check(scope, 'Choisissez le devis ou une tranche.');
    const rows = [];
    for (let a = scope.from; a <= scope.to; a++) {
      const g = q.groups[a];
      if (g.option) continue;
      for (const [b, r] of g.rows.entries()) {
        const price = scaled(r.price, 2),
          discount = scaled(r.disc, 2);
        if (r.option || price === 0n || discount === 10000n) continue;
        const qty = scaled(r.q, 3),
          weight = qty * (10000n - discount);
        rows.push({ a, b, row: r, price, qty, weight, base: round(price * weight, divisor) });
      }
    }
    check(
      rows.length && scope.net > 0n,
      'Aucun montant positif à ajuster hors options dans cette sélection.',
    );
    let numerator = factor,
      denominator = precision;
    if (goal === scope.net && !fee) {
      // Un même montant net peut correspondre à plusieurs prix sur une petite quantité.
      numerator = denominator;
    } else if (goal !== null) {
      denominator = sum(rows, (x) => x.weight * x.price);
      numerator = goal * divisor - sum(rows, (x) => x.weight * fee);
      check(
        numerator > 0n,
        'Les frais seuls atteignent ou dépassent l’objectif HT. Réduisez-les ou relevez la cible.',
      );
    }
    for (const x of rows) {
      x.proposed = round(x.price * numerator, denominator) + fee;
      check(x.proposed <= max, 'Prix unitaire hors limites après actualisation.');
    }
    const corrections = [];
    if (goal !== null) corrections.push(reconcile(rows, goal, fee, 'Actualisation'));
    const adjusted = sum(rows, (x) => net(x, x.proposed));
    check(adjusted > 0n && adjusted <= max, 'Le HT après remise est nul ou trop élevé.');
    const indexed = sum(rows, (x) => round(x.qty * (x.proposed - fee), 1000n));
    const withFees = sum(rows, (x) => round(x.qty * x.proposed, 1000n));
    const otherOrder = sum(rows, (x) =>
      round(x.weight * (x.proposed - fee) + x.qty * fee * 10000n, divisor),
    );
    const commercial = adjusted + post;
    check(
      commercial >= 0n && commercial <= max,
      'Le poste complémentaire dépasse les limites du montant HT.',
    );
    const estimated = round(commercial * escompte, 10000n);
    const cash = round(commercial * granted, 10000n);
    const final = commercial - cash;
    check(
      mode !== 'net' || final === scaled(input.target, 2),
      'Objectif net impossible au centime avec cet escompte.',
    );
    if (final !== adjusted) {
      for (const x of rows) x.proposed = round(x.proposed * final, adjusted);
      corrections.push(reconcile(rows, final, 0n, 'Répartition'));
    }
    const groups = q.groups.map((g) => ({ ...g, rows: [...g.rows] }));
    for (const x of rows) {
      check(
        x.proposed >= 0n && x.proposed <= max,
        'Prix unitaire hors limites pour ' + label(x) + '.',
      );
      x.amount = net(x, x.proposed);
      if (x.proposed !== x.price)
        groups[x.a].rows[x.b] = { ...x.row, price: Supply.eur(x.proposed) };
    }
    const after = Sections.tree({ ...q, groups });
    check(
      after.root.net === before.root.net - scope.net + final &&
        after.root.optional === before.root.optional,
      'Écart entre la simulation et le devis. Les prix restent inchangés.',
    );
    return {
      groups,
      rows,
      scope,
      before,
      after,
      coefficient: rate(round(numerator * precision, denominator)),
      indexed,
      withFees,
      adjusted,
      otherOrder,
      post,
      commercial,
      estimated,
      cash,
      final,
      corrections: corrections.filter(Boolean),
    };
  }

  let opened;
  const field = (id, label, initial = '', precision = 17) =>
    '<label>' +
    label +
    '<input id="' +
    id +
    '" inputmode="decimal" maxlength="' +
    precision +
    '" value="' +
    esc(initial) +
    '"></label>';
  const option = (id, title) => '<option value="' + esc(id) + '">' + esc(title) + '</option>';

  function open() {
    check(!Sales.locked(), 'Dupliquez le devis verrouillé pour en réviser les prix.');
    const { nodes } = Sections.tree(doc);
    opened = { doc, groups: doc.groups };
    const scopes = nodes
      .map((n) =>
        option(
          n.id,
          (n.kind === 'root'
            ? 'Tout le devis'
            : n.from +
              1 +
              (n.to === n.from ? '' : '–' + (n.to + 1)) +
              ' · ' +
              (n.kind === 'lot' ? 'Lot · ' : '') +
              n.name) +
            ' · ' +
            monetary(n.net+(n.kind==='root'?sum(doc.deductions||[],x=>BigInt(x.amount)):0n)) +
            ' HT',
        ),
      )
      .join('');
    const content =
      (doc.deductions?.length?'<p class="adjustIntro">Les ajustements concernent les lignes avant moins-values. Les déductions au pied restent fixes et sont intégrées au TTC final.</p>':'')+'<p class="adjustIntro">Cette simulation répartit le nouveau total sur les prix unitaires de vente des lignes existantes. Les coûts, métrés, remises de ligne et taux de TVA sont conservés. Les options et les postes gratuits sont exclus.</p>' +
      '<div class="adjustLayout"><div class="adjustInputs">' +
      '<label class="full">Périmètre<select id="adjustScope">' +
      scopes +
      '</select></label>' +
      '<label>Actualisation<select id="adjustMode"><option value="factor">Coefficient</option><option value="total">HT avant poste</option><option value="net">HT net final</option></select></label>' +
      field('adjustFactor', 'Coefficient', '1') +
      field('adjustTarget', 'Montant cible HT (€)') +
      field('adjustFee', 'Frais HT par unité (€)', '0') +
      '<p class="adjustHint">Les frais s’ajoutent au prix de vente actualisé de chaque unité avant la remise de ligne.</p>' +
      '<label>Poste complémentaire<select id="adjustKind"><option value="deduct">Remise HT</option><option value="add">Majoration HT</option></select></label>' +
      field('adjustPost', 'Montant du poste (€)', '0') +
      '<p class="adjustHint full" id="adjustRestriction" hidden>La saisie directe du HT net est indisponible avec un poste complémentaire. Réglez le coefficient ou le HT avant poste.</p>' +
      field('adjustCash', 'Escompte (%)', '0', 6) +
      '<label class="adjustGrant"><input type="checkbox" id="adjustGrant">Accorder l’escompte dans les prix</label>' +
      '</div><div id="adjustSummary" role="status"></div></div>' +
      '<div id="adjustRows"></div><p class="error" id="adjustError" role="alert"></p>';
    show('Ajuster les prix du devis', content, 'adjustApply', 'Appliquer les prix');
    modal.className = 'adjustDialog';
    modal.querySelector('.adjustInputs').oninput = (e) => {
      if (e.target.id === 'adjustScope') $('adjustTarget').value = '';
      preview();
    };
    preview();
    $('adjustFactor').select();
  }
  function inputs() {
    return {
      scope: Number($('adjustScope').value),
      mode: $('adjustMode').value,
      factor: $('adjustFactor').value.trim(),
      target: $('adjustTarget').value.trim(),
      fee: $('adjustFee').value.trim(),
      post: $('adjustPost').value.trim(),
      kind: $('adjustKind').value,
      escompte: $('adjustCash').value.trim(),
      granted: $('adjustGrant').checked,
    };
  }
  function details(result) {
    const {
      rows,
      scope,
      indexed,
      withFees,
      adjusted,
      otherOrder,
      commercial,
      estimated,
      cash,
      post,
      final,
      after,
    } = result;
    const split = (name, amount, cls = '') =>
      '<div class="adjustPair ' +
      cls +
      '"><span>' +
      name +
      '</span><b>' +
      monetary(amount) +
      '</b></div>';
    const costs = rows.map((x) => costOf(x.row)?.[3]);
    const margin = costs.every((c) => c !== undefined)
      ? split('Marge des postes révisés', final - sum(costs, (n) => n))
      : '';
    $('adjustSummary').innerHTML =
      '<div class="adjustPair"><span>Coefficient de calcul</span><b id="adjustCoefficient">' +
      result.coefficient +
      '</b></div>' +
      split('HT initial après remises', scope.net) +
      split('Vente actualisée', indexed) +
      split('Frais unitaires cumulés', withFees - indexed) +
      split('Remises de ligne', adjusted - withFees) +
      split('HT avant poste', adjusted, 'adjustStage') +
      (otherOrder !== adjusted
        ? '<small>Remises avant frais, pour comparaison · ' + monetary(otherOrder) + '</small>'
        : '') +
      split('Poste complémentaire', post) +
      split('HT net commercial', commercial) +
      split('Escompte accordé', -cash) +
      (estimated !== cash
        ? '<small>Escompte simulé non déduit · ' + monetary(estimated) + '</small>'
        : '') +
      '<div class="adjustPair adjustFinal"><span>HT net de la sélection</span><b id="adjustFinal">' +
      monetary(final) +
      '</b></div>' +
      margin +
      split('Devis après révision, TTC', after.ttc);
    const adjustments = result.corrections
      .map(
        (x) =>
          '<p class="adjustNote">' +
          x.stage +
          ' · Écart d’arrondi de ' +
          monetary(x.difference) +
          ' réparti sur ' +
          esc(x.line) +
          '.</p>',
      )
      .join('');
    $('adjustRows').innerHTML =
      adjustments +
      '<details><summary>Vérifier les prix unitaires (' +
      rows.length +
      ')</summary>' +
      '<div class="hubScroll"><table class="hubTable"><thead><tr><th>Poste</th><th>Ancien PU</th><th>Nouveau PU</th><th>Net HT</th></tr></thead><tbody>' +
      rows
        .map(
          (x) =>
            '<tr><td>' +
            esc(label(x)) +
            '</td><td>' +
            monetary(x.price) +
            '</td><td>' +
            monetary(x.proposed) +
            '</td><td>' +
            monetary(x.amount) +
            '</td></tr>',
        )
        .join('') +
      '</tbody></table></div></details><p class="adjustHint">L’escompte accordé devient une baisse ferme des prix du devis. Aucun escompte conditionnel ni règlement ne sera suivi. Les prochains postes conservent leurs prix de saisie.</p>';
  }
  function preview() {
    const data = inputs();
    const extra = scaled(data.post || '0', 2) > 0n;
    $('adjustFactor').parentElement.hidden = data.mode !== 'factor';
    $('adjustTarget').parentElement.hidden = data.mode === 'factor';
    $('adjustTarget').disabled = extra && data.mode === 'net';
    $('adjustMode').querySelector('[value=net]').disabled = extra;
    $('adjustRestriction').hidden = !extra;
    $('adjustRows').innerHTML = '';
    $('adjustSummary').innerHTML = '';
    $('adjustError').textContent = '';
    try {
      details(plan(doc, data));
    } catch (error) {
      $('adjustError').textContent = error.message;
    }
  }
  function apply() {
    check(
      !Sales.locked() && doc === opened?.doc && doc.groups === opened.groups,
      'Le devis est verrouillé ou a changé. Rouvrez l’ajustement.',
    );
    const result = plan(doc, inputs());
    check(
      result.rows.some((x) => x.proposed !== x.price),
      'Les prix sont déjà identiques.',
    );
    check(valid({ ...doc, groups: result.groups }), 'Vérifiez les lignes ou les métrés du devis.');
    remember();
    doc.groups = result.groups;
    closePanel();
    render();
    tell('Prix révisés. La commande Annuler rétablit les prix précédents.');
  }
  function handle(k) {
    if (k !== 'adjust' && k !== 'adjustApply') return false;
    try {
      if (k === 'adjust') open();
      else apply();
    } catch (error) {
      if (modal.open && $('adjustError')) $('adjustError').textContent = error.message;
      else tell(error.message);
    }
    return true;
  }
  return { handle, plan };
})();
