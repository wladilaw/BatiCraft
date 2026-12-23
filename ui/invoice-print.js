'use strict';
// DOC-001 / DOC-002 · Même identité et mêmes repères sur le devis et ses pièces.
// Le profil imprimé vient du devis, sans lecture des contacts modifiables.
function documentAccent(q) {
  const p=q.letterhead || {};
  const style='lh-style-'+(['band','plain'].includes(p.style)?p.style:'classic');
  const tone=p.color?'custom':['forest','navy','clay'].includes(p.accent)?p.accent:'forest';
  return 'lh-'+tone+' '+style+(documentOwned(q)?' lh-owned':'');
}
// Seule une couleur à six chiffres entre dans l’attribut style. Les fonds et
// filets en découlent, sans dépendre d’une fonction récente du navigateur.
function documentTone(q) {
  const c=q.letterhead?.color;
  if(typeof c!=='string'||!/^#[0-9a-f]{6}$/.test(c))return '';
  const tint=part=>'#'+[1,3,5].map(i=>Math.round(255-(255-parseInt(c.slice(i,i+2),16))*part)
    .toString(16).padStart(2,'0')).join('');
  return ' style="--lh-tone:'+c+';--lh-soft:'+tint(.08)+';--lh-line:'+tint(.24)+'"';
}
// Un devis au papier de l’entreprise ne porte plus la mention du logiciel.
// Les essais et les factures simulées la conservent dans tous les cas.
function documentOwned(q) {
  return !!q.letterhead&&!(typeof privateTrial!=='undefined'&&privateTrial);
}
// « 12 rue du Port, 51100 Reims » occupe deux lignes, comme sur une enveloppe.
function addressLines(s) {
  const m=/^(.*?)[,\s·]+(\d{5}\s+\S.*)$/.exec(s||'');
  return m&&m[1]?[m[1],m[2]]:[s].filter(Boolean);
}
const documentNames={invoice:'Facture',progress:'Facture de situation',credit:'Avoir'};
function documentHeading(q, inv, agreed=false, name='', market=null) {
  const p=q.letterhead || {},f=q.france || {},c=f.contract || {};
  const firm=q.business.trim() || 'Entreprise à renseigner';
  const initials=firm.split(/\s+/).slice(0,2).map(s=>Array.from(s)[0]).join('').toLocaleUpperCase('fr');
  const line=(s,cls='')=>s?'<div'+(cls?' class="'+cls+'"':'')+'>'+esc(s)+'</div>':'';
  const lines=s=>addressLines(s).map(x=>line(x)).join('');
  const label=name?name:inv?documentNames[inv.kind]||inv.label:q.direct?'Projet de facture':'Devis';
  const ref=inv?inv.ref:q.ref;
  const date=dateText(inv?inv.date:q.date);
  const status=inv||market?'Simulation · Ne pas émettre':agreed?'Accord consigné':documentOwned(q)?'Brouillon':'Brouillon · Simulation';
  const showLogo=p.logo&&p.show!=='name',showName=!showLogo||p.show!=='logo';
  const logo=showLogo?'<img class="lh-logo" alt="'+esc(firm)+'" src="'+esc(p.logo)+'">':
    p.logo?'':'<span class="lh-mark" aria-hidden="true">'+esc(q.business.trim()?initials:'—')+'</span>';
  const buyer=f.buyerBill || f.buyerAddress || q.clientAddress || '';
  const replaced=inv?.replaces;
  return '<div class="lh-head"><div class="lh-mast lh-brand">'+
     '<div class="lh-company">'+logo+'<div>'+(showName?'<strong>'+esc(firm)+'</strong>':'')+
     line(p.trade,'lh-trade')+'</div></div>'+
     '<div class="lh-contact">'+line(p.phone||c.phone,'lh-phone')+line(p.email||c.email)+
     lines(p.address||f.sellerAddress)+line(p.contact&&'Suivi par '+p.contact)+'</div></div>'+
     '<div class="lh-meta"><div class="lh-identity"><h2>'+esc(label)+(name?'':' <span>'+esc(ref)+'</span>')+'</h2>'+
     line(market ? market.name : q.title,'lh-title')+
     '<div class="lh-dates">'+(market?line('Établi le '+dateText(market.date)):name?line('Établie le '+dateText(day()))+line('Devis '+q.ref+' du '+date):line((inv?'Émise le ':'Établi le ')+date))+
     (inv||q.direct||name?'':line(q.validity&&'Validité : '+q.validity+documentExpiry(q)))+
     line(!market&&q.site&&q.site!==buyer&&'Lieu des travaux : '+q.site)+
     line(inv&&!q.direct&&'Selon devis '+q.ref)+line(inv?.source&&'Pièce liée : '+inv.source)+
     line(!market&&f.order&&'Commande : '+f.order)+'</div>'+
     (replaced?'<div class="lh-replaces">'+esc('Remplace la facture '+replaced.ref+' du '+dateText(replaced.date)+
       ', annulée par l’avoir '+replaced.credit)+'</div>':'')+
     '<span class="lh-state">'+esc(status)+'</span></div>'+
     '<div class="lh-client"><b>'+esc(q.client||'Client à renseigner')+'</b>'+lines(buyer)+
     line((market||inv)?.party&&'Code client '+(market||inv).party,'lh-subref')+'</div></div></div>';
}
function documentRunningHead(q,inv,cols) {
  const custom=q.printHeading?'<tr class="quotePrintHeader"><th colspan="'+cols+'">'+esc(q.printHeading)+'</th></tr>':'';
  return custom+'<tr class="lh-running"><th colspan="'+cols+'"><div>'+
    '<span>'+esc(q.business)+'</span><span>'+esc(documentTitle(q,inv))+
    (documentOwned(q)&&!inv?'':' · Simulation')+'</span></div></th></tr>';
}
// « 30 jours » devient aussi une date, plus claire pour le client.
function documentExpiry(q) {
  const end=typeof Quotes==='undefined'?'':Quotes.expiry(q);
  return end&&!q.validity.includes('/')?', jusqu’au '+dateText(end):'';
}
// Nom du fichier PDF et thème de la pièce, posés sur la page imprimée.
function documentAttributes(q,inv) {
  const file=[inv?documentNames[inv.kind]||inv.label:q.direct?'Projet de facture':'Devis',inv?inv.ref:q.ref,q.client].filter(Boolean).join(' ');
  return ' data-file="'+esc(file)+'"'+documentTone(q);
}
function documentTitle(q,inv) {
  return (inv?(documentNames[inv.kind]||inv.label)+' '+inv.ref:(q.direct?'Projet de facture ':'Devis ')+q.ref)+' · '+dateText(inv?inv.date:q.date);
}
function documentLegal(q,inv) {
  const p=q.letterhead || {};
  const lines=documentOwned(q)?[q.business+(p.legal?', '+p.legal:''),p.cover]:[];
  if(inv)lines.push(inv.ref+' · Document de travail · Simulation · Ne pas émettre');
  else if(!documentOwned(q))lines.push(q.business+' · Devis '+q.ref+' · BatiCraft · Simulation de devis · Document de travail');
  return lines.filter(Boolean);
}
// Le pied et les numéros de page occupent la marge du papier quand le navigateur
// le permet. Sinon, le pied reste à la fin et le titre se répète avec le tableau.
function documentFoot(q,inv) {
  const legal=documentLegal(q,inv);
  // Chaque caractère est écrit en code hexadécimal. Aucun texte saisi ne peut fermer la chaîne.
  const css=s=>Array.from(s,c=>'\\'+c.codePointAt(0).toString(16)+' ').join('');
  // La marge basse suit la longueur des mentions, environ 110 signes par ligne imprimée.
  const height=11+4*legal.reduce((n,s)=>n+Math.ceil(s.length/110),0);
  return '<footer>'+legal.map(s=>'<div>'+esc(s)+'</div>').join('')+'</footer>'+
    '<style>@page piece{margin-bottom:'+height+'mm;@top-left{content:"'+css(q.business+' · '+documentTitle(q,inv))+'"}'+
    '@bottom-left{content:"'+legal.map(css).join('\\a ')+'"}}@page piece:first{@top-left{content:""}}</style>';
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
  // Remise et TVA quittent le papier quand elles se répètent sans rien apprendre au client.
  // Les cellules restent dans la page : le taux unique figure dans la ventilation.
  const shown = inv.rows.filter((r) => !r.hidden && !r.option);
  const priced = shown.filter((r) => !r.note);
  const discounts = priced.some((r) => scaled(String(r.disc || '0'), 2) > 0n);
  const rates = !noVat && new Set(priced.map((r) => r.tax)).size > 1;
  const columns = 4 + Number(discounts) + Number(rates);
  const cell = (tag, visible, content) => `<${tag}${visible ? '' : ' hidden'}>${content}</${tag}>`;
  let group;
  const rows = shown.map((r) => {
    const heading = r.group && r.group !== group
      ? `<tr class="sub"><th colspan="${columns}" scope="rowgroup">${text(r.group)}</th></tr>`
      : '';
    group = r.group;
    const sign = r.deduction || r.reduction ? '−' : '';
    if (r.note) return `${heading}<tr class="lh-note"><td colspan="${columns}">${text(r.name)}</td></tr>`;
    return `${heading}<tr${r.deduction || r.reduction ? ' class="lh-deduction"' : ''}>
      <td>${text(r.name)}${r.toBps == null ? '' : SituationLines.caption(r)}${typeof Texts === 'undefined' ? '' : Texts.block(r)}</td>
      <td>${text(r.q)}${r.unit ? ' ' + text(r.unit) : ''}</td>
      <td>${sign}${unitPrice(r.price)}</td>${cell('td', discounts, percent(r.disc))}
      ${cell('td', rates, noVat ? text(France.vatLabel(quote,r.tax)) : percent(r.tax))}<td><b>${money(r.net)}</b></td></tr>`;
  }).join('');
  const details = rows
    ? `<div class="lh-table-wrap" tabindex="0" aria-label="Lignes de facturation"><table class="bp-lines">
        <thead>${documentRunningHead(quote,inv,columns)}<tr><th>Désignation</th><th>Quantité${progress ? ' du marché' : ''}</th>
          <th>Prix unitaire HT</th>${cell('th', discounts, 'Remise')}${cell('th', rates, 'TVA')}<th>${progress ? 'HT période' : 'Total HT'}</th></tr></thead>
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
    if (inv.deposit > 0n) summary.push(line('Acompte déduit', -inv.deposit));
    const retained = inv.retained ? [line('Dont retenue de garantie', inv.retained)] : [];
    // Sans règlement, « Net à payer » et « Reste dû » diraient deux fois la même somme.
    summary.push(...(inv.paid > 0n
      ? [line('Net à payer', inv.due), ...retained,
        line('Règlements imputés', inv.paid), line('Reste dû', inv.balance, 'bp-final')]
      : [line('Net à payer', inv.due, 'bp-final'), ...retained]));
  }
  const advances = !credit && !reversal && inv.advances.length
    ? `<p class="bp-caption">Acomptes déduits</p><dl class="bp-amounts">
       ${inv.advances.map((a) => line(a.ref, a.amount)).join('')}</dl>`
    : '';
  const bank = ['invoice', 'progress'].includes(inv.kind) && inv.balance > 0n && quote.letterhead?.bank
    ? `<p class="bp-caption">Règlement par virement</p><p class="bp-bank">${text(quote.letterhead.bank)}</p>`
    : '';
  const schedule = !credit && !reversal && inv.dues.length
    ? `<table class="bp-schedule"><caption>Échéancier de règlement</caption>
        <thead><tr><th>Échéance</th><th>Montant</th><th>Reste dû</th></tr></thead>
        <tbody>${inv.dues.map((d) => `<tr><td>${when(d.date)}${d.retained ? '<br>Retenue de garantie'+(d.pending?' · à confirmer':'') : ''}</td><td>${money(d.amount)}</td>
          <td>${money(d.balance)}</td></tr>`).join('')}</tbody></table>`
    : '';
  return `<article class="page billpaper lh-page ${documentAccent(quote)}"${documentAttributes(quote,inv)}>
    ${documentHeading(quote,inv)}
    ${inv.voided ? `<p class="bp-note"><b>Pièce annulée</b> · ${text(inv.voided)}</p>` : ''}
    ${inv.reason ? `<p class="bp-note"><b>Motif</b> · ${text(inv.reason)}</p>` : ''}
    ${inv.replacedBy ? `<p class="bp-note"><b>Facture remplacée</b> · Voir ${text(inv.replacedBy)}</p>` : ''}
    ${progress ? `<p class="bp-note"><b>Avancement cumulé · ${percent(inv.percent)}</b>${inv.previous ? ' · Cumul précédent ' + percent(inv.previous) : ''}<br>
      Les quantités et prix unitaires sont ceux du marché. Les montants HT portent sur la période.${inv.extras?.length ?
      '<br>Avenants inclus dans le marché · ' + inv.extras.map(x => text(x.ref) + ' du ' + dateText(x.approved)).join(' · ') : ''}</p>` : ''}
    ${details}
    ${inv.rows.some(r=>r.hidden)?'<p class="lh-muted">Les lignes masquées restent comprises dans les montants facturés.</p>':''}
    <div class="bp-summary">
      <div>${taxes && !noVat ? `<table class="bp-tax"><caption>Ventilation par taux</caption>
        <thead><tr><th>Taux</th><th>Base HT</th><th>TVA</th><th>TTC</th></tr></thead>
        <tbody>${taxes}</tbody></table>` : ''}${advances}${bank}</div>
      <dl class="bp-amounts">${summary.join('')}</dl>
    </div>
    ${inv.followup ? '<p class="bp-note">Échéancier actualisé le '+when(inv.followup.at(-1).date)+'</p>' : ''}
    ${schedule}
    ${France.paper(quote,inv)}
    ${documentFoot(quote,inv)}
  </article>`;
}
