'use strict';
// ACH / AVA / STK. Un journal distinct des ventes évite de compter les BL une seconde fois
// lors d'une facture. Aucune valeur de stock ou dette dérivée n'est acceptée à l'import.
const Supply = (() => {
  const { check, isDate, sum } = SalesBook;
  const max = 9007199254740991n;
  function math(op, a, b, c = 0n) {
    const args = [a, b, c].map(BigInt);
    check(
      args.every((n) => n >= 0n && n <= max),
      'Quantité ou montant hors limites.',
    );
    const v = wasm.stock_math(op, ...args);
    check(v >= 0n, 'Vérifiez les unités, les prix et les quantités. Calcul impossible.');
    return v;
  }
  const line = (q, p) => math(0, q, p),
    byAmount = (a, p) => math(1, a, p),
    packs = (q, p) => math(2, q, p);
  function fixed(value, n) {
    let a = BigInt(value);
    const s = String(a < 0n ? -a : a).padStart(n + 1, '0');
    const tail = n === 3 ? s.slice(-n).replace(/0+$/, '') : s.slice(-n);
    return (a < 0n ? '-' : '') + s.slice(0, -n) + (tail ? ',' + tail : '');
  }
  const qty = (n) => fixed(n, 3),
    eur = (n) => fixed(n, 2);
  function next(prefix, reserved = []) {
    const used = new Set([...Sales.supply().log.map((x) => x.ref), ...reserved]);
    const base = prefix.endsWith('-') ? prefix : prefix + '-';
    for (let i = 1; ; i++) {
      const ref = base + String(i).padStart(3, '0');
      if (!used.has(ref)) return ref;
    }
  }
  const code = (s) => typeof s === 'string' && /^[A-Z0-9][A-Z0-9._-]{0,31}$/.test(s);
  const label = (s, n = 140, min = 0) =>
    typeof s === 'string' &&
    s === s.trim() &&
    s.length >= min &&
    s.length <= n &&
    !/[\x00-\x1f\x7f]/.test(s);
  const textNum = (s, zero = false) => {
    check(
      typeof s === 'string' &&
        /^(0|[1-9]\d{0,15})$/.test(s) &&
        BigInt(s) <= max &&
        (zero || s !== '0'),
      zero
        ? 'Valeur positive ou nulle requise.'
        : 'Saisissez une quantité ou un montant strictement positif.',
    );
    return BigInt(s);
  };
  const shape = (obj, fields) => {
    const keys = fields.split(' ');
    check(
      obj &&
        typeof obj === 'object' &&
        !Array.isArray(obj) &&
        Object.keys(obj).length === keys.length &&
        keys.every((k) => Object.hasOwn(obj, k)),
      'Opération incomplète ou champ inattendu dans les achats.',
    );
  };
  const types = {
    clientTouch: 'data',
    preDeposit: 'data',
    dropDeposit: 'data',
    assetNew: 'data',
    assetRetire: 'data',
    clCount: 'data',
    clReview: 'data',
    clFinish: 'data',
    clReopen: 'data',
    glEntry: 'data',
    glReverse: 'data',
    glMatch: 'data',
    glUnmatch: 'data',
    cabProfile: 'name email folder accounts',
    cabReview: 'side source state memo tax file',
    cabPayment: 'source gross piece pieceDate',
    siteLink: 'source site',
    approval: 'source code method proof snapshot',
    field: 'source task content photo audience',
    filing: 'invoice state reason commitment billing delivery',
    service: 'data',
    delivery: 'data',
    progressStudy: 'data',
    contact: 'source billing delivery rep custom',
    vendor: 'code name email kind discount channel',
    item: 'code name unit pack packName price vendor target family tax kind',
    target: 'code site qty',
    order: 'vendor source note lines',
    revise: 'order note lines',
    receive: 'order document lines',
    return: 'order document lines',
    bill: 'order document due amount',
    pay: 'bill amount note',
    in: 'code site qty price note',
    out: 'code site qty note',
    count: 'code site qty note',
    transfer: 'code site to qty note',
    consume: 'code site to qty note',
    freight: 'site amount note',
    void: 'source note',
  };
  const reversible = ['in', 'out', 'count', 'transfer', 'consume', 'freight'];
  const key = (...p) => JSON.stringify(p);
  function replay(log, sites, rows, existing = log.length, ledger, slots = [], restoring = false) {
    check(
      Array.isArray(log) && log.length <= 50000,
      'Journal des achats incorrect ou trop volumineux.',
    );
    const refs = new Map(),
      voided = new Set(),
      places = new Map(sites.map((s) => [s.ref, s.status])),
      quotes = new Set(rows.map((q) => q.ref));
    const vendors = new Map(),
      items = new Map(),
      orders = new Map(),
      bills = new Map(),
      moves = [],
      levels = new Map(),
      costs = new Map(),
      documents = new Set(),
      parties = new Map(),
      fieldNotes = [],
      appointments = new Map(slots.map((s) => [s.id, s.ref])),
      approvals = new Map(),
      touches = new Map(),
      quoteByRef = new Map(rows.map(q => [q.ref, q])),
      filings = [],
      filingState = new Map(),
      deliveries = typeof Fulfilment === 'undefined' ? null : Fulfilment.create(),
      progress = typeof Progress === 'undefined' ? null : Progress.create(),
      maintenance = typeof Service === 'undefined' ? null : Service.create(),
      contacts = new Map(),
      assets = typeof Assets === 'undefined' ? null : Assets.create(),
      closing = typeof Closing === 'undefined' ? null : Closing.create(),
      accounting = typeof General === 'undefined' ? null : General.create(),
      matching = typeof Matching === 'undefined' ? null : Matching.create(),
      cabinet = { profile: null, reviews: new Map(), payments: new Map() },
      // Index de rejeu uniquement. Une attestation ne peut viser un paiement à venir.
      paid = { byRef: new Map(), totals: new Map(), orders },
      sources = new Set();
    function location(site, idx, required = false) {
      check(
        (site === '' && !required) || places.has(site),
        'Choisissez un chantier existant ou le dépôt.',
      );
      if (idx >= existing && site)
        check(
          places.get(site) === 'active',
          'Rouvrez le chantier avant d’y enregistrer une modification.',
        );
    }
    for (const [i, e] of log.entries()) {
      check(typeof e?.op === 'string' && Object.hasOwn(types, e.op), 'Nature d’achat inconnue.');
      shape(e, 'op ref date ' + types[e.op]);
      check(code(e.ref) && !refs.has(e.ref), 'Référence du journal en double ou invalide.');
      check(isDate(e.date), 'Vérifiez la date de l’opération.');
      if ('note' in e)
        check(
          label(e.note, 140, e.op === 'void' ? 1 : 0),
          'Renseignez un motif de 140 caractères au maximum.',
        );
      if (e.op === 'void') {
        const prev = refs.get(e.source);
        check(
          prev && reversible.includes(prev.op) && !voided.has(prev.ref) && e.date >= prev.date,
          'Mouvement non annulable, déjà annulé ou date trop ancienne.',
        );
        location(prev.site, i);
        if (prev.to) location(prev.to, i);
        voided.add(prev.ref);
      }
      refs.set(e.ref, e);
    }
    const balance = (code, site = '') => {
      const x = levels.get(key(code, site)) || { qty: 0n, value: 0n, avg: 0n, onOrder: 0n };
      return { ...x, target: site ? (x.target ?? 0n) : BigInt(items.get(code)?.target || 0) };
    };
    const cost = (code, site = '') =>
      balance(code, site).avg || balance(code, '').avg || BigInt(items.get(code)?.price || 0);
    const recommend = (code, site = '') => {
      const b = balance(code, site);
      return math(3, b.target, b.qty, b.onOrder);
    };
    function post(e, site, code, delta, incoming = 0n, to = '') {
      const b = balance(code, site);
      check(delta !== 0n, 'Aucun écart à enregistrer.');
      check(
        delta >= -b.qty,
        'Stock insuffisant pour ' +
          code +
          '. Disponible sur cette destination : ' +
          qty(b.qty) +
          '.',
      );
      const value =
        e.op === 'return'
          ? wasm.stock_return(b.qty, b.value, -delta, incoming)
          : wasm.stock_change(b.qty, b.value, delta, incoming);
      check(value >= 0n, 'Dépassement du stock ou de sa valeur. Corrigez la quantité ou le prix.');
      const amount = delta > 0n ? incoming : b.value - value;
      b.qty += delta;
      b.value = value;
      b.avg = b.qty ? math(4, b.qty, value) : 0n;
      levels.set(key(code, site), b);
      moves.push({
        op: e.op,
        ref: e.ref,
        date: e.date,
        code,
        site,
        delta,
        amount,
        variance: e.op === 'return' ? incoming - amount : 0n,
        after: b.qty,
        note: e.note || e.document || '',
        order: e.order || '',
        to,
      });
      return amount;
    }
    function charge(e, site, amount, note, code = '', qty = 0n) {
      if (!site) return;
      if (!costs.has(site)) costs.set(site, []);
      costs.get(site).push({
        op: e.op,
        ref: e.ref,
        date: e.date,
        amount,
        note,
        code,
        qty,
        order: e.order || '',
      });
    }
    const vendorFor = (v) => {
      const x = vendors.get(v);
      check(x, 'Fournisseur inconnu. Créez sa fiche avant de continuer.');
      return x;
    };
    const product = (c, service = false) => {
      const a = items.get(c);
      check(
        a && a.kind === (service ? 'service' : 'material'),
        service
          ? 'Choisissez une prestation de sous-traitance.'
          : 'Choisissez un article de stock existant.',
      );
      return a;
    };
    const before = (o, e) =>
      check(o && e.date >= o.date, 'Pièce d’origine absente ou date antérieure à cette pièce.');
    const splitList = (a) =>
      check(
        Array.isArray(a) && a.length > 0 && a.length <= 1500,
        'Ajoutez entre 1 et 1 500 lignes.',
      );
    function unique(e, vendor) {
      check(
        label(e.document, 140, e.op === 'bill' ? 1 : 0),
        'Vérifiez la référence du document fournisseur.',
      );
      if (!e.document) return;
      const id = key(e.op, vendor, e.document.toLocaleUpperCase('fr'));
      check(!documents.has(id), 'Cette référence de document existe déjà chez ce fournisseur.');
      documents.add(id);
    }
    const supplierDeliveries = new Map();
    for (const [i, e] of log.entries()) {
      if (e.op === 'void') continue;
      if (e.op === 'clientTouch') {
        check(typeof FollowUp !== 'undefined', 'Suivi commercial indisponible.');
        FollowUp.apply(touches, e, quoteByRef, ledger);
        continue;
      }
      if (e.op === 'preDeposit' || e.op === 'dropDeposit') {
        check(typeof Advances !== 'undefined', 'Préparations d’acompte indisponibles.');
        continue; // Le rapprochement avec les reçus intervient une fois le journal relu.
      }
      if (e.op === 'assetNew' || e.op === 'assetRetire') {
        check(assets && accounting, 'Registre des immobilisations indisponible.');
        Assets.apply(assets, e, accounting);
        continue;
      }
      if (['clReview','clFinish','clReopen','clCount'].includes(e.op)) {
        check(closing, 'Suivi de clôture indisponible.');
        if (e.op === 'clCount') {
          check(items.has(e.data?.code) && (e.data.site === 'Dépôt' || places.has(e.data.site)),
            'Article ou emplacement du comptage introuvable.');
        }
        Closing.apply(closing, e);
        continue;
      }
      if (e.op === 'glEntry' || e.op === 'glReverse') {
        check(accounting, 'Module de comptabilité générale indisponible.');
        General.apply(accounting, e);
        if (assets && e.op === 'glEntry') Assets.checkPosting(assets, accounting, e);
        continue;
      }
      if (e.op === 'glMatch' || e.op === 'glUnmatch') {
        check(matching, 'Module de lettrage indisponible.');
        Matching.apply(matching, e);
        continue;
      }
      if (e.op === 'cabReview' || e.op === 'cabProfile' || e.op === 'cabPayment') {
        check(typeof Practice !== 'undefined', 'Module comptable absent.');
        Practice.apply(cabinet, e, ledger, bills, paid);
        continue;
      }
      if (e.op === 'delivery') {
        check(deliveries, 'Module de livraison indisponible.');
        Fulfilment.apply(deliveries, e, rows, ledger, i >= existing && !restoring);
        continue;
      }
      if (e.op === 'progressStudy') {
        check(progress, 'Module de situations indisponible.');
        Progress.apply(progress, e, rows, ledger);
        continue;
      }
      if (e.op === 'service') {
        check(maintenance, 'Module de maintenance indisponible.');
        Service.apply(maintenance, e, rows);
        continue;
      }
      if (e.op === 'field') {
        location(e.source, i, true);
        check(
          appointments.get(e.task) === e.source &&
            label(e.content, 140, 1) &&
            ['team', 'office'].includes(e.audience) &&
            (e.photo === '' ||
              (typeof e.photo === 'string' &&
                e.photo.length <= 165000 &&
                /^data:image\/png;base64,iVBORw0KGgo[A-Za-z0-9+/]+={0,2}$/.test(e.photo))),
          'Vérifiez la tâche, la note et le fichier PNG.',
        );
        fieldNotes.push(e);
        continue;
      }
      if (e.op === 'siteLink') {
        check(
          typeof e.site === 'string' && quotes.has(e.source) && e.source !== e.site,
          'Vérifiez le devis à rattacher au chantier.',
        );
        if (e.site) {
          location(e.site, i, true);
          check(!parties.has(e.source), 'Devis déjà rattaché.');
          const q = rows.find((q) => q.ref === e.source),
            target = rows.find((q) => q.ref === e.site);
          check(
            target && q.business.trim() === target.business.trim() && q.client.trim(),
            'Le devis et le chantier doivent avoir le même émetteur et un client renseigné.',
          );
          parties.set(e.source, e.site);
          sources.add(e.source);
        } else {
          // Un détachement porte sur le chantier actuellement lié, même si
          // la destination enregistrée dans le nouvel événement est vide.
          const previous = parties.get(e.source);
          check(previous, 'Ce devis est déjà indépendant.');
          location(previous, i, true);
          parties.delete(e.source);
        }
        continue;
      }
      if (e.op === 'approval') {
        const q = rows.find((q) => q.ref === e.source);
        check(
          q &&
            q.client.trim() &&
            q.business.trim() &&
            !approvals.has(e.source) &&
            typeof e.code === 'string' &&
            /^[1-9][0-9]?$/.test(e.code) &&
            ['email', 'online'].includes(e.method) &&
            label(e.proof, 220, 1) &&
            e.date >= q.date &&
            (!q.france?.contract?.signed || e.date === q.france.contract.signed) &&
            JSON.stringify(e.snapshot) === JSON.stringify(q),
          'Accord invalide. Vérifiez le code, la date, la référence de preuve et la version du devis.',
        );
        approvals.set(e.source, e);
        sources.add(e.source);
        continue;
      }
      if (e.op === 'filing') {
        const inv = ledger?.papers.get(e.invoice);
        const first = filingState.get(e.invoice);
        check(
          inv &&
            ['invoice', 'progress'].includes(inv.kind) &&
            inv.date <= e.date &&
            [e.reason, e.commitment, e.billing, e.delivery].every((x) => label(x)) &&
            e.billing,
          'Vérifiez la pièce de vente, sa date et les coordonnées de facturation.',
        );
        if (e.state === 'filed') {
          const c =
            contacts.get(inv.quote.ref) || contacts.get(ledger.root?.(inv.quote.ref));
          check(
            !first && !e.reason && c && c.billing === e.billing && c.delivery === e.delivery,
            'Dépôt déjà simulé ou adresses différentes de la fiche du devis.',
          );
        } else {
          check(
            e.state === 'rejected' &&
              first?.state === 'filed' &&
              first.date <= e.date &&
              e.reason &&
              first.billing === e.billing &&
              first.delivery === e.delivery &&
              first.commitment === e.commitment,
            'Le rejet nécessite un dépôt simulé, ses adresses et un motif.',
          );
        }
        filingState.set(e.invoice, e);
        filings.push(e);
        continue;
      }
      if (e.op === 'contact') {
        check(
          quotes.has(e.source) && [e.billing, e.delivery, e.rep, e.custom].every((x) => label(x)),
          'Vérifiez le devis, les adresses et la référence de la fiche client.',
        );
        contacts.set(e.source, e);
        sources.add(e.source);
        continue;
      }
      if (e.op === 'vendor') {
        check(
          code(e.code) &&
            label(e.name, 120, 1) &&
            label(e.email) &&
            ['supplier', 'subcontractor'].includes(e.kind) &&
            ['manual', 'edi'].includes(e.channel) &&
            textNum(e.discount, true) < 10000n,
          'Vérifiez le fournisseur, le canal et la remise.',
        );
        check(
          !vendors.has(e.code) || vendors.get(e.code).kind === e.kind,
          'La nature du fournisseur doit rester inchangée.',
        );
        vendors.set(e.code, e);
        continue;
      }
      if (e.op === 'item') {
        const prev = items.get(e.code);
        check(
          code(e.code) &&
            label(e.name, 120, 1) &&
            units.includes(e.unit) &&
            label(e.packName, 24, 1) &&
            label(e.family, 80) &&
            vat.includes(e.tax) &&
            ['material', 'service'].includes(e.kind),
          'Vérifiez la référence, la famille, l’unité et la TVA de l’article.',
        );
        check(
          !prev || (prev.unit === e.unit && prev.kind === e.kind),
          'Unité et nature de la référence déjà fixées.',
        );
        if (e.vendor !== '')
          check(
            vendorFor(e.vendor).kind === (e.kind === 'service' ? 'subcontractor' : 'supplier'),
            'La nature du fournisseur ne correspond pas à l’article.',
          );
        textNum(e.price);
        textNum(e.pack);
        textNum(e.target, true);
        check(
          e.kind !== 'service' || (e.pack === '1000' && e.target === '0'),
          'Une prestation se saisit à l’unité et sans stock.',
        );
        line(e.pack, e.price);
        items.set(e.code, e);
        continue;
      }
      if (e.op === 'order' || e.op === 'revise') {
        const revision = e.op === 'revise',
          prev = revision ? orders.get(e.order) : null;
        if (revision) {
          before(prev, e);
          check(
            !prev.billed && !prev.lines.some((r) => r.received) && e.date >= prev.last,
            'Commande déjà réceptionnée ou facturée, ou date de révision trop ancienne.',
          );
          for (const row of prev.lines) location(row.site, i);
        }
        const order = revision ? { ...prev, lines: e.lines, note: e.note } : { ...e };
        order.supplier = vendorFor(order.vendor);
        const service = order.supplier.kind === 'subcontractor';
        check(order.source === '' || quotes.has(order.source), 'Le devis source n’existe plus.');
        if (order.source) sources.add(order.source);
        splitList(e.lines);
        order.lines = e.lines.map((r) => {
          shape(r, 'code site qty price');
          location(r.site, i);
          const article = product(r.code, service);
          const amount = line(textNum(r.qty), textNum(r.price));
          check(amount > 0n, 'La ligne doit représenter au moins un centime.');
          check(
            !service || r.site === e.lines[0].site,
            'Choisissez une seule destination pour la sous-traitance.',
          );
          return { ...r, article, amount, received: 0n, returned: 0n, open: BigInt(r.qty) };
        });
        const total = sum(order.lines, (r) => r.amount);
        check(total <= max, 'Montant total hors limites.');
        orders.set(order.ref, {
          ...order,
          total,
          billed: 0n,
          receivedTotal: 0n,
          service,
          last: e.date,
        });
        continue;
      }
      if (e.op === 'receive' || e.op === 'return') {
        const order = orders.get(e.order);
        before(order, e);
        check(
          !order.service && e.date >= order.last,
          'Réception matérielle impossible ou date antérieure au dernier mouvement de la commande.',
        );
        unique(e, order.vendor);
        splitList(e.lines);
        for (const row of e.lines) {
          shape(row, 'index qty site');
          const r = order.lines[row.index];
          check(
            Number.isSafeInteger(row.index) && row.index >= 0 && r,
            'Ligne de commande absente.',
          );
          location(row.site, i);
          const n = textNum(row.qty),
            id = key(order.ref, row.index, row.site),
            available = supplierDeliveries.get(id) || 0n;
          if (e.op === 'receive') {
            check(n <= r.open, 'La quantité dépasse le reliquat de la commande.');
            const amount =
              line(r.received - r.returned + n, BigInt(r.price)) -
              line(r.received - r.returned, BigInt(r.price));
            r.received += n;
            r.open -= n;
            supplierDeliveries.set(id, available + n);
            post(e, row.site, r.code, n, amount);
          } else {
            check(n <= available, 'Le retour dépasse la quantité conservée sur cette destination.');
            const amount =
              line(r.received - r.returned, BigInt(r.price)) -
              line(r.received - r.returned - n, BigInt(r.price));
            r.returned += n;
            supplierDeliveries.set(id, available - n);
            post(e, row.site, r.code, -n, amount);
          }
        }
        order.last = e.date;
        order.receivedTotal = sum(order.lines, (r) =>
          line(r.received - r.returned, BigInt(r.price)),
        );
        check(
          order.receivedTotal >= order.billed,
          'Ce retour couvrirait des unités déjà facturées. Vérifiez le montant rapproché.',
        );
        continue;
      }
      if (e.op === 'bill') {
        const order = orders.get(e.order);
        before(order, e);
        check(
          e.date >= order.last && isDate(e.due) && e.due >= e.date,
          'Vérifiez les dates de facture et d’échéance.',
        );
        const amount = textNum(e.amount);
        unique(e, order.vendor);
        order.billed += amount;
        check(
          order.billed <= (order.service ? order.total : order.receivedTotal),
          'Le montant dépasse le reste à facturer sur la prestation ou les livraisons nettes.',
        );
        if (order.service) {
          const site = order.lines[0].site;
          location(site, i);
          charge(e, site, amount, e.document + ' · ' + order.supplier.name);
        }
        bills.set(e.ref, { ...e, vendor: order.vendor, balance: amount });
        continue;
      }
      if (e.op === 'pay') {
        const b = bills.get(e.bill);
        before(b, e);
        const n = textNum(e.amount);
        check(n <= b.balance, 'Ce paiement dépasse le solde de la facture.');
        b.balance -= n;
        paid.byRef.set(e.ref, { pay: e, last: e.date });
        continue;
      }
      location(e.site, i, e.op === 'freight');
      if (e.op === 'freight') {
        const n = textNum(e.amount);
        if (!voided.has(e.ref)) charge(e, e.site, n, e.note || 'Transport');
        continue;
      }
      const a = product(e.code),
        n = textNum(e.qty, ['target', 'count'].includes(e.op));
      if (e.op === 'target') {
        check(e.site !== '', 'Utilisez la fiche article pour le seuil du dépôt.');
        levels.set(key(e.code, e.site), { ...balance(e.code, e.site), target: n });
        continue;
      }
      if ('to' in e) {
        location(e.to, i, e.op === 'consume');
        check(
          e.op !== 'transfer' || e.to !== e.site,
          'La source et la destination doivent être différentes.',
        );
      }
      if (e.op === 'in') textNum(e.price);
      if (voided.has(e.ref)) continue;
      if (e.op === 'in') post(e, e.site, e.code, n, line(n, BigInt(e.price)));
      else if (e.op === 'count') {
        const diff = n - balance(e.code, e.site).qty;
        post(e, e.site, e.code, diff, diff > 0n ? line(diff, cost(e.code, e.site)) : 0n);
      } else {
        const amount = post(e, e.site, e.code, -n, 0n, e.op === 'consume' ? e.to : '');
        if (e.op === 'transfer') post(e, e.to, e.code, n, amount);
        if (e.op === 'consume') charge(e, e.to, amount, e.note || a.name, e.code, n);
      }
    }
    for (const o of orders.values())
      if (!o.service)
        for (const r of o.lines) {
          const b = balance(r.code, r.site);
          b.onOrder += r.open;
          check(b.onOrder <= max, 'Quantité commandée hors limites.');
          levels.set(key(r.code, r.site), b);
        }
    for (const ref of parties.keys())
      check(!places.has(ref), 'Détachez ce devis avant de créer son chantier.');
    // Les préparations n’appartiennent ni aux stocks ni aux encaissements.
    const advanceRefs = typeof Advances === 'undefined' ? new Set() :
      Advances.verify(ledger?.receipts?.values() || [], log, quotes, ledger).refs;
    if (accounting && typeof Cutoff !== 'undefined') Cutoff.checkPairs(log, accounting);
    if (deliveries && ledger) Fulfilment.validate(deliveries, ledger);
    for (const state of [maintenance, deliveries, progress])
      if (state) for (const ref of state.sources) sources.add(ref);
    return {
      log,
      cabinet,
      advanceRefs,
      touches,
      accounting,
      assets,
      closing,
      matching,
      vendors,
      items,
      orders,
      bills,
      moves,
      costs,
      voided,
      sources,
      contacts,
      approvals,
      fieldNotes,
      parties,
      filings,
      maintenance,
      deliveries,
      progress,
      balance,
      cost,
      recommend,
    };
  }
  function example(date) {
    const log = [];
    const push = (op, ref, data) => log.push({ op, ref, date, ...data });
    const vendors = [
      ['MAT-01', 'Comptoir des matériaux', 'supplier', 'edi'],
      ['BOIS-02', 'Bois & Agencement', 'supplier', 'manual'],
      ['ART-03', 'Atelier des finitions', 'subcontractor', 'manual'],
    ];
    for (const [code, name, kind, channel] of vendors)
      push('vendor', 'FO-' + code, { code, name, kind, channel, email: '', discount: '0' });
    for (const [code, name, unit, price, packName, pack, target, vendor, family] of [
      ['CIM-25', 'Ciment gris 25 kg', 'u', '1200', 'Sac', '1000', '30000', 'MAT-01', 'Gros œuvre'],
      [
        'ISO-80',
        'Panneau isolant 80 mm',
        'u',
        '1820',
        'Paquet',
        '6000',
        '18000',
        'MAT-01',
        'Isolation',
      ],
      [
        'VIS-45',
        'Vis à bois 45 mm',
        'u',
        '5',
        'Boîte',
        '100000',
        '200000',
        'BOIS-02',
        'Quincaillerie',
      ],
      [
        'SOL-01',
        'Parquet contrecollé',
        'm²',
        '3500',
        'Botte',
        '2400',
        '24000',
        'BOIS-02',
        'Revêtement',
      ],
      [
        'PNT-01',
        'Peinture blanche mate',
        'u',
        '5200',
        'Pot',
        '1000',
        '8000',
        'MAT-01',
        'Finitions',
      ],
      [
        'POSE-01',
        'Pose de menuiseries',
        'h',
        '4000',
        'Heure',
        '1000',
        '0',
        'ART-03',
        'Prestations',
      ],
    ])
      push('item', 'ART-' + code, {
        code,
        name,
        unit,
        price,
        packName,
        pack,
        target,
        vendor,
        family,
        tax: '10',
        kind: vendor === 'ART-03' ? 'service' : 'material',
      });
    const site = 'EX-D101';
    for (const [code, qty, price] of [
      ['CIM-25', '20000', '1200'],
      ['VIS-45', '280000', '5'],
      ['PNT-01', '4000', '5200'],
    ])
      push('in', 'MV-' + code, {
        code,
        qty,
        price,
        site: '',
        note: 'Stock initial de démonstration',
      });
    push('order', 'BC-001', {
      vendor: 'MAT-01',
      source: site,
      note: 'Isolation des combles',
      lines: [{ code: 'ISO-80', site, qty: '30000', price: '1820' }],
    });
    push('receive', 'BR-001', {
      order: 'BC-001',
      document: 'BL-201',
      lines: [
        { index: 0, site, qty: '12000' },
        { index: 0, site: '', qty: '6000' },
      ],
    });
    push('bill', 'FA-001', { order: 'BC-001', document: 'F-201', due: date, amount: '32760' });
    push('pay', 'PA-001', { bill: 'FA-001', amount: '10000', note: 'Virement fictif' });
    push('order', 'BC-002', {
      vendor: 'BOIS-02',
      source: '',
      note: 'Réserve du dépôt',
      lines: [{ code: 'SOL-01', site: '', qty: '28800', price: '3500' }],
    });
    push('order', 'BC-003', {
      vendor: 'ART-03',
      source: 'EX-D103',
      note: 'Pose extérieure',
      lines: [{ code: 'POSE-01', site: 'EX-D103', qty: '15000', price: '4000' }],
    });
    return log;
  }
  return { replay, line, packs, qty, eur, byAmount, next, example };
})();
