# Pilotage d’une entreprise du bâtiment

## Essai en cinq minutes

1. Sur un profil de navigateur sans dossier, ouvrir le fichier autonome. La démonstration comporte dix chantiers, onze devis et six mois de ventes fictives. Ouvrir un mois pour examiner les factures et les règlements qui composent chaque somme.
2. Sélectionner **Mon dossier local**, puis **Partir du seul devis exemple**. Les autres données fictives restent en dehors du dossier. L’import d’un fichier ou la création d’un premier devis permettent de démarrer autrement.
3. Vérifier l’étude et les mentions du devis. Ouvrir **Chantier** et confirmer le gel des données. Pour cette rénovation, le coût prévu est de 3 991,60 € HT. La vente vaut 5 108,20 € HT.
4. Saisir une consommation de quatre lots à 1 025 € HT. Le chantier dépasse alors son budget de 108,40 €. Affecter une intervention de sept heures à 20 € par heure. Seul le pointage ajoute les 140 € au coût, soit un dépassement de 248,40 €.
5. Transférer le devis vers une facture de simulation. Le solde de 5 619,02 € TTC reste indépendant des coûts. Après un règlement de 1 000 €, vérifier qu’il reste 4 619,02 € sur le chantier et dans les échéances. Utiliser **Exporter le dossier**, puis tester l’import dans un profil vierge.

## Conventions de calcul

- Le devis fige le prix vendu et le budget de revient hors options. Les quantités ont au plus trois décimales. Le moteur Rust calcule les coûts au centime par poste. Si l’étude est incomplète, le budget manuel doit être positif. Un budget nul ne permet pas de calculer un pourcentage.
- **Reprendre un poste du devis** renseigne la désignation et l’unité. Saisir le prix d’achat réel. Dans le récapitulatif, dix unités consommées pour huit prévues indiquent un écart de +2 unités, soit +25 %. Le rapprochement est indicatif et exige un seul poste hors options de mêmes désignation et unité, casse comprise. Un article composite peut nécessiter un contrôle manuel.
- Les dépenses couvrent les achats et prestations imputés. Ne pas ressaisir une heure de travail déjà pointée comme achat. Le coût horaire est arrondi au centime à chaque intervention, demi-centime vers le haut. Les montants financiers sont stockés sous forme de chaînes décimales en centimes.
- La marge sur facturé compare la facturation HT nette d’avoirs aux coûts déjà constatés. Un chantier inachevé peut présenter une marge négative avant la prochaine situation. Le pourcentage de budget consommé ne mesure pas l’avancement physique.
- Les ventes cumulent les factures et les situations de période, diminuées des avoirs, jusqu’à aujourd’hui. Les acomptes sont inclus une seule fois dans les encaissements. Un règlement ventilé entre plusieurs factures est réparti selon les imputations. Un avoir imputé ne constitue pas un encaissement. Les encaissements sont classés par date d’encaissement, hors annulations à ce jour.
- Le solde TTC vient des échéances du journal, y compris les retenues, les dates futures et les affectations déjà saisies. Les retenues en attente de confirmation ne figurent pas en retard. Le solde peut donc différer des ventes moins les encaissements. Une écriture future est déjà prise en compte dans le journal.
- Les tableaux reflètent le journal courant à chaque ouverture. Ils ne constituent ni un arrêté comptable ni un historique immuable.

## Limites de l’atelier

Un chantier correspond à un devis. Le gel ne prouve ni l’accord du client ni le droit d’intervenir ou d’encaisser. Une modification ultérieure du devis nécessite une copie. La clôture d’un chantier bloque ses dépenses et ses pointages jusqu’à sa réouverture. Les pièces de vente restent indépendantes.

Un créneau couvre une seule journée civile. Les salariés sont distingués par leur nom normalisé, ce qui impose de différencier les homonymes. Les nouvelles saisies de pointages futurs sont refusées. Le suivi des heures ne génère ni paie ni déclaration. La gestion est locale, sans synchronisation d’équipe. Le répertoire regroupe les devis par code tiers confirmé et sépare les devis sans code.

Le premier chantier fait évoluer l’export vers **BatiCraft/Dossier-7**. Dès le premier événement du [journal étendu](achats-stocks.md), l’export utilise **BatiCraft/Dossier-8**, avec ou sans chantier. Les formats précédents restent lisibles. Un conflit d’horaires, une référence orpheline ou deux versions différentes du même chantier bloquent l’import. Préserver les exports avant tout changement de navigateur ou d’emplacement du HTML. Les exports contiennent des données en clair et des coûts internes.

## Contrôles et références

Les scénarios CHA-001 à CHA-004, CHA-007, CHA-008, MOB-001 et BIR-001 à BIR-003 sont des prototypes. Les tests de calcul et de restauration démarrent avec `node --test tests/wasm.mjs` après compilation. Le parcours Chrome passe par `python3 tests/atelier.py` et `tests/pilotage.py`.

Les descriptions publiques [du pilotage financier](https://www.kalitics.com/logiciel-suivi-financier), [du suivi de chantier](https://www.kalitics.com/logiciel-suivi-chantier) et [du planning](https://www.kalitics.com/planning) de Kalitics ont servi à sélectionner les parcours. Les scénarios du [catalogue](parite.csv) précisent les références fonctionnelles Sage. L’interface, les calculs, les données fictives et les limites sont propres à BatiCraft.
