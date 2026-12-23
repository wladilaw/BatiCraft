'use strict';
// GL-004 · LPF A47 A-1, VI et VII, profil BIC à 18 colonnes.
// La validation définitive et la numérotation restent du ressort du logiciel du cabinet.
const Fec = (() => {
  const { check, isDate } = SalesBook;
  const header = Object.freeze([
    'JournalCode', 'JournalLib', 'EcritureNum', 'EcritureDate', 'CompteNum', 'CompteLib',
    'CompAuxNum', 'CompAuxLib', 'PieceRef', 'PieceDate', 'EcritureLib', 'Debit',
    'Credit', 'EcritureLet', 'DateLet', 'ValidDate', 'Montantdevise', 'Idevise',
  ]);
  const journals = {
    AN: 'À-nouveaux', OD: 'Opérations diverses', AC: 'Achats', VE: 'Ventes',
    BQ: 'Banque', CA: 'Caisse',
  };
  const maxBytes = 5000000;
  const compact = (s) => s && isDate(s) ? s.replaceAll('-', '') : s || '';
  const valid = (s) => /^\d{8}$/.test(s) && isDate(s.slice(0, 4) + '-' + s.slice(4, 6) + '-' + s.slice(6));
  const identifier = (...parts) => JSON.stringify(parts);

  // Le contrôle des montants ne passe jamais par des nombres flottants.
  function cents(s) {
    if (!/^[+-]?\d{1,17}(,\d{1,2})?$/.test(s)) return null;
    const [whole, fraction = ''] = s.replace(/^[+-]/, '').split(',');
    return BigInt(whole + fraction.padEnd(2, '0')) * (s.startsWith('-') ? -1n : 1n);
  }
  function audit(rows, draft) {
    const groups = new Map(), missing = new Map(), diagnostics = [];
    let debit = 0n, credit = 0n, faults = 0, lastValidation = '';
    function problem(line, message) {
      faults++;
      if (diagnostics.length < 60) diagnostics.push({ line, message });
    }
    const sequence = new Map();
    for (const [i, values] of rows.entries()) {
      const line = i + 2;
      if (values.length !== 18) {
        problem(line, 'La ligne doit comporter 18 champs.');
        continue;
      }
      const [journal, title, no, date, account, name, aux, auxName, ref, pieceDate, label,
        dr, cr, letter, letterDate, validation, foreign, currency] = values;
      const key = identifier(journal, draft ? draft[i].ref : no || ref);
      const issues = (s) => problem(line, s);
      for (const [n, value] of values.entries()) {
        if (/[\x00-\x1f\x7f]/.test(value)) issues('Caractère de contrôle dans ' + header[n] + '.');
        if (draft && ![11, 12].includes(n) && /^[\s\uFEFF]*[=+@\-＝＋＠－]/u.test(value))
          issues('Préfixe de formule dans ' + header[n] + '. Corrigez la donnée source.');
      }
      if (![journal, title, name, ref, label].every((v) => v.trim()))
        issues('Journal, libellé de compte, référence ou libellé d’écriture absent.');
      if (!/^\d{3}/.test(account)) issues('Le compte doit commencer par trois chiffres.');
      if (!!aux.trim() !== !!auxName.trim()) issues('Le code tiers et son libellé doivent aller ensemble.');
      if (!valid(date)) issues('Date d’écriture invalide.');
      if (!pieceDate && draft) missing.set(key, journal + ' · ' + ref);
      else if (!valid(pieceDate)) issues('Date de pièce absente ou invalide.');
      if (!!letter.trim() !== !!letterDate || (letterDate && !valid(letterDate)))
        issues('Lettrage et date de lettrage incohérents.');
      if (!!foreign !== !!currency || (foreign && cents(foreign) === null))
        issues('Montant en devise et identifiant à vérifier.');
      const a = cents(dr), b = cents(cr);
      if (a === null || b === null) issues('Débit ou crédit invalide. Utilisez la virgule décimale.');
      else if ((a && b) || (!a && !b && !foreign))
        issues('Une ligne en euros doit mouvementer un seul côté.');
      if (draft && (a < 0n || b < 0n)) issues('Montant négatif inattendu dans le brouillon.');
      if (!draft) {
        if (!no.trim()) issues('Numéro d’écriture manquant.');
        if (!valid(validation)) issues('Date de validation absente ou invalide.');
        else {
          if (lastValidation > validation) issues('Ordre chronologique de validation à vérifier.');
          lastValidation = validation;
        }
      }
      if (!groups.has(key)) {
        groups.set(key, { line, last: line - 1, date, validation, journal, ref, pieceDate, balance: 0n, count: 0 });
        // Pour un profil numérique, signaler les inversions. Une séquence par
        // journal ou une séquence commune sont toutes deux possibles.
        if (!draft && /^\d{1,24}$/.test(no)) {
          const previous = sequence.get(journal);
          if (previous != null && previous >= BigInt(no))
            issues('Inversion de numéros dans le même journal.');
          sequence.set(journal, BigInt(no));
        }
      }
      const group = groups.get(key);
      if (group.last + 1 !== line)
        issues('Lignes non contiguës pour un même numéro d’écriture. Vérifiez le regroupement.');
      group.last = line;
      if (group.date !== date || group.validation !== validation)
        issues('Dates différentes pour une même écriture.');
      if (draft && (group.ref !== ref || group.pieceDate !== pieceDate))
        issues('Justificatifs divergents dans une même écriture.');
      group.count++;
      if (a !== null && b !== null) {
        debit += a;
        credit += b;
        group.balance += a - b;
      }
    }
    for (const group of groups.values()) {
      if (group.count < 2 || group.balance !== 0n)
        problem(group.line, 'Écriture incomplète ou déséquilibrée · ' + group.journal + ' · ' + group.ref);
    }
    if (!rows.length) problem(1, 'Aucune ligne d’écriture disponible.');
    return { debit, credit, faults, diagnostics, count: groups.size,
      missing: missing.size, references: Array.from(missing.values()), size: rows.length };
  }

  function prepare(d) {
    const rows = d.rows.map((r) => {
      // Les lignes manuelles portent leurs propres auxiliaires. Les journaux
      // dérivés recopient le tiers sur toutes les lignes, y compris les charges.
      const auxiliary = r.account === d.accounts.client || r.account === d.accounts.vendor ||
        r.journal === 'AN' || r.journal === 'OD';
      const amount = (v) => typeof v === 'bigint' ? Supply.eur(v) : '';
      return [
        r.journal, Object.hasOwn(journals, r.journal) ? journals[r.journal] : '', '', compact(r.date),
        r.account, r.accountName, auxiliary ? r.party : '', auxiliary ? r.name : '',
        r.pieceRef || r.ref, compact(r.pieceDate), r.label, amount(r.debit), amount(r.credit),
        r.letter, compact(r.letterDate), '', '', '',
      ].map((v) => String(v ?? ''));
    });
    return { ...audit(rows, d.rows), rows };
  }
  function file(draft) {
    check(!draft.faults && draft.rows.length, 'Corrigez les lignes avant de créer le brouillon.');
    return [header, ...draft.rows].map((r) => r.join('\t')).join('\r\n') + '\r\n';
  }
  function inspect(text) {
    check(typeof text === 'string' && text.length <= maxBytes, 'Fichier vide ou trop volumineux.');
    const clean = text.replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n').replace(/\n$/, '');
    const lines = clean.split('\n', 25002);
    check(lines.length <= 25001, 'Le contrôle est limité à 25 000 lignes.');
    const delimiter = lines[0].includes('\t') ? '\t' : '|';
    check(lines[0] === header.join(delimiter),
      'En-tête inattendu. Le contrôle accepte les 18 champs BIC dans l’ordre, séparés par des tabulations ou des barres verticales.');
    return audit(lines.slice(1).map((s) => s.split(delimiter, 19)), null);
  }

  function details(report) {
    if (!report.faults) return '';
    return '<div class="fcWarn"><strong>' + report.faults + ' anomalie(s) détectée(s)</strong>' +
      '<ul>' + report.diagnostics.map(({ line, message }) =>
        '<li>Ligne ' + line + ' · ' + esc(message) + '</li>').join('') + '</ul>' +
      (report.faults > report.diagnostics.length ? '<small>Affichage limité aux 60 premiers signalements.</small>' : '') + '</div>';
  }
  function mount(root, d, { account, download }) {
    const draft = prepare(d);
    const filename = 'BatiCraft-BROUILLON-' + d.from + '_' + d.to + '.txt';
    const find = (selector) => root.querySelector(selector);
    root.innerHTML = '<div class="fcWrap">' +
      '<section class="hubCard fcCard"><div class="fcHead"><div><h3>Préparation du FEC</h3>' +
      '<p>Profil BIC · 18 colonnes · fichier TXT tabulé · montants en euros</p></div>' +
      '<button class="btn primary" type="button" id="fcDownload" ' + (draft.faults ? 'disabled' : '') +
      '>Télécharger le brouillon</button></div>' +
      '<div class="fcNotice"><b>Document de travail · ne pas transmettre au fisc</b>' +
      '<p>Les numéros définitifs et les dates de validation restent vides. Le cabinet doit contrôler la séquence, les à-nouveaux, l’inventaire et l’exhaustivité de l’exercice.</p></div>' +
      '<dl class="fcStats"><div><dt>Opérations</dt><dd>' + draft.count + '</dd></div>' +
      '<div><dt>Lignes</dt><dd>' + draft.size + '</dd></div><div><dt>Débit</dt><dd>' +
      monetary(draft.debit) + '</dd></div><div><dt>Crédit</dt><dd>' + monetary(draft.credit) +
      '</dd></div></dl>' + details(draft) +
      (draft.missing ? '<details class="fcWarn" id="fcMissing"><summary>' + draft.missing +
      ' opération(s) sans date de justificatif</summary><p>Complétez ces dates dans le logiciel de comptabilité.</p><ul>' +
      draft.references.map((v) => '<li>' + esc(v) + '</li>').join('') + '</ul></details>' : '') +
      (d.issues.length ? '<details class="fcWarn"><summary>' + d.issues.length +
      ' point(s) du grand livre à examiner avant toute reprise</summary><ul>' + d.issues.map((x) =>
        '<li>' + esc([x.ref, x.reason].filter(Boolean).join(' · ')) + '</li>').join('') + '</ul></details>' : '') +
      '<p class="error" role="alert" id="fcError"></p></section>' +
      '<section class="hubCard fcCard"><div class="fcHead"><h3>Aperçu des lignes</h3>' +
      '<p>Faites défiler pour voir les 18 champs. Un compte ouvre son grand livre.</p></div>' +
      '<div tabindex="0" role="region" aria-label="Aperçu des 18 champs" class="fcScroll"><table id="fcGrid">' +
      '<thead><tr>' + header.map((v) => '<th scope="col">' + v + '</th>').join('') +
      '</tr></thead><tbody></tbody></table></div>' +
      '<div class="fcPage"><button type="button" class="btn" id="fcPrev">Précédent</button>' +
      '<span id="fcPage"></span><button type="button" class="btn" id="fcNext">Suivant</button></div></section>' +
      '<section class="hubCard fcCard"><h3>Contrôler un fichier d’essai</h3>' +
      '<p>Lecture locale sans import · UTF-8, tabulations ou barres verticales, 5 Mo et 25 000 lignes maximum. Utilisez uniquement des données fictives.</p>' +
      '<input type="file" id="fcFile" accept=".txt,.tsv" aria-label="Fichier d’essai à contrôler">' +
      '<div id="fcStatus" role="status"></div><p>Le contrôle vérifie la structure, les dates, les champs associés et l’équilibre par écriture. Il ne certifie ni la continuité des séquences ni la conformité du fichier.</p></section></div>';
    let page = 0;
    function preview() {
      const start = page * 35;
      find('#fcGrid tbody').innerHTML = draft.rows.slice(start, start + 35).map((r) => '<tr>' +
        r.map((v, i) => '<td>' + (i === 4 ? '<button type="button" class="hubLink" data-fc-account="' +
          esc(v) + '">' + esc(v) + '</button>' : esc(v || '—')) + '</td>').join('') + '</tr>').join('');
      find('#fcPrev').disabled = page === 0;
      find('#fcNext').disabled = start + 35 >= draft.size;
      find('#fcPage').textContent = draft.size ?
        'Lignes ' + (start + 1) + ' à ' + Math.min(start + 35, draft.size) + ' sur ' + draft.size : 'Aucune ligne';
    }
    find('#fcGrid').onclick = (event) => {
      const btn = event.target.closest('[data-fc-account]');
      if (btn) account(btn.dataset.fcAccount);
    };
    find('#fcPrev').onclick = () => { page--; preview(); };
    find('#fcNext').onclick = () => { page++; preview(); };
    find('#fcDownload').onclick = () => {
      try {
        download(filename, new Blob([file(draft)], { type: 'text/plain;charset=utf-8' }));
      } catch (e) {
        find('#fcError').textContent = e.message;
      }
    };
    const status = find('#fcStatus');
    let revision = 0;
    find('#fcFile').onchange = async (event) => {
      const id = ++revision;
      const source = event.target.files[0];
      status.textContent = '';
      if (!source) return;
      try {
        check(source.size <= maxBytes, 'Fichier supérieur à 5 Mo.');
        const bytes = await source.arrayBuffer();
        if (id !== revision) return;
        const text = new TextDecoder('utf-8', { fatal: true }).decode(bytes);
        const report = inspect(text);
        status.innerHTML = '<b>' + report.size + ' ligne(s) contrôlée(s)</b>' +
          (report.faults ? details(report) : '<p>Aucune anomalie repérée par ces contrôles.</p>');
      } catch (e) {
        if (id === revision) status.textContent = e instanceof TypeError ?
          'Fichier illisible. Choisissez un fichier texte UTF-8.' : e.message;
      }
    };
    preview();
  }
  return { mount, header, prepare, file, inspect };
})();
