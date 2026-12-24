'use strict';
const Sales = (() => {
  const { sum, check, labels, modes, isDate, replay } = SalesBook;
  let book,
    supply,
    events = [],
    markets = [],
    operations = { sites: [], slots: [] },
    screen = '',
    selected = '',
    draft,
    activeQuote,
    restore;
  const standardFormat = 'BatiCraft/Dossier-2';
  const retainedFormat = 'BatiCraft/Dossier-3';
  const frenchFormat = 'BatiCraft/Dossier-4';
  const contractFormat = 'BatiCraft/Dossier-5';
  const acceptanceFormat = 'BatiCraft/Dossier-6';
  const siteFormat = 'BatiCraft/Dossier-7';
  const supplyFormat = 'BatiCraft/Dossier-8';
  const extendedFormat = 'BatiCraft/Dossier-9';
  const detailFormat = 'BatiCraft/Dossier-10';
  const amendedFormat = 'BatiCraft/Dossier-11';
  const marketFormat = 'BatiCraft/Dossier-12';
  const reduced = (log) => log.some(e => Array.isArray(e?.extras) &&
    e.extras.some(x => x && Object.hasOwn(x, 'reduction')));
  const amended = (log) => log.some((e) => Object.hasOwn(e, 'extras'));
  const detailed = (log) => log.some((e) => Object.hasOwn(e, 'lineBps'));
  const extended = (q) =>
    !!(q.letterhead || q.corrects || q.deductions?.length || q.groups?.some((g) => g.rows.some((r) => r.variants?.length)));
  const needsExtended = (rows, log, purchases) =>
    rows.some(extended) ||
    log.some(
      (e) =>
        ['withdraw', 'version', 'dispatch'].includes(e.op) ||
        ['lineBps', 'deduction', 'preDeposit', 'depositBasis', 'full', 'replaces'].some((k) => Object.hasOwn(e, k)),
    ) ||
    purchases.some((e) => ['preDeposit', 'dropDeposit', 'clientTouch'].includes(e?.op));
  const formats = [
    standardFormat,
    retainedFormat,
    frenchFormat,
    contractFormat,
    acceptanceFormat,
    siteFormat,
    supplyFormat,
    extendedFormat,
    detailFormat,
    amendedFormat,
    marketFormat,
  ];
  const includesRetention = (log) => log.some((e) => Object.hasOwn(e, 'retention'));
  const action = (act, label, ref = '', cls = 'btn', pic = '') =>
    btn(act, label, pic, cls, 'data-key="' + esc(ref) + '"');
  const link = (ref, act = 'invoiceRow', label = ref) => action(act, label, ref, 'saleLink');
  const msg = (where, error) => {
    const box = $(where);
    if (box) box.textContent = error.message || String(error);
    else tell(error.message || String(error));
  };
  const code = (key) => $(key).value.trim().toUpperCase();
  const minor = (key) => String(scaled($(key).value, 2));
  const decimal = (n) => String(n / 100n) + ',' + String(n % 100n).padStart(2, '0');
  const maxDate = (...dates) => dates.sort().at(-1);
  const header = (name, tools = '') =>
    '<div class="saleTools"><h2>' +
    esc(name) +
    '</h2><div class="spacer"></div>' +
    tools +
    '</div>';
  const inp = (id, title, value = '', type = 'text', extra = '') =>
    '<label>' +
    esc(title) +
    '<input id="' +
    id +
    '" type="' +
    type +
    '" value="' +
    esc(value) +
    '" maxlength="140" ' +
    extra +
    '></label>';
  const money = (id, title, n = '') =>
    inp(id, title, n, 'text', 'inputmode="decimal" autocomplete="off"');
  const menu = (id, title, choices, current) =>
    '<label>' +
    esc(title) +
    '<select id="' +
    id +
    '">' +
    choices
      .map((v) => {
        const [key, label] = Array.isArray(v) ? v : [v, v];
        return (
          '<option value="' +
          esc(key) +
          '" ' +
          (current === key ? 'selected' : '') +
          '>' +
          esc(label) +
          '</option>'
        );
      })
      .join('') +
    '</select></label>';
  const data = (titles, rows, empty = 'Aucune pièce à afficher.') =>
    rows.length ? grid(titles, rows) : '<div class="noRows">' + esc(empty) + '</div>';
  const line = (label, n, cls = '') =>
    '<div class="pair ' + cls + '"><span>' + esc(label) + '</span><b>' + monetary(n) + '</b></div>';
  const tag = (label, cls = '') => '<span class="saleTag ' + cls + '">' + esc(label) + '</span>';
  const dueLabel = (d) =>
    dateText(d.date) +
    (d.retained
      ? '<br><small>Retenue de garantie' + (d.pending ? ' · à confirmer' : '') + '</small>'
      : '');
  const late = (d) => d.balance > 0n && !d.pending && d.date < day();
  const sent = (inv) => inv.sent?.length ||
    supply.touches?.get('invoice:' + inv.ref)?.some(e => ['sent', 'remind'].includes(e.data.action));
  function status(inv) {
    if (inv.voided) return tag('Annulée');
    if (inv.replacedBy) return tag('Remplacée');
    if (inv.canceled) return tag('Annulée par avoir');
    if (inv.kind === 'reversal') return tag('Contrepassé');
    if (inv.kind === 'credit')
      return inv.balance ? tag('Disponible', 'partial') : tag('Imputé', 'ok');
    if (!inv.balance) return tag('Soldée', 'ok');
    if (inv.dues.some(late)) return tag('En retard', 'late');
    if (inv.retained && inv.dues.every((d) => d.retained || !d.balance))
      return tag('Retenue seule');
    return inv.paid ? tag('Partielle', 'partial') : tag('À régler');
  }
  function next(prefix, reserved = new Set()) {
    let n = 1,
      ref;
    do {
      ref = prefix + '-' + day().slice(0, 4) + '-' + String(n++).padStart(4, '0');
    } while (book.refs.has(ref) || reserved.has(ref));
    reserved.add(ref);
    return ref;
  }
  function sameContact(q, party) {
    const key = France.contactKey(q);
    return [...book.chains.values()].every(c => c.party !== party || France.contactKey(c.quote) === key);
  }
  const marketOf = ref => markets.find(m => m.quotes.includes(ref));
  function marketParty(ref) {
    for (const key of marketOf(ref)?.quotes || []) {
      const current = book.chains.get(key) || book.carried.get(key);
      if (current) return current.party;
    }
  }
  function partyOf(q) {
    const chain = book.chains.get(q.ref) || book.carried.get(q.ref);
    if (chain) return chain.party;
    const linked = marketParty(q.ref);
    if (linked) return linked;
    const same = [...book.accounts].filter(
      ([key, name]) => name === q.client.trim() && book.identities.get(key) === France.identity(q) && sameContact(q,key),
    );
    if (same.length === 1) return same[0][0];
    let n = 1;
    while (book.accounts.has('CL' + String(n).padStart(4, '0'))) n++;
    return 'CL' + String(n).padStart(4, '0');
  }
  // Seuls les devis figés engagent l’émetteur. Les brouillons restent corrigibles.
  function validateIssuer(sites, rows, ledger) {
    if (!sites.length) return;
    const linked = new Set(sites.map((s) => s.ref));
    let company = ledger.company,
      seller = '';
    for (const q of rows) {
      if (!linked.has(q.ref) && !ledger.chains.has(q.ref)) continue;
      const name = q.business.trim();
      check(
        !company || company === name,
        'Les chantiers et les ventes doivent relever de la même entreprise. Vérifiez le nom dans les devis ou créez un dossier séparé.',
      );
      company = name;
      const id = q.france?.sellerId;
      if (!id) continue;
      check(
        !seller || seller === id,
        'Un seul SIREN émetteur est autorisé pour les chantiers et les ventes. Vérifiez les mentions France.',
      );
      seller = id;
    }
  }
  function validateOps({ sites, slots }, rows, ledger) {
    check(
      Array.isArray(sites) && sites.length && Array.isArray(slots),
      'Le dossier doit contenir au moins un chantier et sa liste d’interventions.',
    );
    Sites.validate(sites, rows);
    validateIssuer(sites, rows, ledger);
    Planning.validate(slots, sites);
    return { sites, slots };
  }
  function saveOps(next) {
    const candidate = validateOps(next, docs, book);
    const byRef = new Map(candidate.sites.map((s) => [s.ref, s]));
    for (const ref of supply.parties.keys())
      check(
        !byRef.has(ref),
        'Détachez le devis de son chantier principal avant de créer un chantier.',
      );
    const jobs = new Map(candidate.slots.map((s) => [s.id, s.ref]));
    for (const note of supply.fieldNotes)
      check(
        jobs.get(note.task) === note.source,
        'Ce créneau possède une note terrain. Conservez-le sur son chantier.',
      );
    for (const old of operations.sites) {
      const current = byRef.get(old.ref);
      check(
        current && current.budget === old.budget && current.sold === old.sold,
        'Conservez les chantiers existants, leurs budgets initiaux et leurs montants vendus.',
      );
    }
    const previous = operations;
    operations = candidate;
    try {
      check(storeDoc(), 'Chantiers non enregistrés. Vérifiez le stockage et les autres onglets.');
    } catch (error) {
      operations = previous;
      throw error;
    }
    if (locked()) {
      past = [];
      future = [];
    }
    refreshLock();
  }
  function checkClosed(candidate) {
    // L'annulation au dépôt peut recalculer la valeur d'un transfert antérieur.
    const closed = new Set(operations.sites.filter((s) => s.status === 'done').map((s) => s.ref));
    if (!closed.size) return;
    const frozen = (db) =>
      JSON.stringify(
        [db.moves.filter((m) => closed.has(m.site)), [...closed].map((ref) => db.costs.get(ref))],
        (_k, v) => (typeof v === 'bigint' ? String(v) : v),
      );
    check(
      frozen(supply) === frozen(candidate),
      'Cette opération modifierait un chantier terminé. Rouvrez-le d’abord.',
    );
  }
  function postSupply(input) {
    const changes = Array.isArray(input) ? input : [input];
    check(changes.length, 'Aucune opération à enregistrer.');
    const previous = supply;
    const candidate = Supply.replay(
      [...previous.log, ...changes],
      operations.sites,
      docs,
      previous.log.length,
      book,
      operations.slots,
    );
    for (const e of changes) if (e.op === 'approval') Paperwork.verify(e);
    if (candidate.approvals.size) Paperwork.dates(candidate, book);
    checkClosed(candidate);
    if (markets.length && changes.some(e => e.op === 'clientTouch'))
      Markets.validate(markets, docs, book, candidate);
    supply = candidate;
    if (changes.some((e) => e.op === 'cabReview' && e.file?.data) &&
        new Blob([serialize()]).size > 30000000) {
      supply = previous;
      throw Error('Avec ce justificatif, la sauvegarde dépasserait 30 Mo. Choisissez un fichier plus léger.');
    }
    if (!storeDoc()) {
      supply = previous;
      throw Error('Aucune opération enregistrée. Vérifiez le stockage disponible et les autres onglets.');
    }
    if (locked()) {
      past = [];
      future = [];
    }
    refreshLock();
    return supply;
  }
  function saveMarkets(next) {
    Markets.validate(next, docs, book, supply);
    const previous = markets;
    markets = clone(next);
    try {
      check(storeDoc(), 'Marchés non enregistrés. Vérifiez le stockage disponible et les autres onglets.');
    } catch (error) {
      markets = previous;
      throw error;
    }
    past = [];
    future = [];
    refreshLock();
    return markets;
  }
  function checkFormat(data) {
    check(data && typeof data === 'object');
    check(data.format === marketFormat ? Array.isArray(data.markets) : !Object.hasOwn(data, 'markets'),
      'Les marchés multi-devis nécessitent une liste de marchés au format Dossier-12.');
    check(
      !Object.hasOwn(data, 'purchases') || [supplyFormat, extendedFormat, detailFormat, amendedFormat, marketFormat].includes(data.format),
      'Les achats nécessitent le format Dossier-8.',
    );
    check(
      [siteFormat, supplyFormat, extendedFormat, detailFormat, amendedFormat, marketFormat].includes(data.format) ||
        !['sites', 'slots', 'ops'].some((k) => Object.hasOwn(data, k)),
      'Les chantiers et le planning nécessitent un dossier de version 7.',
    );
  }
  // Le logo et les conditions générales repris par tous les devis d’une entreprise
  // n’occupent qu’une place sur l’appareil. L’export garde chaque devis complet.
  const heavy = ['logo', 'cgv'];
  function pack(data) {
    const shared = new Map();
    const rows = data.docs.map((q) => {
      const paper = { ...q.letterhead };
      for (const k of heavy.filter((k) => paper[k])) {
        if (!shared.has(paper[k])) shared.set(paper[k], shared.size);
        paper[k] = '@' + shared.get(paper[k]);
      }
      return q.letterhead ? { ...q, letterhead: paper } : q;
    });
    return shared.size ? { ...data, docs: rows, shared: [...shared.keys()] } : data;
  }
  function unpack(data) {
    const shared = data?.shared || data?.logos;
    if (!Array.isArray(shared) || !Array.isArray(data.docs)) return data;
    const { shared: _shared, logos: _logos, ...rest } = data;
    rest.docs = data.docs.map((q) => {
      if (!q?.letterhead) return q;
      const paper = { ...q.letterhead };
      for (const k of heavy) {
        const n = /^@(\d{1,5})$/.exec(paper[k])?.[1];
        if (n && shared[n]) paper[k] = shared[n];
      }
      return { ...q, letterhead: paper };
    });
    return rest;
  }
  function init(input) {
    const data = unpack(input);
    checkFormat(data);
    const rows = Array.isArray(data) ? data : data.docs;
    check(Array.isArray(data) || formats.includes(data.format));
    check(Array.isArray(rows) && rows.length && rows.every(valid));
    const log = Array.isArray(data) ? [] : data.events;
    const v12 = data.format === marketFormat;
    const v11 = v12 || data.format === amendedFormat;
    const v10 = v11 || data.format === detailFormat;
    const v9 = v10 || data.format === extendedFormat;
    check(Array.isArray(log) && (v11 || !amended(log)),
      'Les avenants intégrés à une situation nécessitent le format Dossier-11.');
    check(v12 || !reduced(log), 'Les avenants en moins-value nécessitent le format Dossier-12.');
    check(v10 || !detailed(log),
      'Les situations par poste nécessitent le format Dossier-10.');
    const hasSupply = data.format === supplyFormat || v9;
    const withSites = data.format === siteFormat || hasSupply;
    if (hasSupply)
      check(
        Array.isArray(data.purchases) &&
          (v9 || data.purchases.length) &&
          Array.isArray(data.sites) &&
          Array.isArray(data.slots),
        'Le journal d’achats ou les chantiers sont manquants.',
      );
    check(
      withSites ||
        rows.some((q) => q.france?.contract?.process) === (data.format === acceptanceFormat),
      'Les acceptations et aides nécessitent un dossier de version 6.',
    );
    check(
      withSites ||
        rows.some((q) => q.france?.contract) ===
          [contractFormat, acceptanceFormat].includes(data.format),
      'Ces contrats nécessitent un dossier de version 5.',
    );
    check(
      withSites ||
        !rows.some((q) => q.france) ||
        [frenchFormat, contractFormat, acceptanceFormat].includes(data.format),
      'Ces mentions nécessitent un dossier de version 4.',
    );
    const purchases = hasSupply ? data.purchases : [];
    const parsed = replay(wasm, rows, log, purchases);
    if (typeof Advances !== 'undefined') Advances.verify(log, purchases);
    check(
      v9 || Array.isArray(data) || !needsExtended(rows, log, purchases),
      'Le suivi client, les options, en-têtes, moins-values ou opérations sur acomptes nécessitent le format Dossier-9.',
    );
    check(
      data.format !== standardFormat || !includesRetention(log),
      'Les retenues nécessitent un dossier de version 3.',
    );
    const ops =
      withSites && !(hasSupply && !data.sites.length && !data.slots.length)
        ? validateOps(data, rows, parsed)
        : { sites: [], slots: [] };
    const inventory = Supply.replay(
      hasSupply ? data.purchases : [],
      ops.sites,
      rows,
      undefined,
      parsed,
      ops.slots,
    );
    for (const e of inventory.approvals.values()) Paperwork.verify(e);
    if (inventory.approvals.size) Paperwork.dates(inventory, parsed);
    const groups = data.markets || [];
    if (groups.length) Markets.validate(groups, rows, parsed, inventory);
    return { rows, log, parsed, ops, inventory, groups };
  }
  function load(data) {
    const { rows, log, parsed, ops, inventory, groups } = init(data);
    markets = groups;
    if (typeof Assemblies !== 'undefined') Assemblies.reset();
    supply = inventory;
    book = parsed;
    events = log;
    operations = ops;
    return rows;
  }
  function dossier() {
    // Un ancien lecteur ne doit jamais enregistrer un dossier en perdant son planning.
    const v9 = needsExtended(docs, events, supply?.log || []);
    if (markets.length || reduced(events)) return {
      format: marketFormat, docs, events, ...operations, markets, purchases: supply?.log || [],
    };
    if (supply?.log.length || v9)
      return {
        format: amended(events) ? amendedFormat : detailed(events) ? detailFormat : v9 ? extendedFormat : supplyFormat,
        docs,
        events,
        ...operations,
        purchases: supply?.log || [],
      };
    if (operations.sites.length) return { format: siteFormat, docs, events, ...operations };
    const format = docs.some((q) => q.france?.contract?.process)
      ? acceptanceFormat
      : docs.some((q) => q.france?.contract)
        ? contractFormat
        : docs.some((q) => q.france)
          ? frenchFormat
          : includesRetention(events)
            ? retainedFormat
            : standardFormat;
    return { format, docs, events };
  }
  const serialize = () => JSON.stringify(dossier());
  const storage = () => JSON.stringify(pack(dossier()));
  function backup() {
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([serialize()], { type: 'application/json' }));
    a.download = 'BatiCraft-dossier-' + day() + '.json';
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 30000);
  }
  function mergeOps(incoming, rows, ledger, notes) {
    // Le planning est modifiable. Réunir deux versions différentes d’un même
    // chantier pourrait ressusciter des heures supprimées ou les compter deux fois.
    if (!operations.sites.length) return incoming;
    const existing = new Map(operations.sites.map((s) => [s.ref, s]));
    // Deux dossiers indépendants commencent souvent tous deux par PL-1.
    // Réserver d’abord tous les ID existants, y compris les ID importés libres.
    const owners = new Map(operations.slots.map((s) => [s.id, s.ref]));
    const pinned = new Set(notes.map((n) => n.task));
    const reserved = new Set([...owners.keys(), ...incoming.slots.map((s) => s.id)]);
    const signature = ({ id, ...values }) => JSON.stringify(values, Object.keys(values).sort());
    const known = new Map(operations.slots.map((s) => [signature(s), s.id]));
    let n = 1;
    const importedSlots = incoming.slots.map((s) => {
      if (!owners.has(s.id) || owners.get(s.id) === s.ref) return s;
      // L'identifiant figure dans le journal des notes. Le renommer rendrait
      // les prochaines importations du même historique incompatibles.
      check(
        !pinned.has(s.id),
        'Conflit de créneau ' +
          s.id +
          ' entre deux chantiers. Une note terrain y est rattachée. Ouvrez la sauvegarde dans un dossier vide pour conserver les deux versions.',
      );
      // Lors d’une réimportation, ne retrouver un ID renommé que si tous
      // les champs métier, dont le chantier, la date et l’heure, concordent.
      if (existing.has(s.ref)) return { ...s, id: known.get(signature(s)) ?? s.id };
      while (reserved.has('PL-' + n)) n++;
      const id = 'PL-' + n++;
      reserved.add(id);
      return { ...s, id };
    });
    const appointments = (slots) => {
      const byRef = new Map();
      for (const slot of slots) {
        if (!byRef.has(slot.ref)) byRef.set(slot.ref, []);
        byRef.get(slot.ref).push(slot);
      }
      for (const list of byRef.values()) list.sort((a, b) => a.id.localeCompare(b.id));
      return byRef;
    };
    const local = appointments(operations.slots),
      imported = appointments(importedSlots);
    for (const site of incoming.sites) {
      const current = existing.get(site.ref);
      if (!current) continue;
      check(
        JSON.stringify(current) === JSON.stringify(site) &&
          JSON.stringify(local.get(site.ref)) === JSON.stringify(imported.get(site.ref)),
        'Le chantier ' +
          site.ref +
          ' ou son planning a changé. Ouvrez cette sauvegarde dans un profil de navigateur vide pour conserver les deux versions.',
      );
    }
    return validateOps(
      {
        sites: [...operations.sites, ...incoming.sites.filter((s) => !existing.has(s.ref))],
        slots: [...operations.slots, ...importedSlots.filter((s) => !existing.has(s.ref))],
      },
      rows,
      ledger,
    );
  }
  function inspectArchive(obj) {
    restore = null;
    checkFormat(obj);
    if (!formats.includes(obj.format)) return false;
    const { rows, log, parsed, ops, inventory, groups } = init(obj);
    check(
      supply.log.every((e, i) => JSON.stringify(e) === JSON.stringify(inventory.log[i])),
      'Le journal des achats diverge ou serait tronqué. Utilisez un profil de navigateur vide pour ouvrir cette autre version.',
    );
    // N’autoriser qu’un journal identique ou un prolongement strict, jamais un retour en arrière.
    check(
      events.every((e, i) => JSON.stringify(e) === JSON.stringify(log[i])),
      'Ce dossier appartient à un autre historique. Ouvrez-le dans un profil de navigateur vide pour préserver les deux dossiers.',
    );
    let unverified = 0;
    for (const entry of log.slice(events.length)) {
      const problem = receiptIssue(parsed, entry);
      if (problem) {
        check(events.length === 0, problem);
        unverified++;
      }
    }
    const merged = rows.slice();
    for (const old of docs) {
      const conflict = rows.find((d) => d.ref === old.ref);
      if (!conflict) {
        merged.push(old);
        continue;
      }
      if (JSON.stringify(conflict) === JSON.stringify(old)) continue;
      if (supply.touches.has('quote:' + old.ref))
        check(['client', 'business', 'date'].every(k => old[k] === conflict[k]) &&
          France.contactKey(old) === France.contactKey(conflict),
          'Le suivi du devis ' + old.ref + ' ne peut pas être transféré à un autre client, une autre date ou une autre entreprise.');
      check(
        !supply.sources.has(old.ref) ||
          (old.client === conflict.client && old.business === conflict.business),
        'Le client ou l’entreprise du devis lié ' + old.ref + ' diffère de la sauvegarde.',
      );
      check(!locked(old), 'Le devis verrouillé ' + old.ref + ' diffère de la sauvegarde.');
      let i = 1;
      while ([...merged, ...docs].some((q) => q.ref === 'COPIE-' + i)) i++;
      merged.push(France.copy(old, 'COPIE-' + i, old.date));
    }
    const mergedBook = replay(wasm, merged, log, inventory.log);
    // Un import ne supprime pas un rattachement local et ne remplace pas
    // silencieusement le périmètre d’un marché de même référence.
    const allMarkets = markets.slice();
    for (const incoming of groups) {
      const current = allMarkets.find(m => m.ref === incoming.ref);
      check(!current || (current.name === incoming.name &&
        JSON.stringify(current.quotes) === JSON.stringify(incoming.quotes)),
        'Le marché ' + incoming.ref + ' diffère du dossier local. Ouvrez la sauvegarde dans un dossier vide.');
      if (!current) allMarkets.push(incoming);
    }
    if (allMarkets.length) Markets.validate(allMarkets, merged, mergedBook, inventory);
    const combined = mergeOps(ops, merged, mergedBook, inventory.fieldNotes);
    // Les sites inconnus de ce dossier peuvent avoir été clôturés dans la sauvegarde.
    const knownClosed = new Set(
      operations.sites.filter((s) => s.status === 'done').map((s) => s.ref),
    );
    const places = combined.sites.map((s) =>
      knownClosed.has(s.ref) ? s : { ...s, status: 'active' },
    );
    const mergedInventory = Supply.replay(
      inventory.log,
      places,
      merged,
      supply.log.length,
      mergedBook,
      combined.slots,
      true,
    );
    checkClosed(mergedInventory);
    restore = { rows: merged, log, parsed: mergedBook, ops: combined, inventory: mergedInventory, markets: allMarkets };
    show(
      'Ouvrir une sauvegarde',
      '<p>' +
        rows.length +
        ' devis, ' +
        parsed.papers.size +
        ' pièces et ' +
        parsed.receipts.size +
        ' règlements dans le fichier.</p>' +
        (inventory.log.length
          ? '<p>' +
            inventory.orders.size +
            ' commande(s), ' +
            inventory.bills.size +
            ' facture(s) d’achat et ' +
            inventory.moves.length +
            ' mouvement(s) de stock.</p>'
          : '') +
        (allMarkets.length ? '<p>Marchés multi-devis après import · ' + allMarkets.length + '</p>' : '') +
        (restore.ops.sites.length
          ? '<p>Le fichier contient ' +
            ops.sites.length +
            ' chantier(s) et ' +
            ops.slots.length +
            ' intervention(s). Après import, vous aurez ' +
            restore.ops.sites.length +
            ' chantier(s) et ' +
            restore.ops.slots.length +
            ' intervention(s).</p>'
          : '') +
        '<p>Les devis locaux différents seront conservés sous un autre numéro en cas de conflit. Après import, le dossier contiendra ' +
        merged.length +
        ' devis. Les copies locales renumérotées doivent être vérifiées à nouveau.</p>' +
        (unverified
          ? '<p class="error">' +
            unverified +
            ' règlement(s) historique(s) sans validation du contrat ou du plafond des espèces. Vérifiez les justificatifs avant de poursuivre.</p>'
          : ''),
      'restoreLedger',
      'Ouvrir le dossier',
    );
    return true;
  }
  function confirmRestore() {
    const old = { docs, doc, events, book, operations, supply, markets };
    try {
      check(restore, 'Sauvegarde manquante.');
      docs = restore.rows;
      doc = docs[0];
      book = restore.parsed;
      events = restore.log;
      operations = restore.ops;
      markets = restore.markets;
      supply = restore.inventory;
      check(storeDoc(), 'Stockage local indisponible. Import interrompu.');
    } catch (err) {
      ({ docs, doc, events, book, operations, supply, markets } = old);
      restore = null;
      closePanel();
      tell(err.message);
      return;
    }
    restore = null;
    if (typeof Assemblies !== 'undefined') Assemblies.reset();
    leave();
    useDoc(doc);
    directory('invoices');
  }
  function locked(q = doc, includeMarket = true) {
    return (
      (includeMarket && !!marketOf(q.ref)) ||
      supply?.approvals.has(q.ref) ||
      operations.sites.some(
        (site) => site.status === 'done' && site.ref === supply?.parties.get(q.ref),
      ) ||
      supply?.deliveries?.sources.has(q.ref) ||
      book?.chains.has(q.ref) ||
      book?.successors.has(q.ref) ||
      operations.sites.some((site) => site.ref === q.ref)
    );
  }
  function refreshLock() {
    const frozen = locked();
    const market = marketOf(doc.ref);
    const hasSite = operations.sites.some((site) => site.ref === doc.ref);
    $('workspace').classList.toggle('locked', !!frozen);
    $('meta').textContent = [
      doc.business,
      doc.site,
      dateText(doc.date),
      market ? 'Marché · ' + market.ref : hasSite ? 'Verrouillé · chantier lié' : frozen ? 'Verrouillé · pièce liée' : 'Brouillon',
    ]
      .filter(Boolean)
      .join(' · ');
    document
      .querySelectorAll(
        '#rows input,#rows select,#headerForm input,#headerForm button,#notes,[data-act=section],[data-act=reuseLines],[data-act=add],[data-act=catalog],[data-act=measure],[data-act=price],[data-act=info],[data-act=menu],[data-act=gmenu],[data-act=rename],[data-act=study],[data-act=revise],[data-act=image],[data-act=removeImage]',
      )
      .forEach((x) => {
        x.disabled = !!frozen;
      });
    if (frozen) {
      $('undo').disabled = true;
      $('redo').disabled = true;
    }
    const chain = book?.chains.get(doc.ref);
    const related = [...(book?.papers.values() || [])].filter(
      (x) => x.quote.ref === doc.ref || book.advancesOf(doc.ref).includes(x),
    );
    $('transferButton').textContent = chain?.final
      ? 'Voir la facture'
      : chain?.progress
        ? 'Situation suivante'
        : doc.direct
          ? 'Valider la facture'
          : 'Transférer';
    $('quoteSales').innerHTML =
      (related.length
        ? '<h3>Pièces liées au devis</h3>' +
          grid(
            ['Référence', 'Type', 'Date', 'TTC', 'État'],
            related.map((x) => [
              link(x.ref),
              esc(x.label),
              dateText(x.date),
              monetary(x.gross),
              status(x),
            ]),
          )
        : '') + (!chain?.progress ? action('deposit', 'Saisir un acompte versé') : '');
    if (!doc.direct)
      $('quoteSales').innerHTML += action('markets', market ? 'Marché · ' + market.ref : 'Marchés multi-devis', doc.ref);
    $('quoteWarning').hidden = !frozen;
    const approved = supply.approvals.get(doc.ref);
    $('quoteWarning').textContent = approved
      ? 'Accord consigné · état ' +
        approved.code +
        ' · ' +
        dateText(approved.date) +
        ' · Devis verrouillé.'
      : hasSite
        ? 'Ce devis et ses mentions sont verrouillés par le chantier.'
        : 'Devis verrouillé par une pièce de vente ou de livraison.';
    if (market) $('quoteWarning').textContent = 'Devis rattaché à ' + market.ref + ' · ' + market.name +
      (locked(doc, false) ? '. ' + $('quoteWarning').textContent :
        '. Retirez ce devis du marché pour le modifier. Le rattachement ne vaut pas accord.');
    if (typeof Versions !== 'undefined') Versions.banner(doc, !!frozen);
    $('invoiceCount').textContent = book?.papers.size || 0;
    if (typeof Advances !== 'undefined') Advances.refresh(doc, chain);
  }
  const allowed = new Set([
    'tab',
    'copyQuote',
    'quotePricing',
    'marketStatement',
    'markets',
    'clientChoices',
    'collectInvoices',
    'findNext',
    'validate',
    'recap',
    'sections',
    'jump',
    'details',
    'columns',
    'foldRoot',
    'partToggle',
    'fold',
    'nav',
    'new',
    'newInvoice',
    'submit',
    'switch',
    'open',
    'close',
    'save',
    'preview',
    'print',
    'help',
  ]);
  function protect(k) {
    return locked() && !allowed.has(k);
  }
  function receiptIssue(candidate, e) {
    // Les anciennes écritures sans contrat restent lisibles. Exiger une qualification
    // avant tout nouveau paiement, même sur une pièce issue d’un ancien dossier.
    if (e.op === 'payment' || e.op === 'deposit') {
      const record = candidate.receipts.get(e.ref);
      if (record.cashIssue) return record.cashIssue;
      for (const part of record.parts) {
        const q = candidate.papers.get(part.invoice).quote;
        const issue = Consumer.payment(wasm, q, e.date, e.op === 'deposit');
        if (issue) return issue;
      }
    }
    return '';
  }
  function previewEvents(log) {
    const candidate = replay(wasm, docs, log, supply?.log || []);
    // Un taux global de 99,99 % peut épuiser le marché au centime.
    // Ne pas rejeter rétroactivement les dossiers historiques concernés.
    for (const e of log.slice(events.length)) {
      if (e.op !== 'progress' || e.lineBps || e.bps === 10000) continue;
      check(candidate.chains.get(e.quote).base.rows.some(r =>
        !r.deduction && !r.note && r.net - (r.share || 0n) >
        wasm.progress_at(r.net - (r.share || 0n), e.bps)),
      'Le marché est atteint au centime. Saisissez un cumul de 100 % pour solder la situation.');
    }
    if (typeof Advances !== 'undefined') Advances.verify(log, supply?.log || []);
    if (markets.length) Markets.validate(markets, docs, candidate, supply);
    validateIssuer(operations.sites, docs, candidate);
    if (supply?.deliveries) Fulfilment.validate(supply.deliveries, candidate);
    if (supply?.approvals.size) Paperwork.dates(supply, candidate);
    return candidate;
  }
  // Toutes les écritures d’une même décision sont enregistrées, ou aucune.
  function record(list, relink = false, verify = null) {
    const was = { events, supply },
      all = [...events, ...list],
      candidate = previewEvents(all);
    if (verify) verify(candidate);
    for (const e of list) {
      const problem = receiptIssue(candidate, e);
      check(!problem, problem);
    }
    // Une facture reprise ou un devis remplacé peut être cité par un achat, un
    // dépôt ou une revue du cabinet. Le dossier doit rester lisible au prochain départ.
    if (relink)
      supply = Supply.replay(
        supply?.log || [],
        operations.sites,
        docs,
        undefined,
        candidate,
        operations.slots,
      );
    events = all;
    if (!storeDoc()) {
      ({ events, supply } = was);
      storeDoc();
      throw Error(
        'Enregistrement impossible. Vérifiez le stockage du navigateur et les autres onglets. Aucune opération validée.',
      );
    }
    book = candidate;
    past = [];
    future = [];
    closePanel();
  }
  function commit(e) {
    record([e]);
    render();
  }
  function navigate(key) {
    screen = key;
    selected = '';
    document.body.dataset.screen = key || 'quote';
    $('sales').classList.toggle(
      'hubArea',
      [
        'dashboard',
        'sites',
        'planning',
        'service',
        'customers',
        'analysis',
        'cabinet',
        'general',
        'closing',
        'purchases',
        'stock',
        'supplies',
        'vendors',
        'payables',
      ].includes(key),
    );
    $('sales').scrollTop = 0;
    $('side')
      .querySelectorAll('button:not(.brand)')
      .forEach((el) => {
        const current = el.dataset.act === (key || 'hubCurrent');
        el.classList.toggle('currentModule', current);
        if (current) el.setAttribute('aria-current', 'page');
        else el.removeAttribute('aria-current');
      });
  }
  function leave() {
    navigate('');
    $('sales').hidden = true;
    $('workspace').hidden = false;
    $('side').querySelector('[data-act=copyQuote]').disabled = false;
    $('quoteCommands').hidden = false;
    $('quoteTitle').hidden = false;
    $('moduleTitle').hidden = true;
    $('sales').innerHTML = '';
    refreshLock();
  }
  function openArea(key, label) {
    navigate(key);
    $('workspace').hidden = true;
    $('side').querySelector('[data-act=copyQuote]').disabled = true;
    $('quoteCommands').hidden = true;
    $('sales').hidden = false;
    $('quoteTitle').hidden = true;
    $('moduleTitle').hidden = false;
    $('moduleTitle').textContent = label;
  }
  function dialog(title, content, act, label) {
    const warning = ['confirmPay', 'confirmSale', 'confirmBank'].includes(act)
      ? '<small class="trialPayment">Simulation uniquement · Le journal local est modifiable. Aucun justificatif de conformité de caisse.</small>'
      : '';
    show(
      title,
      content + '<p class="error" role="alert" id="salesError"></p>' + warning,
      act,
      label,
      true,
    );
    modal.className = 'financeDialog';
    const cancel = modal.querySelector('.actions [data-act=close]');
    if (cancel) cancel.textContent = 'Quitter';
  }
  let allowance;
  function invoiceDeduction(q, revised) {
    allowance = null;
    try {
      allowance = BalanceAllowance.prepare(wasm, book, q, revised, Versions.correction(q)?.invoice.deposit);
    } catch {
      // La prévisualisation précise les lignes du devis à rectifier.
      return '';
    }
    const rates = [...allowance.rates].filter(([, t]) => t.left > 0n).map(([rate,t]) =>
      [rate, France.vatLabel(q, rate) + ' · ' + monetary(t.left) + ' HT']);
    if (!rates.length) return '';
    const modes = [['ht','Montant HT'],['percent','% du reste HT']];
    if (!France.exempt(q)) modes.push(['ttc','Montant TTC']);
    modes.push(['net','Net à payer visé']);
    return (
      '<p id="mvExcess" class="error" role="alert" hidden></p>' +
      '<label class="mvToggle"><input id="mvApply" type="checkbox" aria-controls="mvFields">' +
      'Déduire une moins-value sur cette facture</label>' +
      '<div id="mvFields" hidden><div class="saleFields">' +
      inp('mvReason', 'Motif de la déduction', '', 'text', 'placeholder="Ex. Prestation non réalisée"') +
      menu('mvRate', 'TVA et base restante', rates) +
      menu('mvMode', 'Calcul de la déduction', modes, 'ht') +
      '<label><span id="mvLabel">Montant HT à déduire (€)</span>' +
      '<input id="mvAmount" inputmode="decimal" maxlength="17" autocomplete="off"></label>' +
      '</div><div class="mvHelp"><span id="mvCap"></span>' +
      '<button class="btn" type="button" id="mvUseMax">Utiliser le maximum</button></div>' +
      '<p id="mvTargetHelp" hidden></p>' +
      '<div id="mvCompare" aria-live="polite"></div>' +
      '<div id="mvTargets" class="amountChoices" hidden></div>' +
      '<button class="btn" type="button" id="mvNear" hidden></button>' +
      '<p>La déduction reste sur cette facture. Pour une situation intermédiaire, choisissez « Ajouter un avenant » puis « Moins-value ».</p></div>'
    );
  }
  function verifyNet(inv) {
    // Dernier contrôle sur le journal rejoué, y compris au clic de validation.
    if (!inv.deduction || $('mvMode')?.value !== 'net') return;
    check(inv.due - inv.retained === scaled($('mvAmount').value,2),
      'Le net de la facture diffère de l’objectif. Vérifiez les acomptes et le montant de la retenue.');
  }
  function deductionAmount(showChoices = false) {
    const rate = $('mvRate').value, mode = $('mvMode').value;
    const value = scaled($('mvAmount').value,2);
    if (mode === 'net') {
      const bp = Number(scaled($('retentionRate').value.trim() || '0',2));
      const result = AmountTarget.solve(allowance,rate,value,bp,+$('dueCount').value);
      if (showChoices) AmountTarget.suggestions($('mvTargets'),result,v => {
        $('mvAmount').value = decimal(v);
        updateSale();
      });
      return AmountTarget.exact(result);
    }
    check(value > 0n, 'Indiquez une déduction positive avec deux décimales au maximum.');
    const t = allowance.rates.get(rate);
    check(t?.left > 0n, 'Choisissez le taux de TVA de la prestation déduite.');
    if (mode === 'percent') {
      check(value <= 10000n, 'Le taux de déduction ne peut pas dépasser 100 %.');
      const amount = wasm.progress_at(t.left, Number(value));
      check(amount, 'Cette part représente moins d’un demi-centime HT.');
      return amount;
    }
    if (mode === 'ttc') {
      const amount = BalanceAllowance.fromTTC(allowance,rate,value);
      check(BalanceAllowance.preview(allowance,rate,amount).discountTTC === value,
        'Ce montant TTC ne correspond pas à une déduction HT au centime à ce taux. Ajustez le montant.');
      return amount;
    }
    return value;
  }
  function reviewDeduction() {
    if (!allowance || !$('mvApply') || $('saleKind').value === 'deposit') return;
    const plan = allowance;
    const excess = plan.deposit - plan.gross;
    $('mvExcess').hidden = excess <= 0n;
    $('mvExcess').textContent = excess > 0n ?
      'Après avenant, il reste ' + monetary(plan.deposit) + ' d’acomptes à déduire pour ' +
      monetary(plan.gross) + ' TTC de travaux. Excédent de ' + monetary(excess) +
      '. Vérifiez les imputations avant de poursuivre. Aucun remboursement automatique.' : '';
    if (!$('mvApply').checked) return;
    const mode = $('mvMode').value, rate = $('mvRate').value;
    const bp = Number(scaled($('retentionRate').value.trim() || '0',2));
    const box = $('mvCompare'), maxButton = $('mvUseMax'), near = $('mvNear');
    const use = amount => {
      $('mvMode').value = 'ht';
      $('mvAmount').value = decimal(amount);
      updateSale();
    };
    const netMode = mode === 'net', help = $('mvTargetHelp');
    help.hidden = !netMode;
    help.textContent = '';
    $('mvTargets').hidden = true;
    $('mvTargets').replaceChildren();
    $('mvLabel').textContent = netMode ? 'Net visé hors retenue (€)' : mode === 'percent' ? 'Part du reste HT (%)' :
      mode === 'ttc' ? 'Montant TTC à déduire (€)' : 'Montant HT à déduire (€)';
    box.replaceChildren();
    near.hidden = true;
    maxButton.disabled = true;
    $('mvCap').textContent = '';
    try {
      const count = +$('dueCount').value;
      const max = BalanceAllowance.cap(plan,rate,bp,count);
      $('mvCap').textContent = 'Maximum au solde · ' + monetary(max) + ' HT' +
        (plan.deposit ? ' · Acomptes à déduire ' + monetary(plan.deposit) : '') +
        (bp ? ' · Retenue prise en compte' : '');
      maxButton.disabled = !max;
      maxButton.onclick = () => use(max);
      if (netMode) {
        const before = BalanceAllowance.preview(plan,rate,0n,bp);
        help.textContent = 'Net avant déduction · ' + monetary(before.regular) +
          '. Indiquez la somme des échéances de cette pièce, après acomptes et hors retenue. ' +
          'Les règlements déjà reçus et les autres factures sont exclus.';
      }
      if (!$('mvAmount').value.trim()) return;
      if (mode === 'ttc' && max) {
        const target = scaled($('mvAmount').value,2);
        if (target > 0n) {
          // Une réduction inférieure au maximum peut laisser moins d’un
          // centime par échéance, même si le maximum solde tout.
          const ht = BalanceAllowance.fromTTC(plan,rate,target);
          const nearest = ht && ht <= max && BalanceAllowance.cap(plan,rate,bp,count,ht);
          if (nearest) {
            const actual = BalanceAllowance.preview(plan,rate,nearest,bp).discountTTC;
            if (actual < target) {
              near.textContent = 'Retenir ' + monetary(actual) + ' TTC (' + monetary(nearest) + ' HT)';
              near.hidden = false;
              near.onclick = () => use(nearest);
            }
          }
        }
      }
      const d = deductionAmount(true);
      const p = BalanceAllowance.preview(plan,rate,d,bp);
      box.innerHTML = '<div class="mvFigures">' +
        line('Solde avant déduction TTC',plan.gross) +
        line('Moins-value HT',-d,'mvMinus') +
        line('Réduction TTC',-p.discountTTC,'mvMinus') +
        line('Solde après déduction TTC',p.gross) +
        (netMode ? line('Acomptes déduits',-p.deposit) + line('Retenue différée',-p.held) +
          line('Net des échéances',p.regular,'mvAchieved') : '') + '</div>';
      if (p.deposit > p.gross) {
        const msg = document.createElement('p');
        msg.className = 'error';
        msg.textContent = 'Les acomptes à imputer dépassent le solde de ' + monetary(p.deposit-p.gross) +
          '. Vérifiez le montant avant validation.';
        box.append(msg);
      } else if (p.regular < 0n) {
        const msg = document.createElement('p');
        msg.className = 'error';
        msg.textContent = 'La retenue dépasse le net après acomptes de ' + monetary(-p.regular) + '.';
        box.append(msg);
      }
    } catch (error) {
      box.textContent = error.message;
    }
  }
  function deductionBreakdown(inv) {
    if (!inv.deduction) return '';
    return line('HT avant moins-value de facture', inv.ht + inv.deduction.amount) +
      line('Moins-value · ' + inv.deduction.reason, -inv.deduction.amount, 'mvMinus');
  }
  function restoreStage(e) {
    $('partyCode').value = e.party;
    $('progress').value = decimal(BigInt(e.bps));
    if ($('policy') && e.policy) $('policy').value = e.policy;
    $('dueCount').value = String(e.count);
    $('firstDue').value = maxDate(e.first, $('saleDate').value);
    if (e.retention) {
      $('retentionRate').value = decimal(BigInt(e.retention.bp));
      $('retentionDate').disabled = false;
      $('retentionDate').value = e.retention.date;
      $('retentionDate').dataset.manual = '1';
    }
    if (e.france) {
      $('fr-performed').value = e.france.performed;
      $('fr-reception').value = e.france.reception;
      $('fr-opposed').checked = e.france.opposed;
      if ($('fr-delay')) $('fr-delay').value = String(e.france.delay);
      if ($('fr-earlySale')) $('fr-earlySale').value = e.france.early || '';
    }
    if (e.deduction && $('mvApply')) {
      $('mvApply').checked = true;
      $('mvFields').hidden = false;
      $('mvReason').value = e.deduction.reason;
      $('mvAmount').value = decimal(BigInt(e.deduction.amount));
      $('mvRate').value = e.deduction.rate;
    }
  }
  function transfer(q = doc, kind = 'invoice', pending = '', withdrawn = '') {
    const chain = book.chains.get(q.ref);
    const prior = withdrawn && events.findLast(e => e.ref === withdrawn && e.op === 'progress' && e.quote === q.ref);
    if (chain?.final) {
      const last = [...book.papers.values()]
        .reverse()
        .find((x) => x.quote === q && ['progress', 'invoice'].includes(x.kind));
      return detail(last.ref);
    }
    if (!q.client.trim() || !q.business.trim()) {
      closePanel();
      leave();
      if (q !== doc) useDoc(q);
      changeView('head');
      tell('Renseignez le client et l’entreprise avant le transfert.');
      return;
    }
    activeQuote = q;
    const correction = Versions.correction(q);
    const date = maxDate(day(), q.date, (chain || book.carried.get(q.ref))?.last || '',
      correction?.since || '', prior?.date || '');
    const grouped = marketOf(q.ref);
    const kinds = chain?.progress ? ['progress'] : correction || q.direct ? ['invoice'] :
      grouped ? ['deposit', 'progress'] : ['invoice', 'deposit', 'progress'];
    if (chain?.progress || (grouped && kind === 'invoice')) kind = 'progress';
    if (correction || q.direct) kind = 'invoice';
    dialog(
      correction
        ? 'Facturer la correction de ' + correction.invoice.ref
        : q.direct
          ? 'Valider la facture'
          : 'Transférer le devis ' + q.ref,
      (correction ? Versions.explain(correction) : '') +
        (grouped ? '<p class="notice">Marché ' + esc(grouped.ref) +
          ' · Ce devis conserve ses propres situations et acomptes. Pour solder, choisissez 100 %.</p>' : '') +
        (prior ? '<p class="notice">Reprise de la situation ' + esc(prior.ref) + ' · Contrôlez les cumuls, les dates et les déductions avant validation.</p>' : '') +
        '<p class="contextLine">' +
        esc(q.client) +
        ' · ' +
        esc(q.title) +
        '</p><div class="saleFields">' +
        menu(
          'saleKind',
          'Type de pièce',
          kinds.map((k) => [k, labels[k]]),
          kind,
        ) +
        inp('saleRef', 'N° de pièce') +
        inp('saleDate', 'Date de pièce', date, 'date') +
        inp('partyCode', 'Code tiers', partyOf(q), 'text', chain || book.carried.has(q.ref) || marketParty(q.ref) ? 'readonly' : '') +
        '</div>' +
        '<div id="saleFields" class="saleFields"></div><div id="slEditor" hidden></div><div id="saleDeduction" hidden>' +
        invoiceDeduction(q) + '</div><div id="saleReview"></div>' +
        (!locked(q, false) && !q.direct && !correction ? action('agreement', 'Consigner un accord avant le transfert', q.ref) : '') +
        '<p class="notice">Simulation locale. La validation fige cette pièce et verrouille son devis. Une erreur se corrige ensuite avec le bouton « Corriger » de la facture.</p>',
      'confirmSale',
      correction ? 'Remplacer la facture' : q.direct ? 'Valider la facture' : 'Valider le transfert',
    );
    // Une nouvelle base de TVA peut apparaître avec un avenant. Conserver
    // le motif et le taux choisis, sans réaffecter une déduction en silence.
    function refreshDeduction(base) {
      const old = $('mvApply')?.checked && {
        reason: $('mvReason').value, amount: $('mvAmount').value, rate: $('mvRate').value, mode: $('mvMode').value,
      };
      $('saleDeduction').innerHTML = invoiceDeduction(q, base);
      $('saleDeduction').hidden = !$('mvApply');
      if (old && $('mvApply')) {
        $('mvApply').checked = true;
        $('mvFields').hidden = false;
        $('mvReason').value = old.reason;
        $('mvAmount').value = old.amount;
        $('mvMode').value = old.mode;
        $('mvRate').value = old.rate;
      }
    }
    const draw = () => {
      const type = $('saleKind').value;
      $('saleRef').value = next({ invoice: 'FA', progress: 'ST', deposit: 'AC' }[type]);
      const asked = typeof Texts === 'undefined' ? null : Texts.nextDeposit(q);
      const takes = (chain?.advances || book.advancesOf(q.ref)).some((x) => !x.voided);
      $('saleFields').innerHTML =
        type === 'deposit'
          ? money(
              'depositAmount',
              asked ? 'Acompte versé TTC (€) · ' + asked.label : 'Acompte versé TTC (€)',
              asked ? decimal(asked.amount) : '',
            ) +
            menu('depositMode', 'Mode de règlement', modes, 'Virement') +
            inp('depositMemo', 'Référence du règlement')
          : (type === 'progress'
              ? money('progress', 'Avancement cumulé (%)', chain?.progress ? '100' : '30') +
                (takes
                  ? menu(
                      'policy',
                      'Déduction des acomptes',
                      [
                        ['first', 'Facture unique'],
                        ['proportional', 'Au prorata'],
                      ],
                      chain?.policy || 'first',
                    )
                  : '')
              : '') +
            France.saleFields(q) +
            inp(
              'firstDue',
              'Première échéance',
              maxDate(
                $('saleDate').value,
                q.france?.contract ? Consumer.timeline(wasm, q.france).pay : '',
              ),
              'date',
            ) +
            menu(
              'dueCount',
              'Échéances mensuelles',
              Array.from({ length: 12 }, (_, i) => String(i + 1)),
              '1',
            ) +
            money('retentionRate', 'Retenue de garantie (% du TTC)', '0') +
            inp('retentionDate', 'Libération prévisionnelle', '', 'date', 'disabled');
      $('saleDeduction').hidden = type === 'deposit' || !$('mvApply');
      if ($('retentionDate')) suggestRelease();
      if (prior && type === 'progress') {
        $('saleKind').disabled = true;
        if (prior.extras) refreshDeduction(SalesBook.amend(wasm, q, chain, prior.extras, prior.date).base);
        restoreStage(prior);
      }
      France.suggest('saleKind');
      if ($('policy') && chain?.policy) $('policy').disabled = true;
      if (typeof SituationLines !== 'undefined')
        SituationLines.mount(type === 'progress' ? q : null, chain, updateSale, prior, refreshDeduction);
      updateSale();
    };
    function suggestRelease() {
      const field = $('retentionDate');
      if (!field || field.dataset.manual) return;
      if (q.france) {
        field.value = '';
        return;
      }
      const date = $('saleDate').value;
      field.value = isDate(date) && date < '9999-01-01' ? SalesBook.month(date, 12) : '';
    }
    $('saleKind').onchange = draw;
    modal.querySelector('.content').oninput = (e) => {
      if (e.target.id === 'saleKind') return;
      if (e.target.id === 'mvMode') $('mvAmount').value = '';
      if (e.target.id === 'mvApply') $('mvFields').hidden = !e.target.checked;
      if (e.target.id === 'retentionDate') e.target.dataset.manual = '1';
      if (e.target.id === 'saleDate') suggestRelease();
      if (e.target.id === 'retentionRate')
        $('retentionDate').disabled = scaled(e.target.value, 2) <= 0n;
      if (e.target.id === 'saleDate' && $('firstDue') && $('firstDue').value < e.target.value)
        $('firstDue').value = e.target.value;
      France.suggest(e.target.id);
      updateSale();
    };
    if (typeof Advances !== 'undefined') Advances.mount(q, pending);
    draw();
  }
  function saleEntry() {
    const op = $('saleKind').value;
    const e = {
      op,
      ref: code('saleRef'),
      quote: activeQuote.ref,
      party: code('partyCode'),
      date: $('saleDate').value,
    };
    if (!book.chains.has(e.quote))
      check(sameContact(activeQuote, e.party), 'Adresse client différente pour ce code tiers. Vérifiez le client et le code.');
    if (typeof Advances !== 'undefined') Advances.attach(activeQuote, e);
    if (op === 'deposit') {
      const problem = Consumer.payment(wasm, activeQuote, e.date, true);
      check(!problem, problem);
      return {
        ...e,
        amount: minor('depositAmount'),
        mode: $('depositMode').value,
        memo: $('depositMemo').value,
        cashed: e.date,
      };
    }
    if ($('mvApply')?.checked) {
      e.deduction = {
        reason: $('mvReason').value.trim(),
        amount: String(deductionAmount()),
        rate: $('mvRate').value,
      };
    }
    if (op === 'progress') {
      if ($('slMode')?.checked) Object.assign(e, SituationLines.entry());
      else e.bps = Number(scaled($('progress').value, 2));
      if ($('policy')) e.policy = $('policy').value;
      if (e.policy === 'proportional' && !book.chains.get(e.quote)?.progress)
        e.depositBasis = 'gross';
    }
    const rate = scaled($('retentionRate').value.trim() || '0', 2);
    check(
      rate >= 0n && rate <= 10000n,
      'Saisissez un taux de retenue de 0 à 100 % avec deux décimales au maximum.',
    );
    if (activeQuote.france) {
      check(
        rate <= 500n,
        'Marchés privés concernés · la retenue contractuelle ne peut pas dépasser 5 %.',
      );
      e.france = France.saleValues();
      check(
        !e.france.reception || e.france.reception <= day(),
        'Une réception effective ne peut pas être future. Saisissez plutôt la date prévisionnelle de libération.',
      );
      if (rate && !e.france.reception && !$('retentionDate').value)
        throw Error(
          'Indiquez la réception effective ou une date prévisionnelle de libération, à confirmer.',
        );
    }
    if (rate) e.retention = { bp: Number(rate), date: $('retentionDate').value };
    return { ...e, count: +$('dueCount').value, first: $('firstDue').value };
  }
  function updateSale() {
    $('saleReview').innerHTML = '';
    $('salesError').textContent = '';
    try {
      reviewDeduction();
      const e = saleEntry(),
        previewBook = previewEvents([...events, ...Versions.batch(activeQuote, e)]),
        inv = previewBook.papers.get(e.ref);
      verifyNet(inv);
      const cashIssue = previewBook.receipts.get(e.ref)?.cashIssue;
      check(!cashIssue, cashIssue);
      $('saleReview').innerHTML =
        (inv.quote.france?.kind === 'person' && !inv.quote.france.contract
          ? '<p class="notice">Contrat absent. Le transfert fige le devis et empêchera tout nouveau règlement. Complétez Mentions France avant de continuer.</p>'
          : '') +
        '<div class="billReview">' +
        deductionBreakdown(inv) +
        line(inv.deduction ? 'Net HT' : 'Montant HT', inv.ht) +
        (France.exempt(inv.quote)
          ? '<span>' + esc(France.vatNote(inv.quote, inv.date)) + '</span>'
          : line('TVA', inv.vat)) +
        line(France.exempt(inv.quote) ? 'Total sans TVA facturée' : 'Total TTC', inv.gross) +
        (inv.kind === 'deposit'
          ? line('Encaissé', inv.paid)
          : line('Acomptes déduits', inv.deposit) +
            (inv.retained
              ? line('Retenue différée', inv.retained) +
                line('Hors retenue', inv.due - inv.retained, 'grand')
              : line('Net à payer', inv.due, 'grand'))) +
        (inv.replaces && inv.paid
          ? line('Déjà réglé sur ' + inv.replaces.ref, inv.paid) + line('Reste à payer', inv.balance, 'grand')
          : '') +
        '</div>' +
        Versions.refund(previewBook, inv) +
        (inv.dues.length
          ? data(
              ['Échéance', 'Date', 'Montant TTC'],
              inv.dues.map((d, i) => [
                d.retained ? 'Retenue de garantie' : String(i + 1),
                dateText(d.date),
                monetary(d.amount),
              ]),
            )
          : '') +
        (inv.retained && inv.dues.some((d) => d.pending)
          ? '<p class="notice">Retenue à confirmer · date indicative, hors relance. Vérifiez la réception des travaux et les éventuelles oppositions.</p>'
          : '') +
        (inv.quote.france
          ? '<details class="fr-preflight"><summary>Contrôle France · ' +
            France.review(inv.quote, inv).errors.length +
            ' point(s) à vérifier</summary>' +
            France.report(inv.quote, inv) +
            '</details>'
          : '<small>Simulation libre. Pour préparer les contrôles français, renseignez « Mentions France » sur le devis.</small>');
    } catch (err) {
      msg('salesError', err);
    }
  }
  // FAC-017. Les situations sans profil fiscal ni retenue peuvent être
  // poursuivies en une fois. Le rejeu et l'enregistrement portent sur tout le lot.
  function batchable() {
    const retained = new Set(
      [...book.papers.values()].filter((p) => p.retained).map((p) => p.quote.ref),
    );
    return [...book.chains.values()].filter(
      (c) => c.progress && !c.lineBps && !c.final && !c.quote.france && !retained.has(c.quote.ref),
    );
  }
  function stageEntries(lines, date, due) {
    check(
      isDate(date) && isDate(due) && due >= date,
      'Vérifiez la date de pièce et l’échéance commune.',
    );
    const eligible = new Map(batchable().map((c) => [c.quote.ref, c]));
    const used = new Set(book.refs),
      picked = new Set();
    let n = 1;
    check(lines.length, 'Sélectionnez des situations à poursuivre.');
    return lines.map(({ source, bps }) => {
      const c = eligible.get(source);
      check(
        c && !picked.has(source),
        'Ce devis a déjà été sélectionné ou nécessite un transfert individuel.',
      );
      picked.add(source);
      let ref;
      do {
        ref = 'ST-' + date.slice(0, 4) + '-' + String(n++).padStart(4, '0');
      } while (used.has(ref));
      used.add(ref);
      return {
        op: 'progress',
        quote: source,
        ref,
        date,
        first: due,
        count: 1,
        party: c.party,
        bps,
        ...(c.policy ? { policy: c.policy } : {}),
      };
    });
  }
  function batchForm() {
    const rows = batchable();
    if (!rows.length) {
      show(
        'Poursuivre les situations',
        '<p>Aucune situation simple en cours. Commencez par transférer un devis en situation intermédiaire. Les situations par poste, avec mentions France ou avec retenue se poursuivent individuellement.</p>',
      );
      return;
    }
    const date = rows.reduce((d, c) => maxDate(c.last, d), day());
    dialog(
      'Poursuivre les situations',
      '<p>Seules les situations globales sans profil France ni retenue sont proposées. Chaque ligne sélectionnée créera une pièce indépendante, avec une seule échéance.</p>' +
        '<div class="saleFields">' +
        inp('batchDate', 'Date de pièce', date, 'date') +
        inp('batchDue', 'Échéance', date, 'date') +
        '</div>' +
        data(
          ['Devis', 'Client', 'Précédent', 'Nouveau cumul (%)'],
          rows.map((c) => [
            '<label><input type="checkbox" class="batchCheck" value="' +
              esc(c.quote.ref) +
              '">' +
              esc(c.quote.ref) +
              '</label>',
            esc(c.quote.client),
            decimal(BigInt(c.progress)) + ' %',
            '<input class="batchRate" aria-label="Cumul ' +
              esc(c.quote.ref) +
              '" inputmode="decimal" value="100" maxlength="6">',
          ]),
        ) +
        '<div id="batchPreview" aria-live="polite"></div>',
      'batchSave',
      'Créer les situations',
    );
    const refresh = () => {
      $('batchPreview').innerHTML = '';
      $('salesError').textContent = '';
      try {
        const items = readStage(),
          candidate = previewEvents([...events, ...items]);
        $('batchPreview').innerHTML = data(
          ['Référence', 'Devis', 'Période HT', 'Acompte déduit', 'Net TTC'],
          items.map((e) => {
            const p = candidate.papers.get(e.ref);
            return [esc(p.ref), esc(e.quote), monetary(p.ht), monetary(p.deposit), monetary(p.due)];
          }),
        );
      } catch (error) {
        msg('salesError', error);
      }
    };
    modal.querySelector('.content').oninput = refresh;
  }
  function readStage() {
    return stageEntries(
      [...modal.querySelectorAll('.batchCheck:checked')].map((el) => ({
        source: el.value,
        bps: Number(scaled(el.closest('tr').querySelector('.batchRate').value, 2)),
      })),
      $('batchDate').value,
      $('batchDue').value,
    );
  }
  function commitStage(items) {
    record(items);
    refreshLock();
  }
  function orderedDues() {
    return [...book.dues.values()].filter(d => {
      const i = book.papers.get(d.invoice);
      return !i.canceled && !i.voided;
    }).sort(
      (a, b) =>
        a.date.localeCompare(b.date) ||
        a.issued.localeCompare(b.issued) ||
        a.id.localeCompare(b.id),
    );
  }
  function openItems() {
    return orderedDues().filter((d) => d.balance > 0n);
  }
  function directory(key = 'invoices', preset = 'all') {
    closePanel();
    const invoices = key === 'invoices',
      payments = key === 'payments',
      bank = key === 'remit';
    const name = invoices
      ? 'Factures clients'
      : payments
        ? 'Règlements clients'
        : bank
          ? 'Remises en banque'
          : 'Échéances clients';
    openArea(key, name);
    const filter = invoices
      ? [
          ['all', 'Toutes les pièces'],
          ['invoice', 'Factures directes'],
          ['progress', 'Situations'],
          ['late', 'En retard'],
          ['partial', 'Partiellement réglées'],
          ['retained', 'Retenues ouvertes'],
          ['reversal', 'Avoirs sur acompte'],
          ['canceled', 'Annulées ou remplacées'],
          ['unpaid', 'À régler'],
          ['paid', 'Soldées'],
          ['credit', 'Avoirs'],
          ['deposit', 'Acomptes'],
          ['draft', 'À valider'],
          ...(book.dropped.length ? [['dropped', 'Reprises avant envoi']] : []),
        ]
      : payments
        ? [
            ['all', 'Tous les règlements'],
            ['active', 'Validés'],
            ['void', 'Annulés'],
            ...modes,
            'Avoir',
          ]
        : [
            ['all', 'Toutes'],
            ['unpaid', 'Non soldées'],
            ['late', 'En retard'],
            ['notify', 'À relancer'],
            ['retained', 'Retenues de garantie ouvertes'],
            ['paid', 'Soldées'],
          ];
    $('sales').innerHTML =
      header(
        name,
        (bank
          ? action('prepareBank', 'Nouvelle remise', '', 'btn primary', 'plus')
          : invoices
            ? (doc.direct
                ? ''
                : action(
                    'transferQuote',
                    (book.chains.get(doc.ref)?.final ? 'Facture du devis ' : 'Transférer le devis ') +
                      doc.ref,
                    '',
                    'btn',
                    'file',
                  )) + action('newInvoice', 'Nouvelle facture', '', 'btn primary', 'plus')
            : action('settle', 'Régler', '', 'btn primary', 'plus')) +
          (payments
            ? action('remit', 'Remises en banque')
            : key === 'deadlines'
              ? action('late', 'Relances')
              : '') +
          (invoices
            ? action('markets', 'Marchés multi-devis') +
              action('batchForm', 'Situations groupées', '', 'btn', 'layers') +
              action('collectInvoices', 'Relance groupée') +
              btn('invoicesCsv', 'Exporter', 'download', 'btn', 'title="Toutes les pièces de vente, au format CSV"')
            : '') +
          action('returnQuote', 'Retour au devis'),
      ) +
      (bank
        ? ''
        : '<div class="filterBar">' +
          inp('saleSearch', 'Recherche', '', 'search', 'placeholder="N°, tiers ou chantier…"') +
          menu('saleState', 'État', filter, preset) +
          menu(
            'filterParty',
            'Client',
            [['', 'Tous les clients'], ...[...book.accounts].map(([k, v]) => [k, k + ' · ' + v])],
            '',
          ) +
          menu(
            'filterSite',
            'Chantier',
            [
              ['', 'Tous les chantiers'],
              ...[
                ...new Set([...book.chains.values()].map((c) => c.quote.site)
                  .concat(invoices ? docs.filter(d => d.direct).map(d => d.site) : []).filter(Boolean)),
              ].map((s) => [s, s]),
            ],
            '',
          ) +
          '</div>') +
      (invoices ? InvoiceBatch.tools(inp, menu) : '') +
      '<div class="saleList" id="saleRows"></div><div class="footTotal" id="saleTotals"></div>';
    const batch = invoices && InvoiceBatch.directory({data, link, tag, status, payment, hasPapers: book.papers.size || docs.some(d => d.direct)});
    const renderList = (event) => {
      if (bank) {
        $('saleRows').innerHTML = data(
          ['Bordereau', 'Date', 'Banque', 'Chèques', 'Références', 'Montant'],
          book.remittances
            .slice()
            .reverse()
            .map((b) => [
              esc(b.ref),
              dateText(b.date),
              esc(b.bank),
              b.refs.length,
              b.refs.map((x) => link(x, 'receiptRow')).join(' · '),
              monetary(b.amount),
            ]),
          'Aucune remise de chèques.',
        );
        $('saleTotals').textContent = 'Seuls les chèques disponibles peuvent être regroupés.';
        return;
      }
      const state = $('saleState').value,
        party = $('filterParty').value,
        site = $('filterSite').value,
        q = $('saleSearch').value.toLowerCase().trim();
      if (invoices) {
        const history = state === 'dropped';
        $('ibCount').parentElement.hidden = history;
        for (const id of ['filterParty', 'filterSite', 'ibSort']) $(id).disabled = history;
      }
      const matches = (inv, extra = '') =>
        (!party || inv.party === party) &&
        (!site || inv.quote.site === site) &&
        [
          inv.ref,
          inv.party,
          inv.quote.ref,
          inv.quote.client,
          inv.quote.site,
          inv.quote.title,
          extra,
        ]
          .join(' ')
          .toLowerCase()
          .includes(q);
      const total = (label, n) => '<span>' + label + ' <b>' + monetary(n) + '</b></span>';
      let html, foot, n;
      if (invoices && state === 'dropped') {
        // Un numéro repris peut être réutilisé. Ne jamais le confondre avec
        // la nouvelle facture, ni conserver la sélection du filtre précédent.
        batch([], state, false);
        const from = $('ibFrom').value, until = $('ibUntil').value;
        const list = book.dropped
          .slice()
          .reverse()
          .filter((e) => (!from || e.issued >= from) && (!until || e.issued <= until) &&
            (e.source + ' ' + e.client + ' ' + e.quote + ' ' + e.reason).toLowerCase().includes(q));
        html = data(
          ['Facture', 'Émise le', 'Reprise le', 'Devis', 'Client', 'TTC', 'Motif'],
          list.map((e) => [
            esc(e.source),
            dateText(e.issued),
            dateText(e.date),
            esc(e.quote),
            esc(e.client),
            monetary(e.amount),
            esc(e.reason),
          ]),
          from && until && from > until ? 'Vérifiez les dates de la période.' : 'Aucune reprise pour cette sélection.',
        );
        foot = '<span>Factures corrigées avant leur envoi. Elles ne comptent dans aucun total.</span>';
        n = list.length;
      } else if (invoices) {
        // Un brouillon est ouvrable depuis cette liste, sans être une pièce du journal.
        const drafts = docs.flatMap((d, idx) =>
          d.direct && !book.chains.has(d.ref) && !book.successors.has(d.ref)
            ? [{ kind: 'draft', date: d.date, ref: d.ref, quote: d, idx }] : []);
        const rows = [...drafts, ...[...book.papers.values()].reverse()]
          .filter(i => matches(i, i.kind === 'draft' ? 'Facture directe à valider' : i.label + ' ' + (i.source || '')));
        return batch(rows, state, event?.target?.id === 'ibSort');
      } else if (payments) {
        const list = [...book.receipts.values()]
          .reverse()
          .filter(
            (r) =>
              r.parts.some((p) => matches(book.papers.get(p.invoice), r.ref + ' ' + r.memo)) &&
              (state === 'all' ||
                (state === 'active' && !r.voided) ||
                (state === 'void' && r.voided) ||
                r.mode === state),
          );
        html = data(
          [
            'N° règlement',
            'Date',
            'Encaissement',
            'Tiers',
            'Client',
            'Mode',
            'Référence',
            'Pièces',
            'Montant',
            'État',
          ],
          list.map((r) => [
            link(r.ref, 'receiptRow'),
            dateText(r.date),
            dateText(r.cashed),
            esc(r.party),
            esc(book.accounts.get(r.party)),
            esc(r.mode),
            esc(r.memo || r.credit || '—'),
            [...new Set(r.parts.map((p) => p.invoice))].map((x) => link(x)).join(' · '),
            monetary(r.amount),
            r.voided ? tag('Annulé') : r.bank ? tag('Remis', 'ok') : tag('Validé', 'ok'),
          ]),
          'Aucun règlement pour cette sélection.',
        );
        const cash = list.filter((r) => !r.voided && r.mode !== 'Avoir');
        const scoped = (r) =>
          sum(
            r.parts.filter((p) => matches(book.papers.get(p.invoice), r.ref + ' ' + r.memo)),
            (p) => p.amount,
          );
        foot =
          total(
            'Espèces',
            sum(
              cash.filter((r) => r.mode === 'Espèces'),
              scoped,
            ),
          ) + total('Règlements hors avoirs', sum(cash, scoped));
        n = list.length;
      } else {
        const eligible = FollowUp.reminders(book, supply, day());
        const reminders = state === 'notify' ? eligible : null;
        const list = orderedDues().filter(
          (d) =>
            (!reminders || (late(d) && reminders.has(d.invoice))) &&
            matches(book.papers.get(d.invoice)) &&
            (state === 'all' ||
              (state === 'paid'
                ? !d.balance
                : d.balance > 0n &&
                  (state !== 'late' || late(d)) &&
                  (state !== 'retained' || d.retained))),
        );
        html = data(
          [
            'Facture',
            'Date de pièce',
            'Échéance',
            'Client',
            'Chantier',
            'Montant',
            'Réglé',
            'Reste dû',
            'État',
            '',
          ],
          list.map((d) => {
            const i = book.papers.get(d.invoice);
            return [
              link(d.invoice),
              dateText(d.issued),
              dueLabel(d),
              esc(i.quote.client),
              esc(i.quote.site || i.quote.title),
              monetary(d.amount),
              monetary(d.amount - d.balance),
              monetary(d.balance),
              !d.balance
                ? tag('Soldée', 'ok')
                : d.pending
                  ? tag('À confirmer', 'partial')
                  : late(d)
                    ? tag('En retard', 'late')
                    : tag('Ouverte'),
              (d.balance ? link(d.id, 'payDue', 'Régler') : '') +
                (late(d) && eligible.has(i.ref) ? ' · ' + link(i.ref, 'invoiceMail', sent(i) ? 'Relancer' : 'Envoyer') : '') +
                (reminders ? ' · ' + InvoiceBatch.follow(i.ref) : ''),
            ];
          }),
          state === 'notify' ? 'Aucune échéance à relancer.' :
            state === 'late' ? 'Aucune échéance en retard.' : 'Aucune échéance pour cette sélection.',
        );
        foot =
          (state === 'notify' ? '<small>Sélection pour relance · aucun message envoyé</small>' : '') +
          total(
            'En retard',
            sum(list.filter(late), (d) => d.balance),
          ) +
          total(
            'Reste dû',
            sum(list, (d) => d.balance),
          );
        n = list.length;
      }
      $('saleRows').innerHTML = html;
      $('saleTotals').innerHTML =
        '<small>' +
        n +
        ' résultat' +
        (n > 1 ? 's' : '') +
        '</small><div class="spacer"></div>' +
        foot;
    };
    for (const el of $('sales').querySelectorAll('input,select')) el.oninput = renderList;
    if (invoices) $('ibReset').onclick = () => {
      for (const key of ['saleSearch', 'filterParty', 'filterSite', 'ibFrom', 'ibUntil']) $(key).value = '';
      $('saleState').value = 'all';
      $('ibSort').value = 'recent';
      renderList();
    };
    renderList();
  }
  function detail(ref, tab = 'foot') {
    closePanel();
    const inv = book.papers.get(ref);
    if (!inv) return;
    openArea('invoices', inv.label + ' ' + ref + ' · ' + inv.quote.client);
    selected = ref;
    // Un acompte repris par une nouvelle version suit le devis qui le porte.
    const q = inv.quote,
      home = inv.kind === 'deposit' ? book.holder(inv) : q.ref,
      chain = book.chains.get(home),
      credit = inv.kind === 'credit';
    const retentionDue = inv.dues.find((d) => d.retained && d.balance);
    const tools =
      action('invoices', 'Liste des factures', '', 'btn', 'folder') +
      action('sourceQuote', q.direct ? 'Voir la saisie' : 'Devis ' + q.ref, ref) +
      InvoiceBatch.follow(ref) +
      action('frCheck', 'Contrôle France', ref) +
      action('cabSale', 'Comptabilité', ref, 'btn', 'book') +
      (['invoice', 'progress'].includes(inv.kind)
        ? action('einvoice', 'Dépôt simulé', ref, 'btn', 'upload')
        : '') +
      action('delivery', 'Livraisons client', ref, 'btn', 'truck') +
      (inv.kind === 'progress' ? action('marketStatement', 'Décompte du marché', ref) : '') +
      (marketOf(home) ? action('markets', 'Marché · ' + marketOf(home).ref, home) : '') +
      action('invoicePreview', 'Imprimer / PDF', ref, 'btn', 'print') +
      (inv.voided || inv.canceled
        ? ''
        : action('invoiceMail', sent(inv) &&
          inv.dues.some(late) && FollowUp.invoiceState(inv).ready ? 'Relancer' : 'Envoyer', ref, 'btn', 'upload')) +
      (inv.canceled || inv.voided ? '' : retentionDue && retentionDue.balance === inv.balance
        ? action('payDue', 'Régler la retenue', retentionDue.id, 'btn primary')
        : inv.dues.length && inv.balance
          ? action('settle', 'Régler', ref, 'btn primary')
          : '') +
      Versions.button(inv) +
      (inv.kind === 'deposit' &&
      !inv.voided &&
      !book.receipts.get(ref).bank &&
      book.advancesOf(home).at(-1) === inv
        ? action('reverseDeposit', 'Annuler par avoir', ref)
        : '') +
      (!inv.canceled && inv.dues.length && inv.credited < inv.due
        ? action('newCredit', 'Créer un avoir', ref)
        : '') +
      (inv.kind === 'invoice' ? action('invoiceCopy', 'Dupliquer', ref, 'btn', 'copy') : '') +
      (credit && inv.balance ? action('applyCredit', 'Imputer l’avoir', ref, 'btn primary') : '') +
      (!chain?.final && !inv.voided && ['progress', 'deposit'].includes(inv.kind)
        ? action('continueSale', chain?.progress ? 'Situation suivante' : 'Facturer le solde', ref)
        : '');
    const tabs = [
      ['head', 'En-tête'],
      ['lines', 'Lignes'],
      ['foot', 'Pied'],
      ['history', 'Règlements'],
    ];
    const schedule = inv.dues.length
      ? data(
          ['Échéance', 'Montant TTC', 'Réglé', 'Reste dû'],
          inv.dues.map((d) => [
            dueLabel(d),
            monetary(d.amount),
            monetary(d.amount - d.balance),
            monetary(d.balance),
          ]),
        )
      : '';
    const paid = recordsFor(ref);
    const note = inv.percent
      ? '<p>Avancement cumulé de ' +
        inv.previous +
        ' % à ' +
        inv.percent +
        ' % · Montants de la période' + (inv.extras?.length ? ' · Marché avec avenants' : '') + '</p>'
      : '';
    let content = '';
    if (tab === 'head')
      content =
        grid(
          ['Document', 'Valeur'],
          [
            ['Entreprise', esc(q.business)],
            ['Tiers', esc(inv.party)],
            ['Client', esc(q.client)],
            ['Chantier', esc(q.title)],
            ['Lieu', esc(q.site)],
            ['Date', dateText(inv.date)],
            [q.direct ? 'Saisie d’origine' : 'Devis initial', esc(q.ref)],
            ...(inv.extras || []).map(x => [(x.reduction ? 'Avenant en moins-value ' : 'Avenant ') + esc(x.ref), esc(x.name) + ' · Accord du ' +
                dateText(x.approved) + ' · Réf. interne ' + esc(x.proof)]),
            ['Pièce liée', inv.source ? link(inv.source) : '—'],
            ...(inv.replaces ? [['Remplace', link(inv.replaces.ref) + ' du ' + dateText(inv.replaces.date)]] : []),
            ...(inv.replacedBy ? [['Remplacée par', link(inv.replacedBy)]] : []),
            ...(home !== q.ref ? [['Acompte repris sur', esc(home)]] : []),
            ['Motif', esc(inv.reason || '—')],
            ['Envois', (inv.sent || []).map((x) => dateText(x.date) + (x.to ? ' · ' + esc(x.to) : '')).join('<br>') || 'Aucun envoi noté'],
          ],
        ) +
        France.paper(q, inv) +
        '<p>Pièce de simulation figée après validation. Le bouton « Corriger » la remplace sans ressaisie.</p>';
    if (tab === 'lines')
      content =
        note +
        data(
          ['Désignation', 'Référence', 'Qté marché', 'Unité', 'PU HT', 'Rem.', 'TVA', 'HT période'],
          inv.rows.map((r) => [
            esc(r.name) + (r.toBps == null ? '' : SituationLines.caption(r)),
            esc(r.ref),
            esc(r.q),
            esc(r.unit),
            (r.deduction || r.reduction ? '−' : '') + esc(r.price),
            esc(r.disc),
            esc(France.vatLabel(q, r.tax)),
            monetary(r.net),
          ]),
          esc(inv.label) + ' · ' + monetary(inv.gross),
        );
    if (tab === 'history') content = paid;
    if (tab === 'foot')
      content =
        note +
        '<div class="billColumns"><div><h3>Ventilation de TVA</h3>' +
        (France.exempt(q)
          ? '<p>' + esc(France.vatNote(q, inv.date)) + '</p>'
          : grid(
              ['Taux', 'Base HT', 'TVA', 'Total TTC'],
              inv.taxes.map((t) => [
                esc(t.rate) + ' %',
                monetary(t.ht),
                monetary(t.vat),
                monetary(t.ttc),
              ]),
            )) +
        (inv.advances.length
          ? '<h3>Acomptes associés</h3>' +
            inv.advances.map((a) => link(a.ref) + ' · ' + monetary(a.amount)).join('<br>')
          : '') +
        (inv.source
          ? '<p>Pièce d’origine ' + link(inv.source) + ' · ' + esc(inv.reason) + '</p>'
          : '') +
        (schedule ? '<h3>Échéancier</h3>' + schedule : '') +
        (retentionDue && inv.france
          ? '<p>' + action('frReceipt', 'Suivre la retenue', ref) + '</p>'
          : '') +
        (inv.followup
          ? grid(
              ['Suivi', 'Ancienne date', 'Nouvelle date', 'État', 'Motif'],
              inv.followup.map((x) => [
                dateText(x.date),
                dateText(x.prev),
                dateText(x.release),
                x.opposed ? 'Opposition' : 'Réception déclarée',
                esc(x.reason),
              ]),
            )
          : '') +
        '</div><div class="balanceBox"><h3>' +
        esc(inv.label) +
        ' · ' +
        dateText(inv.date) +
        '</h3>' +
        deductionBreakdown(inv) +
        line('Total HT', inv.ht) +
        (France.exempt(inv.quote)
          ? '<span>' + esc(France.vatNote(inv.quote, inv.date)) + '</span>'
          : line('TVA', inv.vat)) +
        line(France.exempt(inv.quote) ? 'Total sans TVA facturée' : 'Total TTC', inv.gross) +
        (credit
          ? line('Imputé', inv.paid)
          : inv.voided || inv.kind === 'reversal'
            ? line('Montant annulé', inv.gross)
            : line('Acomptes déduits', inv.deposit) +
              line('Net à payer', inv.due) +
              (inv.retained ? line('Dont retenue de garantie', inv.retained) : '') +
              line('Règlements', inv.paid)) +
        '<div class="pair grand"><span>' +
        (credit ? 'Disponible' : 'Reste dû') +
        '</span><b id="invoiceBalance">' +
        monetary(inv.balance) +
        '</b></div></div></div><h3>Historique des règlements</h3>' +
        paid;
    $('sales').innerHTML =
      header(ref + ' · ' + q.title, tools) +
      '<div class="saleTabs">' +
      tabs.map(([k, label]) => action('billTab', label, k, k === tab ? 'chosen' : '')).join('') +
      '<div class="spacer"></div>' +
      status(inv) +
      '</div><div class="billBody">' +
      content +
      '</div><div class="footTotal"><small>Simulation locale · Pièce figée · Ne pas émettre</small></div>';
  }
  function recordsFor(ref) {
    const list = [...book.receipts.values()].filter(
      (r) => r.parts.some((p) => p.invoice === ref) || r.credit === ref,
    );
    return data(
      ['Règlement', 'Date', 'Mode', 'Référence', 'Affecté', 'État'],
      list.map((r) => [
        link(r.ref, 'receiptRow'),
        dateText(r.date),
        esc(r.mode),
        esc(r.memo || r.credit || '—'),
        monetary(
          r.credit === ref
            ? r.amount
            : sum(
                r.parts.filter((p) => p.invoice === ref),
                (p) => p.amount,
              ),
        ),
        r.voided ? 'Annulé' : 'Validé',
      ]),
      'Aucun règlement lié.',
    );
  }
  function payment(ref = '', credit = '', id = '', scope = null) {
    if (ref) {
      const target = book.papers.get(ref);
      check(target && !target.canceled && !target.voided, 'Cette pièce est annulée.');
    }
    // Une sélection ne peut jamais imputer un règlement sur une autre facture.
    const open = openItems().filter(d => !scope || scope.has(d.invoice)),
      owners = [...new Set(open.map((d) => d.party))];
    const initial = book.papers.get(ref || credit)?.party || owners[0];
    check(owners.includes(initial), 'Aucune échéance ouverte pour ce client.');
    draft = { ref, credit, id, scope };
    const party = owners.map((k) => [k, k + ' · ' + book.accounts.get(k)]);
    dialog(
      scope ? 'Régler la sélection · ' + scope.size + ' pièce(s)' : 'Règlements clients · Régler',
      '<div class="saleFields">' +
        menu('payParty', 'Tiers', party, initial) +
        menu('payMode', 'Mode de paiement', [...modes, 'Avoir'], credit ? 'Avoir' : 'Virement') +
        money('payAmount', 'Montant TTC (€)') +
        inp('payDate', 'Date de règlement', day(), 'date') +
        inp('payCashed', 'Date d’encaissement', day(), 'date') +
        inp('payMemo', 'Référence ou commentaire') +
        '<div id="creditBox"></div></div><div class="topline"><h3>Échéances non soldées</h3><div class="spacer"></div>' +
        action('allocate', 'Répartir le montant') +
        '</div><div id="payRows"></div><div id="paySummary" class="billReview"></div><small>La répartition automatique suit la date d’échéance. Les retenues futures ou à confirmer nécessitent une sélection explicite. Les affectations restent modifiables.</small>',
      'confirmPay',
      'Valider le règlement',
    );
    const draw = () => {
      const owner = $('payParty').value;
      if ((ref || credit) && owner !== initial) {
        draft.id = '';
        draft.ref = '';
      } else {
        draft.id = id;
        draft.ref = ref;
      }
      const choices = [...book.papers.values()].filter(
        (i) => i.kind === 'credit' && i.party === owner && i.balance,
      );
      $('creditBox').innerHTML = menu(
        'creditPick',
        'Avoir disponible',
        choices.map((x) => [x.ref, x.ref + ' · ' + monetary(x.balance)]),
        credit,
      );
      const lines = open.filter((d) => d.party === owner);
      $('payDate').value = day();
      const eligible = lines.filter(inTarget);
      const targets = draft.id || draft.ref ? eligible : eligible.slice(0, 1);
      $('payAmount').value = decimal(sum(targets, (d) => d.balance));
      const date = maxDate(day(), ...targets.map((d) => d.last || d.issued));
      $('payDate').value = date;
      $('payCashed').value = date;
      $('payRows').innerHTML = grid(
        ['Facture', 'Pièce du', 'Échéance', 'Chantier', 'Solde', 'Affectation (€)', 'Après'],
        lines.map((d) => [
          esc(d.invoice),
          dateText(d.issued),
          dueLabel(d),
          esc(book.papers.get(d.invoice).quote.site || '—'),
          monetary(d.balance),
          '<input class="allocation" inputmode="decimal" maxlength="17" aria-label="Affectation ' +
            esc(d.id) +
            '" data-due="' +
            esc(d.id) +
            '" value="0,00">',
          '—',
        ]),
      );
      $('creditPick').onchange = changeMode;
      changeMode();
    };
    function changeMode() {
      const using = $('payMode').value === 'Avoir';
      $('creditBox').hidden = !using;
      $('payCashed').disabled = using;
      if (using) {
        const av = book.papers.get($('creditPick').value);
        if (av) $('payDate').value = maxDate($('payDate').value, av.date);
        const target = sum(
          open.filter((d) => d.party === $('payParty').value && inTarget(d)),
          (d) => d.balance,
        );
        $('payAmount').value = av ? decimal(wasm.allocation(av.balance, target)) : '';
      }
      allocate();
    }
    $('payParty').onchange = draw;
    $('payMode').onchange = changeMode;
    $('payDate').oninput = () => {
      if ($('payCashed').value < $('payDate').value) $('payCashed').value = $('payDate').value;
      const fields = allocationFields();
      if (!fields.some((el) => el.dataset.manual)) return allocate();
      for (const el of fields) {
        const d = book.dues.get(el.dataset.due);
        if (!el.dataset.manual && d.retained && !inTarget(d)) el.value = '0,00';
      }
      paymentSummary();
    };
    $('payAmount').oninput = allocate;
    $('payRows').oninput = (e) => {
      e.target.dataset.manual = '1';
      paymentSummary();
    };
    draw();
  }
  function allocationFields() {
    return [...modal.querySelectorAll('.allocation')];
  }
  function inTarget(d) {
    if (draft.id) return d.id === draft.id;
    if (draft.scope && !draft.scope.has(d.invoice)) return false;
    if (d.retained && (d.pending || d.date > $('payDate').value)) return false;
    return !!draft.scope || !draft.ref || d.invoice === draft.ref;
  }
  function allocate() {
    let rest = scaled($('payAmount').value, 2);
    const fields = allocationFields();
    // Depuis une fiche, la répartition ne déborde jamais vers une autre pièce.
    for (const el of fields) {
      const d = book.dues.get(el.dataset.due);
      const part = rest > 0n && inTarget(d) ? wasm.allocation(rest, d.balance) : 0n;
      delete el.dataset.manual;
      el.value = decimal(part);
      rest -= part;
    }
    paymentSummary();
  }
  function paymentSummary() {
    let applied = 0n;
    const amount = scaled($('payAmount').value, 2);
    $('salesError').textContent = '';
    for (const el of allocationFields()) {
      const d = book.dues.get(el.dataset.due),
        n = scaled(el.value || '0', 2);
      const q = book.papers.get(d.invoice).quote;
      const issue =
        n > 0n &&
        (Consumer.payment(wasm, q, $('payDate').value) ||
          France.cashIssue(q, $('payMode').value, book.chains.get(q.ref).base.gross, amount));
      if (issue && !$('salesError').textContent)
        $('salesError').textContent = d.invoice + ' · ' + issue;
      const bad = n < 0n || n > d.balance || !!issue;
      el.setAttribute('aria-invalid', String(bad));
      el.closest('tr').classList.toggle('allocated', n > 0n && !bad);
      el.closest('td').nextElementSibling.textContent = bad ? '—' : monetary(d.balance - n);
      if (n >= 0n) applied += n;
    }
    $('paySummary').innerHTML =
      line('Affecté', applied) +
      line('Écart à répartir', amount >= 0n ? amount - applied : null, 'grand');
  }
  function paymentEvent() {
    const credit = $('payMode').value === 'Avoir',
      date = $('payDate').value;
    const parts = allocationFields()
      .map((el) => ({ id: el.dataset.due, amount: String(scaled(el.value || '0', 2)) }))
      .filter((x) => x.amount !== '0');
    if (draft.scope)
      check(parts.every(p => draft.scope.has(book.dues.get(p.id)?.invoice)), 'Échéance hors de la sélection.');
    return {
      op: 'payment',
      ref: next('RG'),
      date,
      cashed: credit ? date : $('payCashed').value,
      mode: $('payMode').value,
      party: $('payParty').value,
      amount: minor('payAmount'),
      credit: credit ? $('creditPick').value : '',
      memo: $('payMemo').value.trim(),
      parts,
    };
  }
  function receipt(ref) {
    const r = book.receipts.get(ref);
    show(
      'Règlement ' + ref,
      '<p><b>' +
        esc(book.accounts.get(r.party)) +
        '</b> · ' +
        esc(r.mode) +
        ' · ' +
        monetary(r.amount) +
        '</p><p>Règlement le ' +
        dateText(r.date) +
        ' · Encaissement le ' +
        dateText(r.cashed) +
        '</p><p>' +
        esc(r.memo) +
        '</p>' +
        (receiptIssue(book, r) ? '<p class="error">' + esc(receiptIssue(book, r)) + '</p>' : '') +
        grid(
          ['Facture', 'Échéance', 'Montant imputé'],
          r.parts.map((p) => [
            link(p.invoice),
            p.id ? dateText(book.dues.get(p.id).date) : 'Acompte',
            monetary(p.amount),
          ]),
        ) +
        (r.voided
          ? '<p>Annulé par ' + esc(r.voided) + ' · ' + esc(r.reason) + '</p>'
          : r.parts.some(p => book.papers.get(p.invoice)?.canceled) || book.papers.get(r.credit)?.full
            ? '<p>Règlement lié à une correction de facture. Consultez la pièce de remplacement.</p>'
          : r.bank
            ? '<p>Bordereau ' + esc(r.bank) + '</p>'
            : r.op === 'deposit'
              ? '<p>La correction passe par la facture d’acompte.</p>'
              : action('cancelPayment', 'Annuler le règlement', ref, 'btn danger')),
    );
  }
  function adjustment(op, ref, returnRef = '') {
    const r = op === 'void' ? book.receipts.get(ref) : book.papers.get(ref);
    if (op === 'void') check(
      !r.parts.some(p => book.papers.get(p.invoice)?.canceled) && !book.papers.get(r.credit)?.full,
      'Ce règlement est lié à une correction de facture.',
    );
    draft = { op, ref, returnRef };
    const label =
      op === 'void'
        ? 'Annuler le règlement'
        : op === 'reversal'
          ? 'Annuler l’acompte par avoir'
          : 'Créer un avoir';
    const date = maxDate(
      day(),
      r.date,
      op === 'reversal'
        ? (book.chains.get(book.holder(r)) || book.carried.get(book.holder(r)))?.last || ''
        : '',
    );
    dialog(
      label + ' · ' + ref,
      '<div class="saleFields">' +
        inp('adjDate', 'Date', date, 'date') +
        (op === 'credit'
          ? money('adjAmount', 'Montant TTC (€)', decimal(r.due - r.credited))
          : '') +
        inp('reason', 'Motif obligatoire') +
        '</div><p class="notice">' +
        (op === 'credit'
          ? 'L’avoir sera disponible pour régler une échéance du même tiers. Vous devez ensuite l’imputer.'
          : op === 'void'
            ? 'Les échéances seront réouvertes. L’opération d’origine restera dans le journal.'
            : 'Le versement sera annulé dans la simulation. Aucun remboursement bancaire ne sera effectué.') +
        '</p>',
      'confirmAdj',
      label,
    );
  }
  function confirmAdjustment() {
    const { op, ref } = draft,
      i = book.papers.get(ref);
    const e = {
      op,
      source: ref,
      ref: next(op === 'void' ? 'AN' : 'AV'),
      date: $('adjDate').value,
      reason: $('reason').value.trim(),
    };
    if (op !== 'void') {
      e.party = i.party;
      e.quote = op === 'reversal' ? book.holder(i) : i.quote.ref;
    }
    if (op === 'credit') e.amount = minor('adjAmount');
    if (draft.returnRef) e.returnRef = draft.returnRef;
    commit(e);
    if (op === 'void') directory('payments');
    else detail(e.ref);
  }
  function prepareBank() {
    const list = [...book.receipts.values()].filter(
      (r) => r.mode === 'Chèque' && !r.bank && !r.voided,
    );
    check(list.length, 'Aucun chèque disponible à remettre.');
    dialog(
      'Remise de chèques',
      '<div class="saleFields">' +
        inp('bankName', 'Banque') +
        inp('bankDate', 'Date de remise', day(), 'date') +
        '</div>' +
        grid(
          ['Sélection', 'Règlement', 'Encaissement', 'Client', 'Montant'],
          list.map((r) => [
            '<input type="checkbox" class="bankItem" value="' +
              esc(r.ref) +
              '" aria-label="Inclure ' +
              esc(r.ref) +
              '" ' +
              (r.cashed <= day() ? 'checked' : '') +
              '>',
            esc(r.ref),
            dateText(r.cashed),
            esc(book.accounts.get(r.party)),
            monetary(r.amount),
          ]),
        ) +
        '<div id="bankSum"></div><small>Bordereau de simulation. Aucun ordre bancaire ne sera transmis.</small>',
      'confirmBank',
      'Valider la remise',
    );
    const update = () =>
      ($('bankSum').innerHTML = line(
        'Total de la remise',
        sum(checked(), (k) => book.receipts.get(k).amount),
        'grand',
      ));
    modal.querySelector('.content').onchange = update;
    update();
  }
  const checked = () => [...modal.querySelectorAll('.bankItem:checked')].map((el) => el.value);
  function printContent() {
    if (!screen) return null;
    if (modal.open && $('ibSheets')) return $('ibSheets').innerHTML;
    if (!selected) return 'Ouvrez une facture pour en imprimer la simulation.';
    return invoiceSheet(book.papers.get(selected));
  }
  function handle(k, el) {
    const key = el?.dataset.key;
    try {
      switch (k) {
        case 'returnQuote':
          leave();
          break;
        case 'sourceQuote': {
          const q = book.papers.get(key).quote;
          useDoc(q);
          break;
        }
        case 'batchForm':
          batchForm();
          break;
        case 'batchSave':
          commitStage(readStage());
          directory('invoices');
          break;
        case 'transferQuote':
          transfer();
          break;
        case 'transferIndex':
          transfer(docs[+key]);
          break;
        case 'deposit':
          transfer(doc, 'deposit');
          break;
        case 'continueSale': {
          const paper = book.papers.get(key);
          transfer(paper.kind === 'deposit' ? docs.find((q) => q.ref === book.holder(paper)) : paper.quote);
          break;
        }
        case 'confirmSale': {
          const e = saleEntry(),
            list = Versions.batch(activeQuote, e);
          record(list, list.length > 1, candidate => verifyNet(candidate.papers.get(e.ref)));
          render();
          detail(e.ref);
          break;
        }
        case 'invoices':
        case 'payments':
        case 'remit':
          directory(k);
          break;
        case 'deadlines':
          directory(k, 'unpaid');
          break;
        case 'late':
          directory('deadlines', 'notify');
          break;
        case 'invoiceRow':
          detail(key);
          break;
        case 'receiptRow':
          receipt(key);
          break;
        case 'billTab':
          detail(selected, key);
          break;
        case 'frReceipt': {
          const inv = book.papers.get(key);
          dialog(
            'Suivi de la retenue · ' + inv.ref,
            '<div class="saleFields">' +
              inp('fr-actual', 'Date effective de réception', inv.france.reception, 'date') +
              menu(
                'fr-hold',
                'Opposition notifiée',
                [
                  ['unknown', 'À préciser'],
                  ['yes', 'Oui'],
                  ['no', 'Non ou levée'],
                ],
                inv.france.opposed ? 'yes' : 'unknown',
              ) +
              inp('fr-reason', 'Motif du suivi') +
              '</div><p id="fr-marker" class="notice"></p><p>Le suivi ne déclenche aucun versement. En cas d’opposition, la retenue reste hors relance.</p>',
            'frRecord',
            'Enregistrer le suivi',
          );
          const mark = () => {
            const date = France.release(wasm, $('fr-actual').value);
            $('fr-marker').textContent = date
              ? 'Anniversaire de réception · ' + dateText(date)
              : 'Renseignez la réception des travaux.';
          };
          $('fr-actual').oninput = mark;
          mark();
          break;
        }
        case 'frRecord': {
          const current = selected;
          check($('fr-hold').value !== 'unknown', 'Précisez la situation de l’opposition.');
          commit({
            op: 'reception',
            source: current,
            ref: next('RE'),
            date: day(),
            reception: $('fr-actual').value,
            opposed: $('fr-hold').value === 'yes',
            reason: $('fr-reason').value.trim(),
          });
          detail(current);
          break;
        }
        case 'frCheck': {
          const inv = book.papers.get(key);
          show('Contrôle France · ' + inv.ref, France.report(inv.quote, inv));
          break;
        }
        case 'invoicePreview':
          show(
            'Aperçu de la simulation',
            invoiceSheet(book.papers.get(key)),
            'printBill',
            'Imprimer / PDF',
            true,
          );
          break;
        case 'printBatch':
          check(modal.open && $('ibSheets'), 'Rouvrez la sélection.');
          $('paper').innerHTML = printContent();
          window.print();
          break;
        case 'printBill':
          $('paper').innerHTML = printContent();
          closePanel();
          window.print();
          break;
        case 'settle':
          payment(key);
          break;
        case 'payDue':
          payment(book.dues.get(key).invoice, '', key);
          break;
        case 'allocate':
          allocate();
          break;
        case 'confirmPay': {
          const e = paymentEvent();
          commit(e);
          if (selected) detail(selected);
          else directory('payments');
          break;
        }
        case 'cancelPayment':
          adjustment('void', key);
          break;
        case 'reverseDeposit':
          adjustment('reversal', key);
          break;
        case 'newCredit':
          adjustment('credit', key, el?.dataset?.returnRef);
          break;
        case 'applyCredit':
          payment('', key);
          break;
        case 'confirmAdj':
          confirmAdjustment();
          break;
        case 'prepareBank':
          prepareBank();
          break;
        case 'confirmBank':
          commit({
            op: 'bank',
            ref: next('BQ'),
            date: $('bankDate').value,
            bank: $('bankName').value.trim(),
            refs: checked(),
          });
          directory('remit');
          break;
        case 'backup':
          backup();
          break;
        case 'restoreLedger':
          confirmRestore();
          break;
        default:
          return false;
      }
    } catch (err) {
      msg('salesError', err);
    }
    return true;
  }
  return {
    handle,
    stageEntries,
    partyOf,
    commitStage,
    extended,
    transfer,
    leave,
    serialize,
    storage,
    pack,
    unpack,
    load,
    init,
    receiptIssue,
    protect,
    locked,
    refreshLock,
    inspectArchive,
    printContent,
    openArea,
    directory,
    detail,
    marketOf,
    markets: () => markets,
    saveMarkets,
    ops: () => operations,
    supply: () => supply,
    postSupply,
    saveOps,
    snapshot: () => book,
    record,
    next,
    preview: (list) => previewEvents([...events, ...list]),
    onscreen: () => screen,
    active: () => !!screen,
  };
})();
