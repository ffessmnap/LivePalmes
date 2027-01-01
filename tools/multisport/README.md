# LivePalmes Multisport — socle local R04/R05

<!-- description: Installation, limites, recette locale du socle TypeScript/Vue et des migrations additives MySQL 9.7.4. -->

**Version de réalisation 0.1.0 — proposition à revoir au jalon J1.** Référence NAP d5d0af1b50a6e4ac23b4c628459466a09e4f0662, état post-bascule du 1er janvier 2027. Source de cadrage [R04 v0.2](https://docs.google.com/spreadsheets/d/1Rm4bi3fICbVNMgcWHDfEG1IPiV7eGoMF07CwN257LFg/edit), [conception MySQL lot 1](https://docs.google.com/document/d/1ggQVRZgC4af_1omPb6p01oiPQ2Vz3IgJVcO4mhvDHf0/edit), [architecture](https://docs.google.com/document/d/1frSw5sYSfgxVXnH9XpfnE3n5j1978C4ejoSl-Fbm5xc/edit).

- [Registre physique 0.1](REGISTRE-PHYSIQUE.md)
- [Contrat clubs v1](CONTRAT-CLUBS-V1.md)
- `packages/contracts` : schémas Zod et types TypeScript inférés, identifiants, club/import/projection et opération.
- `packages/core` : fonctions pures communes, exemple de projection publique minimisée d'une fiche déjà autorisée pour publication.
- `apps/portal` : preuve Vue minimale autonome, consommation des deux paquets, données fictives.
- `migrations` : SQL versionné, catalogue et exécuteur limité à une fixture isolée.

## Reproductibilité

Depuis `tools/multisport`, sur Node 22.23.5 et npm 10.9.9 :

```powershell
npm ci --no-audit --no-fund
npm test
npm run dev -w @livepalmes/portal
```

Le build compile chaque paquet en ESM et CommonJS avec déclarations TypeScript (exports conditionnels) avant le contrôle strict vue-tsc et le bundle Vite. Les tests chargent les exports des deux formats via Node et la compilation Vite consomme les exports ESM. Les scripts sont locaux, les dépendances exactes et transitives verrouillées dans package-lock.json. Changer les contrats impose de reconstruire core puis le portail, et les vérifications couvrent les consommateurs dans cet espace npm. Le choix de Zod 4 est une proposition R05, testé à l'exécution pour les entrées JSON inconnues. L'API du portail, les adaptations Firebase Functions et la qualification avec le bureau restent à réaliser.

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
