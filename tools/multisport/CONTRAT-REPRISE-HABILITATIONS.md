<!-- description: Contrat de reprise des droits Firebase NAP, audit agrégé TEST et proposition de territoires. -->

# Reprise des habilitations NAP — proposition Vague 3

## Contrat

Firebase Authentication reste la référence d’identité de connexion, par UID immuable. Le document Firebase `users/{uid}` actif reste la référence des droits NAP existants. `accessGrants` est sa projection de contrôle. Les futurs droits Multisport sont décidés et enregistrés séparément dans MySQL, après vérification serveur de la réalité du compte Auth, du caractère actif de sa fiche et de son périmètre. Aucun code NAP, aucun compte et aucune donnée distante n’est modifié par ce travail.

| Capacité explicite du profil NAP | Proposition Multisport | Contrôle particulier |
| --- | --- | --- |
| `admin.full` | `general` | Revue nominative et décision explicite indispensables, car la portée devient multisport. |
| `engagements.national.manage` | `national`, discipline NAP | Projection nationale concordante, portée discipline NAP exclusivement. |
| `engagements.region.manage` | `regional`, discipline NAP + territoire | Référence territoriale source `NAP_PORTAL` vérifiée, territoire actif de type `region`. |
| `engagements.club.manage` | `club`, club commun | Identifiant club NAP natif exact relié à un seul club central. Un club dormant/inactif ou ayant une autre discipline active ou des disciplines non vérifiées déclenche une revue. |
| `engagements.club.switch` | Différée | Capacité de changement de contexte, aucune habilitation indépendante. |
| `records.manage`, `consoles.manage`, `consoles.access`, `competitions.import`, `dtn.view`, `dtn.manage` | Différées | Conserver en NAP et décider ultérieurement de leur éventuel équivalent commun ou propre à la discipline. |

Seules les capacités booléennes explicitement à `true` sont étudiées. Les administrateurs implicites ou droits hérités d’un UID, d’un e-mail ou d’un ancien rôle Firebase ne sont pas repris. Les scopes explicites sont rapprochés avec les champs historiques `clubId` / `regionId` lorsqu’ils sont présents. Les droits sont cumulables, mais aucun droit régional/national PSP n’est proposé à partir de la NAP. Une divergence de projection sur le droit concerné le bloque. Une projection active orpheline, étrangère ou une capacité explicite inconnue ou non booléenne suspend les propositions de droits pour cette fiche. L’absence de vérification Auth empêche également toute proposition éligible.

Le module pur `apps/server/nap-access-mapping.mjs` rend un diagnostic `eligible`, `review`, `blocked` ou `deferred`. `eligible` signifie seulement que les références et preuves requises concordent. Toute décision finale relève du circuit d’habilitation, avec journalisation et vérification fraîche. Le module n’a ni connexion ni écriture et ne renvoie pas d’UID, de nom ou d’adresse e-mail. Les identifiants centraux BIGINT restent des chaînes exactes. Seuls des résultats agrégés sont conservés dans le présent document.

## Inventaire indépendant de la recette

Contrôles en lecture seule sur le projet Firebase `livepalmes-test` et la base RECETTE qualifiée. Aucun accès à la production.

| Indicateur | Valeur constatée |
| --- | ---: |
| Fiches Firebase actives | 2 |
| Capacités explicites actives | 13 |
| Projections de droits actives / inactives | 13 / 9 |
| Projections actives sans profil / capacités non booléennes | 0 / 0 |
| Droits explicitement principaux | 1 général, 1 national, 1 régional, 1 club |
| Droits spécialisés ou de contexte différés | 9 |
| Liens clubs NAP dans le référentiel commun | 641 (138 actifs NAP, 503 dormants) |
| Comptes / habilitations / territoires MySQL du pilote | 0 / 0 / 0 |

L’API de liste de comptes Firebase Auth a renvoyé HTTP 403 avec les accès locaux TEST disponibles. L’existence et l’activation Auth restent donc non vérifiées pour les deux fiches, malgré les profils Firestore actifs. Le service d’administration authentifié devra vérifier `getUser` par UID avant toute décision. Les quatre droits principaux sont actuellement bloqués. Le droit régional souffre en plus de l’absence de référentiel territorial. Aucun autre écart de périmètre ou de projection n’a été observé pour les quatre droits principaux. Aucun compte ni droit n’a été écrit, et ce petit inventaire n’est pas représentatif de la production.

## Territoires NAP pour TEST

Le référentiel `ms_territories` est vide. Le code `functions/index.js` (`CLUB_REFERENCE_REGION_LABELS`), `functions/nap-competition-regions.js` et `functions/nap-club-values.js` définit les 15 régions administratrices et le convertisseur exact des comités de clubs. Les agrégats SQL RECETTE `clubs.comite_club` confirment 612 clubs sur les 647 hérités dans ces codes natifs et 606 de leurs 641 liens centraux. L’association `compet_comites` et la colonne `competitions.comite` utilisent un contexte sportif distinct, exclu de cette proposition. Il n’existe pas de table SQL de dictionnaire de comités identifiée au contrôle.

La référence de la Corse illustre une différence importante. `NAP_PORTAL/12` est la Corse, tandis que `NAP_NATIVE/23` est la Corse et `NAP_NATIVE/12` la Nouvelle-Calédonie (un club constaté). Le fichier `reprise-territoires-nap-proposition.json` isole ces espaces de codes et détaille les 15 régions proposées avec références exactes et les neuf codes natifs non résolus pour le routage régional de cette tranche, dont CMAS, OPEN, CNNP et certains comités particuliers. Les références ne supposent aucun rattachement départemental ni périmètre PSP. Les noms et regroupements correspondent au fonctionnement fédéral NAP existant, leurs éventuelles spécificités PSP restant à étudier.

Le module pur `apps/server/nap-territory-seed-plan.mjs` vérifie la proposition et produit les seules additions nécessaires par rapport à un instantané complet des territoires et références. Il n’utilise aucun identifiant central imposé, bloque toute divergence ou alias portail concurrent et ne propose aucune mise à jour. Sur un référentiel vide, le plan est limité à 15 lignes `ms_territories` et 30 références `ms_territory_source_ids`. Une réexécution après insertion identique ne propose aucune addition.

Une éventuelle exécution TEST devra lire les instantanés et avancer dans une transaction cohérente, renseigner `verified_at` lors de la validation, résoudre les codes de territoire en identifiants MySQL générés, puis vérifier les additions. Elle doit conserver les clubs et leurs champs territoriaux, les comptes, les habilitations, les tables NAP et Firebase intacts. Le rattachement futur des clubs et les arbitrages régionaux PSP sont des opérations distinctes. Ni le fichier JSON ni le module ne déclenchent d’exécution.
