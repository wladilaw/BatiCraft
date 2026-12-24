# BatiCraft

[![Tests et REA](https://github.com/wladilaw/BatiCraft/actions/workflows/ci.yml/badge.svg)](https://github.com/wladilaw/BatiCraft/actions/workflows/ci.yml) · [Recherche Batigest](docs/recherche-batigest.md) · [Catalogue](docs/parite.csv) · [Méthode](docs/perimetre.md) · [Agents](AGENTS.md) · [MIT](LICENSE)

BatiCraft est un projet libre de gestion pour le bâtiment. L’objectif est de couvrir le parcours du devis au règlement et au suivi de chantier sur macOS, Windows et Linux. Le catalogue initial prend Batigest Connect comme référence fonctionnelle. Le projet est indépendant de Sage.

**Prototype hors ligne de devis, chantiers, achats, stocks, facturation, règlements et entretien.** Les données et les prix de démonstration sont fictifs. La compatibilité avec une version précise de Batigest reste à mesurer. Les factures sont des simulations. La migration depuis Sage, la tenue comptable et l’émission de factures réelles ne sont pas disponibles. Ne pas utiliser en production.

## Application pour Mac

Le paquet de test pour macOS 13 et ultérieur réunit une fenêtre native AppKit, WebKit et le même moteur Rust/WebAssembly que l’atelier. L’application fonctionne hors ligne. Elle ne contient pas de système de synchronisation entre appareils.

1. Avant de changer de version, ouvrir l’ancien fichier et choisir **Exporter le dossier**. Un export de devis seul ne contient pas les factures.
2. Ouvrir `BatiCraft.dmg`, glisser **BatiCraft** dans **Applications**, puis ouvrir cette copie. L’application contient le code des architectures Apple Silicon et Intel. La signature locale n’est pas une signature de distribution Apple. Le paquet n’est pas notarié et macOS peut refuser son ouverture.
3. Dans **Mon dossier local**, choisir **Importer un dossier ou un devis JSON**. Le stockage de l’application est distinct de celui du navigateur. Les données de démonstration peuvent être écartées. Conserver les sauvegardes en lieu sûr, elles sont en clair.
4. Vérifier les devis, les dernières pièces et les encaissements dans le dossier réimporté. Ne jamais utiliser un dossier réel pour ce prototype.

Pour construire localement depuis les sources, utiliser les outils de développement Apple avec le SDK macOS, Python 3, Rust stable et la cible `wasm32-unknown-unknown`. Depuis le dossier du dépôt, exécuter `python3 scripts/build_macos.py` ou ouvrir **Construire BatiCraft.command**. Le script recompile la page, assemble le paquet universel, vérifie sa signature locale, démarre WebKit avec un stockage temporaire et vérifie l’appel du moteur Rust avant de créer `target/BatiCraft.dmg`. Ce test de démarrage ne remplace pas un essai d’impression, d’export et de restauration sur le Mac de destination.

## Ouvrir l’atelier

Avec Rust stable, rustup et Python 3.11 ou supérieur, exécuter ces commandes une fois depuis la racine du dépôt.

```sh
rustup target add wasm32-unknown-unknown
python3 scripts/build_ui.py
open target/BatiCraft.html
```

Sous macOS, Windows ou Linux, ouvrir directement le fichier HTML généré. Il contient le moteur Rust compilé en WebAssembly et une interface HTML, CSS et JavaScript. Aucun serveur à lancer. Une version récente du navigateur avec WebAssembly et BigInt est nécessaire.

### Piloter les chantiers

Le premier lancement affiche un portefeuille fictif de dix chantiers. **Mon dossier local** propose un premier devis vierge, l’import d’un fichier JSON ou un départ avec le seul devis exemple. Les essais dans le portefeuille initial sont temporaires. Un dossier déjà présent dans ce navigateur s’ouvre directement sur son propre tableau de bord.

- **Tableau de bord** permet de consulter les échéances et les interventions. Cliquer sur un mois du graphique pour revenir aux factures et aux versements. La recherche globale fonctionne avec ⌘ K ou Ctrl K.
- **Chantier**, dans un devis, reprend les coûts de l’étude de prix et fige le devis après confirmation. Vérifier les mentions et l’accord du client avant le gel. Un dossier chantier interne ne vaut pas autorisation de commencer les travaux.
- Dans **Planning**, ajouter un créneau puis le pointer pour intégrer son coût. Le [guide de pilotage](docs/pilotage.md) détaille les calculs, les limites et les scénarios de contrôle.

### Essayer les achats et le stock

- Dans **Commandes**, ouvrir **BC-001**. Sur 30 panneaux commandés, 12 sont au chantier et 6 au dépôt. Il reste 12 panneaux à recevoir. Dans **Factures d’achat**, la facture **FA-001** affiche 227,60 € HT à régler après un versement de 100 €.
- Dans **Stocks**, rechercher **CIM-25** et transférer 6 sacs du dépôt au chantier EX-D101. Consommer 48 € à 12 € par sac sur place. Vérifier les 2 sacs restants et le coût ajouté au chantier.
- Suivre le [guide des achats et stocks](docs/achats-stocks.md) pour les retours, tarifs, conditionnements et réapprovisionnements. Consulter [les parcours et leurs limites](docs/parcours.md) pour le SAV, les devis, les situations, les échanges de fichiers et les profils locaux.

### Préparer un mois pour le cabinet

Dans **Comptabilité → Dossier cabinet**, ouvrir la facture fournisseur **FA-001**, relever la TVA de la pièce et joindre un justificatif fictif. Vérifier les comptes proposés, la balance âgée et les encaissements rapprochés. **Préparer le dossier** crée une archive locale de travail. Aucun envoi, aucune écriture définitive ni déclaration. Les rapprochements bancaires sont temporaires. [Consulter le guide du cabinet](docs/cabinet.md).

Dans **Comptabilité → Grand livre**, consulter un compte, filtrer ses mouvements et ouvrir une écriture pour retrouver sa contrepartie. La balance générale, le lettrage des tiers, le bilan et le résultat provisoires partagent la période choisie. Le précontrôle FEC expose les données manquantes. La numérotation définitive et la date de validation restent vides dans le brouillon. [Essayer le parcours comptable](docs/grand-livre.md).

Dans **Comptabilité → Fin d’exercice**, choisir le mois de début, examiner les immobilisations, rapprocher les stocks, contrôler la TVA et préparer les régularisations. Télécharger le dossier de revue avant de proposer les à-nouveaux. [Faire un essai sur deux exercices](docs/exercice.md).

### Préparer un devis

[Essayer le parcours client](docs/suivi-clients.md) pour comparer les versions, organiser les rappels, reprendre une facture et répartir un règlement entre plusieurs pièces.

Dans **Options et moins-values**, essayer le lot fictif **Exemple mur et couvertines** sur un devis vierge. Comparer les tuiles au béton, choisir la finition et ajouter une déduction. Utiliser **Acomptes** pour conserver un montant en attente, puis **Papier à en-tête** pour préparer l’en-tête du devis et des factures. [Guide du chantier et montants de contrôle](docs/options-acomptes.md).

Pour retirer des travaux, choisir le moment de la déduction. Sur le devis, saisir un montant, une part du reste HT ou une quantité de poste. En cours de chantier, préparer un avenant sur le reste à facturer. Au solde, vérifier le maximum déductible compte tenu des acomptes, de la retenue et des échéances. [Trois exemples de moins-values](docs/ecarts-devis-factures.md#calculer-une-moins-value-sur-le-devis).

Quand le client donne son budget, utiliser **Total TTC souhaité** sur le devis. Si le client change de finition après une première situation, ouvrir **Remplacer un poste**. Sur la facture finale, **Net à payer visé** ajuste la déduction au montant que le client doit encore verser sur les échéances ordinaires de la pièce. [Exemples pour le mur et les couvertines](docs/ecarts-devis-factures.md#remplacer-une-finition-après-une-première-situation).

**Prix et marges** repère les postes sous le prix de revient. Sur un brouillon, simuler un objectif de marge ou des coefficients par coût, puis appliquer les prix choisis. Sur une **Situation de travaux**, **Ajouter un avenant** permet de chiffrer un complément ou de déduire une moins-value sur des travaux restant à facturer. **Décompte du marché** réunit les situations du devis, les avenants, les versements et le solde. [Essayer le cas du portillon](docs/ecarts-devis-factures.md#ajouter-un-portillon-en-cours-de-chantier).

**Marchés multi-devis** est accessible depuis les devis, les factures et la fiche chantier. Regrouper les devis d’un même client et retrouver leurs situations, la TVA, les versements et les retenues sur un décompte imprimable. Chaque devis garde son avancement. [Exemple du mur et du dallage](docs/ecarts-devis-factures.md#regrouper-les-devis-du-mur-et-du-dallage).

**Choix du client** permet de comparer plusieurs finitions et options simultanément. Depuis **Transférer → Situation de travaux**, cocher **Avancement par poste** pour saisir les quantités cumulées ou les pourcentages réalisés. Dans **Factures clients**, **Relance groupée** réunit les échéances en retard d’un même compte. [Exemple chiffré et écarts avec Batigest et Kalitics](docs/ecarts-devis-factures.md).

1. Ouvrir **Devis en cours** puis essayer de modifier une quantité dans le devis de démonstration. Le TTC initial vaut 5 619,02 € et les plinthes en option représentent 375,10 € TTC supplémentaires.
2. Créer un devis, ajouter des lots et des postes ou insérer un article depuis la bibliothèque. Le métré soustrait une ouverture rectangulaire. La TVA par défaut de 10 % est un exemple à adapter.
3. Utiliser le menu de la ligne pour la passer en option ou la masquer à l’impression. Une ligne masquée reste comptée si elle est retenue. L’aperçu permet d’imprimer un brouillon ou de choisir une sortie PDF dans le navigateur.
4. Régler le **Papier à en-tête** une fois par entreprise, puis suivre l’envoi et les relances dans **Devis clients**. **Corriger** permet de reprendre une pièce encore interne et éligible. Si la facture a été communiquée, le remplacement peut produire un avoir lié. [Guide des devis et factures](docs/devis-factures.md).
5. **Enregistrer** en JSON puis utiliser **Ouvrir JSON** pour relire le devis. Une référence déjà utilisée est remplacée sur la copie importée. Les données restent en clair dans le profil du navigateur si celui-ci accepte le stockage local. La sauvegarde peut disparaître en changeant de chemin, de profil ou après nettoyage. Conserver les exports séparément.

## Préparer un dossier français

Dans le devis, ouvrir **Mentions France** puis choisir un professionnel ou un particulier. Le choix initial **Simulation libre** conserve le comportement des anciens dossiers. Le cadre étudié couvre des cas courants de travaux privés en France métropolitaine continentale. Les [sources et limites](docs/cadre-france.md) sont datées du 23 décembre 2026.

- Renseigner les identités fictives, adresses, le régime de TVA et les informations du chantier. Les indications sur les déchets sont descriptives. Leur coût doit déjà figurer dans le prix du devis. Les références d’assurance et de taux réduits ne remplacent ni les pièces à joindre ni les certifications du client.
- En **Autoliquidation BTP**, confirmer les conditions de sous-traitance pour l’ensemble des travaux concernés. Sur le devis d’exemple, les 5 619,02 € TTC deviennent 5 108,20 € à payer. Revenir à la TVA selon les lignes restaure les taux d’origine. La franchise est un régime distinct. Les régimes mixtes sur une même pièce ne sont pas pris en charge.
- Au transfert, saisir la date de réalisation puis vérifier les conditions de paiement. Pour les professionnels, le choix du délai propose une première date. La dernière échéance ordinaire est aussi contrôlée. Les délais spécifiques aux secteurs dérogatoires et aux factures périodiques restent hors périmètre.
- Examiner **Contrôle France** avant de valider la simulation et sur la facture. Une anomalie empêche de conclure que la préparation est complète. La simulation reste consultable. Les simples contrôles de format ne vérifient ni les registres ni les droits réels. Le fichier ne produit ni numérotation définitive, ni Factur-X, ni envoi ou déclaration.
- Avant la création du premier chantier et en l’absence de journal étendu, les parcours d’acceptation, de rénovation aidée et de construction utilisent Dossier-6 et BatiCraft/4 pour un devis seul. Les contrats simples conservent Dossier-5 et BatiCraft/3. Un profil sans contrat conserve Dossier-4 et BatiCraft/2. Les exports antérieurs restent lisibles. Dupliquer une pièce source pour préparer un autre scénario. Le nom seul ne suffit pas à réutiliser un code tiers dans un profil français.

## Essayer les raccourcis et les contrôles

1. **Essai privé** ouvre un onglet avec un devis fictif. Il ne consulte pas le stockage local et ne modifie pas le dossier original. Tout changement est perdu au rechargement ou à la fermeture. Les éventuels fichiers téléchargés restent en clair.
2. Dans **Mentions France**, choisir le parcours du client. **Hors établissement** prépare un contrat de particulier. Vérifier la nature des travaux et saisir la date de conclusion. Saisir les références fictives de remise et de demande expresse uniquement si elles correspondent au scénario. Dans la liste de contrôle, cliquer sur un point souligné pour atteindre le champ.
3. **Reprendre l’entreprise** complète les champs vides de l’émetteur lorsqu’un autre devis du même nom permet de retrouver un seul SIREN compatible. Vérifier le résultat. **Devis gratuit** et **Déplacement inclus** sont des choix commerciaux explicites. **Annuler le raccourci** revient au formulaire précédent tant qu’aucune autre saisie n’est intervenue.
4. Essayer un service courant conclu le 14 décembre 2026 hors établissement avec remise fictive complète et acompte expressément prévu. Dater le devis au plus tard du 14. Au transfert, un acompte versé par virement le 21 est refusé. Le 22, le repère de paiement est atteint. La rétractation ordinaire court encore jusqu’au 28 inclus dans ce calendrier.
5. Les dates, les preuves et la qualification de l’avance sont à revoir après duplication. Une ancienne facture de particulier sans contrat reste lisible mais ne permet pas de nouveau règlement. Examiner les [règles, limites et exceptions](docs/controle-consommateur.md) avant les essais.

## Cas courants chez les particuliers

- **Accord par e-mail** ou **Signature en ligne** prépare le moyen de retour. Indiquer séparément les circonstances de conclusion, la date d’engagement, les références de la version acceptée et de remise des documents. Un retour par courriel après une visite peut exiger une analyse du parcours réel. Le logiciel n’envoie aucun courriel et ne fournit aucun service de signature.
- **Dépannage** affiche les tarifs et le choix du client sur les pièces remplacées. **Rénovation liée à des aides énergétiques** demande les qualifications par lot, les sous-traitants, les annexes et les dates propres au financement. Lire les [repères MaPrimeRénov’ et CEE](docs/renovation-energetique.md). Les références internes de remise ne sont pas imprimées.
- **Construction neuve ou transformation importante** suspend les délais et transferts ordinaires. Consulter les [points de contrôle du neuf et de la signature](docs/acceptation-travaux.md).

## Du devis au règlement

1. Sur le devis de démonstration de 5 619,02 € TTC, cliquer sur **Transférer** (F6). Choisir **Facture d’acompte** puis saisir 1 000 € déjà versés. Vérifier le client, le code tiers et la date. La première validation verrouille le devis. Pour le modifier avec son acompte, ouvrir le devis source et choisir **Modifier en gardant l’acompte**. **Nouvel indice** crée une proposition indépendante.
2. Sur l’acompte, cliquer sur **Facturer le solde**. Laisser **Facture directe**, vérifier les 4 619,02 € restant à encaisser et choisir éventuellement plusieurs échéances mensuelles. Pour tester une facturation progressive sur un autre devis, choisir **Situation de travaux** et saisir un avancement cumulé, par exemple 30 %, puis 65 %, puis 100 %. Après une avance, sélectionner la déduction intégrale à la première situation ou au prorata.
3. Choisir **Régler**, saisir un virement de 600 € et valider. Vérifier le solde de **4 019,02 €** dans **Factures clients** et le détail dans **Échéances**. Pour répartir un montant entre plusieurs factures d’un même tiers, partir de **Règlements** et ajuster les affectations avant validation. Les montants sont calculés au centime.
4. **Créer un avoir** génère un crédit disponible. **Imputer l’avoir** permet de choisir quelle dette du client réduire. **Relances** filtre les retards sans rien envoyer. **Remises en banque** regroupe les chèques de simulation uniquement.
5. Sauvegarder avec **Exporter le dossier** pour conserver les devis, les pièces, les règlements, les chantiers, les interventions et le journal étendu dans un format adapté aux éléments saisis. Une situation par poste nécessite Dossier-10. Un complément intégré à une situation nécessite Dossier-11. Un marché multi-devis ou un avenant en moins-value nécessite Dossier-12. La bibliothèque de compositions d’ouvrages s’exporte séparément. **Enregistrer** exporte le devis seul. Pour relire un dossier, revenir sur un devis puis utiliser **Ouvrir JSON**. L’application recalcule les soldes à partir du journal. Un historique divergent est refusé pour préserver les opérations locales. Conserver ces fichiers en lieu sûr, ils sont en clair.

**Retenue de garantie.** Sur une facture ou une situation, saisir le taux puis contrôler la date de libération proposée. Par exemple, 5 % sur 2 000 € TTC sans acompte donne 1 900 € sur les échéances ordinaires et 100 € à une date distincte. La facture reste ouverte pour les 100 € après le règlement des 1 900 €. Le filtre **Échéances → Retenues de garantie ouvertes** permet de les retrouver. En simulation libre, une retenue utilise Dossier-3. Dans un profil français, saisir la réception effective ou une prévision, puis utiliser **Suivre la retenue** pour l’actualiser. Une opposition ou une réception encore inconnue exclut la retenue des relances et de la répartition automatique.

Une seule entreprise émettrice par dossier. Vérifier le code tiers, notamment pour les homonymes. En dehors de l’essai privé, le stockage local du navigateur doit être disponible pour valider des pièces. Les [observations et cas de contrôle](docs/facturation-reglements.md) distinguent les fonctions documentées chez Sage des choix propres au prototype.

## Chiffrer un chantier

Le poste de travail s’inspire de la [capture publique de Batigest Connect](https://www.ciel.com/cielwebressources/sections/products/media/captures/BatigestConnect/Sage-Batigest-Connect_Sage_Devis-min.png), de la [fenêtre Prix](https://sagebatigest.online-help.sage.fr/wp-static-content/static-pages/fr_FR/pe/ventes/devis/mise_a_jour_des_devis/corps_du_devis/fenetre_prix.htm) et du [pied de devis](https://sagebatigest.online-help.sage.fr/wp-static-content/static-pages/fr_FR/pe/ventes/devis/mise_a_jour_des_devis/pied_du_devis/pied_du_devis.htm). Le code, les pictogrammes et les exemples sont propres à BatiCraft.

- **En-tête** permet de saisir le client, le chantier, la validité et les modalités de règlement. Le changement d’onglet applique les valeurs valides.
- **Lignes** affiche le chantier, ses tranches et les postes numérotés. La grille propose actuellement ces niveaux fixes. Saisir une référence comme PNT-02 et appuyer sur Entrée, ou ouvrir la bibliothèque avec F4. F9 insère une ligne et F10 la retire. Certains raccourcis sont réservés au système.
- **Prix** ou Alt + P ouvre la décomposition du poste en fournitures, pose et frais unitaires. Les lignes bleues représentent les composantes d’une unité de l’ouvrage. Le déboursé unitaire exclut les frais. Le moteur multiplie chaque composante par la quantité, arrondit chaque résultat au centime puis additionne les trois montants pour obtenir le revient. Modifier les coûts laisse le prix de vente fixe. Le sous-total des tranches affiche la vente nette après remise.
- **Étude de prix** permet de sélectionner un poste et de modifier ses coûts. Pour DEV-006, avec une unité vendue 200 € HT sans remise, 100 € de fournitures et 60 € de pose, ajouter 15 € de frais fait passer le revient de 160 à 175 € et la marge nette de 20 à 12,5 %. Une donnée manquante laisse la marge inconnue. Les taux sont des conventions du prototype.
- **Pied** regroupe les résultats par tranche, la ventilation de TVA et les notes. **Valider** mène au pied puis à l’aperçu. Le document reste un brouillon. **Documents externes** gère une illustration. **Imprimer** exclut les coûts internes. Le JSON les contient et doit rester en interne.
- **MàJ des prix** compare le devis actif à la bibliothèque fictive. Seuls les postes sélectionnés reprennent le prix de vente correspondant à leur référence et unité. Cette commande ne contacte aucun fournisseur.

Les JSON de la première version restent lisibles. Un ancien devis sans coûts nécessite une saisie pour calculer sa marge. Le jeu de démonstration d’origine inchangé peut recevoir les coûts fictifs de l’exemple.

## Essayer un devis

Rust stable avec Cargo, édition 2024. Le moteur fonctionne sans dépendance externe.

Le navigateur utilise ce même moteur grâce au [pont WebAssembly](ui/bridge.rs). Rust calcule les prix, les remises et les totaux de TVA par taux. Il répartit aussi les acomptes et les échéances. Le module [allowance](src/allowance.rs) recherche la déduction HT compatible avec un budget ou un net à payer. Il travaille en centimes et tient compte des arrondis déjà facturés. Pour un net visé de 36 € sur 720 € TTC de travaux restants avec 648 € d’acompte encore à imputer et sans retenue, il trouve 30 € HT à déduire à 20 % de TVA.

Dans **Prix et marges**, choisir la marge sur vente ou le bénéfice sur coût. Pour un coût de 100 €, une marge de 25 % sur la vente exige 133,34 € HT alors qu’un bénéfice de 25 % sur le coût donne 125 € HT. **Sous l’objectif** repère les postes à revoir. La comparaison tient compte des moins-values, qui peuvent ramener une vente sous le seuil malgré la mise à jour du prix unitaire. Le [calcul de prix en Rust](src/pricing.rs) cherche le premier centime qui atteint le prix demandé avant ces déductions.

Pour relever le chantier dans **Situation de travaux → Avancement par poste**, choisir **Cette période**. Après 10 m² facturés sur 20 m² à 95 € HT, saisir les 3 m² supplémentaires. Le cumul passe à 65 % et le nouveau montant vaut 285 € HT, soit 342 € TTC à 20 %. Une saisie de 15 % du poste entier donne le même résultat. Revenir au cumul conserve les montants. Vérifier les arrondis signalés pour les quantités converties en centièmes de pourcentage.

Le module [entry](src/entry.rs) transforme les relevés en cumuls. Le module [progress](src/progress.rs) calcule les bornes précédentes et nouvelles, répartit les moins-values et arrondit la TVA sur les montants cumulés par taux. Seule la différence est facturée. Le récapitulatif d’avancement reste exprimé en travaux HT avant toute déduction propre à la facture finale.

Le JavaScript gère les formulaires, la sauvegarde et le journal des pièces. Il rejoue la facture avant validation et vérifie que le net calculé correspond au montant choisi. Un écart bloque l’écriture. Le code Rust et le journal se testent séparément avec des montants fictifs.

```sh
cargo run --locked -- demo
printf '2500;8000;500;2000\n' | cargo run --quiet --locked -- quote
```

La deuxième commande simule 2,5 m² à 80 € HT avec 5 % de remise et 20 % de TVA. Elle renvoie `HT=19000 TVA=3800 TTC=22800`, soit 228 € TTC.

Chaque ligne de l’entrée standard comporte quatre entiers séparés par un point-virgule, dans cet ordre.

| Champ | Unité | Exemple |
| --- | --- | --- |
| Quantité | millièmes | 2500 pour 2,5 m² |
| Prix unitaire HT | centimes | 8000 pour 80 € |
| Remise | points de base | 500 pour 5 % |
| TVA | points de base | 2000 pour 20 % |

Le moteur arrondit le HT net après remise par ligne puis la TVA par taux. Les demi-centimes sont arrondis vers le haut. Les règles restent à confronter à un dossier de démonstration versionné. Le module Rust [measure](src/measure.rs) calcule aussi la surface d’un mur après déduction des ouvertures. [Un test complet](tests/measure.rs) relie le métré au devis.

## Contrôler et comparer

Installer Python 3.11 ou supérieur, Git, rustfmt et Clippy. Sous Windows, remplacer `python3` par `py -3` si nécessaire.

```sh
python3 scripts/pilot.py check
python3 scripts/pilot.py report
python3 scripts/compare.py
```

Le contrôle exécute les tests du pilote, le formatage, Clippy, les tests Rust et le comparateur. Le rapport regroupe les scénarios par module et statut. Les [cas de référence](tests/fixtures/devis.json) sont synthétiques. Pour comparer une version précise, recopier ce format hors du dépôt, saisir uniquement des résultats de test fictifs, renseigner la référence et sa version, puis passer le chemin à `scripts/compare.py`. Un écart d’un centime suffit à faire échouer le contrôle.

## Lancer un lot Codex

Le pilote lit [le catalogue](docs/parite.csv) et huit profils de spécialité. La préparation est gratuite et locale. Seule la commande `run` lance les agents et consomme le quota du compte Codex connecté. Utiliser une copie de confiance avec Git propre et les droits d’écriture dans le dossier parent.

```sh
python3 scripts/pilot.py status
python3 scripts/pilot.py plan DEV-003
python3 scripts/pilot.py run DEV-003
```

Le dernier appel nécessite Codex CLI connecté, npm avec npx et un accès réseau. Le pilote crée une branche et un répertoire de travail adjacent, demande une spécification, confie l’implémentation et les tests à des rôles distincts et sollicite une revue. Il contrôle ensuite le périmètre, le catalogue et les tests. Les profils sont dans [ce dossier](.codex/agents). Les consignes sont reprises dans la demande si les profils personnalisés ne sont pas chargés.

- Sans identifiant, `run` prend le premier scénario à faire. Un lot peut contenir jusqu’à trois identifiants. Le délai maximal de l’appel Codex est d’une heure.
- En fin de lot, examiner le répertoire indiqué, y compris les nouveaux fichiers avec `git status`. Les changements y restent disponibles même sur échec. La branche principale reste inchangée. Aucun envoi ni fusion automatiques.
- Les contrôles [GitHub Actions](.github/workflows/ci.yml) tournent à chaque proposition de changement et à chaque mise à jour de main. Le rapport de couverture figure dans le résumé des tâches. Aucune clé de modèle n’est requise en CI.

## REA et confidentialité

[REA](https://github.com/morluto/rea) est raccordé à Codex par [MCP](.codex/config.toml). Le pilote transmet explicitement cette configuration au client. Les versions de Node et REA sont fixées dans la commande npx. Le premier lancement télécharge les paquets. Pour tester la connexion sans lancer de modèle, exécuter `python3 scripts/rea_smoke.py`. Le test ouvre une session MCP, vérifie les outils autorisés et inspecte une archive temporaire des exemples fictifs. Il tourne aussi sur GitHub après un envoi sur main.

Utiliser uniquement les artefacts du projet et des exemples fictifs autorisés. Garder les données d’entreprise, captures, logiciels, sauvegardes et résultats bruts hors du dépôt et des conversations d’agents. La licence MIT concerne le code original du projet.

## Tester l’interface

La CI reconstruit le fichier, lance les tests WebAssembly et utilise Chrome hors ligne pour vérifier la saisie, le métré, les options, le PDF, les conflits entre onglets, la réouverture JSON, les acomptes, les avoirs et les soldes clients. Elle fournit une archive BatiCraft-atelier avec la page et une capture de démonstration. Pour reproduire ces vérifications après compilation, utiliser Node.js récent, Google Chrome et un environnement virtuel Python.

```sh
node --test tests/wasm.mjs
python3 -m pip install playwright==1.58.0
python3 tests/atelier.py
```
