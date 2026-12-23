'use strict';
// DEV-008 · Une reprise crée des lots indépendants dans le devis en cours.
const Reuse = (() => {
  const check = (v, msg) => { if (!v) throw Error(msg); };
  const path = g => [...(g.path || []), g.name].join(' › ');
  const key = (i, j) => i + '.' + j;
  const normalized = s => s.normalize('NFD').replace(/\p{M}/gu, '').toLocaleLowerCase('fr');
  const copy = (obj, keys) => clone(Object.fromEntries(
    keys.filter(k => Object.hasOwn(obj, k)).map(k => [k, obj[k]]),
  ));

  // Une variable générale de l'ancien chantier ne doit ni écraser celle du
  // nouveau, ni en hériter. Ses valeurs locales gardent les 12 décimales du métré.
  function localize(source, lot) {
    if (!source.metre) return;
    const sheets = lot.rows.filter(r => r.metre).flatMap(r => [
      r.metre.sheet, ...r.metre.parts.map(p => p.formula),
    ]);
    const names = text => new Set(
      text.normalize('NFC').toLocaleLowerCase('fr').match(/[\p{L}][\p{L}\d_]*/gu) || [],
    );
    const used = names([lot.metre, ...sheets].join('\n'));
    const scope = Metre.calculate({metre: source.metre, groups:[{...lot, rows:[]} ]});
    const vars = scope.groups[0].vars;
    const inherited = [...scope.general.vars].filter(([name]) => used.has(name));
    if (!inherited.length) return;
    const assignment = ([, v]) => {
      const n = v.value, abs = n < 0n ? -n : n;
      const digits = String(abs).padStart(13, '0');
      return v.name + ' = ' + (n < 0n ? '-' : '') + digits.slice(0, -12) + ',' + digits.slice(-12);
    };
    if (inherited.some(([name]) => vars.get(name).scope === 'group')) {
      // En cas de redéfinition d'une variable, garder sa valeur finale dans
      // ce lot. La feuille de ligne et les composantes restent éditables.
      lot.metre = [...vars].filter(([name]) => used.has(name)).map(assignment).join('\n');
    } else {
      lot.metre = [...inherited.map(assignment), lot.metre || ''].join('\n').trim();
    }
    check(lot.metre.length <= 4096, 'Trop de variables de métré à reprendre dans ce lot.');
  }

  function plan(target, source, selected) {
    check(source && source.ref !== target.ref, 'Choisissez un autre devis.');
    check(selected.size, 'Cochez les postes à reprendre.');
    const additions = [];
    let count = 0, hidden = 0, measures = 0;
    source.groups.forEach((g, i) => {
      const rows = g.rows.filter((_, j) => selected.has(key(i,j))).map(r =>
        copy(r, ['name','ref','q','unit','price','disc','tax','option','hidden',
                 ...costKeys,'metre','variants','detail','textOnly']));
      if (!rows.length) return;
      count += rows.length;
      hidden += rows.filter(r => r.hidden).length;
      measures += rows.filter(r => r.metre).length;
      const lot = {...copy(g, ['name','path','option','pageBreak','metre']), rows};
      localize(source, lot);
      additions.push(lot);
    });
    check(count === selected.size, 'La liste des postes a changé. Rouvrez la reprise.');
    const groups = [...target.groups, ...additions];
    check(groups.length <= 100 && groups.every(g => g.rows.length <= 500) &&
      groups.reduce((s,g) => s + g.rows.length, 0) <= 1500,
      'La reprise dépasserait 100 lots, 500 lignes par lot ou 1 500 lignes au total.');
    const next = {...target, groups};
    check(valid(next), 'Vérifiez les métrés et les variantes des lignes sélectionnées.');
    const added = Sections.tree({france:target.france, groups:additions}).root;
    const result = Sections.tree(next);
    check(!next.deductions?.length || result.root.net > 0n,
      'Les moins-values doivent laisser un montant à facturer.');
    return {groups, count, hidden, measures, ht:added.net, options:added.optional, ttc:result.ttc};
  }

  function open() {
    check(!Sales.locked(), 'Dupliquez le devis verrouillé avant d’ajouter des lignes.');
    const target = doc;
    const choices = docs.filter(q => q !== target && !q.direct && q.groups.some(g => g.rows.length));
    if (!choices.length) {
      show('Reprendre des lignes', '<p>Il faut un autre devis avec des postes dans ce dossier. Ouvrez ou créez un deuxième devis pour reprendre ses lots.</p>');
      return;
    }
    let source = choices[0], selected = new Set(), visible = [];
    show('Reprendre des lignes',
      '<div id="reusePanel"><div class="reuseFilters"><label>Devis source<select id="reuseFrom">' +
      choices.map((q,i) => '<option value="' + i + '">' +
        esc([q.ref,q.client,q.title,dateText(q.date)].filter(Boolean).join(' · ')) + '</option>').join('') +
      '</select></label><label>Rechercher un poste<input id="reuseFind" type="search" placeholder="Lot, article, référence…" maxlength="120"></label></div>' +
      '<div class="reuseTools"><label><input id="reuseAll" type="checkbox"> Tout cocher à l’écran</label>' +
      '<button class="reuseLink" type="button" id="reuseClear">Effacer la sélection</button></div>' +
      '<div id="reuseRows" tabindex="0" aria-label="Lots et postes du devis"></div>' +
      '<div id="reuseSummary" role="status"></div><p id="reuseError" role="alert"></p>' +
      '<p class="reuseNote">Les lots sont ajoutés à la fin de <b>' + esc(target.ref) +
      '</b>. Les prix, remises, options et métrés sont conservés. Les moins-values du devis source sont exclues. Vérifiez la TVA applicable au nouveau chantier.</p></div>',
      'reuseApply','Ajouter au devis');
    modal.className = 'reuseDialog';
    const apply = modal.querySelector('[data-act=reuseApply]');
    const list = $('reuseRows');
    const error = $('reuseError');
    const sync = (box, keys) => {
      const n = keys.filter(k => selected.has(k)).length;
      box.checked = n > 0 && n === keys.length;
      box.indeterminate = n > 0 && n < keys.length;
      box.disabled = !keys.length;
    };
    function review() {
      const all = [];
      for (const {i,keys} of visible) {
        sync($('reuseLot'+i),keys);
        all.push(...keys);
      }
      sync($('reuseAll'),all);
      $('reuseClear').disabled = !selected.size;
      apply.disabled = true;
      error.textContent = '';
      const summary = $('reuseSummary');
      summary.textContent = selected.size ? '' : 'Cochez un lot ou des postes pour voir le nouveau total.';
      if (!selected.size) return;
      try {
        const p = plan(target,source,selected);
        const hidden = selected.size - all.filter(k => selected.has(k)).length;
        summary.innerHTML = '<div><b>' + p.count + (p.count > 1 ? ' postes' : ' poste') + '</b>' +
          (hidden ? ' · ' + hidden + ' hors filtre' : '') + '</div>' +
          '<div>Ajout HT <b>' + monetary(p.ht) + '</b></div><div>Options HT hors total <b>' + monetary(p.options) +
          '</b></div><div>Nouveau total TTC <b>' + monetary(p.ttc) + '</b></div>' +
          (p.hidden ? '<small>' + p.hidden + ' poste(s) masqué(s) à l’impression. Les postes retenus restent facturés.</small>' : '') +
          (p.measures ? '<small>Les variables du devis source restent locales aux lots repris. Vérifiez les dimensions.</small>' : '');
        apply.disabled = false;
      } catch (e) { error.textContent = e.message; }
    }
    function draw() {
      const words = normalized($('reuseFind').value).split(/\s+/);
      visible = [];
      list.innerHTML = source.groups.map((g,i) => {
        const keys = [];
        const rows = g.rows.map((r,j) => {
          const label = normalized([path(g),r.ref,r.name,r.detail,...(r.variants||[]).flatMap(v=>[v.name,v.detail])].join(' '));
          if (!words.every(w => label.includes(w))) return '';
          const id = key(i,j);
          keys.push(id);
          const net = Variants.net(r);
          const note = Texts.isText(r);
          const extra = note ? (r.hidden ? 'Masqué à l’impression' : '') : [
            r.ref, r.q+' '+r.unit+' × '+r.price+' €',
            scaled(r.disc,2) ? 'Remise '+r.disc+' %' : '',
            France.vatLabel(target,r.tax), r.metre ? 'Métré' : '',
            r.variants?.length ? r.variants.length+' variante(s)' : '',
            r.hidden ? 'Masqué à l’impression' : '',
          ].filter(Boolean).join(' · ');
          return '<label class="reuseRow"><input type="checkbox" data-post="'+id+'" '+(selected.has(id)?'checked':'')+'>' +
            '<span>'+esc(r.name||'Poste sans nom')+Texts.block(r)+
            (extra?'<small>'+esc(extra)+'</small>':'')+'</span>' +
            '<span class="reusePrice">'+(note?'Texte libre':net<0n?'À corriger':monetary(net)+' HT')+
            (r.option||g.option?'<small>Option hors total</small>':'')+'</span></label>';
        }).join('');
        if (!keys.length) return '';
        visible.push({i,keys});
        return '<label class="reuseLot"><input type="checkbox" id="reuseLot'+i+'" data-lot="'+i+'">' +
          esc(path(g))+' · '+keys.length+(words.some(Boolean)?' affiché(s)':'')+'</label>'+rows;
      }).join('') || '<p>Aucun poste trouvé.</p>';
      list.scrollTop = 0;
      review();
    }
    function select(keys, checked) {
      for (const k of keys) checked ? selected.add(k) : selected.delete(k);
      for (const box of list.querySelectorAll('[data-post]')) box.checked = selected.has(box.dataset.post);
      review();
    }
    list.onchange = ({target:box}) => {
      if (box.dataset.post) select([box.dataset.post],box.checked);
      else if (box.dataset.lot) select(visible.find(g=>g.i===Number(box.dataset.lot)).keys,box.checked);
    };
    $('reuseAll').onchange = e => select(visible.flatMap(g=>g.keys),e.target.checked);
    $('reuseClear').onclick = () => select([...selected], false);
    $('reuseFind').oninput = draw;
    $('reuseFrom').onchange = e => {
      source = choices[Number(e.target.value)];
      selected.clear();
      $('reuseFind').value = '';
      draw();
    };
    apply.onclick = e => {
      e.stopPropagation();
      try {
        check(doc === target && docs.includes(source) && !Sales.locked(), 'Devis modifié ou verrouillé. Rouvrez la reprise.');
        const p = plan(doc,source,selected);
        const index = doc.groups.length, original = clone(doc), undo = [...past], redo = future;
        remember();
        doc.groups = p.groups;
        if (!storeDoc()) {
          Object.assign(doc, original);
          past = undo;
          future = redo;
          $('undo').disabled = !past.length;
          $('redo').disabled = !future.length;
          throw Error('Aucun ajout. Vérifiez le stockage local et rechargez le dossier en cas de modification dans un autre onglet.');
        }
        foldedRoot = false;
        view = 'lines';
        active = [index,0];
        closePanel();
        render();
        document.querySelector('[data-act=reuseLines]')?.focus();
        document.querySelector('.line[data-a="'+index+'"]')?.scrollIntoView({block:'nearest'});
        tell('Lignes ajoutées. Annuler rétablit le devis précédent.' +
          (original.france?.contract?.signed ? ' Revérifiez le contrat et les justificatifs.' : ''));
      } catch (err) { error.textContent = err.message; }
    };
    draw();
  }
  function handle(k) {
    if (k !== 'reuseLines') return false;
    try { open(); } catch (e) { tell(e.message); }
    return true;
  }
  return {handle,plan};
})();
