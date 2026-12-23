# Préparer un mois pour le cabinet

Dans **Comptabilité**, choisir le mois de travail. Utiliser uniquement des pièces fictives. Les opérations du portefeuille de démonstration disparaissent à la fermeture de l’onglet. Dans un dossier local, les revues et les paramètres sont conservés avec le journal au format Dossier-8.

## Premier essai en décembre 2026

1. Dans **Mon cabinet**, renseigner un nom, un code dossier et éventuellement le courriel du contact. Les comptes proposés sont modifiables. Changer le compte bancaire de 512000 à 512100, puis vérifier la nouvelle affectation dans **Écritures**. Les réglages s’appliquent à l’ensemble du dossier, y compris aux exports de mois antérieurs.
2. Dans **Pièces du mois**, ouvrir FA-001 du Comptoir des matériaux. Le bon de commande est BC-001 et la référence du fournisseur est F-201. La facture porte sur 327,60 € HT. Pour le test, saisir 65,52 € de TVA à partir d’un justificatif fictif. Le total doit passer à 393,12 € TTC. Joindre un PDF, PNG ou JPEG de 750 Ko maximum. Sélectionner **Préparée** puis enregistrer.
3. Sur EX-F101, choisir **Question au cabinet** et saisir la question dans le commentaire. La revue reste indépendante de l’état du règlement. On peut aussi y accéder depuis le détail d’une facture client ou la référence de la facture d’achat.
4. Dans **Écritures**, filtrer les achats. Relever les débits de 327,60 € et de 65,52 € et le crédit de 393,12 €. Le versement fournisseur de 100 € enregistré dans les achats représente une simulation HT. Il reste à examiner séparément. Le solde de 227,60 € HT n’est pas le solde de banque TTC.
5. Ouvrir **Balance âgée** pour les échéances non soldées au dernier jour du mois, périodes antérieures comprises. Les encaissements futurs ne réduisent pas ces soldes. Dans le dossier de démonstration au 31 décembre 2026, les créances clients atteignent 24 550,35 € TTC dont 12 524,60 € en retard. Les avoirs disponibles sont isolés avant imputation.
6. Dans **Banque**, charger l’exemple de crédits, vérifier les rapprochements proposés puis confirmer ou annuler une association. Exporter le rapprochement avant de quitter cette vue. Cette simulation temporaire ne modifie aucun encaissement. Les chèques sont rapprochés par remise en banque. La balance commerciale utilise leur date d’encaissement saisie.
7. Choisir **Préparer le dossier**. Relire les points signalés et, si nécessaire, cocher l’inclusion des justificatifs. Le ZIP est téléchargé sur l’ordinateur. Aucune adresse de messagerie n’est contactée.

## Ce que contient le ZIP

Les CSV utilisent UTF-8, le point-virgule et la virgule décimale. Dans le tableur, importer les codes et références comme texte pour conserver les zéros initiaux. Les montants sont en euros.

| Fichier | Contenu |
| --- | --- |
| Lire-moi.txt | Mois, dossier, synthèse et limites |
| Pieces.csv | Registre des pièces, montants, origine, état de revue et dernier commentaire |
| Propositions.csv | Lignes de travail en partie double des journaux de ventes, d’achats, de banque et de caisse |
| Comptes.csv | Correspondance des comptes généraux proposés |
| Balance-agee.csv | Créances clients TTC et dettes fournisseurs HT à la date d’arrêté |
| Points-a-verifier.csv | Questions, pièces non préparées et cas sans écriture proposée |
| Justificatifs/ | Sur demande, dernier fichier joint à chaque pièce du mois. Le chemin figure dans le registre |

Les filtres d’écran servent à la consultation. L’archive inclut toutes les pièces du mois même si leur revue reste ouverte. Une facture générée par BatiCraft figure au registre. Pour joindre son rendu, utiliser **Imprimer / PDF** et rattacher le fichier à la pièce. Le dossier complet de sauvegarde, le relevé bancaire et les anciennes versions des fichiers joints ne sont pas inclus dans le ZIP.

## Points à valider avec le cabinet

- Vérifier le plan de comptes et la nature des travaux. Les subdivisions à six chiffres proposées sont des choix de démonstration. La simulation ne produit aucun FEC, aucune déclaration et aucune écriture définitive dans un outil tiers.
- Distinguer une TVA inconnue d’une TVA nulle. L’application reprend la taxe facturée. Le droit à déduction, la date d’exigibilité et les régimes particuliers nécessitent une vérification. Examiner les acomptes, retenues, autoliquidations et autres cas listés dans les points à vérifier.
- Pour les fournisseurs, le suivi des achats et la balance âgée restent en HT. La revue de facture sert à relever le montant TTC effectivement payé, la référence et la date du justificatif bancaire. Hors cas de TVA nulle ordinaire, l’inscription bancaire reste écartée en l’absence de montant TTC exploitable. [Exemple de paiement partiel](grand-livre.md#paiement-fournisseur-partiel). Le rapprochement CSV porte sur les entrées clients, hors espèces, avec décision explicite pour chaque association.
- L’archive et la sauvegarde sont en clair. Les fichiers joints sont contrôlés par leur taille, leur extension et leurs premiers octets. Vérifier séparément leur authenticité. Détacher une pièce l’écarte du prochain lot et conserve les versions antérieures dans l’historique local. Exporter régulièrement la sauvegarde. Le quota du navigateur peut limiter l’ajout de fichiers.

## Références et contrôles

- [Sage Batigest et Sage 50](https://sagebatigest.online-help.sage.fr/wp-static-content/static-pages/fr_FR/faq/content/faq/comment%20effectuer%20un%20transfert%20des%20donnees.htm) et [Pennylane, écriture et justificatif](https://help.pennylane.com/fr/articles/785854-exporter-les-ecritures-et-les-pieces-jointes-vers-un-logiciel-comptable) pour les parcours fonctionnels. Aucun connecteur direct n’est fourni.
- [Plan de comptes de l’ANC, janvier 2026](https://www.anc.gouv.fr/files/anc/files/1_Normes_fran%C3%A7aises/Plans%20comptables/2026/Plan-de-comptes-2026.pdf) et [DGFiP, déduction de la TVA sur les achats](https://www.impots.gouv.fr/professionnel/questions/comment-deduire-la-tva-sur-mes-achats).
- Les essais CAB-001 à CAB-005 étendent la gestion comptable indépendamment de la grille de comparaison avec Batigest. Les tests Node sont dans `tests/cabinet.mjs`, `tests/postings.mjs`, `tests/aged.mjs` et `tests/reconcile.mjs`. Les parcours Chrome passent par `tests/cabinet.py` et `tests/rapprochement.py`.
