'use strict';
// Modèle de devis et déclaration manuelle d'un accord déjà reçu.
const Paperwork = (() => {
  const { check } = SalesBook;
  let pending = null, readLetterhead = null;
  // Le devis sera en lecture seule après l'accord. Les prérequis du contrat
  // doivent donc être satisfaits avant d'enregistrer la déclaration.
  function verify(e) {
    const q = e.snapshot;
    check(e.date <= day(), 'La date de l’accord ne peut pas être future.');
    check(Hub.quote(q)?.ht > 0n, 'Complétez le devis avant de consigner un accord.');
    const f = q.france;
    if (f?.kind !== 'person') return;
    // Vérifier la qualification au premier jour autorisé, sans assimiler
    // l'accord à un encaissement ou exiger qu'un acompte soit prévu.
    const c = f.contract;
    const earliest = Consumer.timeline(wasm, f).pay || e.date;
    const issue = Consumer.payment(wasm, q, earliest);
    check(!issue, 'Complétez les mentions France avant de verrouiller ce devis. ' + issue);
    const p = c.process;
    if (!p) return;
    check(
      p.method === (e.method === 'online' ? 'portal' : 'email'),
      'Le mode d’acceptation doit correspondre aux mentions France.',
    );
    check(
      p.acceptRef === e.proof,
      'La référence du justificatif doit correspondre à celle des mentions France.',
    );
  }
  function dates(inventory, ledger) {
    const { approvals, deliveries } = inventory;
    for (const [ref, approval] of approvals) {
      const order = deliveries?.orders.get(ref);
      check(
        !order || order.date >= approval.date,
        'La commande client précède l’accord du devis ' + ref + '.',
      );
    }
    for (const p of ledger.papers.values()) {
      const approval = approvals.get(p.quote.ref);
      if (!approval) continue;
      check(
        [p.date, p.france?.performed, p.france?.reception].every((d) => !d || d >= approval.date),
        'La pièce, la réalisation et la réception doivent être datées au plus tôt le jour de l’accord du devis ' +
          p.quote.ref +
          '.',
      );
    }
  }
  function openAgreement(q) {
    const signed = Sales.supply().approvals.get(q.ref);
    if (signed) {
      show(
        'Accord consigné · ' + q.ref,
        '<p>' +
          esc(q.client) +
          ' · État ' +
          signed.code +
          ' · ' +
          dateText(signed.date) +
          '</p><p>' +
          esc(
            (signed.method === 'email' ? 'Courriel' : 'Signature en ligne') + ' · ' + signed.proof,
          ) +
          '</p>',
      );
      return;
    }
    check(!Sales.locked(q, false), 'Le devis est déjà verrouillé.');
    check(
      q.client.trim() && q.business.trim() && q.ref && Hub.quote(q)?.ht > 0n,
      'Complétez le devis avant de consigner un accord.',
    );
    pending = q;
    const c = q.france?.contract;
    show(
      'Consigner un accord · ' + q.ref,
      '<p><strong>' +
        esc(q.client) +
        '</strong> · ' +
        esc(q.title) +
        ' · ' +
        monetary(Hub.quote(q).ht) +
        ' HT</p>' +
        '<div class="fields">' +
        field('signedCode', 'Code de l’état signé', '4', 'number', false, 'min="1" max="99"') +
        field('signedDay', 'Date de l’accord', c?.signed || day(), 'date') +
        '<label>Mode de réception<select id="agreeMethod"><option value="email">Courriel</option><option value="online" ' +
        (c?.process?.method === 'portal' ? 'selected' : '') +
        '>Signature en ligne</option></select></label>' +
        '<label>Référence du justificatif<input id="f-signedProof" maxlength="220" value="' +
        esc(c?.process?.acceptRef || '') +
        '"></label>' +
        '</div><p>Cette déclaration verrouille le devis. Conservez le justificatif original séparément. BatiCraft ne vérifie aucune signature et ne remplit pas les mentions du contrat à votre place.</p><p id="agreeError" class="error" role="alert"></p>',
      'agreeSave',
      'Marquer signé et verrouiller',
    );
  }
  function agree() {
    const q = pending;
    check(q && docs.includes(q) && !Sales.locked(q, false), 'Ce devis a changé.');
    const date = $('f-signedDay').value;
    check(date >= q.date && date <= day(), 'La date doit se situer entre le devis et aujourd’hui.');
    check(
      !q.france?.contract?.signed || date === q.france.contract.signed,
      'Vérifiez la date de signature dans Mentions France.',
    );
    check(!$('f-signedProof').value.includes('\n'), 'Référence incorrecte.');
    Sales.postSupply({
      op: 'approval',
      date,
      source: q.ref,
      ref: Supply.next('ACCORD'),
      code: $('f-signedCode').value,
      method: $('agreeMethod').value,
      proof: $('f-signedProof').value.trim(),
      snapshot: clone(q),
    });
    pending = null;
    closePanel();
    useDoc(q);
    tell('Accord consigné. Dupliquez le devis pour préparer une variante.');
  }
  function template() {
    check(!Sales.locked(), 'Dupliquez le devis pour modifier sa présentation.');
    show(
      'Papier à en-tête',
      Letterhead.form(doc) + '<div class="fields">' +
        field('paperHeading', 'Titre répété au-dessus des lignes', doc.printHeading || '', 'text', true) +
        '<label class="full">Commencer une nouvelle page avant<select id="pageStart"><option value="">Laisser le navigateur paginer</option>' +
        doc.groups
          .map((g, i) =>
            i
              ? '<option value="' +
                i +
                '" ' +
                (g.pageBreak ? 'selected' : '') +
                '>' +
                esc(g.name) +
                '</option>'
              : '',
          )
          .join('') +
        '</select></label></div><p>Les totaux apparaissent une seule fois après le dernier lot. La pagination finale dépend du papier et des marges.</p>',
      'templateSave',
      'Appliquer et prévisualiser',
    );
    modal.className='lh-modal';
    readLetterhead=Letterhead.edit(doc);
  }
  function handle(k, el) {
    try {
      switch (k) {
        case 'agreement':
          openAgreement(el.dataset.key ? docs.find((q) => q.ref === el.dataset.key) : doc);
          break;
        case 'agreeSave':
          agree();
          break;
        case 'template':
          template();
          break;
        case 'templateSave': {
          check(!Sales.locked(), 'Ce devis est verrouillé.');
          const profile=readLetterhead();
          const heading = $('f-paperHeading').value.trim(),
            start = Number($('pageStart').value);
          remember();
          readLetterhead=null;
          const everywhere = !!profile && !!$('lhAll')?.checked;
          if (profile) doc.letterhead=profile;
          else delete doc.letterhead;
          const others = everywhere ? Letterhead.spread(doc, profile) : 0;
          if (heading) doc.printHeading = heading;
          else delete doc.printHeading;
          for (const [i, g] of doc.groups.entries())
            if (i && i === start) g.pageBreak = true;
            else delete g.pageBreak;
          closePanel();
          render();
          preview();
          if (others) tell('Papier à en-tête appliqué à ' + (others + 1) + ' devis.');
          break;
        }
        default:
          return false;
      }
    } catch (error) {
      if (modal.open && $('lhError')) $('lhError').textContent = error.message;
      else if (modal.open && $('agreeError')) $('agreeError').textContent = error.message;
      else tell(error.message);
    }
    return true;
  }
  return { handle, verify, dates };
})();
