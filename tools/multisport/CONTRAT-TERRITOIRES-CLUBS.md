<!-- description: Qualification territoriale fédérale, plans TEST rejouables et correction manuelle des régions des clubs. -->

# Territoires des clubs — Vague 6

## Résultat de la qualification

Le relevé SQL TEST indépendant contient 1 965 clubs, tous avec `territory_id` nul au moment du contrôle. 606 ont une correspondance régionale NAP déjà vérifiée et utilisée comme route de secours. Les 1 359 autres ont été étudiés à partir des sources fédérales et de la géographie officielle. Aucun rattachement, compte, rôle ni base n’a été modifié.

| Niveau | Clubs | Décision proposée |
| --- | ---: | --- |
| Référence NAP déjà confirmée | 606 | Conserver le fonctionnement et la référence native |
| Concordance indépendante stricte | 1 242 | Import territorial TEST après revue et accord distinct |
| Numéro fédéral et département cohérents, géolocalisation manquante ou inexploitable | 30 | Tranche de revue séparée, import étendu facultatif |
| Comités fédéraux hors catalogue actuel | 17 | Proposition séparée, aucune insertion ni route automatique |
| Revue administrative | 39 | Examiner la preuve, garder le relais existant |
| Sans numéro fédéral confirmé exploitable | 28 | Conserver en attente, aucune inférence par nom/sigle seul |
| Club étranger identifié | 3 | Conserver le relais national/général |
| **Total** | **1 965** | |

Le plan strict porte la couverture effective à **1 848 clubs**, et le plan étendu facultatif à **1 878 clubs**. Les 606 clubs NAP confirmés ne sont pas inclus parmi les lignes à écrire.

La revue de 39 cas comprend 24 divergences entre affiliation régionale du numéro et géographie de l’annuaire (activité et siège peuvent différer), 8 formats/suffixes spéciaux dont F (section Club France potentiellement sans rattachement régional administratif), 5 codes fédéraux hors des 17 comités, 1 code départemental incohérent et 1 comité départemental NAP CD62 dont la région de routage doit être validée.

## Sources et preuve

- La liste des clubs électeurs du 19 novembre 2026 définit le numéro exact et l’identité de chaque club associatif. Le rapprochement initial de janvier et le relevé TEST confirment les liens centraux. L’AG ne publie pas la région sur chaque ligne.
- L’[état fédéral des affiliations au 31 août 2026](https://ffessm.fr/uploads/media/docs/0001/16/853a8fde9a394facb79df922ae8d696ee1a0cfa3.pdf) publie les codes des 17 comités. Le [support du comité départemental 93](https://codep93.fr/uploads/file_manager/qcdQxxi9IOOZWpRbr35QglbMXg70oyBtDvkxL6Qj9WQ/Support_GPN4/2023%20%20-%202024%20_%20R%C3%A8glementation%20GP-N4.pdf#page=57) explicite la construction des numéros. Le code départemental est vérifié contre le [découpage administratif](https://geo.api.gouv.fr/decoupage-administratif/departements), avec exceptions historiques explicitement traitées (Corse 20, outre-mer 0101/0102 et 01). Aucun code est attribué au seul préfixe non vérifié.
- Chaque club strict correspond également par numéro exact à l’[annuaire fédéral public](https://rechercheclub.ffessm.fr/). La projection géographique conservée localement ne contient pas les noms, coordonnées de contact, adresses ni réponses brutes du serveur. Les points sont croisés avec les [contours administratifs officiels 2026](https://www.data.gouv.fr/datasets/contours-administratifs) et la [carte des comités FFESSM](https://ffessm.fr/la-ffessm/carte-comites-regionaux). Une divergence ou un identifiant ambigu bloque la proposition stricte.
- Le [Club France National](https://ffessm.fr/adherer-a-la-ffessm/rattacher-une-section-au-club-france-national) indique que certaines sections ne sont rattachées administrativement à aucun comité régional. Les suffixes et formats particuliers sont donc isolés. Aucune structure commerciale n’est ajoutée.

## Deux comités fédéraux séparés

| Comité officiel | Code affiliation FFESSM 2026 | Code géographique | Code natif club NAP historique | Proposition de code central | Clubs à examiner |
| --- | --- | --- | --- | --- | ---: |
| Nouvelle-Calédonie | 10 | 988 | 12 / portail extra `nap-12` | `FFESSM-NC` | 13 |
| Polynésie française | 11 | 987 | 14 / portail extra `nap-14` | `FFESSM-PF` | 4 |

Ces territoires sont présents dans la carte fédérale officielle, mais absents des 15 régions actuelles du socle. Sur les 17 clubs, 15 présentent une concordance géographique, 1 un numéro fédéral cohérent sans géolocalisation exploitable, 1 une référence native NAP historique extra. Aucun nouveau code `NAP_PORTAL` n’est proposé. En particulier, `NAP_PORTAL/12` est la Corse. La création, le pays au sens du référentiel commun, les éventuelles références `NAP_NATIVE` et le routage sportif NAP/PSP de ces comités nécessitent une validation distincte. Aucune éligibilité de rôle n’est déduite.

## Reproduction du plan local

Depuis la racine du dépôt, un dossier de préparation hors Git est obligatoire. Le dossier `../vague6-territoires-preparation` contient le relevé TEST autorisé, les preuves sources et les résultats de cette qualification. Les deux commandes suivantes ne consultent aucune base :

```powershell
python tools/multisport/collect-club-territory-sources.py <nouveau-dossier-local>
node tools/multisport/prepare-club-territory-import.mjs ../vague6-territoires-preparation
```

La collecte publique est optionnelle depuis les preuves figées. Elle refuse de remplacer les fichiers existants. Pour reproduire la qualification actuelle, conserver le relevé `test-identity-snapshot.json`, les projections publiques, les contours 2026, le PDF officiel, et les deux dossiers frères historiques `rapprochement-clubs-2026` et `source-clubs-ffessm-2026`. Les empreintes SHA-256 sont conservées dans `territory-aggregate-v6.json` et dans le manifeste de qualification.

Les sorties `territory-qualification-v6.json`, `territory-plan-strict-v6.json`, `territory-plan-extended-v6.json` et `territory-aggregate-v6.json` restent hors du dépôt. Les plans détaillés contiennent des identifiants internes de club et références publiques, sans fiche nominative ni contact personnel.

Le planificateur pur `apps/server/club-territory-import-plan.mjs` compare une qualification figée à un instantané TEST en lecture seule. La qualification possède une empreinte et chaque écriture projetée comporte le club exact, l’identifiant régional et sa version, la version de fiche initiale, une empreinte d’identité (nom, numéro, sigle, pays, statut et source NAP), un identifiant d’opération stable et son empreinte de preuve. Le plan strict est prêt avec 1 242 additions, le plan étendu avec 1 272, zéro conflit initial. Une réapplication simulée de chacun donne zéro addition. Une version modifiée sans la région attendue bloque toutes les additions du lot.

Une éventuelle exécution réelle devra requalifier le projet et relire le snapshot, conserver une sauvegarde et l’empreinte approuvée, verrouiller les lignes club, vérifier les versions, effectuer uniquement les `territory_id` retenus et leur journal/provenance dans une transaction cohérente, puis contrôler les données sportives NAP et les tables d’habilitation. Aucun fichier ne réalise une telle exécution. Le plan d’import n’accorde aucune capacité et n’altère ni les demandes d’accès déjà enregistrées ni les habilitations existantes.

## Correction manuelle : contrat de branchement TEST

Module `apps/server/club-territory-admin.mjs`, fabriqué par `createClubTerritoryAdminService(pool)` et recevant un acteur serveur `{uid,profile}` authentifié auprès de Firebase TEST. L’autorité est vérifiée dans la transaction : `admin.full` hérité actif ou habilitation Multisport effective avec `ms.reference.validate` au périmètre général (rôle `general` ou `reference-validator`). Un national ordinaire, régional ou club reste hors de ce périmètre. Une fiche Firebase inactive ou un compte Multisport suspendu sont refusés. Les rôles Multisport explicites n’exigent pas de créer une fiche NAP.

| Route | Contrat |
| --- | --- |
| `GET /api/multisport/admin/club-territories/:id` | `detail(id,actor)`, réponse `ClubTerritoryDetail` comprenant territoire central, secours NAP, région effective, possibilité d’effacement, version et choix régionaux actifs. |
| `POST /api/multisport/admin/club-territories/:id` | `mutate(id,body,actor)`, entrée `ClubTerritoryCorrection` (UUID, version, région ou null, motif, preuve), réponse `ClubTerritoryReceipt`. |

Les schémas TypeScript/Zod sont définis dans `packages/contracts/src/club-territory.ts`, à exporter depuis l’index commun lors de l’intégration. Le service utilise le verrou de fiche `ms_clubs FOR UPDATE`, contrôle la version et l’existence du territoire actif, journalise la correction et enregistre la provenance. Un effacement est refusé si une référence régionale NAP continuerait à fournir un routage de secours (l’interface expose clairement cette situation). Un club archivé et une incohérence entre le pays du club et celui du territoire sont refusés en correction. Aucun champ natif NAP ni relation de discipline n’est modifié. Une nouvelle demande d’accès utilise alors la région effective, les dossiers déjà créés gardent leur contexte historique.

Six tests ciblés couvrent le plan, la cohérence des preuves, le rejeu, la dérive, les autorisations, les contrôles d’entrée, le verrou transactionnel et le secours NAP. Le runner MySQL local 9.7.4 vérifie le journal, les preuves, la concurrence et l’invariance des clubs natifs dans une base de fixture indépendante. Aucun déploiement ni accès à la production.
