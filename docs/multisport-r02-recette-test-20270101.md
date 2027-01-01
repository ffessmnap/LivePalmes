# R02 — Relevé public LivePalmes TEST avant le pilote Multisport

<!-- description: Recette HTTP publique réelle du 1er janvier 2027 en lecture seule sur le seul TEST NAP fédéral, référence avant mise à disposition du pilote Multisport et parcours restant à contrôler. -->

**État observé le 1er janvier 2027 à 22 h 58 min 18 s–22 h 58 min 25 s (Paris, 21 h 58 UTC).** Cette recette précède la mise à disposition du pilote. Elle porte sur l'application NAP TEST actuelle. Aucun changement de données, connexion SQL, session, compte, droit, document, mail ou publication n'a été effectué. La PROD et l'ancienne base sont exclues de ce relevé.

## 1. Destination vérifiée avant lecture

- [Hosting TEST](https://livepalmes-test.web.app/) et [lecteur public NAP TEST](https://europe-west1-livepalmes-test.cloudfunctions.net/readNapPublicSwimmer?action=calendar-manifest) proviennent de `.firebaserc`, `assets/livepalmes-environment.js`, `functions/livepalmes-environment.js` et du handler HTTP `readNapPublicSwimmer` de la référence Git `d5d0af1b50a6e4ac23b4c628459466a09e4f0662`.
- Le projet et la cible Hosting sont `livepalmes-test`. La configuration client locale, évaluée avec un hostname TEST fictif avant toute requête, sélectionne uniquement l'origine et le lecteur TEST attendus. La configuration serveur locale, évaluée avec un identifiant projet TEST explicite, sélectionne NAP. Le code `nap-connection.js` impose des paramètres de connexion SQL de recette distincts. Aucune valeur de connexion réelle n'a été lue.
- Le seul GET préalable a vérifié la configuration client effectivement servie sur TEST (HTTP 200, 6 002 octets). Son contenu concorde avec le dépôt après normalisation des fins de ligne. SHA-256 servi `642858bb8ae14565b8c119fc7c93786e2727dfac8986fc8ea9853929c2be24b7`. Le script de recette répète cette garde avant les autres GET.
- Le [reçu TEST fédéral existant](https://github.com/ffessmnap/LivePalmes/actions/runs/53159248610) du candidat `8db17f5ee56fac97b16904340c4521b19267712a`, consigné dans le [registre des évolutions](releases/EVOLUTIONS.md), atteste 102 liaisons SQL de recette, 123 fonctions actives et la recette antérieure. Le relevé du jour constate seulement les réponses de l'origine TEST, leur configuration cliente et leur source déclarée `nap`. Il ne mesure pas de nouveau les liaisons ni l'identité SQL distante.

Toutes les requêtes ont été limitées aux deux origines HTTPS précitées, sans suivre les redirections, joindre des identifiants de connexion, exécuter les scripts des pages ou ouvrir les liens documentaires. Les corps de réponses ont été traités en mémoire. Seuls des résultats agrégés, statuts HTTP, identifiants publics de compétition et l'empreinte du fichier de configuration sont consignés.

## 2. Contrôles publics constatés

**21/21 contrôles du script réussis (HTTP 200), plus un GET de vérification initiale de configuration réussi.** Le script a duré 6,5 secondes hors préparation et analyse. Les onze actions API renvoient du JSON de source `nap` conforme aux contrôles de forme et bornes exercés.

| Parcours | Page ou action GET | Observation actuelle |
| --- | --- | --- |
| Configuration et accueil | `/assets/livepalmes-environment.js`, `/` | Configuration TEST conforme, accueil HTML 200 |
| Pages publiques et portail | `/calendrier.html`, `/competition.html`, `/bibliotheque.html`, `/performances/records.html`, `/performances/mpf.html`, `/performances/tops.html`, `/direct.html`, `/portail.html` | Les huit entrées HTML sont servies, HTTP 200. Aucun test de rendu ou session n'en découle. |
| Rendez-vous | `action=home-events` | 67 événements, indicateur de péremption `false` |
| Calendrier | `action=calendar-manifest` puis `action=calendar-season&year=2027` | 25 saisons au manifeste ; 102 événements pour 2027, dont 26 repérés avec résultats publiés et 9 disposant d'un lien Direct |
| Compétition récente publiée | `action=competition&id=5272` | Fiche trouvée, 1 document référencé, champ programme présent |
| Derniers résultats de la compétition retenue | `action=competition-results&id=5272` | 9 groupes, 52 résultats, 0 relais, marqueurs disponibles |
| Métadonnées TOP | `action=top-metadata` | 26 saisons, 19 régions ; référentiel de régions du TOP accessible |
| TOP | `action=top&course=100SF&sex=M&season=2027&limit=10` | 10 lignes, rangs consécutifs, indicateur `complete=true` |
| Records et MPF | `action=records` | Révision 23 ; 397 lignes `records`, 97 lignes `franceRecords` |
| Documents | `action=documents-featured`, `action=documents-catalogue` | 4 documents mis en avant ; 25 documents au premier lot catalogue, suite disponible |
| Direct public | `action=direct&id=5148` | Archive `archived`, 39 épreuves, 10 entrées de la vue initiale. 0 marqueur Q/QA/QB publié dans cette réponse ; le rendu de qualifications annoncées reste à vérifier sur un cas concerné. |

Les compteurs sont des observations de la référence, susceptibles d'évoluer avec les mises à jour sportives normales. Une différence de volume seule ne prouve pas une régression. La compétition récente est déterminée par les résultats publiés dans la saison courante. L'archive 5148 est choisie en priorité lorsqu'elle est annoncée dans ce calendrier. La vue initiale Direct représente une partie des entrées publiées ; elle ne constitue pas un décompte total de l'archive.

## 3. Périmètres non exécutés et recette authentifiée suivante

Le navigateur existant ne présente aucun onglet TEST. Le seul onglet LivePalmes repéré concerne l'environnement PROD ; il n'a pas été ouvert ni utilisé. Aucune connexion, session, authentification ou action privée n'a été initiée. Les vérifications suivantes doivent se faire ultérieurement avec une session TEST existante et autorisée ou dans le cadre d'une recette dédiée. L'annuaire complet utilise `getPublicEngagementClubDirectory` (callable POST), alors que les GET sont seuls autorisés dans ce relevé. La page Qualifications France/EDF relève du portail authentifié. Les marqueurs publics Direct sont un mécanisme distinct.

| Parcours restant | Contrôle observable attendu en consultation seule |
| --- | --- |
| Portail sur ordinateur et mobile | Bandeau TEST, page d'accueil attendue, aucun lien ou appel dirigé vers PROD ; mêmes routes/menus selon le compte TEST. |
| Annuaire public club / sélecteur / annuaire national privé | Fiches natives attendues, sigles, numéros fédéraux texte, activité, régions et ID ; pas de mélange avec des clubs PSP seuls. Aucun contact privé dans l'annuaire public. Comparer les compteurs avant/après, sans modification ou demande d'accès. |
| Compte club / comptes régionaux ou nationaux | Périmètre existant, club actuel et région, capacités, navigation et autorisations ; contrôler les refus de lecture hors scope avec session dédiée. Aucune modification de compte ou changement de droits. |
| Nageurs et officiels, licences | Effectifs affichés, pagination, statut et licence, club représenté sur performances historiques, absence de données d'une discipline non autorisée. |
| Engagements existants et documents | Calendrier club, consultation d'un dossier et de ses lignes, récapitulatif existant, références du club et dates de clôture ; aucune sauvegarde, génération de document ou import. |
| Qualifications France et EDF | Vue officielle de la saison active, filtre club autorisé, minima/rangs et statut des vues. Aucun recalcul, déclenchement de job ou création de qualification. |
| Fiche publique nageur et Direct | Navigation depuis un résultat publié, affichage de la carrière et des liens historiques, écran Direct, choix de l'épreuve, marqueurs Q/QA/QB lorsqu'ils sont annoncés. Vérifier ordinateur/mobile sur TEST, sans utiliser écran ou console de publication. |
| Après mise à disposition du pilote | Rejouer les GET de la référence, puis comparer l'annuaire NAP et les parcours autorisés identiques. Vérifier le routage séparé du pilote, les limites de lecture et les compteurs natifs, ainsi que l'absence de confusion entre un club ID commun et un ID natif. |

## 4. Reproduction après mise à disposition du pilote

Depuis un worktree intégrant ce livrable, sans paramètre de service ou d'identité à charger :

```powershell
node --check tools/multisport-nap-compat/read-test-public-baseline.js
node tools/multisport-nap-compat/read-test-public-baseline.js
```

Le script fournit la date UTC du contrôle, l'origine TEST, les actions HTTP, les paramètres publics, les statuts et métriques minimisés. Le code de sortie est non nul en cas d'échec. La garde de configuration arrête le relevé sportif si le fichier client servi diffère du fichier de la version locale. Une évolution légitime du fichier exige donc de lancer le script depuis le candidat exact examiné. Le script ne suit jamais une redirection et n'a aucun mode PROD.

Utiliser également les paramètres de la table du §2 pour comparer exactement la saison 2027, la compétition 5272, le TOP 100SF hommes 2027 et le Direct 5148 si le choix automatique de la compétition récente a changé entre deux relevés. Pour ces comparaisons, reprendre exclusivement le lecteur public TEST du §1. Laisser les différences de contenu métier normal identifiées et comparer la source, les clés et vérifications structurelles, les bornes, les liens, l'accès attendu et la visibilité.

Cette preuve HTTP ne se substitue ni à la [matrice R02 locale](multisport-r02-reference-nap.md), ni à la recette intégrée avec droits, affichage mobile/ordinateur et projection R12. Le périmètre des tests authentifiés doit être repris avant toute conclusion de continuité complète.
