'use strict';
// Le dossier persiste les pièces et les imputations en centimes décimaux.
// Un rejeu complet construit les soldes. Aucun solde importé n'est utilisé.
const SalesBook = (() => {
  const MAX = 9007199254740991n;
  const labels = {
    invoice: 'Facture directe',
    progress: 'Situation de travaux',
    deposit: 'Facture d’acompte',
    credit: 'Avoir client',
    reversal: 'Avoir sur acompte',
  };
  const modes = ['Virement', 'Chèque', 'Carte bancaire', 'Espèces', 'Prélèvement'];
  const check = (v, m = 'Dossier de ventes invalide.') => {
    if (!v) throw new Error(m);
  };
  const sum = (xs, f = (x) => x) => xs.reduce((s, x) => s + f(x), 0n);
  const isDate = (s) =>
    typeof s === 'string' &&
    /^[1-9]\d{3}-\d\d-\d\d$/.test(s) &&
    Number.isFinite(Date.parse(s)) &&
    new Date(s).toISOString().slice(0, 10) === s;
  const note = (s) => typeof s === 'string' && s.length <= 240;
  const code = (s) => typeof s === 'string' && /^[A-Z0-9][A-Z0-9._-]{0,31}$/.test(s);
  const cents = (s) => {
    check(
      typeof s === 'string' && /^[1-9]\d{0,15}$/.test(s) && BigInt(s) <= MAX,
      'Saisissez un montant positif avec deux décimales au maximum.',
    );
    return BigInt(s);
  };
  function month(first, i) {
    const d = new Date(first),
      n = d.getUTCDate();
    d.setUTCDate(1);
    d.setUTCMonth(d.getUTCMonth() + i + 1);
    d.setUTCDate(0);
    d.setUTCDate(Math.min(n, d.getUTCDate()));
    const date = d.toISOString().slice(0, 10);
    check(isDate(date), 'Échéance hors limites.');
    return date;
  }
  function splitTaxes(w, base, from, to) {
    // Découpage par cumuls. La part de TVA et la base HT restent additives
    // même pour plusieurs acomptes de quelques centimes.
    const gross = sum(base, (t) => t.ttc);
    check(from >= 0n && to <= gross && to > from, 'Montant supérieur au solde disponible.');
    let left = gross,
      low = from,
      high = to;
    return base
      .filter((t) => t.ttc > 0n)
      .map((t) => {
        const at = (n) => w.prorata(n, 0n, t.ttc, left);
        const a = at(low),
          b = at(high);
        low -= a;
        high -= b;
        left -= t.ttc;
        const ht = w.prorata(t.ht, a, b, t.ttc);
        check(a >= 0n && b >= a && ht >= 0n && ht <= b - a, 'Ventilation impossible.');
        return { rate: t.rate, ht, vat: b - a - ht, ttc: b - a };
      })
      .filter((t) => t.ttc > 0n);
  }
  // MV-002. L’utilisateur saisit une valeur HT positive. La ligne présentée
  // au client et la base taxable portent le signe de la déduction.
  function checkDeduction(item) {
    check(
      item && typeof item === 'object' && !Array.isArray(item) &&
        Object.keys(item).length === 3 &&
        ['reason', 'rate', 'amount'].every((k) => Object.hasOwn(item, k)) &&
        vat.includes(item.rate),
      'Choisissez le taux de TVA de la prestation déduite.',
    );
    check(
      typeof item.reason === 'string' && item.reason.length && item.reason.length <= 140 &&
        item.reason.trim() === item.reason && !/[\x00-\x1f\x7f]/.test(item.reason),
      'Indiquez le motif de la moins-value en 140 caractères maximum.',
    );
    return cents(item.amount);
  }
  // Répartir au centime par taux avant tout calcul d’avancement. Les études
  // de situation et les factures doivent partir des mêmes postes nets.
  function allocate(q, rows) {
    const byRate = new Map();
    for (const item of q.deductions || []) {
      const amount = checkDeduction(item);
      byRate.set(item.rate, (byRate.get(item.rate) || 0n) + amount);
    }
    for (const [rate, amount] of byRate) {
      const scope = rows.filter((x) => x.tax === rate);
      const base = sum(scope, (x) => BigInt(x.row.net));
      check(amount <= base, 'La moins-value dépasse le montant HT retenu au même taux sur le devis.');
      let used = 0n, prior = 0n;
      for (const { row } of scope) {
        const original = BigInt(row.net);
        used += original;
        const next = (used * amount + base / 2n) / base;
        row.net = String(original - (next - prior));
        prior = next;
      }
    }
  }
  function deductionLine({ rate, reason }, amount, invoice = false) {
    return {
      deduction: true,
      name: 'Moins-value · ' + reason,
      group: invoice ? 'Moins-value sur cette facture' : 'Moins-values',
      ref: 'MV',
      unit: 'forfait',
      q: '1',
      price: String(amount / 100n) + ',' + String(amount % 100n).padStart(2, '0'),
      disc: '0',
      tax: rate,
      net: -amount,
    };
  }
  function quotation(w, q) {
    check(
      q && q.client.trim() && q.business.trim(),
      'Complétez le client et l’entreprise dans l’en-tête du devis.',
    );
    w.reset();
    const rows = [];
    for (const g of q.groups) {
      if (g.option) continue;
      for (const r of g.rows) {
        if (r.option) continue;
        const net = w.add(
          scaled(r.q, 3),
          scaled(r.price, 2),
          scaled(r.disc, 2),
          scaled(France.tax(q, r), 2),
          0,
        );
        check(net >= 0n && r.name.trim(), 'Vérifiez les lignes retenues du devis.');
        rows.push({
          name: r.hidden ? 'Prestation incluse' : r.name,
          group: r.hidden ? 'Travaux' : g.name,
          ref: r.hidden ? '' : r.ref,
          unit: r.hidden ? '' : r.unit,
          q: r.hidden ? '' : r.q,
          price: r.hidden ? '' : r.price,
          disc: r.hidden ? '' : r.disc,
          tax: France.tax(q, r),
          net,
          ...(r.detail && !r.hidden ? { detail: r.detail } : {}),
          ...(typeof Texts !== 'undefined' && Texts.isText(r) ? { note: true } : {}),
        });
      }
    }
    if (Object.hasOwn(q, 'deductions')) {
      check(Array.isArray(q.deductions) && q.deductions.length <= 30, 'Liste de moins-values du devis invalide.');
      if (q.deductions.length) {
        const portions = rows.map(({ tax, net }) => ({ tax, row: { net } }));
        allocate(q, portions);
        rows.forEach((r, i) => { r.share = r.net - BigInt(portions[i].row.net); });
      }
      for (const item of q.deductions) {
        const amount = BigInt(item.amount);
        check(
          w.deduct(amount, scaled(item.rate, 2)) === 0n,
          'La moins-value dépasse le montant HT retenu au même taux sur le devis.',
        );
        rows.push(deductionLine(item, amount));
      }
    }
    const gross = w.total(0, 2);
    check(gross > 0n, 'Le total TTC doit être positif, hors options.');
    const taxes = period(rows, 0, 10000).taxes;
    check(sum(taxes, (t) => t.ttc) === gross, 'Les montants du devis ne concordent pas.');
    return { rows, gross, taxes };
  }
  // BigInt tronque vers zéro. Arrondir les réductions en valeur absolue
  // pour restituer aussi le dernier centime à 100 %.
  const at = (n, p) => n < 0n ? -at(-n, p) : (n * BigInt(p) + 5000n) / 10000n;
  const isPost = (r) => !r.note && !r.deduction;
  // FAC-013. Les prix saisis restent positifs. Le marqueur explicite de
  // réduction fixe le signe, aucun montant fourni ne remplace le calcul.
  function extraRows(w, q, additions, date, earlier = []) {
    check(Array.isArray(additions) && additions.length + earlier.length <= 50,
      'Le marché accepte au maximum 50 postes d’avenant.');
    const keys = ['ref', 'name', 'q', 'unit', 'price', 'tax', 'approved', 'proof'];
    const clean = (s, n) => s && s.length <= n && s === s.trim() && !/[\x00-\x1f\x7f]/.test(s);
    const refs = new Set(earlier.map(x => x.ref));
    return Array.from(additions, x => {
      check(x && typeof x === 'object' && !Array.isArray(x) &&
        Object.keys(x).length === keys.length + (Object.hasOwn(x, 'reduction') ? 1 : 0) &&
        (!Object.hasOwn(x, 'reduction') || x.reduction === true) &&
        keys.every(k => Object.hasOwn(x, k) && typeof x[k] === 'string'),
        'Les données du poste d’avenant sont incomplètes ou incorrectes.');
      check(code(x.ref) && !refs.has(x.ref),
        'Choisissez une référence d’avenant unique sur ce devis, de 1 à 32 caractères.');
      refs.add(x.ref);
      check(clean(x.name, 220) && units.includes(x.unit),
        'Indiquez la désignation et l’unité du poste d’avenant.');
      check(clean(x.proof, 240) && isDate(x.approved) && isDate(date) &&
        (!q || x.approved >= q.date) && x.approved <= date,
        'Indiquez la référence de l’accord et sa date, entre le devis et la situation.');
      check(vat.includes(x.tax) && (!q || x.tax === France.tax(q, x)),
        'Vérifiez le taux de TVA de l’avenant et le régime du devis.');
      const qty = scaled(x.q, 3), price = scaled(x.price, 2);
      check(clean(x.q, 17) && clean(x.price, 17) && qty > 0n && price > 0n,
        'La quantité et le prix de l’avenant doivent être positifs, avec 3 et 2 décimales au maximum.');
      const net = w.variant_net(qty, price, 0n);
      check(net > 0n, 'Montant HT d’avenant nul ou hors limites.');
      return {
        amendment: x.ref, group: (x.reduction ? 'Avenant en moins-value · ' : 'Avenant · ') + x.ref, ref: x.ref,
        name: x.name, q: x.q, unit: x.unit, price: x.price, disc: '0', tax: x.tax,
        ...(x.reduction ? { reduction: true, net: -net } : { net }),
      };
    });
  }
  // Limite à ce qui reste à facturer par taux, après remises et
  // réductions antérieures, y compris leurs parts encore à imputer.
  function remainingByRate(rows, rates) {
    const amounts = new Map();
    let i = 0;
    for (const r of rows) {
      if (!isPost(r)) continue;
      const net = r.net - (r.share || 0n);
      amounts.set(r.tax, (amounts.get(r.tax) || 0n) + net - at(net, rates[i++]));
    }
    return amounts;
  }
  function reductionLimit(w, q, chain, rate) {
    const { rows } = chain?.base || quotation(w, q);
    const rates = chain?.lineBps || rows.filter(isPost).map(() => chain?.progress || 0);
    return remainingByRate(rows, rates).get(rate) || 0n;
  }
  // La remise et les moins-values d'origine ne sont jamais redistribuées
  // aux avenants. Ceux-ci partent de zéro même après un premier taux global.
  function amend(w, q, chain, additions, date) {
    const original = chain?.base || quotation(w, q);
    const earlier = chain?.extras || [];
    const prior = chain?.lineBps?.slice() || original.rows.filter(isPost).map(() => chain?.progress || 0);
    const added = extraRows(w, q, additions, date, earlier);
    if (!added.length)
      return { base: original, prior, previous: chain?.progress || 0, extras: earlier.slice() };
    check(!chain?.final && !q.direct && prior.length + added.length <= 1500,
      'Ajoutez l’avenant sur un devis non soldé, dans la limite de 1 500 postes retenus.');
    if (added.some(r => r.reduction)) {
      // Un complément proposé en même temps ne relève pas le plafond.
      const limits = remainingByRate(original.rows, prior);
      for (const r of added) {
        if (!r.reduction) continue;
        const left = (limits.get(r.tax) || 0n) + r.net;
        check(left >= 0n, 'La réduction dépasse le reste HT à facturer au même taux de TVA.');
        limits.set(r.tax, left);
      }
    }
    const rows = [...original.rows, ...added];
    const { taxes } = period(rows, 0, 10000);
    const gross = sum(taxes, t => t.ttc);
    check(gross > 0n && gross <= MAX, 'Montant TTC du marché révisé hors limites.');
    prior.push(...added.map(() => 0));
    // Changer le dénominateur peut faire baisser le taux d'ensemble, jamais
    // le cumul monétaire déjà facturé ni l'avancement d'un poste existant.
    const previous = lineProgress(rows, prior);
    const extras = [...earlier, ...additions.map(x => ({ ...x }))];
    return { base: { rows, gross, taxes }, prior, previous, extras };
  }
  // FAC-011. Le pourcentage de synthèse est un indicateur. Ne jamais le
  // réappliquer au marché pour reconstruire les montants des postes.
  function lineProgress(rows, rates, previous = 0) {
    const posts = rows.filter(isPost);
    check(Array.isArray(rates) && rates.length === posts.length, 'Avancement manquant ou en trop par poste.');
    let total = 0n, done = 0n, final = true;
    for (const [i, r] of posts.entries()) {
      const p = rates[i];
      check(Number.isInteger(p) && p >= 0 && p <= 10000, 'Chaque avancement doit être compris entre 0 et 100 %.');
      const net = r.net - (r.share || 0n);
      total += net;
      done += at(net, p);
      if (net && p !== 10000) final = false;
    }
    if (posts.some(r => r.reduction))
      check([...remainingByRate(rows, rates).values()].every(n => n >= 0n),
        'Le cumul dépasse le marché révisé à ce taux de TVA. Augmentez la part de réduction imputée.');
    if (final) return 10000;
    if (!done) return 0;
    check(done < total, 'Le marché est déjà atteint au centime. Terminez les postes à 100 %.');
    // Après une situation globale, les arrondis par poste peuvent faire perdre
    // quelques centièmes au taux affiché. Les contrôles de progression réelle
    // portent séparément sur chaque poste et sur le HT de la période.
    return Math.max(previous, 1, Math.min(9999, Number((done * 10000n + total / 2n) / total)));
  }
  // FAC-012. Réintégrer la part des moins-values de chaque poste puis
  // l'afficher en déduction au même taux. Si une situation globale a déjà
  // été émise, figer ses arrondis et ne répartir que les parts restantes.
  function lineBounds(rows, rates, anchor, seed, final) {
    const portions = new Map(), values = [];
    let j = 0;
    for (const [i, r] of rows.entries()) {
      if (!isPost(r)) continue;
      const p = rates[j++], share = r.share || 0n, net = r.net - share;
      values[i] = at(net, p);
      if (!share) continue;
      const prior = seed ? seed[i].net - at(net, anchor) : 0n;
      const rest = share - prior, span = BigInt(10000 - anchor);
      const part = final ? rest : (rest * BigInt(p - anchor) + span / 2n) / span;
      values[i] += prior + part;
      const bucket = portions.get(r.tax) || { total: 0n, done: 0n };
      bucket.total += rest;
      bucket.done += part;
      portions.set(r.tax, bucket);
    }
    for (const [i, r] of rows.entries()) {
      if (!r.deduction) continue;
      const bucket = portions.get(r.tax);
      const prior = seed ? -seed[i].net : 0n;
      const rest = -r.net - prior;
      const part = rest ? (rest * bucket.done + bucket.total / 2n) / bucket.total : 0n;
      values[i] = -prior - part;
      bucket.total -= rest;
      bucket.done -= part;
    }
    return values;
  }
  function period(rows, from, to, deduction, detail) {
    const bases = new Map(), portions = new Map();
    let low, high, j = 0;
    if (detail) {
      const { prior, rates, anchor } = detail;
      const seed = anchor ? period(rows, 0, anchor).rows : null;
      low = lineBounds(rows, prior, anchor, seed, false);
      high = lineBounds(rows, rates, anchor, seed, to === 10000);
    } else for (const r of rows) {
      if (!r.deduction) continue;
      const p = portions.get(r.tax) || { total: 0n, start: 0n, end: 0n };
      p.total += -r.net;
      p.start += at(-r.net, from);
      p.end += at(-r.net, to);
      portions.set(r.tax, p);
    }
    const lines = rows.map(({ share = 0n, ...r }, i) => {
      // Un texte libre n’ouvre aucune base de TVA.
      if (r.note) return { ...r, net: 0n };
      let a, b;
      if (detail) {
        a = low[i];
        b = high[i];
        if (!r.deduction) {
          if (share && r.net === share) r.offsetOnly = true;
          r.fromBps = detail.prior[j];
          r.toBps = detail.rates[j++];
        }
      } else if (r.deduction) {
        a = -at(-r.net, from);
        b = -at(-r.net, to);
      } else {
        a = at(r.net - share, from);
        b = at(r.net - share, to);
        if (share) {
          // Réintégrer la part des moins-values affichées séparément.
          // Répartir le reliquat garantit des cumuls croissants, même si
          // plusieurs postes atteignent un demi-centime à la même étape.
          const p = portions.get(r.tax);
          const part = (n) => (n * share + p.total / 2n) / p.total;
          const start = part(p.start), end = part(p.end);
          a += start;
          b += end;
          p.start -= start;
          p.end -= end;
          p.total -= share;
        }
      }
      const x = bases.get(r.tax) || [0n, 0n];
      x[0] += a;
      x[1] += b;
      bases.set(r.tax, x);
      return { ...r, net: b - a };
    });
    if (deduction) {
      // La moins-value de solde ne réécrit ni le marché ni les périodes
      // précédentes. Repartir des bases cumulées pour arrondir la TVA.
      const x = bases.get(deduction.rate);
      check(
        x && x[1] - x[0] >= deduction.amount,
        'La moins-value dépasse le HT encore facturable au taux choisi, hors options.',
      );
      x[1] -= deduction.amount;
      lines.push(deductionLine(deduction, deduction.amount, true));
    }
    const taxes = vat
      .filter((rate) => bases.has(rate))
      .map((rate) => {
        const [a, b] = bases.get(rate),
          rateBps = scaled(rate, 2);
        const ht = b - a,
          tax = at(b, rateBps) - at(a, rateBps);
        return { rate, ht, vat: tax, ttc: ht + tax };
      });
    return { rows: lines, taxes };
  }
  // FAC-005. Arrondir une seule fois les acomptes sur le TTC cumulé
  // réellement facturé. Répartir les deux bornes dans le même ordre
  // pour solder chaque versement, sans aucune ligne négative.
  function stageDeposits(w, active, deposits, before, after, gross) {
    let low = w.prorata(deposits, 0n, before, gross);
    let high = w.prorata(deposits, 0n, after, gross);
    let left = deposits;
    const result = [];
    for (const a of active) {
      const first = w.prorata(low, 0n, a.gross, left);
      const last = w.prorata(high, 0n, a.gross, left);
      check(first >= 0n && last >= first && last <= a.gross, 'Ventilation des acomptes impossible.');
      if (last > first) result.push({ ref: a.ref, amount: last - first });
      low -= first;
      high -= last;
      left -= a.gross;
    }
    check(!low && !high && !left, 'Ventilation des acomptes incomplète.');
    return result;
  }
  // Changer de marché en cours de chaîne fige les déductions antérieures.
  // Le nouveau prorata ne s'applique qu'aux acomptes et au TTC restants.
  function rebaseDeposits(chain, active, papers) {
    const remaining = new Map(active.map(a => [a.ref, a.gross]));
    let gross = chain.base.gross;
    for (const inv of papers.values()) {
      if (inv.quote !== chain.quote || inv.kind !== 'progress') continue;
      gross -= inv.gross;
      for (const a of inv.advances) remaining.set(a.ref, remaining.get(a.ref) - a.amount);
    }
    chain.residual = Array.from(remaining, ([ref, gross]) => ({ ref, gross })).filter(a => a.gross > 0n);
    check(gross > 0n && sum(chain.residual, a => a.gross) <= gross, 'Solde des acomptes supérieur au marché restant.');
    chain.remainingGross = gross;
    chain.billedGross = 0n;
  }
  // Les bons sont dans un journal distinct. Rejouer uniquement les livraisons
  // des devis concernés, une seule fois, sans accepter de HT fourni par l’avoir.
  function returnSlips(purchases, quotes, ledger, linked) {
    check(
      typeof Fulfilment !== 'undefined' && Array.isArray(purchases) && purchases.length <= 50000,
      'Journal des livraisons indisponible.',
    );
    const state = Fulfilment.create();
    for (const e of purchases) {
      if (e?.op !== 'delivery' || !linked.has(e.data?.quote)) continue;
      Fulfilment.apply(state, e, [quotes.get(e.data.quote)], ledger);
    }
    return state.returns;
  }
  // FAC-018. Relier chaque reprise à la dernière facture portant ce numéro. La
  // facture reprise n’est plus rejouée : son devis a pu changer depuis.
  function findWithdrawn(events) {
    const found = new Map();
    events.forEach((e, i) => {
      if (e?.op !== 'withdraw') return;
      let at = i - 1;
      while (at >= 0 && (events[at]?.ref !== e.source || found.has(at))) at--;
      check(
        ['invoice', 'progress'].includes(events[at]?.op),
        'La facture à reprendre est introuvable dans le journal.',
      );
      found.set(at, i);
    });
    return found;
  }
  function replay(w, docs, events, purchases = []) {
    check(Array.isArray(events) && events.length <= 10000, 'Journal illisible ou trop volumineux.');
    const withdrawn = findWithdrawn(events),
      dropped = [],
      onHold = new Map(),
      versions = new Map(),
      successors = new Map(),
      carried = new Map();
    // Première version d’un devis remplacé, à laquelle restent liés chantier et suivi.
    const root = (ref) => {
      while (versions.has(ref)) ref = versions.get(ref).source;
      return ref;
    };
    const quotes = new Map(docs.map((q) => [q.ref, q])),
      papers = new Map(),
      receipts = new Map(),
      accounts = new Map(),
      identities = new Map(),
      dues = new Map(),
      chains = new Map(),
      refs = new Set(),
      remittances = [],
      creditRoom = new Map(),
      linked = new Set();
    check(
      quotes.size === docs.length && docs.every((q) => France.valid(q.france)),
      'Profil de facturation ou devis invalide.',
    );
    let company = '',
      sellerId = '';
    const tx = (e, party, amount, parts) => {
      check(modes.includes(e.mode) || e.mode === 'Avoir', 'Mode de paiement inconnu.');
      check(
        isDate(e.cashed) && e.cashed >= e.date,
        'La date d’encaissement doit suivre ou égaler la date de règlement.',
      );
      check(note(e.memo), 'Référence du paiement trop longue.');
      // Préserver les pièces historiques des versions 2 à 4. Une alerte sur un
      // ancien règlement n'empêche pas la relecture du reste du journal.
      let cashIssue = '';
      if (e.mode === 'Espèces')
        for (const part of parts) {
          const q = e.op === 'deposit' ? quotes.get(e.quote) : papers.get(part.invoice).quote;
          const problem = France.cashIssue(q, e.mode, chains.get(q.ref).base.gross, amount);
          if (q.france?.contract) check(!problem, problem);
          if (problem) cashIssue = problem;
        }
      receipts.set(e.ref, { ...e, party, amount, parts, cashIssue, bank: '', voided: '' });
    };
    for (const [index, e] of events.entries()) {
      check(
        e && typeof e === 'object' && !Array.isArray(e) && code(e.ref) && !refs.has(e.ref),
        'Référence absente, invalide ou déjà utilisée.',
      );
      // Object.hasOwn convertirait un tableau à un élément en nom de pièce.
      check(typeof e.op === 'string', 'Le type d’opération doit être une chaîne de caractères.');
      check(isDate(e.date), 'Date de pièce incorrecte.');
      const billable = e.op === 'invoice' || e.op === 'progress';
      if (Object.hasOwn(e, 'extras')) {
        check(e.op === 'progress' && Object.hasOwn(e, 'lineBps') && Array.isArray(e.extras) && e.extras.length,
          'Déclarez les avenants sur une situation par poste uniquement.');
        // Après retrait, le devis peut avoir changé de date ou de régime fiscal.
        if (withdrawn.has(index)) extraRows(w, null, e.extras, e.date);
      }
      if (Object.hasOwn(e, 'lineBps'))
        check(e.op === 'progress' && Array.isArray(e.lineBps) && e.lineBps.length > 0 &&
          e.lineBps.length <= 1500 && Array.from(e.lineBps).every((p) => Number.isInteger(p) && p >= 0 && p <= 10000),
          'Avancement par poste incorrect ou inattendu.');
      if (Object.hasOwn(e, 'depositBasis'))
        check(e.op === 'progress' && e.policy === 'proportional' && e.depositBasis === 'gross' &&
          !chains.get(e.quote)?.progress, 'Base de répartition des acomptes incorrecte.');
      check(billable || !Object.hasOwn(e, 'france'), 'Mentions de paiement inattendues.');
      if (Object.hasOwn(e, 'deduction'))
        check(
          e.op === 'invoice' || (e.op === 'progress' && e.bps === 10000),
          'Une moins-value de facture se déduit sur une facture directe ou la situation finale à 100 %.',
        );
      check(!Object.hasOwn(e, 'retained'), 'Le montant de la retenue est calculé automatiquement.');
      if (Object.hasOwn(e, 'retention')) {
        const rg = e.retention;
        check(
          billable &&
            rg &&
            typeof rg === 'object' &&
            !Array.isArray(rg) &&
            Object.keys(rg).length === 2 &&
            Object.hasOwn(rg, 'bp') &&
            Object.hasOwn(rg, 'date') &&
            Number.isInteger(rg.bp) &&
            rg.bp >= 1 &&
            rg.bp <= 10000 &&
            isDate(rg.date) &&
            rg.date > e.date,
          'Retenue de garantie invalide. Vérifiez le type de pièce, le taux et la date de libération.',
        );
      }
      refs.add(e.ref);
      if (withdrawn.has(index)) {
        // Deux situations peuvent être reprises successivement, de la dernière
        // à la première. Le rejeu les rencontre d’abord en ordre d’émission.
        const stack = onHold.get(e.quote) || [];
        const prior = events[stack.at(-1)];
        check(!prior || (prior.op === 'progress' && e.op === 'progress' &&
          (prior.bps < e.bps || (e.lineBps && (prior.bps === e.bps || e.extras))) && prior.date <= e.date),
          'Reprenez d’abord la dernière facture de ce devis.');
        stack.push(index);
        onHold.set(e.quote, stack);
        continue;
      }
      if (e.op === 'withdraw') {
        const stack = onHold.get(e.quote);
        const at = stack?.at(-1),
          src = events[at];
        check(
          withdrawn.get(at) === index && e.issued === src.date && e.date >= src.date,
          'La facture reprise ne correspond pas à ce devis ou à cette date.',
        );
        check(note(e.reason) && e.reason.trim(), 'Précisez le motif de la correction.');
        check(typeof e.client === 'string' && e.client.length <= 140, 'Client de la facture reprise invalide.');
        dropped.push({ ...e, amount: cents(e.gross) });
        stack.pop();
        if (!stack.length) onHold.delete(e.quote);
        // Le numéro n’a pas quitté l’entreprise. Il resservira si aucune pièce ne l’a suivi.
        const followed = events.some(
          (x, i) => i > at && i < index && (withdrawn.get(i) ?? Infinity) > index && Object.hasOwn(labels, x.op),
        );
        if (!followed) refs.delete(e.source);
        continue;
      }
      if (e.op === 'dispatch') {
        // ENV-001. Trace d’un envoi ou d’une relance. Une facture partie ne se reprend plus.
        const paper = papers.get(e.source);
        const last = paper?.sent?.at(-1)?.date || paper?.date;
        check(
          paper && !paper.voided && !paper.canceled && e.date >= last && note(e.to),
          'Envoi à rattacher à une pièce existante, à sa date ou après.',
        );
        (paper.sent ??= []).push({ ref: e.ref, date: e.date, to: e.to });
        continue;
      }
      if (e.op === 'version') {
        const old = chains.get(e.source);
        check(
          quotes.has(e.source) && quotes.has(e.quote) && root(e.source) !== root(e.quote),
          'Version de devis introuvable.',
        );
        check(
          !chains.has(e.quote) && !versions.has(e.quote) && !successors.has(e.quote) &&
            !successors.has(e.source) && !onHold.has(e.source),
          'Ce devis est déjà facturé ou remplacé.',
        );
        check(
          !old || (!old.final && !old.progress && e.date >= old.last),
          'Ce devis est déjà facturé. Corrigez d’abord sa facture.',
        );
        const previous = versions.get(e.source);
        check(!previous || e.date >= previous.date, 'Cette version précède la version précédente du devis.');
        versions.set(e.quote, { ref: e.ref, source: e.source, date: e.date });
        successors.set(e.source, e.quote);
        // L’acompte encaissé change de devis avec sa ventilation d’origine.
        const kept = carried.get(e.source);
        const advances = old ? old.advances.filter((a) => !a.voided) : kept?.advances || [];
        if (old) {
          old.advances = old.advances.filter((a) => a.voided);
          old.last = e.date;
        }
        carried.delete(e.source);
        if (advances.length) {
          const from = quotes.get(e.source), to = quotes.get(e.quote);
          check(from.client.trim() === to.client.trim() && from.business.trim() === to.business.trim() &&
            France.contactKey(from) === France.contactKey(to) && from.france?.sellerId === to.france?.sellerId,
            'La version qui reprend un acompte doit conserver le client et l’entreprise de départ.');
          carried.set(e.quote, { party: (old || kept).party, advances, last: e.date });
        }
        continue;
      }
      if (e.op === 'reception') {
        const target = papers.get(e.source);
        const d = target?.dues.find((d) => d.retained);
        check(
          d &&
            d.balance > 0n &&
            target.france &&
            typeof e.opposed === 'boolean' &&
            isDate(e.reception) &&
            e.reception <= e.date &&
            (!target.quote.france?.contract ||
              e.reception >= target.quote.france.contract.signed) &&
            e.date >= (d.last || d.issued) &&
            note(e.reason) &&
            e.reason.trim(),
          'Vérifiez la réception, le motif et la date de suivi de la retenue.',
        );
        const actual = France.release(w, e.reception);
        check(
          actual && actual > d.issued && !target.dues.some((x) => !x.retained && x.date >= actual),
          'La date calculée doit suivre les échéances ordinaires.',
        );
        check(
          target.france.reception !== e.reception || target.france.opposed !== e.opposed,
          'La retenue est déjà dans cet état.',
        );
        // Garder les événements et les montants d’origine intacts lors du rejeu.
        target.france = { ...target.france, reception: e.reception, opposed: e.opposed };
        (target.followup ??= []).push({
          date: e.date,
          prev: d.date,
          prevPending: d.pending,
          release: actual,
          reason: e.reason,
          opposed: e.opposed,
        });
        d.date = actual;
        d.pending = e.opposed;
        d.last = e.date;
        continue;
      }
      if (e.op === 'payment') {
        check(
          Array.isArray(e.parts) && e.parts.length && e.parts.length <= 10000,
          'Choisissez au moins une échéance.',
        );
        const amount = cents(e.amount),
          seen = new Set();
        const parts = e.parts.map((p) => {
          check(p && typeof p.id === 'string', 'Affectation de règlement invalide.');
          const d = dues.get(p.id),
            n = cents(p.amount);
          check(
            d && !seen.has(p.id) && d.party === e.party,
            'Échéance absente, répétée ou rattachée à un autre client.',
          );
          check(
            e.date >= (d.last || d.issued),
            'Date antérieure à la facture ou au dernier mouvement sur cette échéance.',
          );
          const source = papers.get(d.invoice).quote;
          if (source.france?.contract) {
            const issue = Consumer.payment(w, source, e.date);
            check(!issue, issue);
          }
          d.last = e.date;
          check(
            w.allocation(n, d.balance) === n,
            'Une affectation dépasse le solde de son échéance.',
          );
          seen.add(p.id);
          d.balance -= n;
          return { id: d.id, amount: n, invoice: d.invoice };
        });
        check(
          sum(parts, (p) => p.amount) === amount,
          'Le montant doit être intégralement affecté.',
        );
        if (e.mode === 'Avoir') {
          const av = papers.get(e.credit);
          check(
            av?.kind === 'credit' &&
              av.party === e.party &&
              av.balance >= amount &&
              e.date >= (av.last || av.date),
            'Cet avoir n’est pas disponible pour ce client ou ce montant.',
          );
          av.last = e.date;
          av.balance -= amount;
          av.paid += amount;
        } else check(!e.credit);
        tx(e, e.party, amount, parts);
        continue;
      }
      if (e.op === 'void') {
        const r = receipts.get(e.source);
        check(
          r?.op === 'payment' &&
            !r.voided &&
            !r.bank &&
            e.date >= r.date &&
            note(e.reason) &&
            e.reason.trim(),
          'Indiquez le motif d’annulation d’un règlement non remis en banque.',
        );
        for (const p of r.parts) {
          const d = dues.get(p.id);
          check(e.date >= d.last, 'Annulation antérieure au dernier mouvement.');
          d.balance += p.amount;
          d.last = e.date;
        }
        if (r.credit) {
          const av = papers.get(r.credit);
          check(e.date >= av.last, 'Annulation antérieure au dernier mouvement de cet avoir.');
          av.last = e.date;
          av.balance += r.amount;
          av.paid -= r.amount;
        }
        r.voided = e.ref;
        r.reason = e.reason;
        r.cancelDate = e.date;
        continue;
      }
      if (e.op === 'bank') {
        check(
          Array.isArray(e.refs) && e.refs.length && note(e.bank) && e.bank.trim(),
          'Indiquez la banque et les chèques à remettre.',
        );
        let amount = 0n;
        for (const ref of e.refs) {
          const r = receipts.get(ref);
          check(
            r && r.mode === 'Chèque' && !r.bank && !r.voided && r.cashed <= e.date,
            'Chèque indisponible pour cette remise.',
          );
          r.bank = e.ref;
          amount += r.amount;
        }
        check(amount <= MAX);
        remittances.push({ ...e, amount });
        continue;
      }
      check(
        Object.hasOwn(labels, e.op) && code(e.party),
        'Vérifiez le code tiers et le type de pièce.',
      );
      const q = quotes.get(e.quote);
      check(!onHold.has(e.quote), 'Reprenez d’abord la dernière facture de ce devis.');
      check(
        e.op === 'credit' || !successors.has(e.quote),
        'Ce devis est remplacé par ' + successors.get(e.quote) + '.',
      );
      check(
        q && isDate(q.date) && q.date <= e.date,
        'La pièce doit être datée au plus tôt le jour du devis.',
      );
      check(
        !company || company === q.business.trim(),
        'Un dossier de ventes ne peut contenir qu’une entreprise. Entreprise active : ' + company,
      );
      check(
        France.validateSale(w, q, e),
        'Vérifiez la réalisation, le délai de paiement et la date de réception des travaux.',
      );
      const contractIssue = Consumer.sale(w, q, e);
      check(!contractIssue, contractIssue);
      if (q.france?.sellerId) {
        check(
          !sellerId || sellerId === q.france.sellerId,
          'Un seul SIREN émetteur est autorisé par dossier.',
        );
        sellerId = q.france.sellerId;
      }
      company = q.business.trim();
      let chain = chains.get(q.ref);
      if (!chain) {
        const kept = carried.get(q.ref);
        check(
          !kept || kept.party === e.party,
          'L’acompte repris appartient à un autre tiers. Gardez le même client.',
        );
        chain = {
          quote: q,
          party: e.party,
          base: quotation(w, q),
          advances: kept?.advances || [],
          progress: 0,
          // Même sans acompte, une facture de remplacement ne peut pas
          // précéder l’avoir et le changement de version qui la rendent possible.
          last: versions.get(q.ref)?.date > q.date ? versions.get(q.ref).date : q.date,
          final: false,
        };
        chains.set(q.ref, chain);
        carried.delete(q.ref);
      }
      check(chain.party === e.party, 'Le code tiers doit rester identique sur le même devis.');
      const owner = accounts.get(e.party);
      check(
        !owner || owner === q.client.trim(),
        'Ce code tiers est déjà associé à un autre client.',
      );
      const identity = France.identity(q);
      check(
        !identities.has(e.party) || identities.get(e.party) === identity,
        'Ce code tiers est associé à un autre profil. Vérifiez le SIREN ou l’adresse.',
      );
      identities.set(e.party, identity);
      accounts.set(e.party, q.client.trim());
      const inv = {
        ref: e.ref,
        kind: e.op,
        label: labels[e.op],
        party: e.party,
        quote: q,
        france: e.france,
        date: e.date,
        rows: [],
        taxes: [],
        source: '',
        reason: '',
        percent: '',
        advances: [],
        dues: [],
        paid: 0n,
        deposit: 0n,
        retained: 0n,
        credited: 0n,
        voided: '',
      };
      const active = chain.advances.filter((a) => !a.voided);
      const deposits = sum(active, (a) => a.gross);
      const change = e.extras && amend(w, q, chain, e.extras, e.date);
      if (change) {
        chain.base = change.base;
        chain.extras = change.extras;
      }
      if (chain.extras && e.op === 'progress') inv.extras = chain.extras;
      const base = chain.base;
      if (e.op === 'credit') {
        const src = papers.get(e.source);
        check(
          src &&
            ['invoice', 'progress'].includes(src.kind) &&
            src.quote === q &&
            src.date <= e.date,
          'Facture d’origine invalide.',
        );
        check(note(e.reason) && e.reason.trim(), 'Précisez le motif de l’avoir.');
        const n = cents(e.amount);
        check(
          src.credited + n <= src.due,
          'Cet avoir dépasse le montant facturable hors acomptes et avoirs antérieurs.',
        );
        inv.source = src.ref;
        inv.reason = e.reason;
        if (Object.hasOwn(e, 'returnRef')) {
          check(
            typeof e.returnRef === 'string' && /^[A-Z0-9][A-Z0-9._-]{0,31}$/.test(e.returnRef),
            'Référence du bon de retour incorrecte.',
          );
          inv.returnRef = e.returnRef;
          linked.add(q.ref);
        }
        if (Object.hasOwn(e, 'full')) {
          // FAC-019. Annulation complète d’une facture directe. L’acompte déduit
          // redevient disponible et le devis retrouve son état d’avant facture.
          check(
            e.full === true && src.kind === 'invoice' && !src.credited && !inv.returnRef &&
              n === src.due && e.date >= chain.last,
            'Seule une facture directe sans avoir peut être annulée en totalité.',
          );
          inv.full = true;
          inv.taxes = src.taxes;
          inv.deposit = src.deposit;
          inv.advances = src.advances;
          src.canceled = inv.ref;
          Object.assign(chain, { final: false, progress: 0, last: e.date });
        } else
          inv.taxes = splitTaxes(
            w,
            src.taxes,
            src.deposit + src.credited,
            src.deposit + src.credited + n,
          );
        src.credited += n;
      } else {
        check(
          !chain.final && e.date >= chain.last,
          'Devis déjà facturé ou date antérieure à la pièce précédente.',
        );
        chain.last = e.date;
        if (e.op === 'deposit') {
          check(
            chain.progress === 0 && e.mode !== 'Avoir',
            'Acompte impossible après une situation.',
          );
          const n = cents(e.amount);
          check(n + deposits <= base.gross, 'Les acomptes dépassent le TTC du devis.');
          inv.taxes = splitTaxes(w, base.taxes, deposits, deposits + n);
          chain.advances.push(inv);
          inv.paid = n;
          tx(e, e.party, n, [{ invoice: inv.ref, amount: n }]);
        } else if (e.op === 'reversal') {
          const src = papers.get(e.source),
            r = receipts.get(e.source);
          check(
            !chain.progress &&
              src?.kind === 'deposit' &&
              !src.voided &&
              !r.bank &&
              active.at(-1) === src,
            'Annulez d’abord le dernier acompte disponible, avant facturation et remise en banque.',
          );
          check(note(e.reason) && e.reason.trim(), 'Précisez le motif.');
          inv.taxes = src.taxes;
          inv.source = src.ref;
          inv.reason = e.reason;
          src.voided = e.ref;
          r.voided = e.ref;
          r.reason = e.reason;
          r.cancelDate = e.date;
        } else {
          let to = 10000, detail;
          if (e.op === 'progress') {
            if (e.depositBasis) check(deposits, 'Aucun acompte à répartir.');
            if (deposits) {
              check(
                ['first', 'proportional'].includes(e.policy) &&
                  (!chain.policy || chain.policy === e.policy),
                'Le mode d’imputation des acomptes est fixé à la première situation.',
              );
              chain.policy = e.policy;
            }
            to = e.bps;
            if (e.lineBps || chain.lineBps) {
              check(e.lineBps || to === 10000, 'Poursuivez par poste ou soldez tous les postes à 100 %.');
              const prior = change?.prior || chain.lineBps || base.rows.filter(isPost).map(() => chain.progress);
              const previous = change?.previous ?? chain.progress;
              const rates = e.lineBps || prior.map(() => 10000);
              check(lineProgress(base.rows, rates, previous) === to && to > 0 && to >= previous,
                'Le cumul HT ne correspond pas à l’avancement des postes.');
              check(prior.every((p, i) => rates[i] >= p), 'L’avancement d’un poste ne peut pas diminuer.');
              chain.lineAnchor ??= chain.progress;
              detail = { prior, rates, anchor: chain.lineAnchor };
              chain.lineBps = inv.lineBps = [...rates];
            } else check(
              Number.isInteger(to) && to > chain.progress && to <= 10000,
              'L’avancement cumulé doit augmenter sans dépasser 100 %.',
            );
            inv.percent = String(to / 100).replace('.', ',');
            inv.previous = String((change?.previous ?? chain.progress) / 100).replace('.', ',');
          } else check(!chain.progress, 'Poursuivez la chaîne de situations jusqu’à 100 %.');
          if (Object.hasOwn(e, 'replaces')) {
            const old = papers.get(e.replaces);
            check(
              e.op === 'invoice' && old?.canceled && !old.replacedBy &&
                root(old.quote.ref) === root(q.ref),
              'La facture remplacée doit être annulée et venir de ce devis ou de sa version précédente.',
            );
            inv.replaces = { ref: old.ref, date: old.date, credit: old.canceled };
            old.replacedBy = inv.ref;
          }
          if (Object.hasOwn(e, 'deduction')) {
            const amount = checkDeduction(e.deduction);
            inv.deduction = { ...e.deduction, amount };
          }
          Object.assign(inv, period(base.rows, chain.progress, to, inv.deduction, detail));
          if (inv.rows.some(r => r.reduction))
            check(inv.taxes.every(t => t.ht >= 0n),
              'La réduction dépasse les travaux de la période au même taux de TVA. Réduisez son cumul ou augmentez les travaux réalisés.');
          check(
            inv.taxes.every((t) => t.ht >= 0n && t.vat >= 0n) && sum(inv.taxes, (t) => t.ht) > 0n,
            'Le montant HT facturé doit rester positif après déduction.',
          );
          const gross = sum(inv.taxes, (t) => t.ttc);
          // Les anciennes chaînes gardent leurs arrondis par versement.
          // Une première situation historiquement impossible peut être
          // corrigée sans réécrire de pièce antérieure.
          if (change && chain.progress && chain.policy === 'proportional') {
            rebaseDeposits(chain, active, papers);
          } else if (detail && chain.policy === 'proportional' && chain.billedGross === undefined) {
            // Passage d'une ancienne chaîne globale au détail. Conserver les
            // imputations historiques et répartir le solde sur le TTC restant.
            if (chain.progress) {
              chain.residual = active.map((a) => ({ ref: a.ref, gross: a.gross - at(a.gross, chain.progress) }))
                .filter((a) => a.gross > 0n);
              chain.remainingGross = base.gross - sum(period(base.rows, 0, chain.progress).taxes, (t) => t.ttc);
            }
            chain.billedGross = 0n;
          } else if (!chain.progress && chain.policy === 'proportional' &&
            (e.depositBasis === 'gross' ||
             sum(active, (a) => (a.gross * BigInt(to) + 5000n) / 10000n) > gross))
            chain.billedGross = 0n;
          if (chain.billedGross !== undefined) {
            const basis = chain.remainingGross ?? base.gross;
            const end = to === 10000 ? basis : chain.billedGross + gross;
            const advances = chain.residual || active;
            inv.advances = stageDeposits(w, advances, sum(advances, (a) => a.gross), chain.billedGross, end, basis);
            chain.billedGross = end;
          } else {
            const forStage = (n, p) =>
              chain.policy === 'proportional' ? (n * BigInt(p) + 5000n) / 10000n : p ? n : 0n;
            inv.advances = active
              .map((a) => ({
                ref: a.ref,
                amount: forStage(a.gross, to) - forStage(a.gross, chain.progress),
              }))
              .filter((a) => a.amount > 0n);
          }
          inv.deposit = sum(inv.advances, (a) => a.amount);
          check(
            inv.deposit <= gross,
            e.op === 'invoice'
              ? 'Les acomptes dépassent le total TTC de cette facture. Vérifiez les déductions.'
              : 'Les acomptes dépassent cette situation. Vérifiez le cumul ou le mode de déduction.',
          );
          chain.progress = to;
          chain.final = to === 10000;
        }
      }
      inv.ht = sum(inv.taxes, (t) => t.ht);
      inv.vat = sum(inv.taxes, (t) => t.vat);
      inv.gross = inv.ht + inv.vat;
      inv.due = w.invoice_due(inv.gross, inv.deposit, 0n);
      check(inv.due >= 0n, 'Montant de période nul ou hors limites.');
      inv.balance = inv.due - inv.paid;
      if (e.op === 'reversal') {
        inv.balance = 0n;
        inv.due = 0n;
      }
      if (billable) {
        // La garantie diffère une part du TTC de cette pièce, sans réduire le solde.
        if (e.retention) {
          inv.retained = w.retention(inv.gross, e.retention.bp);
          if (q.france && inv.retained > w.retention_limit(inv.gross))
            inv.retained = w.retention_limit(inv.gross);
          check(
            inv.retained > 0n && inv.retained <= inv.due,
            'La retenue de garantie est nulle ou dépasse le net après acomptes.',
          );
        }
        const regular = inv.due - inv.retained;
        const addDue = (suffix, date, amount) => {
          check(amount > 0n, 'Le montant est trop faible pour cet échéancier.');
          const d = {
            id: inv.ref + '#' + suffix,
            invoice: inv.ref,
            party: e.party,
            issued: e.date,
            date,
            amount,
            balance: amount,
          };
          if (suffix === 'RG') {
            d.retained = true;
            d.pending = !e.france?.reception || e.france.opposed;
          }
          inv.dues.push(d);
          dues.set(d.id, d);
        };
        if (regular) {
          check(
            Number.isInteger(e.count) &&
              e.count >= 1 &&
              e.count <= 12 &&
              isDate(e.first) &&
              e.first >= e.date,
            'Vérifiez le nombre et la première date d’échéance.',
          );
          for (let i = 0; i < e.count; i++)
            addDue(i + 1, month(e.first, i), w.installment(regular, e.count, i));
        }
        if (inv.retained) {
          check(
            e.retention.date > (inv.dues.at(-1)?.date || e.date),
            'La libération de la retenue doit suivre la dernière échéance.',
          );
          addDue('RG', e.retention.date, inv.retained);
        }
      }
      if (inv.kind === 'invoice' && inv.taxes.filter((t) => t.ht).length === 1) {
        const ht = inv.deposit ? inv.ht - w.prorata(inv.ht, 0n, inv.deposit, inv.gross) : inv.ht;
        creditRoom.set(inv.ref, { ht, vat: inv.due - ht });
      }
      papers.set(inv.ref, inv);
    }
    // Les soldes et règlements sont en TTC. Seule la ventilation change.
    const returns = linked.size && returnSlips(purchases, quotes, { papers, chains }, linked);
    const used = new Set(),
      residuals = new Map();
    for (const inv of papers.values()) {
      if (inv.kind !== 'credit') continue;
      const room = creditRoom.get(inv.source);
      if (inv.full) {
        if (room) room.ht = room.vat = 0n;
        continue;
      }
      if (inv.returnRef) {
        const slip = returns.get(inv.returnRef);
        check(
          room &&
            slip?.invoice === inv.source &&
            !used.has(slip.ref) &&
            slip.date <= inv.date &&
            slip.gross === inv.gross,
          'L’avoir doit reprendre le retour de sa facture, à une date compatible, une seule fois.',
        );
        used.add(slip.ref);
        const rate = papers.get(inv.source).taxes.find((t) => t.ht).rate;
        inv.ht = slip.ht;
        inv.vat = inv.gross - inv.ht;
        inv.taxes = [{ rate, ht: inv.ht, vat: inv.vat, ttc: inv.gross }];
      } else if (residuals.has(inv.source)) {
        // Après un retour, répartir les avoirs manuels sur le reliquat exact
        // par différences de cumuls, sans toucher aux avoirs déjà enregistrés.
        const base = residuals.get(inv.source);
        const from = base.ttc - room.ht - room.vat;
        inv.taxes = splitTaxes(w, [base], from, from + inv.gross);
        inv.ht = inv.taxes[0].ht;
        inv.vat = inv.taxes[0].vat;
      }
      if (!room) continue;
      room.ht -= inv.ht;
      room.vat -= inv.vat;
      check(
        room.ht >= 0n && room.vat >= 0n,
        'Les avoirs dépassent le HT ou la TVA disponibles après déduction des acomptes.',
      );
      if (inv.returnRef)
        residuals.set(inv.source, { rate: inv.taxes[0].rate, ...room, ttc: room.ht + room.vat });
    }
    check(!onHold.size, 'Une facture reprise n’a pas retrouvé son devis.');
    // Acomptes encore disponibles, et devis qui les porte aujourd’hui.
    const advancesOf = (ref) => {
      const chain = chains.get(ref);
      return chain?.final || chain?.progress
        ? []
        : (chain || carried.get(ref))?.advances.filter((a) => !a.voided) || [];
    };
    const holder = (paper) => {
      let ref = paper.quote.ref;
      while (successors.has(ref)) ref = successors.get(ref);
      return ref;
    };
    for (const inv of papers.values())
      if (inv.dues.length) {
        inv.paid = sum(inv.dues, (d) => d.amount - d.balance);
        inv.balance = w.invoice_due(inv.gross, inv.deposit, inv.paid);
        check(
          inv.balance >= 0n && inv.balance === sum(inv.dues, (d) => d.balance),
          'Solde incohérent.',
        );
      }
    return {
      papers,
      receipts,
      dues,
      accounts,
      identities,
      chains,
      refs,
      remittances,
      company,
      creditRoom,
      dropped,
      versions,
      successors,
      carried,
      root,
      advancesOf,
      holder,
    };
  }
  return { replay, labels, modes, check, sum, isDate, month, splitTaxes, checkDeduction, allocate, quotation, lineProgress, amend, reductionLimit };
})();
