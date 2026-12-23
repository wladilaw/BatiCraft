'use strict';
// BIR-001 à 003. Les chiffres sont reconstruits à partir des pièces et des imputations.
// Les montants restent en centimes, seuls les rapports graphiques sont convertis en nombres.
const Hub = (() => {
  const { sum } = SalesBook;
  const monthOf = (date) => date.slice(0, 7);
  const iso = (n) => new Date(n).toISOString().slice(0, 10);
  const offset = (date, n) => iso(Date.parse(date) + n * 86400000);
  const shift = (date, n) => {
    const d = new Date(monthOf(date) + '-01');
    return iso(d.setUTCMonth(d.getUTCMonth() + n));
  };
  const display = (date, options) =>
    new Date(date).toLocaleDateString('fr-FR', { ...options, timeZone: 'UTC' });
  const monthText = (m) => display(m + '-01', { month: 'long', year: 'numeric' });
  const initials = (s) =>
    s
      .trim()
      .split(/\s+/)
      .slice(0, 2)
      .map((p) => Array.from(p)[0])
      .join('')
      .toLocaleUpperCase('fr');
  const getDoc = (ref) => docs.find((q) => q.ref === ref);
  function quote(q) {
    wasm.reset();
    let cost = 0n;
    for (const g of q.groups)
      for (const r of g.rows) {
        if (g.option || r.option) continue;
        if (
          !r.name.trim() ||
          wasm.add(
            scaled(r.q, 3),
            scaled(r.price, 2),
            scaled(r.disc, 2),
            scaled(France.tax(q, r), 2),
            0,
          ) < 0n
        )
          return null;
        const c = costOf(r);
        cost = c && cost != null ? cost + c[3] : null;
      }
    for (const x of q.deductions || [])
      if (wasm.deduct(BigInt(x.amount), scaled(x.rate, 2)) !== 0n) return null;
    const ht = wasm.total(0, 0),
      ttc = wasm.total(0, 2);
    return ht < 0n || ttc < 0n ? null : { ht, ttc, cost };
  }
  // Une situation porte le montant de la période. Les acomptes entrent dans la
  // trésorerie une seule fois, jamais dans le cumul de production facturée.
  function activity(book = Sales.snapshot(), today = day()) {
    const invoices = [],
      payments = [],
      dues = [];
    for (const inv of book.papers.values()) {
      if (inv.date > today || !['invoice', 'progress', 'credit'].includes(inv.kind)) continue;
      const sign = inv.kind === 'credit' ? -1n : 1n;
      invoices.push({
        ref: inv.ref,
        date: inv.date,
        q: inv.quote,
        ht: inv.ht * sign,
        ttc: inv.gross * sign,
        kind: inv.label,
      });
    }
    for (const receipt of book.receipts.values()) {
      if (
        (receipt.voided && receipt.cancelDate <= today) ||
        receipt.mode === 'Avoir' ||
        receipt.cashed > today
      )
        continue;
      for (const p of receipt.parts) {
        const inv = book.papers.get(p.invoice);
        payments.push({
          ref: receipt.ref,
          invoice: p.invoice,
          date: receipt.cashed,
          q: inv.quote,
          ttc: p.amount,
          kind: receipt.mode,
        });
      }
    }
    for (const d of book.dues.values()) {
      if (d.balance > 0n)
        dues.push({
          ...d,
          q: book.papers.get(d.invoice).quote,
          late: !d.pending && d.date < today,
        });
    }
    return { invoices, payments, dues };
  }
  const total = (a, k) => sum(a, (x) => x[k]);
  // Les pièces d’une nouvelle version comptent avec le devis d’origine et son chantier.
  function financial(ref, flows = activity(), root = Sales.snapshot()?.root || ((r) => r)) {
    const pick = (rows) => rows.filter((x) => root(x.q.ref) === ref);
    return {
      billed: total(pick(flows.invoices), 'ht'),
      paid: total(pick(flows.payments), 'ttc'),
      due: total(pick(flows.dues), 'balance'),
    };
  }
  function months(flows) {
    const series = new Map();
    const row = (key) => {
      if (!series.has(key))
        series.set(key, { key, invoices: [], payments: [], ht: 0n, billed: 0n, paid: 0n });
      return series.get(key);
    };
    for (const item of flows.invoices) {
      const m = row(monthOf(item.date));
      m.invoices.push(item);
      m.ht += item.ht;
      m.billed += item.ttc;
    }
    for (const item of flows.payments) {
      const m = row(monthOf(item.date));
      m.payments.push(item);
      m.paid += item.ttc;
    }
    return { series, row };
  }
  function example(today = day()) {
    const rows = [demo()],
      events = [],
      sites = [],
      slots = [];
    const examples = [
      ['Isolation des combles', 'Sarah Morel', 'Reims', 12400, 7300, 4850, 0, 45],
      ['Rénovation d’un appartement', 'Julien Leroy', 'Épernay', 18600, 13200, 10600, 1, 80],
      ['Extension en bois', 'Inès Fontaine', 'Tinqueux', 15800, 11600, 5110, 2, 68],
      ['Réfection de toiture', 'Louis Bernard', 'Bezannes', 21300, 16400, 10300, 3, 100],
      ['Aménagement de bureaux', 'Studio Orme', 'Reims', 13450, 8350, 7890, 4, 100],
      ['Façade sur cour', 'Claire Simon', 'Cormontreuil', 9200, 6210, 5810, 5, 100],
      ['Mise en peinture', 'Nina Petit', 'Reims', 5800, 3150, 3360, 1, 55],
      ['Terrasse et clôture', 'Marc Robin', 'Sillery', 8400, 5300, 5070, 5, 100],
      ['Salle de bains', 'Alice Roussel', 'Reims', 11750, 8600, 5470, 0, 65],
      ['Menuiseries extérieures', 'Emma Perrin', 'Reims', 9800, 7130, 6270, 3, 100],
    ];
    examples.forEach(([title, client, site, price, budget, cost, ago, pct], i) => {
      const date = ago ? offset(shift(today, -ago), 6 + i) : today;
      const ref = 'EX-D' + (101 + i),
        party = 'EX-C' + (101 + i),
        invoice = 'EX-F' + (101 + i);
      const q = {
        ...blank(),
        date: offset(date, -24),
        ref,
        title,
        client,
        site,
        business: 'Atelier Modèle',
        groups: [
          group('Travaux', [
            {
              ...line(),
              name: title,
              unit: 'forfait',
              price: String(price),
              supplies: String(budget - 1250),
              labour: '1100',
              fees: '150',
            },
          ]),
        ],
      };
      rows.push(q);
      const paid = (quote(q).ttc * BigInt(pct)) / 100n;
      events.push({
        op: 'invoice',
        ref: invoice,
        quote: ref,
        party,
        date,
        first: offset(date, 15),
        count: 1,
      });
      events.push({
        op: 'payment',
        mode: 'Virement',
        memo: 'Démo',
        date,
        cashed: date,
        ref: 'EX-R' + (101 + i),
        party,
        amount: String(paid),
        parts: [{ id: invoice + '#1', amount: String(paid) }],
      });
      sites.push({
        ref,
        budget: String(budget * 100),
        sold: String(price * 100),
        start: offset(date, -12),
        status: pct === 100 ? 'done' : 'active',
        expenses: [
          {
            date: offset(date, -3),
            label: 'Fournitures et prestations',
            qty: '1000',
            unit: 'lot',
            price: String(cost * 100),
          },
        ],
      });
    });
    const jobs = [
      [0, 0, '08:00', 'Pose de l’isolant', 'Léa Martin', 210],
      [1, 0, '10:30', 'Contrôle des finitions', 'Hugo Vidal', 90],
      [2, 0, '14:00', 'Montage de l’ossature', 'Noé Caron', 240],
      [8, 1, '09:00', 'Pose du carrelage', 'Léa Martin', 270],
      [6, 2, '08:30', 'Seconde couche', 'Hugo Vidal', 180],
      [1, -1, '08:00', 'Reprise des enduits', 'Hugo Vidal', 420],
      [0, -2, '09:00', 'Préparation des supports', 'Léa Martin', 420],
    ];
    jobs.forEach(([i, n, time, task, person, minutes], j) =>
      slots.push({
        id: 'EX-' + j,
        ref: sites[i].ref,
        date: offset(today, n),
        time,
        task,
        person,
        minutes,
        done: n < 0,
        rate: '3200',
      }),
    );
    return {
      format: 'BatiCraft/Dossier-8',
      docs: rows,
      events,
      sites,
      slots,
      purchases: [
        ...Supply.example(today),
        ...[101, 102, 103].map((id) => ({
          op: 'contact',
          ref: 'TI-' + id,
          source: 'EX-D' + id,
          date: today,
          billing: 'Bureau ' + id + ' · Reims',
          delivery: 'Chantier ' + id + ' · ' + examples[id - 101][2],
          rep: id === 102 ? 'Hugo Vidal' : 'Léa Martin',
          custom: id === 102 ? 'LOT-CENTRE' : 'LOT-EST',
        })),
      ],
    };
  }
  function company() {
    const business = Sales.snapshot()?.company || doc.business || 'Mon dossier';
    $('hubCompanyName').textContent = business;
    $('hubInitials').textContent = initials(business);
    $('hubCompany').title = business + ' · Gérer le dossier';
    if (typeof Workspaces !== 'undefined' && Workspaces.current !== Workspaces.main) {
      $('hubCompanyName').textContent = Workspaces.current + ' · ' + business;
      $('hubCompany').title = Workspaces.current + ' · ' + business + ' · Gérer le dossier';
    }
  }
  const keyAttr = (key) => 'data-key="' + esc(key) + '"';
  const link = (act, key, label, cls = 'hubLink') => btn(act, label, '', cls, keyAttr(key));
  const more = (act, label) =>
    '<button data-act="' + act + '" class="hubMore">' + label + icon('arrowLink') + '</button>';
  const content = (screen, title, html) => {
    closePanel();
    Sales.openArea(screen, title);
    $('sales').innerHTML = '<div class="hubWrap">' + html + '</div>';
    $('sales').focus({ preventScroll: true });
  };
  const heading = (title, desc, tools = '') =>
    '<div class="hubHeading"><div><h2>' +
    esc(title) +
    '</h2><p>' +
    esc(desc) +
    '</p></div><div class="hubTools">' +
    tools +
    '</div></div>';
  const empty = (text, action = 'new', label = 'Créer un devis') =>
    '<div class="hubEmpty"><p>' + text + '</p>' + btn(action, label, 'plus', 'btn') + '</div>';
  const table = (headers, rows) =>
    '<div class="hubScroll" tabindex="0" role="region" aria-label="Tableau détaillé"><table class="hubTable"><thead><tr>' +
    headers.map((h) => '<th scope="col">' + h + '</th>').join('') +
    '</tr></thead><tbody>' +
    rows.map((r) => '<tr>' + r.map((c) => '<td>' + c + '</td>').join('') + '</tr>').join('') +
    '</tbody></table></div>';
  const card = (title, body, tools = '', cls = '') =>
    '<section class="hubCard ' +
    cls +
    '"><div class="hubCardHead"><h3>' +
    title +
    '</h3>' +
    tools +
    '</div>' +
    body +
    '</section>';
  const metric = (act, pic, name, value, note, tone) =>
    '<button class="hubMetric hubCard ' +
    tone +
    '" data-act="' +
    act +
    '"><span><span class="hubGlyph">' +
    icon(pic) +
    '</span>' +
    name +
    icon('external') +
    '</span><strong>' +
    esc(value) +
    '</strong><small>' +
    esc(note) +
    '</small></button>';
  let period = 6;
  function chart(flow) {
    const { row } = months(flow);
    const vals = Array.from({ length: period }, (_, i) =>
      row(monthOf(shift(day(), i + 1 - period))),
    );
    const amounts = vals.flatMap((m) => [m.billed, m.paid]);
    const legend = '<div class="hubLegend"><span>Facturé TTC</span><span>Encaissé TTC</span></div>';
    if (!amounts.some(Boolean))
      return (
        legend +
        empty(
          'Aucun mouvement sur cette période. Ouvrez un devis pour simuler sa facturation.',
          'documents',
          'Voir les devis',
        )
      );
    const max = Math.max(...amounts.map((n) => Math.abs(Number(n)))) / 100;
    const power = 10 ** Math.floor(Math.log10(max / 4));
    const step =
      ([1, 1.5, 2, 2.5, 3, 4, 5, 6, 8, 10].find((n) => n * power * 4 >= max) || 10) * power;
    const neg = Math.ceil(Math.max(0, ...amounts.map((n) => -Number(n))) / (step * 100));
    const count = 4 + neg;
    const ticks = Array.from(
      { length: count + 1 },
      (_, i) =>
        '<div class="hubTick" style="bottom:' +
        (i * 100) / count +
        '%"><span>' +
        ((i - neg) * step).toLocaleString('fr-FR', {
          notation: 'compact',
          maximumFractionDigits: 4,
        }) +
        ' €</span></div>',
    ).join('');
    const bar = (n) =>
      '<span style="height:' +
      Math.abs(Number(n)) / (count * step) +
      '%;bottom:' +
      ((neg * 100) / count + Math.min(Number(n), 0) / (count * step)) +
      '%"></span>';
    return (
      legend +
      '<div class="hubPlot">' +
      ticks +
      '<div class="hubColumns">' +
      vals
        .map((m, i) => {
          const name =
            monthText(m.key) +
            ' · Facturé ' +
            monetary(m.billed) +
            ' · Encaissé ' +
            monetary(m.paid);
          const label = display(m.key + '-01', { month: 'short' }).replace('.', '');
          return (
            '<button class="hubBar" data-act="hubMonth" ' +
            keyAttr(m.key) +
            ' title="' +
            esc(name) +
            '" aria-label="' +
            esc(name) +
            '">' +
            bar(m.billed) +
            bar(m.paid) +
            '<b>' +
            label +
            '</b><span class="hubTip" aria-hidden="true">' +
            monthText(m.key) +
            '<br>Facturé ' +
            monetary(m.billed) +
            '<br>Encaissé ' +
            monetary(m.paid) +
            '</span></button>'
          );
        })
        .join('') +
      '</div></div>'
    );
  }
  const tag = (label, cls = '') => '<span class="hubTag ' + cls + '">' + esc(label) + '</span>';
  function agenda(slots) {
    const upcoming = slots
      .filter((s) => !s.done && s.date >= day())
      .sort((a, b) => (a.date + a.time).localeCompare(b.date + b.time));
    if (!upcoming.length)
      return empty(
        'Aucune intervention prévue.',
        Sales.ops().sites.some((s) => s.status === 'active') ? 'planNew' : 'siteNew',
        Sales.ops().sites.some((s) => s.status === 'active') ? 'Planifier' : 'Créer un chantier',
      );
    const next = upcoming[0].date;
    return (
      '<div class="hubAgenda"><div>' +
      icon('calendar') +
      esc(
        next === day()
          ? 'Aujourd’hui'
          : display(next, { weekday: 'long', day: 'numeric', month: 'long' }),
      ) +
      '</div>' +
      upcoming
        .filter((s) => s.date === next)
        .slice(0, 3)
        .map(
          (s, i) =>
            '<button data-act="planEdit" ' +
            keyAttr(s.id) +
            '><time>' +
            s.time +
            '</time><span><b>' +
            esc(s.task) +
            '</b><small>' +
            esc(s.person) +
            ' · ' +
            esc(getDoc(s.ref).site || s.ref) +
            '</small></span>' +
            icon('right') +
            '</button>',
        )
        .join('') +
      '</div>'
    );
  }
  function projects(sites, slots) {
    if (!sites.length)
      return empty(
        'Suivez le budget et les heures à partir d’un devis.',
        'siteNew',
        'Créer un chantier',
      );
    return (
      '<div class="hubProjects">' +
      sites
        .slice(0, 5)
        .map((site) => {
          const q = getDoc(site.ref),
            { budget, cost } = Sites.summary(site, slots);
          const pct = budget ? Number((cost * 100n) / budget) : 0;
          const warn = cost > budget;
          return (
            '<button data-act="siteOpen" ' +
            keyAttr(site.ref) +
            '><span><b>' +
            esc(q.title) +
            '</b><small>' +
            esc([q.client, q.site].filter(Boolean).join(' · ')) +
            '</small></span><span class="hubBudget' +
            (warn ? ' exceeded' : '') +
            '"><span>' +
            monetary(cost) +
            ' / ' +
            monetary(budget) +
            '</span><span class="hubTrack"><span style="width:' +
            (warn ? 100 : Math.min(100, pct)) +
            '%"></span></span></span>' +
            tag(warn ? 'Dépassé' : budget ? pct + ' %' : 'Sans budget', warn ? 'over' : '') +
            icon('right') +
            '</button>'
          );
        })
        .join('') +
      '</div>'
    );
  }
  function deadlines(dues) {
    const sorted = dues
      .filter((d) => !d.pending)
      .sort((a, b) => a.date.localeCompare(b.date))
      .slice(0, 5);
    if (!sorted.length) return '<p class="hubEmpty">Aucune échéance confirmée à régler.</p>';
    return (
      '<div class="hubDue">' +
      sorted
        .map(
          (d) =>
            '<button data-act="invoiceRow" ' +
            keyAttr(d.invoice) +
            '><span><b>' +
            esc(d.q.client) +
            '</b><small>' +
            esc(d.invoice) +
            ' · ' +
            dateText(d.date) +
            '</small></span><strong>' +
            monetary(d.balance) +
            '</strong>' +
            tag(d.late ? 'En retard' : 'À venir', d.late ? 'over' : 'soon') +
            '</button>',
        )
        .join('') +
      '</div>'
    );
  }
  function dashboard() {
    const data = activity(),
      { sites, slots } = Sales.ops(),
      active = sites.filter((s) => s.status === 'active');
    const late = data.dues.filter((d) => d.late);
    const metrics =
      metric(
        'analysis',
        'file',
        'Facturé HT',
        monetary(total(data.invoices, 'ht')),
        'À ce jour, net des avoirs',
        'green',
      ) +
      metric(
        'payments',
        'wallet',
        'Encaissé TTC',
        monetary(total(data.payments, 'ttc')),
        'Acomptes compris',
        'blue',
      ) +
      metric(
        'deadlines',
        'clock',
        'À encaisser TTC',
        monetary(total(data.dues, 'balance')),
        late.length ? monetary(total(late, 'balance')) + ' en retard' : 'Aucun retard confirmé',
        'amber',
      ) +
      metric(
        'sites',
        'helmet',
        'Chantiers en cours',
        String(active.length),
        sites.length - active.length + ' terminé' + (sites.length - active.length === 1 ? '' : 's'),
        'purple',
      );
    const range =
      '<select id="hubRange" aria-label="Période du graphique"><option value="6">6 derniers mois</option><option value="12" ' +
      (period === 12 ? 'selected' : '') +
      '>12 derniers mois</option></select>';
    content(
      'dashboard',
      'Tableau de bord',
      heading(
        'Vue d’ensemble',
        display(day(), { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' }),
        (active.length
          ? btn('planNew', 'Planifier', 'calendar', 'btn')
          : btn('siteNew', 'Créer un chantier', 'helmet', 'btn')) +
          btn(
            portfolio ? 'hubBlank' : 'new',
            portfolio ? 'Créer mon devis' : 'Nouveau devis',
            'plus',
            'btn primary',
          ),
      ) +
        '<div class="hubMetrics">' +
        metrics +
        '</div>' +
        (typeof Quotes === 'undefined' ? '' : Quotes.reminder()) +
        SupplyUI.dashboard() +
        '<div class="hubGrid">' +
        card(
          'Facturation et encaissements',
          '<div id="hubChart">' + chart(data) + '</div>',
          range,
          'hubGraph',
        ) +
        card('Planning', agenda(slots), more('planning', 'Voir tout')) +
        card(
          'Budgets des chantiers',
          projects(active, slots),
          more('sites', 'Tous les chantiers'),
        ) +
        card('Échéances clients', deadlines(data.dues), more('deadlines', 'Voir tout')) +
        '</div>' +
        '<section class="hubCard clShortcuts"><div><h3>Comptabilité</h3>' +
        '<small>Préparer les écritures et les contrôles du cabinet</small></div><div class="hubTools">' +
        btn('cabinet','Dossier cabinet','folder','btn')+btn('general','Grand livre','book','btn')+
        btn('clModule','Contrôle TVA','chart','btn','data-key="vat"')+
        btn('closing','Fin d’exercice','calendar','btn')+'</div></section>',
    );
    $('hubRange').onchange = (e) => {
      period = +e.target.value;
      $('hubChart').innerHTML = chart(data);
    };
  }
  function analysis(key = '') {
    const { series, row } = months(activity());
    if (key) {
      const m = row(key);
      const lines = (items, pay) =>
        items.length
          ? table(
              ['Date', 'Pièce', 'Client', 'Nature', pay ? 'Affectation' : 'HT', 'TTC'],
              items.map((x) => [
                dateText(x.date),
                link(pay ? 'receiptRow' : 'invoiceRow', x.ref, x.ref),
                esc(x.q.client),
                esc(x.kind),
                pay ? link('invoiceRow', x.invoice, x.invoice) : monetary(x.ht),
                monetary(x.ttc),
              ]),
            )
          : '<p class="hubEmpty">Aucun mouvement ce mois.</p>';
      content(
        'analysis',
        'Analyse des ventes',
        heading(
          'Détail de ' + monthText(key),
          'Les versements sont ventilés par facture.',
          btn('analysis', 'Tous les mois', 'chart', 'btn'),
        ) +
          card('Facturé · ' + monetary(m.billed) + ' TTC', lines(m.invoices, false)) +
          card('Encaissé · ' + monetary(m.paid) + ' TTC', lines(m.payments, true)),
      );
      return;
    }
    const rows = [...series.values()].sort((a, b) => b.key.localeCompare(a.key));
    const cols = (x) => [monetary(x.ht), monetary(x.billed), monetary(x.paid)];
    const all = { ht: total(rows, 'ht'), billed: total(rows, 'billed'), paid: total(rows, 'paid') };
    const values = rows.map((x) => [link('hubMonth', x.key, monthText(x.key)), ...cols(x)]);
    content(
      'analysis',
      'Analyse des ventes',
      heading(
        'Ventes par mois',
        'Ouvrez un mois pour retrouver les pièces et les encaissements associés.',
        btn('reports', 'TVA et chantiers', 'chart', 'btn') +
          btn('journals', 'Journaux d’essai', 'book', 'btn') +
          btn('dashboard', 'Tableau de bord', 'dashboard', 'btn'),
      ) +
        card(
          'Depuis la création du dossier',
          rows.length
            ? table(
                ['Période', 'Facturé HT', 'Facturé TTC', 'Encaissé TTC'],
                [...values, ['<b>Total</b>', ...cols(all)]],
              )
            : empty('Aucune facture enregistrée.', 'documents', 'Voir les devis'),
        ) +
        '<p class="hubNote">Le facturé reprend les factures directes et situations, diminuées des avoirs, jusqu’à aujourd’hui. Les acomptes sont comptés dans les encaissements, sans les ajouter aux ventes. Les règlements annulés, les imputations d’avoirs et les encaissements futurs sont exclus de la trésorerie. Le reste à régler correspond au solde du journal, y compris les retenues et les mouvements déjà saisis à date future.</p>',
    );
  }
  const normalized = (s) =>
    s
      .toLocaleLowerCase('fr')
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '');
  function customers() {
    const data = activity(),
      sites = new Set(Sales.ops().sites.map((s) => s.ref));
    const people = new Map();
    for (const q of docs) {
      if (!q.client.trim()) continue;
      const code = Sales.snapshot().chains.get(q.ref)?.party;
      // Sans compte tiers confirmé, ne jamais rapprocher deux homonymes sur le nom seul.
      const id = code ? 'account:' + code : 'quote:' + q.ref;
      if (!people.has(id)) people.set(id, { name: q.client, code, docs: [] });
      people.get(id).docs.push(q);
    }
    content(
      'customers',
      'Clients',
      heading(
        'Répertoire clients',
        'Les devis sans code tiers restent séparés pour éviter les homonymes.',
        btn('contacts', 'Fiches et courriers', 'users', 'btn') +
          btn('new', 'Nouveau devis', 'plus', 'btn primary'),
      ) +
        '<input type="search" id="hubCustomers" placeholder="Nom, lieu, devis ou code tiers" aria-label="Filtrer les clients"><div id="hubPeople"></div>',
    );
    const list = () => {
      const filter = normalized($('hubCustomers').value.trim());
      const shown = [...people.values()]
        .filter((c) =>
          normalized(
            [c.name, c.code, ...c.docs.flatMap((q) => [q.site, q.ref, q.title])].join(' '),
          ).includes(filter),
        )
        .sort((a, b) => a.name.localeCompare(b.name, 'fr'));
      $('hubPeople').innerHTML = shown.length
        ? card(
            'Clients · ' + shown.length,
            table(
              ['Client', 'Code tiers', 'Devis', 'Chantiers', 'Facturé HT', 'Solde TTC'],
              shown.map((c) => {
                const values = c.docs.map((q) => financial(q.ref, data));
                return [
                  '<b>' + esc(c.name) + '</b>',
                  esc(c.code || 'Non attribué'),
                  c.docs.map((q) => link('hubQuote', q.ref, q.ref)).join(' '),
                  c.docs
                    .filter((q) => sites.has(q.ref))
                    .map((q) => link('siteOpen', q.ref, q.title))
                    .join(' ') || '—',
                  monetary(total(values, 'billed')),
                  monetary(total(values, 'due')),
                ];
              }),
            ),
          )
        : '<p class="hubEmpty">Aucun client. Modifiez la recherche ou renseignez le client sur un devis.</p>';
    };
    $('hubCustomers').oninput = list;
    list();
  }
  function search() {
    const entries = [];
    const stock = Sales.supply();
    for (const c of stock.contacts.values()) {
      const q = getDoc(c.source);
      entries.push([
        'contacts',
        c.source,
        'Fiche client',
        q.client,
        c.custom,
        c.rep,
        c.billing,
        c.delivery,
      ]);
    }
    for (const o of stock.orders.values())
      entries.push(['buyOpen', o.ref, 'Commande', o.supplier.name, o.note, o.source]);
    for (const a of stock.items.values())
      entries.push(['itemEdit', a.code, 'Article', a.name, a.family, a.vendor]);
    for (const v of stock.vendors.values())
      entries.push(['vendorEdit', v.code, 'Fournisseur', v.name, v.email]);
    for (const s of Sales.ops().sites) {
      const q = getDoc(s.ref);
      entries.push(['siteOpen', s.ref, 'Chantier', q.title, q.client, q.site]);
    }
    for (const q of docs) entries.push(['hubQuote', q.ref, 'Devis', q.title, q.client, q.site]);
    for (const inv of Sales.snapshot().papers.values())
      entries.push([
        'invoiceRow',
        inv.ref,
        inv.label,
        inv.quote.title,
        inv.quote.client,
        inv.party,
      ]);
    for (const [view,title] of [['assets','Immobilisations et amortissements'],['vat','Contrôle de TVA'],
      ['stock','Inventaire annuel'],['cutoff','Charges constatées d’avance'],['carry','À-nouveaux'],
      ['review','Fin d’exercice et revue de clôture']])
      entries.push(['clModule',view,'Comptabilité',title,'']);
    entries.push(['general','','Comptabilité','Grand livre, lettrage et bilan','']);
    entries.push(['cabinet','','Comptabilité','Dossier cabinet et pièces','']);
    show(
      'Rechercher dans le dossier',
      '<input type="search" id="hubSearch" aria-label="Rechercher dans le dossier" placeholder="Client, chantier, lieu ou référence"><div id="hubMatches"></div>',
    );
    const update = () => {
      const query = normalized($('hubSearch').value.trim());
      const found = entries.filter((a) => normalized(a.slice(1).join(' ')).includes(query));
      $('hubMatches').innerHTML =
        '<p role="status">' +
        (found.length
          ? found.length > 40
            ? '40 premiers résultats sur ' + found.length
            : found.length + ' résultat' + (found.length === 1 ? '' : 's')
          : 'Aucun résultat. Essayez un autre nom ou numéro.') +
        '</p>' +
        found
          .slice(0, 40)
          .map(
            ([act, ref, kind, title, client]) =>
              '<button data-act="' +
              act +
              '" ' +
              keyAttr(ref) +
              '><b>' +
              esc(title) +
              '</b><small>' +
              esc([kind, ref, client].join(' · ')) +
              '</small></button>',
          )
          .join('');
    };
    $('hubSearch').oninput = update;
    update();
    $('hubSearch').focus();
  }
  let pending = null;
  function setup() {
    show(
      'Mon dossier local',
      '<p>Les données de la démonstration et vos essais temporaires seront écartés. Vous pouvez d’abord exporter la démo si vous voulez les conserver.</p><div class="hubSetup">' +
        btn('hubBlank', 'Créer mon premier devis', 'plus', 'btn primary') +
        btn('open', 'Importer un dossier ou un devis JSON', 'upload', 'btn') +
        btn('hubExample', 'Partir du seul devis exemple', 'file', 'btn') +
        btn('folders', 'Changer de dossier', 'folder', 'btn') +
        btn('backup', 'Exporter la démo', 'download', 'btn') +
        '</div><p>Le navigateur conserve les données en clair sur cet appareil. Utilisez des données fictives et sauvegardez le dossier avant de changer de fichier ou de navigateur.</p>',
    );
  }
  function singleDoc(q) {
    if (Sales.extended(q)) return { format: 'BatiCraft/Dossier-9', docs: [q], events: [], sites: [], slots: [], purchases: [] };
    const version = q.france?.contract?.process ? 6 : q.france?.contract ? 5 : q.france ? 4 : 2;
    return { format: 'BatiCraft/Dossier-' + version, docs: [q], events: [] };
  }
  function start(value, whole = false) {
    if (!portfolio) return;
    try {
      const first = whole ? value : singleDoc(value);
      Sales.init(first);
      if (
        localStorage.getItem(storageKey) !== null ||
        (storageKey === 'baticraft.dossier.2' && localStorage.getItem('baticraft.devis.1') !== null)
      ) {
        throw Error('Un dossier existe déjà. Rechargez la page pour le retrouver.');
      }
      const serialized = JSON.stringify(first);
      localStorage.setItem(storageKey, serialized);
      previousSave = serialized;
      privateTrial = portfolio = false;
      pending = null;
      $('tourNotice').hidden = true;
      $('openTrial').hidden = false;
      docs = Sales.load(first);
      if (typeof Workspaces !== 'undefined') Workspaces.refresh();
      useDoc(docs[0]);
      if (first.events.length || first.sites?.length || first.purchases?.length || first.markets?.length) dashboard();
    } catch (error) {
      const msg =
        error.name === 'Error'
          ? error.message
          : 'Stockage inaccessible. Libérez de l’espace ou changez de navigateur.';
      if ($('formError')) $('formError').textContent = msg;
      else {
        closePanel();
        tell(msg);
      }
    }
  }
  function restore(file, size) {
    pending = null;
    const input = Sales.unpack(file);
    const single = Object.hasOwn(input, 'doc');
    if (single) {
      if (
        size > 6000000 ||
        !valid(input.doc) ||
        input.format !== France.format(input.doc) ||
        ['sites', 'slots', 'ops', 'events', 'docs', 'purchases', 'markets'].some((k) =>
          Object.hasOwn(input, k),
        )
      )
        throw Error();
    } else if (!input.format || Array.isArray(input)) throw Error();
    const data = Sales.init(single ? singleDoc(input.doc) : input);
    const issues = data.log.filter((e) => Sales.receiptIssue(data.parsed, e)).length;
    pending = single ? singleDoc(input.doc) : input;
    show(
      'Ouvrir en local',
      '<p>Les données fictives de la démo seront écartées. Le navigateur enregistrera en clair ce dossier de ' +
        data.rows.length +
        ' devis, ' +
        data.parsed.papers.size +
        ' pièce(s) de vente, ' +
        (data.groups.length ? data.groups.length + ' marché(s) multi-devis, ' : '') +
        data.inventory.orders.size +
        ' commande(s) et ' +
        data.ops.sites.length +
        ' chantier(s).</p>' +
        (issues
          ? '<p class="error">' + issues + ' règlement(s) à vérifier avant toute utilisation.</p>'
          : ''),
      'hubRestore',
      'Importer le fichier',
    );
  }
  function handle(k, el) {
    const key = el?.dataset.key;
    if (el?.closest?.('#hubMatches')) closePanel();
    switch (k) {
      case 'new':
        if (!portfolio) return false;
        info('fresh');
        break;
      case 'dashboard':
        dashboard();
        break;
      case 'analysis':
        analysis();
        break;
      case 'hubMonth':
        analysis(key);
        break;
      case 'customers':
        customers();
        break;
      case 'hubFind':
        search();
        break;
      case 'hubCurrent':
        useDoc(doc);
        break;
      case 'hubQuote':
        useDoc(getDoc(key));
        break;
      case 'hubSite':
        Sites.handle(Sales.ops().sites.some((s) => s.ref === doc.ref) ? 'siteOpen' : 'siteNew', {
          dataset: { key: doc.ref },
        });
        break;
      case 'hubStorage':
        if (!portfolio) {
          show(
            'Mon dossier',
            '<p>' +
              esc(
                privateTrial
                  ? 'Essai en mémoire. Les modifications seront perdues à la fermeture de cet onglet.'
                  : 'Les données sont conservées en clair dans ce navigateur. Exportez votre dossier avant toute mise à jour.',
              ) +
              '</p><div class="hubSetup">' +
              (!privateTrial ? btn('folders', 'Changer de dossier', 'folder', 'btn') : '') +
              btn('backup', 'Exporter le dossier', 'download', 'btn') +
              btn('open', 'Importer un fichier JSON', 'upload', 'btn') +
              '</div>',
          );
          break;
        }
        setup();
        break;
      case 'hubStart':
        setup();
        break;
      case 'hubExample':
        start(demo());
        break;
      case 'hubBlank':
        info('fresh');
        break;
      case 'hubRestore':
        if (pending) start(pending, true);
        break;
      default:
        return false;
    }
    return true;
  }
  return {
    quote,
    financial,
    activity,
    months,
    handle,
    company,
    dashboard,
    example,
    start,
    restore,
  };
})();
