# Comptabilité générale de travail

Cette extension du [dossier cabinet](cabinet.md) s’essaie hors ligne sur des données fictives. Elle ne tient pas de livres définitifs. Ne transmettez aucun brouillon à l’administration. Une écriture équilibrée peut comporter un montant, une date ou une affectation erronée.

## Vérifier la démo en cinq minutes

1. Ouvrir **Comptabilité → Grand livre**. La période initiale couvre l’année civile en cours. La date en haut à droite permet de changer les bornes incluses. Depuis les écritures du dossier cabinet, **Ouvrir au grand livre** reprend le mois affiché.
2. Sur **411000 · Clients**, retrouver 139 150 € au débit, 114 599,65 € au crédit et un solde débiteur de 24 550,35 €. Filtrer par journal et rechercher EX-F104. Ouvrir le numéro pour retrouver les contreparties. Le cumul conserve les lignes masquées par le filtre.
3. Dans **Lettrage**, choisir EX-C104. Examiner la paire proposée à 23 430 €, puis confirmer. Sur EX-C101, le règlement partiel laisse un écart. L’application bloque le lettrage déséquilibré. Le délettrage conserve le motif. Aucune de ces actions ne crée de règlement.
4. Dans **Bilan et résultat**, vérifier les réserves. Sans TVA renseignée, FA-001 et PA-001 restent hors des propositions. L’absence de charges rend le résultat incomplet. Dans le dossier cabinet, renseigner la TVA selon une pièce fictive, puis contrôler de nouveau les comptes fournisseur, achats, banque et TVA.
5. Avec **Nouvelle écriture**, essayer **Modèle de frais bancaires**, donner une référence unique et saisir 12,50 € au débit. **Équilibrer la dernière ligne** complète le crédit sur le compte banque paramétré. Vérifier la ventilation éventuelle de TVA, puis enregistrer. Ouvrir l’écriture sur le compte 627000 et la contrepasser avec un motif. Les deux écritures restent visibles.
6. **Exporter les comptes** crée un ZIP local en clair. Vérifier les contrôles avant toute transmission. **Exporter le dossier** dans la barre latérale sert à la sauvegarde complète en JSON. Importer ce JSON avec la même version ou une version compatible. La démonstration reste en mémoire jusqu’au rechargement.

## Périmètre des simulations

| Repère | Ce que calcule l’atelier | Point à vérifier |
| --- | --- | --- |
| GL-001 | Grand livre chronologique par compte et balance générale, en centimes entiers | Le cumul commence à la date sélectionnée. L’export du compte et le ZIP ignorent la recherche. Les journaux automatiques reprennent le paramétrage actuel du cabinet, y compris les pièces encore en revue. |
| GL-002 | Lettrage de lignes complètes pour un seul compte client ou fournisseur et un seul code tiers | Une paire proposée dépend du montant. Contrôler l’identité et les références. Si une ligne est hors période ou modifiée, le groupe est suspendu dans la vue. |
| GL-003 | Bilan et compte de résultat simplifiés par classes, avec ventilation des tiers et comptes à classer | Aucun inventaire, amortissement, impôt, provision ni report automatique. Un écart reste visible. Aucun montant ne vient équilibrer artificiellement le bilan. |
| GL-004 | Aperçu des 18 champs du modèle BIC en euros et contrôle local d’un fichier d’essai | Ni validation irréversible, ni séquence définitive, ni garantie d’exhaustivité. Le TXT de travail est incomplet. Le lecteur ne remplace aucun contrôle officiel. |
| GL-005 | Opérations diverses sur les classes 1 à 7 et à-nouveaux sur les classes 1 à 5. Deux à cent lignes, comptes de six à dix chiffres, un seul côté par ligne | Reprendre les soldes une seule fois à l’ouverture. Toute reprise à une autre date dans la période est signalée et écartée. La contrepassation des à-nouveaux est datée du jour d’ouverture. |
| GL-006 | Paiement fournisseur documenté en TTC sur le journal de banque | Seul le montant effectivement payé et relevé sur un justificatif est saisi. Le règlement HT d’origine reste intact. |

### Paiement fournisseur partiel

Sur la démo, ouvrir **Factures d’achat → FA-001** puis la revue du cabinet. Sur une facture fictive de 327,60 € HT, saisir 65,52 € de TVA. PA-001 enregistre déjà 100 € HT. Supposer que le relevé bancaire fictif indique exactement 120 € déboursés. Reporter 120 € dans le champ TTC du règlement, avec sa référence bancaire et la date du justificatif. L’exemple ne constitue pas une règle de conversion.

Dans **Grand livre**, contrôler les 393,12 € au crédit du fournisseur et les 120 € au débit. Le solde créditeur est de 273,12 € pour cette facture. La balance âgée opérationnelle affiche encore 227,60 € HT. Ouvrir le mouvement de banque pour retrouver le justificatif. Le CSV mensuel conserve sa référence et sa date.

Pour retirer une information erronée, effacer les trois champs du règlement dans la revue et enregistrer. L’historique de sauvegarde conserve les anciennes saisies. En cas de changement de TVA, vérifier les éventuelles exclusions et le lettrage. Les montants ne sont jamais extrapolés à partir d’un taux supposé.

### Points à examiner

Les comptes 401 et 411 nécessitent le code et le nom du tiers. L’interface les exige aussi sur les comptes client et fournisseur du cabinet. Les comptes proposés et la date comptable doivent être validés avec un professionnel. Les écritures manuelles ne modifient ni trésorerie opérationnelle, ni factures, ni stocks. Une alerte signale les références communes entre une OD active et une pièce automatique dans la période. Les deux montants restent inclus jusqu’à correction.

Les règlements clients et fournisseurs peuvent partager une référence. Lorsque deux mouvements se retrouvent dans le même journal avec le même numéro, la préparation les écarte et affiche une alerte. Deux vues mensuelles ne sont donc pas toujours additionnables. Vérifier les opérations écartées sur la période entière.

## Exports et conservation

Le ZIP contient `Grand-livre.csv`, `Balance.csv`, `Etats.csv`, `Controles.csv` et `Lire-moi.txt`. Un cumul positif est débiteur. Les justificatifs restent dans le dossier cabinet. Le ZIP ne contient ni le fichier de sauvegarde, ni les relevés bancaires, ni le brouillon FEC. Le journal JSON Dossier-8 accepte cinq nouveaux événements de travail, `glEntry`, `glReverse`, `glMatch`, `glUnmatch` et `cabPayment`. Une version antérieure peut refuser cette sauvegarde. Conserver une copie avant migration.

## Références de conception

- [ANC, Plan comptable général au 1er janvier 2026](https://www.anc.gouv.fr/files/anc/files/1_Normes_fran%C3%A7aises/Plans%20comptables/2026/PCG--1er-janvier-2026.pdf), organisation du grand livre et présentation des comptes annuels.
- [Livre des procédures fiscales, article A47 A-1](https://www.legifrance.gouv.fr/codes/article_lc/LEGIARTI000027804775/2026-07-23), champs et structure du fichier des écritures comptables.
- [DGFiP, BOI-CF-IOR-60-40-20](https://bofip.impots.gouv.fr/bofip/9028-PGP.html/identifiant%3DBOI-CF-IOR-60-40-20-20170607), constitution du fichier et date de validation.

Ces références guident les contrôles du prototype. Elles ne constituent ni certification, ni preuve de parité avec un logiciel tiers.
