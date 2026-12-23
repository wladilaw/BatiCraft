'use strict';
// GL-003 · Soldes des écritures de travail du grand livre, en centimes.
// ANC, PCG au 1er janvier 2026, art. 112-2, 112-3 et 1141-1 à 3.
const Statements = (() => {
  const { check, sum, isDate } = SalesBook;
  const titles = {
    assets: 'Actif', liabilities: 'Passif', expenses: 'Charges', income: 'Produits',
    unknown: 'Comptes à classer',
  };
  const expected = {
    client: '4', vendor: '4', bank: '5', cash: '5', vatBuy: '4', vatSale: '4',
    material: '6', service: '6', sale: '7',
  };

  function heading(code, net) {
    // Conserver les comptes correcteurs dans la rubrique corrigée.
    if (/^(109|169|[23]|49|59)/.test(code)) return 'assets';
    if (code[0] === '1') return 'liabilities';
    if (/^[45]/.test(code)) return net >= 0n ? 'assets' : 'liabilities';
    if (code[0] === '6') return 'expenses';
    if (code[0] === '7') return 'income';
    return 'unknown';
  }

  function build(d) {
    check(isDate(d.from) && isDate(d.to) && d.from <= d.to, 'Période incorrecte.');
    const groups = new Map(), mismatches = new Set(), issues = [...d.issues];
    let opening = false;
    for (const [role, code] of Object.entries(d.accounts)) {
      if (Object.hasOwn(expected, role) && code[0] !== expected[role]) mismatches.add(code);
    }
    for (const r of d.rows) {
      check(isDate(r.date) && r.date >= d.from && r.date <= d.to, 'Ligne hors période.');
      check(typeof r.account === 'string' && /^\d+$/.test(r.account), 'Compte incorrect.');
      check(
        typeof r.debit === 'bigint' && typeof r.credit === 'bigint' &&
        ((r.debit > 0n && r.credit === 0n) || (r.credit > 0n && r.debit === 0n)),
        'Vérifiez les montants de la ligne.',
      );
      if (r.journal === 'AN') {
        check(r.date === d.from && /^[1-5]/.test(r.account),
          'Les à-nouveaux doivent ouvrir la période sur des comptes de bilan.');
        opening = d.opening !== false;
      }
      // Le code tiers d’une vente est aussi transmis aux lignes banque, TVA et produits.
      // Seuls les comptes auxiliaires sont ventilés par tiers, sans compensation entre eux.
      const auxiliary = /^4[01]/.test(r.account) ||
        r.account === d.accounts.client || r.account === d.accounts.vendor;
      const party = auxiliary ? r.party || '' : '';
      const key = JSON.stringify([r.account, party]);
      if (!groups.has(key)) {
        groups.set(key, {
          account: r.account, label: r.accountName || r.account, party,
          name: party ? r.name || '' : '', debit: 0n, credit: 0n,
        });
      }
      const g = groups.get(key);
      g.debit += r.debit;
      g.credit += r.credit;
    }
    const sections = { assets: [], liabilities: [], expenses: [], income: [], unknown: [] };
    const byAccount = [...groups.values()].sort((a,b) =>
      a.account.localeCompare(b.account) || a.party.localeCompare(b.party, 'fr'));
    const unclassified = new Set();
    for (const group of byAccount) {
      const net = group.debit - group.credit;
      const side = mismatches.has(group.account) ? 'unknown' : heading(group.account, net);
      if (side === 'unknown') unclassified.add(group.account);
      const amount = side === 'liabilities' || side === 'income' ? -net : net;
      sections[side].push({ ...group, amount });
    }
    for (const ref of unclassified) issues.push({
      ref, reason: mismatches.has(ref)
        ? 'Classe incompatible avec le paramétrage du cabinet. Compte écarté des totaux.'
        : 'Compte hors des classes 1 à 7. Compte écarté des totaux.',
    });
    const subtotal = k => sum(sections[k], g => g.amount);
    const income = subtotal('income'), expenses = subtotal('expenses');
    const result = income - expenses;
    const assets = subtotal('assets'), liabilities = subtotal('liabilities') + result;
    const gap = assets - liabilities;
    const difference = sum(byAccount, r => r.debit - r.credit);
    if (difference) issues.push({ ref: 'Journal', reason: 'Les débits et les crédits ne sont pas égaux.' });
    if (gap) issues.push({ ref: 'Bilan', reason: 'Le total de l’actif diffère du passif, résultat inclus.' });
    const openingNote = opening
      ? 'Les à-nouveaux saisis à l’ouverture sont inclus. Vérifiez leur exhaustivité.'
      : 'Aucun à-nouveau saisi à l’ouverture. Les soldes antérieurs ne sont pas repris.';
    const notice = openingNote + (sections.income.length && !sections.expenses.length
      ? ' Aucune charge comptabilisée. Les dépenses de chantier ne sont pas automatiquement reprises.'
      : '');
    return {
      sections, opening, notice, issues, gap, difference,
      assets, liabilities, income, expenses, result,
      balanced: !!d.rows.length && !gap && !difference && !unclassified.size,
    };
  }

  function csv(d) {
    const s = build(d);
    const lines = [['Du','Au','Document','Rubrique','Compte','Intitulé','Code tiers','Tiers',
      'Débit EUR','Crédit EUR','Montant EUR','Observation']];
    function add(report, part, amount, note = '', g = {}) {
      lines.push([d.from,d.to,report,part,g.account,g.label,g.party,g.name,g.debit,g.credit,amount,note]);
    }
    add('Simulation', 'Périmètre', null, s.notice);
    for (const [k, rows] of Object.entries(s.sections)) {
      const report = k === 'unknown' ? 'Contrôle' : ['income','expenses'].includes(k)
        ? 'Compte de résultat provisoire' : 'Bilan provisoire';
      for (const g of rows) add(report, titles[k], g.amount, k === 'unknown' ? 'Hors totaux' : '', g);
      if (k === 'liabilities') add(report, 'Résultat de la période', s.result);
      if (k !== 'unknown') add(report, 'Total ' + titles[k].toLowerCase(), s[k]);
    }
    add('Compte de résultat provisoire', 'Résultat de la période', s.result);
    add('Contrôle', 'Actif moins passif', s.gap);
    for (const x of s.issues) add('Contrôle', x.ref, null, x.reason);
    return CabPack.csv(lines);
  }

  function mount(root, d, { account, download }) {
    const s = build(d);
    const money = n => '<span class="stMoney">' + esc(monetary(n)) + '</span>';
    function detail(g) {
      const party = g.party ? '<small>' + esc([g.party, g.name].filter(Boolean).join(' · ')) + '</small>' : '';
      return '<div class="stLine"><div><button type="button" class="stAccount" data-account="' +
        esc(g.account) + '" aria-label="Ouvrir le compte ' + esc(g.account) + ' dans le grand livre">' +
        esc(g.account) + '</button> ' + esc(g.label) + party + '</div>' + money(g.amount) + '</div>';
    }
    function card(k) {
      const rows = s.sections[k];
      const active = rows.filter(r => r.amount !== 0n);
      const settled = rows.filter(r => !r.amount);
      const zeroes = settled.length ? '<details class="stZero"><summary>Soldes nuls (' +
        settled.length + ')</summary>' + settled.map(detail).join('') + '</details>' : '';
      const carried = k === 'liabilities'
        ? '<div class="stLine stCarry"><span>Résultat de la période</span>' + money(s.result) + '</div>' : '';
      return '<article class="hubCard stCard"><h4>' + titles[k] + '</h4>' +
        (rows.length || carried ? active.map(detail).join('') : '<p class="stEmpty">Aucune ligne</p>') +
        zeroes + carried + '<div class="stLine stTotal"><span>Total ' +
        titles[k].toLowerCase() + '</span>' + money(s[k]) + '</div></article>';
    }
    const warning = s.issues.length ? '<details class="stWarning"><summary>' + s.issues.length +
      ' point(s) à vérifier dans ce calcul</summary><ul>' + s.issues.map(x =>
        '<li><b>' + esc(x.ref) + '</b> · ' + esc(x.reason) + '</li>').join('') + '</ul></details>' : '';
    const unknown = s.sections.unknown.length ? '<article class="hubCard stCard"><h4>Hors totaux · comptes à classer</h4>' +
      s.sections.unknown.map(detail).join('') + '</article>' : '';
    const status = s.balanced ? 'Actif et passif égaux' : 'Classement à vérifier';
    root.innerHTML = '<div class="stReport"><div class="stTop"><div><h3>États provisoires</h3>' +
      '<p>Du ' + dateText(d.from) + ' au ' + dateText(d.to) +
      ' · Écritures disponibles uniquement</p></div>' +
      '<button class="btn" type="button" id="stExport">' + icon('download') + 'Exporter les états CSV</button></div>' +
      '<p class="stNote">' + s.notice +
      ' Les opérations omises et les écritures d’inventaire manquantes peuvent modifier les montants. Ces états ne constituent pas les comptes annuels.</p>' +
      warning + unknown + (d.rows.length ?
        '<div class="stTop"><h3>Compte de résultat</h3><span class="stResult" id="stResult">Résultat provisoire ' +
        money(s.result) + '</span></div><div class="stGrid" id="stProfit">' + card('expenses') + card('income') +
        '</div><div class="stTop"><h3>Bilan</h3><span class="stCheck' + (s.balanced ? '' : ' stAlert') +
        '" id="stGap">' + status + ' · Écart ' + money(s.gap) +
        '</span></div><div class="stGrid" id="stBalance">' + card('assets') + card('liabilities') +
        '</div><p>Ouvrez un numéro de compte pour retrouver ses mouvements dans le grand livre. Les soldes clients et fournisseurs sont séparés par tiers.</p>'
        : '<p class="hubCard hubEmpty">Aucune écriture disponible pour cette période.</p>') + '</div>';
    for (const b of root.querySelectorAll('.stAccount')) b.onclick = () => account(b.dataset.account);
    root.querySelector('#stExport').onclick = () => download(
      'BatiCraft-etats-provisoires-' + d.from + '-' + d.to + '.csv',
      new Blob([csv(d)], { type: 'text/csv;charset=utf-8' }),
    );
  }
  return { build, csv, mount };
})();
