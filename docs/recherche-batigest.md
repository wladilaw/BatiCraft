# Batigest, du devis à la situation de travaux

Relevé documentaire du 22 décembre 2026. Le [catalogue](parite.csv) contient 147 cas répartis entre 24 modules à la date du relevé. Chaque ligne propose un essai à partir d’une source. Aucun comportement n’a encore été comparé à une installation de référence.

## Quelle version comparer ?

La [présentation de Connect](https://www.sage.com/fr-fr/products/sage-batigest-connect/) et la [matrice des éditions](https://www.sage.com/fr-fr/-/media/files/sagedotcom/france/documents/pdf/documentation/df-sage-batigest-connect.pdf#page=1) établissent le périmètre commercial. Le [revendeur ADINFO](https://www.groupeadinfo.com/sage-batigest-connect/) confirme le parcours ventes, achats et chantiers. Une partie de l’aide détaillée concerne les anciennes versions. L’[aide clavier i7](https://sagebatigest.online-help.sage.fr/wp-static-content/whitepapers/fr_FR/sage%20batigest%20i7-%20les%20raccourcis%20clavier.pdf#page=1) est utile pour reconstituer les habitudes de saisie. Les raccourcis doivent être confirmés dans Connect avant de définir leurs équivalents macOS.

La [fiche d’installation Sage](https://fr-kb.sage.com/portal/app/portlets/results/viewsolution.jsp?page=1&position=0&solutionid=211010160109963) consultée mentionne la version 9.1 dans son édition d’avril 2026. [Altaïs](https://blog.tout-pour-la-gestion.com/sage-batigest-connect-v10-1-facture-electronique-plateforme-agreee-sage/) décrit en octobre une version 10.1 avec des évolutions de facturation électronique. Les scénarios EDI-003 à EDI-006 portent donc sur une version rapportée par un revendeur. Aucun de ces documents ne permet d’identifier la version d’une entreprise particulière.

## Premier parcours à reproduire

| Étape | Comportement à observer | Test décisif |
| --- | --- | --- |
| [En-tête](https://sagebatigest.online-help.sage.fr/wp-static-content/static-pages/fr_FR/pe/ventes/devis/mise_a_jour_des_devis/entete_du_devis/en-tete_du_devis.htm) | La correspondance entre le code d’état et l’acceptation est réglable. | Faire signer un devis puis tenter d’en modifier le prix. Refaire le transfert depuis un brouillon. |
| [Structure](https://sagebatigest.online-help.sage.fr/wp-static-content/static-pages/fr_FR/pe/ventes/devis/mise_a_jour_des_devis/corps_du_devis/gerer_des_tranches_et_des_sous-tranches.htm) | Jusqu’à six niveaux au total. Un titre retiré peut laisser les enfants à l’étage supérieur. | Au niveau six, changer une ligne de 1 €. Chaque ancêtre doit enregistrer exactement 1 € de variation. |
| [Bibliothèque](https://sagebatigest.online-help.sage.fr/wp-static-content/static-pages/fr_FR/pe/_popups/element_ouvrage.htm) et [métrés](https://sagebatigest.online-help.sage.fr/wp-static-content/static-pages/fr_FR/pe/ventes/devis/mise_a_jour_des_devis/corps_du_devis/usage_metre_formules_calcul_dans_corps_document.htm) | Un ouvrage peut en contenir un autre. Une variable de tranche peut alimenter les éléments descendants. | Modifier une hauteur dans un seul lot et contrôler les lots voisins. Comparer les [priorités de calcul](https://sagebatigest.online-help.sage.fr/wp-static-content/static-pages/fr_FR/pe/initialisation/metres-types/operations_mathematiques_autorisees_dans_un_metre.htm). |
| [Déboursé et prix](https://sagebatigest.online-help.sage.fr/wp-static-content/static-pages/fr_FR/pe/fichiers/elements/mise_a_jour_des_elements/fiche_element_fourniture_-_onglet_tarification.htm) | Le taux de bénéfice porte sur le revient. Le pourcentage de marge nette prend la vente comme base. | Coût 100 €, vente 125 €. Les deux taux valent respectivement 25 % et 20 %. |
| [Prix fixe](https://sagebatigest.online-help.sage.fr/wp-static-content/static-pages/fr_FR/pe/ventes/devis/mise_a_jour_des_devis/corps_du_devis/fenetre_prix.htm) et [révision](https://sagebatigest.online-help.sage.fr/wp-static-content/static-pages/fr_FR/pe/ventes/devis/actualisation_des_tarifs/actualisation_des_tarifs_de_devis.htm) | Distinguer vente posée, article et pose. Une modification du catalogue ne doit jamais réécrire tous les devis existants. | Réviser uniquement le coût de l’un de deux devis et vérifier l’autre après réouverture. |
| [Frais](https://sagebatigest.online-help.sage.fr/wp-static-content/static-pages/fr_FR/pe/ventes/devis/mise_a_jour_des_devis/corps_du_devis/saisir_des_frais_dans_un_document.htm) | Les frais peuvent être répartis par catégorie de déboursé ou selon une clé choisie. Les prix figés sont exclus. | Rejouer le calcul ci-dessous, puis verrouiller une catégorie. |
| [Pied du devis](https://sagebatigest.online-help.sage.fr/wp-static-content/static-pages/fr_FR/pe/ventes/devis/mise_a_jour_des_devis/pied_du_devis/pied_du_devis.htm) | Une variante figure séparément. La remise de ligne suit la révision et les frais. L’escompte porte sur le montant commercial net. | Distinguer une ligne masquée à l’impression d’une option visible exclue du total. |
| [Acompte](https://sagebatigest.online-help.sage.fr/wp-static-content/static-pages/fr_FR/pe/ventes/devis/mise_a_jour_des_devis/pied_du_devis/pied_de_devis_-_factures_d_acompte_associes.htm) et [situations](https://sagebatigest.online-help.sage.fr/wp-static-content/static-pages/fr_FR/pe/ventes/factures/liste_des_factures_-_transferer.htm) | L’acompte suit la chaîne documentaire. L’avancement est cumulé. La somme déjà facturée se déduit de la nouvelle valeur cumulée. | Comparer les périodes, l’acompte et le [décompte final](https://sagebatigest.online-help.sage.fr/wp-static-content/static-pages/fr_FR/pe/chantiers/decompte_definitif/decompte_definitif.htm) sans mélanger montant des travaux et exigible. |
| [Coût chantier](https://sagebatigest.online-help.sage.fr/wp-static-content/static-pages/fr_FR/pe/chantiers/suivi_des_consommations/suivi_des_consommations_-_fonctionnement_en_mode_automatique.htm) | Le prix moyen du site précède celui de l’entreprise puis, par défaut, le déboursé de la fiche. | Donner trois prix différents et retirer les sources une par une. |
| [Transfert comptable](https://sagebatigest.online-help.sage.fr/wp-static-content/static-pages/fr_FR/faq/content/faq/comment%20effectuer%20un%20transfert%20des%20donnees.htm) | Le transfert vers Sage 50 suit une période et des journaux, avec une étape d’intégration de fichier. | Comparer deux journaux puis rejouer un transfert sur un simulateur hors production. |

### Deux pièges de calcul

1. **Répartition des frais.** L’[exemple éditeur](https://sagebatigest.online-help.sage.fr/wp-static-content/static-pages/fr_FR/pe/ventes/devis/mise_a_jour_des_devis/corps_du_devis/saisir_des_frais_dans_un_document.htm) donne deux unités de fourniture coûtant 100 € chacune et une prestation à 50 €. Une phrase indique 150 € de déboursé, alors que les quantités valorisées et la répartition annoncée conduisent à 250 €. Avec une enveloppe de 100 €, les parts cohérentes sont 80 € et 20 €. Les ventes unitaires à 150 € et 75 € atteignent donc 190 € et 95 €. L’ordre de répartition d’un centime résiduel reste à mesurer.
2. **Situations.** Dans l’[exemple de transfert](https://sagebatigest.online-help.sage.fr/wp-static-content/static-pages/fr_FR/pe/ventes/factures/liste_des_factures_-_transferer.htm), 50 m² à 20 € donnent un marché de 1 000 € HT. Après 10 m², le premier montant vaut 200 €. À 25 m² cumulés, la valeur des travaux atteint 500 € et la nouvelle part vaut 300 €. Un recul du cumul doit être traité séparément d’une correction autorisée ou d’un avoir.

## Extensions et dépendances

Le terme « e-market » est interprété ici comme la place de marché Sage et les catalogues partenaires. Aucun produit Batigest distinct portant exactement ce nom n’a été identifié.

| Périmètre | Contrat fonctionnel à simuler | Limite |
| --- | --- | --- |
| [Sage e-Tarif](https://fr-marketplace.sage.com/fr-FR/apps/60700/sage-e-tarif/overview) | Recherche de référence, tarif, conditions par fournisseur et actualisation choisie. | La fiche mentionne aussi i7. Utiliser un catalogue fictif sans reproduire les bases tarifaires. |
| [Spigao](https://www.spigao.com/services-connectes/batigest/) | Passage d’un dossier d’appel d’offres au chiffrage. | La description publique ne fixe ni le format d’échange ni les droits d’accès. |
| [Alobees](https://fr-marketplace.sage.com/fr-FR/apps/60667/sage-e-chantier-alobees/overview) | Envoyer les documents au chantier et remonter les heures. Simuler les rôles et les reprises après interruption. | Le connecteur, les services mobiles et les abonnements sont distincts du calcul local. |
| [FolloYou](https://fr-marketplace.sage.com/fr-fr/apps/134469/folloyou) | Répliquer les vues selon les habilitations et masquer les prix d’achat. | L’accès décrit pendant l’arrêt du serveur s’appuie sur une copie distante. Le fonctionnement sans Internet reste à tester. |
| [Renalto](https://fr-marketplace.sage.com/en-us/apps/132298/renalto) | Suggestion de devis à partir d’une description de travaux. | Piste de marché exclue du socle. La fiche ne suffit pas à prouver une intégration native à la version visée. |

## Prochaine vérification sur un dossier de démonstration

Relever la version, les options, la précision des quantités et des prix, les règles de taxe et les états configurés. Rejouer DEV-002, DEV-012, DEV-015, PRX-004, FAC-011 et STK-003. Pour chaque essai conserver une référence de version, des données fictives, l’action effectuée, la valeur attendue et celle relevée. Utiliser le [protocole](perimetre.md) avant toute promotion en statut vérifié.

Deux tutoriels ont été repérés pour préparer cette comparaison, [la saisie d’un devis chez BBS](https://www.youtube.com/watch?v=YUVv3X91kmk) et [une facture de situation](https://www.youtube.com/watch?v=UQ3-hcmZtfM). Seules leurs fiches publiques ont été examinées. Aucune mesure n’est attribuée aux images des vidéos.

## Rejouer les calculs en Rust

Lancer `cargo run --locked --example chantier` pour voir quatre exemples indépendants. Exécuter `cargo test --locked --test study` pour les contrôles de limites. Les tests emploient uniquement des données fictives.

- [Chiffrage et situations](../src/study.rs) traite des parts de frais par catégorie et des situations d’une seule ligne en HT. Les centimes de frais résiduels suivent les plus grands restes avec priorité à la première catégorie en cas d’égalité. Les montants des périodes sont des différences de cumuls arrondis. Ce sont deux hypothèses à valider.
- [Sections](../src/sections.rs) totalise les lignes ordinaires et les options dans deux groupes, avec six niveaux de titres possibles. DEV-004 reste ouvert pour l’impression. Le code calcule déjà les montants des variantes. Il restera à unifier ce modèle avec les déplacements de lots de DEV-003.
- [Tests de calcul](../tests/study.rs) vérifie aussi le refus d’avancements décroissants, les pertes sur prix imposé et les débordements. Aucun de ces tests ne prouve la compatibilité des fichiers ou la conformité des factures.
