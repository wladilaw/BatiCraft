'use strict';
// MET-001 à 004. Les feuilles restent attachées au devis, à la tranche ou à
// la ligne. Les quantités dérivées sont vérifiées avant import et validation.
const Metre = (() => {
  const scale = 1000000000000n,
    max = 9007199254740991n;
  const check = (test, reason) => {
    if (!test) throw Error(reason);
  };
  function safe(n) {
    check(n >= -max * scale && n <= max * scale, 'Résultat trop grand.');
    return n;
  }
  function roundRatio(n, d) {
    check(d !== 0n, 'Division par zéro.');
    const a = n < 0n ? -n : n,
      b = d < 0n ? -d : d;
    const value = (a + b / 2n) / b;
    return n < 0n !== d < 0n ? -value : value;
  }
  function fixed(n, places = 3) {
    const digits = String(n < 0n ? -n : n).padStart(places + 1, '0');
    const tail = digits.slice(-places).replace(/0+$/, '');
    return (n < 0n ? '-' : '') + digits.slice(0, -places) + (tail ? ',' + tail : '');
  }
  const pretty = (n) => fixed(roundRatio(n * 1000000n, scale), 6);
  function number(s) {
    const [whole, decimal = ''] = s.replace(',', '.').split('.');
    check(whole.length <= 16 && decimal.length <= 12, 'Utilisez au maximum douze décimales.');
    return safe(BigInt(whole || '0') * scale + BigInt(decimal.padEnd(12, '0')));
  }
  const multiply = (a, b) => safe(roundRatio(a * b, scale));
  // Racine entière puis arrondi au plus proche sur les douze décimales internes.
  function root(x) {
    check(x >= 0n, 'La racine exige un nombre positif ou nul.');
    const n = x * scale;
    if (!n) return 0n;
    let a = n,
      b = (a + 1n) / 2n;
    while (b < a) {
      a = b;
      b = (a + n / a) / 2n;
    }
    return n - a * a > a ? a + 1n : a;
  }
  function approximate(v) {
    check(Number.isFinite(v) && Math.abs(v) < Number(max), 'Résultat hors limites.');
    return (v < 0 ? -1n : 1n) * number(Math.abs(v).toFixed(12));
  }
  function power(x, y) {
    check(y >= -1000n * scale && y <= 1000n * scale, 'Exposant trop grand.');
    if (y % scale || y < 0n)
      return approximate(Math.pow(Number(x) / Number(scale), Number(y) / Number(scale)));
    let out = scale;
    for (let n = y / scale; n; n /= 2n) {
      if (n % 2n) out = multiply(out, x);
      if (n > 1n) x = multiply(x, x);
    }
    return out;
  }

  const namePattern = /^[\p{L}][\p{L}\d_]{0,47}$/u;
  const ident = (s) => s.normalize('NFC').toLocaleLowerCase('fr');
  const functions = ['rac', 'sin', 'cos', 'tan', 'arrondi'];
  // Distinguer la virgule décimale du séparateur de la fonction Arrondi.
  function separators(input) {
    const stack = [],
      s = input.split('');
    for (let i = 0; i < s.length; i++) {
      if (s[i] === '(')
        stack.push({ round: /\barrondi\s*$/i.test(input.slice(0, i)), comma: -1, semi: false });
      if (!stack.length) continue;
      const frame = stack.at(-1);
      if (s[i] === ',') frame.comma = i;
      if (s[i] === ';') frame.semi = true;
      if (s[i] === ')') {
        stack.pop();
        if (frame.round && !frame.semi && frame.comma !== -1) s[frame.comma] = ';';
      }
    }
    return s.join('');
  }
  // Descente récursive sur une grammaire fermée. Les opérateurs de même
  // priorité se lisent de gauche à droite, sauf la puissance.
  function expression(raw, variables = new Map()) {
    check(typeof raw === 'string' && raw.length <= 512, 'Limitez chaque formule à 512 caractères.');
    const source = separators(
      raw.normalize('NFC').replaceAll('×', '*').replaceAll('÷', '/').replaceAll('−', '-'),
    );
    const tokens = [],
      scan = /\s+|\d+(?:[.,]\d+)?|[.,]\d+|[\p{L}][\p{L}\d_]*|[()+*/%^;\-]/uy;
    let pos = 0;
    while (pos < source.length) {
      scan.lastIndex = pos;
      const match = scan.exec(source);
      check(match, 'Symbole inconnu en position ' + (pos + 1) + '.');
      if (match[0].trim()) tokens.push(match[0]);
      pos = scan.lastIndex;
    }
    let i = 0;
    const eat = (k) => tokens[i] === k && ++i > 0;
    const close = () => check(eat(')'), 'Parenthèse fermante attendue.');
    function atom() {
      if (eat('(')) {
        const n = sum();
        close();
        return n;
      }
      const s = tokens[i++];
      check(s, 'Une valeur est attendue.');
      if (/^[\d.,]/.test(s)) return number(s);
      check(namePattern.test(s), 'Nombre ou variable attendu à la place de « ' + s + ' ».');
      const key = ident(s);
      if (!eat('(')) {
        check(
          variables.has(key),
          'Variable « ' + s + ' » inconnue. Vérifiez la feuille et sa portée.',
        );
        return variables.get(key).value;
      }
      check(functions.includes(key), 'Fonction « ' + s + ' » inconnue.');
      const arg = sum();
      if (key === 'arrondi') {
        check(eat(';'), 'Indiquez le nombre de décimales après un point-virgule.');
        const digits = sum();
        close();
        check(
          digits >= 0n && digits <= 12n * scale && digits % scale === 0n,
          'Précision entière de 0 à 12 attendue.',
        );
        const div = 10n ** (12n - digits / scale);
        return safe(roundRatio(arg, div) * div);
      }
      close();
      if (key === 'rac') return root(arg);
      const degrees = arg % (360n * scale);
      if (key === 'tan')
        check(
          (degrees - 90n * scale) % (180n * scale) !== 0n,
          'Tangente indéfinie pour cet angle.',
        );
      return approximate(Math[key](((Number(degrees) / Number(scale)) * Math.PI) / 180));
    }
    function unary() {
      if (eat('-')) return -unary();
      if (eat('+')) return unary();
      let n = atom();
      while (eat('%')) n = roundRatio(n, 100n);
      return eat('^') ? power(n, unary()) : n;
    }
    function product() {
      let n = unary();
      for (;;) {
        if (eat('*')) n = multiply(n, unary());
        else if (eat('/')) n = safe(roundRatio(n * scale, unary()));
        else return n;
      }
    }
    function sum() {
      let n = product();
      for (;;) {
        if (eat('+')) n = safe(n + product());
        else if (eat('-')) n = safe(n - product());
        else return n;
      }
    }
    const value = sum();
    check(i === tokens.length, 'Opérateur manquant ou parenthèse inattendue.');
    return value;
  }

  function sheet(text, parent, scope) {
    check(
      typeof text === 'string' && text.length <= 4096,
      'La feuille est limitée à 4 096 caractères.',
    );
    const vars = new Map(parent),
      local = new Set(),
      details = [];
    let added = 0n,
      removed = 0n;
    for (const [index, s] of text.split(/\r?\n/).entries()) {
      const line = s.trim();
      if (!line || line.startsWith("'") || line.startsWith('#')) continue;
      try {
        const at = line.indexOf('=');
        if (at >= 0) {
          const name = line.slice(0, at).trim().normalize('NFC'),
            key = ident(name);
          check(
            namePattern.test(name),
            'Commencez le nom par une lettre et utilisez des lettres, chiffres et tirets bas.',
          );
          check(!['parent', 'ouvrage', ...functions].includes(key), 'Ce nom est réservé.');
          check(!local.has(key), 'La variable ' + name + ' est déjà définie dans cette feuille.');
          const value = expression(line.slice(at + 1), vars);
          vars.set(key, { name, value, scope });
          local.add(key);
        } else {
          check(scope === 'line', 'Utilisez une affectation, par exemple Hauteur = 3.');
          const amount = expression(line, vars);
          if (amount >= 0n) added = safe(added + amount);
          else removed = safe(removed - amount);
          details.push({ line, amount });
        }
      } catch (e) {
        throw Error('Ligne ' + (index + 1) + ' · ' + e.message);
      }
    }
    return { vars, added, removed, total: added - removed, details };
  }
  function quantity(value) {
    const n = roundRatio(value * 1000n, scale);
    check(
      n > 0n && n <= max,
      'La quantité arrondie au millième doit être positive et dans les limites du devis.',
    );
    return fixed(n);
  }
  const shape = (obj, keys) =>
    obj &&
    typeof obj === 'object' &&
    !Array.isArray(obj) &&
    Object.keys(obj).length === keys.length &&
    keys.every((k) => Object.hasOwn(obj, k));
  const label = (s, n) =>
    typeof s === 'string' &&
    s === s.trim() &&
    s.length > 0 &&
    s.length <= n &&
    !/[\x00-\x1f\x7f]/.test(s);
  function measure(data, vars) {
    check(
      shape(data, ['sheet', 'parts']) && Array.isArray(data.parts) && data.parts.length <= 250,
      'Feuille de ligne invalide ou trop de composantes.',
    );
    const result = sheet(data.sheet, vars, 'line');
    check(result.details.length, 'Ajoutez un calcul de quantité après les variables.');
    const q = quantity(result.total),
      parts = [];
    for (const [i, p] of data.parts.entries()) {
      try {
        check(
          shape(p, ['name', 'unit', 'parent', 'formula']) &&
            label(p.name, 120) &&
            label(p.unit, 16) &&
            Number.isInteger(p.parent) &&
            p.parent >= -1 &&
            p.parent < i,
          'Vérifiez la désignation, l’unité et le parent.',
        );
        const parent = p.parent < 0 ? result.total : parts[p.parent].value;
        const inherited = new Map(result.vars);
        inherited.set('ouvrage', { value: result.total });
        inherited.set('parent', { value: parent });
        const value = expression(p.formula, inherited);
        parts.push({ ...p, value, q: quantity(value) });
      } catch (e) {
        throw Error('Composante ' + (i + 1) + ' · ' + e.message);
      }
    }
    return { ...result, q, parts };
  }

  function calculate(q) {
    const general = sheet(q.metre ?? '', null, 'doc'),
      groups = [],
      rows = [];
    for (const [i, g] of q.groups.entries()) {
      let local;
      try {
        local = sheet(g.metre ?? '', general.vars, 'group');
      } catch (e) {
        throw Error('Tranche ' + (i + 1) + ' · ' + e.message);
      }
      groups.push(local);
      for (const [j, row] of g.rows.entries()) {
        if (!Object.hasOwn(row, 'metre')) continue;
        try {
          const result = measure(row.metre, local.vars);
          rows.push({ i, j, row, result });
        } catch (e) {
          throw Error('Tranche ' + (i + 1) + ', poste ' + (j + 1) + ' · ' + e.message);
        }
      }
    }
    return { general, groups, rows };
  }
  function valid(q) {
    try {
      if ([q, ...q.groups].some((g) => Object.hasOwn(g, 'metre') && typeof g.metre !== 'string'))
        return false;
      return calculate(q).rows.every(({ row, result }) => row.q === result.q);
    } catch {
      return false;
    }
  }
  function relocate(q, row, index) {
    if (!row.metre) return row;
    try {
      const ctx = sheet(q.metre || '', null, 'doc');
      const dest = sheet(q.groups[index].metre || '', ctx.vars, 'group');
      const result = measure(row.metre, dest.vars);
      return { ...row, q: result.q };
    } catch (e) {
      tell('Déplacement impossible. ' + e.message);
      return null;
    }
  }

  const names = { doc: 'Général', group: 'Tranche', line: 'Ligne' };
  const fields = { doc: 'metreGeneral', group: 'metreGroup', line: 'metreSheet' };
  const example = (name, sheet) => ({ name, data: { sheet, parts: [] } });
  const templates = () => [
    example(
      'Surface nette',
      'Longueur = 5\nHauteur = 3\nOuverture = 2\nLongueur × Hauteur\n-Ouverture',
    ),
    example('Surface avec réserve', 'Largeur = 4\nLongueur = 3\nLargeur × Longueur × (1 + 5%)'),
    example('Volume de dalle', 'Surface = 30\nÉpaisseur = 0,15\nSurface × Épaisseur'),
    ...doc.groups.flatMap((g, i) =>
      g.rows.flatMap((r, j) =>
        r.metre
          ? [{ name: i + 1 + '.' + (j + 1) + ' · ' + (r.name || r.ref || r.unit), data: r.metre }]
          : [],
      ),
    ),
  ];
  let edit;
  const button = (act, caption, key = '', cls = 'metreLink', pic = '') =>
    btn(act, caption, pic, cls, 'data-key="' + esc(key) + '"');
  const option = (value, title, selected) =>
    '<option value="' +
    esc(value) +
    '"' +
    (selected === value ? ' selected' : '') +
    '>' +
    esc(title) +
    '</option>';

  function partsEditor() {
    const { parts } = edit;
    $('metreParts').innerHTML = parts
      .map((p, i) => {
        const parent =
          option(-1, 'Ouvrage', p.parent) +
          parts
            .slice(0, i)
            .map((_, j) => option(j, 'N° ' + (j + 1), p.parent))
            .join('');
        return (
          '<div class="metrePart"><b>' +
          (i + 1) +
          '</b>' +
          '<label>Désignation<input data-part="name" maxlength="120" value="' +
          esc(p.name) +
          '"></label>' +
          '<label>Parent<select data-part="parent">' +
          parent +
          '</select></label>' +
          '<label>Calcul<input data-part="formula" maxlength="512" value="' +
          esc(p.formula) +
          '"></label>' +
          '<label>Unité<input data-part="unit" maxlength="16" value="' +
          esc(p.unit) +
          '"></label>' +
          '<output id="partQty' +
          i +
          '"></output>' +
          (edit.locked ? '' : button('metreDrop', 'Retirer', i, 'metreLink')) +
          '</div>'
        );
      })
      .join('');
    for (const input of $('metreParts').querySelectorAll('input,select'))
      input.disabled = edit.locked;
  }
  function scope(key) {
    if (!edit.row && key === 'line') key = 'group';
    edit.key = key;
    for (const tab of modal.querySelectorAll('[data-act=metreScope]')) {
      tab.setAttribute('aria-pressed', String(tab.dataset.key === key));
      $(fields[tab.dataset.key]).parentElement.hidden = tab.dataset.key !== key;
    }
    $('metreTools').hidden = key !== 'line' || edit.locked;
    $('metreComponents').hidden = key !== 'line';
    $('metreTip').textContent = {
      doc: 'Variables de tout le devis. Une définition par ligne, par exemple Hauteur = 3.',
      group: 'Variables propres à cette tranche. Elles peuvent utiliser celles du devis.',
      line: 'Chaque calcul sans signe égal contribue à la quantité. Commencez une déduction par − et un commentaire par une apostrophe.',
    }[key];
    preview();
    $(fields[key]).focus();
  }

  function open(key) {
    const [a, b] = active,
      g = doc.groups[a],
      row = g.rows[b];
    const locked = Sales.locked();
    const parts = row?.metre?.parts.map((p) => ({ ...p })) || [];
    edit = { doc, a, b, row, group: g, locked, parts, models: templates(), key };
    const tabs = Object.entries(names)
      .map(([id, name]) =>
        button(
          'metreScope',
          name + (id === 'doc' ? ' · Ctrl+F8' : id === 'line' ? ' · F8' : ''),
          id,
          'metreTab',
        ),
      )
      .join('');
    const textarea = (id, name, text, placeholder) =>
      '<label>' +
      name +
      '<textarea id="' +
      id +
      '" rows="8" maxlength="4096" spellcheck="false" placeholder="' +
      esc(placeholder) +
      '"' +
      (locked ? ' readonly' : '') +
      '>' +
      esc(text || '') +
      '</textarea></label>';
    const controls =
      '<div id="metreTools"><select aria-label="Feuille à copier" id="metreTemplate">' +
      edit.models.map((m, i) => option(i, m.name, 0)).join('') +
      '</select>' +
      button('metreCopy', 'Copier la feuille', '', 'btn', 'copy') +
      button('metreDetach', 'Détacher') +
      '</div>';
    let available = false;
    if (row?.ref && typeof Assemblies !== 'undefined' && typeof Assemblies.measure === 'function') {
      try {
        available = Assemblies.measure(row.ref).length > 0;
      } catch {
        available = true;
      } // La vérification détaillée est relancée lors de la reprise.
    }
    const componentTools = locked
      ? ''
      : button('metreAdd', 'Ajouter une composante', '', 'btn', 'plus') +
        (available ? button('metreAssembly', 'Reprendre l’ouvrage', '', 'btn', 'layers') : '');
    const body =
      '<div class="metreContext">' +
      esc([doc.ref, g.name, row?.name].filter(Boolean).join(' · ')) +
      '</div>' +
      '<div class="metreTabs">' +
      tabs +
      '</div><div class="metreForm"><div class="metreEdit">' +
      controls +
      textarea('metreGeneral', 'Variables générales', doc.metre, 'Hauteur = 3') +
      textarea('metreGroup', 'Variables de la tranche', g.metre, 'Longueur = 5') +
      textarea(
        'metreSheet',
        'Formules de la ligne',
        row?.metre?.sheet,
        'Largeur = 4\nLongueur = 5\nLargeur × Longueur\n-2',
      ) +
      '<p id="metreTip"></p>' +
      '<details class="metreHelp"><summary>Fonctions et raccourcis</summary><p>+, −, ×, *, /, ^, %, parenthèses. Rac(2), Arrondi(Rac(2) ; 2), Sin(30), Cos(30), Tan(30) en degrés. Virgule ou point décimal.</p><p>F2 pour appliquer, F4 pour choisir une feuille et F7 pour insérer une variable. Une variable locale de même nom remplace la valeur héritée dans sa portée.</p></details>' +
      '</div><div class="metreAside"><div id="metreResult" role="status"></div><div id="metreCalculations"></div>' +
      '<h3>Variables disponibles</h3><div id="metreVariables" tabindex="-1"></div></div></div>' +
      '<details id="metreComponents"' +
      (parts.length ? ' open' : '') +
      '><summary>Composantes et sous-composantes</summary>' +
      '<p>Parent désigne la quantité du niveau supérieur et Ouvrage celle de la ligne. Les quantités calculées ici servent au métré sans changer les prix unitaires ni la bibliothèque.</p>' +
      '<div id="metreParts"></div><div class="metrePartTools">' +
      componentTools +
      '</div></details>' +
      '<p id="metreImpact" role="status"></p><p class="error" id="metreError" role="alert"></p>';
    show(
      'Métré' + (locked ? ' · Lecture seule' : ''),
      body,
      locked ? '' : 'metreSave',
      'Appliquer au devis',
    );
    modal.className = 'metreDialog';
    modal.querySelector('[data-act=metreScope][data-key=line]').disabled = !row;
    const content = modal.querySelector('.content');
    content.oninput = (e) => {
      if (e.target.dataset.part) {
        const index = [...$('metreParts').children].indexOf(e.target.closest('.metrePart'));
        edit.parts[index][e.target.dataset.part] =
          e.target.dataset.part === 'parent' ? Number(e.target.value) : e.target.value;
      }
      preview();
    };
    content.onkeydown = (e) => {
      if (!['F2', 'F4', 'F7'].includes(e.key)) return;
      e.preventDefault();
      if (e.key === 'F2' && !locked && !e.repeat) handle('metreSave');
      if (e.key === 'F4' && row && !locked) {
        scope('line');
        $('metreTemplate').focus();
      }
      if (e.key === 'F7')
        ($('metreVariables').querySelector('button') || $('metreVariables')).focus();
    };
    partsEditor();
    scope(key);
  }

  function draft() {
    const { a, b, group, row, parts } = edit;
    const q = { ...doc, metre: $('metreGeneral').value.trim(), groups: [...doc.groups] };
    const g = { ...group, metre: $('metreGroup').value.trim(), rows: [...group.rows] };
    q.groups[a] = g;
    if (row) {
      const r = { ...row };
      const sheet = $('metreSheet').value.trim();
      if (sheet || parts.length) {
        r.metre = {
          sheet,
          parts: parts.map((p) => ({
            ...p,
            unit: p.unit.trim(),
            name: p.name.trim(),
            formula: p.formula.trim(),
          })),
        };
      } else delete r.metre;
      g.rows[b] = r;
    }
    return q;
  }
  function variables(map) {
    $('metreVariables').innerHTML =
      [...map]
        .map(
          ([key, v]) =>
            '<button class="metreVariable" data-act="metreInsert" data-key="' +
            esc(v.name) +
            '"' +
            (edit.locked ? ' disabled' : '') +
            '>' +
            '<span>' +
            esc(v.name) +
            '<small>' +
            names[v.scope] +
            '</small></span><b>' +
            pretty(v.value) +
            '</b></button>',
        )
        .join('') || '<small>Aucune variable à ce niveau.</small>';
  }
  function preview() {
    const { key, a, b, row } = edit,
      q = draft();
    const result = $('metreResult');
    $('metreError').textContent = '';
    $('metreImpact').textContent = '';
    $('metreCalculations').innerHTML = '';
    for (const el of $('metreParts').querySelectorAll('output')) el.textContent = '—';
    result.textContent = 'Quantité à vérifier';
    let context = new Map();
    try {
      context = sheet(q.metre, null, 'doc').vars;
      if (key !== 'doc') context = sheet(q.groups[a].metre, context, 'group').vars;
      if (key === 'line') context = sheet($('metreSheet').value, context, 'line').vars;
      const { rows } = calculate(q);
      const current = rows.find((x) => x.i === a && x.j === b)?.result;
      if (current) {
        result.textContent = 'Quantité · ' + current.q + ' ' + row.unit;
        $('metreCalculations').innerHTML =
          '<div class="metreSplit"><span>Ajouts <b>' +
          pretty(current.added) +
          '</b></span><span>Déductions <b>' +
          pretty(current.removed) +
          '</b></span></div>' +
          current.details
            .map(
              (d) =>
                '<div class="metreCalc"><span>' +
                esc(d.line) +
                '</span><b>' +
                pretty(d.amount) +
                '</b></div>',
            )
            .join('');
        current.parts.forEach((p, i) => ($('partQty' + i).textContent = p.q + ' ' + p.unit));
      } else
        result.textContent = row
          ? 'Quantité conservée · ' + row.q + ' ' + row.unit
          : 'Aucun poste sélectionné';
      const changed = rows.filter(({ row, result }) => row.q !== result.q);
      $('metreImpact').textContent = changed.length
        ? 'Quantités à modifier (' +
          changed.length +
          ') · ' +
          changed
            .slice(0, 4)
            .map(
              ({ i, j, row, result }) =>
                i + 1 + '.' + (j + 1) + '   ' + row.q + ' → ' + result.q + ' ' + row.unit,
            )
            .join('  ·  ') +
          (changed.length > 4 ? ' …' : '')
        : 'Aucune quantité à modifier.';
    } catch (error) {
      $('metreError').textContent = error.message;
    }
    variables(context);
  }
  function save() {
    const { a, b, group, row } = edit;
    check(
      !Sales.locked() && doc === edit.doc && group === doc.groups[a] && group.rows[b] === row,
      'Le devis a changé. Rouvrez le métré.',
    );
    const next = draft(),
      { rows } = calculate(next);
    // Ouvrir puis refermer une feuille inchangée conserve l'acceptation du devis.
    if (
      (doc.metre || '') === next.metre &&
      (group.metre || '') === next.groups[a].metre &&
      JSON.stringify(row?.metre) === JSON.stringify(next.groups[a].rows[b]?.metre) &&
      rows.every(({ row, result }) => row.q === result.q)
    ) {
      closePanel();
      if (row) focusField(a, b, 'q');
      return;
    }
    remember();
    function set(target, sheet) {
      if (sheet) target.metre = sheet;
      else delete target.metre;
    }
    set(doc, next.metre);
    set(group, next.groups[a].metre);
    if (row) set(row, next.groups[a].rows[b].metre);
    for (const { i, j, result } of rows) doc.groups[i].rows[j].q = result.q;
    closePanel();
    render();
    if (row) focusField(a, b, 'q');
    tell('Métré appliqué au devis.');
  }
  function handle(k, el) {
    if (!k?.startsWith('metre')) return false;
    const key = el?.dataset.key;
    try {
      if (['metre', 'metreGeneral', 'metreGroup'].includes(k)) {
        open(k === 'metreGeneral' ? 'doc' : k === 'metreGroup' ? 'group' : 'line');
        return true;
      }
      if (k === 'metreScope') {
        scope(key);
        return true;
      }
      check(edit && !edit.locked, 'Ce devis est verrouillé.');
      switch (k) {
        case 'metreSave':
          save();
          return true;
        case 'metreInsert': {
          const field = $(fields[edit.key]);
          field.setRangeText(key, field.selectionStart, field.selectionEnd, 'end');
          field.focus();
          preview();
          return true;
        }
        case 'metreCopy': {
          const data = edit.models[Number($('metreTemplate').value)].data;
          $('metreSheet').value = data.sheet;
          edit.parts = data.parts.map((p) => ({ ...p }));
          break;
        }
        case 'metreDetach':
          edit.parts = [];
          $('metreSheet').value = '';
          break;
        case 'metreAssembly': {
          const parts = Assemblies.measure(edit.row.ref);
          check(parts.length, 'Ouvrage absent de la bibliothèque de cette session.');
          check(parts.length <= 250, 'La décomposition dépasse 250 postes.');
          if (!$('metreSheet').value.trim()) $('metreSheet').value = edit.row.q;
          edit.parts = parts.map(({ name, unit, qty, parent }) => ({
            name,
            unit,
            parent,
            formula: 'Parent × ' + qty,
          }));
          break;
        }
        case 'metreAdd':
          check(edit.parts.length < 250, 'Cette feuille contient déjà 250 composantes.');
          edit.parts.push({
            name: 'Composante ' + (edit.parts.length + 1),
            unit: 'u',
            parent: -1,
            formula: 'Parent',
          });
          break;
        case 'metreDrop': {
          const i = Number(key);
          check(
            !edit.parts.some((p) => p.parent === i),
            'Retirez ou réaffectez les sous-composantes avant ce poste.',
          );
          edit.parts.splice(i, 1);
          for (const p of edit.parts) if (p.parent > i) p.parent--;
          break;
        }
        default:
          return false;
      }
      $('metreComponents').open = !!edit.parts.length;
      partsEditor();
      preview();
    } catch (error) {
      if (modal.open && $('metreError')) $('metreError').textContent = error.message;
      else tell(error.message);
    }
    return true;
  }
  return { handle, valid, calculate, relocate, expression, quantity };
})();
