'use strict';
// Aide à la qualification d'un contrat de travaux. Les pièces restent externes.
// Les dates sont recalculées depuis la conclusion, jamais lues depuis le JSON.
const Consumer = (() => {
  const choices = {
    channel: {
      unknown: 'À préciser',
      shop: 'En établissement',
      away: 'Hors établissement',
      remote: 'À distance, hors interface en ligne',
      online: 'Via une interface de vente en ligne',
      special: 'Cas particulier à faire examiner',
    },
    advance: {
      unknown: 'À vérifier au contrat',
      none: 'Aucune avance prévue',
      deposit: 'Acompte expressément prévu',
      earnest: 'Arrhes',
    },
    work: {
      unknown: 'À qualifier',
      repair: 'Dépannage, réparation ou entretien visé',
      energy: 'Rénovation liée à des aides énergétiques',
      ordinary: 'Rénovation courante ou autre service',
      newbuild: 'Construction neuve ou transformation importante',
    },
  };
  const labels = {
    channel: 'Conclusion du contrat',
    signed: 'Date de conclusion',
    advance: 'Nature de l’avance',
    work: 'Type d’intervention',
    notice: 'Réf. de remise du contrat, de la notice et du formulaire de rétractation',
    start: 'Début des travaux envisagé',
    early:
      'Réf. de la demande expresse et de la reconnaissance de perte du droit après exécution complète',
    phone: 'Téléphone du professionnel',
    email: 'Courriel du professionnel',
    mediator: 'Médiateur compétent et coordonnées postales',
    website: 'Site internet du médiateur',
    claims: 'Traitement des réclamations et garanties applicables',
    pricing: 'Tarifs TTC, décompte du temps et forfaits éventuels',
  };
  const dates = ['signed', 'start'];
  const keys = Object.keys(labels);
  const base = Object.fromEntries(keys.map((k) => [k, choices[k] ? 'unknown' : '']));
  const protectedSale = (c) => ['away', 'remote', 'online'].includes(c.channel);
  const valid = (c) =>
    !!c &&
    typeof c === 'object' &&
    !Array.isArray(c) &&
    Object.keys(c).length === keys.length + Number(Object.hasOwn(c, 'process')) &&
    Acceptance.valid(c) &&
    keys.every(
      (k) =>
        Object.hasOwn(c, k) &&
        typeof c[k] === 'string' &&
        c[k] === c[k].trim() &&
        c[k].length <= 220 &&
        !/[\x00-\x1f]/.test(c[k]) &&
        (!choices[k] || Object.hasOwn(choices[k], c[k])) &&
        (!dates.includes(k) || !c[k] || SalesBook.isDate(c[k])),
    ) &&
    (protectedSale(c) || (!c.notice && !c.early)) &&
    (c.work === 'repair' || !c.pricing);
  function timeline(w, f) {
    const c = f.contract;
    const iso = (n) => (n ? String(n).replace(/^(\d{4})(\d\d)(\d\d)$/, '$1-$2-$3') : '');
    if (c?.work === 'newbuild' || !c?.signed || !SalesBook.isDate(c.signed)) return { pay: '', end: '' };
    const start = Number(c.signed.replaceAll('-', ''));
    return {
      pay: c.channel === 'away' ? iso(w.consumer_payment(start)) : '',
      end: protectedSale(c) && f.nature === 'services' ? iso(w.consumer_deadline(start)) : '',
    };
  }
  function scope(q) {
    const f = q.france,
      c = f?.contract;
    if (c?.work === 'newbuild') return Acceptance.issues(q)[0].text;
    if (!c || c.channel === 'unknown')
      return 'Précisez le cadre de conclusion dans Mentions France avant tout règlement.';
    if (c.channel === 'special')
      return 'Contrat particulier. Une analyse du dossier est nécessaire avant tout règlement.';
    if (c.start && c.signed && c.start < c.signed)
      return 'Début des travaux envisagé avant la conclusion du contrat.';
    if (!c.signed || c.signed < q.date)
      return 'Vérifiez la date de conclusion du contrat par rapport au devis.';
    if (protectedSale(c) && f.nature !== 'services')
      return 'Vente de biens ou opération mixte. Vérifiez la réception et les règles de rétractation hors de cet assistant.';
    return '';
  }
  // Applicable à chaque affectation, y compris si l'encaissement est postérieur.
  function payment(w, q, date, deposit = false) {
    const f = q.france;
    if (f?.kind !== 'person') return '';
    const c = f.contract,
      problem = scope(q);
    if (problem) return problem;
    const [missing] = Acceptance.issues(q);
    if (missing) return missing.text;
    if (date < c.signed) return 'Règlement antérieur à la conclusion du contrat.';
    const { pay, end } = timeline(w, f);
    if (c.channel === 'away' && (!pay || date < pay))
      return pay
        ? 'Hors établissement, aucun paiement ni contrepartie avant le ' +
            dateText(pay) +
            ' dans cette simulation (art. L. 221-10). Un encaissement différé ne suffit pas.'
        : 'Date de paiement hors limites.';
    if (deposit && c.advance !== 'deposit')
      return 'Vérifiez la clause du contrat. Seul un acompte expressément prévu peut être saisi ici. Les arrhes restent à traiter séparément.';
    if (protectedSale(c) && (!c.notice || !end))
      return 'Vérifiez les droits de rétractation et la remise des documents avant le règlement. La référence de remise est requise dans cette simulation.';
    return '';
  }
  function sale(w, q, e) {
    const f = q.france,
      c = f?.contract;
    if (!c) return ''; // les dossiers antérieurs sans contrat doivent rester lisibles
    if (e.op === 'deposit') {
      const problem = payment(w, q, e.date, true);
      if (problem) return problem;
      if (c.start && c.start <= timeline(w, f).end && !c.early)
        return 'Avant de figer le devis par un acompte, vérifiez la demande expresse de début anticipé ou corrigez le planning.';
      return '';
    }
    if (!['invoice', 'progress'].includes(e.op)) return '';
    const issue = scope(q);
    if (issue) return issue;
    const actual = e.france?.performed;
    const [missing] = Acceptance.issues(q, actual);
    if (missing) return missing.text;
    if (e.date < c.signed || (actual && actual < c.signed))
      return 'La pièce et les travaux ne peuvent pas précéder la conclusion dans ce parcours.';
    if (e.france?.reception && e.france.reception < c.signed)
      return 'La réception des travaux précède la conclusion du contrat.';
    if (!protectedSale(c)) return '';
    const { end, pay } = timeline(w, f);
    if (pay && e.first < pay)
      return 'Reportez la première échéance au ' + dateText(pay) + ' au plus tôt (L. 221-10).';
    if (!actual)
      return 'Indiquez la date de réalisation pour vérifier la rétractation et le début anticipé.';
    if (!c.notice || !end)
      return 'Vérifiez la rétractation et indiquez la référence de remise des documents avant de figer le devis.';
    if (!c.early && !e.france.early && [c.start, actual].some((x) => x && x <= end))
      return 'Début anticipé. Vérifiez la demande expresse et sa référence avant de figer le devis.';
    return '';
  }
  const mediationUrl = (s) => /^https?:\/\/[a-z\d-]+(?:\.[a-z\d-]+)+(?:[/?#][^\s]*)?$/i.test(s);
  function review(w, q, inv, need, notes) {
    const f = q.france,
      c = f.contract;
    if (!c) {
      need(
        false,
        'Préciser le contrat du particulier. Les délais de règlement restent à vérifier.',
        'channel',
      );
      notes.push(
        'Contrat non renseigné. Les délais et la médiation restent à examiner. Aucun nouveau règlement de particulier sans qualification du contrat.',
      );
      return;
    }
    Acceptance.review(q, inv, need, notes);
    if (c.work === 'newbuild') {
      notes.push('Qualifier la mission, le régime de construction de maison individuelle, les garanties et la preuve de notification. Aucun appel de fonds généré.');
      return;
    }
    const { end, pay } = timeline(w, f);
    const issue = scope(q);
    need(
      !issue,
      issue,
      (!c.signed && !['special', 'unknown'].includes(c.channel)) || (c.signed && c.signed < q.date)
        ? 'signed'
        : 'channel',
    );
    need(
      c.phone && c.phone.replace(/\D/g, '').length >= 8,
      'Vérifier le téléphone du prestataire.',
      'phone',
    );
    need(
      /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(c.email),
      'Renseigner le courriel du prestataire.',
      'email',
    );
    need(c.mediator, 'Renseigner le médiateur et son adresse postale (R. 616-1).', 'mediator');
    need(
      mediationUrl(c.website),
      'Vérifier le site du médiateur avec son préfixe https:// ou http://.',
      'website',
    );
    need(c.claims, 'Préciser le traitement des réclamations et les garanties.', 'claims');
    need(
      c.work !== 'unknown',
      'Qualifier les travaux pour vérifier les mentions particulières.',
      'work',
    );
    need(c.advance !== 'unknown', 'Vérifier si une avance est prévue et sa nature.', 'advance');
    if (c.advance === 'earnest')
      notes.push('Les arrhes sont distinctes d’un acompte. Leur traitement reste externe.');
    if (c.work === 'repair') {
      need(c.pricing, 'Détailler tarifs TTC, temps de travail et forfaits.', 'pricing');
      need(f.travel, 'Préciser les frais de déplacement ou leur absence.', 'travel');
      notes.push(
        'Vérifier le détail des pièces et des travaux, la publicité préalable des prix et le choix du client sur les pièces remplacées.',
      );
    }
    if (c.work === 'energy' && !c.process)
      need(
        false,
        'Vérifier les qualifications du prestataire et de ses sous-traitants nommés, les conséquences pour les aides et les justificatifs à joindre (L. 224-114 et 115).',
        'work',
      );
    if (c.start && inv?.france?.performed && c.start > inv.france.performed)
      notes.push(
        'La réalisation précède le début prévu. Vérifiez la chronologie et les justificatifs.',
      );
    if (!protectedSale(c)) return;
    need(
      c.notice,
      'Référencer les documents remis. Un défaut d’information sur la rétractation peut prolonger le délai de douze mois (L. 221-20).',
      'notice',
    );
    if (c.channel === 'online' && !c.process)
      need(
        false,
        'Contrôler la fonction gratuite de rétractation sur l’interface de vente, sa confirmation et son accusé de réception. BatiCraft ne les fournit pas.',
        'channel',
      );
    if (c.channel === 'away' && c.signed) {
      need(pay, 'Calcul de la première date de règlement impossible.', 'signed');
      if (pay) {
        notes.push(
          'Aucune contrepartie avant le ' +
            dateText(pay) +
            ' selon le calcul prudent de l’article L. 221-10.',
        );
        if (inv?.dues)
          need(
            !inv.dues.some((d) => !d.retained && d.date < pay),
            'Une échéance est prévue avant le ' + dateText(pay) + '.',
          );
      }
    }
    if (f.nature !== 'services' || !c.signed) return;
    need(end, 'Calcul du délai de rétractation impossible.', 'signed');
    if (!end) return;
    if (c.notice)
      notes.push(
        'Rétractation ordinaire jusqu’au ' +
          dateText(end) +
          ' inclus, sous réserve de la remise régulière des informations et des jours chômés locaux.',
      );
    if (!c.start)
      notes.push('Vérifier la date réelle de début avant toute intervention anticipée.');
    if ([c.start, inv?.france?.performed].some((d) => d && d <= end)) {
      need(
        c.early || inv?.france?.early,
        'Avant le début anticipé, vérifier la demande expresse et la reconnaissance de perte du droit après exécution complète (L. 221-25).',
        'early',
      );
      notes.push(
        'Hors établissement, recueillir la demande sur papier ou support durable. Une demande de démarrage ne supprime pas à elle seule le droit de rétractation.',
      );
    }
  }
  function paper(f, inv, put) {
    const c = f.contract;
    if (!c) return;
    put('Contact', [c.phone, c.email].filter(Boolean).join(' · '));
    put('Médiation de la consommation', [c.mediator, c.website].filter(Boolean).join(' · '));
    Acceptance.paper(c, put);
    if (c.work === 'newbuild') {
      put('Construction', 'Examen spécifique du contrat et des garanties requis avant engagement. Aucun appel de fonds.');
      return;
    }
    if (inv) return;
    put('Réclamations et garanties', c.claims);
    if (c.channel !== 'unknown') put('Cadre déclaré', choices.channel[c.channel]);
    if (c.advance !== 'unknown') put('Avance', choices.advance[c.advance]);
    if (c.start) put('Début prévu', dateText(c.start));
    if (c.work === 'repair') {
      put('Conditions tarifaires', c.pricing);
      put(
        'Pièces remplacées',
        'Souhaitez-vous conserver les pièces, éléments ou appareils remplacés ?  □ Oui   □ Non',
      );
      put(
        'Choix du consommateur',
        'Mention manuscrite « Lu et approuvé » et signature ____________________________',
      );
    }
    if (protectedSale(c))
      put(
        'Rétractation',
        'Vérifier et joindre les informations et le formulaire réglementaire sur un support adapté. Ce brouillon ne les remplace pas.',
      );
  }
  function datePanel(w, f) {
    const c = f?.contract;
    if (!c)
      return '<p>Choisissez le cadre réel du contrat. Pour un chantier neuf, une transformation importante ou une exception d’urgence, faites examiner le dossier.</p>';
    if (c.work === 'newbuild')
      return '<p><b>Construction neuve ou transformation importante</b> · Le calcul ordinaire est suspendu. Distinguez le lot isolé du contrat de construction de maison individuelle. Vérifiez la notification, les garanties et les appels de fonds. Transfert bloqué.</p>';
    if (!protectedSale(c))
      return (
        '<p>' +
        (c.channel === 'shop'
          ? 'Le parcours en établissement ne déclenche pas les délais de vente à distance ou hors établissement. Vérifiez le financement et les cas particuliers.'
          : 'Vérification manuelle du cadre contractuel nécessaire.') +
        '</p>'
      );
    const { pay, end } = timeline(w, f);
    const item = (name, value) =>
      '<div><span>' + name + '</span><strong>' + esc(value) + '</strong></div>';
    return (
      '<div class="fr-timeline">' +
      (c.channel === 'away'
        ? item('Premier règlement prudent · J + 8', pay ? dateText(pay) : 'Conclusion à préciser')
        : '') +
      item(
        'Rétractation ordinaire · dernier jour',
        f.nature !== 'services'
          ? 'Réception à vérifier'
          : !c.notice
            ? 'Remise à vérifier'
            : end
              ? dateText(end)
              : 'Conclusion à préciser',
      ) +
      '</div><p>Services courants uniquement. Contrôlez les jours chômés locaux. La date de conclusion peut différer de celle du devis. Aucune exception d’urgence automatique.</p>'
    );
  }
  function display(show) {
    const person = $('fr-kind').value === 'person';
    $('frConsumer').hidden = !person;
    const c = { channel: $('fr-channel').value };
    show(['notice', 'early'], protectedSale(c) && $('fr-work').value !== 'newbuild');
    Acceptance.display(show);
    show(['pricing'], $('fr-work').value === 'repair');
  }
  function read() {
    const c = Object.fromEntries(
      keys.map((k) => {
        const el = $('fr-' + k);
        return [k, el.parentElement.hidden ? base[k] : el.value.trim()];
      }),
    );
    Acceptance.read(c);
    return c.process || keys.some((k) => c[k] !== base[k]) ? c : undefined;
  }
  function reset(f) {
    if (!f?.contract) return;
    Acceptance.reset(f.contract);
    Object.assign(f.contract, { signed: '', start: '', notice: '', early: '', advance: 'unknown' });
  }
  return {
    protectedSale,
    choices,
    labels,
    base,
    dates,
    keys,
    valid,
    review,
    sale,
    payment,
    paper,
    read,
    display,
    reset,
    timeline,
    datePanel,
  };
})();
