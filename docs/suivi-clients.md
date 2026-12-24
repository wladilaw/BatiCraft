# Du premier devis au dernier règlement

Utiliser des données fictives. Avant de changer de fichier HTML, choisir **Exporter le dossier**. Une copie de devis seul ne contient ni les règlements ni le journal des échanges. Pour refaire un essai à part, ouvrir **Mon dossier → Dossiers locaux**, créer un dossier vide puis utiliser **Mon dossier local → Importer un dossier ou un devis JSON**. Les données restent en clair sur cet appareil.

## Quel bouton choisir sur le devis ?

| Besoin | Action | Résultat à contrôler |
| --- | --- | --- |
| Proposer deux matériaux | **Options et moins-values → Variante de remplacement** | Une seule finition compte dans les travaux retenus. |
| Chiffrer un supplément | **Option** | Le client voit le prix hors total. Inclure la ligne pour la facturer. |
| Refaire une offre sans toucher au marché en cours | **Nouvel indice** puis **Comparer** | Le brouillon R01 reprend les postes. L’original garde ses accords, son acompte et ses factures. |
| Modifier le devis qui porte un acompte encaissé | **Modifier en gardant l’acompte** dans le bandeau du devis verrouillé | La version V2 reprend l’acompte. Vérifier le client, le montant déjà versé et le reste à payer. |
| Chiffrer un autre chantier | **Reprendre des lignes** | Cocher les lots ou postes. Vérifier métrés, remises, options et TVA. Les coordonnées et les déductions de l’ancien chantier restent à part. |

Dans **Comparer**, choisir le devis de départ et celui à examiner. **Permuter** inverse le sens de lecture. Les colonnes HT, TVA et TTC indiquent l’effet sur le total. La ligne des options reste séparée. Après une copie en autoliquidation, revoir **Mentions France** et les taux des déductions.

## Préparer le courrier et noter la réponse

1. Dans **Devis clients**, rechercher le nom ou le chantier, puis filtrer par dates et état. **CSV** exporte les lignes visibles sans les notes internes.
2. **Envoyer** prépare un texte modifiable. Enregistrer le PDF, ouvrir la messagerie et vérifier le destinataire et la pièce jointe. **Noter l’envoi** marque la date dans le dossier. BatiCraft ne vérifie pas la réception.
3. **Suivi** donne accès aux étapes du devis. Un refus peut être rouvert. Une signature ou une acceptation se documente séparément.
4. **Échanges** permet de noter un appel et la prochaine date de contact. Un envoi noté propose un rappel dix jours plus tard. Une date choisie dans les échanges du même jour ou ultérieurs prend la priorité.
5. Ouvrir **Suivi et relances** pour consulter les rappels. Une promesse de paiement peut reporter le rappel. Une suspension ou un avoir disponible appelle une vérification.

## Contrôler les factures

Dans **Factures clients**, sélectionner les pièces à imprimer ou à exporter. Les totaux portent sur la sélection, ou sur le filtre si aucune case n’est cochée. **Régler la sélection** permet de ventiler un même versement sur plusieurs factures d’un même client. Relire la ventilation avant de confirmer. Une sélection couvrant plusieurs clients est destinée au bureau.

**Corriger** demande un motif. Si la pièce de simulation est encore interne et que les contrôles le permettent, la reprise conserve le motif dans **Reprises avant envoi**. Pour une facture reçue par le client et éligible au remplacement, vérifier ensemble l’avoir proposé, le remplacement et les sommes déjà reçues. Le crédit non imputé reste disponible. Les situations et les pièces avec un avoir existant ont leurs propres restrictions.

### Exemple de contrôle au 23 décembre 2026

Le [mur avec couvertines](options-acomptes.md) passe de 2 380 € à 2 320 € HT après remplacement du béton par les tuiles. La protection de 80 € HT reste optionnelle. Une déduction de 100 € HT sur les deux offres laisse un écart de 60 € HT. La proposition retenue vaut 2 664 € TTC. Une déduction supplémentaire de 20 € HT à la facturation donne 2 640 € TTC avec le taux fictif de 20 %.

| Pièce | Calcul | Reste dû | Échu |
| --- | --- | ---: | ---: |
| FA-001 | 2 640 € moins 300 € d’acompte et 470 € de règlement | 1 870 € | 700 € |
| FA-002 | Échéance au 30 décembre | 480 € | 0 € |
| Sélection | Deux factures | **2 350 €** | **700 €** |

La première échéance de FA-001 vaut 1 170 €. Après le règlement de 470 €, le courrier doit demander 700 €. Les 1 170 € du 1er janvier restent dans le solde. Changer la date d’observation change les échéances en retard.

BatiCraft reste un prototype de simulation. Faire vérifier le circuit et les documents par le cabinet avant tout usage réel. Les dossiers JSON contiennent des informations internes et ne sont pas destinés aux clients.
