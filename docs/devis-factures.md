# Devis et factures clients

Guide des parcours demandés par une entreprise de maçonnerie. Tous les exemples sont inventés. Les factures restent des simulations à ne pas émettre.

## Le cas de contrôle

Mur de 36 m² à 95 € et couvertines en béton de 20 ml à 28 €, TVA 20 %.

| Étape | HT | TTC | Reste à payer |
| --- | ---: | ---: | ---: |
| Mur et couvertines en béton | 3 980,00 € | 4 776,00 € | 4 776,00 € |
| Moins-value de 450 € HT pour un enduit non réalisé | 3 530,00 € | 4 236,00 € | 4 236,00 € |
| Acompte de 1 000 € versé | 3 530,00 € | 4 236,00 € | 3 236,00 € |
| Couvertines en tuiles à 46 €, écart de 360 € HT | 3 890,00 € | 4 668,00 € | 3 668,00 € |
| Après 2 000 € déjà réglés sur l’ancienne facture | 3 890,00 € | 4 668,00 € | 1 668,00 € |

Ces montants sont vérifiés par `tests/corrections.py`, `tests/versions.mjs` et `tests/papier.mjs`.

## Papier à en-tête

**Papier à en-tête**, dans les commandes du devis, règle une fois le logo, la couleur, le style, les coordonnées, les mentions légales, l’assurance, les coordonnées bancaires et les conditions générales. La couleur est proposée d’après le logo, puis assombrie si le texte devient illisible. Le calcul reste sur l’appareil.

- Les nouveaux devis de la même entreprise reprennent ce papier. Changer le nom de l’entreprise le retire, pour ne jamais imprimer le logo d’une autre.
- Les mentions et la pagination occupent la marge de chaque page dans Chrome et Edge récents. Ailleurs, le pied reste à la fin et le titre se répète avec le tableau.
- Un devis au papier de l’entreprise ne porte plus la mention du logiciel. Les factures gardent « Simulation · Ne pas émettre ».
- Le logo et les conditions générales sont stockés une seule fois sur l’appareil. L’export garde chaque devis complet.

## Contenu du devis

- **Descriptif** : menu de la ligne, puis « Ajouter un descriptif ». Le texte suit la prestation jusqu’à la facture. Il change avec la finition quand on échange une variante.
- **Texte** : ligne imprimée sans prix, sans effet sur les totaux ni sur la TVA.
- **Options et variantes** : imprimées dans un cadre séparé avec une case à cocher et l’écart HT et TTC. Elles n’entrent dans aucun total.
- **Échéancier** : onglet En-tête. Les parts totalisent 100 %. Les montants sont arrondis par cumul, leur somme vaut toujours le TTC. La première part non couverte est proposée lors de la saisie d’un acompte.
- **Demande d’acompte** : depuis le suivi d’un devis envoyé ou accepté qui a un échéancier. Elle reprend le montant prévu et les coordonnées bancaires. Ce n’est pas une facture : la facture d’acompte se crée quand l’argent est reçu.

## Suivi

**Devis clients** affiche les montants et l’état de chaque devis. Un devis envoyé passe « À relancer » après dix jours sans nouvelle, ou « Expiré » quand sa validité est dépassée. « 30 jours », « 2 mois » et « 15/02/2027 » sont reconnus comme durée ou date. Le tableau de bord rappelle les devis à relancer et les factures à valider.

**Envoyer** prépare l’objet et le message. Enregistrer et joindre le PDF dans la messagerie, puis confirmer avec **Noter l’envoi**. Aucun message ne part automatiquement de BatiCraft. Dans **Échéances**, contrôler les montants échus et les [rappels différés](suivi-clients.md).

Dans **Devis clients**, **CSV** exporte les devis filtrés. Dans **Factures clients**, **CSV** concerne les pièces cochées et **Exporter** couvre toutes les pièces du journal. Les avoirs y sont négatifs. Les factures en préparation restent hors des exports financiers.

## Corriger une facture

Dans **Corriger**, indiquer si le client a déjà reçu la facture et préciser le motif.

| Réponse | Ce qui se passe | Trace conservée |
| --- | --- | --- |
| Non | La facture est reprise sans avoir. Le devis redevient modifiable. | Numéro, date, montant et motif dans « Reprises avant envoi ». Le numéro resservira seulement si aucune pièce ne l’a suivi. |
| Oui | Le devis est copié pour correction. À la validation, l’ancienne facture est annulée par un avoir total et remplacée. | L’avoir, les deux factures liées et la mention de remplacement sur la nouvelle. |

L’acompte et les règlements déjà reçus passent sur la nouvelle facture. Un trop-perçu reste disponible en avoir.

La première réponse est refusée dès qu’un règlement, un avoir, un envoi, un dépôt, une livraison, une revue du cabinet ou un exercice clôturé concerne la facture. La seconde est refusée pour une situation de travaux ou après un avoir partiel. Dans ce cas, créer un avoir du montant à corriger.

**Modifier en gardant l’acompte**, dans le bandeau d’un devis verrouillé, crée la version suivante. L’ancienne reste consultable et ne se facture plus. La facture d’acompte garde sa ventilation de TVA d’origine.

## Facture sans devis

**Nouvelle facture** ouvre la même saisie que le devis, avec un numéro provisoire. Elle apparaît « À valider » dans les factures et n’entre dans aucun total avant sa validation. **Dupliquer** repart d’une facture existante.

## Choix, avancement et relances

Le [parcours de contrôle](ecarts-devis-factures.md) suit trois situations sur un même mur. Il précise comment choisir une finition, reporter le cumul d’une étude et préparer un relevé de retards.

## Format et compatibilité

Une situation avec de nouveaux avenants conserve leurs caractéristiques et les références d’accord dans `extras`. Un complément seul active **Dossier-11**. Une réduction porte le marqueur `reduction: true`, avec quantité et prix saisis positifs. Le moteur applique le signe sur les montants et arrondit en valeur absolue. Les avenants restent rattachés au marché au fil des situations. Les sauvegardes antérieures restent lisibles. Un ancien lecteur ne peut pas rouvrir le nouveau format. L’export du devis seul ne reprend pas les avenants facturés.

**Dossier-12** conserve les marchés multi-devis dans `markets` et devient également nécessaire dès la première réduction sur avenant, même en cas de retrait de la situation. Chaque marché porte une référence, un nom et les références ordonnées des devis. Les totaux, la TVA et les règlements sont recalculés à la lecture. Les anciens formats restent lisibles. À la restauration, un marché local absent du fichier reste en place. Deux périmètres différents sous une même référence ou un devis présent dans deux marchés bloquent l’import.

Une situation détaillée conserve les pourcentages cumulés par poste dans `lineBps`. Un point représente 0,01 %. Sans avenant ni marché multi-devis, le dossier complet passe en **Dossier-10**, y compris après retrait de cette pièce, afin qu’un ancien lecteur ne puisse pas reconstruire des bases de TVA à partir du seul pourcentage global. Les devis isolés, les situations globales et les autres pièces conservent leurs formats habituels en l’absence de cet historique.

Les nouveaux événements `withdraw`, `version`, `dispatch`, l’avoir `full` et la facture `replaces` utilisent Dossier-9. Les dossiers antérieurs restent lisibles. Le rejeu complet du journal contrôle chaque lien. Une reprise incohérente rend le dossier illisible au lieu de fausser un solde.

## Limites

- La numérotation, l’inaltérabilité et la conservation exigées pour des factures réelles ne sont pas couvertes. Faire valider ces règles avant toute émission.
- Sources consultées le 23 décembre 2026 pour la correction des factures : fiches publiques de Fiducial et de Propulse by CA. Elles ne remplacent pas l’avis d’un comptable.
- Le logo est réduit à 480 par 160 pixels. Un logo vectoriel n’est pas accepté.
