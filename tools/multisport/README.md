# LivePalmes Multisport — socle local R04/R05

<!-- description: Installation, limites, recette locale du socle TypeScript/Vue et des migrations additives MySQL 9.7.4. -->

**Version de réalisation 0.1.0 — proposition à revoir au jalon J1.** Référence NAP d5d0af1b50a6e4ac23b4c628459466a09e4f0662, état post-bascule du 1er janvier 2027. Source de cadrage [R04 v0.2](https://docs.google.com/spreadsheets/d/1Rm4bi3fICbVNMgcWHDfEG1IPiV7eGoMF07CwN257LFg/edit), [conception MySQL lot 1](https://docs.google.com/document/d/1ggQVRZgC4af_1omPb6p01oiPQ2Vz3IgJVcO4mhvDHf0/edit), [architecture](https://docs.google.com/document/d/1frSw5sYSfgxVXnH9XpfnE3n5j1978C4ejoSl-Fbm5xc/edit).

- [Registre physique 0.1](REGISTRE-PHYSIQUE.md)
- [Contrat clubs v1](CONTRAT-CLUBS-V1.md)
- `packages/contracts` : schémas Zod et types TypeScript inférés, identifiants, club/import/projection et opération.
- `packages/core` : fonctions pures communes, exemple de projection publique minimisée d'une fiche déjà autorisée pour publication.
- `apps/portal` : démonstration Vue autonome de l'annuaire multisport, consommation des deux paquets et du simulateur R03 sur données fictives.
- `migrations` : SQL versionné, catalogue et exécuteur limité à une fixture isolée.

## Reproductibilité

Depuis `tools/multisport`, sur Node 22.23.5 et npm 10.9.9 :

```powershell
npm ci --no-audit --no-fund
npm test
npm run dev -w @livepalmes/portal
```

Le build compile chaque paquet en ESM et CommonJS avec déclarations TypeScript (exports conditionnels) avant le contrôle strict vue-tsc et le bundle Vite. Les tests chargent les exports des deux formats via Node et la compilation Vite consomme les exports ESM. Les scripts sont locaux, les dépendances exactes et transitives verrouillées dans package-lock.json. Changer les contrats impose de reconstruire core puis le portail, et les vérifications couvrent les consommateurs dans cet espace npm. Le choix de Zod 4 est une proposition R05, testé à l'exécution pour les entrées JSON inconnues. L'API du portail, les adaptations Firebase Functions et la qualification avec le bureau restent à réaliser.

### Démonstration TEST de l'annuaire

Le portail prépare de façon déterministe les 3 507 clubs fictifs du simulateur R03, valide chaque fiche contre `ClubRecord`, et compile les fonctions pures R03 utilisées pour la pagination par curseur et la garde de mise en sommeil. Il présente des pages de 25 clubs, recherche par nom/sigle/ville/numéro fédéral et filtre par état et discipline. L'activation et la mise en sommeil modifient une copie en mémoire seulement. Le bouton de réinitialisation remet l'état initial. Deux scénarios préconfigurés permettent de vérifier directement le refus NAP pour un engagement à venir, la possibilité de mettre la PSP en sommeil indépendamment et le club PSP sans référence native NAP. La préparation attribue artificiellement l'état PSP actif à ces deux clubs pour la démonstration et ajoute un engagement NAP fictif au premier.

Le build Vite produit `apps/portal/dist/` avec `index.html`, les ressources relatives dans `assets/` et un JSON de fixtures statique distinct du code. Pour la future URL TEST dédiée, l'intégrateur doit servir le contenu intégral de ce répertoire depuis le chemin autonome choisi, avec accès final à `index.html` ou l'URL de répertoire avec slash. Aucun service Firebase, stockage persistant ni appel d'API dans la démonstration. La lecture du JSON est une lecture de ressource statique relative à l'artefact.

```powershell
npm test
npm run test:browser
```

Le test navigateur utilise Playwright Core et Edge/Chrome local (ou `LIVEPALMES_DEMO_BROWSER`). Il sert exclusivement le build sur un port aléatoire du loopback avec un chemin imbriqué, CSP restrictive et filtrage de toutes les requêtes. Il couvre ordinateur 1440 × 900 et mobile tactile 390 × 844 et 320 × 740, recherche, pagination, filtres, blocage, indépendance des disciplines, rechargement et absence de persistance. Les captures sont dans `.local/`, ignorées par Git. Ce test local qualifie l'artefact statique ; l'intégration TEST relève d'Infra.

Pour le test SQL sous Windows, placer la distribution officielle MySQL 9.7.4 Win64 dans `.local/mysql-9.7.4-winx64/` (avec `bin/mysqld.exe`). Lors de la réalisation, cette distribution a été obtenue depuis [MySQL CDN](https://cdn.mysql.com/Downloads/MySQL-9.7/mysql-9.7.4-winx64.zip). Elle reste ignorée par Git. Exécuter :

```powershell
npm run test:mysql
```

Le scénario lance son propre serveur avec `--no-defaults`, un répertoire neuf et un port libre sur 127.0.0.1. Il contrôle version, identité du serveur, port, chemin du répertoire des données et nom de base aléatoire `lp_ms_fixture_…` avant l'écriture du schéma. Les données sont fictives et le serveur arrêté à la fin. L'échec d'une DDL partiellement appliquée est identifié par le journal. Le scénario peut recréer une base vierge pour un nouveau passage. Le rollback destructif revient à la base de fixture contenant uniquement la table native fictive `clubs`.

## Intégration future

La racine historique NAP conserve son fonctionnement et ses URL. La zone pilote `tools/multisport/` correspond à une exclusion **déjà existante** de Firebase Hosting (`tools/**`). Elle contient les sources SQL, paquets et fichiers de tests sans modifier la configuration racine. Le répertoire généré `dist` est également dans cette zone.

Avant le déplacement vers l'arborescence cible apps/packages et avant intégration du build, Infra devra qualifier le répertoire public final, les exclusions Hosting, les fichiers de livraison Functions, les dépendances d'empreinte et la sélection automatique CI. La preuve actuelle est locale et démontre les formats de modules. Elle ne constitue pas une qualification du conditionnement ou des dépendances de publication Firebase. Il faudra également vérifier l'inventaire des noms réels des 88 tables dans la recette fédérale autorisée avant toute application.

## Tests

Les scripts intégrés couvrent les identifiants au-delà de Number.MAX_SAFE_INTEGER, dates, références distinctes, numéros fédéraux textuels, confidentialité des champs, états indépendants, opérations et validation runtime. SQL couvre la création R10, les contraintes, l'ajout optionnel des structures de prévisualisation R11/R12, les réexécutions, la dérive, les collisions, l'interruption, la protection des références et le retour arrière local. Les scénarios R11/R12 ne lancent ni import réel ni projection réelle.

Le test de lecture public actuel est unitaire. Le contrôle des droits à l'origine de la fiche, le choix des clubs publiables, les limites d'annuaire, le catalogue de rôles et l'adaptateur de production restent des dépendances du futur service. Les contrats et SQL proposés sont à revoir avant toute migration fédérale.

## Portail connecté à la RECETTE (poste local)

Le mode connecté est un second point d’entrée Vue, `apps/portal/live.html`, distinct de l’aperçu fictif. Il utilise un serveur Node local sur `127.0.0.1`, avec un client MySQL dont la cible est attestée par l’empreinte de qualification RECETTE. Aucun accès SQL direct depuis le navigateur, aucune donnée réelle dans les fichiers statiques. Le serveur lit l’enveloppe de configuration TEST sur stdin et exige `LP_MS_TEST_TARGET_DIGEST`, issu du contrôle d’identité autorisé. Il vérifie l’identité de la base, TLS, les migrations R10/R11 appliquées puis limite strictement les routes à deux GET. Les accès PROD sont exclus.

Depuis `tools/multisport`, reconstruire les contrats et le portail connecté :

```powershell
npm run build -w @livepalmes/contracts
npm run build:live -w @livepalmes/portal
```

Le résultat est placé dans `.local/portal-live-dist/`, hors dépôt et hors publication habituelle. Le service `apps/portal/live-server.mjs` consomme la configuration TEST uniquement en mémoire. Le lancement doit être effectué par la coordination avec la source d’accès TEST sécurisée et la preuve d’identité RECETTE existante. Ne pas transférer cette configuration au navigateur ou dans un fichier de build. Par défaut, le service est disponible uniquement à `http://127.0.0.1:8765/`.

Le catalogue lit dynamiquement les disciplines, leurs états de module et les effectifs par état opérationnel. L'annuaire affiche des pages de 25 fiches (une 26e pour la pagination) et les états de discipline, y compris les associations sans activation. La recherche par début de nom, sigle, ville ou numéro fédéral utilise les index existants. Un appel de page exécute une requête d'identité et au maximum une requête groupée des disciplines; le catalogue est partagé et actualisé toutes les 30 secondes (une agrégation des identités et une agrégation indexée des disciplines). Un filtre dont le catalogue retourne zéro club est répondu sans requête d'annuaire. Les deux opérations s'exécutent en transaction de lecture seule. La gestion locale permet de préparer des brouillons de création, de changement d'état de module et d'activation/mise en sommeil pour un club, sans écriture métier; le contrôle des engagements, l'autorisation et la journalisation persistante restent à implémenter avant mutation. Les états réels continuent d'être affichés indépendamment des brouillons.

Le test de lecture sur le référentiel RECETTE complet se lance pendant que le serveur local est actif : `node test/portal-live-browser.mjs`. Il vérifie pagination exhaustive, catalogue, recherches, filtres, brouillons sans persistance, refus HTTP des écritures et usage ordinateur/mobile. Les tests ordinaires `npm test` conservent le mode de démonstration isolé. Le portail connecté distant nécessite un service HTTPS TEST authentifié et un canal d’aperçu réservé, avec une sélection de publication et une preuve d’inventaire NAP compatibles. Le mode local ne publie aucune donnée ni interface Internet.

### Candidat de portail connecté Firebase TEST

Le second build connecté est réservé à l’hôte TEST et au chemin `/multisport-test/`. Il initialise Firebase Auth avec la configuration existante du projet TEST uniquement, conserve la session dans le navigateur, accepte les comptes existants et la vérification TOTP lorsqu’elle est demandée. Tous les appels au service d’annuaire portent un jeton Firebase. Le paquet de consultation `@livepalmes/multisport-server` exporte exclusivement `multisportReadTest`, qui refuse tout environnement hors `livepalmes-test`, vérifie le jeton et sa révocation, puis relit le profil actif `admin.full` avant l’ouverture du pool. Un administrateur national, régional ou club sans `admin.full` reçoit un refus. Le service ne crée aucun compte ni droit et n'accepte que les deux GET de consultation. Le compte d’exécution TEST existant est fixé explicitement. Le secret RECETTE existant, la preuve d’identité de la cible et la connexion TLS sont contrôlés, ainsi que l’état des migrations du référentiel. Dans ce build de consultation, les modifications de discipline restent en brouillon.

```powershell
npm run build -w @livepalmes/contracts
npm run build -w @livepalmes/multisport-server
npm run build:connected -w @livepalmes/portal
```

Les sorties ignorées par Git sont `.local/server-connected-dist/` (paquet serveur autonome `index.cjs`, package et lockfile) et `.local/portal-connected-dist/` (interface et ressources relatives). La publication nécessite un canal Hosting TEST réservé avec réécriture des deux routes de consultation, CSP limitée à cette page et au projet Firebase TEST, et le circuit Infrastructure qui démontre que seule la nouvelle fonction est ajoutée et que les 123 fonctions NAP conservent leurs révisions et leur reçu. Aucune publication vers PROD ni modification des permissions NAP n’est requise. Le test d’autorisation couvre le projet, les méthodes, les états, la révocation, le profil et l’absence de lecture SQL pour les demandes refusées.

## Administration Multisport TEST — disciplines et clubs

Le build d’administration utilise un paquet serveur distinct exportant uniquement `multisportAdminTest`, et un build Vue distinct. Les comptes existants doivent avoir `admin.full` actif dans Firebase TEST. L’API de gestion réserve les données privées et les mutations à ces comptes, maintient la vérification de révocation et exige une requête JSON depuis le site TEST permanent `livepalmes-test-multisport.web.app` pour les écritures. Les identifiants des acteurs proviennent du jeton Firebase.

- Le catalogue autorise la création et la modification du nom et du statut de module. Le code est immuable, aucune suppression. Les versions et le journal `ms_discipline_changes` garantissent les confirmations concurrentes et répétées.
- Les coordonnées et leur visibilité sont modifiables dans le référentiel commun, avec provenance, version et journal existants. L’identité fédérale reste protégée par le futur circuit national.
- Une discipline non NAP au statut pilote ou ouverte peut être activée. La mise en sommeil exige un adaptateur transactionnel exhaustif des engagements. Tant que cet adaptateur manque, le serveur refuse la mise en sommeil. La gestion du rattachement NAP reste dans le système historique pendant la transition.
- Les consultations de l’administration utilisent le catalogue sans cache inter-requête après une confirmation. Les API d’origine restent dans leur paquet de lecture seule.

```powershell
npm run build -w @livepalmes/contracts
npm run build:admin -w @livepalmes/multisport-server
npm run build:admin -w @livepalmes/portal
node test/portal-admin-browser.mjs
```

Les sorties sont `.local/server-admin-dist/` et `.local/portal-admin-dist/`. La migration additive 004 doit être précédée de la mise à jour ciblée du lecteur pour qu’il accepte l’ancien et le nouveau registre. La migration 003 de projection NAP reste hors périmètre de la RECETTE. La nouvelle API d’administration exige 004 au statut appliqué. Un déploiement nécessite le circuit Infrastructure avec preuve des services existants, qualification de la base TEST, contrôle des deux paquets et site Hosting réservé. Les tests Node et navigateur synthétiques ne contactent ni Firebase ni MySQL distants. La recette MySQL utilise une base jetable et des données fictives.

## Comptes et habilitations — première tranche

Le service existant `multisportAdminTest` reçoit les routes `access/me`, `access/options` et `access/accounts`. Un utilisateur actif Firebase peut consulter ses propres habilitations. Un administrateur général historique peut rechercher les comptes existants, consulter les droits NAP en lecture seule et attribuer ou retirer les rôles Multisport. Un même compte peut cumuler plusieurs régions, disciplines et clubs. Le droit club concerne toutes les disciplines actives de son club. Les mutations utilisent une version, un identifiant unique d’opération et un journal SQL atomique.

La migration 005 ajoute seulement le journal `ms_access_audit_events`. Les six tables de droits créées par 001 restent la source du nouveau module. Le plan de référence régionale prévoit 15 régions et 30 références aux codes sources historiques, sans rattachement automatique des clubs ni des comptes. Les nouvelles habilitations MySQL sont destinées aux futurs modules Multisport. La reprise des anciens droits, les invitations, les demandes d’accès et les délégations régionales/nationales relèvent des étapes suivantes. Voir [contrat des habilitations](CONTRAT-ADMIN-HABILITATIONS.md) et [proposition de reprise](CONTRAT-REPRISE-HABILITATIONS.md).

```powershell
npm test
npm run test:mysql
npm run build:admin -w @livepalmes/multisport-server
npm run build:admin -w @livepalmes/portal
node test/portal-access-browser.mjs
```

La publication de cette tranche nécessite la mise à jour des deux services existants vers un lecteur compatible 004/005, puis le passage de 005 sur la base RECETTE identifiée et enfin la publication du site permanent TEST. Le contrôle navigateur utilise exclusivement des identités et des opérations fictives.

## Accès clubs et administrateurs par région — vague 4 TEST

Le nouvel espace présente les administrateurs régionaux par discipline et région, les demandes d’accès et invitations. Le routage isole les disciplines, les rôles NAP historiques restent lisibles sans attribution implicite, et les décisions approuvées créent une habilitation commune de club. Les invitations sont liées à une adresse vérifiée, valables sept jours et traçables. Les courriels de notification sont préparés sans envoi automatique dans le pilote. Voir [le contrat des accès clubs](CONTRAT-ACCES-CLUBS-MULTISPORT.md).

```powershell
npm test
npm run test:mysql
npm run build:admin -w @livepalmes/multisport-server
npm run build:admin -w @livepalmes/portal
node test/portal-workflows-browser.mjs
```

La migration 006 ajoute trois tables. Le circuit TEST actualise les lecteurs compatibles avant la DDL puis le site dédié, sans changer les fonctions NAP ni les droits historiques. Les essais utilisent exclusivement les fixtures de la recette locale.
