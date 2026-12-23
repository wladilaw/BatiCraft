'use strict';
// FIN-005 · ANC, PCG 2026, art. 112-2 et 1211-12.
// Soldes avant affectation du résultat. La préparation ne modifie aucun journal.
const Carry = (() => {
  const {check, isDate, sum} = SalesBook;

  function data(d, plan) {
    return {
      journal:'AN', piece:plan.piece, pieceDate:plan.date,
      label:'Reprise des soldes du '+d.from+' au '+d.to+' avant affectation',
      lines:plan.lines.map(r=>({...r, debit:String(r.debit), credit:String(r.credit)})),
    };
  }

  function build(d) {
    const states=Statements.build(d);
    const problems=new Set(), balances=new Map(), names=new Map();
    const tomorrow=new Date(d.to+'T00:00:00Z');
    tomorrow.setUTCDate(tomorrow.getUTCDate()+1);
    const date=tomorrow.toISOString().split('T')[0];
    if (!isDate(date)) problems.add('La date d’ouverture dépasse la plage de dates prise en charge.');
    if (states.difference) problems.add('Le grand livre est déséquilibré. Vérifiez les écritures de la période.');
    for (const r of states.sections.unknown)
      problems.add('Compte '+r.account+' non classé. Vérifiez le plan du cabinet avant toute reprise.');

    for (const r of d.rows) {
      if (!/^[1-5]/.test(r.account)) continue;
      const label=names.get(r.account)||d.manual?.names?.get(r.account);
      if (label && label!==r.accountName)
        problems.add('Intitulés contradictoires pour le compte '+r.account+'.');
      names.set(r.account,r.accountName);
      // Les écritures automatiques de banque et de TVA mentionnent un tiers pour
      // information. Il ne faut pas créer un compte bancaire par client.
      const collective=/^4[01]/.test(r.account) || r.account===d.accounts.client || r.account===d.accounts.vendor;
      const auxiliary=collective || (r.account.startsWith('4') && ['OD','AN'].includes(r.journal));
      const party=auxiliary ? r.party||'' : '';
      const name=party ? r.name : '';
      if ((!party && (r.account===d.accounts.client || r.account===d.accounts.vendor || /^(401|411)/.test(r.account))) ||
          (party && !name))
        problems.add('Tiers incomplet pour le compte '+r.account+'.');
      const key=JSON.stringify([r.account,party]);
      if (!balances.has(key)) balances.set(key,{account:r.account,accountName:r.accountName,party,name,net:0n});
      const balance=balances.get(key);
      if (balance.name!==name)
        problems.add('Le tiers '+party+' a plusieurs noms sur le compte '+r.account+'.');
      balance.net+=r.debit-r.credit;
    }

    const lines=[];
    function append({account,accountName,party='',name='',net}) {
      if (net) lines.push({account,accountName,party,name,debit:net>0n?net:0n,credit:net<0n?-net:0n});
    }
    for (const balance of balances.values()) {
      // 1209 désigne les acomptes sur dividendes, distincts du bénéfice.
      if (balance.net && /^12(?!09)/.test(balance.account))
        problems.add('Solde existant au '+balance.account+'. Vérifiez le résultat antérieur ou une clôture déjà passée.');
      append(balance);
    }
    const result=states.result;
    if (result) {
      const account=result>0n?'120000':'129000';
      if (Object.values(d.accounts).includes(account))
        problems.add('Le compte de résultat '+account+' est déjà utilisé dans le paramétrage du cabinet.');
      const accountName=d.names?.get(account)||names.get(account)||
        (result>0n?'Résultat de l’exercice – bénéfice':'Résultat de l’exercice – perte');
      // Toujours une ligne distincte, y compris si un ancien résultat bloque la reprise.
      append({account,accountName,net:-result});
    }
    lines.sort((a,b)=>a.account.localeCompare(b.account)||a.party.localeCompare(b.party,'fr'));
    const debit=sum(lines,r=>r.debit), credit=sum(lines,r=>r.credit);
    if (debit!==credit) problems.add('La reprise est déséquilibrée. Aucune écriture d’ajustement automatique.');
    if (!lines.length) problems.add('Aucun solde à reprendre sur cette période.');
    if (lines.length>100) problems.add('Plus de 100 lignes. Exportez le CSV pour une reprise détaillée au cabinet.');
    const base='REPRISE-'+date;
    let piece=base;
    for (let i=2;d.manual?.pieces?.has('AN/'+piece);i++) piece=base+'-'+i;
    const plan={from:d.from,to:d.to,date:isDate(date)?date:'',piece,lines,debit,credit,result};
    if (!problems.size) {
      try { General.checkEntry(data(d,plan),date); }
      catch (error) { problems.add(error.message); }
    }
    return {...plan,issues:[...problems],canPost:!problems.size};
  }

  function entries(d, plan) {
    // Refuser une prévisualisation modifiée, même si les deux côtés s’équilibrent.
    const current=build(d);
    check(current.canPost,current.issues[0]);
    check(plan && plan.canPost && ['from','to','date','piece','debit','credit','result'].every(k=>plan[k]===current[k]) &&
      Array.isArray(plan.lines) && plan.lines.length===current.lines.length &&
      current.lines.every((r,i)=>Object.keys(r).every(k=>r[k]===plan.lines[i]?.[k])),
      'Le projet d’à-nouveaux a changé. Vérifiez la nouvelle proposition.');
    return [data(d,current)];
  }

  function csv(d, plan) {
    const rows=[['Du','Au','Ouverture','Document','Compte','Intitulé','Code tiers','Tiers','Débit EUR','Crédit EUR','Observation']];
    const add=(kind,r={},note='')=>rows.push([d.from,d.to,plan.date,kind,r.account,r.accountName,r.party,r.name,r.debit,r.credit,note]);
    for (const line of plan.lines) add('À-nouveau proposé',line);
    add('Total de travail',plan,'Simulation avant affectation du résultat. Aucune validation comptable.');
    for (const note of plan.issues) add('Reprise bloquée',{},note);
    for (const i of d.issues) add('Grand livre',{},[i.ref,i.reason].filter(Boolean).join(' · '));
    return CabPack.csv(rows);
  }
  return {build,entries,csv};
})();
