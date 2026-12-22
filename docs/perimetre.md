# Périmètre de BatiCraft

Le [catalogue](parite.csv) recense des comportements à comparer avec Sage Batigest Connect. Il couvre le cycle d’un chantier, du premier devis au règlement, ainsi que des options et services externes. Il reste à identifier la version installée, son édition, ses réglages et ses modules actifs. Une installation i7 demanderait une campagne distincte. Aucune comparaison avec un poste Sage n’a encore été réalisée dans cette première version.

## Lire les résultats

Chaque ligne comporte un identifiant stable, un module, une fonction, un statut, un scénario fictif et une URL Sage. Le CSV est en UTF-8 avec virgule comme séparateur. Les montants des scénarios sont des hypothèses ou des contrôles arithmétiques proposés par BatiCraft. Les pages citées attestent l’existence d’une fonction, sans fixer ses règles d’arrondi ni les résultats des cas proposés.

| Statut | Critère |
| --- | --- |
| `a_faire` | Cas à spécifier ou à développer. |
| `prototype` | Une implémentation partielle existe. La comparaison reste ouverte. |
| `verifie` | Un essai reproductible a donné le même résultat dans les deux applications sur une version identifiée. Joindre au changement le test et la référence de sa preuve expurgée. |

Le nombre de lignes vérifiées mesure seulement les cas couverts. Il ne permet pas de déduire un pourcentage global de compatibilité ni une conformité comptable ou fiscale.

## Commencer par les arrondis

Dans BatiCraft, le prototype arrondit le montant HT net de chaque ligne après remise, additionne les bases par taux puis arrondit la TVA de chaque groupe. Deux essais permettent de détecter rapidement des écarts.

| Cas | Entrée fictive | Résultat du modèle BatiCraft |
| --- | --- | --- |
| DEV-001 | 2,5 m² à 80 € HT, remise de 5 %, TVA à 20 % | 190 € HT, 38 € de TVA et 228 € TTC |
| DEV-002 | Deux lignes de 0,03 € HT à 20 % et une de 1 € HT à 10 % | 1,06 € HT, 0,11 € de TVA et 1,17 € TTC |

Pour DEV-002, arrondir la taxe ligne par ligne aboutirait à 0,12 € de TVA. Un écart d’un centime suffit donc à révéler une différence de méthode. Relever les bases et taxes de chaque taux avant d’ajuster le moteur.

## Protocole de comparaison

1. Relever le produit, son numéro de version, l’édition, les options et les paramètres déterminants. Employer un dossier fictif séparé sur un poste autorisé.
2. Rejouer les mêmes entrées à partir du même état initial. Relever les montants en centimes, les quantités, les liens entre documents et les changements de statut. Pour les services externes, utiliser un simulateur sans envoi réel.
3. En cas d’écart, conserver le statut actuel et consigner un exemple minimal reproductible. Écarter d’abord les différences de paramétrage. Éviter de déduire une règle générale d’un seul exemple.
4. Ajouter un test de non-régression et faire relire les résultats. Conserver hors dépôt les données d’entreprise, captures propriétaires, programmes, licences et sauvegardes. Une simulation locale ne valide pas une intégration réelle.

## Couverture et repères publics

- Le [comparatif fonctionnel de Sage](https://www.sage.com/fr-fr/-/media/files/sagedotcom/france/documents/pdf/documentation/df-sage-batigest-connect.pdf?hash=F6382CAD912690E5FC25CC943E67D863&la=fr-fr) distingue Essentials, Standard et Premium. Ses quatre premières pages décrivent les dossiers et articles, les ventes, les achats et chantiers, puis le SAV et les règlements. Les liens du catalogue ciblent les pages correspondantes.
- La [fiche produit de Sage](https://www.sage.com/fr-fr/produits/sage-batigest-connect/) précise les usages de chantier, le décompte final et les services complémentaires.
- Les groupes CHA et AVA distinguent les usages de suivi et les fonctions avancées. Les groupes SAV, MOB, MSA, EXT, AOF, BIR et PFA isolent des options ou services qui peuvent nécessiter un abonnement, une plateforme ou une interface autorisée. Leur présence au catalogue ne garantit aucun accès.
- Le transfert d’écritures vers un logiciel de comptabilité et la tenue d’une comptabilité complète sont deux périmètres différents. La reprise intégrale d’un historique, l’accès à une base propriétaire et la compatibilité des fichiers restent à étudier séparément.
