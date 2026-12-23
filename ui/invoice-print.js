// Les lignes et les ventilations sont celles de la pièce, jamais celles du devis source.
function invoiceSheet(inv) {
  const quote = inv.quote;
  const noVat = France.exempt(quote);
  const progress = inv.kind === 'progress';
  const credit = inv.kind === 'credit';
  const reversal = inv.kind === 'reversal';
  const text = (value) => esc(value == null || value === '' ? '—' : value);
  const money = (cents) => esc(monetary(cents));
  const when = (date) => (date ? esc(dateText(date)) : '—');
  const percent = (n) => (n == null || n === '' ? '—' : text(n) + ' %');
  const unitPrice = (value) => {
    if (!value) return '—';
    const [whole, fraction = ''] = String(value).trim().replace('.', ',').split(',');
    return esc(whole + ',' + fraction.padEnd(2, '0') + ' €');
  };
  const cell = (label, value) => `<div><dt>${esc(label)}</dt><dd>${text(value)}</dd></div>`;
  const meta = [
    cell('Entreprise', quote.business),
    cell('Client', quote.client),
    cell('Chantier', quote.site),
    cell('Devis', quote.ref),
    inv.party && cell('Code client', inv.party),
    inv.source && cell('Pièce liée', inv.source),
  ].filter(Boolean).join('');

  let group;
  const rows = inv.rows.filter((r) => !r.hidden && !r.option).map((r) => {
    const heading = r.group && r.group !== group
      ? `<tr class="sub"><th colspan="6" scope="rowgroup">${text(r.group)}</th></tr>`
      : '';
    group = r.group;
    return `${heading}<tr>
      <td>${text(r.name)}${r.ref ? `<small>${text(r.ref)}</small>` : ''}</td>
      <td>${text(r.q)}${r.unit ? ' ' + text(r.unit) : ''}</td>
      <td>${unitPrice(r.price)}</td><td>${percent(r.disc)}</td>
      <td>${noVat ? text(France.vatLabel(quote,r.tax)) : percent(r.tax)}</td><td><b>${money(r.net)}</b></td></tr>`;
  }).join('');
  const details = rows
    ? `<table class="bp-lines">
        <colgroup><col><col><col><col><col><col></colgroup>
        <thead><tr><th>Désignation</th><th>Qté${progress ? ' marché' : ''}</th>
          <th>PU HT</th><th>Remise</th><th>TVA</th><th>${progress ? 'HT période' : 'Total HT'}</th></tr></thead>
        <tbody>${rows}</tbody></table>`
    : `<div class="bp-item"><span>${text(inv.label)}</span><b>${money(inv.ht)} HT</b></div>`;
  const taxes = inv.taxes.map((t) => `<tr>
      <td>${percent(t.rate)}</td><td>${money(t.ht)}</td>
      <td>${money(t.vat)}</td><td>${money(t.ttc)}</td></tr>`).join('');

  const line = (label, amount, emphasis = '') =>
    `<div class="${emphasis}"><dt>${esc(label)}</dt><dd>${money(amount)}</dd></div>`;
  const summary = [
    line('Total HT', inv.ht),
    ...(noVat ? [] : [line('TVA', inv.vat)]),
    line(credit || reversal ? (noVat?'Montant à créditer':'TTC à créditer') : (noVat?'Total sans TVA facturée':'Total TTC'), inv.gross, 'bp-strong'),
  ];
  if (credit) {
    summary.push(line('Déjà imputé', inv.paid), line('Crédit disponible', inv.balance, 'bp-final'));
  } else if (inv.kind === 'deposit' && inv.voided) {
    summary.push(line('Montant annulé', inv.gross, 'bp-final'));
  } else if (reversal) {
    summary.push(line('Acompte annulé', inv.gross, 'bp-final'));
  } else {
    if (inv.deposit > 0n) summary.push(line('Acompte déduit', inv.deposit));
    summary.push(
      line('Net à payer', inv.due),
      ...(inv.retained ? [line('Dont retenue de garantie', inv.retained)] : []),
      line('Règlements imputés', inv.paid),
      line('Reste dû', inv.balance, 'bp-final'),
    );
  }
  const advances = !credit && !reversal && inv.advances.length
    ? `<p class="bp-caption">Acomptes déduits</p><dl class="bp-amounts">
       ${inv.advances.map((a) => line(a.ref, a.amount)).join('')}</dl>`
    : '';
  const schedule = !credit && !reversal && inv.dues.length
    ? `<table class="bp-schedule"><caption>Échéancier de règlement</caption>
        <thead><tr><th>Échéance</th><th>Montant</th><th>Reste dû</th></tr></thead>
        <tbody>${inv.dues.map((d) => `<tr><td>${when(d.date)}${d.retained ? '<br>Retenue de garantie'+(d.pending?' · à confirmer':'') : ''}</td><td>${money(d.amount)}</td>
          <td>${money(d.balance)}</td></tr>`).join('')}</tbody></table>`
    : '';
  return `<article class="page billpaper">
    <div class="bp-alert"><b>Simulation</b><span>Ne pas émettre</span></div>
    <div class="bp-head">
      <div><h2>${text(inv.label)}</h2><p>${text(quote.title)}</p></div>
      <div><b>${text(inv.ref)}</b><p>${when(inv.date)}</p></div>
    </div>
    <dl class="bp-meta">${meta}</dl>
    ${inv.voided ? `<p class="bp-note"><b>Pièce annulée</b> · ${text(inv.voided)}</p>` : ''}
    ${inv.reason ? `<p class="bp-note"><b>Motif</b> · ${text(inv.reason)}</p>` : ''}
    ${progress ? `<p class="bp-note"><b>Avancement cumulé · ${percent(inv.percent)}</b>${inv.previous ? ' · Cumul précédent ' + percent(inv.previous) : ''}<br>
      Les quantités et prix unitaires sont ceux du marché. Les montants HT portent sur la période.</p>` : ''}
    ${details}
    <div class="bp-summary">
      <div>${taxes && !noVat ? `<table class="bp-tax"><caption>Ventilation par taux</caption>
        <thead><tr><th>Taux</th><th>Base HT</th><th>TVA</th><th>TTC</th></tr></thead>
        <tbody>${taxes}</tbody></table>` : ''}${advances}</div>
      <dl class="bp-amounts">${summary.join('')}</dl>
    </div>
    ${inv.followup ? '<p class="bp-note">Échéancier actualisé le '+when(inv.followup.at(-1).date)+'</p>' : ''}
    ${schedule}
    ${France.paper(quote,inv)}
    <footer>BatiCraft · ${text(inv.ref)} · Document de travail · Simulation · Ne pas émettre</footer>
  </article>`;
}
