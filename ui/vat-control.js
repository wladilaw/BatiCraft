'use strict';
// FIN-003 · Contrôle de cohérence sur une période libre. Aucun droit à déduction
// ni régime déclaratif ne peut être déduit du solde des deux comptes de TVA.
// Repères DGFiP : BOI-TVA-BASE-20-20 (chèques, virements), BOI-TVA-DECLA-10-10-20
// (sous-traitance immobilière) et « Comment déduire la TVA sur mes achats ? ».
const VatControl = (() => {
  const {check, isDate, sum} = SalesBook;
  const labels = {invoice:'Facture client', payment:'Encaissement', buy:'Achat', other:'Vente hors simulation'};
  const special = {
    deposit:'Acompte à traiter séparément', reversal:'Annulation d’acompte',
    progress:'Situation de travaux à ventiler', credit:'Avoir client à rapprocher de la facture',
  };

  function outside(inv) {
    if (inv.kind !== 'invoice') return special[inv.kind] || 'Nature de pièce non gérée';
    if (inv.deposit) return 'Déduction d’acompte';
    if (inv.retained) return 'Retenue de garantie';
    const f = inv.quote.france;
    if (f?.vat === 'reverse') return 'Autoliquidation BTP';
    if (f?.vat && f.vat !== 'normal') return 'Franchise ou régime particulier';
    if (f?.nature && f.nature !== 'services') return 'Biens ou opération mixte';
    return '';
  }

  function build(d, book, supply) {
    const {from,to,accounts} = d;
    check(isDate(from) && isDate(to) && from <= to, 'Vérifiez les dates du contrôle de TVA.');
    const within = date => !!date && date >= from && date <= to;
    const issues = [], lines = [], byRate = new Map(), byInvoice = new Map();
    const flags = new Set(), credited = new Set(), allocated = new Map();
    function flag(ref,reason,kind='Contrôle') {
      const key = JSON.stringify([ref,reason,kind]);
      if (flags.has(key)) return;
      flags.add(key);
      issues.push({ref,reason,kind});
    }
    const balance = (map,key,n) => map.set(key,(map.get(key)||0n)+n);
    const saleTax = new Map(), buyTax = new Map(), bank = new Map();
    let saleLedger = 0n, buyLedger = 0n, salesDocuments = 0n;
    for (const row of d.rows) {
      if (row.journal === 'AN') continue;
      const credit = row.credit-row.debit;
      if (row.account === accounts.vatSale) {
        saleLedger += credit;
        if (row.journal === 'VE') balance(saleTax,row.ref,credit);
        else flag(row.ref,'Mouvement hors journal de ventes sur '+row.account+'.',row.journal);
      }
      if (row.account === accounts.vatBuy) {
        buyLedger -= credit;
        if (row.journal === 'AC') balance(buyTax,row.ref,-credit);
        else flag(row.ref,'Mouvement hors journal d’achats sur '+row.account+'.',row.journal);
      }
      if (row.account.startsWith('445') && ![accounts.vatSale,accounts.vatBuy].includes(row.account))
        flag(row.account,'Autre compte de TVA à examiner séparément du rapprochement.','Grand livre');
      if (row.account === accounts.client && ['BQ','CA'].includes(row.journal))
        balance(bank,row.ref,credit);
    }
    for (const inv of book.papers.values())
      if (inv.kind === 'credit' && inv.date <= to) credited.add(inv.source);
    for (const r of book.receipts.values()) {
      // Un même règlement peut solder plusieurs échéances de la même pièce.
      const share = new Map();
      for (const p of r.parts) balance(share,p.invoice,p.amount);
      for (const [ref,amount] of share) {
        if (!byInvoice.has(ref)) byInvoice.set(ref,[]);
        byInvoice.get(ref).push({r,amount});
      }
    }
    function add(inv,t,receipt) {
      const kind = receipt ? 'payment' : 'invoice';
      lines.push({kind,ref:inv.ref,receipt:receipt?.ref||'',party:inv.quote.client,
        date:receipt?.cashed||inv.date,rate:t.rate,ht:t.ht,tax:t.vat,ttc:t.ttc});
      if (!byRate.has(t.rate)) byRate.set(t.rate,{rate:t.rate,issued:0n,billed:0n,received:0n,collected:0n});
      const group = byRate.get(t.rate);
      group[receipt?'received':'issued'] += t.ht;
      group[receipt?'collected':'billed'] += t.vat;
    }
    const regimes = new Set();
    for (const inv of book.papers.values()) {
      const pays = byInvoice.get(inv.ref)||[];
      const issued = within(inv.date);
      if (!issued && !pays.some(({r}) => within(r.cashed) || within(r.cancelDate) ||
          (r.mode === 'Chèque' && within(r.date)))) continue;
      // Rapprocher les mouvements VE de toutes les pièces de vente signées,
      // y compris les situations et avoirs écartés du prorata d’encaissement.
      const documentary = issued && ['invoice','credit','progress'].includes(inv.kind);
      const sign = inv.kind === 'credit' ? -1n : 1n;
      if (documentary) {
        salesDocuments += sign*inv.vat;
        if ((saleTax.get(inv.ref)||0n) !== sign*inv.vat)
          flag(inv.ref,'La TVA facturée diffère du mouvement sur '+accounts.vatSale+'.','Ventes');
      }
      const reason = outside(inv) || (credited.has(inv.ref) ? 'Facture faisant l’objet d’un avoir' : '');
      if (reason) {
        if (documentary) lines.push({kind:'other',ref:inv.ref,receipt:'',date:inv.date,party:inv.quote.client,
          rate:'',ht:sign*inv.ht,tax:sign*inv.vat,ttc:sign*inv.gross});
        flag(inv.ref,reason+' · pièce et versements hors simulation.', 'Ventes');
        continue;
      }
      const f = inv.quote.france;
      regimes.add(!f || f.kind === 'demo' ? 'unknown' : f.debit ? 'debit' : 'cash');
      if (issued) for (const t of inv.taxes) add(inv,t);
      // Le numéro de remise en banque ne prouve pas la date de remise du
      // chèque par le client. Ne pas attribuer arbitrairement un mois fiscal.
      const uncertain = pays.find(({r}) => r.date <= to && (r.mode === 'Chèque' ||
        r.mode === 'Avoir' || r.cashIssue || (r.voided && r.cancelDate <= to)));
      if (uncertain) {
        const r = uncertain.r;
        const why = r.mode === 'Chèque' ? 'Chèque · contrôler la date de remise par le client' :
          r.mode === 'Avoir' ? 'Avoir imputé' : r.cashIssue || 'Règlement annulé';
        flag(inv.ref,why+' ('+r.ref+'). Encaissements de cette facture hors simulation.','Règlements');
        continue;
      }
      let previous = 0n;
      pays.sort((a,b)=>a.r.cashed.localeCompare(b.r.cashed)||a.r.ref.localeCompare(b.r.ref,'fr'));
      for (const {r,amount} of pays) {
        if (r.cashed > to) continue;
        const end = previous + amount;
        if (within(r.cashed)) {
          // Reprendre le cumul des mois précédents avant de partager les centimes.
          for (const t of SalesBook.splitTaxes(wasm,inv.taxes,previous,end)) add(inv,t,r);
          balance(allocated,r.ref,amount);
        }
        previous = end;
      }
    }
    for (const [ref,value] of allocated) {
      if (bank.get(ref)!==value)
        flag(ref,'TTC ventilé différent du mouvement client en banque ou en caisse. Vérifiez les pièces écartées.','Règlements');
    }
    if (regimes.has('unknown')) flag('Profil','Hypothèse de prestation simple pour les fiches sans régime confirmé. Vérifiez le régime et les dates.','Ventes');
    if (regimes.has('debit') && regimes.has('cash'))
      flag('Profil','Option pour les débits différente selon les fiches. Confirmez le régime avec le cabinet.','Ventes');

    let missing = 0, purchases = 0n, purchaseCount = 0;
    for (const b of supply.bills.values()) {
      if (!within(b.date)) continue;
      purchaseCount++;
      const review = supply.cabinet.reviews.get('buy-'+b.ref);
      const supplier = supply.orders.get(b.order)?.supplier||supply.vendors.get(b.vendor);
      const ht = BigInt(b.amount);
      const tax = !review || review.tax === '' ? null : BigInt(review.tax);
      if (tax === null) {
        missing++;
        flag(b.ref,'TVA manquante. Relevez son montant sur la facture fournisseur.','Achats');
      } else {
        purchases += tax;
        if ((buyTax.get(b.ref)||0n) !== tax)
          flag(b.ref,'Montant saisi différent de la TVA du journal d’achats.','Achats');
        if (!review.file || review.state !== 'ready')
          flag(b.ref,'Vérifiez le justificatif et le droit à déduction. Facture encore en revue.','Achats');
      }
      if (supplier.kind === 'subcontractor')
        flag(b.ref,'Sous-traitance BTP · examiner le champ de l’autoliquidation avec le cabinet.','Achats');
      lines.push({kind:'buy',ref:b.ref,receipt:'',date:b.date,party:supplier.name,
        rate:'',ht,tax,ttc:tax===null?null:ht+tax});
    }
    lines.sort((a,b)=>a.date.localeCompare(b.date)||a.ref.localeCompare(b.ref,'fr'));
    const rates = vat.filter(rate=>byRate.has(rate)).map(rate=>byRate.get(rate));
    const billed = sum(rates,g=>g.billed), collected = sum(rates,g=>g.collected);
    const saleGap = saleLedger-salesDocuments, buyGap = buyLedger-purchases;
    if (saleGap) flag(accounts.vatSale,'Écart avec les pièces de vente. Contrôlez les opérations diverses et les pièces exclues.','Grand livre');
    if (buyGap) flag(accounts.vatBuy,'Écart avec les montants relevés sur les achats.','Grand livre');
    return {billed,collected,salesDocuments,purchases,purchaseCount,missing,saleLedger,buyLedger,saleGap,buyGap,
      rates,issues,lines,debitOption:regimes.has('debit')};
  }

  function csv(d,s) {
    const rows = [
      ['Du','Au','Type','Pièce','Date','Tiers','Règlement','Taux (%)','HT EUR','TVA EUR','TTC EUR',
        'Compte','Grand livre EUR','Écart EUR','Observation'],
    ];
    const add = (...values)=>rows.push([d.from,d.to,...values]);
    add('Simulation','','','','','','','','','','','','Simulation sur prestations simples. Contrôle ventes avec situations et avoirs hors pièces d’acompte. Ni déclaration ni calcul de TVA déductible. Écarts hors à-nouveaux.');
    for (const r of s.lines)
      add(labels[r.kind],r.ref,r.date,r.party,r.receipt,r.rate,r.ht,r.tax,r.ttc,'','','',r.tax===null?'TVA manquante':'');
    for (const g of s.rates) {
      add('Total facturé','','','','',g.rate,g.issued,g.billed,g.issued+g.billed,'','','','');
      add('Total encaissé','','','','',g.rate,g.received,g.collected,g.received+g.collected,'','','','');
    }
    add('Contrôle ventes','','','','','','',s.salesDocuments,'',d.accounts.vatSale,s.saleLedger,s.saleGap,'');
    add('Contrôle achats','','','','','','',s.purchaseCount===s.missing?null:s.purchases,'',d.accounts.vatBuy,
      s.buyLedger,s.missing?'':s.buyGap,s.missing?'TVA incomplète. Total des seuls montants renseignés.':'');
    for (const i of s.issues) add('À vérifier',i.ref,'','','','','','','','','','',i.kind+' · '+i.reason);
    return CabPack.csv(rows);
  }

  function mount(root,d,{account,download}) {
    const s = build(d, Sales.snapshot(), Sales.supply());
    const money = n=>'<span class="vcMoney">'+esc(monetary(n))+'</span>';
    const metric = (id,title,value,detail)=>'<div><span>'+title+'</span><strong id="'+id+'">'+value+
      '</strong><small>'+detail+'</small></div>';
    const table = (heads,rows)=>rows.length ? '<div class="hubScroll" tabindex="0"><table class="hubTable cabTable vcTable"><thead><tr>'+
      heads.map(h=>'<th scope="col">'+h+'</th>').join('')+'</tr></thead><tbody>'+
      rows.map(row=>'<tr>'+row.map((v,i)=>'<td data-label="'+heads[i]+'"><div>'+v+'</div></td>').join('')+'</tr>').join('')+
      '</tbody></table></div>' : '<p class="hubEmpty">Aucune ligne pour cette sélection.</p>';
    const link = (act,ref,name)=>btn(act,name,'','hubLink','data-key="'+esc(ref)+'"');
    const review = i=>i.kind==='Achats'?link('cabBuy',i.ref,i.ref):'<b>'+esc(i.ref)+'</b>';
    const compare = (name,code,source,ledger,delta,incomplete=false)=>[
      name, d.totals.some(g=>g.account===code)?
        '<button type="button" class="hubLink" data-vc-account="'+esc(code)+'">'+esc(code)+'</button>':esc(code),
      source,money(ledger),incomplete?'<span class="cabBadge missing">Incomplet</span>':money(delta)];
    const known = s.purchaseCount-s.missing;
    const taxed = s.missing && !known ? 'À relever' : money(s.purchases);
    root.innerHTML = '<div class="vcWrap"><div class="vcTop"><div><h3>Contrôle de TVA</h3>'+
      '<p class="hubNote">Prestations simples · du '+dateText(d.from)+' au '+dateText(d.to)+' · simulation sans déclaration</p></div>'+
      '<button class="btn" type="button" id="vcExport">'+icon('download')+'Exporter le contrôle CSV</button></div>'+
      '<section class="hubCard vcMetrics">'+metric('vcBilled','TVA des factures simples',money(s.billed),'Hypothèse débits · date de facture')+
      metric('vcCollected','TVA sur encaissements',money(s.collected),'Règlements ventilés par taux')+
      metric('vcPurchases','TVA sur achats',taxed,known+' / '+s.purchaseCount+' montants relevés')+'</section>'+
      (s.issues.length?'<details id="vcIssues" class="cabIssues"><summary>'+s.issues.length+
       ' point'+(s.issues.length>1?'s':'')+' à vérifier avant toute reprise</summary><ul>'+s.issues.map(i=>
         '<li>'+review(i)+' · '+esc(i.reason)+'</li>').join('')+'</ul></details>':'')+
      '<section class="hubCard vcPanel"><h4>Ventes par taux</h4>'+
      table(['Taux','HT facturé','TVA facturée','HT encaissé','TVA encaissée','Décalage TVA'],s.rates.map(g=>[
        esc(g.rate)+' %',money(g.issued),money(g.billed),money(g.received),money(g.collected),money(g.billed-g.collected)]))+
      '<p class="cabHint">Le décalage compare la facturation aux règlements de la période, y compris ceux de factures antérieures. '+
        'Confirmez les dates d’encaissement et le régime applicable.'+
        (s.debitOption?' Une option pour les débits figure sur au moins une fiche.':'')+'</p></section>'+
      '<section class="hubCard vcPanel"><h4>Rapprochement avec le grand livre</h4>'+
      table(['Origine','Compte','TVA sur pièces','Mouvement net','Écart'],[
        compare('Ventes nettes',d.accounts.vatSale,money(s.salesDocuments),s.saleLedger,s.saleGap),
        compare('Achats saisis',d.accounts.vatBuy,taxed,s.buyLedger,s.buyGap,!!s.missing)])+
      '<p class="cabHint">Les ventes nettes incluent situations et avoirs, hors pièces d’acompte. Écart = mouvement net hors à-nouveaux moins TVA sur pièces. '+
        'La TVA relevée sur les achats reste à examiner avec le cabinet avant toute déduction.</p></section>'+
      '<section class="hubCard vcPanel"><div class="vcTop"><h4>Détail des pièces</h4><div class="hubTools">'+
        '<input type="search" id="vcSearch" aria-label="Rechercher un tiers ou une pièce" placeholder="Pièce, tiers, règlement…">'+
        '<select id="vcFilter" aria-label="Nature des mouvements"><option value="">Tous les mouvements</option>'+
        Object.entries(labels).map(([v,n])=>'<option value="'+v+'">'+n+'</option>').join('')+'</select></div></div>'+
      '<div id="vcLines"></div><div class="vcTop vcPager"><span id="vcCount" role="status"></span>'+
      '<div class="hubTools"><button type="button" id="vcPrev" class="btn">Précédent</button>'+
      '<button type="button" id="vcNext" class="btn">Suivant</button></div></div></section>'+
      '<p class="hubNote">Le CSV reprend toute la période avec les références et les tiers, y compris les lignes filtrées. Aucun envoi automatique.</p></div>';
    const query = id=>root.querySelector('#'+id);
    query('vcExport').onclick=()=>download('Controle-TVA-'+d.from+'_'+d.to+'.csv',
      new Blob([csv(d,s)],{type:'text/csv;charset=utf-8'}));
    for (const b of root.querySelectorAll('[data-vc-account]')) b.onclick=()=>account(b.dataset.vcAccount);
    const fold = str=>str.normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase();
    let page = 0;
    const size = 25;
    function render() {
      const term=fold(query('vcSearch').value.trim()), kind=query('vcFilter').value;
      const rows=s.lines.filter(r=>(!kind||r.kind===kind)&&fold([r.ref,r.party,r.receipt].join(' ')).includes(term));
      const first=page*size;
      query('vcLines').innerHTML=table(['Date','Pièce et tiers','Nature','Taux','HT','TVA','TTC'],
        rows.slice(first,first+size).map(r=>[
          dateText(r.date),link(r.kind==='buy'?'cabBuy':'cabSale',r.ref,r.ref)+'<small>'+esc(r.party)+'</small>',
          labels[r.kind]+(r.receipt?'<small>'+esc(r.receipt)+'</small>':''),r.rate?esc(r.rate)+' %':'—',
          money(r.ht),r.tax===null?'<span class="cabBadge missing">À relever</span>':money(r.tax),money(r.ttc)]));
      query('vcCount').textContent=rows.length?(first+1)+' à '+Math.min(rows.length,first+size)+' sur '+rows.length:'0 ligne';
      query('vcPrev').disabled=!page;
      query('vcNext').disabled=first+size>=rows.length;
    }
    query('vcPrev').onclick=()=>{page--;render();};
    query('vcNext').onclick=()=>{page++;render();};
    query('vcFilter').onchange=query('vcSearch').oninput=()=>{page=0;render();};
    render();
  }
  return {build,csv,mount};
})();
