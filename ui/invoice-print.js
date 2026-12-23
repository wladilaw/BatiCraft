'use strict';
// DOC-001 · Même identité et mêmes repères sur le devis et ses pièces.
// Le profil imprimé vient du devis, sans lecture des contacts modifiables.
function documentAccent(q) {
  const value=q.letterhead?.accent;
  return ['forest','navy','clay'].includes(value)?'lh-'+value:'lh-forest';
}
function documentHeading(q, inv, agreed=false) {
  const p=q.letterhead || {},f=q.france || {},c=f.contract || {};
  const name=q.business.trim() || 'Entreprise à renseigner';
  const initials=name.split(/\s+/).slice(0,2).map(s=>Array.from(s)[0]).join('').toLocaleUpperCase('fr');
  const join=(...fields)=>fields.filter(Boolean).map(esc).join(' · ');
  const line=(s,cls='')=>s?'<div class="'+cls+'">'+s+'</div>':'';
  const label=inv?inv.label:'Devis';
  const ref=inv?inv.ref:q.ref;
  const date=inv?inv.date:q.date;
  const status=inv?'Simulation · Ne pas émettre':agreed?'Accord consigné · Simulation':'Brouillon · Simulation';
  const logo=p.logo?'<img class="lh-logo" alt="Logo de l’entreprise" src="'+esc(p.logo)+'">':
    '<span class="lh-mark" aria-hidden="true">'+esc(q.business.trim()?initials:'—')+'</span>';
  const billing=f.buyerBill || f.buyerAddress;
  return '<div class="lh-head"><div class="lh-mast">'+
     '<div class="lh-brand">'+logo+'<div><strong>'+esc(name)+'</strong>'+
     line(join(p.trade),'lh-trade')+line(join(p.address||f.sellerAddress))+
     line(join(p.phone||c.phone,p.email||c.email))+line(join(p.contact&&'Suivi par '+p.contact))+'</div></div>'+
     '<div class="lh-identity"><h2>'+esc(label)+'</h2><strong>'+esc(ref)+'</strong>'+
     '<div>'+esc(dateText(date))+'</div><span class="lh-state">'+esc(status)+'</span></div></div>'+
     '<div class="lh-meta"><div><div class="lh-key">Chantier</div><b>'+esc(q.title)+'</b>'+
     line(join(q.site))+line(join(inv&&'Devis '+q.ref,inv?.source&&'Pièce liée '+inv.source,
       f.order&&'Commande '+f.order),'lh-subref')+'</div>'+
     '<div><div class="lh-key">Client'+(inv?.party?' · '+esc(inv.party):'')+'</div>'+
     '<b>'+esc(q.client||'Client à renseigner')+'</b>'+line(join(billing))+
     '</div></div></div>';
}
function documentRunningHead(q,inv,cols) {
  const custom=q.printHeading?'<tr class="quotePrintHeader"><th colspan="'+cols+'">'+esc(q.printHeading)+'</th></tr>':'';
  return custom+'<tr class="lh-running"><th colspan="'+cols+'"><div>'+
    '<span>'+esc(q.business)+'</span><span>'+esc(inv?inv.label+' '+inv.ref:'Devis '+q.ref)+
    ' · '+esc(dateText(inv?inv.date:q.date))+' · Simulation</span></div></th></tr>';
}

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
  let group;
  const rows = inv.rows.filter((r) => !r.hidden && !r.option).map((r) => {
    const heading = r.group && r.group !== group
      ? `<tr class="sub"><th colspan="6" scope="rowgroup">${text(r.group)}</th></tr>`
      : '';
    group = r.group;
    const sign = r.deduction ? '−' : '';
    return `${heading}<tr${r.deduction ? ' class="lh-deduction"' : ''}>
      <td>${text(r.name)}${r.ref ? `<small>${text(r.ref)}</small>` : ''}</td>
      <td>${text(r.q)}${r.unit ? ' ' + text(r.unit) : ''}</td>
      <td>${sign}${unitPrice(r.price)}</td><td>${percent(r.disc)}</td>
      <td>${noVat ? text(France.vatLabel(quote,r.tax)) : percent(r.tax)}</td><td><b>${money(r.net)}</b></td></tr>`;
  }).join('');
  const details = rows
    ? `<div class="lh-table-wrap" tabindex="0" aria-label="Lignes de facturation"><table class="bp-lines">
        <colgroup><col><col><col><col><col><col></colgroup>
        <thead>${documentRunningHead(quote,inv,6)}<tr><th>Désignation</th><th>Qté${progress ? ' marché' : ''}</th>
          <th>PU HT</th><th>Remise</th><th>TVA</th><th>${progress ? 'HT période' : 'Total HT'}</th></tr></thead>
        <tbody>${rows}</tbody></table></div>`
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
  return `<article class="page billpaper lh-page ${documentAccent(quote)}">
    ${documentHeading(quote,inv)}
    ${inv.voided ? `<p class="bp-note"><b>Pièce annulée</b> · ${text(inv.voided)}</p>` : ''}
    ${inv.reason ? `<p class="bp-note"><b>Motif</b> · ${text(inv.reason)}</p>` : ''}
    ${progress ? `<p class="bp-note"><b>Avancement cumulé · ${percent(inv.percent)}</b>${inv.previous ? ' · Cumul précédent ' + percent(inv.previous) : ''}<br>
      Les quantités et prix unitaires sont ceux du marché. Les montants HT portent sur la période.</p>` : ''}
    ${details}
    ${inv.rows.some(r=>r.hidden)?'<p class="lh-muted">Les lignes masquées restent comprises dans les montants facturés.</p>':''}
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
