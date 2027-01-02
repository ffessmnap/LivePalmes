# R04 — registre physique du premier périmètre, version 0.1

<!-- description: Correspondance des objets du registre logique R04 v0.2 avec les tables MySQL locales, dépendances, contraintes et objets différés. -->

Les DDL du [catalogue](migrations/catalog.mjs) sont le dictionnaire physique des champs, types et nullabilités. Le registre ci-dessous établit leur périmètre et leur ordre. Tous les noms de nouvelles tables sont préfixés `ms_`, y compris la projection NAP rattachée au socle et le journal technique. Les tables NAP existantes, notamment `clubs`, n'ont aucun FK ajouté ni renommage. Ce choix de préfixe reste à qualifier contre le catalogue exhaustif des tables fédérales lors de la reprise R10.

## 001-r10 — création initiale, 14 tables

Ordre des créations dans [001-r10.up.sql](migrations/001-r10.up.sql). Propriétaire Socle pour toutes ces tables. Infra est responsable de l'exécution dans un environnement commun après accord.

| Logique R04 v0.2 | Physique | PK / unicités supplémentaires | FK / invariants |
|---|---|---|---|
| disciplines | ms_disciplines | id / code | État préparation, pilote, ouverte, suspendue, aucun code modifiable par un sport. |
| territories | ms_territories | id / code | parent_id, routing_region_id vers la même table, suppression restrictive. |
| territory_source_ids | ms_territory_source_ids | id / système + code | territory_id, code de routage exact, provenance et vérification. |
| seasons | ms_seasons | id / start_year, label, marqueur courant nullable | Dates civiles 1er septembre au 31 août suivant, au plus une saison courante. |
| clubs | ms_clubs | id | territory_id nullable ; structure, affiliation, identité, coordonnées, visibilité et révision. |
| club_federal_registrations | ms_club_federal_registrations | id / fédération + numéro normalisé ; club_id + fédération | club_id ; référence courante confirmée et non nulle, numéro brut préservé. |
| club_source_ids | ms_club_source_ids | id / système + entité + ID source ; club_id + id ; clé composite étendue | club_id ; FK de projection préparée, références natives/historiques confirmées. |
| accounts | ms_accounts | firebase_uid | UID exact, identité authentifiée Firebase inchangée ; état et version applicatifs proposés. |
| capabilities | ms_capabilities | code | portée d'action minimale, aucun droit initial attribué. |
| role_profiles | ms_role_profiles | code | discipline_id nullable. |
| role_profile_versions | ms_role_profile_versions | role_code + version | rôle parent, révision et approbation. |
| role_capabilities | ms_role_capabilities | role_code + role_version + capability_code | version de rôle et capability. |
| access_grants | ms_access_grants | id / account_uid + role_code + scope_key calculée | UID, version de rôle, club, discipline, territoire ; combinaison de scope vérifiée sans NULL ambigu, état et dates. |
| sync_operations | ms_sync_operations | UUID operation_id / type d'entité + type d'ID + référence + version + cible + nature | Référence polymorphe validée par contrat et CHECK, JSON immuable par opération sous la responsabilité du futur service, hash et reçu. Reprise via index d'état/disponibilité. |

Le journal local `ms_schema_migrations` est technique, hors objets métier R04 : PK identifiant de migration, hash des deux sens, état d'application et hash de la structure. Aucun club, territoire, compte, rôle, discipline ou saison de référence n'est préchargé par le SQL.

## 002-r11-preview — propositions SQL pour le lot clubs ultérieur

Ces huit tables sont présentes uniquement dans la prévisualisation locale optionnelle (SQL [002-r11-preview.up.sql](migrations/002-r11-preview.up.sql)). Elles dépendent de 001 et servent à valider les formes et relations. Activation métier R11 distincte.

| Logique | Physique | PK / unicités | Dépendances et contraintes |
|---|---|---|---|
| club_disciplines | ms_club_disciplines | club_id + discipline_id | clubs, disciplines ; pratique fédérale indépendante de l'état opérationnel LivePalmes. |
| club_discipline_contacts | ms_club_discipline_contacts | id | FK composite club_disciplines, privé. |
| club_links | ms_club_links | id / prédécesseur + successeur + relation | clubs deux fois ; interdit auto-lien, absence de cycles à contrôler en transaction. |
| club_field_provenance | ms_club_field_provenance | club_id + field_code | clubs ; origine, version du champ et date. |
| federal_import_batches | ms_federal_import_batches | id / système + hash SHA256 + format | Source privée, preuve, statut et date. |
| federal_import_rows | ms_federal_import_rows | id / batch_id + source_row_number ; operation_id UQ si renseigné | Lot parent, club proposé nullable, révision obligatoire pour matched ; staging_group_key indexée pour rapprocher les lignes d'une même proposition. `source_row_number` évite le mot réservé SQL ROW_NUMBER. |
| club_change_requests | ms_club_change_requests | id | clubs, ligne d'import nullable ; proposition, décision, état et version. |
| club_changes | ms_club_changes | id / operation_id ; club_id + resulting_version | clubs ; journal de changements agrégés, JSON avant/après, acteur. |

Propriétaire Socle pour schéma et versionnement, Clubs/Historique pour les cas, import et provenance. Les valeurs d'état de revue, de décision, d'action et de relation restent à affiner avec R03/R11. Le registre ne déclenche aucun import.

## 003-r12-preview — proposition de projection

| Logique | Physique | PK / unicités | Dépendances |
|---|---|---|---|
| nap_club_projection | ms_nap_club_projection | club_id / native_reference_id nullable | clubs et référence native du même club, unique ; FK composite vérifie le système NAP et l'entité clubs ; état, dernière révision/empreinte confirmées, diagnostic. |

Schéma sous responsabilité Socle, raccordement sous responsabilité NAP, accord de transfert par famille requis. Cette table de métadonnées n'écrit pas dans `clubs`, n'autorise aucun engagement et n'est pas créée dans 001. La requête native et la conversion contrôlée de num_club relèvent de l'adaptateur R12. Le référentiel NAP actuel demeure maître des champs NAP jusqu'à transfert validé.
L'ordre constaté sur TEST est `001 + 002 + 004 + 005 + 006 + 007` ; `003` n'y a pas été appliquée. La préparation R12 autorise dans les lecteurs TEST uniquement cet ensemble complet plus `003`, avec tous les autres reçus au statut `applied`. Une lecture qui ne dépend pas de la projection peut continuer pendant l'état `applying` de `003`. Un consommateur qui exige la projection doit vérifier `clubProjection: true` et refuser tant que `003` n'est pas appliquée.

La répétition locale `applyDeferredClubProjectionLocal` vérifie les empreintes des six migrations existantes, applique le DDL `003` inchangé après `007`, vérifie l'absence de mutation native et la réexécution vide sur une base fictive qualifiée. La préparation ne raccorde aucun écrivain, n'active aucune projection et ne lance aucune DDL sur TEST. Avant la création distante de la table vide, les deux services TEST compatibles doivent être publiés et attestés par Infra. Le transfert d'autorité, la population de la projection et la mise en service des adaptateurs suivent leurs recettes et accords propres.

## 004-r13-discipline-admin — journal du catalogue

[DDL additive](migrations/004-r13-discipline-admin.up.sql) : une table `ms_discipline_changes`, avec UUID d’opération unique, discipline, acteur, empreinte de commande, action, indicateur de changement, données avant/après et date. La table de catalogue existante reste inchangée. Le journal et la modification de la discipline partagent la transaction. La création du journal en RECETTE est précédée d’une version du lecteur compatible avec 001+002 et 001+002+004. La projection 003 reste différée. Le script inverse est réservé aux fixtures locales.

## Conventions physiques communes

- MySQL 9.7.4, InnoDB, `utf8mb4_0900_ai_ci` par défaut, exact `utf8mb4_0900_bin` pour codes/références/UID/états. Distinguer recherche par collation et identifiant exact. Longueurs VARCHAR du lot 1 conservées, limites d'import réelles à qualifier sans troncature. Pas de numéro officiel numérique.
- PK centrale BIGINT UNSIGNED AUTO_INCREMENT en base, sérialisée en chaîne décimale positive canonique. Révisions au même format. UUID canonique minuscule CHAR(36) pour opérations ; références d'entité polymorphes explicites. Le futur mapping UUID provisoire/central du bureau est distinct et différé.
- DATE pour les dates civiles, DATETIME(3) UTC pour les instants ; session SQL UTC et mode strict obligatoires dans le futur service. Le libellé et l'état de la saison courante sont validés par le socle selon l'horloge Europe/Paris. Pas de date historique extrapolée.
- FK restrictives. Les contraintes de fusion sans cycle, hiérarchie/routage, rôle/capacité/discipline, décision de publication, version optimiste et vérité d'une source restent à vérifier par service. Les versions et updated_at sont modifiés explicitement par les écritures métiers ; aucun trigger implicite.
- Le scope de droit courant est déterministe depuis les FK ; droit club commun sans discipline, national avec discipline, régional avec discipline et territoire, général sans FK de portée. Les profils et versions sont des objets vides. Les états proposés sont à revoir avec R16 ; aucun droit dérivé d'un numéro natif ni d'une fiche contact.
- Les données de provenance sensibles et les payloads JSON sont privés. Les clés de recherche sont sur préfixes des champs normalisés, territoire + état + ID et références exactes. Budget envisagé R11 : 25 fiches par curseur, une lecture indexée par filtre plus une lecture groupée des inscriptions/numéros (maximum 25 IDs ; catalogue limité) ; pas de N+1. Index et plans réels à mesurer sur le volume fédéral avant activation.

## Migrations ultérieures et contrôles

Restent différés selon R04 v0.2 : personnes, références et liens historiques, licences et saisons d'appartenance, fonctions, qualifications, droits complets (liens compte-personne, audit, demandes, invitations, migrations, révisions de claim), compétition, dossiers, séries, résultats, Direct, GED, publications, protection des données et reprises historiques. Les dates, clés et FK vers ces objets seront introduites à leur lot. Le pointeur de profil de rôle courant, les capacités complètes et les scopes compétition nécessitent la validation R16.

L'exécuteur local ordonne les migrations, refuse une collision préexistante, contrôle le SHA256, le statut du journal et le DDL effectivement enregistré, et sérialise par verrou de connexion. Sur interruption il bloque toute réapplication automatique. Les DDL MySQL ne sont pas une transaction multi-instruction. Chaque migration dispose donc d'un fichier inverse testé dans une fixture jetable. Pour une base future contenant des données, Infra devra préparer sauvegarde, restauration testée, contrôle des consommateurs et plan de réparation en avant ; les fichiers down destructifs sont réservés ici au local.

## 005-r15-access-admin — journal des habilitations

[DDL additive](migrations/005-r15-access-admin.up.sql) : une table `ms_access_audit_events`, avec UUID d’opération, acteur et compte cible, habilitation, action, hash de commande, portée, valeurs avant/après, version du compte et date. Les FK protègent la cible, le droit, le club, la discipline et le territoire. Attribution/retrait et journal partagent une transaction. Les six tables de droits de 001 sont réutilisées. Le catalogue des cinq profils fixes est initialisé transactionnellement lors d’une première attribution autorisée. Aucune reprise de comptes ou d’habilitations n’est intégrée à la DDL. Les mises à jour des lecteurs sont compatibles avec 004 et 005, seules les routes des habilitations exigent 005 appliquée. [Contrat de première tranche](CONTRAT-ADMIN-HABILITATIONS.md).

## 006-r15-access-workflows — demandes, invitations et notifications

[DDL additive](migrations/006-r15-access-workflows.up.sql) : `ms_access_cases` (dossiers, portée, état, version, empreinte du lien, droit résultant), `ms_access_case_events` (opérations idempotentes, acteur et version) et `ms_access_case_notifications` (destinataire, contenu préparé et état). Les relations club, discipline, territoire et habilitation sont protégées par FK. Les doubles demandes ouvertes et doubles invitations en attente sont interdites par des clés générées uniques. Le secret d’invitation n’est pas stocké dans la base. Les décisions et habilitations sont atomiques. Aucun rattachement ou droit existant n’est modifié par la migration. Les routes 006 et la qualification de l’annuaire sont détaillées dans [le contrat des accès clubs](CONTRAT-ACCES-CLUBS-MULTISPORT.md).

## 007-r16-people — référentiel des personnes, licences et effectifs

[DDL additive](migrations/007-r16-people.up.sql) de douze tables (identités et redirections, licence fédérale et contrôles courants, rattachements et historique, fonctions, correction et journal). La clé d'unicité sportive comprend la personne, la discipline et la saison, même si la fiche est inactive. Le club de licence et le club sportif sont indépendants. Le service reste préparatoire et sans route distante. Voir [le contrat et le plan de reprise NAP](CONTRAT-PERSONNES-MULTISPORT.md) pour les invariants, les limites d'autorité, le budget et la continuité des références.