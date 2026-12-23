# Devis et factures clients dans BatiCraft

Revue du 23 décembre 2026. Le tableau compare les parcours de l’atelier aux fonctions décrites publiquement par Sage et Kalitics. Les éditions et options souscrites peuvent varier. Aucune installation cliente ni base de données réelle n’a servi de référence. Les documents produits par BatiCraft sont des simulations locales.

## Essayer sur un chantier de maçonnerie

Avant de changer de fichier HTML, utiliser **Exporter le dossier**. Un export du seul devis ne contient ni les pièces ni les règlements. Pour tester dans un profil de navigateur vide, utiliser des coordonnées fictives.

### Choisir le béton ou les tuiles

1. Sur un devis vierge, ouvrir **Options et moins-values → Exemple mur et couvertines**. Une finition de remplacement doit être une variante du poste. Ajouter séparément les travaux facultatifs.
2. Ouvrir **Choix du client**. Cocher les lots et les prestations retenus, puis choisir la finition. Une variante remplace la base. Les options non cochées ne changent ni le HT ni la TVA. Une ligne masquée peut rester comprise dans le prix du lot.
3. Vérifier les colonnes HT, TVA et TTC. Utiliser **Imprimer la simulation** pour donner au client une fiche avant/après sans les coûts internes. L’impression laisse le devis intact.
4. Si le choix convient, confirmer la sélection et appliquer. Sur un brouillon libre, une seule annulation rétablit l’ensemble. Pour un devis déjà engagé, l’écran propose un indice indépendant. L’accord client et les acomptes restent sur l’original. Si le nouvel indice doit reprendre un acompte, utiliser le parcours distinct **Modifier en gardant l’acompte** lorsque celui-ci est disponible.

La sélection ne vaut pas accord. Si le client répond par e-mail ou signe en ligne, consigner séparément la référence de la version acceptée et la preuve du retour. Une moins-value sur le marché se saisit dans le devis. Une déduction réservée au solde se saisit pendant le transfert.

### Vérifier la marge avant d’envoyer un devis

Dans **Prix et marges**, sélectionner les lignes à étudier ou utiliser **Sous le revient**. Les options restent hors calcul. Un poste sans coût renseigné empêche l’affichage d’une marge totale trompeuse. Renseigner ses fournitures, sa pose et ses frais.

- Pour un poste au forfait de 175 € de revient, viser 25 % de marge sur vente donne 233,34 € HT, en l’absence de remise. Le calcul choisit le premier prix en centimes qui atteint la cible.
- Pour 100 € de fournitures, 60 € de pose et 15 € de frais, appliquer respectivement 1,25, 1,35 et 1 donne 221 € HT.
- La cible tient compte de la remise de ligne. Les moins-values sont ensuite ventilées au même taux de TVA. Un lot vendu 180 € HT après remise avec 180 € de revient et 20 € de moins-value affiche une marge de −20 €.

Contrôler la colonne de marge prévue et le TTC. L’option **Ne pas baisser les prix** est activée au départ. Une confirmation applique les modifications au brouillon et une annulation les rétablit ensemble. Sur un devis engagé, comparer les résultats puis préparer un indice distinct. Les coûts et la marge sont internes.

### Facturer seulement les travaux réalisés

Créer un autre devis fictif avec un mur de 20 m² à 95 € HT et 10 mètres linéaires de couvertines à 48 € HT. Pour ce test seulement, les deux postes ont une TVA de 20 %. Le marché vaut 2 380 € HT et 2 856 € TTC, sans acompte, retenue ni déduction.

Dans **Transférer → Situation de travaux**, cocher **Avancement par poste**. Saisir les quantités réalisées depuis le début du chantier ou les pourcentages cumulés. Continuer avec **Situation suivante**. Pour remplir une tranche, saisir le taux à appliquer puis utiliser son bouton. Pour le solde, appliquer 100 % partout.

| Situation | Mur cumulé | Couvertines cumulées | HT de la période | TVA de la période | TTC de la période |
| --- | ---: | ---: | ---: | ---: | ---: |
| 1 | 10 m² | 0 ml | 950 € | 190 € | 1 140 € |
| 2 | 20 m² | 5 ml | 1 190 € | 238 € | 1 428 € |
| Solde | 20 m² | 10 ml | 240 € | 48 € | 288 € |
| Total des pièces | | | **2 380 €** | **476 €** | **2 856 €** |

La deuxième situation facture les 10 m² et 5 ml supplémentaires. Le pourcentage général est une synthèse pondérée du HT net. Les montants sont établis à partir des postes et de la TVA par taux. Une quantité saisie est convertie en pourcentage au centième près. Contrôler l’arrondi indiqué, notamment pour les grandes quantités.

- **Reprendre l’étude** reprend uniquement les taux d’une étude sans avenant, compte prorata, paiement direct, avoir ou versement saisi dans l’étude. Le rapprochement compare les tranches, les désignations et le HT. Contrôler les quantités, unités et taux de TVA car l’étude historique ne les fige pas.
- Un poste ne peut pas reculer. Une tranche avec un poste déjà plus avancé reste inchangée si le taux demandé est trop faible. Les situations détaillées se poursuivent individuellement.
- **Corriger** reprend la dernière situation interne encore éligible. Contrôler les cumuls, les dates, les échéances et toute retenue avant de valider à nouveau. L’historique conserve le retrait. Une pièce communiquée suit un autre parcours.
- Un acompte préparé sur le devis et un versement enregistré sur une facture sont deux opérations différentes. Vérifier le mode d’imputation dès la première situation. Une moins-value de facture sur une chaîne de situations se saisit au solde.

Le format **Dossier-10** empêche les anciens lecteurs de recalculer les situations détaillées avec un taux global. Conserver la sauvegarde du dossier d’origine. Un ancien HTML ne peut pas lire ce nouveau format.

### Ajouter un portillon en cours de chantier

Cet exercice fictif utilise deux taux de TVA pour tester les calculs. Leur choix ne constitue pas un conseil fiscal.

1. Partir d’un devis de 1 000 € HT de maçonnerie à 20 %. Transférer une première situation à 50 %. La pièce vaut 600 € TTC.
2. Sur **Situation suivante**, cliquer sur **Ajouter un avenant**. Saisir deux éléments de portillon à 250 € HT chacun et choisir 10 % pour cet exercice. **Imprimer le projet** produit une simulation avec l’en-tête du devis. L’impression ne modifie aucune pièce.
3. Après accord, renseigner sa date et la référence interne du courriel ou de la signature. Pour reprendre une ligne de l’étude HT, vérifier son forfait et choisir le taux de TVA. Indiquer un cumul de 20 % sur le complément. Conserver le mur à 50 % et choisir **Intégrer à la situation**. Jusqu’à la validation, les nouveaux postes peuvent être modifiés ou retirés.
4. Le marché passe à 1 500 € HT. Les 500 € HT déjà facturés représentent maintenant 33,33 % du marché. Le nouveau cumul est de 40 % et la situation supplémentaire vaut 110 € TTC. La première pièce reste inchangée.
5. Pour le solde, passer tous les cumuls à 100 % et déduire une moins-value de facture de 50 € HT sur le taux à 10 %. La dernière situation vaut 985 € TTC. Le décompte retrouve **1 695 € TTC** facturés, soit 600 + 110 + 985.

**Factures clients → ouvrir une situation → Décompte du marché** reprend toutes les situations du devis, même depuis la première pièce. Le décompte distingue le travail restant du solde à encaisser. Les retenues ouvertes font partie du solde. Les acomptes reçus et déduits, les règlements, les avoirs imputés et les avoirs encore disponibles sont présentés séparément. Le CSV comporte une ligne par situation, sans total supplémentaire à additionner. Sur Mac, ⌘P imprime le décompte lorsqu’il est affiché.

Le marché accepte 50 postes complémentaires positifs, chacun avec une référence distincte. Un avenant n’est enregistré qu’à la validation d’une situation avec un montant de période positif. Le projet imprimé ne consigne aucun accord. Conserver la preuve séparément. Les données de l’accord sont en clair dans la sauvegarde complète **Dossier-11**. Le décompte est une simulation à l’échelle du devis, sans procédure d’approbation externe.

### Préparer une seule relance pour plusieurs factures

Dans **Factures clients → Relance groupée**, choisir un compte et, si nécessaire, un minimum échu par facture. Sélectionner les pièces, vérifier le détail par échéance puis imprimer le relevé ou copier le texte. Le ton proposé tient compte de la facture la moins relancée de la sélection.

Les futures échéances, les retenues en attente de confirmation et les comptes avec un avoir disponible sont écartés. Les promesses de règlement sont respectées jusqu’au jour prévu inclus. Une note interne ne suffit pas à lever une promesse. Les envois déjà consignés le jour même sont exclus. Après un contact effectué hors de BatiCraft, confirmer le canal et la prochaine date pour alimenter les historiques. Aucun message ne part de l’atelier.

## Écarts observés et ordre de travail proposé

« Disponible » désigne ici une manipulation possible dans le prototype. Les liens en dernière colonne renvoient à la documentation des éditeurs. Les travaux proposés sont des critères de vérification pour BatiCraft.

| Priorité | Parcours | Disponible dans le prototype | Ce qui reste à faire ou à vérifier | Référence |
| --- | --- | --- | --- | --- |
| 1 | Marché et avenants | Projet imprimable, postes complémentaires après accord, avancement distinct, reprise et décompte par devis | Regrouper plusieurs devis sur un chantier. Importer un avenant multi-postes depuis une commande ou un devis complémentaire, gérer une diminution en cours de chaîne et suivre le circuit d’approbation. | [Sage, marché][marche] · [Sage, décompte][decompte] · [Kalitics, décompte][dgd] |
| 1 | Quantités et tranches | Cumul global, par lot ou poste, déduction des avances, retenue, impression et XML de simulation | Conserver la quantité exacte en plus du taux arrondi. Vérifier les unités avec décimales imposées, les très petits montants et les changements de marché après une situation. | [Sage, avancement][progress] · [Kalitics, situations][kal] |
| 1 | Paiements directs et prorata | Étude HT et rapprochements locaux | Ventiler une part payée directement au sous-traitant et un compte prorata sur plusieurs pièces avec ajustement final, sans double déduction. | [Kalitics, marchés][erp] |
| 1 | Accords et versions | Suivi d’envoi, choix combinés, fiche imprimable, nouvel indice et saisie d’une preuve | Relier la signature à la version exacte du document, conserver la preuve externe, traiter l’expiration et le refus. | [Kalitics, signature][kal] |
| 1 | Facturation électronique | Contrôles de cohérence, XML interne, parcours fictifs de transmission et rejet | Valider de vrais formats d’échange, raccorder une plateforme, récupérer les statuts et conserver les preuves. L’atelier ne produit pas de Factur-X exploitable. | [Kalitics, facturation][kal] · [Sage Connect][sage] |
| 1 | Conservation des pièces | Journal local et relecture des sauvegardes | Prévoir numérotation définitive, droits distincts, protection de l’historique, sauvegarde supervisée et restauration éprouvée avant usage réel. | [Limites de l’atelier](devis-factures.md) |
| 2 | Devis et options | Lots, lignes hors total, substitutions, moins-values, papier à en-tête | Comparer les règles d’actualisation, de remise et d’escompte, tester l’impression de plusieurs variantes sur de longs devis et la révision des prix par bibliothèque. | [Sage, pied du devis][pied] |
| 2 | Appels d’offres et métrés | DPGF en CSV ou tableau collé, réponse CSV, formules de métrés | Lire et restituer un classeur natif avec ses onglets et formules. Ajouter un import BiMétré vérifié sur deux lots. | [Kalitics, chiffrage][prix] · [Sage, fiche produit][fiche] |
| 2 | Ouvrages et marges | Feuille de prix par tranche, coûts manquants, détection des pertes, objectif de marge et coefficients par poste de coût | Vérifier les ouvrages imbriqués, les pertes, les cadences, les coûts de matériel et de sous-traitance dans un chiffrage multi-lots. | [Kalitics, chiffrage][prix] |
| 2 | Bons et transferts | Transferts, livraisons, retours, avoirs et situations simples groupées | Étendre les retours rapprochés aux factures multi-taux. Tester les transferts partiels successifs et les bons issus de plusieurs devis. | [Sage, transferts][transfert] |
| 2 | Recouvrement | Sélection par client, seuil, trois tons, relevé et prochaine action | Connecter l’envoi à une autorisation explicite, tracer les retours et les échecs, gérer des calendriers personnalisables par client. | [Sage, relances][relances] · [Kalitics, recouvrement][kal] |
| 2 | Banque et cabinet | Échéanciers, paiements ventilés, exports et rapprochements simulés | Tester un aller-retour avec le logiciel du cabinet, prévenir les doubles imports et réconcilier les rejets. Aucun compte bancaire réel n’est connecté. | [Kalitics, connecteurs][erp] |
| 3 | Travail partagé | Un profil de navigateur, exports et reprise contrôlée du journal | Tester deux opérateurs modifiant le même devis, une validation concurrente et la restauration après perte d’un appareil. | [Limites locales](../README.md) |

## Reproduire les contrôles

Les contrôles de [marge](../tests/quote-pricing.mjs), [révision du marché](../tests/addenda.mjs) et [décompte](../tests/statement-market.mjs) utilisent le moteur WebAssembly. Les parcours Chrome correspondants sont [quote_pricing.py](../tests/quote_pricing.py), [addenda.py](../tests/addenda.py) et [statement_market.py](../tests/statement_market.py).

Les jeux d’essai utilisent des données fictives. Les scénarios détaillés sont [DEV-027](../tests/choices.mjs), [FAC-011 et FAC-012](../tests/situation-lines.mjs) et [REG-010](../tests/collection.mjs). Les parcours navigateur sont dans [choices.py](../tests/choices.py), [situation_lines.py](../tests/situation_lines.py) et [collection.py](../tests/collection.py).

Exécuter les commandes depuis la racine du dépôt avec les prérequis du [guide](../README.md).

```sh
python3 scripts/build_ui.py
node --test tests/wasm.mjs
python3 tests/atelier.py
```

La documentation historique de Sage décrit des mécanismes de travail qui peuvent différer selon l’édition de Batigest. Les pages Kalitics décrivent l’offre de l’éditeur. Cette comparaison ne vaut ni validation d’une équivalence complète ni certification.

[marche]: https://sagebatigest.online-help.sage.fr/wp-static-content/static-pages/fr_FR/pe/ventes/factures/en-tete_d_une_facture.htm
[dgd]: https://www.kalitics.com/decompte-general-definitif
[progress]: https://sagebatigest.online-help.sage.fr/wp-static-content/static-pages/fr_FR/pe/ventes/factures/fenetre_avancement.htm
[decompte]: https://sagebatigest.online-help.sage.fr/wp-static-content/static-pages/fr_FR/pe/chantiers/decompte_definitif/decompte_definitif.htm
[transfert]: https://sagebatigest.online-help.sage.fr/wp-static-content/static-pages/fr_FR/pe/ventes/devis/mise_a_jour_des_devis/liste_des_devis_-_transf%C3%A9rer.htm
[pied]: https://sagebatigest.online-help.sage.fr/wp-static-content/static-pages/fr_FR/pe/ventes/devis/mise_a_jour_des_devis/pied_du_devis/pied_du_devis.htm
[relances]: https://sagebatigest.online-help.sage.fr/wp-static-content/static-pages/fr_FR/faq/content/faq/comment%20effectuer%20des%20relances%20clients.htm
[kal]: https://www.kalitics.com/devis-et-facturation
[erp]: https://www.kalitics.com/erp-btp
[prix]: https://www.kalitics.com/etude-prix-chiffrage
[sage]: https://www.sage.com/fr-fr/produits/sage-batigest-connect/
[fiche]: https://www.sage.com/fr-fr/-/media/files/sagedotcom/france/documents/pdf/documentation-produits/2025/6-fp-batigest_connect_072025.pdf#page=2
