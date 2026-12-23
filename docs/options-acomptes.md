# Du devis à la facture de solde

Ces essais utilisent une entreprise fictive. Conserver une copie du dossier existant avec **Exporter le dossier** avant de changer de fichier HTML. En démonstration, les modifications sont temporaires.

## Comparer deux finitions

Sur un devis vierge, ouvrir **Options et moins-values → Exemple mur et couvertines** et confirmer l’ajout. Le lot utilise un taux fictif de 20 %. Sur un autre devis, l’exemple s’ajoute aux travaux déjà saisis.

| Choix | HT retenu | TTC retenu |
| --- | ---: | ---: |
| 20 m² de mur à 95 € et 10 ml de couvertines béton à 48 € | 2 380 € | 2 856 € |
| Ajouter une protection hydrofuge de 80 € HT en option | 2 380 € | 2 856 € |
| Remplacer le béton par des tuiles à 42 € le mètre | 2 320 € | 2 784 € |
| Déduire 100 € HT pour l’évacuation assurée par le client | 2 220 € | 2 664 € |
| Déduire 20 € HT supplémentaires sur la facture uniquement | 2 200 € | 2 640 € |

- **Option supplémentaire** ajoute une ligne chiffrée hors total. Choisir **Inclure** pour la retenir. Pour une ligne existante, ouvrir son menu puis **Passer en option**. Ctrl + N bascule aussi la ligne sélectionnée. Masquer une ligne à l’impression ne l’exclut pas du prix.
- **Variante de remplacement** rattache une alternative à un poste. Cliquer sur **Remplacer** et vérifier le nouveau total. L’ancienne finition reste disponible hors total. Une variante sur un poste déjà en option reste facultative. Pour reprendre un métré, conserver sa quantité et son unité.
- **Moins-value sur le devis** retranche un montant HT positif avec un motif visible du client. Choisir le taux du poste concerné. Pour deux taux, créer deux déductions. Le logiciel vérifie la base disponible hors options et recalcule la TVA par taux. Une baisse déjà comprise dans la variante choisie n’a pas à être déduite une seconde fois.
- **Moins-value sur la facture** se choisit dans **Transférer** sur une facture directe ou la situation finale à 100 %. Elle modifie uniquement le montant à facturer. Les pièces émises et les situations précédentes restent intactes. Pour une erreur sur une pièce déjà émise, examiner le correctif approprié avec le cabinet. Le logiciel conserve son parcours d’avoir.

## Préparer puis constater un acompte

Utiliser **Acomptes** depuis le devis, y compris si son chiffrage est en cours, ou **Garder en préparation** depuis le formulaire de transfert d’acompte. La date, le montant TTC, le mode et la référence restent modifiables. Retrouver la liste dans **Acomptes préparés** sous **Règlements**.

Cette note de travail ne crée ni facture ni règlement. Son annulation conserve une trace et ne génère aucun avoir. Un versement effectivement reçu doit être traité comme tel et documenté. Après contrôle des coordonnées, des dates et du contrat, sélectionner la préparation et confirmer le versement dans le transfert simulé. Le logiciel ne permet qu’une conversion par préparation. Pour l’exemple précédent, après un acompte confirmé de 300 €, le solde de la facture est de 2 340 € TTC. Si la préparation reste en attente, le solde reste de 2 640 € TTC. Vérifier les préparations avant de solder le devis.

En cas de situations successives, **Au prorata** calcule la déduction sur le TTC cumulé facturé. Le logiciel répartit ensuite le montant entre les acomptes. Par exemple, pour deux acomptes de 399,99 € et 800,01 € sur un chantier de 1 200 € TTC, la première moitié du chantier déduit exactement 600 €. La dernière situation déduit les 600 € restants. Les chaînes de situations déjà ouvertes dans les anciennes versions conservent leur mode de calcul.

## Soigner la présentation et conserver les saisies

- Dans **Papier à en-tête**, sélectionner la couleur et, si souhaité, un logo PNG ou JPEG de 2 Mo maximum. Compléter l’activité, l’adresse, le téléphone, l’e-mail et le chargé d’affaires. Le titre au-dessus des lignes et le saut de page permettent de séparer les lots.
- Relire le devis, les options hors total, le motif des déductions et les mentions de simulation avant d’imprimer. La facture reprend les coordonnées et les travaux retenus.
- **Enregistrer** conserve le seul devis. **Exporter le dossier** conserve également les préparations, les pièces et les règlements. Les nouvelles données utilisent les formats BatiCraft/5 et BatiCraft/Dossier-9 pour empêcher une ancienne version de recalculer un montant en ignorant les déductions. Les fichiers contiennent des données internes en clair, notamment les coûts. Garder les sauvegardes séparées des pièces clients.

## Références publiques

- [Sage Batigest, pied du devis et variantes](https://sagebatigest.online-help.sage.fr/wp-static-content/static-pages/fr_FR/pe/ventes/devis/mise_a_jour_des_devis/pied_du_devis/pied_du_devis.htm)
- [Service Public Entreprendre, mentions du prix et réductions](https://entreprendre.service-public.gouv.fr/vosdroits/F31808)
- [BOFiP, rectification des factures](https://bofip.impots.gouv.fr/bofip/1100-PGP.html/identifiant%3DBOI-TVA-DED-40-10-20-20170405)

Les choix de présentation, la répartition des déductions et les règles de saisie sont des conventions du prototype. Faire valider leur emploi et les pièces de l’entreprise par le cabinet avant tout usage réel.
