'use strict';
// DEV-003, 013, 014, 016. Un lot conserve ses lignes et ses variables locales.
// Les titres sont les préfixes communs des lots consécutifs, dans l'ordre du devis.
const Sections = (() => {
  function check(test, message) {
    if (!test) throw Error(message);
  }
  const clean = (s) =>
    typeof s === 'string' &&
    s === s.trim() &&
    s.length > 0 &&
    s.length <= 140 &&
    !/[\x00-\x1f\x7f]/.test(s);
  function checked(path) {
    check(
      Array.isArray(path) && path.length <= 5 && path.every(clean),
      'Prévoyez cinq titres parents au maximum et des noms de 1 à 140 caractères.',
    );
    return path;
  }
  function withPath(group, path) {
    const next = { ...group };
    if (checked(path).length) next.path = path;
    else delete next.path;
    return next;
  }
  function tree(q) {
    const nodes = [];
    function node(kind, name, parent, path, index) {
      const n = {
        id: nodes.length,
        kind,
        name,
        parent: parent?.id,
        path,
        from: index,
        to: index,
        children: [],
        count: 0,
        net: 0n,
        optional: 0n,
      };
      if (parent) parent.children.push(n.id);
      nodes.push(n);
      return n;
    }
    const root = node('root', 'Devis', null, [], 0),
      stack = [root];
    wasm.reset();
    for (const [a, g] of q.groups.entries()) {
      const path = checked(g.path === undefined ? [] : g.path);
      let i = 0;
      while (i < path.length && stack[i + 1]?.name === path[i]) i++;
      stack.length = i + 1;
      for (; i < path.length; i++)
        stack.push(node('branch', path[i], stack.at(-1), path.slice(0, i + 1), a));
      const lot = node('lot', g.name, stack.at(-1), path, a);
      for (const [b, r] of g.rows.entries()) {
        const opt = g.option || r.option;
        const net = wasm.add(
          scaled(r.q, 3),
          scaled(r.price, 2),
          scaled(r.disc, 2),
          scaled(France.tax(q, r), 2),
          Number(opt),
        );
        check(net >= 0n, 'Vérifiez les montants de la ligne ' + (a + 1) + '.' + (b + 1) + '.');
        lot.count++;
        if (opt) lot.optional += net;
        else lot.net += net;
      }
      for (const n of stack) {
        n.to = a;
        n.net += lot.net;
        n.optional += lot.optional;
        n.count += lot.count;
      }
    }
    for (const x of q.deductions || []) {
      const n = BigInt(x.amount);
      check(wasm.deduct(n,scaled(x.rate,2)) === 0n, 'Une moins-value dépasse le montant à ce taux.');
      root.net -= n;
    }
    const ttc = wasm.total(0, 2);
    check(
      ttc >= 0n &&
        wasm.total(1, 2) >= 0n &&
        wasm.total(0, 0) === root.net &&
        wasm.total(1, 0) === root.optional,
      'Le montant dépasse les limites du devis.',
    );
    return { nodes, root, ttc };
  }

  function descendants(nodes, source) {
    const ids = new Set();
    function visit(n) {
      ids.add(n.id);
      for (const id of n.children) visit(nodes[id]);
    }
    visit(source);
    return ids;
  }
  // Retourne une proposition sans modifier le devis. L'affectation au devis n'a lieu qu'à la confirmation.
  function transform(groups, nodes, id, op, args = {}) {
    const selected = nodes[id];
    check(selected, 'Sélectionnez un titre ou un lot.');
    const { from, to, kind, path, parent } = selected;
    const top = nodes[parent],
      out = [...groups];
    let last = to,
      focus = from;
    check(kind !== 'root' || op === 'discount', 'Choisissez une branche ou un lot.');
    const replacePath = (fn) => {
      for (let i = from; i <= last; i++) out[i] = withPath(groups[i], fn(groups[i].path || []));
    };
    if (op === 'wrap' || op === 'rename') {
      const name = args.name?.trim();
      check(clean(name), 'Nommez le titre en 140 caractères maximum.');
      if (op === 'wrap') {
        const end = nodes[args.until ?? id];
        check(
          end?.parent === parent && end.from >= from,
          'Sélectionnez un dernier lot de même niveau.',
        );
        last = end.to;
        replacePath((p) => [...top.path, name, ...p.slice(top.path.length)]);
      } else {
        check(kind === 'branch', 'Choisissez le titre à renommer.');
        replacePath((p) => [...top.path, name, ...p.slice(path.length)]);
      }
    } else if (op === 'unwrap') {
      check(kind === 'branch', 'Sélectionnez un titre de tranche à retirer.');
      replacePath((p) => [...top.path, ...p.slice(path.length)]);
    } else if (op === 'delete') {
      out.splice(from, to - from + 1);
      if (!out.length) out.push({ name: 'Travaux', option: false, rows: [] });
      focus = Math.min(from, out.length - 1);
    } else if (op === 'discount') {
      const rate = scaled(args.rate, 2);
      check(
        rate >= 0n && rate <= 10000n,
        'Saisissez une remise de 0 à 100 % avec deux décimales au maximum.',
      );
      check(selected.count > 0, 'Ce périmètre ne contient aucune ligne.');
      const disc =
        String(rate / 100n) + (rate % 100n ? ',' + String(rate % 100n).padStart(2, '0') : '');
      for (let i = from; i <= to; i++)
        out[i] = { ...groups[i], rows: groups[i].rows.map((r) => ({ ...r, disc })) };
    } else if (op === 'move') {
      const dest = nodes[args.destination],
        placement = args.placement;
      check(
        dest && !descendants(nodes, selected).has(dest.id),
        'Choisissez une destination extérieure à la branche.',
      );
      check(
        ['before', 'after', 'inside'].includes(placement),
        'Précisez la position de la branche.',
      );
      check(
        placement === 'inside' ? dest.kind !== 'lot' : dest.kind !== 'root',
        'Choisissez un titre pour y insérer les lots.',
      );
      const parentPath = placement === 'inside' ? dest.path : nodes[dest.parent].path;
      const block = out.splice(from, to - from + 1);
      let position = placement === 'before' ? dest.from : dest.to + 1;
      if (position > to) position -= block.length;
      const moved = block.map((g) =>
        withPath(g, [...parentPath, ...(g.path || []).slice(top.path.length)]),
      );
      out.splice(position, 0, ...moved);
      focus = position;
    } else throw Error('Choisissez une opération.');
    return { groups: out, focus, count: last - from + 1 };
  }

  const captions = {
    wrap: 'Ajouter un titre',
    move: 'Déplacer',
    rename: 'Renommer le titre',
    unwrap: 'Retirer le titre seul',
    discount: 'Appliquer une remise',
    delete: 'Supprimer la branche',
  };
  const option = (value, name, selected) =>
    '<option value="' +
    esc(value) +
    '"' +
    (selected === value ? ' selected' : '') +
    '>' +
    esc(name) +
    '</option>';
  const lotCount = (n) => n + (n === 1 ? ' lot' : ' lots');
  const lineCount = (n) => n + (n === 1 ? ' ligne' : ' lignes');
  const nodeLabel = (n) =>
    n.kind === 'root'
      ? 'Tout le devis'
      : n.from +
        1 +
        (n.to !== n.from ? '–' + (n.to + 1) : '') +
        ' · ' +
        (n.kind === 'lot' ? 'Lot · ' : '') +
        n.name;
  let state;
  function open() {
    const current = tree(doc);
    const start =
      current.nodes.find((n) => n.kind === 'lot' && n.from === active[0]) || current.root;
    state = { ...current, q: doc, groups: doc.groups, selected: start, locked: Sales.locked() };
    const lines = current.nodes
      .map((n) => {
        const level = n.path.length + (n.kind === 'lot' ? 1 : 0);
        return (
          '<button class="sectionNode" data-act="sectionSelect" data-kind="' +
          n.kind +
          '" data-start="' +
          n.from +
          '" data-key="' +
          n.id +
          '" style="--level:' +
          level +
          '">' +
          icon(n.kind === 'lot' ? 'file' : 'folder') +
          '<span><b>' +
          esc(n.name || 'Sans titre') +
          '</b>' +
          '<small>' +
          (n.kind === 'lot' ? 'Lot ' + (n.from + 1) : lotCount(n.to - n.from + 1)) +
          ' · ' +
          lineCount(n.count) +
          '</small></span>' +
          '<span class="sectionPrice">' +
          monetary(n.net) +
          (n.optional ? '<small>Option ' + monetary(n.optional) + '</small>' : '') +
          '</span></button>'
        );
      })
      .join('');
    show(
      'Organiser les tranches',
      '<div class="sectionOverview"><span>' +
        esc(doc.ref) +
        ' · ' +
        lotCount(doc.groups.length) +
        '</span><b id="sectionTotal">' +
        monetary(current.root.net) +
        ' HT</b></div>' +
        '<div class="sectionBoard"><div id="sectionNodes" role="group" aria-label="Titres et lots du devis">' +
        lines +
        '</div>' +
        '<div id="sectionEditor"></div></div><p class="error" role="alert" id="sectionError"></p>',
      state.locked ? '' : 'sectionApply',
      'Appliquer au devis',
    );
    modal.className = 'sectionDialog';
    select(start.id);
    modal.querySelector('[aria-pressed=true]')?.focus();
  }
  function select(id) {
    const { nodes, locked } = state;
    const selected = nodes[id];
    state.selected = selected;
    for (const item of $('sectionNodes').children)
      item.setAttribute('aria-pressed', String(Number(item.dataset.key) === id));
    const actions =
      selected.kind === 'lot'
        ? ['wrap', 'move', 'discount', 'delete']
        : selected.kind === 'branch'
          ? ['move', 'wrap', 'rename', 'unwrap', 'discount', 'delete']
          : ['discount'];
    $('sectionEditor').innerHTML =
      '<h3>' +
      esc(nodeLabel(selected)) +
      '</h3>' +
      (locked
        ? '<p>Ce devis est verrouillé. Dupliquez-le pour modifier ses tranches.</p>'
        : '<label>Opération<select id="sectionAction">' +
          actions.map((k) => option(k, captions[k], actions[0])).join('') +
          '</select></label>' +
          '<div id="sectionSettings"></div><div id="sectionPreview" role="status"></div>');
    if (!locked) {
      $('sectionAction').onchange = settings;
      settings();
    }
  }
  const placements = {
    inside: 'À la fin de la tranche',
    before: 'Avant la sélection',
    after: 'Après la sélection',
  };
  function destinations() {
    const { nodes, selected } = state;
    const blocked = descendants(nodes, selected);
    const inside = $('sectionPlacement').value === 'inside';
    const targets = nodes.filter(
      (n) => !blocked.has(n.id) && (inside ? n.kind !== 'lot' : n.kind !== 'root'),
    );
    $('sectionDestination').innerHTML = targets.map((n) => option(n.id, nodeLabel(n))).join('');
  }
  function settings() {
    const { nodes, selected: n } = state;
    const op = $('sectionAction').value;
    let html = '';
    if (op === 'wrap' || op === 'rename') {
      html =
        '<label>Intitulé<input id="sectionName" maxlength="140" placeholder="Ex. Second œuvre" value="' +
        (op === 'rename' ? esc(n.name) : '') +
        '"></label>';
      if (op === 'wrap') {
        const siblings = nodes[n.parent].children
          .map((id) => nodes[id])
          .filter((s) => s.from >= n.from);
        html +=
          '<label>Jusqu’à ce lot ou titre inclus<select id="sectionUntil">' +
          siblings.map((s) => option(s.id, nodeLabel(s), n.id)).join('') +
          '</select></label>' +
          '<p>Un titre commun regroupe les lots sélectionnés dans leur ordre actuel.</p>';
      }
    } else if (op === 'move') {
      html =
        '<label>Position<select id="sectionPlacement">' +
        Object.entries(placements)
          .map(([v, name]) => option(v, name))
          .join('') +
        '</select></label>' +
        '<label>Destination<select id="sectionDestination"></select></label><p>Le titre et les lots qu’il contient sont déplacés ensemble. Les métrés restent rattachés à leurs lots.</p>';
    } else if (op === 'unwrap') {
      html =
        '<p>Seul le titre est retiré. Les lots et leurs lignes remontent d’un niveau en conservant leur ordre.</p>';
    } else if (op === 'discount') {
      html =
        '<label>Nouvelle remise (%)<input id="sectionDiscount" inputmode="decimal" maxlength="6" placeholder="Ex. 10"></label>' +
        '<p>La remise remplace celle des ' +
        lineCount(n.count) +
        ' de la sélection, y compris les variantes et les lignes masquées.</p>';
    } else {
      html =
        '<label class="sectionWarning"><input type="checkbox" id="sectionConfirm">Supprimer ' +
        lotCount(n.to - n.from + 1) +
        ' et ' +
        lineCount(n.count) +
        ' du devis.</label>' +
        '<p>Les sous-tranches et leurs métrés seront retirés. Vous pourrez annuler cette modification dans le devis.</p>';
    }
    $('sectionSettings').innerHTML = html;
    if (op === 'move') destinations();
    $('sectionSettings').oninput = (e) => {
      if (e.target.id === 'sectionPlacement') destinations();
      preview();
    };
    preview();
  }
  function proposal() {
    const { nodes, groups, selected } = state;
    const op = $('sectionAction').value;
    const args = {
      name: $('sectionName')?.value,
      rate: $('sectionDiscount')?.value,
      until: Number($('sectionUntil')?.value),
      placement: $('sectionPlacement')?.value,
      destination: Number($('sectionDestination')?.value),
    };
    const next = transform(groups, nodes, selected.id, op, args);
    const candidate = { ...state.q, groups: next.groups };
    const plan = tree(candidate);
    return { ...next, candidate, plan, op };
  }
  function preview() {
    const out = $('sectionPreview'),
      save = modal.querySelector('[data-act=sectionApply]');
    $('sectionError').textContent = '';
    save.textContent =
      $('sectionAction').value === 'delete' ? 'Supprimer la branche' : 'Appliquer au devis';
    save.classList.toggle('sectionDanger', $('sectionAction').value === 'delete');
    try {
      const { plan, count, op } = proposal();
      const effect = plan.root.net - state.root.net;
      const titles =
        state.nodes.length - state.groups.length + (op === 'wrap' ? 1 : op === 'unwrap' ? -1 : 0);
      const merged = op !== 'delete' && plan.nodes.length - state.groups.length < titles;
      out.innerHTML =
        '<strong>' +
        lotCount(count) +
        ' concernés</strong>' +
        '<span>Après modification <b>' +
        monetary(plan.root.net) +
        ' HT</b></span>' +
        '<span>Variation HT <b>' +
        (effect > 0n ? '+' : '') +
        monetary(effect) +
        '</b></span>' +
        '<span>Total TTC <b>' +
        monetary(plan.ttc) +
        '</b></span>' +
        (plan.root.optional || state.root.optional
          ? '<span>Options HT <b>' + monetary(plan.root.optional) + '</b></span>'
          : '') +
        (merged
          ? '<small>Les titres voisins identiques se regroupent. Les titres vides disparaissent.</small>'
          : '');
      out.classList.remove('pending');
    } catch (error) {
      out.classList.add('pending');
      out.textContent = error.message;
    }
  }
  function apply() {
    check(
      state.q === doc && state.groups === doc.groups && !Sales.locked(),
      'Ce devis est verrouillé ou a changé. Rouvrez les tranches.',
    );
    const { groups, focus, candidate, op } = proposal();
    if (op === 'delete')
      check(
        $('sectionConfirm').checked,
        'Confirmez la suppression de la branche et de ses lignes.',
      );
    check(
      JSON.stringify(state.groups) !== JSON.stringify(groups),
      'Choisissez une modification différente de la situation actuelle.',
    );
    check(valid(candidate), 'Vérifiez les limites du devis et les métrés avant de continuer.');
    remember();
    doc.groups = groups;
    active = [focus, groups[focus].rows.length ? 0 : -1];
    foldedRoot = false;
    collapsed.clear();
    closePanel();
    render();
    tell('Tranches mises à jour. La commande Annuler rétablit le devis précédent.');
  }
  function handle(k, el) {
    if (!['sectionTree', 'sectionSelect', 'sectionApply'].includes(k)) return false;
    try {
      if (k === 'sectionTree') open();
      else if (k === 'sectionSelect') select(Number(el.dataset.key));
      else apply();
    } catch (error) {
      if (modal.open && $('sectionError')) $('sectionError').textContent = error.message;
      else tell(error.message);
    }
    return true;
  }
  return { handle, tree, transform };
})();
