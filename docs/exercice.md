# Fin d’exercice

Utiliser des données fictives. Avant de changer de fichier HTML, sauvegarder le dossier en JSON depuis le menu latéral. L’espace de stockage local du navigateur peut changer avec le chemin du fichier. Garder la sauvegarde séparément.

## Essai à deux exercices

Dans **Comptabilité → Fin d’exercice**, choisir janvier 2025 pour travailler sur douze mois achevés. Pour un exercice décalé, choisir par exemple juillet 2025 pour terminer le 30 juin 2026. La première et la dernière période doivent être des mois complets. Les exercices courts ou longs ne sont pas gérés.

1. **Immobilisations (FIN-001 et FIN-002)**. Saisir un matériel mis en service au 1er janvier, de coût 12 000 €, sans valeur résiduelle, sur 60 mois. Vérifier la première annuité de 2 400 €. Le plan est linéaire par mois avec prorata des jours sur mois incomplet. Rapprocher séparément l’acquisition et, le cas échéant, la sortie des écritures du grand livre. Vérifier la dotation proposée avant de la confirmer. Le calcul ne détermine ni la durée d’usage réelle ni le traitement fiscal d’une cession.
2. **TVA (FIN-003)**. Choisir le mois puis comparer la facturation, les encaissements et les écritures. Examiner les avoirs, acomptes et règlements partiels. Sur les achats, une taxe inconnue reste à documenter. Une taxe renseignée ne prouve aucun droit à déduction. Faire confirmer le régime applicable au cabinet, notamment pour les travaux en sous-traitance et les opérations mixtes.
3. **Inventaire (FIN-004)**. Choisir **Compter** à côté d’un article, par exemple 19 sacs de ciment au dépôt sur 20 attendus. Saisir la quantité réelle, y compris si elle est nulle. En cas d’écart, expliquer la différence avant d’enregistrer. Si le stock théorique change, recompter la ligne. Le CSV distingue les lignes à compter, les écarts expliqués et les relevés à reprendre. Un inventaire tenu sur une feuille externe reste possible. Vérifier les annulations et les mouvements antidatés. La feuille ne modifie ni le stock ni sa valorisation comptable.
4. **Régularisations (FIN-006)**. Essayer une prime d’assurance de 1 200 € HT déjà enregistrée au débit du compte 616000, couvrant décembre 2025 et janvier 2026. Sélectionner la ligne puis saisir du 1er décembre au 31 janvier. Sur 62 jours inclus, 31 relèvent de 2026. Vérifier les 600 € au débit du 486000 et au crédit du 616000 au 31 décembre, puis l’inverse au 1er janvier. Les deux écritures sont générées ensemble après confirmation. Le calcul en Rust porte uniquement sur le HT et suppose une couverture uniforme. Si le contrat dépasse l’exercice suivant, seule la simulation reste disponible. Faire répartir les montants par le cabinet. Les comptes 60 à 62 hors 603 permettent cette opération. Pour les autres charges, seule la simulation est disponible.
5. **Revue (FIN-004)**. Ouvrir les points en anomalie, les corriger à la source, documenter les vérifications et valider les six étapes. Une modification des données contrôlées peut imposer une nouvelle revue. La reprise d’une revue terminée demande un motif. Le ZIP local contient aussi les notes, sans les justificatifs originaux. Conserver ceux-ci séparément et protéger ce dossier non chiffré.
6. **À-nouveaux (FIN-005)**. Après la fin de période et la revue, vérifier les soldes proposés pour l’ouverture suivante. Comparer les tiers séparément et le résultat en attente d’affectation en 120000 ou 129000. Confirmer une seule fois. Une correction tardive de l’exercice précédent peut nécessiter la contrepassation du report et sa régénération. Contrôler les différences affichées avant toute nouvelle opération.

## Limites

Cette revue prépare le travail avec le cabinet. Elle ne verrouille pas les journaux et ne remplace ni une clôture définitive, ni un FEC validé, ni une déclaration fiscale. Les contrôles de modification sont locaux. Ils ne constituent pas une preuve d’inaltérabilité. Faire examiner les écritures proposées, les inventaires, la TVA et les soldes par le professionnel chargé du dossier.

## Références publiques

- [Plan comptable général, version du 1er janvier 2026](https://www.anc.gouv.fr/files/anc/files/1_Normes_fran%C3%A7aises/Plans%20comptables/2026/PCG--1er-janvier-2026.pdf) pour les amortissements et le fonctionnement des comptes.
- [Code de commerce, article L. 123-12](https://www.legifrance.gouv.fr/codes/article_lc/LEGIARTI000006219304/2025-02-28) pour l’inventaire et les comptes annuels.
- [BOFiP, exigibilité de la TVA sur les prestations](https://bofip.impots.gouv.fr/bofip/283-PGP.html/identifiant%3DBOI-TVA-BASE-20-20-20120912) et [impots.gouv.fr, TVA sur les achats](https://www.impots.gouv.fr/professionnel/questions/comment-deduire-la-tva-sur-mes-achats).
