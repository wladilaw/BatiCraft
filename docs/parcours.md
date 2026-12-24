# Parcours du prototype

Le [catalogue](parite.csv) contient 147 scénarios. Après les 42 premiers, ce lot en porte 104 au stade **prototype**. Il reste un cas ouvert. Ce statut signale un parcours disponible dans BatiCraft, avec les limites ci-dessous. Le statut **vérifié** exige une comparaison documentée sur une version identifiée du logiciel de référence. Aucun scénario ne le revendique.

## Essayer les nouveaux parcours

Commencer par le [rapprochement de la commande BC-001](achats-stocks.md), puis consulter ses effets sur le chantier. Les fiches de démonstration sont fictives. Un export hors du navigateur est en clair.

| Domaine | Scénarios de ce lot | Couverture | Sélection de tests |
| --- | --- | --- | --- |
| Achats et stock (19) | ACH-001 à 005, AVA-001 à 007, REG-009, STK-001 à 006 | Commandes, ventilation des réceptions, retours, réapprovisionnement, inventaire, transport, sous-traitance, heures et échéances | [achats.py](../tests/achats.py), [magasin.py](../tests/magasin.py), [pointage.py](../tests/pointage.py), [supply.mjs](../tests/supply.mjs) |
| Catalogue et tarifs (18) | BIB-001 à 009, EXT-001 à 004, PRX-006 à 010 | Unités, conditionnements, familles, étiquettes, tarifs à date, ouvrages imbriqués et révision ciblée des devis | [catalog-ui.mjs](../tests/catalog-ui.mjs), [assemblies.mjs](../tests/assemblies.mjs), [ouvrages.py](../tests/ouvrages.py), [purchases.mjs](../tests/purchases.mjs) |
| Devis et consultations (18) | AOF-001, DEV-003, DEV-008, DEV-011, DEV-013 à 014, DEV-016 à 020, IHM-001 à 002, IHM-005, MET-001 à 004 | Tranches, métrés, prix cibles, escompte, accord, raccourcis et réponse CSV | [consultation.py](../tests/consultation.py), [metres.py](../tests/metres.py), [tranches.py](../tests/tranches.py), [ajustement.py](../tests/ajustement.py), [presentation.py](../tests/presentation.py), [ops.mjs](../tests/ops.mjs) |
| Dossiers et contacts (10) | DOS-001 à 007, TIE-001 à 003 | Préférences par profil, classement, recherche, adresses, restauration, courriers, impression sur deux pages | [contacts.py](../tests/contacts.py), [dossiers.py](../tests/dossiers.py), [presentation.py](../tests/presentation.py), [ops.mjs](../tests/ops.mjs) |
| Ventes et suivi financier (11) | FAC-001 à 002, FAC-006, FAC-008, FAC-012 à 014, FAC-016 à 017, FIN-001, REG-006 | Bons clients, retours et avoirs, situations, version provisoire, acomptes, décompte HT et états mensuels | [livraisons.py](../tests/livraisons.py), [situations.py](../tests/situations.py), [etats.py](../tests/etats.py), [fulfilment.mjs](../tests/fulfilment.mjs), [progress.mjs](../tests/progress.mjs) |
| Chantiers et terrain (7) | CHA-005 à 006, FOL-001 à 002, MOB-002 à 004 | Rattachement d’un deuxième devis, pointage groupé, notes et photo sur tâche, consultation hors connexion | [etats.py](../tests/etats.py), [pointage.py](../tests/pointage.py), [terrain.py](../tests/terrain.py), [achats.py](../tests/achats.py), [reports.mjs](../tests/reports.mjs) |
| Entretien (9) | MSA-001 à 002, SAV-001 à 007 | Contrats, renouvellement, visites, garantie, coût des interventions et dédoublonnage des rapports | [maintenance.py](../tests/maintenance.py), [service.mjs](../tests/service.mjs) |
| Échanges et journaux (12) | EDI-001 à 005, MIG-001 à 006, PFA-001 | Aller-retour des fiches en CSV, journaux séparés, simulation XML et traçabilité du rejet | [dematerialisation.py](../tests/dematerialisation.py), [journaux.py](../tests/journaux.py), [journals.mjs](../tests/journals.mjs), [einvoice.mjs](../tests/einvoice.mjs) |

## Limites à connaître avant les essais

- **Achats.** Les engagements et règlements sont suivis en HT. Les échanges distributeurs produisent des fichiers locaux. Le poste de coût d’un matériau apparaît lors de sa consommation. Les corrections peuvent être bloquées par la clôture du chantier.
- **Devis.** Exporter la bibliothèque temporaire d’ouvrages en JSON séparément. Les lignes déjà insérées dans les devis restent dans le dossier. L’ajustement répartit le nouveau total sur les prix unitaires existants. Un poste ajouté après coup conserve son prix de saisie. Les options et lignes gratuites sont exclues. Une cible impossible au centime est refusée.
- **Accord.** Saisir la référence d’une acceptation déjà reçue par courriel ou signature en ligne. Conserver l’original à part. La saisie verrouille le devis. BatiCraft n’authentifie aucune signature. Les contrôles de saisie et les aides France ne garantissent pas la conformité du dossier.
- **Ventes.** Le rapprochement d’un bon de retour et de son avoir est limité aux factures directes à un seul taux. L’étude de situations travaille en HT. Une étude compatible sans avenant ni ajustement permet de reprendre ses taux dans une [situation par poste](ecarts-devis-factures.md). Les postes complémentaires de l’étude peuvent être repris un par un dans **Ajouter un avenant**, après vérification de leur prix, de la TVA et de l’accord. Le compte prorata et les paiements directs restent dans l’étude. La création groupée de situations exige des chaînes indépendantes et compatibles. Le [marché multi-devis](ecarts-devis-factures.md#regrouper-les-devis-du-mur-et-du-dallage) présente ensemble les situations du même client. Les avenants en moins-value se déduisent sur les travaux restants à leur taux de TVA. Le regroupement de clients additionne les ventes et conserve les coûts communs au niveau du chantier.
- **États.** Comparer les modes débits et encaissements sur des factures simples. Repérer les exclusions signalées dans l’écran, notamment les chaînes avec avances ou avoirs. Les comptes de test, journaux et exports XML sont internes. Aucun dépôt fiscal, envoi Chorus Pro, fichier Factur-X ou paiement réel n’est produit.
- **Terrain et SAV.** Les profils locaux, l’accès compagnon, la coupure réseau, le paraphe et la synchronisation sont simulés. Utiliser uniquement des notes et images fictives. Toute personne ayant le fichier de sauvegarde peut le lire. Les profils ne constituent pas une séparation sécurisée des droits.
- **Sauvegarde.** Exporter le dossier avant un changement de navigateur ou de chemin du fichier. Ouvrir un dossier vide pour consulter un historique divergent. Les préférences du navigateur et les fichiers de travail exportés séparément ne sont pas inclus dans le dossier.

## Cas encore ouvert · DEV-010

Dans la consultation, **Exemple de métré CSV** charge deux lots avec 36 panneaux, 12,5 m² de parquet et 10 mètres linéaires de plinthes. [Le test de lecture](../tests/tender.mjs) couvre le tableau. La documentation [MINnD sur les quantités](https://minnd.fr/wp-content/uploads/2023/07/MINnD_TH03_UC07_02_Specification_LOP_017_2017.pdf) permet d’identifier des données métier. Il manque la structure vérifiable du fichier natif BiMétré.

Pour ajouter le lecteur, utiliser un export fictif autorisé à deux lots, relever l’outil et sa version, comparer l’ordre, les unités, les quantités et les arrondis, puis tester un fichier tronqué. Conserver le devis initial si une ligne est illisible. Ne jamais déposer un dossier d’entreprise dans le dépôt.

## Rejouer les contrôles

Avec les prérequis du [README](../README.md) et Playwright pour Python avec Chrome disponible, depuis la racine du dépôt, exécuter les commandes suivantes.

```sh
python3 scripts/pilot.py check
python3 scripts/build_ui.py
node --test tests/wasm.mjs
python3 tests/atelier.py
```

Le fichier `tests/wasm.mjs` importe déjà les suites de modules. Les lancer aussi individuellement ne doit pas gonfler le nombre de tests annoncé. Les comparaisons synthétiques du pilote utilisent des références internes.
