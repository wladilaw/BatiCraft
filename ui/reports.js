'use strict';
// Deux lectures du dossier. Les rapports n'ajoutent aucune pièce de vente.
// Seuls les rattachements explicites d'un devis à un chantier sont enregistrés.
const Reporting = (() => {
  const { check, sum, isDate, month } = SalesBook;
  const moneyTotal = (rows, key) =>
    rows.some((r) => r[key] == null) ? null : sum(rows, (r) => r[key]);
  const aggregate = (rows) => ({
    sold: moneyTotal(rows, 'sold'),
    estimate: moneyTotal(rows, 'estimate'),
    billed: moneyTotal(rows, 'billed'),
  });
  function operation(site, quotes, links, ledger, cost, valuation = Hub.quote) {
    const members = quotes.filter((q) => q.ref === site.ref || links.get(q.ref) === site.ref);
    const groups = new Map(),
      sales = new Map();
    for (const inv of ledger.papers.values()) {
      if (!['invoice', 'progress', 'credit'].includes(inv.kind)) continue;
      const ref = ledger.root ? ledger.root(inv.quote.ref) : inv.quote.ref;
      if (!sales.has(ref)) sales.set(ref, []);
      sales.get(ref).push(inv);
    }
    for (const q of members) {
      const code = ledger.chains.get(q.ref)?.party || '';
      // Un homonyme sans identité commerciale confirmée reste distinct.
      const id = code ? 'client:' + code : 'quote:' + q.ref;
      if (!groups.has(id)) groups.set(id, { client: q.client, code, lines: [] });
      const v = valuation(q);
      const papers = sales.get(q.ref) || [];
      const billed = sum(papers, (p) => (p.kind === 'credit' ? -p.ht : p.ht));
      const principal = q.ref === site.ref;
      groups.get(id).lines.push({
        q,
        principal,
        papers,
        billed,
        sold: principal ? BigInt(site.sold) : (v?.ht ?? null),
        estimate: principal ? BigInt(site.budget) : (v?.cost ?? null),
      });
    }
    const clients = [...groups.values()].map((g) => ({ ...g, ...aggregate(g.lines) }));
    return { clients, ...aggregate(clients), cost };
  }
  function candidates(site, quotes, sites, links, valuation = Hub.quote) {
    if (site.status !== 'active') return [];
    const main = quotes.find((q) => q.ref === site.ref);
    const reserved = new Set(sites.map((s) => s.ref));
    return quotes.filter(
      (q) =>
        !reserved.has(q.ref) &&
        !links.has(q.ref) &&
        q.client.trim() &&
        q.business.trim() === main.business.trim() &&
        valuation(q)?.ht > 0n,
    );
  }
  const totalTaxes = (rows) => ({
    ht: sum(rows, (t) => t.ht),
    vat: sum(rows, (t) => t.vat),
    ttc: sum(rows, (t) => t.ttc),
  });
  const exclusionLabels = {
    progress: 'Situation de travaux',
    credit: 'Avoir client',
    deposit: 'Facture d’acompte',
    reversal: 'Annulation d’acompte',
  };
  function exclusion(inv, payments) {
    if (inv.kind !== 'invoice') return exclusionLabels[inv.kind] || 'Pièce hors périmètre';
    if (inv.deposit) return 'Facture avec acompte';
    if (inv.credited) return 'Facture corrigée par avoir';
    if (inv.retained) return 'Retenue de garantie';
    if (inv.quote.france?.vat && inv.quote.france.vat !== 'normal')
      return 'Franchise ou autoliquidation';
    if (inv.quote.france?.nature && inv.quote.france.nature !== 'services')
      return 'Biens ou opération mixte';
    if (payments.some((x) => x.r.voided || x.r.mode === 'Avoir' || x.r.cashIssue))
      return 'Règlement annulé, imputation d’avoir ou encaissement à vérifier';
    return '';
  }
  function monthly(ledger, last) {
    check(typeof last === 'string' && isDate(last + '-01'), 'Choisissez un mois valide.');
    const first = month(last + '-01', -1).slice(0, 7);
    const periods = [first, last].map((key) => ({ key, debts: [], cash: [] }));
    const excluded = [];
    const lookup = new Map(periods.map((p) => [p.key, p]));
    const at = (date) => lookup.get(date.slice(0, 7));
    const allocations = new Map();
    for (const r of ledger.receipts.values()) {
      const grouped = new Map();
      for (const p of r.parts) grouped.set(p.invoice, (grouped.get(p.invoice) || 0n) + p.amount);
      for (const [ref, amount] of grouped) {
        if (!allocations.has(ref)) allocations.set(ref, []);
        allocations.get(ref).push({ r, amount });
      }
    }
    for (const inv of ledger.papers.values()) {
      const payments = allocations.get(inv.ref) || [];
      if (
        !at(inv.date) &&
        !payments.some((x) => at(x.r.cashed) || (x.r.cancelDate && at(x.r.cancelDate)))
      )
        continue;
      const reason = exclusion(inv, payments);
      if (reason) {
        excluded.push({ inv, reason });
        continue;
      }
      const issued = at(inv.date);
      if (issued)
        for (const tax of inv.taxes)
          issued.debts.push({ ...tax, invoice: inv.ref, date: inv.date, receipt: '' });
      // Conserver tous les versements antérieurs au mois sélectionné dans le
      // cumul pour que la dernière ventilation reprenne le reliquat de centimes.
      let from = 0n;
      payments.sort(
        (a, b) => a.r.cashed.localeCompare(b.r.cashed) || a.r.ref.localeCompare(b.r.ref, 'fr'),
      );
      for (const { r, amount } of payments) {
        const paid = at(r.cashed);
        const to = from + amount;
        check(to <= inv.gross, 'Encaissement supérieur au TTC de la facture.');
        if (paid)
          for (const tax of SalesBook.splitTaxes(wasm, inv.taxes, from, to)) {
            paid.cash.push({ ...tax, invoice: inv.ref, date: r.cashed, receipt: r.ref });
          }
        from = to;
      }
    }
    for (const p of periods) {
      p.debits = totalTaxes(p.debts);
      p.received = totalTaxes(p.cash);
    }
    return { periods, excluded };
  }
  const action = (act, label, key = '', pic = '', cls = 'btn') =>
    btn(act, label, pic, cls, 'data-key="' + esc(key) + '"');
  const link = (act, key) => action(act, key, key, '', 'hubLink');
  const card = (title, body, tools = '') =>
    '<section class="hubCard"><div class="hubCardHead"><h3>' +
    esc(title) +
    '</h3><div class="hubTools">' +
    tools +
    '</div></div>' +
    body +
    '</section>';
  const empty = (text) => '<p class="hubEmpty">' + esc(text) + '</p>';
  const option = (value, label, current) =>
    '<option value="' +
    esc(value) +
    '"' +
    (value === current ? ' selected' : '') +
    '>' +
    esc(label) +
    '</option>';
  const pair = (title, value) =>
    '<div><dt>' + esc(title) + '</dt><dd>' + monetary(value) + '</dd></div>';
  function table(title, heads, rows) {
    return (
      '<div class="hubScroll" role="region" aria-label="' +
      esc(title) +
      '" tabindex="0"><table class="hubTable"><thead><tr>' +
      heads.map((h) => '<th scope="col">' + esc(h) + '</th>').join('') +
      '</tr></thead><tbody>' +
      rows
        .map(
          (row) =>
            '<tr>' +
            row.map((v, i) => '<td data-label="' + esc(heads[i]) + '">' + v + '</td>').join('') +
            '</tr>',
        )
        .join('') +
      '</tbody></table></div>'
    );
  }
  function layout(tab, title, subtitle, body) {
    closePanel();
    Sales.openArea('analysis', 'États de gestion');
    $('sales').innerHTML =
      '<div class="hubWrap rpWrap"><div class="hubHeading"><div><h2>' +
      esc(title) +
      '</h2><p>' +
      esc(subtitle) +
      '</p></div>' +
      '<div class="hubTools">' +
      action('analysis', 'Analyse des ventes', '', 'chart') +
      (tab === 'tax'
        ? action('rpSites', 'Chantier multi-clients', '', 'helmet')
        : action('reports', 'TVA mensuelle', '', 'file')) +
      '</div></div>' +
      '<p id="rpError" role="alert" class="error"></p>' +
      body +
      '</div>';
    $('sales').focus({ preventScroll: true });
  }
  const monthLabel = (key) =>
    new Date(key + '-01').toLocaleDateString('fr-FR', {
      month: 'long',
      year: 'numeric',
      timeZone: 'UTC',
    });
  function tax() {
    layout(
      'tax',
      'TVA mensuelle',
      'Deux lectures des mêmes factures directes simples, sur les deux mois sélectionnés.',
      '<section class="hubCard rpControls"><label>Mois de fin inclus<input type="month" id="rpMonth" value="' +
        day().slice(0, 7) +
        '" placeholder="AAAA-MM"></label>' +
        '<p><b>Simulation de TVA sur les ventes.</b> La vue débits retient la date du document. La vue encaissements utilise la date d’encaissement saisie et répartit les paiements par taux. Achats et TVA déductible exclus. Ces hypothèses ne déterminent aucun régime fiscal et ne produisent aucune déclaration.</p></section>' +
        '<div id="rpMonthly"></div>',
    );
    $('rpMonth').onchange = refresh;
    refresh();
  }
  function refresh() {
    $('rpMonthly').innerHTML = '';
    $('rpError').textContent = '';
    try {
      const data = monthly(Sales.snapshot(), $('rpMonth').value);
      const rows = data.periods.map((p) => [
        esc(monthLabel(p.key)),
        monetary(p.debits.ht),
        monetary(p.debits.vat),
        monetary(p.received.ht),
        monetary(p.received.vat),
        monetary(p.received.vat - p.debits.vat),
      ]);
      const overview = table(
        'Comparaison mensuelle',
        ['Mois', 'HT facturé', 'TVA débits', 'HT encaissé', 'TVA encaissements', 'Écart de TVA'],
        rows,
      );
      const entries = data.periods.flatMap((p) =>
        [...p.debts, ...p.cash].map((t) => [
          dateText(t.date),
          link('invoiceRow', t.invoice),
          t.receipt ? esc(t.receipt) : 'Débits',
          esc(t.rate) + ' %',
          monetary(t.ht),
          monetary(t.vat),
          monetary(t.ttc),
        ]),
      );
      $('rpMonthly').innerHTML =
        card('Deux mois consécutifs · écart encaissements moins débits', overview) +
        card(
          'Détail par taux',
          entries.length
            ? table(
                'Mouvements simulés',
                ['Date', 'Facture', 'Règlement ou mode', 'Taux', 'HT', 'TVA', 'TTC'],
                entries,
              )
            : empty('Aucun mouvement éligible sur ces deux mois.'),
        ) +
        card(
          'Pièces exclues · ' + data.excluded.length,
          data.excluded.length
            ? table(
                'Exclusions',
                ['Pièce', 'Date', 'Motif'],
                data.excluded.map(({ inv, reason }) => [
                  link('invoiceRow', inv.ref),
                  dateText(inv.date),
                  esc(reason),
                ]),
              )
            : empty('Aucune pièce complexe détectée sur cette période.'),
        ) +
        '<p class="rpNote">Sont écartés les acomptes, situations, avoirs, retenues et les factures concernées par une correction ou un règlement annulé. Les profils signalant des biens, une opération mixte, une franchise ou une autoliquidation sont également exclus. Vérifiez séparément chaque pièce et les paramètres applicables.</p>';
    } catch (e) {
      $('rpError').textContent = e.message;
    }
  }

  function sites(ref) {
    const ops = Sales.ops(),
      supply = Sales.supply(),
      ledger = Sales.snapshot();
    if (!ops.sites.length) {
      layout(
        'sites',
        'Chantier multi-clients',
        'Ouvrez une fiche chantier pour y rattacher plusieurs devis.',
        card(
          'Aucun chantier',
          empty('Créez un premier chantier depuis son devis.'),
          action('sites', 'Voir les chantiers', '', 'helmet'),
        ),
      );
      return;
    }
    const selected = ref ? ops.sites.find((s) => s.ref === ref) : ops.sites[0];
    check(selected, 'Chantier introuvable.');
    const editable = selected.status === 'active';
    const { cost } = Sites.summary(selected, ops.slots);
    const group = operation(selected, docs, supply.parties, ledger, cost);
    const lookup = new Map(docs.map((q) => [q.ref, q]));
    const other = candidates(selected, docs, ops.sites, supply.parties);
    const selectors =
      '<section class="hubCard rpControls"><label>Chantier principal<select id="rpSite">' +
      ops.sites
        .map((s) => option(s.ref, s.ref + ' · ' + lookup.get(s.ref).title, selected.ref))
        .join('') +
      '</select></label>' +
      action('siteOpen', 'Voir le chantier', selected.ref, 'helmet') +
      '</section>';
    const attach = !editable
      ? '<p class="rpNote">Chantier terminé. Rouvrez-le depuis sa fiche pour modifier les devis rattachés ou leurs liens.</p>'
      : other.length
        ? '<section class="hubCard rpControls"><label>Devis sans chantier du même émetteur<select id="rpQuote">' +
          other.map((q) => option(q.ref, q.ref + ' · ' + q.client + ' · ' + q.title)).join('') +
          '</select></label>' +
          action('rpLink', 'Rattacher au chantier', '', 'plus', 'btn primary') +
          '</section>'
        : '<p class="rpNote">Aucun autre devis disponible du même émetteur. Chaque devis ne peut appartenir qu’à une seule opération.</p>';
    const cards = group.clients
      .map((c) => {
        const details = c.lines.map((r) => [
          link('hubQuote', r.q.ref) + '<small>' + esc(r.q.title) + '</small>',
          monetary(r.sold),
          monetary(r.estimate),
          monetary(r.billed),
          r.papers.map((p) => link('invoiceRow', p.ref)).join(' ') || '—',
          r.principal
            ? 'Principal'
            : editable
              ? action('rpUnlink', 'Détacher', r.q.ref, '', 'hubLink')
              : 'Rattaché',
        ]);
        return card(
          c.client + (c.code ? ' · ' + c.code : ' · sans code tiers'),
          table(
            c.client,
            ['Devis', 'Vendu HT', 'Coût prévu', 'Facturé HT', 'Pièces', 'Lien'],
            details,
          ) +
            '<dl class="rpNumbers">' +
            pair('Vendu HT', c.sold) +
            pair('Coût prévu HT', c.estimate) +
            pair('Facturé HT', c.billed) +
            '</dl>',
        );
      })
      .join('');
    layout(
      'sites',
      'Chantier multi-clients',
      'Additionnez les devis d’une même opération en gardant leurs factures et leurs clients distincts.',
      selectors +
        card(
          'Cumul du chantier · ' + selected.ref,
          '<dl class="rpNumbers" id="rpTotals">' +
            pair('Vendu HT', group.sold) +
            pair('Coût prévu HT', group.estimate) +
            pair('Facturé HT', group.billed) +
            pair('Coût constaté HT', group.cost) +
            '</dl>',
        ) +
        '<p class="rpNote">Le vendu additionne les devis liés, hors options. Le facturé inclut les situations et retranche les avoirs, hors acomptes. Le coût prévu reprend le budget principal et les coûts chiffrés des devis rattachés. Le coût constaté est commun au chantier, compté une seule fois sans répartition artificielle. Un tiret indique une valeur incomplète.</p>' +
        attach +
        '<div id="rpClients">' +
        cards +
        '</div>',
    );
    $('rpSite').onchange = () => sites($('rpSite').value);
  }
  function change(source, attach) {
    const site = $('rpSite').value;
    check(
      Sales.ops().sites.some((s) => s.ref === site && s.status === 'active'),
      'Rouvrez le chantier pour modifier ses rattachements.',
    );
    if (!attach) check(Sales.supply().parties.get(source) === site, 'Rattachement introuvable.');
    Sales.postSupply({
      op: 'siteLink',
      ref: Supply.next('LIEN'),
      source,
      site: attach ? site : '',
      date: day(),
    });
    sites(site);
    tell(
      attach
        ? 'Devis rattaché. Les pièces de vente restent indépendantes.'
        : 'Devis détaché du chantier.',
    );
  }
  function handle(k, el) {
    const key = el?.dataset.key;
    try {
      switch (k) {
        case 'reports':
          if (key) sites(key);
          else tax();
          break;
        case 'rpSites':
          sites('');
          break;
        case 'rpLink':
          change($('rpQuote').value, true);
          break;
        case 'rpUnlink':
          change(key, false);
          break;
        default:
          return false;
      }
    } catch (e) {
      if ($('rpError')) $('rpError').textContent = e.message;
      else tell(e.message);
    }
    return true;
  }
  return { handle, operation, candidates, monthly };
})();
