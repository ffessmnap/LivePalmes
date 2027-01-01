# R03 — Préparation locale du référentiel fédéral des clubs

<!-- description: Qualification de la source, mapping provisoire, simulateur d'import des clubs R03, résultats des essais fictifs et raccordements requis aux lots R04/R11/R12. -->

État au 1er janvier 2027, première vague Multisport. Base Git de départ `d5d0af1b50a6e4ac23b4c628459466a09e4f0662` (fusion Infra #1358), branche locale `codex/multisport-clubs-r03`, worktree dédié. Ce lot prépare l'import et les contrôles avec des données exclusivement fictives en mémoire. Le transfert NAP achevé vers les bases fédérales est la référence de départ.

## 1. Recherche de l'extraction

Le dossier de cadrage R03 révisé indique qu'Antoine a signalé l'existence d'une extraction fédérale mais que les recherches précédentes n'avaient pas permis de l'identifier avec certitude. Vérifications complémentaires en lecture seule effectuées pendant cette vague :

| Emplacement | Résultat |
| --- | --- |
| Téléchargements, Documents et dépôt principal autorisés | Exports de contrôles de licences, engagements de Dijon, archives et outils historiques NAP. Aucun fichier fédéral exhaustif identifié. |
| Google Drive du compte CNNP FFESSM | Recherche par noms contenant clubs, structures et annuaire. 74 métadonnées retournées, dont des dossiers de cadrage, des questionnaires et des inscriptions. |
| Feuille candidate « Fourniture Clubs SCA » | Google Sheets créé et modifié le 26 octobre 2026. Un onglet, première cellule « FOURNITURES ». Source de fournitures présumée, aucune preuve d'un annuaire exhaustif. |
| Messagerie du compte NAP FFESSM | Deux recherches ciblées sur des expressions de liste/extraction puis les noms de pièces jointes de type clubs/structures. La recherche d'expressions a rendu 45 messages avec une suite possible, et celle des pièces jointes un message de fichiers d'engagements de Dijon. Aucun export fédéral complet identifié dans ces résultats. |

Références : [dossier R03](https://docs.google.com/document/d/1TZ7xILmnYIPOS7Z94vEezJW3I-IJK5jS3AMX4VcIuyI/edit), [architecture](https://docs.google.com/document/d/1frSw5sYSfgxVXnH9XpfnE3n5j1978C4ejoSl-Fbm5xc/edit), [registre R04 v0.2](https://docs.google.com/spreadsheets/d/1Rm4bi3fICbVNMgcWHDfEG1IPiV7eGoMF07CwN257LFg/edit), [feuille candidate](https://docs.google.com/spreadsheets/d/15uiwAuR7fyESQ4UXoUTpBJV9-tY77HKpKJgDD6K5Xnc/edit).

**Extraction fédérale exhaustive non retrouvée.** Son nom, sa date métier, le nombre effectif de clubs et de lignes, sa structure, la convention des numéros, ses statuts et sa couverture restent à obtenir ou confirmer. Les dates de fichiers trouvés ne renseignent pas la date de cette extraction. Le chiffre de 646 clubs/références du bilan NAP du 28 décembre est un relevé historique du périmètre NAP, pas un compteur des clubs de la FFESSM.

### Éléments à obtenir du SI fédéral ou d'Antoine

- L'export original complet, sous forme de CSV UTF-8 ou tableur, avec système émetteur, date de situation, périmètre de toutes les structures (associations, SCA et autres types fédéraux éventuels), nombre total annoncé de lignes et d'identités, critères d'inclusion, modalités de mise à jour et provenance.
- Les noms et types d'en-têtes réels, la définition et le format du numéro fédéral, l'usage des zéros initiaux, le sens des statuts, le dictionnaire des codes de territoires, disciplines et pays, et la granularité par club ou par club-discipline.
- Le régime autorisé d'utilisation, de conservation et de publication des coordonnées communes. Les coordonnées nominatives (présidence, personnes de contact, etc.) sont exclues de ce mapping préparatoire.
- À l'échéance R11/R12 et sur périmètre autorisé, un relevé NAP cohérent à date contenant ses références natives, données d'identité, preuves de numéro, territoire, empreintes, états métiers préalablement qualifiés et provenance/visibilité des champs pertinents.

L'empreinte SHA-256 du fichier original, le format versionné et le relevé de couverture sont établis par l'adaptateur réel avant la préparation. Les formules, les nombres Excel, les nombres affichés avec des zéros par un format de cellule et les changements de type sont examinés sur les valeurs sources. Il faut une preuve indépendante pour corriger une perte de format.

## 2. Mapping proposé vers le modèle du Socle

Les en-têtes fédéraux ci-dessous désignent les champs attendus. Les noms physiques des tables, leurs types et le format exact du contrat sont sous responsabilité R04.

| Champ fédéral attendu | Source NAP de comparaison | Destination / règle |
| --- | --- | --- |
| Numéro fédéral et organisme | `federal_club` | `club_federal_registrations` (FFESSM, numéro brut et normalisé), chaîne de texte. Éliminer seulement les espaces de bord, validation du format confirmé. Un nombre, numéro absent, tronqué ou en conflit fait l'objet d'une revue. Unicité de l'identité fédérale confirmée. |
| Nom officiel, sigle | `nom_club`, `abre_club` | `clubs`, conserver les valeurs d'origine et produire des clés de recherche normalisées. Identité officielle protégée. |
| Région, comité, code territoire, pays | `comite_club` | `territories` et `territory_source_ids`, correspondances explicites par système et code. Routage à partir de la région confirmée. |
| État de la structure et affiliation | `actif_club` (état natif à qualifier) | `clubs.structure_status` et `affiliation_status` indépendants. L'absence de ligne dans un export ultérieur est signalée et ne ferme aucune fiche. |
| Ville, logo | `ville`, `logo` | Identité communément publiable selon D55. Préserver la provenance des modifications du club. Logo non importé dans la simulation, champ et origine à qualifier dans R11. |
| Adresse, code postal, courriel général, téléphone, site | `postalcode`, `email`, `tel`, `web` | Coordonnées communes. Contrôle de type/longueur sans troncature. Préserver les valeurs et choix de publication club/national et les coordonnées NAP déjà publiées. Visibilité privée par défaut pour les nouvelles coordonnées, dont le code postal dans la proposition de conception. |
| Disciplines déclarées, éventuellement Oui/Non/Inconnu | État NAP fourni par R12 si qualifié | `club_disciplines.federal_practice` et `operational_status` indépendants. L'import n'active pas une discipline. La pratique fédérale omise ne modifie pas une pratique déjà enregistrée. |
| Source de donnée, date, ligne/clé | `num_club`, empreinte de la fiche native | `federal_import_batches`, `federal_import_rows`, provenance, version attendue. `club_source_ids` contient la référence explicite `NAP / clubs / num_club`. |
| Attributs propres à NAP et liens d'historique | `hc_club`, coordonnées GPS, ENF, CNNP, date d'intégration, références historiques | Conservés dans leur périmètre natif. Fusion, succession et renumérotation requièrent preuve et revue. Aucun changement de références pendant la simulation. |

Les champs fédéraux de statut et de pratique utilisent des valeurs traduites par un adaptateur à partir de codes SI confirmés. Le simulateur demande des codes déjà traduits et un format de numéro configuré pour le lot. Il utilise huit chiffres uniquement dans les fixtures. Les structures et contacts existants peuvent être enrichis par des valeurs de provenance fédérale, dans les limites du champ qualifié. Les changements d'identité protégée, d'affiliation ou de statut commun existant passent par la revue nationale. La ville commune ou native existante est prioritaire. La simulation préserve aussi une coordonnée publique existante si l'extraction apporte une valeur différente.

### Rapprochement

- Une proposition certaine exige un numéro fédéral unique, preuve de numéro NAP, nom normalisé concordant et territoire explicitement rapproché. Le sigle et le nom fournissent des indices de revue, la correspondance par numéro reste impérative.
- Une ligne fédérale sans équivalent NAP fiable et sans indice de conflit forme une proposition de nouvelle fiche commune. Deux numéros confirmés distincts et un sigle commun n'entraînent aucune fusion. Un même nom et territoire avec un numéro différent signale une possible correction du numéro.
- Les lignes d'une même fiche sont regroupées seulement avec un format source club-discipline confirmé, disciplines distinctes et identité/coordonnées compatibles. Un doublon contradictoire, une répétition de discipline ou une ligne invalide dans le groupe bloque la proposition de ce groupe.
- Si un numéro NAP est doublonné ou incertain, un territoire diverge ou des références communes sont déjà liées ailleurs, la revue est obligatoire. Une référence NAP historique/étrangère ou un club absent du nouvel export reste accessible au titre de sa source et de ses historiques. La création éventuelle de fiches communes historiques sans numéro confirmé relève d'un plan de reprise explicite R11/R12.
- Les identifiants communs et versions utilisent les chaînes décimales BIGINT UNSIGNED positives convenues avec R04. Le natif `num_club` demeure une chaîne distincte dans l'échange, bornée ici à l'INT signé positif constaté dans l'historique NAP. La conversion pour un consommateur NAP appartient à l'adaptateur R12, avec preuve fraîche de la plage de type historique. Les profils Firebase NAP existants continuent d'utiliser uniquement le natif. Une fiche PSP seule ne nécessite aucun natif.
- Une identité proposée au rapprochement NAP dont un champ est hors des contraintes du lecteur/writer actuel (nom 140, sigle obligatoire 40, ville 100, code postal 16, numéro 24 et format accepté) passe en revue. Les valeurs sont conservées entières côté import. Les limites communes peuvent être plus larges pour les clubs sans référence NAP.
- Le code de comité natif NAP 23 correspond à Corse, et 12 à Nouvelle-Calédonie. Le code portail 12 correspond à Corse, `nap-12` à Nouvelle-Calédonie. Les codes de l'export fédéral restent à obtenir. La fixture utilise des codes fédéraux fictifs clairement différents, un territoire commun distinct et un routage non confirmé pour le cas NC.

### Raccord au contrat R04

Le simulateur possède ses types internes. `prepareImport` produit en mémoire un aperçu `contractRows[].contractRow` conforme à la version de travail de `ClubImportRow` du Socle. Il restitue les métadonnées du lot, la ligne, le contenu brut (ici objet de fixture), les champs normalisés et la disposition de proposition. `territoryReference` identifie le système et le code du territoire source. Les entrées invalides ont une normalisation nulle avec motif. Si une cellule numérique est déjà devenue imprécise en JavaScript, l'objet brut du contrat signale le type, l'anomalie et la représentation observée, qui ne constitue pas le lexème original. Lors du raccord réel, conserver le brut original du fichier dans le stockage privé autorisé. Le plan de modification donne les champs communs différents et la version attendue ; le rapport n'affiche que le nombre de différences par champ.

Un rapprochement NAP certain au premier import est une création commune du point de vue du contrat `ClubImportRow`, car le ClubId commun n'existe pas encore. Le local garde la référence native et son empreinte en tant que preuve. Après allocation du ClubId commun ou si celui-ci était déjà présent, le rapprochement utilise `matched`, avec ClubId et version attendue. L'état local `unchanged` indique l'absence de différence métier.

**Point à stabiliser avec R04/R11.** Le contrat par ligne actuel ne porte ni clé de groupe, ni disposition `grouped` ni référence NAP candidate avant allocation de l'identifiant commun. Le wrapper local transporte `numberGroupKey`, `stagingKey`, `localOutcome` et `nativeReference` pour garder ces distinctions. Le service d'application devra traiter une proposition par groupe, avec preuves de chaque ligne et identifiants d'opération stables. Il faut arrêter le modèle de cette enveloppe de lot commune avant l'import réel. La référence native et l'empreinte déjà qualifiées deviennent `NapClubProjection.nativeReference` et `lastNativeFingerprint` après validation et allocation/reprise du ClubId commun. L'UUID d'opération, l'état et la version attendue sont gérés par le service de projection R12. Une simulation de message a vérifié la forme de ce contrat, sans planifier de projection.

## 3. Habilitations et désactivation

Le contrat de droits à raccorder en R16/R11 applique les décisions D39, D40, D42, D45, D55 et D56.

| Acteur | Champs et opérations |
| --- | --- |
| Public/demandeur | Nom, sigle, numéro fédéral confirmé, région, ville, logo et coordonnées explicitement publiques. Dépôt d'une demande d'accès. |
| Admin du club autorisé | Coordonnées de son club, publication par champ, contacts de disciplines, demande de correction d'identité, activation et mise en sommeil des disciplines ouvertes. |
| Régional/national d'une discipline | Données et demandes d'accès relevant de son territoire et de sa discipline autorisés ; revue selon attribution nationale. |
| National habilité pour le référentiel commun / administration générale | Identités et corrections protégées, rapprochements, source d'import, historique et décisions nationales, selon habilitation effective. |

Les demandes d'accès portent le code de discipline et le territoire de routage vérifié. S'il est inconnu, une revue avec le national de la discipline est nécessaire ; le circuit exceptionnel relève du lot 3. Aucune notification, habilitation ou action de configuration n'est simulée comme réellement effectuée.

La fonction de recette pure `checkDeactivation` vérifie le cas D56 sur un relevé d'engagements déclaré complet : tout engagement actif de nageur, équipe ou officiel sur une compétition future ou en cours de la discipline bloque la mise en sommeil. Historique terminé/annulé, brouillon sans engagement actif ou retrait effectif ne bloquent pas en l'absence d'autres engagements actifs. Un relevé indisponible ou incomplet entraîne un refus. R11/R12 doivent coordonner ce contrôle avec la source d'engagements faisant autorité et les écrivains d'inscription, sous une même protection transactionnelle ou un mécanisme de transition équivalent. La simulation ne qualifie ni concurrence distribuée, ni droits réels, ni accès NAP.

## 4. Annuaire au-delà de 1 000 clubs

Dans le code du commit initial, `functions/nap-club-directory-page.js` charge jusqu'à 1 001 lignes et refuse le dépassement de 1 000. `functions/public-club-directory-cache.js` refuse aussi les listes au-delà de 1 000 ; `functions/nap-direct-tops.js` impose un seuil de 1 000 clubs et 5 000 compétitions à ses métadonnées. Ces protections sont conservées.

Le premier import crée des fiches communes candidates. Le traitement R12 projette uniquement les clubs NAP confirmés et nécessaires ; les lecteurs historiques ne reçoivent pas les clubs PSP seuls. Le simulateur d'annuaire local exerce le tri nom normalisé + identifiant décimal, le curseur lié aux filtres, la recherche par numéro texte ou préfixe et les listes synthétiques. La page retourne 25 éléments, un curseur si la sentinelle est présente, et aucune coordonnée privée. Les états de discipline servent aux filtres internes de la simulation ; les filtres publics effectifs devront respecter les habilitations du service.

**Budget de conception R11**, à confirmer via plans d'exécution sur le futur schéma :

- Ouverture initiale, changement de recherche/filtre, rafraîchissement et page suivante : une requête indexée de clés/identités avec sentinelle de 26 lignes, puis au plus une lecture groupée des états de discipline sur ces clés. Pour les deux pilotes, au maximum 52 lignes de discipline et 26 clubs retournés, soit deux requêtes et 78 lignes retournées par action. Zéro lecture Firestore pour l'annuaire lui-même ; l'authentification et les habilitations globales viennent du contrat dédié.
- Numéro fédéral exact, ancien identifiant NAP ou ClubId : lookup unique indexé et états de discipline groupés. Recherche préfixe de nom/sigle/ville/région/statut/discipline : qualifier les index, le tri par clé ou l'ordre de recherche, les curseurs par filtre, et éviter un OR entraînant un scan de toute la table. Le volume de lignes examinées par SQL et la latence sous concurrence restent à mesurer par R11/R04. Toute variante avec classement/recherche supplémentaire a son budget propre.
- Aucun décompte global obligatoire pour parcourir les pages. Un total éventuel vient d'un agrégat borné validé. Aucun N+1, ni augmentation directe du plafond historique. Les contrôles R12 couvrent sélecteurs, portail, Direct, résultats, TOP, records et références existantes.

Le parcours d'annuaire de ce lot est une démonstration **en mémoire** avec une collection déjà chargée et triée. Il ne prouve pas l'indexation SQL ni la disponibilité d'un service réseau.

## 5. Exécution locale reproductible

Node.js 22 et TypeScript strict. Tous les cas sont générés par `fixtures.mjs`, avec contacts fictifs en domaine `.invalid`. L'entrée CLI est limitée à ces fixtures, sans fichier utilisateur, connexion, driver SQL, Firebase ou état persistant.

```powershell
node --experimental-strip-types tools/multisport-clubs/dry-run.mjs
node --experimental-strip-types --test tools/multisport-clubs/import-plan.test.mjs
npm exec --yes --package typescript@5.9.3 -- tsc --strict --noEmit --target es2022 --module nodenext --allowImportingTsExtensions tools/multisport-clubs/import-plan.ts tools/multisport-clubs/rehearsal.ts
```

Le CLI écrit un rapport uniquement agrégé sur stdout. La fonction pure fournit en mémoire les décisions détaillées par ligne, raisons, candidats natifs et propositions pour une future revue habilitée. La source fictive est identifiée par l'empreinte SHA-256 de son tableau JSON. R11 adaptera la chaîne aux octets du fichier réellement autorisé et aux snapshots qualifiés.

### Résultats observés

| Indicateur | Premier passage | Rejeu après attribution fictive des ClubId |
| --- | ---: | ---: |
| Lignes fédérales expliquées / total | 3 524 / 3 524 | 3 524 / 3 524 |
| Groupes de numéros textuels valides au format de la fixture | 3 517 | 3 517 |
| Groupes de numéro fédéral répété | 4 | 4 |
| Rapprochements certains / lignes nouvelles / lignes regroupées | 4 / 3 503 / 1 | 0 / 0 / 1 |
| Lignes inchangées | 0 | 3 507 |
| Lignes en revue / rejetées | 10 / 6 | 10 / 6 |
| Fiches communes candidates | 3 507 | 3 507 |
| Créations communes proposées | 3 507 | 0 |
| Modifications de communes existantes proposées | 0 | 0 |
| Références NAP expliquées / total | 13 / 13 | 13 / 13 |
| Références NAP confirmées / à revoir / historiques ou étrangères / absente | 4 / 6 / 2 / 1 | 4 / 6 / 2 / 1 |
| Références communes expliquées / total | 0 / 0 | 3 507 / 3 507 |
| Valeur de coordonnée prioritaire préservée malgré conflit | 1 | 1 |

Le jeu d'essai produit un groupe de numéro NAP doublonné. La ventilation des anomalies par motifs peut compter plusieurs motifs sur une même ligne, mais chaque ligne a exactement une disposition principale. La pagination retourne 3 507 fiches uniques en 141 pages à 25 fiches maximum, y compris les égalités de nom et les identifiants communs supérieurs à la précision des entiers JavaScript. Le rejeu conserve les identifiants et versions fictifs.

Code retour du contrôle TypeScript : 0. Tests Node : 11/11 réussis. Les assertions incluent numéros texte et zéro perdu, homonymies et sigles, doublons, granularité, champs protégés, conflits de version, références historiques, absence, états d'engagement D56, routage NAP 12/23, projection publique des coordonnées et pagination. Un deuxième format de source fictif, configuré séparément, éprouve les numéros à suffixe, la recherche exacte et le rapprochement NAP avec zéro initial. Le format réel de la FFESSM demeure à qualifier.

Contrôle croisé en lecture seule avec le fichier du Socle `tools/multisport/packages/contracts/src/index.ts` de son worktree de développement. Les validateurs Zod acceptent 7 048 objets `ClubImportRow` (première passe et rejeu), une ligne supplémentaire de rejet pour une cellule numérique déjà imprécise et un message fictif `NapClubProjection`. Empreinte SHA-256 du contrat testé : `e256a380d1e3bc907c2d3f8d008e2f31669c4f04de89652aeaa17931935e24db`. Ce contrôle porte sur la version de travail disponible à l'instant de l'essai. Le raccord de construction au paquet commun intégré reste à réaliser en R04/R11.

## 6. Dépendances et décision de passage

- **R04/R05** : stabiliser le contrat de lot, la clé de groupe, les preuves et états de revue, les structures physiques, la provenance par champ, l'adaptateur source et sa version, le stockage privé de la source, l'identité des opérations et la chaîne commune de TypeScript.
- **R11** : confirmer toute l'extraction et ses règles, la multiplicité, les champs autorisés, adapter le parsing CSV/tableur avec conservation des cellules brutes/texte et contrôles de caractères, associer le lot à une source autorisée. Restituer les rejets en revue nationale, les cas actifs et les comptes, qualifier droits et annuaire SQL, puis rejouer le lot validé sans doublon. Une absence n'est pas une désactivation.
- **R12 / Continuité NAP** : obtenir le relevé autorisé à jour, les correspondances natives et leurs empreintes, valider la projection de la seule famille transférée, la compatibilité des lecteurs et écrivains et la concurrence des engagements. Selon le contrat préparatoire R12, l'empreinte native publique actuelle concerne huit champs ; la projection des autres champs exige aussi un contrôle du snapshot complet concerné, conservé dans le périmètre privé autorisé. L'empreinte de fixture est synthétique. Préserver les historiques NAP, maintenir les références et droits natifs. Toute donnée divergente ou version modifiée depuis la préparation déclenche une revue avant application.

Le rapport est disponible pour revue de coordination et intégration ultérieure. Aucun import officiel, rapprochement réel, activation de discipline, traitement de base fédérale, CI de publication, push, PR ou TEST/PROD n'a été exécuté dans R03.
