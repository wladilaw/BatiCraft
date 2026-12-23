'use strict';
// FAC-018 · Facture pas encore envoyée. Elle est reprise sans avoir et son devis redevient modifiable.
// FAC-019 · Facture reçue par le client. Avoir total et nouvelle facture sont validés ensemble.
// DEV-021 · Nouvelle version d’un devis verrouillé. L’acompte déjà versé la suit.
const Versions = (() => {
  const { check, sum } = SalesBook;
  const book = () => Sales.snapshot();
  const action = (act, label, key = '', cls = 'btn', pic = '') =>
    btn(act, label, pic, cls, 'data-key="' + esc(key) + '"');
  const latest = (...dates) => dates.filter(Boolean).sort().at(-1);
  const open = (q) => {
    useDoc(q);
    return q;
  };

  // Correction préparée sur une copie du devis, tant que la nouvelle facture n’est pas validée.
  function correction(q) {
    const invoice = q.corrects && book()?.papers.get(q.corrects.invoice);
    if (!invoice || invoice.canceled) return null;
    return {
      invoice,
      reason: q.corrects.reason,
      since: latest(invoice.date, ...invoice.dues.map((d) => d.last)),
    };
  }
  const draftFor = (inv) => docs.find((q) => q.corrects?.invoice === inv.ref && correction(q));
  // Somme déjà versée par le client et reprise sur ce devis.
  function received(q) {
    const c = correction(q);
    return c ? c.invoice.deposit : sum(book()?.advancesOf(q.ref) || [], (a) => a.gross);
  }

  function withdrawIssue(inv) {
    const b = book(),
      supply = Sales.supply();
    if (!['invoice', 'progress'].includes(inv.kind) || inv.canceled) return 'Elle est déjà annulée.';
    if (inv.sent) return 'Son envoi du ' + dateText(inv.sent[0].date) + ' est noté.';
    if (supply.touches?.has('invoice:' + inv.ref)) return 'Des échanges sont déjà enregistrés pour cette pièce.';
    if ([...b.receipts.values()].some((r) => r.parts.some((p) => p.invoice === inv.ref)))
      return 'Un règlement y a été enregistré.';
    if (inv.credited) return 'Un avoir y est déjà lié.';
    const last = [...b.papers.values()]
      .filter((p) => p.quote === inv.quote && ['invoice', 'progress'].includes(p.kind))
      .at(-1);
    if (last !== inv) return 'Une situation plus récente la suit.';
    if (
      supply.log.some((e) =>
        [e.invoice, e.source, e.data?.invoice, e.data?.source].includes(inv.ref),
      )
    )
      return 'Elle est déjà déposée, livrée ou transmise au cabinet.';
    for (const [from, p] of supply.closing?.periods || [])
      if (p.finish && inv.date >= from && inv.date <= Closing.period(from).to)
        return 'Son exercice est clôturé.';
    return '';
  }
  function replaceIssue(inv) {
    if (inv.kind !== 'invoice') return 'Une situation se corrige sur la situation suivante.';
    if (inv.canceled) return 'Elle est déjà annulée.';
    if (inv.credited) return 'Un avoir partiel y est déjà lié.';
    if (!inv.due) return 'L’acompte couvre toute la facture. Il n’y a rien à annuler.';
    return '';
  }
  const versionIssue = (q) => {
    const b = book(),
      chain = b.chains.get(q.ref);
    if (b.successors.has(q.ref)) return 'Ce devis est déjà remplacé par ' + b.successors.get(q.ref) + '.';
    if (chain?.final) return 'Ce devis est facturé. Corrigez sa facture.';
    if (Sales.marketOf?.(q.ref)) return 'Retirez le devis du marché avant de créer une version de remplacement.';
    if (chain?.progress) return 'Des situations sont en cours sur ce devis. Terminez-les ou corrigez la dernière.';
    if (Advances.pending(q).length)
      return 'Transférez ou retirez d’abord l’acompte préparé sur ce devis.';
    return '';
  };

  function nextRef(q) {
    const base = book().root(q.ref);
    let n = 2,
      ref;
    do ref = base + '-V' + n++;
    while (docs.some((d) => d.ref === ref));
    return ref;
  }
  const copyOf = (q) => France.copy(q, nextRef(q), latest(day(), q.date));
  function newVersion(q) {
    const issue = versionIssue(q);
    check(!issue, issue);
    const next = copyOf(q);
    check(valid(next), 'La référence de ce devis est trop longue pour créer une version.');
    docs.push(next);
    try {
      Sales.record(
        [
          {
            op: 'version',
            ref: Sales.next('VD'),
            date: latest(day(), book().chains.get(q.ref)?.last, book().carried.get(q.ref)?.last),
            source: q.ref,
            quote: next.ref,
          },
        ],
        true,
      );
    } catch (error) {
      docs = docs.filter((d) => d !== next);
      throw error;
    }
    return open(next);
  }

  function withdraw(inv, reason) {
    const q = inv.quote,
      progress = inv.kind === 'progress';
    Sales.record(
      [
        {
          op: 'withdraw',
          ref: Sales.next('RF'),
          date: latest(day(), inv.date),
          source: inv.ref,
          quote: q.ref,
          issued: inv.date,
          client: q.client,
          gross: String(inv.gross),
          reason,
        },
      ],
      true,
    );
    if (progress) {
      open(q);
      Sales.transfer(q, 'progress', '', inv.ref);
      return tell('Situation ' + inv.ref + ' reprise. Saisissez le bon avancement.');
    }
    // Un acompte, un accord ou un chantier garde le devis d’origine figé.
    if (Sales.locked(q) && !versionIssue(q)) newVersion(q);
    else open(q);
    tell('Facture ' + inv.ref + ' reprise. ' + (q.direct ? 'Corrigez les lignes, puis validez à nouveau.' : 'Corrigez le devis, puis transférez-le à nouveau.'));
  }
  function prepare(inv, reason) {
    const next = { ...copyOf(inv.quote), corrects: { invoice: inv.ref, reason } };
    check(valid(next), 'La référence de ce devis est trop longue pour préparer la correction.');
    open(next);
  }

  // Écritures d’une facture. Une correction ajoute l’avoir, le changement de
  // version et la reprise des sommes déjà reçues, enregistrés ensemble.
  function batch(q, e) {
    const c = e.op === 'invoice' && correction(q);
    if (!c) {
      const old = q.corrects && book().papers.get(q.corrects.invoice);
      return [e.op === 'invoice' && old?.canceled && !old.replacedBy ? { ...e, replaces: old.ref } : e];
    }
    const inv = c.invoice,
      used = new Set([e.ref]),
      { date } = e;
    check(
      !inv.credited,
      'Un avoir a été créé entre-temps sur ' + inv.ref + '. Abandonnez cette correction et complétez cet avoir.',
    );
    const credit = Sales.next('AV', used);
    const list = [
      { op: 'credit', full: true, ref: credit, quote: inv.quote.ref, party: inv.party, date,
        source: inv.ref, amount: String(inv.due), reason: c.reason },
      { op: 'version', ref: Sales.next('VD', used), date, source: inv.quote.ref, quote: q.ref },
      { ...e, replaces: inv.ref },
    ];
    const pay = (parts) =>
      list.push({ op: 'payment', ref: Sales.next('RG', used), party: inv.party, date, cashed: date,
        mode: 'Avoir', credit, memo: 'Correction de ' + inv.ref,
        amount: String(sum(parts, (p) => BigInt(p.amount))), parts });
    // L’avoir solde l’ancienne facture. La part déjà payée passe sur la nouvelle.
    const unpaid = inv.dues.filter((d) => d.balance > 0n);
    if (unpaid.length) pay(unpaid.map((d) => ({ id: d.id, amount: String(d.balance) })));
    let left = inv.due - inv.balance;
    if (left > 0n) {
      check(
        e.party === inv.party,
        'Le client a changé alors que l’ancienne facture est réglée. Gardez le même client, ou créez un avoir à rembourser.',
      );
      const parts = [];
      for (const d of Sales.preview(list).papers.get(e.ref).dues) {
        const amount = left < d.balance ? left : d.balance;
        if (amount > 0n) parts.push({ id: d.id, amount: String(amount) });
        left -= amount;
      }
      if (parts.length) pay(parts);
    }
    return list;
  }
  const explain = (c) =>
    '<p class="notice">La facture ' + esc(c.invoice.ref) + ' de ' + monetary(c.invoice.gross) +
    ' sera annulée et remplacée par celle-ci. L’avoir se fait tout seul. ' +
    (c.invoice.deposit || c.invoice.paid ? 'L’acompte et les règlements déjà reçus sont repris.' : '') + '</p>';
  function refund(ledger, inv) {
    const credit = inv.replaces && ledger.papers.get(inv.replaces.credit);
    return credit?.balance
      ? '<p class="notice">Le client a trop versé. Il reste ' + monetary(credit.balance) +
          ' d’avoir à rembourser ou à déduire d’une autre facture.</p>'
      : '';
  }

  function button(inv) {
    if (!['invoice', 'progress'].includes(inv.kind) || inv.canceled) return '';
    const draft = draftFor(inv);
    return draft
      ? action('fixOpen', 'Reprendre la correction', draft.ref, 'btn primary', 'edit')
      : action('fixInvoice', 'Corriger', inv.ref, 'btn', 'edit');
  }
  function ask(ref) {
    const inv = book().papers.get(ref),
      early = withdrawIssue(inv),
      late = replaceIssue(inv);
    if (early && late) {
      show('Corriger la facture ' + ref, '<p>' + esc(early) + ' ' + esc(late) + '</p><p>Créez un avoir du montant à corriger.</p>');
      return;
    }
    const choice = (value, title, text, issue) =>
      '<label class="fixChoice' + (issue ? ' off' : '') + '"><input type="radio" name="fixMode" value="' + value + '"' +
      (issue ? ' disabled' : '') + '><span><b>' + title + '</b>' + esc(issue ? 'Impossible ici. ' + issue : text) + '</span></label>';
    show(
      'Corriger la facture ' + ref,
      '<fieldset class="fixSet"><legend>Le client a-t-il déjà reçu cette facture ?</legend>' +
        choice('early', 'Non, elle n’est pas partie',
          inv.kind === 'progress'
            ? 'La situation est reprise sans avoir. Vous saisissez le bon avancement.'
            : 'La facture est reprise sans avoir. Vous corrigez ' + (inv.quote.direct ? 'les lignes' : 'le devis') + ' et vous facturez à nouveau.', early) +
        choice('late', 'Oui, il l’a reçue',
          'Vous corrigez, puis l’ancienne facture est annulée et remplacée. Le logiciel prépare aussi l’avoir.', late) +
        '</fieldset>' + field('fixReason', 'Ce qui doit être corrigé', '', 'text', true, 'placeholder="Ex. Moins-value oubliée"') +
        '<p id="fixError" class="error" role="alert"></p>',
      'fixConfirm',
      'Corriger',
    );
    modal.dataset.key = ref;
    if (early || late) modal.querySelector('[name=fixMode]:not(:disabled)').checked = true;
  }
  function confirmFix() {
    const inv = book().papers.get(modal.dataset.key),
      reason = $('f-fixReason').value.trim(),
      mode = modal.querySelector('[name=fixMode]:checked')?.value;
    check(mode, 'Indiquez si le client a déjà reçu la facture.');
    check(reason, 'Écrivez en quelques mots ce qui doit être corrigé.');
    (mode === 'early' ? withdraw : prepare)(inv, reason);
  }

  // Bandeau du devis : pourquoi il est figé, et le bouton qui permet de continuer.
  function banner(q, frozen) {
    const b = book(),
      box = $('quoteWarning'),
      c = correction(q),
      after = b.successors.get(q.ref),
      from = b.versions.get(q.ref);
    let text = frozen ? box.textContent : '',
      tools = '';
    if (after) {
      text = 'Devis remplacé par ' + after + '.';
      tools = action('fixOpen', 'Ouvrir ' + after, after);
    } else if (c) {
      text = 'Correction de la facture ' + c.invoice.ref + ' · ' + c.reason +
        '. Modifiez les lignes, puis facturez. L’ancienne facture sera remplacée.';
      tools = action('transferQuote', 'Facturer la correction', '', 'btn primary') +
        action('fixCancel', 'Abandonner', q.ref);
    } else if (frozen) {
      const inv = [...b.papers.values()]
        .filter((p) => p.quote === q && ['invoice', 'progress'].includes(p.kind) && !p.canceled)
        .at(-1);
      if (inv) tools = button(inv).replace('Corriger<', 'Corriger ' + esc(inv.ref) + '<');
      else if (Sales.marketOf?.(q.ref)) tools = action('markets', 'Ouvrir le marché', q.ref);
      else if (!versionIssue(q)) {
        const paid = received(q);
        tools = action('versionNew', paid ? 'Modifier en gardant l’acompte' : 'Modifier dans une nouvelle version', q.ref);
        if (paid) text = text.replace(/Devis verrouillé.*$/, 'Acompte de ' + monetary(paid) + ' reçu. Devis verrouillé.');
      }
    } else if (from) {
      const paid = received(q);
      text = 'Nouvelle version de ' + from.source + (paid ? ' · acompte de ' + monetary(paid) + ' repris' : '') + '.';
      tools = action('fixOpen', 'Voir ' + from.source, from.source);
    }
    box.hidden = !text;
    box.innerHTML = '<span>' + esc(text) + '</span>' + (tools && '<span class="fixTools">' + tools + '</span>');
  }

  function handle(k, el) {
    const key = el?.dataset?.key;
    try {
      switch (k) {
        case 'fixInvoice':
          ask(key);
          break;
        case 'fixConfirm':
          confirmFix();
          break;
        case 'fixOpen': {
          const q = docs.find((d) => d.ref === key);
          if (q) open(q);
          break;
        }
        case 'fixCancel': {
          const q = docs.find((d) => d.ref === key),
            inv = q && correction(q)?.invoice;
          if (!inv) break;
          // Une note, un achat ou une préparation peut déjà citer ce brouillon.
          // Rejouer les liens avant de confirmer l’abandon et conserver les échanges.
          const before = docs;
          const keep = Sales.supply().touches?.has('quote:' + q.ref);
          if (keep) {
            const draft = { ...q };
            delete draft.corrects;
            docs = docs.map(d => d === q ? draft : d);
          } else docs = docs.filter((d) => d !== q);
          try {
            Sales.record([], true);
          } catch (error) {
            docs = before;
            throw error;
          }
          open(inv.quote);
          Sales.detail(inv.ref);
          tell('Correction abandonnée. La facture ' + inv.ref + ' est inchangée.' +
            (keep ? ' Le brouillon et ses échanges sont conservés.' : ''));
          break;
        }
        case 'versionNew':
          newVersion(docs.find((d) => d.ref === key));
          break;
        default:
          return false;
      }
    } catch (error) {
      if ($('fixError')) $('fixError').textContent = error.message;
      else tell(error.message);
    }
    return true;
  }
  return { correction, received, batch, explain, refund, button, banner, handle, versionIssue, withdrawIssue };
})();
