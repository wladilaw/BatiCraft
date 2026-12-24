'use strict';
// MV-001 / MV-002. L’objectif appartient au formulaire. Le journal enregistre
// uniquement la déduction HT vérifiée, comme pour une saisie manuelle.
const AmountTarget = (() => {
  const {check} = SalesBook;

  function quotation(w, basis) {
    // Devis non transféré, hors options. Les autres moins-values ont déjà
    // été ventilées par taux. Aucun acompte ne réduit le prix du devis.
    const rates = new Map();
    for (const [rate, ht] of basis.rates)
      rates.set(rate, {base:ht, left:ht, bp:scaled(rate,2)});
    return {w, rates, ...basis.free, deposit:0n, french:false};
  }

  function solve(plan,rate,target,bp=0,count=1) {
    const A = BalanceAllowance;
    check(target >= 0n, 'Saisissez un montant en euros avec deux décimales au maximum.');
    const before = A.preview(plan,rate,0n,bp).regular;
    check(before > 0n, 'Le solde est déjà nul ou négatif. Vérifiez les acomptes et la retenue.');
    check(target < before, 'La cible doit être inférieure à ' + monetary(before) + ' avant déduction.');
    const amount = A.forNet(plan,rate,target,bp,count);
    const at = ht => ({ht, value:A.preview(plan,rate,ht,bp).regular});
    const upper = at(amount);
    if (amount && upper.value === target) return {amount, choices:[]};
    // Un saut de TVA ou un échéancier peut exclure un total. Ne jamais
    // modifier l’objectif silencieusement, même pour un seul centime.
    const choices = amount ? [upper] : [];
    const max = A.cap(plan,rate,bp,count);
    if (max > amount) {
      // Si le centime suivant laisse trop peu pour les échéances,
      // le seul autre solde admissible est alors zéro.
      const next = amount + 1n;
      const lower = at(A.cap(plan,rate,bp,count,next) === next ? next : max);
      // Deux retraits consécutifs peuvent produire le même net lorsque
      // la retenue perd un centime. Afficher le HT qu'appliquera le clic.
      if (lower.value < target) choices.push(at(A.forNet(plan,rate,lower.value,bp,count)));
    }
    return {amount:0n, choices};
  }

  function suggestions(box, result, apply) {
    box.replaceChildren();
    for (const choice of result.choices) {
      const button = document.createElement('button');
      button.type = 'button';
      button.className = 'btn';
      button.textContent = 'Viser ' + monetary(choice.value) + ' (−' + monetary(choice.ht) + ' HT)';
      button.onclick = () => apply(choice.value);
      box.append(button);
    }
    box.hidden = !result.choices.length;
  }

  function exact(result) {
    check(result.amount > 0n, result.choices.length
      ? 'Objectif impossible au centime à ce taux. Choisissez un montant proposé ou modifiez la saisie.'
      : 'Aucune déduction possible à ce taux. Vérifiez le montant et les conditions du solde.');
    return result.amount;
  }
  return {quotation, solve, suggestions, exact};
})();
