# Du devis au règlement client

**Fiche de conception et de tests.** Le cas de référence est un chantier fictif facturé 1 200 € TTC, avec une avance encaissée de 300 €. Le client doit encore 900 €. Un versement ultérieur de 350 € ramène ce solde à 550 €. Le devis, les factures, les échéances et les règlements doivent permettre de retrouver ces trois montants sans jamais compter deux fois l’avance.

## Portée des observations

Le [comparatif Sage Batigest Connect, pages 2 et 4](https://www.sage.com/fr-fr/-/media/files/sagedotcom/france/documents/pdf/documentation/df-sage-batigest-connect.pdf?hash=F6382CAD912690E5FC25CC943E67D863&la=fr-fr#page=4) confirme la gestion des acomptes, des échéanciers, des règlements répartis sur plusieurs pièces et des écarts de paiement. Les captures commerciales renseignent la disposition des écrans. L’aide historique de Sage décrit plus précisément les opérations, avec plusieurs passages propres à **Batigest i7**. La version installée et ses options restent inconnues. Aucun essai sur une installation Sage ne fonde cette fiche.

Les choix proposés ci-dessous sont des hypothèses de développement pour BatiCraft. Les exemples sont fictifs, sans émission de facture réelle, envoi de relance ou transfert comptable.

## Parcours et contrôles

### 1. Transférer un devis

**Documentation Sage.** Dans la [liste des devis](https://sagebatigest.online-help.sage.fr/wp-static-content/static-pages/fr_FR/pe/ventes/devis/mise_a_jour_des_devis/liste_des_devis_-_transf%C3%A9rer.htm), sélectionner une ou plusieurs lignes puis lancer **Transférer**. L’aide indique F6 ou Alt+T. La fenêtre demande la destination commerciale, la date et le premier numéro proposé. La commande, le bon de livraison et la facture sont des destinations possibles. Le traitement produit une pièce par devis et indique le nombre de créations. Le devis transféré vers une pièce client devient non modifiable et ne peut plus être transféré une seconde fois.

**Choix proposé.** Afficher la référence source et le total retenu avant confirmation. Au premier transfert, copier les données client, les lignes retenues, les taxes et les liens vers les acomptes. Conserver la référence du devis sur la facture et la référence de destination sur le devis. Si le numéro existe déjà ou si l’enregistrement échoue, ne verrouiller aucune source. Un double clic ne doit créer qu’une pièce. Un chemin direct ne suffit pas à valider le scénario complet FAC-001, qui passe par commande et livraison.

### 2. Retrouver la facture et comprendre son état

**Documentation Sage.** La [liste des factures clients](https://sagebatigest.online-help.sage.fr/wp-static-content/static-pages/fr_FR/pe/ventes/factures/liste_factures.htm) réunit factures et avoirs. Elle permet notamment de filtrer, copier et consulter. L’édition définitive ou le transfert en comptabilité empêchent les modifications. D’autres restrictions dépendent des règlements et du rang dans une chaîne de situations. Le motif d’un verrouillage est affiché. Pour poursuivre un chantier, le [transfert d’une situation](https://sagebatigest.online-help.sage.fr/wp-static-content/static-pages/fr_FR/pe/ventes/factures/liste_des_factures_-_transferer.htm) prend la situation précédente comme point de départ.

**Choix proposé.** Prévoir des colonnes distinctes pour le type, le numéro, la date, le client, le chantier, la pièce source, le TTC des travaux, l’acompte imputé et le solde. Séparer l’état du document de celui du paiement. Une pièce figée peut rester partiellement impayée. Conserver la consultation et expliquer les actions indisponibles. L’aperçu d’un brouillon ne déclenche aucune validation définitive. L’ordre exact des colonnes de Connect reste à observer.

### 3. Associer une facture d’acompte

**Documentation Sage.** Depuis le pied d’un document, on peut [créer une facture d’acompte](https://sagebatigest.online-help.sage.fr/wp-static-content/static-pages/fr_FR/pe/ventes/factures_d_acompte/la_facture_d_acompte.htm) ou [associer une pièce disponible du client](https://sagebatigest.online-help.sage.fr/wp-static-content/static-pages/fr_FR/pe/ventes/devis/mise_a_jour_des_devis/pied_du_devis/pied_de_devis_-_factures_d_acompte_associes.htm). Le contrôle porte sur le reste TTC et sur les bases HT disponibles pour chaque taux. L’[analyse de TVA](https://sagebatigest.online-help.sage.fr/wp-static-content/static-pages/fr_FR/pe/ventes/factures_d_acompte/facture_d_acompte___analyse_de_la_tva.htm) propose une ventilation proportionnelle lorsque le TTC est saisi. Une association encore libre peut être retirée sans détruire la pièce. L’aide i7 distingue le cas d’une avance déjà reportée dans une chaîne, dont le lien est protégé.

**Choix proposé.** Dans le pied, afficher une ligne par acompte avec sa référence, son montant initial, la part déjà imputée, celle de la pièce courante et le reliquat. Identifier séparément la facture d’acompte, son encaissement et son imputation. Lors du transfert, conserver le même identifiant d’avance. Si une facture d’acompte est impayée, ne jamais la présenter comme encaissée. La déduction sur la facture de travaux et la créance restant ouverte sur l’acompte doivent être rapprochées au niveau du client.

**Situations.** Les [préférences de facturation Sage](https://sagebatigest.online-help.sage.fr/wp-static-content/static-pages/fr_FR/pe/initialisation/preferences/ventes/preferences-ventes-factures.htm) décrivent deux modes. Sur un chantier de 1 200 € TTC avec 300 € d’avance et deux situations à 40 % puis 100 % cumulés, la première période représente 480 €, la seconde 720 €.

| Mode | Avance imputée sur les deux périodes | Net de la première | Net de la seconde | Net cumulé |
| --- | --- | ---: | ---: | ---: |
| Imputation dès la première facture | 300 € puis 0 € | 180 € | 720 € | 900 € |
| Imputation selon l’avancement | 120 € puis 180 € | 360 € | 540 € | 900 € |

L’aide situe le choix du mode sur la première situation. À vérifier sur la version cible lorsque l’avance excède la première situation ou que plusieurs taux de TVA coexistent.

### 4. Générer les échéances puis saisir un règlement

**Échéancier.** Les [modes de règlement](https://sagebatigest.online-help.sage.fr/wp-static-content/static-pages/fr_FR/pe/initialisation/modes_de_reglement/creer_ou_modifier_un_mode_de_reglement.htm) peuvent venir du client et être adaptés au document. Les parts totalisent 100 %. Chaque part précise les conditions de date et le moyen de paiement prévu. Modifier le modèle ne recalcule pas les montants des factures antérieures. Tester séparément les jours calendaires, les mois conventionnels et la fin de mois.

**Connect.** Les captures de [Ciel](https://www.ciel.com/resourcesCiel/images/products/batigest/Sage_batigest_connect_gerez_vos_reglements.png) et [Médi](https://medi.fr/solutions-de-gestion/sage-batigest/images/sage-batigest-reglements-clients.png) montrent une liste de tiers ou de pièces et une fenêtre de règlement. On distingue le client, le moyen de paiement, le montant, les dates de règlement et d’encaissement, puis les échéances restant ouvertes. Les actions de sortie et de validation se trouvent en bas. Ces captures ne permettent pas de conclure à un ordre automatique d’affectation.

**Anciennes configurations.** Avec la [liaison Financier i7](https://sagebatigest.online-help.sage.fr/wp-static-content/static-pages/fr_FR/pe/_popups/liaison.htm), la facture alimente l’échéancier du Financier et les règlements mettent à jour le solde du client. Sans cette liaison, Sage décrit une [liste de règlements](https://sagebatigest.online-help.sage.fr/wp-static-content/static-pages/fr_FR/pe/ventes/r%C3%A8glements_clients/liste_des_r%C3%A8glements_clients.htm) et une [saisie depuis Ventes](https://sagebatigest.online-help.sage.fr/wp-static-content/static-pages/fr_FR/pe/ventes/r%C3%A8glements_clients/cr%C3%A9er_un_r%C3%A8glement_client.htm) centrée sur une facture. Ce dernier parcours ne couvre pas à lui seul les règlements multiples de Connect.

**Choix proposé.** À chaque ligne du tableau associer pièce, date de facture, échéance, reste avant, affectation et reste après. Un paiement unique peut couvrir plusieurs échéances d’un même client. Vérifier la somme des affectations en centimes et refuser tout dépassement sans écriture partielle. L’utilisateur choisit les lignes. Quitter avant validation conserve les soldes. Distinguer une imputation d’avoir d’un encaissement bancaire.

### 5. Différer le règlement d’une retenue

L’aide Sage sur la [retenue de garantie](https://sagebatigest.online-help.sage.fr/wp-static-content/static-pages/fr_FR/pe/_popups/retenue_de_garantie.htm) la rattache à la seule facture ou situation concernée. Elle décrit un calcul sur le TTC net. Le taux de 5 % et le délai d’un an sont des exemples.

Dans BatiCraft, le taux initial est nul. En simulation libre, l’anniversaire de la facture est une simple prévision. Dans un profil français, renseigner la date réelle de réception ou une prévision de libération. Le [cadre français](cadre-france.md) explique le point de départ. Le suivi permet de renseigner la réception après émission et de signaler une opposition ou sa levée. Une retenue sans réception confirmée ou sous opposition est exclue des relances et de la répartition automatique. La base du prototype est le TTC de la période avant déduction des acomptes. Le moteur arrondit le montant au centime et refuse une retenue supérieure au solde après acompte. Pour les nouveaux profils français, il plafonne par prudence le résultat à 5 % de la base fournie, arrondi vers le bas. Vérifier cette base au contrat. Pour 207,35 €, le plafond est fixé à 10,36 € dans ce profil. Les anciennes simulations à 10,37 € sont conservées. L’échéance de garantie est séparée des échéances mensuelles et postérieure à celles-ci. La répartition automatique laisse de côté les retenues futures. Pour enregistrer une libération anticipée, choisir explicitement l’échéance. Le taux et la date ne se reportent pas sur la situation suivante. Ces choix doivent être rapprochés des conditions du chantier et de la version cible avant tout usage réel.

## Cas de contrôle à automatiser

Les identifiants renvoient au [catalogue](parite.csv). Les conventions d’arrondi et l’ordre de priorité ci-dessous sont proposés pour les tests. Les résultats devront être comparés sur un dossier de démonstration autorisé.

| Cas | Saisie fictive | Résultat attendu dans BatiCraft |
| --- | --- | --- |
| FAC-003 et FAC-014 | Devis de 1 000 € HT à 20 %, acompte payé de 300 € TTC, puis transfert | L’avance représente 250 € HT et 50 € de TVA. Il reste 900 € TTC. Ni la réouverture ni la réimpression ne doublent la déduction. |
| FAC-004 | Avance de 120 € annulée par un avoir avant imputation finale | Retrouver la dette initiale sur les travaux. Suivre séparément le crédit éventuel du client et son remboursement. |
| FAC-007 | Travaux de 2 000 € TTC avec retenue de 5 % | Après règlement des 1 900 € ordinaires, conserver 100 € à la date de libération, y compris après restauration du dossier. |
| FAC-015 | Avoir disponible de 40 € sur une échéance de 150 € | Le solde passe à 110 €. Un second usage du même crédit est refusé. |
| REG-001 | Deux factures de 100 €, paiement de 150 € affecté à la première puis à la seconde | Soldes de 0 € et 50 €. Une seule entrée de trésorerie et deux affectations. |
| REG-002 | Trois parts égales demandées sur 100 € | Proposer 33,33 €, 33,33 € et 33,34 €. Ne jamais perdre le dernier centime. |
| REG-003 | Paiement de 99,99 € sur 100 € | Conserver 0,01 € ouvert en l’absence de décision explicite sur l’écart. |
| REG-004 | Au 15 juin, échéances non soldées des 14 et 16 juin, plus une pièce exclue | Prévisualiser uniquement la première dans les [relances](https://sagebatigest.online-help.sage.fr/wp-static-content/static-pages/fr_FR/faq/content/faq/comment%20effectuer%20des%20relances%20clients.htm), sans envoi. |
| REG-007 | Deux chantiers d’un client avec 75 € et 90 € ouverts | Isoler 75 € sur le premier chantier tout en conservant 165 € au compte client. |

**Contrôle de reprise.** Sauvegarder puis rouvrir le jeu fictif. Vérifier à nouveau les liens entre pièces, le détail des imputations, le solde des échéances et l’historique. Ces contrôles ne valident ni la numérotation de production, ni l’intégration bancaire, ni la conformité fiscale ou la transmission électronique des factures.

## Périmètre du prototype livré

- Le transfert porte sur un devis à la fois. Une facture directe, une facture d’acompte déjà payé ou une situation fige le devis. Le suivi porte sur un pourcentage global cumulé et sur un seul émetteur. Les commandes et livraisons intermédiaires restent à développer.
- Le journal enregistre les pièces, les paiements, les annulations et les remises. Les soldes sont recalculés à la réouverture. Ce fichier local modifiable ne garantit pas l’inaltérabilité des données. Le dernier acompte actif peut être annulé par avoir avant la première situation ou facture, hors chèque déjà remis. Aucun remboursement bancaire n’est déclenché.
- Le dernier terme reçoit le reliquat des divisions au centime. La répartition automatique suit les échéances du client, limitée à la pièce ou à l’échéance depuis laquelle on règle. Une imputation d’avoir consomme un crédit sans encaissement. Un écart garde l’échéance ouverte. Le trop-perçu est refusé.
- Les relances filtrent les échéances passées non soldées. Les exclusions individuelles et l’envoi ne sont pas disponibles. Les espèces sont comptées séparément des remises de chèques. Il n’existe pas encore de gestion de comptes bancaires multiples.
- Les [tests du journal](../tests/ledger.mjs) utilisent le vrai moteur WebAssembly. Le [parcours navigateur](../tests/atelier.py) rejoue des actions sur des données fictives. Le statut « prototype » dans le catalogue indique une première implémentation. La comparaison directe avec la version de Sage utilisée reste à faire.
