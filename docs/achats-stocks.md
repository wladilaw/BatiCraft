# Achats fournisseurs et stocks

Dans le portefeuille de démonstration, partir d’un onglet neuf pour chacun des deux exercices. Les modifications de la démo disparaissent au rechargement. Les prix fournisseurs et engagements sont suivis en euros HT. Les versements de cet atelier sont fictifs.

## Rapprocher une commande livrée en partie

1. Ouvrir **Achats et stocks → Commandes**. Filtrer sur le chantier **EX-D101**, puis ouvrir **BC-001** chez Comptoir des matériaux. Le besoin initial est de 30 panneaux ISO-80 à 18,20 €, soit 546 €.
2. Relire le bon de réception **BR-001** associé au bon de livraison **BL-201**. Les 18 panneaux reçus sont répartis entre le chantier (12) et le dépôt (6). Il reste à recevoir 12 panneaux, soit 218,40 €. Contrôler chaque emplacement dans **Stocks**.
3. Dans **Factures d’achat**, retrouver **FA-001** pour 327,60 €. Un versement de 100 € ramène le solde de cette facture à **227,60 €**. Le reliquat à recevoir reste inchangé.
4. Retourner à la commande et enregistrer une deuxième réception avec une nouvelle référence. Vérifier le reliquat avant de préparer la facture suivante. Un retour fournisseur porte sur la quantité réellement conservée et encore disponible à l’emplacement. Un retour déjà facturé demande un traitement d’avoir fournisseur qui reste à développer.

La modification d’une commande se fait avant sa première réception ou facturation. Une réception augmente le stock. Une facture de fournitures est limitée au montant reçu net de retours, déduction faite des factures précédentes. Une prestation sous-traitée est rapprochée de l’engagement sans créer de stock physique. Un règlement partiel diminue uniquement le solde de sa facture.

## Imputer la consommation au bon chantier

1. Dans **Stocks**, au dépôt, rechercher **CIM-25**. Le stock initial est de 20 sacs à 12 €.
2. Transférer 6 sacs vers **EX-D101**. Le dépôt en conserve 14 et le chantier en possède 6. Le coût consommé reste identique.
3. Depuis le chantier, choisir une consommation en montant et saisir **48 €**. L’aperçu indique 4 unités. Après validation, il reste 2 sacs sur place. Seuls les 48 € utilisés s’ajoutent au coût du chantier.
4. Vérifier les mouvements et le coût de la fiche chantier. Pour corriger le chantier imputé, réaffecter la consommation plutôt que de saisir une seconde sortie. Une correction d’inventaire sert à constater un comptage physique.

Le coût du chantier intègre les consommations, le transport imputé et les factures de sous-traitance. Éviter de saisir aussi ces dépenses en coûts manuels. Les bons de livraison et retours du parcours **client** ne déclenchent aucune écriture automatique de stock.

## Préparer le prochain achat

Dans **Fournisseurs** et **Articles et tarifs**, vérifier la référence, l’unité de base, le conditionnement, le fournisseur et le tarif net. Contrôler la TVA et la marge avant d’insérer un article dans un devis. Un nouveau tarif ne réécrit pas les documents historiques. L’actualisation d’un devis est explicite.

Pour le réapprovisionnement, la proposition tient compte du stock disponible et des quantités encore attendues sur le lieu choisi. Avec une cible de 10 et 4 disponibles sans commande en cours, il manque 6 unités. Un conditionnement indivisible de 12 arrondit la proposition à 12. Vérifier la destination de chaque ligne, y compris si le besoin est issu d’un devis. Le canal distributeur prépare un fichier local. Aucun fournisseur ne reçoit la commande.

## Conventions du moteur

- Les quantités sont exprimées en millièmes d’unité et les valeurs en centimes. Le moteur Rust répartit la valeur des sorties au prorata du stock. La dernière unité emporte le reliquat d’arrondi. Un transfert conserve la valeur entre les deux emplacements.
- Pour une estimation, la priorité va au prix moyen pondéré du chantier, puis à celui du dépôt, puis à la fiche article. Le coût d’une sortie réelle dépend du stock du lieu de prélèvement.
- Lors d’un retour, comparer la valeur sortie du stock au prix du bon de livraison. Un écart peut apparaître après mélange de lots de prix différents. Retourner une quantité ne rouvre pas automatiquement la commande.
- Le journal est rejoué dans l’ordre d’enregistrement. Antidater un mouvement ne le réinsère pas dans le passé. Annuler un mouvement conserve sa trace et vérifie les opérations suivantes. Un solde impossible ou une modification du coût d’un chantier terminé bloque la correction.
- **Exporter le dossier** conserve ces événements au format **BatiCraft/Dossier-8**. Préserver une copie avant import. Un historique divergent nécessite un dossier vide. Les sauvegardes sont en clair.

## Références fonctionnelles

Les parcours ont été conçus indépendamment à partir de la documentation publique. La ventilation, le moment de l’imputation et les limites de facturation ci-dessus sont les choix de BatiCraft. Aucune comparaison sur une installation commerciale n’est attestée.

- Sage Batigest · [Destination des éléments commandés](https://sagebatigest.online-help.sage.fr/wp-static-content/static-pages/fr_FR/pe/achats/commandes_fournisseurs/mise_a_jour_des_commandes_fournisseurs/destination_des_elements_commandes.htm), [préférences de stock](https://sagebatigest.online-help.sage.fr/wp-static-content/static-pages/fr_FR/pe/initialisation/preferences/preferences_-_stock.htm), [inventaire](https://sagebatigest.online-help.sage.fr/wp-static-content/static-pages/fr_FR/pe/stocks/inventaire/inventaire.htm) et [suivi des consommations](https://sagebatigest.online-help.sage.fr/wp-static-content/static-pages/fr_FR/pe/chantiers/suivi_des_consommations/suivi_des_consommations_-_fonctionnement_en_mode_automatique.htm).
- Kalitics · [Commandes, livraisons et factures](https://www.kalitics.com/ged-chantier-btp) et [stocks et inventaires](https://www.kalitics.com/logiciel-stock-chantier).

Les tests de régression sont dans `src/inventory.rs`, `tests/supply.mjs`, `tests/purchases.mjs`, `tests/achats.py` et `tests/magasin.py`. Le [tableau des autres parcours](parcours.md) explique la portée du statut prototype.
