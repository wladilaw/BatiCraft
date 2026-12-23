'use strict';
// Préparation en lecture seule. Les identifiants ESS_* sont fictifs.
// Aucun numéro de compte réel, aucune modification du dossier ni transmission.
const Journals = (() => {
  const definitions = new Map([
    ['V01', 'Ventes · factures'],
    ['V02', 'Ventes · situations'],
    ['RCL', 'Règlements clients'],
    ['ACH', 'Achats de matériaux HT'],
    ['SST', 'Sous-traitance HT'],
    ['RFO', 'Règlements fournisseurs HT'],
  ]);
  const buying = new Set(['ACH', 'SST', 'RFO']);
  const selling = new Set(['V01', 'V02']);
  const origins = {
    invoice: 'Facture',
    progress: 'Situation',
    credit: 'Avoir',
    payment: 'Encaissement',
    void: 'Annulation',
    bill: 'Achat',
    service: 'Sous-traitance',
    pay: 'Règlement HT',
  };
  const { check, isDate, sum } = SalesBook;
  const code = (s) => typeof s === 'string' && /^[A-Z0-9][A-Z0-9_.-]{0,31}$/.test(s);
  function prepare(book, supply, { profile, journal, from, to, assignments = new Map() }) {
    check(
      ['client', 'full'].includes(profile) && definitions.has(journal),
      'Sélectionnez un profil et un journal.',
    );
    const htOnly = buying.has(journal);
    check(
      !htOnly || profile === 'full',
      'Choisissez le profil avec achats pour tester ce journal.',
    );
    check(
      isDate(from) && isDate(to) && from <= to,
      'Indiquez deux dates valides dans l’ordre chronologique.',
    );
    const inside = (date) => date >= from && date <= to;
    const entries = [],
      warnings = new Set(),
      refs = new Set();
    function post(event, party, origin, legs) {
      const { ref, date } = event;
      check(
        code(ref) && code(party) && isDate(date) && inside(date),
        'Référence, tiers ou date invalide.',
      );
      check(!refs.has(ref), 'Pièce en double dans le lot.');
      refs.add(ref);
      check(
        legs.every((l) => typeof l[1] === 'bigint') && sum(legs, (l) => l[1]) === 0n,
        'Écriture déséquilibrée pour ' + ref + '.',
      );
      const rows = legs
        .filter((l) => l[1] !== 0n)
        .map(([account, amount, rate = '']) => ({
          date,
          ref,
          party,
          origin,
          account,
          rate,
          debit: amount > 0n ? amount : 0n,
          credit: amount < 0n ? -amount : 0n,
        }));
      check(rows.length >= 2, 'Montant nul pour ' + ref + '.');
      entries.push(rows);
    }
    if (selling.has(journal)) {
      for (const inv of book.papers.values()) {
        if (!inside(inv.date)) continue;
        if (!['invoice', 'progress', 'credit'].includes(inv.kind)) {
          warnings.add('Acomptes et annulations d’acomptes exclus.');
          continue;
        }
        const original = inv.kind === 'credit' ? book.papers.get(inv.source) : inv;
        check(original, 'Facture d’origine introuvable.');
        const group = assignments.get(inv.party) || (original.kind === 'progress' ? 'V02' : 'V01');
        check(selling.has(group), 'Affectation de journal invalide.');
        if (group !== journal) continue;
        if (original.deposit) {
          warnings.add('Pièces avec déduction d’acompte et avoirs associés exclus.');
          continue;
        }
        if (original.retained)
          warnings.add('Les retenues sont comprises dans le TTC, sans ventilation spécifique.');
        const sign = inv.kind === 'credit' ? -1n : 1n;
        const legs = [['ESS_CLIENT', sign * inv.gross]];
        for (const t of inv.taxes) {
          check(
            vat.includes(t.rate) && t.ht >= 0n && t.vat >= 0n && t.ht + t.vat === t.ttc,
            'Ventilation de TVA invalide.',
          );
          legs.push(['ESS_VENTE', -sign * t.ht, t.rate], ['ESS_TVA', -sign * t.vat, t.rate]);
        }
        post(inv, inv.party, inv.kind, legs);
      }
    } else if (journal === 'RCL') {
      for (const r of book.receipts.values()) {
        if (!inside(r.cashed) && !(r.voided && inside(r.cancelDate))) continue;
        if (r.mode === 'Avoir') {
          warnings.add('Les imputations d’avoirs ne créent aucun mouvement de trésorerie.');
          continue;
        }
        if (r.op === 'deposit' || r.parts.some((p) => book.papers.get(p.invoice)?.deposit)) {
          warnings.add('Acomptes et règlements liés à une facture avec acompte exclus.');
          continue;
        }
        if (r.voided && r.cancelDate < r.cashed) {
          warnings.add('Règlements annulés avant la date d’encaissement exclus.');
          continue;
        }
        const legs = [
          ['ESS_TRESORERIE', r.amount],
          ['ESS_CLIENT', -r.amount],
        ];
        if (inside(r.cashed)) post({ ref: r.ref, date: r.cashed }, r.party, 'payment', legs);
        if (r.voided && inside(r.cancelDate))
          post(
            { ref: r.voided, date: r.cancelDate },
            r.party,
            'void',
            legs.map(([a, n]) => [a, -n]),
          );
      }
      warnings.add(
        'Date d’encaissement retenue. Un compte de trésorerie fictif regroupe les modes de paiement. Remises en banque et lettrage exclus.',
      );
    } else {
      warnings.add(
        'Achats et règlements fournisseurs limités aux montants HT simulés. TVA d’achat et montant TTC indisponibles.',
      );
      if (journal === 'RFO') {
        for (const e of supply.log) {
          if (e.op !== 'pay' || !inside(e.date)) continue;
          const bill = supply.bills.get(e.bill),
            n = BigInt(e.amount);
          check(bill && n > 0n, 'Règlement sans facture ou montant incorrect.');
          post(e, bill.vendor, 'pay', [
            ['ESS_FOURNISSEUR_HT', n],
            ['ESS_TRESORERIE_HT', -n],
          ]);
        }
      } else {
        for (const bill of supply.bills.values()) {
          if (!inside(bill.date)) continue;
          const supplier = supply.vendors.get(bill.vendor),
            n = BigInt(bill.amount);
          check(supplier && n > 0n, 'Facture sans fournisseur ou montant incorrect.');
          const service = supplier.kind === 'subcontractor';
          if ((service ? 'SST' : 'ACH') !== journal) continue;
          post(bill, bill.vendor, service ? 'service' : 'bill', [
            [service ? 'ESS_SOUS_TRAITANCE_HT' : 'ESS_ACHAT_HT', n],
            ['ESS_FOURNISSEUR_HT', -n],
          ]);
        }
      }
    }
    entries.sort(([a], [b]) => a.date.localeCompare(b.date) || a.ref.localeCompare(b.ref, 'fr'));
    const rows = entries.flat();
    return {
      from,
      to,
      journal,
      htOnly,
      rows,
      count: entries.length,
      warnings: [...warnings],
      debit: sum(rows, (r) => r.debit),
      credit: sum(rows, (r) => r.credit),
    };
  }
  const header =
    'simulation;journal;date;piece;origine;tiers;compte_fictif;taux_tva_pct;debit_centimes;credit_centimes';
  function csv(batch) {
    check(batch.rows.length && batch.debit === batch.credit, 'Aucun lot équilibré à exporter.');
    const rows = batch.rows.map((r) =>
      [
        'ESSAI',
        batch.journal,
        r.date,
        r.ref,
        r.origin,
        r.party,
        r.account,
        r.rate,
        r.debit,
        r.credit,
      ].join(';'),
    );
    return '\ufeff' + [header, ...rows].join('\r\n') + '\r\n';
  }
  function verify(text, batch) {
    // Relecture stricte face à l’aperçu. Ne jamais interpréter des formules
    // ou intégrer des écritures provenant d’un fichier.
    const normalize = (s) =>
      s
        .replace(/^\ufeff/, '')
        .replace(/\r\n/g, '\n')
        .replace(/\n$/, '');
    check(
      normalize(text) === normalize(csv(batch)),
      'Le fichier diffère de cet aperçu. Vérifiez le journal, la période, les affectations et les montants.',
    );
    return batch.rows.length;
  }

  let current = null,
    page = 0;
  const perPage = 60;
  const option = (value, label) => '<option value="' + esc(value) + '">' + esc(label) + '</option>';
  const listOptions = () =>
    [...definitions]
      .filter(([id]) => $('jrProfile').value === 'full' || !buying.has(id))
      .map(([id, label]) => option(id, id + ' · ' + label))
      .join('');
  function reset() {
    current = null;
    page = 0;
    $('jrPreview').innerHTML = '';
    $('jrError').textContent = '';
    $('jrSplit').hidden = !selling.has($('jrJournal').value);
    $('jrProfileHelp').textContent =
      $('jrProfile').value === 'client'
        ? 'Choisissez le profil avec achats pour tester les factures fournisseurs et la sous-traitance.'
        : 'Les journaux d’achat, de sous-traitance et de règlement fournisseur sont limités aux montants HT.';
  }
  function display() {
    closePanel();
    Sales.openArea('analysis', 'Journaux d’essai');
    const book = Sales.snapshot();
    const clients = [...book.accounts].sort((a, b) => a[1].localeCompare(b[1], 'fr'));
    const controls =
      '<section class="hubCard jrControls"><div class="jrForm">' +
      '<label>Profil simulé<select id="jrProfile">' +
      option('client', 'Ventes et règlements clients') +
      option('full', 'Avec achats et sous-traitance') +
      '</select></label>' +
      '<label>Journal de destination<select id="jrJournal"></select></label>' +
      '<label>Du<input id="jrFrom" type="date" value="' +
      day().slice(0, 7) +
      '-01"></label>' +
      '<label>Au inclus<input id="jrTo" type="date" value="' +
      day() +
      '"></label>' +
      btn('jrPreview', 'Préparer l’aperçu', 'file', 'btn primary') +
      '</div>' +
      '<p id="jrProfileHelp"></p>' +
      '<details id="jrSplit"><summary>Affecter les ventes entre V01 et V02</summary>' +
      '<p>Par défaut, V01 reçoit les factures directes, V02 les situations. Chaque avoir suit sa facture. Vous pouvez regrouper toutes les pièces d’un client sur un seul journal pour cet essai.</p>' +
      '<div class="jrClients">' +
      (clients
        .map(
          ([code, name]) =>
            '<label>' +
            esc(code + ' · ' + name) +
            '<select data-jr-client="' +
            esc(code) +
            '">' +
            option('', 'Automatique') +
            option('V01', 'V01') +
            option('V02', 'V02') +
            '</select></label>',
        )
        .join('') || '<p>Aucun client facturé.</p>') +
      '</div></details>' +
      '<p id="jrError" role="alert" class="error"></p></section>';
    $('sales').innerHTML =
      '<div class="hubWrap jrWrap"><div class="hubHeading"><div><h2>Journaux d’essai</h2><p>Préparez un seul lot à la fois sur les dates de pièces ou d’encaissement, bornes incluses.</p></div>' +
      '<div class="hubTools">' +
      btn('analysis', 'Analyse des ventes', 'folder', 'btn') +
      btn('purchases', 'Achats', 'cart', 'btn') +
      '</div></div>' +
      '<p class="jrNotice"><b>Simulation locale en lecture seule.</b> Comptes fictifs, sans valeur comptable. CSV de test en centimes, hors format FEC. Aucun envoi, aucune écriture enregistrée. Un même lot peut être téléchargé plusieurs fois.</p>' +
      controls +
      '<div id="jrPreview"></div></div>';
    $('jrJournal').innerHTML = listOptions();
    const changed = () => {
      const previous = $('jrJournal').value;
      $('jrJournal').innerHTML = listOptions();
      if ($('jrProfile').value === 'full' || !buying.has(previous)) $('jrJournal').value = previous;
      reset();
    };
    $('jrProfile').onchange = changed;
    $('sales').querySelector('.jrControls').oninput = reset;
    reset();
    $('sales').focus({ preventScroll: true });
  }
  function preparePreview() {
    reset();
    const assignments = new Map();
    for (const select of $('jrSplit').querySelectorAll('[data-jr-client]')) {
      if (select.value) assignments.set(select.dataset.jrClient, select.value);
    }
    current = prepare(Sales.snapshot(), Sales.supply(), {
      profile: $('jrProfile').value,
      journal: $('jrJournal').value,
      from: $('jrFrom').value,
      to: $('jrTo').value,
      assignments,
    });
    renderPreview();
  }
  function renderPreview() {
    const b = current;
    const title = b.journal + ' · ' + definitions.get(b.journal);
    const head =
      '<div class="hubCardHead"><div><h3>' +
      esc(title) +
      '</h3><small>' +
      dateText(b.from) +
      ' – ' +
      dateText(b.to) +
      '</small></div>' +
      (b.count
        ? '<div class="hubTools">' +
          btn('jrRead', 'Comparer un CSV', 'upload', 'btn') +
          btn('jrExport', 'Exporter le CSV', 'download', 'btn primary') +
          '</div>'
        : '') +
      '</div>';
    const warnings = b.warnings.map((t) => '<p class="jrWarning">' + esc(t) + '</p>').join('');
    const stat = (label, value) => '<div><dt>' + label + '</dt><dd>' + esc(value) + '</dd></div>';
    const totals =
      '<dl class="jrStats" role="status">' +
      stat('Pièces', b.count) +
      stat('Lignes', b.rows.length) +
      stat('Débit', monetary(b.debit)) +
      stat('Crédit', monetary(b.credit)) +
      stat('Écart', monetary(b.debit - b.credit)) +
      '</dl>';
    const labels = ['Date', 'Pièce', 'Origine', 'Tiers', 'Compte fictif', 'TVA', 'Débit', 'Crédit'];
    const rows = b.rows
      .slice(page * perPage, (page + 1) * perPage)
      .map(
        (r) =>
          '<tr>' +
          [
            dateText(r.date),
            r.ref,
            origins[r.origin],
            r.party,
            r.account,
            r.rate ? r.rate + ' %' : '—',
            r.debit ? monetary(r.debit) : '—',
            r.credit ? monetary(r.credit) : '—',
          ]
            .map((text, i) => '<td data-label="' + labels[i] + '">' + esc(text) + '</td>')
            .join('') +
          '</tr>',
      )
      .join('');
    const table =
      '<div class="hubScroll" role="region" aria-label="Écritures simulées" tabindex="0"><table class="hubTable"><thead><tr>' +
      labels.map((t) => '<th scope="col">' + t + '</th>').join('') +
      '</tr></thead><tbody>' +
      rows +
      '</tbody></table></div>';
    const pages = Math.ceil(b.rows.length / perPage);
    const nav =
      pages <= 1
        ? ''
        : '<div class="jrPager">' +
          btn('jrPrevious', 'Précédent', '', 'btn', page ? '' : 'disabled') +
          '<span>Page ' +
          (page + 1) +
          ' sur ' +
          pages +
          '</span>' +
          btn('jrNext', 'Suivant', '', 'btn', page + 1 < pages ? '' : 'disabled') +
          '</div>';
    const body = b.count
      ? totals + table + nav
      : '<p class="hubEmpty">Aucune pièce éligible. Vérifiez la période et le journal sélectionnés.</p>';
    $('jrPreview').innerHTML = '<section class="hubCard">' + head + warnings + body + '</section>';
    $('jrPreview').scrollIntoView({ block: 'nearest' });
  }
  function confirm() {
    const b = current;
    show(
      'Exporter un lot d’essai',
      '<p><b>' +
        esc(b.journal) +
        ' · ' +
        dateText(b.from) +
        ' – ' +
        dateText(b.to) +
        '</b></p>' +
        '<p>' +
        b.count +
        ' pièce(s) · ' +
        b.rows.length +
        ' lignes · ' +
        monetary(b.debit) +
        ' au débit et au crédit.</p>' +
        '<p>Ce CSV contient les références de pièces et les codes tiers en clair. Montants en centimes, comptes fictifs.' +
        (b.htOnly ? ' Achats et règlements fournisseurs limités aux montants HT.' : '') +
        ' Utilisez-le uniquement pour un essai hors production.</p>',
      'jrConfirm',
      'Télécharger le CSV',
    );
    modal.querySelector('.actions [data-act=close]').textContent = 'Annuler';
  }
  function download() {
    check(
      modal.open && modal.querySelector('[data-act=jrConfirm]'),
      'Préparez un aperçu avant de télécharger.',
    );
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([csv(current)], { type: 'text/csv;charset=utf-8' }));
    a.download =
      'BatiCraft-ESSAI-' + current.journal + '-' + current.from + '-' + current.to + '.csv';
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 30000);
    closePanel();
  }
  function compare() {
    show(
      'Comparer un CSV d’essai',
      '<p>Choisissez le fichier exporté pour ce lot. La comparaison porte sur toutes les lignes de l’aperçu. Le dossier reste inchangé.</p>' +
        '<input id="jrFile" type="file" accept=".csv,text/csv" aria-label="Fichier CSV d’essai"><p role="status" id="jrMatch"></p>',
    );
    const input = $('jrFile'),
      status = $('jrMatch'),
      batch = current;
    input.onchange = async () => {
      const file = input.files[0];
      status.textContent = '';
      if (!file) return;
      try {
        check(
          file.size <= csv(batch).length * 3 + 3,
          'Le fichier est trop volumineux pour ce lot.',
        );
        const bytes = await file.arrayBuffer();
        if (!input.isConnected || input.files[0] !== file) return;
        const count = verify(new TextDecoder('utf-8', { fatal: true }).decode(bytes), batch);
        status.textContent =
          count + ' lignes identiques à l’aperçu. Aucun changement dans le dossier.';
      } catch (e) {
        status.textContent = e.message;
      }
    };
  }
  function handle(k) {
    try {
      switch (k) {
        case 'journals':
          display();
          break;
        case 'jrPreview':
          preparePreview();
          break;
        case 'jrNext':
          page++;
          renderPreview();
          break;
        case 'jrPrevious':
          page--;
          renderPreview();
          break;
        case 'jrExport':
          confirm();
          break;
        case 'jrConfirm':
          download();
          break;
        case 'jrRead':
          compare();
          break;
        default:
          return false;
      }
    } catch (e) {
      if ($('jrError')) $('jrError').textContent = e.message;
      else tell(e.message);
    }
    return true;
  }
  return { handle, prepare, csv, verify };
})();
