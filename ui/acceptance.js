'use strict';
// Acceptation d'un devis privé et préparation des justificatifs d'aides.
// Le moyen de signature ne suffit jamais à fixer le régime de conclusion.
const Acceptance = (() => {
  const choices = {
    method: {
      unknown: 'À préciser',
      email: 'Accord par e-mail',
      portal: 'Signature sur un portail',
      paper: 'Accord papier',
    },
    aid: {
      unknown: 'À identifier',
      cee: 'Certificats d’économies d’énergie (CEE)',
      mpr: 'MaPrimeRénov’ par geste',
      both: 'MaPrimeRénov’ par geste et CEE à vérifier',
      global: 'MaPrimeRénov’ · rénovation d’ampleur',
      other: 'Autre dispositif à vérifier',
    },
    partners: {
      unknown: 'À préciser',
      none: 'Aucun sous-traitant',
      one: 'Un rang',
      two: 'Deux rangs',
      more: 'Plus de deux rangs',
    },
  };
  const labels = {
    method: 'Moyen d’acceptation du devis',
    acceptRef: 'Réf. de l’accord et de la version acceptée',
    webRef: 'Réf. du contrôle de la rétractation sur le portail',
    aid: 'Financement envisagé',
    partners: 'Profondeur de la sous-traitance',
    trades: 'Travaux, catégories et performances techniques',
    qualifications: 'Qualifications par catégorie, validité ou absence',
    impact: 'Conséquences des qualifications et conditions des aides',
    partnerInfo: 'Sous-traitants nommés, lots, qualifications ou absence et conséquences',
    annexRef: 'Réf. de remise préalable des justificatifs et annexes',
    offerDate: 'Engagement écrit CEE',
    visit: 'Visite technique de l’installateur',
    receipt: 'Accusé de réception de la demande Anah',
    award: 'Décision d’attribution Anah, si obtenue',
  };
  const dates = ['offerDate', 'visit', 'receipt', 'award'];
  const keys = Object.keys(labels);
  const base = Object.fromEntries(keys.map(k => [k, choices[k] ? 'unknown' : '']));
  const cee = p => ['cee', 'both'].includes(p.aid);
  const mpr = p => ['mpr', 'both', 'global'].includes(p.aid);
  const subcontract = p => ['one', 'two', 'more'].includes(p.partners);
  const energyKeys = keys.slice(keys.indexOf('aid'));
  function applicable(c, p, k) {
    if (k === 'webRef') return c.channel === 'online' && c.work !== 'newbuild';
    if (!energyKeys.includes(k)) return true;
    if (c.work !== 'energy') return false;
    if (k === 'partnerInfo') return subcontract(p);
    if (k === 'offerDate') return cee(p);
    if (dates.includes(k)) return mpr(p);
    return true;
  }
  function valid(c) {
    if (!Object.hasOwn(c, 'process')) return c.work !== 'newbuild';
    const p = c.process;
    return !!p && typeof p === 'object' && !Array.isArray(p) &&
      Object.keys(p).length === keys.length && keys.every(k =>
        Object.hasOwn(p, k) && typeof p[k] === 'string' &&
        p[k].trim() === p[k] && p[k].length <= 220 && !/[\x00-\x1f]/.test(p[k]) &&
        (!choices[k] || Object.hasOwn(choices[k], p[k])) &&
        (!dates.includes(k) || !p[k] || SalesBook.isDate(p[k])) &&
        (applicable(c, p, k) || p[k] === base[k]));
  }
  function issues(q, actual = '') {
    const c = q.france.contract, p = c.process;
    const items = [];
    const need = (valid, text, key) => {
      if (!valid) items.push({ text, key });
    };
    if (c.work === 'newbuild') {
      need(false, 'Construction neuve ou transformation importante. Faites qualifier le contrat et les garanties avant tout transfert.', 'work');
      return items;
    }
    if (!p) return items; // lecture des dossiers antérieurs
    need(p.method !== 'unknown', 'Préciser comment le devis a été accepté.', 'method');
    need(p.acceptRef, 'Référencer l’accord et la version du devis conservée avec les annexes.', 'acceptRef');
    if (c.channel === 'online') {
      need(p.method === 'portal', 'Pour une acceptation via interface en ligne, vérifier le portail de signature et le cadre de conclusion.', 'method');
      need(p.webRef, 'Contrôler le parcours de rétractation du portail, la confirmation et l’accusé durable horodaté.', 'webRef');
    }
    if (p.method === 'portal' && c.channel === 'remote')
      need(false, 'Vérifier si la signature sur le portail relève de la conclusion via interface en ligne ou hors établissement.', 'channel');
    need(c.work !== 'unknown', 'Qualifier l’intervention avant de figer le devis accepté.', 'work');
    if (c.work !== 'energy') return items;
    need(p.aid !== 'unknown', 'Identifier le dispositif d’aide avant de conclure.', 'aid');
    need(p.trades, 'Préciser la catégorie et les performances de chaque lot.', 'trades');
    need(p.qualifications, 'Indiquer les qualifications détenues ou absentes par catégorie de travaux.', 'qualifications');
    need(p.impact, 'Expliquer les effets sur les aides et les conditions restant à vérifier.', 'impact');
    need(p.partners !== 'unknown', 'Préciser les rangs de sous-traitance.', 'partners');
    if (subcontract(p)) need(p.partnerInfo, 'Nommer chaque sous-traitant et préciser ses qualifications par lot.', 'partnerInfo');
    if (p.aid !== 'unknown' && p.aid !== 'other' && c.signed >= '2026-01-01')
      need(p.partners !== 'more', 'Le financement sélectionné limite la sous-traitance à deux rangs dans le champ de l’article 26 de la loi du 30 juin 2025.', 'partners');
    need(p.annexRef, 'Référencer la remise avant signature des justificatifs applicables et leur annexion au contrat.', 'annexRef');
    const milestones = [c.start, actual].filter(Boolean);
    if (cee(p)) {
      need(p.offerDate, 'CEE · Vérifier la date d’engagement écrit de l’opérateur.', 'offerDate');
      if (p.offerDate) {
        need(milestones.every(d => p.offerDate < d), 'CEE · L’engagement doit précéder le début de réalisation.', 'offerDate');
        if (c.signed) {
          const days = (Date.parse(p.offerDate) - Date.parse(c.signed)) / 86400000;
          need(days <= 14, 'CEE · Plus de quatorze jours après la conclusion. Vérifier la date réelle d’engagement de l’opération et le dispositif.', 'offerDate');
        }
      }
    }
    if (mpr(p)) {
      need(p.visit && p.visit <= q.date, 'MaPrimeRénov’ · Vérifier la visite préalable au devis pour les travaux soumis à qualification.', 'visit');
      need(p.receipt, 'MaPrimeRénov’ · Renseigner l’accusé de réception Anah avant de figer ce devis dans le simulateur.', 'receipt');
      if (p.receipt && milestones.length)
        need(milestones.every(d => p.receipt < d), 'MaPrimeRénov’ · Début prévu ou réalisation sans accusé Anah antérieur. Faire examiner les dérogations.', 'receipt');
      if (p.award)
        need(p.receipt && p.award >= p.receipt, 'Vérifier l’ordre des dates de réception et d’attribution Anah.', 'award');
    }
    return items;
  }
  function review(q, inv, need, notes) {
    const c = q.france.contract, p = c.process;
    for (const { text, key } of issues(q, inv?.france?.performed)) need(false, text, key);
    if (!p || c.work === 'newbuild') return;
    if (['email', 'portal'].includes(p.method))
      notes.push('Conserver la version reçue, les annexes, le consentement, l’identité et les dates. À partir de 120 € pour un contrat électronique concerné, vérifier la conservation et l’accès pendant la durée légale. Le JSON ne constitue pas un archivage probant.');
    if (p.method === 'portal')
      notes.push('BatiCraft ne signe pas et ne fournit pas de portail de rétractation. Vérifier le prestataire, le parcours et les preuves.');
    if (c.work !== 'energy') return;
    notes.push('Qualification, validité, annexes et éligibilité à confirmer par lot. Aucune aide déduite automatiquement. Ne pas utiliser pour la prospection énergétique.');
    if (cee(p) && p.offerDate && p.offerDate >= c.signed && c.signed)
      notes.push('CEE · Privilégier un engagement avant signature. Vérifier la chronologie exacte, les conditions de l’offre et le cas prévu à R. 221-22 pour une personne physique.');
    if (mpr(p)) {
      if (!p.award || (c.start && c.start < p.award))
        notes.push('MaPrimeRénov’ · Attendre de préférence l’accord Anah. L’accusé de réception ne garantit aucune aide.');
      if (p.visit === q.date) notes.push('Vérifier que la visite a précédé l’établissement du devis le même jour.');
    }
    if (p.aid === 'global') notes.push('Rénovation d’ampleur · Vérifier le rendez-vous France Rénov’, l’accompagnement et l’absence de CEE séparés sur les mêmes travaux.');
  }
  function paper(c, put) {
    const p = c.process;
    if (!p || c.work !== 'energy') return;
    put('Financement à confirmer', choices.aid[p.aid]);
    put('Visite technique', p.visit && dateText(p.visit));
    put('Travaux et performances', p.trades);
    put('Qualifications de l’entreprise', p.qualifications);
    put('Incidence sur les aides', p.impact);
    put('Sous-traitance', choices.partners[p.partners]);
    put('Entreprises intervenantes', p.partnerInfo);
    put('Justificatifs', 'Contrôler les documents remis et les annexes. Aucune aide garantie.');
  }
  function display(show) {
    const get = k => $('fr-' + k).value;
    const c = { work: get('work'), channel: get('channel') };
    const p = { partners: get('partners'), aid: get('aid') };
    $('frEnergy').hidden = c.work !== 'energy';
    for (const k of keys) show([k], applicable(c, p, k));
    $('frAcceptHelp').textContent = get('method') === 'portal'
      ? 'Vérifiez qui était présent à la signature. Pour une vente à distance via interface, contrôlez la fonction gratuite de rétractation, la confirmation et l’accusé sur support durable.'
      : 'Un retour par e-mail ne suffit pas à qualifier la vente à distance. Vérifiez la visite, les négociations, la présence du professionnel et le délai de réflexion.';
  }
  function read(c) {
    const p = Object.fromEntries(keys.map(k => {
      const field = $('fr-' + k);
      return [k, field.parentElement.hidden ? base[k] : field.value.trim()];
    }));
    if (c.work === 'energy' || c.work === 'newbuild' || keys.some(k => p[k] !== base[k])) c.process = p;
  }
  function reset(c) {
    if (c.process) c.process = { ...base, method: c.process.method, aid: c.process.aid };
  }
  return { labels, choices, base, dates, keys, valid, issues, review, paper, display, read, reset };
})();
