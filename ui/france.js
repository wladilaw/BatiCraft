'use strict';
// Aide au contrôle des dossiers privés français de travaux. Aucune transmission.
const France = (() => {
  const choices = {
    kind: {
      demo: 'Simulation libre',
      pro: 'Professionnel · marché privé',
      person: 'Particulier · marché privé',
    },
    vat: {
      normal: 'TVA selon les lignes',
      reverse: 'Autoliquidation BTP',
      franchise: 'Franchise en base',
    },
    nature: {
      services: 'Prestations de services',
      goods: 'Livraisons de biens',
      mixed: 'Livraisons de biens et prestations de services',
    },
    form: { unknown: 'À préciser', ei: 'Entrepreneur individuel', company: 'Société' },
    size: { unknown: 'À préciser', small: 'PME ou micro', large: 'GE, ETI ou groupe TVA' },
    insurance: {
      unknown: 'À vérifier',
      decennial: 'Décennale obligatoire',
      other: 'Assurance professionnelle',
      none: 'Hors obligation identifiée',
    },
    waste: { unknown: 'À vérifier', yes: 'Travaux concernés', none: 'Hors champ vérifié' },
  };
  const labels = {
    kind: 'Type de client',
    vat: 'Régime de TVA',
    nature: 'Nature de l’opération',
    delivery: 'Adresse de livraison si différente',
    form: 'Statut du prestataire',
    size: 'Catégorie de l’émetteur',
    sellerId: 'SIREN de l’entreprise',
    sellerAddress: 'Adresse du prestataire ou siège',
    sellerBill: 'Adresse de facturation si différente',
    company: 'Forme juridique et capital',
    register: 'Immatriculation et ville, si applicable',
    sellerVat: 'N° de TVA du prestataire',
    buyerId: 'SIREN du client',
    buyerVat: 'N° de TVA du preneur',
    buyerAddress: 'Adresse du client',
    buyerBill: 'Adresse de facturation si différente',
    order: 'Numéro du bon de commande, si établi',
    discount: 'Escompte pour paiement anticipé',
    debit: 'Option pour le paiement de la taxe d’après les débits',
    subcontract:
      'Je simule des travaux immobiliers éligibles, sous-traités pour un preneur assujetti, hors franchise du prestataire.',
    reduced: 'Référence de la certification du client ou du justificatif applicable',
    insurance: 'Assurance du chantier',
    policy: 'Contrat, assureur, coordonnées, garant éventuel et zone couverte',
    waste: 'Gestion des déchets',
    quantity: 'Quantité totale estimée avec unité',
    sorting: 'Tri, collecte séparée et enlèvement',
    centre: 'Point de collecte, raison sociale, adresse et type',
    cost: 'Coût estimé des déchets, déjà inclus au devis',
    duration: 'Début et durée estimée des travaux',
    travel: 'Déplacement, si applicable',
    fee: 'Coût du devis ou gratuité',
  };
  const checks = ['subcontract', 'debit'];
  const keys = Object.keys(labels);
  const base = Object.fromEntries(
    keys.map((k) => [k, checks.includes(k) ? false : choices[k] ? Object.keys(choices[k])[0] : '']),
  );
  base.discount = 'Néant';
  Object.assign(labels, Consumer.labels, Acceptance.labels);
  Object.assign(choices, Consumer.choices, Acceptance.choices);
  const format = (q) =>
    q.letterhead || q.corrects || q.deductions?.length || q.groups?.some(g=>g.rows.some(r=>r.variants?.length)) ? 'BatiCraft/5' :
    q.france?.contract?.process ? 'BatiCraft/4' : q.france?.contract ? 'BatiCraft/3' : q.france ? 'BatiCraft/2' : 'BatiCraft/1';
  // Contrôle de saisie de l'Insee. Ne valide ni l'attribution ni l'activité.
  function validSiren(id) {
    if (typeof id !== 'string' || !/^\d{9}$/.test(id) || id === '000000000') return false;
    let sum = 0;
    for (let i = 0; i < id.length; i++) {
      const n = Number(id[i]) * (i % 2 === 1 ? 2 : 1);
      sum += n > 9 ? n - 9 : n;
    }
    return sum % 10 === 0;
  }
  function fromVat(value) {
    const compact = value.replace(/\s/g, '').toUpperCase();
    const id = compact.slice(4);
    return /^FR\d{11}$/.test(compact) && validSiren(id) ? id : '';
  }
  const issuer = [
    'form',
    'size',
    'sellerId',
    'sellerVat',
    'company',
    'register',
    'sellerAddress',
    'sellerBill',
  ];
  function issuerSource(q, others, id = '') {
    const matches = others.filter(
      (d) =>
        d !== q &&
        q.business.trim() &&
        d.business.trim() === q.business.trim() &&
        /^\d{9}$/.test(d.france?.sellerId) &&
        (!id || id === d.france.sellerId),
    );
    if (new Set(matches.map((d) => d.france.sellerId)).size !== 1) return null;
    return validSiren(matches[0].france.sellerId) ? matches[0] : null;
  }
  function resetTerms(f) {
    Consumer.reset(f);
    f.order = f.reduced = '';
    if (f.vat === 'reverse') {
      f.vat = 'normal';
      f.subcontract = false;
    }
  }
  function copy(doc, ref, date) {
    const next = { ...JSON.parse(JSON.stringify(doc)), ref, date };
    delete next.corrects;
    delete next.tracking;
    if (next.france) resetTerms(next.france);
    return next;
  }
  function updateHeader(q, p) {
    const f = q.france;
    if (!f) return;
    if (p.business !== q.business) {
      delete q.france;
      tell('Émetteur modifié. Reprenez les mentions et contrôlez la TVA.');
      return;
    }
    if (
      p.client !== q.client ||
      p.site !== q.site ||
      p.date !== q.date ||
      p.ref !== q.ref ||
      p.title !== q.title ||
      ['validity', 'terms'].some((k) => Object.hasOwn(p, k) && (p[k] || '') !== (q[k] || ''))
    ) {
      resetTerms(f);
      if (p.client !== q.client)
        f.buyerId = f.buyerVat = f.buyerAddress = f.buyerBill = f.delivery = '';
      tell('Devis modifié. Revérifiez le contrat et les justificatifs dans Mentions France.');
    }
  }
  const shortcuts = [
    ['email', 'Accord par e-mail'],
    ['portal', 'Signature en ligne'],
    ['away', 'Hors établissement'],
    ['remote', 'À distance'],
    ['shop', 'En établissement'],
    ['pro', 'Client professionnel'],
    ['free', 'Devis gratuit'],
    ['travel', 'Déplacement inclus'],
    ['issuer', 'Reprendre l’entreprise'],
    ['siren', 'Extraire les SIREN des n° de TVA'],
    ['undo', 'Annuler le raccourci'],
  ];
  function macroBar() {
    return (
      '<div class="fr-tools"><h3>Raccourcis de saisie</h3><div>' +
      shortcuts
        .map(([id, text]) => '<button type="button" data-macro="' + id + '">' + text + '</button>')
        .join('') +
      '</div><small id="frMacroStatus" role="status">E-mail et signature en ligne préparent un devis de particulier. Vérifiez les circonstances avant de choisir le cadre juridique.</small></div>'
    );
  }
  function bindMacros(q, update, dirty) {
    const field = (k) => $('fr-' + k);
    const controls = [...$('frForm').querySelectorAll('input,select')];
    const button = (k) => $('frForm').querySelector('[data-macro="' + k + '"]');
    let previous = null;
    const source = () => issuerSource(q, docs, field('sellerId').value.replace(/\s/g, ''));
    function extracted() {
      const pairs = [];
      for (const role of ['seller', 'buyer']) {
        const fieldId = field(role + 'Id'),
          vat = field(role + 'Vat');
        if (fieldId.value.trim() || fieldId.parentElement.hidden || vat.parentElement.hidden)
          continue;
        const id = fromVat(vat.value);
        if (id) pairs.push([fieldId, id]);
      }
      return pairs;
    }
    function refresh() {
      const kind = field('kind').value;
      for (const k of ['email', 'portal', 'away', 'remote', 'shop']) button(k).disabled = kind === 'pro';
      button('pro').disabled = kind !== 'demo';
      button('undo').disabled = !previous;
      button('free').disabled = kind === 'demo' || !!field('fee').value;
      button('travel').disabled = kind === 'demo' || !!field('travel').value;
      button('siren').disabled = kind === 'demo' || !extracted().length;
      button('siren').title =
        'Renseignez le numéro de TVA français. Seuls les SIREN vides seront complétés.';
      const d = source();
      button('issuer').disabled = kind === 'demo' || !d;
      button('issuer').title = d
        ? 'Champs vides de l’émetteur uniquement · devis ' + d.ref
        : 'Il faut un autre devis pour la même entreprise et un SIREN non ambigu.';
    }
    function clearEngagement() {
      field('acceptRef').value = field('webRef').value = '';
      for (const k of ['signed', 'notice', 'start', 'early', 'advance'])
        field(k).value = Consumer.base[k];
    }
    function mark(message) {
      $('frMacroStatus').textContent = message;
      update();
      refresh();
      dirty();
    }
    $('frForm').oninput = (e) => {
      previous = null;
      if (['fr-kind', 'fr-channel', 'fr-nature', 'fr-method'].includes(e.target.id)) clearEngagement();
      if (e.target.id === 'fr-work') {
        field('acceptRef').value = field('notice').value = field('early').value = '';
        field('pricing').value = field('webRef').value = '';
        for (const k of Acceptance.keys.slice(3)) field(k).value = Acceptance.base[k];
      }
      if (e.target.id === 'fr-aid') {
        for (const k of [...Acceptance.dates, 'annexRef']) field(k).value = '';
      }
      if (e.target.id === 'fr-partners') field('partnerInfo').value = '';
      if (
        e.target.id === 'fr-sellerId' &&
        q.france?.sellerId &&
        field('sellerId').value.replace(/\s/g, '') !== q.france.sellerId
      ) {
        clearEngagement();
        field('subcontract').checked = false;
        field('sellerVat').value = '';
        field('reduced').value = '';
      }
      if (e.target.id === 'fr-signed') {
        field('acceptRef').value = field('notice').value = field('early').value = '';
      }
      if (e.target.id === 'fr-vat') field('subcontract').checked = false;
      if (e.target.id === 'fr-kind') {
        field('subcontract').checked = false;
        for (const k of [
          'buyerId',
          'buyerVat',
          'buyerAddress',
          'buyerBill',
          'delivery',
          'order',
          'reduced',
        ])
          field(k).value = '';
      }
      mark('');
    };
    for (const [key, title] of shortcuts)
      button(key).onclick = () => {
        if (key === 'undo') {
          if (previous)
            controls.forEach((el, i) => {
              if (el.type === 'checkbox') el.checked = previous[i];
              else el.value = previous[i];
            });
          previous = null;
          mark('Raccourci annulé.');
          return;
        }
        previous = controls.map((el) => (el.type === 'checkbox' ? el.checked : el.value));
        let message = title + ' · Vérifiez le choix avant de l’appliquer.';
        if (key === 'siren') {
          for (const [el, id] of extracted()) el.value = id;
          message = 'SIREN extraits. Vérifiez les identifiants dans les registres officiels.';
        } else if (key === 'issuer') {
          const d = source();
          if (!d) return;
          for (const k of issuer) {
            const el = field(k);
            if ((!el.value || el.value === 'unknown') && d.france[k] && d.france[k] !== 'unknown')
              el.value = d.france[k];
          }
          message =
            'Identité de l’émetteur reprise depuis ' +
            d.ref +
            '. Vérifiez les champs. Régime fiscal et attestations inchangés.';
        } else if (key === 'free') field('fee').value = 'Gratuit';
        else if (key === 'travel') field('travel').value = 'Inclus dans le prix indiqué';
        else if (key === 'pro') field('kind').value = 'pro';
        else if (['email', 'portal'].includes(key)) {
          field('kind').value = 'person';
          if (field('method').value !== key) {
            clearEngagement();
            field('channel').value = 'unknown';
          }
          field('method').value = key;
          message = 'Vérifiez le cadre du contrat, notamment après une visite à domicile.';
        } else {
          field('kind').value = 'person';
          if (field('channel').value !== key) clearEngagement();
          field('channel').value = key;
        }
        mark(message);
      };
    $('frLive').onclick = (e) => {
      const key = e.target.closest('[data-goto]')?.dataset.goto;
      if (!key) return;
      const el = field(key);
      el?.focus({ preventScroll: true });
      el?.scrollIntoView({ block: 'center' });
    };
    refresh();
  }
  const valid = (f) =>
    f === undefined ||
    (!!f &&
      typeof f === 'object' &&
      !Array.isArray(f) &&
      Object.keys(f).length === keys.length + Number(Object.hasOwn(f, 'contract')) &&
      (!Object.hasOwn(f, 'contract') || (f.kind === 'person' && Consumer.valid(f.contract))) &&
      keys.every(
        (k) =>
          Object.hasOwn(f, k) &&
          (checks.includes(k)
            ? typeof f[k] === 'boolean'
            : typeof f[k] === 'string' &&
              f[k] === f[k].trim() &&
              f[k].length <= 220 &&
              (!choices[k] || Object.hasOwn(choices[k], f[k]))),
      ) &&
      ['pro', 'person'].includes(f.kind) &&
      f.subcontract === (f.vat === 'reverse') &&
      (f.vat !== 'reverse' || (f.kind === 'pro' && f.nature === 'services' && f.subcontract)) &&
      (!f.debit || f.vat === 'normal'));
  // Simulation nationale de droit commun. Le TTC du devis est une borne
  // prudente tant que l'assiette de la dette n'est pas qualifiée.
  function cashIssue(q, mode, gross, amount) {
    if (!q.france || mode !== 'Espèces' || (gross <= 100000n && amount <= 100000n)) return '';
    return 'Espèces à vérifier (CMF, L. 112-6 et D. 112-3). Le devis TTC ou le règlement dépasse 1 000 €. Vérifiez la dette entière, le domicile fiscal et les exceptions. Utilisez un autre moyen dans cette simulation.';
  }
  function identity(q) {
    const f = q.france;
    if (!f) return 'demo';
    const id = f.kind === 'pro' ? f.buyerId : f.buyerAddress;
    return JSON.stringify([f.kind, id || null, id ? null : q.ref]);
  }
  // Pour une nouvelle opération sans profil fiscal, distinguer les homonymes
  // par l’adresse saisie. Préserver la lecture des anciens journaux sans adresse.
  function contactKey(q) {
    if (q.france) return identity(q);
    const address = (q.clientAddress || '').trim().replace(/\s+/gu, ' ').toLocaleLowerCase('fr');
    return JSON.stringify(['demo', address]);
  }
  const exempt = (q) => !!q.france && q.france.vat !== 'normal';
  const tax = (q, r) => (exempt(q) ? '0' : r.tax);
  const vatLabel = (q, t) =>
    exempt(q) ? (q.france.vat === 'reverse' ? 'Autoliquidation' : 'Franchise') : t + ' %';
  const vatNote = (q, date) => {
    if (!exempt(q)) return '';
    if (q.france.vat === 'reverse') return 'Autoliquidation · TVA due par le preneur';
    return date < '2027-01-01'
      ? 'TVA non applicable, art. 293 B du CGI'
      : 'TVA non applicable, art. L. 223-3 du CIBS';
  };
  const deadlineLabels = [
    '30 jours après réalisation',
    '60 jours après émission',
    '45 jours puis fin de mois',
    'Fin de mois puis 45 jours',
  ];
  const compact = (s) => (SalesBook.isDate(s) ? Number(s.replaceAll('-', '')) : 0);
  const iso = (n) => (n > 0 ? String(n).replace(/^(\d{4})(\d\d)(\d\d)$/, '$1-$2-$3') : '');
  const limit = (w, date, f) =>
    iso(w.payment_deadline(compact(date), compact(f.performed), f.delay));
  const release = (w, date) => iso(w.retention_release(compact(date)));
  function validateSale(w, q, e) {
    const bill = ['invoice', 'progress'].includes(e.op);
    if (!bill || !q.france) return !Object.hasOwn(e, 'france');
    const f = e.france;
    return (
      f &&
      typeof f === 'object' &&
      !Array.isArray(f) &&
      Object.keys(f).length === 4 + Number(Object.hasOwn(f, 'early')) &&
      (!Object.hasOwn(f, 'early') ||
        (q.france.contract &&
          Consumer.protectedSale(q.france.contract) &&
          typeof f.early === 'string' &&
          f.early.length > 0 &&
          f.early.length <= 220 &&
          f.early.trim() === f.early &&
          !/[\x00-\x1f]/.test(f.early))) &&
      (f.performed === '' || (SalesBook.isDate(f.performed) && f.performed <= e.date)) &&
      (q.france.kind === 'pro'
        ? Number.isInteger(f.delay) && f.delay >= 0 && f.delay <= 3
        : f.delay === -1) &&
      typeof f.opposed === 'boolean' &&
      (f.reception === '' || (SalesBook.isDate(f.reception) && f.reception <= e.date)) &&
      (e.retention
        ? e.retention.bp <= 500 && (!f.reception || e.retention.date === release(w, f.reception))
        : !f.reception && !f.opposed)
    );
  }
  function calendar(q, date) {
    const f = q.france;
    if (!f)
      return 'Choisissez le type de client dans « Mentions France » pour activer les contrôles.';
    const when =
      f.size === 'unknown'
        ? 'selon la taille de l’entreprise'
        : f.size === 'small'
          ? 'au 1er septembre 2027'
          : 'au 1er septembre 2026';
    const start = f.size === 'small' ? '2027-09-01' : '2026-09-01';
    const label =
      f.kind === 'pro'
        ? 'Émission électronique entre assujettis en France'
        : 'Transmission des données des opérations avec les particuliers';
    return (
      label +
      ' ' +
      when +
      '. ' +
      (f.size === 'unknown'
        ? 'Précisez la catégorie de l’émetteur. '
        : date >= start
          ? 'Date atteinte pour cette pièce. '
          : 'Date à venir pour cette pièce. ') +
      'Réception électronique dès le 1er septembre 2026 dans le champ de la réforme. Aucun raccordement à une plateforme agréée.'
    );
  }
  function review(q, inv) {
    const f = q.france,
      errors = [],
      notes = [];
    const targets = [];
    const require = (v, m, key) => {
      if (!v) {
        targets[errors.length] = key;
        errors.push(m);
      }
    };
    if (!f) return { errors: ['Renseigner le profil français sur le devis source.'], notes };
    const pro = f.kind === 'pro',
      date = inv?.date || q.date;
    const lines = q.groups.filter((g) => !g.option).flatMap((g) => g.rows.filter((r) => !r.option && !(typeof Tender!=='undefined'&&Tender.isNote(r))))
      .concat(inv?.extras || []);
    require(q.business.trim() &&
      q.client.trim(), 'Renseigner le nom du prestataire et celui du client dans l’en-tête.');
    require(f.sellerAddress, 'Compléter l’adresse du prestataire.', 'sellerAddress');
    require(f.buyerAddress, 'Vérifier l’adresse du client et, pour un particulier, son éventuelle opposition.', 'buyerAddress');
    require(validSiren(
      f.sellerId,
    ), 'Vérifier les neuf chiffres et la clé du SIREN du prestataire.', 'sellerId');
    require(f.form !== 'unknown', 'Préciser le statut du prestataire.', 'form');
    if (f.form === 'company')
      require(f.company, 'Préciser la forme juridique et le capital.', 'company');
    require(f.size !==
      'unknown', 'Préciser la catégorie de l’émetteur pour le calendrier électronique.', 'size');
    if (pro) {
      require(validSiren(
        f.buyerId,
      ), 'Vérifier les neuf chiffres et la clé du SIREN client.', 'buyerId');
      require(f.discount, 'Préciser les conditions d’escompte, y compris en l’absence d’escompte.', 'discount');
      notes.push(
        'Hors établissement, faites vérifier la protection du client professionnel de cinq salariés au plus lorsque le contrat sort de son activité principale (L. 221-3).',
      );
    } else Consumer.review(wasm, q, inv, require, notes);
    const vatId = (id, siren) => /^FR[A-Z0-9]{2}\d{9}$/.test(id) && id.endsWith(siren);
    if (pro && f.buyerVat && f.vat !== 'reverse')
      require(vatId(
        f.buyerVat,
        f.buyerId,
      ), 'Vérifier la correspondance entre TVA et SIREN du client.', 'buyerVat');
    if (f.vat === 'reverse' || (f.vat === 'normal' && (f.sellerVat || !inv || inv.ht > 15000n)))
      require(vatId(
        f.sellerVat,
        f.sellerId,
      ), 'Vérifier le numéro de TVA français du prestataire et son SIREN.', 'sellerVat');
    if (f.vat === 'reverse') {
      require(vatId(
        f.buyerVat,
        f.buyerId,
      ), 'Vérifier le numéro de TVA du preneur et son SIREN.', 'buyerVat');
      notes.push(
        'Vérifier le contrat de sous-traitance et le périmètre des travaux. Séparer les prestations non éligibles.',
      );
    }
    if (f.nature !== 'services')
      notes.push(
        'Contrôler la date de livraison, le régime des biens et les éventuelles règles particulières.',
      );
    if (f.vat === 'normal') {
      if (lines.some((r) => ['10', '5,5'].includes(r.tax))) {
        require(f.reduced, 'Vérifier le justificatif du taux réduit et en saisir la référence si applicable.', 'reduced');
        notes.push(
          'En rénovation de logement, vérifier l’ancienneté, la nature des travaux et la certification du client. Ce repère ne vaut pas signature.',
        );
      }
      if (lines.some((r) => ['0', '2,1'].includes(r.tax)))
        errors.push('Taux particulier à justifier hors du périmètre de ce contrôle.');
    }
    require(lines.length &&
      lines.every(
        (r) => r.name.trim() && !r.hidden,
      ), 'Vérifier le détail des travaux, y compris les lignes masquées.');
    require(f.insurance !== 'unknown', 'Identifier l’assurance applicable.', 'insurance');
    if (['decennial', 'other'].includes(f.insurance))
      require(f.policy, 'Compléter les références et la couverture de l’assurance.', 'policy');
    if (f.insurance === 'decennial')
      errors.push(
        'Attestation décennale à joindre séparément. Ce prototype ne joint pas de justificatif à la facture.',
      );
    if (!inv) {
      require(q.validity &&
        q.site &&
        q.terms, 'Compléter la validité, le lieu et les modalités de règlement du devis dans l’en-tête.');
      require(f.duration &&
        f.fee, 'Préciser les dates prévisionnelles et le caractère gratuit ou payant du devis.', f.duration
        ? 'fee'
        : 'duration');
      require(f.waste !==
        'unknown', 'Déterminer si la rubrique déchets concerne les travaux.', 'waste');
      if (f.waste === 'yes')
        require(f.quantity &&
          f.sorting &&
          f.centre &&
          f.cost, 'Compléter les quatre mentions sur les déchets du chantier.', [
          'quantity',
          'sorting',
          'centre',
          'cost',
        ].find((k) => !f[k]));
    }
    if (inv && ['invoice', 'progress'].includes(inv.kind)) {
      const s = inv.france;
      require(s?.performed, 'Préciser la date effective des travaux ou de la prestation.');
      if (pro && s) {
        const max = limit(wasm, inv.date, s);
        if (!max) errors.push('Impossible de calculer le délai de paiement.');
        else {
          require(!inv.dues.some(
            (d) => !d.retained && d.date > max,
          ), 'Une échéance ordinaire dépasse la date du ' +
            dateText(max) +
            ' selon le délai choisi.');
          notes.push(
            'Dernier jour calculé au ' +
              dateText(max) +
              ' hors retenue. ' +
              (s.delay === 0
                ? 'Vérifier le point de départ.'
                : 'Vérifier l’accord contractuel et les éventuelles règles particulières.'),
          );
        }
      }
      if (inv.retained) {
        require(s?.reception, 'Réception des travaux non renseignée. La date de retenue est prévisionnelle.');
        if (s?.opposed)
          errors.push(
            'Opposition signalée. Vérifier la notification et traiter la retenue manuellement.',
          );
        notes.push(
          'Vérifier la clause de retenue, son assiette, la consignation ou la caution et la réception effective.',
        );
      }
    }
    if (inv && ['credit', 'reversal'].includes(inv.kind))
      notes.push('Rapprocher cet avoir de la pièce initiale et vérifier sa date.');
    return { errors, notes, targets };
  }
  function report(q, inv = null, editable = false) {
    const { errors, notes, targets = [] } = review(q, inv);
    const list = (xs) =>
      '<ul>' +
      xs
        .map((x, i) => {
          const field = editable && xs === errors && targets[i];
          return (
            '<li>' +
            (field
              ? '<button type="button" class="fr-go" data-goto="' +
                esc(field) +
                '">' +
                esc(x) +
                '</button>'
              : esc(x)) +
            '</li>'
          );
        })
        .join('') +
      '</ul>';
    return (
      '<div ' +
      (inv ? 'id="frResult"' : '') +
      ' class="fr-report"><h3>' +
      (errors.length
        ? (inv ? 'Simulation de transmission bloquée' : 'Dossier à compléter') +
          ' · ' +
          errors.length +
          ' point' +
          (errors.length === 1 ? '' : 's')
        : 'Contrôles locaux passés · revue manuelle nécessaire') +
      '</h3>' +
      list(errors) +
      '<p>' +
      esc(calendar(q, inv?.date || q.date)) +
      '</p>' +
      list(notes) +
      (q.france?.kind === 'person' && q.france.vat !== 'franchise'
        ? '<p><b>Encaissements de particuliers</b> · Vérifiez le champ des obligations de caisse (CGI, art. 286). BatiCraft ne délivre ni certificat ni attestation d’éditeur. Aucun encaissement réel.</p>'
        : '') +
      '<p>Contrôle partiel sur données fictives. Clé SIREN et format français contrôlés localement. Aucune consultation des registres ni vérification de l’activation TVA. Numérotation définitive, éligibilité fiscale et pièces jointes restent à vérifier. Aucun envoi.</p></div>'
    );
  }
  function paper(q, inv = null) {
    const f = q.france;
    if (!f) return '';
    const out = [];
    const put = (label, v) => {
      if (v) out.push('<div><b>' + esc(label) + '</b> ' + esc(v) + '</div>');
    };
    const join = (...xs) => xs.filter(Boolean).join(' · ');
    const id = (label, s) => (s ? label + ' ' + s : '');
    const pro = f.kind === 'pro',
      bill = inv && ['invoice', 'progress', 'deposit'].includes(inv.kind);
    put(
      'Prestataire',
      join(
        q.business,
        f.form === 'ei' ? 'EI' : f.form === 'company' ? f.company : '',
        id('SIREN', f.sellerId),
        f.register,
        f.sellerAddress,
        id('Facturation', f.sellerBill),
        f.vat !== 'franchise' && id('TVA', f.sellerVat),
      ),
    );
    put(
      'Client',
      join(
        q.client,
        pro && id('SIREN', f.buyerId),
        f.buyerAddress,
        id('Facturation', f.buyerBill),
        pro && id('TVA', f.buyerVat),
      ),
    );
    if (!pro) Consumer.paper(f, inv, put);
    put('Opération', join(choices.nature[f.nature], q.site, id('Bon de commande', f.order)));
    if (f.nature !== 'services') put('Livraison', f.delivery);
    if (inv?.kind === 'deposit') put('Acompte versé le', dateText(inv.date));
    if (inv?.france?.performed) put('Date de réalisation', dateText(inv.france.performed));
    if (exempt(q)) put('TVA', vatNote(q, inv?.date || q.date));
    else {
      if (f.debit) put('TVA', labels.debit);
      if (f.reduced) put('Justificatif du taux réduit', f.reduced);
    }
    if (!inv) {
      put('Exécution', f.duration);
      put('Déplacement', f.travel);
      put('Prix du devis', f.fee);
      if (f.waste === 'yes') {
        put('Déchets estimés', f.quantity);
        put('Gestion et enlèvement', f.sorting);
        put('Dépôt prévu', f.centre);
        put('Coût de gestion inclus', f.cost);
      }
    }
    if (['decennial', 'other'].includes(f.insurance)) put('Assurance', f.policy);
    if (f.insurance === 'decennial') put('Attestation décennale', 'À joindre séparément');
    if (pro && bill) {
      put('Escompte pour paiement anticipé', f.discount || 'À préciser');
      put(
        'Pénalités de retard',
        'Taux de refinancement de la BCE applicable au semestre majoré de 10 points, dès le lendemain de l’échéance sans rappel.',
      );
      put('Indemnité forfaitaire pour frais de recouvrement', '40 € par facture payée en retard.');
    }
    if (inv?.retained) {
      put(
        'Réception des travaux',
        inv.france?.reception ? dateText(inv.france.reception) : 'À confirmer',
      );
      if (inv.france?.opposed) put('Retenue', 'Opposition signalée, vérification manuelle');
    }
    return '<div class="fr-paper">' + out.join('') + '</div>';
  }
  function editor(q, frozen) {
    const current = { ...base, ...q.france, ...Consumer.base, ...q.france?.contract, ...Acceptance.base, ...q.france?.contract?.process };
    const items = (...fields) =>
      fields
        .map((k) => {
          const key = 'fr-' + k,
            text = esc(labels[k]),
            value = current[k];
          const input = choices[k]
            ? '<select id="' +
              key +
              '">' +
              Object.entries(choices[k])
                .map(
                  ([v, label]) =>
                    '<option value="' +
                    v +
                    '" ' +
                    (v === value ? 'selected' : '') +
                    '>' +
                    esc(label) +
                    '</option>',
                )
                .join('') +
              '</select>'
            : '<input type="' +
              (Consumer.dates.includes(k) || Acceptance.dates.includes(k) ? 'date' : 'text') +
              '" id="' +
              key +
              '" maxlength="220" value="' +
              esc(value) +
              '">';
          return checks.includes(k)
            ? '<label class="fr-tick" data-label="' +
                k +
                '"><input id="' +
                key +
                '" type="checkbox" ' +
                (value ? 'checked' : '') +
                '>' +
                text +
                '</label>'
            : '<label data-label="' + k + '">' + text + input + '</label>';
        })
        .join('');
    const section = (title, ...fields) =>
      '<section><h3>' +
      title +
      '</h3><div class="fr-fields">' +
      items(...fields) +
      '</div></section>';
    $('france').innerHTML =
      '<div class="fr-work"><div><fieldset id="frForm" ' +
      (frozen ? 'disabled' : '') +
      '><legend>Mentions France</legend><p>Travaux privés en France métropolitaine · données fictives uniquement</p>' +
      (frozen ? '' : macroBar()) +
      '<div class="fr-fields">' +
      items('kind', 'vat') +
      '</div><div id="frDetails">' +
      '<div class="fr-fields">' +
      items('subcontract', 'nature', 'delivery', 'debit', 'reduced') +
      '</div>' +
      '<div id="frConsumer" hidden><section><h3>Contrat du particulier</h3>' +
      '<p>Pour un service courant, vérifiez le mode de conclusion. Isolez les cas particuliers, notamment le neuf, les transformations importantes et les urgences.</p>' +
      '<div class="fr-fields">' +
      items('work', 'method', 'channel', 'signed', 'advance', 'start', 'acceptRef', 'notice', 'early', 'webRef', 'pricing') +
      '<p id="frAcceptHelp"></p>' +
      '</div>' +
      '<div id="frDates" aria-live="polite"></div></section>' +
      '<section id="frEnergy" hidden><h3>Rénovation énergétique et aides</h3>' +
      '<p>Préparez les justificatifs par lot et vérifiez les critères du financeur. La saisie ne confirme aucune prime et ne modifie pas les montants du devis.</p>' +
      '<div class="fr-fields">' + items('aid', 'partners', 'trades', 'qualifications', 'impact', 'partnerInfo', 'annexRef', 'offerDate', 'visit', 'receipt', 'award') + '</div></section>' +
      section(
        'Contact, réclamations et médiation',
        'phone',
        'email',
        'mediator',
        'website',
        'claims',
      ) +
      '</div>' +
      section(
        'Entreprise',
        'form',
        'size',
        'sellerId',
        'sellerVat',
        'company',
        'register',
        'sellerAddress',
        'sellerBill',
      ) +
      section(
        'Client et commande',
        'buyerId',
        'buyerVat',
        'buyerAddress',
        'buyerBill',
        'order',
        'discount',
      ) +
      section('Travaux et assurance', 'duration', 'travel', 'fee', 'insurance', 'policy') +
      section('Déchets du chantier', 'waste', 'quantity', 'sorting', 'centre', 'cost') +
      '</div></fieldset></div><aside><div id="frLive" aria-live="polite"></div><p class="error" id="frError" role="alert"></p>' +
      (frozen
        ? '<p>Devis verrouillé. Dupliquez-le pour préparer une autre version.</p>'
        : '<button class="btn primary" data-act="frApply">Appliquer et revenir aux lignes</button>') +
      '</aside></div>';
    const update = () => {
      const kind = $('fr-kind').value,
        pro = kind === 'pro',
        demo = kind === 'demo';
      $('fr-vat').disabled = demo;
      $('fr-vat').querySelector('[value=reverse]').disabled = !pro;
      if (demo || (!pro && $('fr-vat').value === 'reverse')) $('fr-vat').value = 'normal';
      const vat = $('fr-vat').value;
      $('frDetails').hidden = demo;
      const visible = (keys, on) => keys.forEach((k) => ($('fr-' + k).parentElement.hidden = !on));
      if (vat === 'reverse') $('fr-nature').value = 'services';
      $('fr-nature').disabled = vat === 'reverse';
      visible(['delivery'], $('fr-nature').value !== 'services');
      visible(['buyerId', 'buyerVat', 'discount'], pro);
      visible(['company'], $('fr-form').value === 'company');
      visible(['subcontract'], vat === 'reverse');
      visible(['sellerVat'], vat !== 'franchise');
      visible(['reduced', 'debit'], vat === 'normal');
      visible(['policy'], ['decennial', 'other'].includes($('fr-insurance').value));
      visible(['quantity', 'sorting', 'centre', 'cost'], $('fr-waste').value === 'yes');
      $('frError').textContent = '';
      Consumer.display(visible);
      const f = read();
      if (kind === 'person') $('frDates').innerHTML = Consumer.datePanel(wasm, f);
      $('frLive').innerHTML = !f
        ? '<h3>Choisir un profil</h3><p>Choisissez un particulier ou un professionnel pour contrôler les mentions du devis et préparer la facture.</p>'
        : !valid(f)
          ? '<h3>Autoliquidation</h3><p>Confirmer les conditions de sous-traitance ou choisir un autre régime.</p>'
          : report({ ...q, france: f }, null, !frozen);
    };
    const dirty = () => {
      $('saved').className = 'warn';
      $('saved').textContent = 'Mentions modifiées';
    };
    update();
    if (!frozen) bindMacros(q, update, dirty);
  }
  function read() {
    if ($('fr-kind').value === 'demo') return undefined;
    const f = Object.fromEntries(
      keys.map((k) => {
        const el = $('fr-' + k);
        return [k, checks.includes(k) ? el.checked : el.value.trim()];
      }),
    );
    if (f.kind === 'person') {
      const contract = Consumer.read();
      if (contract) f.contract = contract;
    }
    if (f.vat !== 'reverse') f.subcontract = false;
    if (f.vat !== 'normal') f.debit = false;
    for (const k of keys) if (!checks.includes(k) && $('fr-' + k).parentElement.hidden) f[k] = '';
    for (const key of ['buyerId', 'sellerId', 'buyerVat', 'sellerVat'])
      f[key] = f[key].replace(/\s/g, '').toUpperCase();
    return f;
  }
  function apply() {
    const f = read();
    if (!valid(f)) {
      $('frError').textContent = f?.contract
        ? 'Vérifiez les dates et les champs du contrat.'
        : 'Confirmez les conditions de l’autoliquidation BTP ou modifiez le régime de TVA.';
      return false;
    }
    if (JSON.stringify(doc.france) !== JSON.stringify(f)) {
      if (Sales.snapshot().advancesOf(doc.ref).length && (f?.sellerId !== doc.france?.sellerId ||
          contactKey(doc) !== contactKey({ ...doc, france: f }))) {
        $('frError').textContent = 'Conservez l’identité de l’entreprise et du client associée à l’acompte.';
        return false;
      }
      remember(false);
      if (f) doc.france = f;
      else delete doc.france;
      render();
    } else storeDoc();
    return true;
  }
  function saleFields(q) {
    if (!q.france) return '';
    const options = deadlineLabels
      .map((s, i) => '<option value="' + i + '">' + s + '</option>')
      .join('');
    return (
      '<label>Date de réalisation<input type="date" id="fr-performed"></label>' +
      (q.france.contract && q.france.contract.work !== 'newbuild' && Consumer.protectedSale(q.france.contract) && !q.france.contract.early
        ? '<label>Si début anticipé, réf. de la demande expresse et de la reconnaissance du client<input id="fr-earlySale" maxlength="220"></label>'
        : '') +
      (q.france.kind === 'pro'
        ? '<label>Délai B2B simulé<select id="fr-delay">' + options + '</select></label>'
        : '') +
      '<label id="fr-receptionBox" hidden>Réception effective des travaux<input type="date" id="fr-reception"></label>' +
      '<label id="fr-oppositionBox" class="fr-tick" hidden><input type="checkbox" id="fr-opposed"> Opposition à la libération signalée</label>'
    );
  }
  function saleValues() {
    return {
      performed: $('fr-performed').value,
      ...($('fr-earlySale')?.value.trim() ? { early: $('fr-earlySale').value.trim() } : {}),
      delay: $('fr-delay') ? Number($('fr-delay').value) : -1,
      reception: $('fr-receptionBox').hidden ? '' : $('fr-reception').value,
      opposed: !$('fr-oppositionBox').hidden && $('fr-opposed').checked,
    };
  }
  function suggest(id) {
    if (!$('fr-performed')) return;
    const on = scaled($('retentionRate').value, 2) > 0n;
    $('fr-receptionBox').hidden = $('fr-oppositionBox').hidden = !on;
    const v = saleValues();
    const due = limit(wasm, $('saleDate').value, v);
    if (due && v.delay >= 0 && ['saleDate', 'fr-performed', 'fr-delay'].includes(id))
      $('firstDue').value = due;
    $('retentionDate').readOnly = !!v.reception;
    if (v.reception) $('retentionDate').value = release(wasm, v.reception);
  }
  return {
    format,
    copy,
    updateHeader,
    issuerSource,
    validSiren,
    fromVat,
    cashIssue,
    valid,
    identity,
    contactKey,
    exempt,
    tax,
    vatLabel,
    vatNote,
    editor,
    apply,
    report,
    paper,
    review,
    limit,
    release,
    validateSale,
    saleFields,
    saleValues,
    suggest,
    base,
  };
})();
