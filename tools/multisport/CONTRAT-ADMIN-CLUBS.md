# Administration du référentiel des clubs — vague 2 TEST

<!-- description: Contrats de consultation privée et de modification des coordonnées et rattachements d'un club, garde-fous NAP, idempotence et contrôle des engagements. -->

## Périmètre

L’administration générale authentifiée consulte la fiche privée d’un club existant, modifie ses coordonnées communes et choisit la visibilité de ces coordonnées. Le nom officiel, le sigle, le numéro fédéral, le pays, le territoire, la structure, l’affiliation et les références historiques sont protégés. La création, la suppression, la fusion et la correction nationale d’identité sont des parcours distincts. La modification d’une fiche commune ne déclenche aucune projection vers la NAP native pendant cette étape. Un club archivé reste consultable.

| Action | Règle dans le service |
| --- | --- |
| Activer une discipline Multisport | Le module doit être `pilote` ou `ouverte`. Le lien existant est réactivé ou créé. La pratique fédérale, les contacts et les historiques restent intacts. |
| Mettre en sommeil | Seul un lien actif peut changer vers `dormant`. Le contrôle transactionnel des engagements doit être disponible, exhaustif et libre de blocage. Le lien et ses données sont conservés. |
| Modifier le rattachement NAP | Indisponible tant que le contrôle, la projection et tous les parcours d’écriture d’engagements de LivePalmes NAP ne sont pas raccordés. |

Une discipline autre que NAP peut évoluer pour un club ayant également une référence NAP. Les champs privés du club et le journal ne sont accessibles que dans l’administration autorisée. Les choix de visibilité sont stockés ; ils ne changent pas la publication dans le portail NAP actuel.

## Interface HTTP et erreurs

- `GET /api/multisport/admin/clubs/{id}` renvoie `ClubAdminDetail`, comprenant l’identité protégée, les coordonnées privées, la visibilité, les disciplines et leur disponibilité d’action.
- `POST /api/multisport/admin/clubs/{id}` accepte `ClubAdminMutation`. Action `update` avec `operationId`, `expectedVersion` et `fields` strictement autorisés ; action `discipline` avec `operationId`, `expectedVersion`, `disciplineCode` et `target` (`active` ou `dormant`).
- Le résultat `ClubAdminReceipt` indique `operationId`, `clubId`, `version`, `action`, `replayed`, `changed`. Les identifiants et versions sont des chaînes décimales pour conserver la précision des BIGINT.
- Le service expose `ClubAdminError` (`status`, `code`, `message` et, en cas d’engagements bloquants, `blockers`). Entrée invalide 400, fiche/discipline absente 404, version ancienne ou action indisponible 409, source d’engagements en échec 503. Le serveur injecte l’UID de l’acteur après vérification de son habilitation ; le client ne fournit jamais cette identité.

Le client envoie uniquement les champs qu’il a changés. Les anciennes coordonnées mal formées restent lisibles tant qu’elles ne sont pas modifiées. Les nouvelles adresses électroniques sont validées ; les URL doivent être HTTP(S), sans identifiant ni mot de passe. Le champ `city_search` est mis à jour avec la ville. Les index existants suffisent.

## Transactions et journal

Une opération de modification verrouille la ligne `ms_clubs`, vérifie l’UUID d’opération et la version attendue, applique les modifications, actualise la provenance des champs changés et insère une ligne `ms_club_changes`. Les données métier et le journal sont dans la même transaction. Une version suivante est consommée pour chaque opération acceptée, y compris si aucun champ ne diffère (`changed=false`). Le journal garde la version et les valeurs avant/après, ainsi que l’empreinte du contenu. Cela permet un reçu stable, y compris après un enregistrement ultérieur. Une répétition avec le même UUID, acteur, club et contenu normalisé renvoie le reçu d’origine. Une réutilisation différente ou une version périmée est refusée.

Les champs modifiés par l’administration générale sont enregistrés dans `ms_club_field_provenance` avec la source `national`, l’UID et l’UUID d’opération. Les modifications futures devront respecter ces provenances lors de nouveaux imports fédéraux.

Le fournisseur d’engagements futur a pour contrat `transactional: true`, `supports(disciplineCode)` et `check(conn, {clubId, disciplineId, disciplineCode})`. Il renvoie `complete` et une liste bornée à 20 références de compétitions bloquantes. La déclaration `transactional` ne sera utilisée qu’après vérification que **tous** ses parcours d’écriture prennent le même verrou `ms_clubs` avant de valider le rattachement et d’ajouter un engagement. Le contrôle utilise cette même connexion et cette même transaction SQL. Sans couverture exhaustive connue, la désactivation reste indisponible. Des engagements actifs (nageurs, équipes, officiels) sur une compétition future ou en cours bloquent la désactivation ; une compétition annulée ou terminée, un brouillon vide et un retrait effectif complet ne bloquent pas si aucun engagement actif ne subsiste.

## Coût et vérifications

La fiche privée utilise deux requêtes indexées : un club par sa clé primaire avec son éventuel numéro/rattachement fédéral, et le petit catalogue borné à 64 disciplines avec leurs liens pour ce club. Une écriture de coordonnées utilise cinq requêtes au maximum (verrou club, reçu, mise à jour version/champs, provenance groupée, journal), puis une relecture privée. L’écriture d’un lien utilise le même verrou, deux lectures bornées discipline/lien, un contrôle d’engagements par l’adaptateur seulement lors d’une désactivation, une modification du lien, une révision du club et un journal. Les connexions sont libérées et les lectures restent en transaction SQL de lecture seule.

Les tests Node couvrent les entrées, la fiche privée, le blocage NAP, la disponibilité des modules, l’absence ou l’incomplétude du contrôle et l’activation synthétique. Le helper `exerciseClubAdminFixture(pool, expectedIdentity)` exerce une base MySQL locale jetable avec contrôle d’identité explicite, provenance, idempotence, concurrence de versions, concurrence avec un engagement synthétique, réactivation et comparaison de la table native fictive. Aucune donnée distante n’est utilisée par ces tests.
