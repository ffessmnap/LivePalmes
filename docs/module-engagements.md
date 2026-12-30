# Module engagements LivePalmes

<!-- description: Cahier des charges fonctionnel de référence du module de gestion des engagements en compétition, actuellement en finalisation et en test. -->

## Référentiels nageurs — nettoyage NAP du 11 novembre 2026

Les copies privées `functions/assets/intranap-swimmers-index.json` et `functions/intranap-swimmers-reference.json`, leur chargement au démarrage et leurs anciens rapprochements ne sont plus utilisés. Les listes, créations, licences, corrections, fusions et imports actifs conservent leurs services NAP existants, y compris la correction des noms composés. Le champ de protocole `source: "reference"` est conservé pour les fiches natives portant `napSource: true` ; ce libellé n’autorise aucun retour au JSON.

Les anciennes branches sur copie sont retirées des effectifs, alertes, contrôles de licence, corrections et sélections. Une sélection, création ou import historiques refusent explicitement l’action avant accès aux données sportives ; les trois outils CLI de licences historiques sont arrêtés avant toute lecture de fichier, connexion ou écriture. Aucune association automatique d’anciens identifiants et aucun import Excel international débloqué.

Budget additionnel à l’ouverture, par action, au rafraîchissement et au pire cas : zéro requête SQL/Firestore, zéro écriture et zéro listener. Les parcours natifs sont inchangés : effectif club un SELECT indexé limité à 801 lignes avec refus au-delà de 800 ; page nationale un SELECT/101 lignes pour 100 profils ; contrôle de création avec licence quatre requêtes/426 lignes maximum. Les rafraîchissements utilisent les mêmes bornes ; une indisponibilité ne lance ni repli Firestore ni reconstruction. Identités, sexes, licences, homonymes, fiches fusionnées, empreintes et reprises restent protégés. Les contrôles s’effectuent hors réseau et dans MySQL isolé ; aucune donnée métier réelle n’est modifiée.

## Référentiels clubs — nettoyage NAP du 10 novembre 2026

Lot clubs autorisé par Antoine, avant les lots nageurs et anciennes migrations. Les copies statiques `functions/assets/club-reference.json` et `performances/public/data/club-reference.js` sont retirées de ce candidat. Les statistiques conservent les libellés NAP de leurs dossiers ; les fonctions communes ne les remplacent plus par un référentiel embarqué. Le portail mutualise son annuaire NAP pour le bandeau, les sélecteurs et les choix de clubs Records/MPF. Une abréviation partagée par plusieurs clubs ne sélectionne plus arbitrairement le premier identifiant. Les pièces et messages historiques conservent leurs informations enregistrées ; aucune réécriture de données ni régénération réelle n'est déclenchée.

Les périmètres régionaux explicitement attribués restent prioritaires. Pour les seuls comptes sans région explicite, la région de leur club est résolue dans NAP en une lecture groupée, avant les contrôles ou écritures de l'opération. Ce complément transitoire reste en mémoire et n'est pas enregistré dans le compte. Une panne NAP bloque la résolution plutôt que de consulter une ancienne copie. Les lecteurs existants assurent la conversion comité NAP/région portail.

Budget supplémentaire : statistiques, PDF/TXT et tris/filtres utilisant un dossier déjà chargé : zéro lecture. Première ouverture du référentiel partagé du portail : un RPC existant, un SELECT borné à 1 001 lignes avec refus au-delà de 1 000 clubs ; ouvertures concurrentes et réutilisations dans la session : zéro RPC supplémentaire. Un rafraîchissement national réutilise sa propre réponse. Comptes : zéro SQL si les régions sont explicites ; sinon un SELECT par lot de 500 clubs distincts au maximum, par clés primaires, sans lecture par compte. Pages de reconstruction existantes limitées à 100/200 comptes, recherche limitée à 90 documents, consultation bornée à 250 documents ; aucune reconstruction n'est lancée pour ce nettoyage. Synchronisation d'un compte : au plus trois clubs distincts par tentative transactionnelle, cinq tentatives au maximum ; les deux lectures Firestore existantes par tentative restent inchangées. Actualisation d'un lot : même budget que son ouverture. Aucun coût lié au volume total des nageurs ou performances, aucun nouveau listener.

Le secret NAP existant est déclaré pour les cinq endpoints d'annuaire/comptes qui peuvent résoudre ce complément et pour le déclencheur de projection d'annuaire. Aucune valeur de secret, règle, index, capacité, collection ou donnée métier n'est créée ou modifiée. Les écritures de recette et envois sont simulés hors réseau ; le plan PRIMARY de la lecture groupée est vérifié dans le service MySQL 5.7 isolé de la CI. Le retrait du fichier public généré nécessite une reconnaissance explicite dans le circuit TEST ; les anciennes exceptions de publication ne sont pas réutilisées implicitement.

## Championnats de France des clubs — module 2026/2027

Périmètre approuvé : engagements avant compétition uniquement, deux compétitions distinctes Clubs et Clubs Masters, profils réglementaires fixes. L'administration nationale choisit le profil sur une compétition nationale piscine sans engagements existants. Aucun rattachement ni effacement automatique d'un ancien dossier. Source : [règlement validé 2026/2027](https://docs.google.com/document/d/1-_WA9g2t37W0D563kUZ_ocvoxL1y4musZTHiJTgolJY/edit).

Le dossier global du club contient les équipes A, B, C… par sexe (Clubs : six titulaires et un remplaçant facultatif ; Masters : deux femmes et deux hommes, sans remplaçant ni HC). Deux individuels au plus par nageur et un titulaire par course et par équipe. Une équipe ou son programme incomplet reste enregistrable avec alerte ; les relais exigent une équipe complète. En format Clubs, les six positions du relais peuvent rester vides ou être entièrement renseignées. En format Clubs Masters, le club peut enregistrer le reste du dossier pendant la préparation du relais. Pour engager le relais, il désigne les quatre titulaires dans leur ordre de passage. Les remplaçants ne figurent pas dans les relais. Le 4 × 100 SB Masters se compose dans l’ordre BI homme, BI femme, SF homme, SF femme. Le portail et le téléchargement TXT WinPalme calculent la catégorie à partir des quatre âges sportifs de la saison (X140, X180, X220 ou X260). Une composition ancienne incomplète doit être précisée avant export. Un cumul inférieur à 140 ans est signalé, aucune tranche n’étant définie.

Dans les formats Clubs et Clubs Masters, « Ajouter l’équipe » et la confirmation de « Retirer cette équipe » envoient automatiquement le dossier du club. L’annulation ne déclenche aucun enregistrement. Le statut confirme la réponse du serveur. En cas de réponse incertaine, « Reprendre l’enregistrement » réutilise la même opération.

Le parcours « Hors concours sans équipe » déclare les nageurs indépendants. Un remplaçant peut choisir zéro, une ou deux courses HC. Temps HC imposé 59:59.99 ; statut HC distinct du temps pour ne pas confondre un titulaire sans référence. Les temps des titulaires viennent des références NAP autorisées entre le 1er septembre 2023 et le 30 novembre 2026. Les restrictions existantes de naissance, catégories et spécialités continuent de s'appliquer. Le contrôle de double participation Clubs/Masters reste manuel.

Un chef d'équipe pour le dossier, officiels dans le parcours existant, modifications libres avant clôture et dossier définitif à la clôture, sans acceptation du secrétariat. Après clôture : demande éventuelle par mail, sans réouverture intégrée ni garantie d'acceptation. Tarif fixe 70 € par équipe ; HC : 10 € par personne et 5 € par course. Remplaçant sans course : aucun supplément. Hors délai, composition du défi et gestion pendant/après compétition exclus.

Exports : tableau Excel global (équipes, individuels, relais et HC), TXT WinPalme avec six relayeurs Clubs, PDF club cohérent. Le téléchargement manuel au format Clubs exporte le statut HC des engagements individuels dans le septième champ de la ligne NAG, entre le club et le code d’épreuve. Une modification native hors du parcours est détectée par empreinte et bloque le nouvel enregistrement et l'export jusqu'à vérification nationale.

Stockage : exactement trois colonnes nullable, aucune table : `livepalmes_competition_options.entry_format` VARCHAR(24), `entry_rules_version` VARCHAR(32), `livepalmes_competition_fees.team_fee` DECIMAL(10,2). Compositions dans le JSON existant `livepalmes_club_entry_options.submission_metadata.club_teams_v1`, courses dans les tables NAP natives, reprise dans l'audit existant. L'outil de schéma TEST est séparé du déploiement, conserve sa préparation avant ALTER et ne réécrit aucune compétition ni donnée sportive.

## Réexamen national des demandes d’officiels — 13 novembre 2026

Les deux actions d’approbation d’un officiel ouvrent une revue de la fiche NAP actuelle avant la confirmation finale. Le dialogue distingue les changements demandés par le club des écarts apparus depuis la demande. Seuls les champs d’identité effectivement demandés sont reportés sur la fiche actuelle ; une naissance, un sexe ou une licence complétés entre-temps, les rôles et le statut sont conservés. L’administrateur peut ajuster les quatre champs d’identité autorisés, sans correction de licence. Une fiche absente ou déplacée hors du club exige une vérification nationale.

Le réexamen est strictement en lecture seule : un document Firestore de demande et deux SELECT par clés, chacun limité à une ligne (officiel et options), sans scan, listener ni lecture par ligne de la file. L’ouverture et le rafraîchissement de la liste restent inchangés. Chaque ouverture explicite du dialogue relit la fiche ; les clics simultanés sont mutualisés localement. La validation conserve son budget existant, ses verrous, l’empreinte complète, la sauvegarde et l’UPDATE conditionnel. Un nouveau changement après la revue bloque encore l’écriture et propose un nouveau réexamen.

La demande d’origine reste intacte. Pour une décision interrompue, l’état de reprise existant conserve la version revue, les valeurs proposées et le commentaire ; le même compte reprend exactement cette décision et sa sauvegarde. Aucune nouvelle collection, migration, modification de droits ou opération automatique sur les demandes réelles. Les tests utilisent exclusivement des fixtures et services fictifs, y compris sur ordinateur, 390 et 320 px ; TEST partage toujours NAP réel.

## Identités des officiels et licences manquantes — 26 octobre 2026

Règle validée par Antoine : seuls les champs vides d’une ancienne fiche de l’annuaire des officiels sont complétables directement par le club, sans demande ni visa national. Tout changement d’une valeur déjà renseignée passe par la file nationale de corrections existante. Il n’existe pas de période de modification libre « avant premier visa ». Le numéro de licence est saisissable une seule fois, puis verrouillé dans le parcours club ; aucune correction de ce numéro n’est acceptée dans le formulaire de demande. Les nouvelles fiches exigent nom, prénom, date de naissance et sexe. La licence FFESSM est obligatoire sauf pour un club étranger du comité NAP 5 qui coche le rôle « Officiel », seul ou avec « Chef d’équipe ». Le serveur vérifie le comité dans la lecture existante du club puis dans l’insertion sans licence. Deux officiels distincts peuvent avoir un numéro vide. Le contrôle des doublons d’identité reste actif. Le nombre de lectures à l’ouverture, à l’enregistrement et à l’actualisation est inchangé.

« Mes officiels » réutilise le crayon et la fenêtre de correction des nageurs. Le bouton distingue une complétion directe d’une demande nationale ; une saisie de licence doit être enregistrée séparément d’une correction d’identité déjà renseignée. Les rôles du club restent directement modifiables, avec au moins un rôle ou la désactivation de la fiche. Aucune déclaration ni sélection déjà enregistrée dans une compétition n’est retirée par un changement de rôle.

Pour un nageur sans licence, le même crayon autorise la saisie du numéro sans créer de demande nationale. Le numéro à vie est alors enregistré et verrouillé ; la validité saisonnière reste soumise au contrôle national existant, comme confirmé par Antoine. Aucun statut de saison n’est créé ou validé par la saisie du club.

Stockage : ajout additif des seules colonnes nullable `officiels.sexe` (`char(1)`) et `officiels.number` (`varchar(100)`), avec `NULL` pour toutes les anciennes fiches ; aucune reprise automatique, aucun index, aucune nouvelle collection. Les demandes officielles réutilisent `engagementSwimmerChangeRequests` avec le type explicite `person-change` et un identifiant distinct des nageurs. Contrôle du club, empreinte, sauvegarde avant écriture et reprise à décision identique sont imposés au serveur. TEST partage la base NAP réelle ; aucune création ni correction de personne réelle n’est autorisée pour la recette technique.

Budget hors contexte d’accès : annuaire inchangé (deux requêtes NAP, 202 lignes maximum par page, mémoire de session et pagination conservées) ; complétion d’officiel au plus 13 appels SQL bornés, un contrôle de doublon limité à 801 témoins du club, une lecture et deux écritures d’audit ; saisie de licence nageur au plus huit appels SQL (fiche par clé primaire, doublons par index de licence, une mise à jour conditionnelle), deux lectures et deux écritures d’audit, aucune demande/notification. Demande d’officiel : deux lectures SQL sur clés, un document de demande lu et écrit en transaction, une trace technique. La liste nationale conserve sa limite de 50 demandes par défaut, 100 maximum, et ses compteurs agrégés ; aucune lecture par ligne.

> **Périmètre actualisé — 12 octobre 2026.** Les descriptions de stockage sportif Firestore, de fichiers TOP comme source des calculs et les inventaires/étapes de migration ci-dessous sont historiques. Les règles fonctionnelles non remplacées restent utiles ; pour le circuit NAP et les arbitrages actuels, suivre [NAP_REFERENCE.md](NAP_REFERENCE.md). Pour les lots de publication, suivre [PROCEDURE.md](releases/PROCEDURE.md) et la sélection versionnée, sans recréer les fonctions retirées.

> **Statut du document :** ce cahier des charges a guide la construction du module integre au Portail LivePalmes. Le module existe maintenant dans le code, mais le portail complet n'est pas encore considere comme operationnel : il reste en finalisation, en test et en amelioration continue. Les formulations de conception conservees plus bas servent de reference fonctionnelle et d'historique des decisions.

## Objectif

Ce document cadre la premiere version du module d'engagements LivePalmes integre au portail.

Le module permet aux clubs d'engager leurs nageurs, relais, officiels et chefs d'equipe sur des competitions, avec une gestion regionale et nationale des competitions, des acces, des documents et des exports. Son fonctionnement reste soumis aux tests et validations necessaires avant mise en service operationnelle.

Les priorites restent celles du projet LivePalmes :

1. fiabilite ;
2. simplicite ;
3. performance ;
4. fonctionnalites.

La premiere version doit rester robuste et progressive. Elle ne doit pas introduire une nouvelle architecture si une structure existante peut etre reutilisee.

## Perimetre fonctionnel V1

Le module couvre :

- la gestion des acces club, region et national ;
- les demandes d'acces ;
- la creation et le parametrage des competitions ;
- le calendrier des competitions ;
- les engagements individuels ;
- les engagements relais ;
- la declaration du chef d'equipe ;
- la declaration des officiels lorsque la competition le demande ;
- le calcul indicatif des frais d'engagement ;
- la generation de recapitulatif PDF par club ;
- la generation d'un export TXT global ;
- une GED simple par competition ;
- les notifications mail principales.

Le format exact de l'export TXT et la configuration technique des mails seront definis plus tard.

## Droits independants du portail

Les droits du portail doivent rester des capacites metier independantes.

Un droit general d'administration du portail permet de gerer les comptes, les demandes et les droits, mais il ne doit pas etre considere comme un droit automatique sur tous les modules sensibles.

Les modules suivants doivent rester separes :

- gestion des records et MPF ;
- acces aux consoles ;
- import ou correction des competitions ;
- espace DTN ;
- module engagements.

Un meme compte peut cumuler plusieurs capacites, mais chaque capacite correspond a une casquette distincte et doit etre tracee separement.

## Hors perimetre DTN

Le droit `dtn.view` existe dans le portail LivePalmes pour l'espace DTN.

Il est independant du module engagements :

- il ne donne aucun droit pour creer ou modifier des engagements ;
- il ne donne aucun droit pour creer ou modifier une competition d'engagements ;
- il ne donne aucun droit sur les exports ou la GED des engagements.

Un meme compte peut cumuler `dtn.view` et un droit engagements, mais les deux droits correspondent a des usages separes.

Les engagements doivent utiliser des capacites dediees, par exemple :

- `engagements.club.manage` ;
- `engagements.region.manage` ;
- `engagements.national.manage`.

## Niveaux d'acces

### Niveau 1 - Club

Un utilisateur niveau 1 est rattache a un seul club.

Il peut :

- consulter le calendrier des competitions ;
- faire les engagements de son club ;
- creer ou completer des nageurs dans le cadre des engagements ;
- declarer les officiels du club ;
- declarer les chefs d'equipe ;
- consulter la liste des utilisateurs rattaches a son club ;
- telecharger le PDF recapitulatif de son club.

Il ne peut pas :

- creer directement un autre acces club ;
- valider une demande d'acces ;
- voir les engagements des autres clubs ;
- modifier une competition.

Tous les utilisateurs valides pour un club peuvent faire des engagements.

### Niveau 2 - Region

Un utilisateur niveau 2 est rattache a une seule region.

Il peut :

- creer des competitions departementales ou regionales dans sa region ;
- gerer les demandes d'acces pour les clubs de sa region ;
- creer directement un acces pour un club de sa region ;
- desactiver un acces club de sa region ;
- consulter les competitions de sa region ;
- consulter les statistiques et documents des competitions de sa region ;
- rouvrir les engagements d'une competition departementale ou regionale de sa region.

Il ne peut pas :

- creer une competition nationale ;
- gerer une autre region ;
- consulter les alertes nationales de doublons valides.

Une fois la date de fin d'une competition ou d'un evenement depassee, son administration regionale passe en consultation seule. Le niveau 2 peut encore ajouter, remplacer ou renommer les documents publics, mais il ne peut plus modifier les autres informations ni supprimer un document existant. Il peut demander la suppression de l'evenement ; cette demande doit etre validee ou refusee par le niveau national. Le niveau 3 conserve ses droits de gestion complets.

### Niveau 3 - National

Un utilisateur niveau 3 a un acces global.

Il peut :

- creer des competitions departementales, regionales ou nationales ;
- gerer tous les acces ;
- traiter toutes les demandes d'acces ;
- agir comme un club avec tracabilite ;
- consulter toutes les competitions ;
- consulter les statistiques et documents de toutes les competitions ;
- gerer les derogations nationales ;
- consulter les alertes sensibles, dont les doublons valides.

Les droits niveau 3 restent geres manuellement par l'administrateur national.

## Demandes d'acces

Une personne peut demander un acces pour elle-meme.

Champs demandes :

- nom ;
- prenom ;
- role dans le club ;
- numero du club ;
- numero de licence ;
- region ;
- adresse mail du compte authentifie.

Un utilisateur deja rattache a un club peut aussi faire une demande pour un entraineur ou responsable du club.

Dans ce cas, il renseigne au minimum :

- nom ;
- prenom ;
- email ;
- role dans le club ;
- numero de licence si disponible ;
- club concerne ;
- message eventuel.

La demande ne donne aucun droit tant qu'elle n'est pas validee.

Validation :

- niveau 2 : uniquement pour les clubs de sa region ;
- niveau 3 : tous les clubs.

Un acces club peut etre desactive par un niveau 2 ou 3. La desactivation ne doit pas supprimer l'historique.

## Competitions

### Niveaux de competition

Une competition a un niveau :

- departemental ;
- regional ;
- national.

Les competitions departementales sont gerees par la region. Il n'y a pas de champ departement obligatoire : l'organisateur peut preciser le contexte dans le titre de la competition.

Creation :

- niveau 2 : competitions departementales et regionales uniquement ;
- niveau 3 : competitions departementales, regionales et nationales.

Pour un niveau 2, la region de la competition est automatiquement celle de l'administrateur regional.

L'ajout initial au calendrier est volontairement rapide : type obligatoire (`pool` ou `openWater`), nom, dates de debut et de fin, lieu, niveau et region organisatrice lorsque le niveau l'exige. Aucun type n'est preselectionne et il devient definitif apres la creation. La competition est toujours creee avec le statut `upcoming` (`A venir`) et publiee immediatement dans le calendrier public, sans ouverture des engagements ni envoi de courriel. Apres validation, l'administrateur choisit de completer immediatement la fiche ou de revenir au calendrier ; ce choix ne modifie pas sa publication et tous les autres parametres sont renseignes depuis la fiche d'administration. Les competitions historiques sans type sont interpretees comme des competitions piscine.

### Parametres generaux

La configuration complete d'une competition contient notamment :

- nom ;
- date ;
- lieu ;
- region ;
- niveau de competition ;
- type de competition : piscine ou eau libre ;
- en piscine, bassin : 25 m, 33 m ou 50 m et nombre de lignes d'eau ;
- en eau libre, type de plan d'eau facultatif : mer, lac, riviere ou autre ;
- chronometrage : manuel ou electronique ;
- date et heure limite des engagements ;
- email du responsable informatique ;
- email du responsable juge ;
- pour une competition nationale ou internationale, lien d'invitation au groupe WhatsApp des chefs d'equipe, renseigne uniquement par un administrateur national et accessible depuis la fiche publique, les informations et le recapitulatif Club ainsi que le PDF recapitulatif ;
- lien HelloAsso si connu ;
- officiels requis : oui ou non ;
- plusieurs relais de meme categorie par club autorises : oui ou non.

Si le lien HelloAsso n'est pas encore connu, l'interface affiche que le lien est en attente de publication.

### Courses et restrictions

Sur les nouvelles courses piscine, les champs natifs coût et limite nageur sont explicitement initialisés à zéro comme sur les courses IntraNAP observées ; leur absence de défaut SQL ne bloque pas l’ajout. La structure est contrôlée sans migration. Une ligne individuelle « F/H ensemble » du programme détaillé LivePalmes conserve deux références natives séparées Femmes/Hommes ; seuls les vrais relais mixtes utilisent une référence native mixte. Ce regroupement ne modifie aucune règle de classement.

Pour une compétition piscine NAP sans grille de qualification, les cases permettent d’ajouter les épreuves absentes. Enregistrer ajoute leurs références natives Femmes/Hommes ou mixtes, puis sauvegarde les réglages avec la nouvelle empreinte du dossier. Les courses déjà présentes restent cochées : leur retrait utilise l’action dédiée et sa confirmation, pour conserver les protections sur les engagements existants. Les anciennes courses non reconnues ne sont pas remplacées. Si les courses sont ajoutées mais que les réglages échouent ensuite, le message précise ce qui est déjà enregistré et permet de reprendre. Une correspondance native ambiguë ou une grille de qualification existante exige une vérification préalable, sans modification implicite de règle sportive.

En piscine, la bibliothèque des courses existante et les règles de temps sont conservées. En eau libre, le tableau compact propose 150 m élimination, 1000 m, 2000 m, 3000 m, 4000 m, 5000 m et 6000 m, avec Surface, Bi-palmes et Support (Surface/Bi-palmes seulement au 150 m élimination). Ces propositions fixes ne sont pas des courses sélectionnées. L'ancienne présence du 500 m dans la bibliothèque ne l'affiche plus par défaut ; une course non standard déjà utilisée dans la compétition reste visible et peut être décochée, même si sa référence de bibliothèque est inactive. Chaque spécialité se coche ou se décoche localement ; aucune n'est sélectionnée automatiquement. L'ajout d'une distance se trouve sous la dernière ligne et conserve en un appel ses trois associations dans la bibliothèque commune, sans choisir de course pour la compétition ; une distance déjà complète est réutilisée sans écriture. Les distances supplémentaires de la bibliothèque se retrouvent en saisissant leur distance ; elles apparaissent aussi lorsqu'elles sont déjà sélectionnées dans une compétition. Les catégories se règlent dans le tableau existant course/catégories ; le programme conserve Femmes, Hommes et F/H ensemble, ainsi que les sessions et les formats déjà autorisés. Annuler restaure les choix de la compétition ; une distance déjà ajoutée dans la bibliothèque y reste disponible. Une réponse tardive de la bibliothèque conserve les choix, catégories et sessions saisis entre-temps, et termine son état de chargement.

Enregistrer applique les ajouts et retraits natifs groupés, puis les réglages, avec les empreintes successives du dossier. Le retrait est confirmé ; en présence d'engagements, il conserve la protection nationale existante. Aucune suppression d'engagement n'est exécutée. Un échec après une opération native déjà effectuée l'indique explicitement, sans masquer les réglages encore à enregistrer. Les correspondances natives doivent exister et être non ambiguës : les libellés `150SFEL` et `150BIEL` identifient l'élimination ; une référence native simplement nommée `150` ne suffit pas. Une association de bibliothèque n'autorise pas la création implicite d'une référence dans `course_dispo`.

Après accord explicite d'Antoine, ajouter une distance prépare aussi ses références F/H natives manquantes pour les trois spécialités, au maximum six, avec sauvegarde chiffrée relue avant écriture et vérification après ajout. Les références existantes ne sont pas modifiées. Les couples ambigus ou désactivés et le plafond existant de 300 références bloquent l'ajout. Un ancien choix de bibliothèque inactif est réactivé si l'administrateur redemande explicitement sa distance, sans sélectionner de course. Une distance dont les références ont déjà été vérifiées dans cette session peut être réaffichée sans appel. Le [périmètre, la sauvegarde et la reprise](EAU_LIBRE_REFERENCES_NAP.md#extension-autorisée-après-la-recette-du-30-octobre) décrivent le mécanisme commun TEST/PROD ; aucun traitement massif à l'ouverture.

Budget hors contrôle d'accès existant, inchangé : une lecture de singleton NAP (une ligne, 111 associations stockées au maximum) à l'ouverture ; vingt propositions fixes fusionnées en mémoire, au plus 131 associations renvoyées. Sélection, catégories et ordre : zéro lecture distante. Action Ajouter : zéro appel pour une distance proposée ou déjà vérifiée dans cette session ; sinon un RPC. Cas déjà complet : quatre lectures SQL bornées, aucune écriture NAP ni sauvegarde supplémentaire. Pire cas avec références manquantes : au plus douze lectures SQL indexées ou de métadonnées, 941 lignes témoins au maximum, un INSERT groupé de six références au plus et une mise à jour du singleton ; un document d'audit chiffré créé/relu puis complété et l'audit de bibliothèque, soit une lecture et trois écritures Firestore supplémentaires. Aucun échange réseau de sauvegarde sous le verrou WRITE. Réouverture : même lecture d'une ligne après rechargement, sans lecture du catalogue. Enregistrement de la compétition : au maximum trois appels d'écriture (retraits, ajouts, réglages), quel que soit le nombre de lignes sélectionnées, puis le rafraîchissement du calendrier existant. Chaque opération réutilise le dossier natif borné (300 courses, 12 sessions, 1920 passages au plus) ; les retraits utilisent deux tests d'existence d'engagements et une suppression groupée, jamais une lecture ou un appel par ligne.

La bibliotheque initiale propose `1000 m`, `3000 m` et `5000 m` dans les trois specialites. Le `150 m elimination` constitue une exception et n'est propose qu'en Surface et Bi-palmes. Dans le programme Eau libre, toutes les courses sont directement nagees et n'affichent donc ni libelle « Course directe » ni choix de format ; seul le `150 m elimination` peut choisir entre Course directe et Series + finale(s). Le relais `4 x 1000 m SB mixte` impose deux femmes et deux hommes et reprend les controles du `4 x 100 m SB` piscine.

Lorsqu'un administrateur change d'onglet avec des modifications non enregistrees, une fenetre propose d'enregistrer et continuer, d'abandonner reellement les modifications et continuer, ou de rester sur l'onglet. Un echec de validation ou d'enregistrement interdit le changement d'onglet.

Le parametrage des restrictions se fait par course.

Une epreuve ouverte aux engagements n'existe qu'une seule fois, meme lorsqu'elle comporte plusieurs passages dans le programme. Son format propose seulement trois choix : course directe par defaut, `series + finale(s)` ou `series lentes / serie rapide`. Pour un format en deux passages, la premiere apparition est automatiquement la serie ou les series lentes ; la seconde est automatiquement la ou les finales ou la serie rapide et peut etre placee dans une session ulterieure. Une finale n'est jamais ouverte a l'engagement ; les series lentes et la serie rapide partagent le meme engagement et correspondent uniquement a une repartition ulterieure des nageurs. Les anciens programmes sans deroulement explicite sont interpretes comme des courses directes.

Pour chaque course, il faut pouvoir definir :

- si la course est ouverte ;
- les categories autorisees ;
- les regles de temps d'engagement ;
- le comportement si aucun temps connu n'est trouve.

Il n'y a pas d'engagement hors categorie.

### Frais d'engagement

Les frais sont informatifs. LivePalmes ne gere pas la facturation.

Parametres :

- forfait par nageur ;
- frais par course individuelle ;
- frais par relais.

Le recapitulatif indique :

- le nombre de nageurs ;
- le nombre de courses individuelles ;
- le nombre de relais ;
- le total estimatif ;
- pour une competition nationale ou internationale, un acces compact au groupe WhatsApp des chefs d'equipe lorsqu'il est renseigne ;
- le lien HelloAsso ou l'attente de publication du lien ;
- le rappel du paiement avant la fin de la premiere journee de competition ;
- le surplus forfaitaire de 50 euros si paiement tardif.

La facture est recue directement via HelloAsso.

Le portail NAP enregistre les tarifs classiques à la compétition, y compris après ouverture. La confirmation s’applique aux dossiers déjà saisis. Les profils France des Clubs et Masters conservent leur barème réglementaire. Les PDF demandés ensuite utilisent les frais courants.

La première colonne du récapitulatif organisateur affiche l’abréviation du club, suivie de son nom complet. Le numéro interne reste réservé au traitement des dossiers. Le PDF présente les quantités et les frais par club, les dossiers incomplets et le total général. Les dossiers avec participants sont inclus même sans chef d’équipe complet ou contact mail de club. Le contact organisateur déclaré reçoit le PDF à la clôture selon le réglage national. Depuis les exports de la fiche, un gestionnaire peut télécharger le PDF ou confirmer son envoi manuel. L’aperçu et la simulation TEST ne transmettent aucun courriel.

Budget : aucune lecture supplémentaire à l’ouverture de la fiche ou pour modifier le tarif. L’aperçu et la confirmation manuels utilisent chacun le lecteur groupé existant d’une compétition (enveloppe déclarée de 24 requêtes, dont 9 pour les dossiers, au plus 500 clubs et 43 200 lignes dossiers hors sentinelles). À la clôture, la synthèse réutilise les dossiers déjà lus pour les exports. Une relecture groupée avant transport vérifie destinataire et relevé. Une seule pièce et un groupe pour les contacts organisateur, sans lecture par club. Le circuit conserve ses lectures de réglage et de suivi techniques.

### Modification apres ouverture

Une competition peut etre modifiee apres ouverture des engagements.

Si une modification impacte des engagements existants, l'administrateur doit recevoir une alerte avant confirmation.

Exemples :

- suppression d'une course avec des engages ;
- suppression d'une categorie deja utilisee ;
- modification du nombre maximum d'epreuves ;
- modification des regles de temps ;
- modification des frais ;
- modification de la date limite.

La modification est possible apres confirmation et doit etre tracee.

## Calendrier club

Un club voit le calendrier de toutes les competitions.

Filtres prevus :

- region ;
- competitions nationales ;
- competitions regionales ;
- competitions departementales ;
- engagements ouverts ;
- engagements fermes ;
- engagements a venir.

Pour chaque competition, le club voit notamment :

- nom ;
- date ;
- lieu ;
- region ;
- niveau ;
- statut des engagements ;
- date et heure limite ;
- action pour faire les engagements si les engagements sont ouverts.

Les engagements des autres clubs ne sont jamais visibles par un club.

## Calendrier public

Le calendrier public est distinct du calendrier d'engagement d'un club et reste accessible sans compte. Il réunit les compétitions piscine et eau libre ainsi que les formations, stages, réunions et autres événements. Les niveaux proposés sont départemental, régional, national et international. Le niveau international suit les mêmes droits et le même périmètre qu'un niveau national.

Toute compétition ou tout événement créé par un administrateur régional ou national est publié immédiatement dans le calendrier public, quel que soit son type : piscine, eau libre, formation, stage, réunion ou autre. Il n'existe pas de statut brouillon dans ce parcours. La publication ne modifie pas le statut des engagements. L'affichage calcule, sur des journées complètes, les états `En cours`, `À venir`, `Annulée`, `Terminée — résultats en attente` et `Résultats publiés`, avec priorité aux événements en cours puis à venir. Un événement annulé reste consultable.

La vue initiale présente la saison courante et les événements en cours ou futurs. Les filtres saison, région, niveau et type sont locaux. La fiche publique contient les informations pratiques sans coordonnées personnelles, le programme synthétique par réunion, le lien vers les engagements du portail et les documents officiels. Pour une competition nationale ou internationale uniquement, elle peut aussi proposer une action discrete « Afficher le groupe WhatsApp » lorsque l'administrateur national a renseigne une URL d'invitation `https://chat.whatsapp.com/...`. Cette action ouvre une fenetre avec un QR code genere localement et un lien direct ; l'URL complete n'est pas affichee comme libelle et n'est transmise a aucun service QR externe. Tant que sa présentation n'est pas renseignée, elle indique que les informations complémentaires seront publiées prochainement. Elle rappelle que les engagements sont effectués par un responsable de club.

Les formations, stages, réunions et autres événements sont créés dans le calendrier par les administrateurs, jamais par les clubs. Les résultats restent réservés à une évolution ultérieure ; les champs de liaison sont néanmoins prévus.

Pour l'administration regionale, tous les types du calendrier suivent la meme regle d'archivage : le lendemain de leur date de fin, ou de leur date de debut en l'absence de date de fin, ils deviennent consultables sans etre modifiables. La GED reste ouverte a l'ajout, au remplacement et au renommage des documents ; la suppression d'un document existant est bloquee. Une demande de suppression de l'evenement peut toujours etre transmise au niveau national.

## Parcours d'engagement club

La page d'engagement d'une competition est organisee en etapes ou onglets.

Ordre conseille :

1. chef d'equipe ;
2. officiels si requis ;
3. nageurs ;
4. courses individuelles ;
5. relais ;
6. recapitulatif.

Le choix du chef d'equipe est obligatoire avant de commencer les engagements.

Tant que le club n'a pas declare un chef d'equipe ou coche la renonciation, les autres etapes d'engagement restent bloquees.

Les actions d'engagement sont prises en compte immediatement. Il n'y a pas d'etat brouillon puis valide.

Les modifications restent possibles jusqu'a la fermeture des engagements.

## Chef d'equipe

Le club doit choisir une des options suivantes :

- declarer un chef d'equipe de son club ;
- declarer un chef d'equipe exterieur ;
- declarer qu'il n'y a pas de chef d'equipe.

Pour un chef d'equipe, le numero de licence est obligatoire.

Transition NAP autorisee par Antoine le 6 octobre 2026 : sur TEST, la declaration d'un chef d'equipe peut etre enregistree sans numero de licence. Le champ reste vide ; les anciennes licences LivePalmes ne sont pas reprises. Leur ajout dans NAP sera traite separement.

Raccordement du premier dossier NAP : lorsqu'aucun chef n'est encore declare, les champs nom, prenom et date de naissance permettent de creer la declaration native du club. Une declaration existante reste corrigeable. Une absence de declaration ne signifie jamais une renonciation ; le cas exterieur reste a raccorder separement. Le correctif du 17 octobre raccorde la selection du repertoire et la renonciation native : nom et prenom `-1`, naissance `0000-00-00`, club et pourclub identiques. Ce contrat a ete verifie en lecture seule sur Cherbourg (5193), club 106. La confirmation explicite est obligatoire ; aucune declaration absente ne vaut renonciation. Les marqueurs sont exclus des repertoires et ne sont pas des personnes.

Contrat chef confirmé par essai IntraNAP autorisé le 20 octobre 2026 sur Paris 5220/CNHC : la déclaration 14444 était présente avec club 106 et pourclub vide, sans chef affiché. La sélection native de Stéphane BULTEL a renseigné pourclub 106 sur cette même ligne, identité inchangée ; le chef est ensuite relu dans IntraNAP. Les créations et corrections explicites LivePalmes renseignent désormais le club représenté, sans migration ni réparation automatique des dossiers historiques.

Participation prealable NAP, regle confirmee le 8 octobre 2026 : lorsque des competitions sont requises, un resultat enregistre dans au moins une de celles de la liste suffit ; une inscription seule ne suffit pas. Les modes presence, tps et presencetps controlent respectivement cette participation, les competitions sources des temps connus, ou les deux. Les regles de periode et de saisie des temps restent appliquees. Les engagements historiques ne sont pas reecrits.

Si le chef d'equipe n'est pas du club, son club doit etre renseigne.

Si le club ne declare pas de chef d'equipe, il doit cocher explicitement une case indiquant qu'il renonce au droit de reclamation.

Cette information apparait dans le recapitulatif.

## Officiels

Le parametrage de la competition indique si les officiels doivent etre declares.

Valeurs par defaut souhaitees :

- competition departementale : officiels requis ;
- competition regionale : officiels requis ;
- competition nationale : officiels non requis.

Ces valeurs doivent rester modifiables dans le parametrage de la competition.

Pour la V1, aucun nombre minimum d'officiels n'est impose.

Les officiels doivent avoir un numero de licence.

Pendant la transition NAP sur TEST, Antoine autorise egalement l'enregistrement des officiels sans numero de licence (6 octobre 2026), selon la meme regle de champ vide et sans reprise de l'ancienne base LivePalmes.

Il faut prevoir une base reutilisable d'officiels par club.

## Nageurs

Le module s'appuie sur la base LivePalmes.

Un nageur existant est rattache au club de sa derniere competition connue, sauf changement de club en debut ou cours de saison avant toute competition.

La saison sportive va du 1er septembre au 31 aout.

Regles :

- un nageur ne peut nager que pour un club pendant une saison ;
- si le nageur a deja nage pour un club pendant la saison, il reste rattache a ce club ;
- un autre club ne peut pas l'engager sauf derogation niveau 3 ;
- si le nageur n'a pas encore nage pendant la saison, un changement de club peut etre confirme par le club ;
- cette confirmation doit etre tracee.

À la création dans l’effectif du club, la licence FFESSM est obligatoire pour un club français, quelle que soit la nationalité du nageur. Un club étranger (comité NAP 5 / CMAS) peut laisser le champ vide. La recherche par identité reste obligatoire. Une fiche existante de même identité ou une inversion du nom et du prénom bloque la création sans licence. Un numéro fourni suit le parcours habituel de vérification et de récupération.

La sélection en compétition des fiches déjà présentes suit l’arbitrage du 9 octobre. Elle accepte une fiche sans numéro enregistré.

Un nouveau nageur cree par un club est automatiquement utilisable.

## Detection des doublons nageurs

Le module doit eviter les doublons sans bloquer a tort.

La detection doit comparer notamment :

- numero de licence ;
- nom ;
- prenom ;
- date de naissance ;
- variantes proches du nom ou prenom ;
- erreurs possibles sur le mois ou l'annee de naissance.

Si un nageur ressemble fortement a un nageur existant, le club voit une alerte.

Le club peut :

- selectionner le nageur existant ;
- confirmer qu'il s'agit bien d'un nouveau nageur.

Une confirmation malgre alerte doit etre tracee.

Les alertes de doublons validees sont visibles par le niveau 3.

### Recherche NAP des noms composés — 10 novembre 2026

La vérification conserve tous les mots du nom composé et ne raccourcit que son dernier mot à six caractères pour rechercher les variantes proches : `DE FRANCO` ne devient plus `DE%`. La forme saisie et les formes séparées par espaces, tirets ou apostrophes droites/courbes sont regroupées dans la même requête (cinq plages au plus par orientation). Les deux orientations nom/prénom croisent aussi le début du prénom (trois caractères) et l'année de naissance avant la limite SQL de 201 témoins. Une particule commune ne suffit plus à produire une alerte entre deux noms composés différents. Les contrôles existants de licence, identité exacte, inversion, fusion et reprise de création restent conservés ; la tolérance aux erreurs d'année de naissance n'est pas élargie dans ce lot.

Une recherche qui dépasse encore 200 témoins affinés reste bloquée, sans création ni demande nationale automatique. Le message invite à transmettre les informations saisies à un administrateur national ; aucune limite n'est augmentée et aucun résultat tronqué n'est présenté comme une vérification complète.

Budget avant/après inchangé, hors contexte d'accès : ouverture du formulaire, zéro lecture de rapprochement ; aperçu explicite ou nouvelle vérification, quatre requêtes SQL maximum et 426 lignes retournées maximum (trois/424 pour l’import national ou l’ajout en club étranger sans licence). La création revérifie le même aperçu et conserve ses dix appels SQL maximum avec licence, contrôles et libération du verrou inclus. Le contrôle préalable de récupération reste distinct : une requête limitée à deux fiches si la licence est absente de NAP. Aucun listener, cache global, scan d'annuaire ou lecture par candidat ajouté. Pour un ajout en club sans licence, l’aperçu puis la création vérifient chacun le comité du club autorisé par une lecture de clé primaire (une ligne maximum). La recherche de récupération par licence est omise et l’insertion contrôle à nouveau le comité. Ouverture et rafraîchissement n’ajoutent aucune lecture. Les plages de noms utilisent `nageurs_clef`, les jointures les clés primaires ; les lignes effectivement parcourues dans une plage peuvent dépasser les témoins retournés. Les plans et le filtrage avant limite sont vérifiés sur MySQL 5.7 isolé avec 960 fiches fictives ; aucune mesure ni écriture dans la base NAP réelle n'est réalisée par ces tests.

## Engagements individuels

Le nombre maximum d'epreuves est defini par nageur sur la competition.

Les courses disponibles dependent :

- des courses ouvertes ;
- des categories autorisees par course ;
- du nombre maximum d'epreuves ;
- des regles de temps d'engagement.

Si un club retire un nageur de la competition, les courses individuelles et participations relais liees a ce nageur sont supprimees automatiquement.

## Temps d'engagement individuels

Cette section concerne uniquement les competitions piscine. Une competition eau libre enregistre les nageurs et leurs courses sans temps d'engagement, sans recherche dans les performances et sans controle Records/MPF.

Les temps d'engagement viennent d'abord de la base LivePalmes.

Pour chaque nageur et chaque course, le module recherche les temps compatibles avec :

- la course ;
- la periode des temps de qualification ;
- la categorie ;
- les parametres de la competition.

Si aucun temps connu n'est trouve, le comportement depend du parametrage de la course :

- engagement interdit ;
- saisie manuelle autorisee ;
- engagement autorise avec le temps par defaut 59:59.99.

Le temps par defaut est stocke sous la forme `595999`.

### Saisie manuelle

La saisie manuelle est autorisee uniquement si la course le permet.

Formats compacts acceptes :

- `5912` devient `00:59.12` ;
- `12345` devient `01:23.45` ;
- `012345` devient `01:23.45` ;
- `595999` devient `59:59.99`.

Regle d'interpretation :

- 1 a 4 chiffres : format SSCC ;
- 5 a 6 chiffres : format MMSSCC.

L'affichage final est toujours normalise en `MM:SS.CC`.

Dans le portail, cette normalisation est appliquée dès la sortie du champ et avant toute validation : les séparateurs peuvent être omis pendant la saisie, aussi bien pour une course individuelle que pour un relais.

### Controle des temps

Un temps sous le record ou la MPF applicable est bloquant.

Un temps anormalement lent declenche une alerte non bloquante.

Referentiels :

- records de France : uniquement bassin 50 m avec chronometrage electronique ;
- MPF : tous les bassins en chronometrage manuel, et bassins 25 m et 33 m en chronometrage electronique.

Les temps et records doivent venir des donnees connues dans LivePalmes. Aucune regle sportive ne doit etre inventee.

## Relais

Dans le parcours classique, le club choisit la catégorie du relais Masters. Dès que la composition est renseignée, le portail et le serveur contrôlent le cumul des âges sportifs des relayeurs : R140 de 140 à 179 ans, R180 de 180 à 219, R220 de 220 à 259 et R260 à partir de 260 ans. Un dépassement indique la catégorie qui correspond au cumul. La saisie initiale sans composition conserve son fonctionnement.

Les relais sont prevus dans la V1.

Regles :

- le club choisit la categorie du relais parmi les categories autorisees par la competition ;
- les relayeurs peuvent etre renseignes, mais ce n'est pas obligatoire avant fermeture ;
- si les relayeurs sont renseignes, la composition doit correspondre a la categorie declaree ;
- si la composition ne correspond pas, l'engagement relais est bloque ;
- apres fermeture des engagements, la categorie du relais ne peut plus etre changee ;
- plusieurs relais de meme categorie sont possibles uniquement si l'admin l'a autorise ;
- un nageur ne peut pas etre dans plusieurs relais de meme distance et meme nature ;
- un nageur peut participer a des relais differents, par exemple 4x100 SF et 4x100 SB.

Les relayeurs doivent :

- etre licencies du club ;
- etre ajoutes a la competition par le club ;
- ne pas obligatoirement avoir une course individuelle.

Le temps d'engagement relais est saisi manuellement.

Il est impossible de saisir un temps inferieur au record de France club applicable :

- junior pour les relais juniors ;
- toutes categories pour les relais seniors.

## Gestion des competitions

Dans la liste Compétitions des administrateurs régionaux et nationaux, une seule pastille est affichée selon la priorité validée : **Annulée → Résultats publiés → Engagements fermés → Engagements ouverts → Au calendrier**. Un protocole PDF effectivement publié dans les sources publiques, même sans résultats structurés, compte comme résultats publiés. Un simple journal d'import ne suffit pas : il faut des performances visibles, des relais ou des statuts sans temps de la version courante. Une suppression conserve les documents publiés, qui peuvent donc maintenir cette pastille.

L'ouverture se fonde sur l'état réel et une échéance future valide ; une échéance atteinte ferme l'affichage même si le cache indique encore ouvert. Une fermeture n'atteste pas d'ouverture antérieure. Les données absentes/incohérentes affichent « État à vérifier ». Les dates futures ne programment pas une ouverture. Les formations, stages et réunions ne reçoivent pas d'état d'engagement sportif. Les règles métier et les droits restent inchangés.

Budget NAP de cette liste : par saison, un SELECT indexé de 500 compétitions maximum et un SELECT groupé des seuls documents publics (plafond existant de 100 par compétition, 50 000 au maximum, sentinelles d'excès bloquantes). Au plus deux saisons : quatre appels SQL et 101 000 lignes retournées au plafond, hors sentinelles et vérification d'accès existante. Les tests d'existence des résultats restent indexés dans le SELECT des compétitions ; la vérification des statuts est bornée aux 15 000 lignes du journal de l'import courant (plafond existant), jamais à l'historique global ; le pointeur n'est probant que s'il reste des lignes de statut sans temps dans sa version courante non supprimée. Aucun RPC par ligne, aucune lecture Firestore sportive, aucun listener ou repli massif. Le calcul, les filtres et le rafraîchissement minute ne lisent rien ; le retour sur une liste encore valide réutilise son cache. Après import/suppression ou modification documentaire, le cache est invalidé sans lecture immédiate et rechargé une seule fois à la prochaine ouverture.

Pour une competition, un niveau 2 ou 3 peut consulter :

- les parametres ;
- les engagements par club ;
- les engagements par course ;
- les relais ;
- les officiels ;
- les statistiques ;
- les alertes ;
- les documents.

Statistiques utiles :

- nombre de clubs engages ;
- nombre de nageurs ;
- nombre de courses individuelles ;
- nombre de relais ;
- repartition par course ;
- repartition par categorie ;
- temps manuels ;
- temps anormalement lents ;
- licences completees ;
- changements de club confirmes.

Les alertes nationales de doublons valides sont visibles uniquement par le niveau 3.

La fiche de compétition administrateur comprend quatre rubriques : Paramétrage (informations générales et programme), Statistiques (vue d'ensemble, par club et par course), Documents et Suivi des envois. L'édition du programme conserve les catégories autorisées, les commandes existantes d'ajout et de retrait de courses ainsi que le déroulement des sessions. Les statistiques distinguent le temps d'engagement par défaut du chrono connu ; les lots CCI sont regroupés par type et objet sur les lignes chargées, avec les détails accessibles et des acceptations cumulées sans dédoublonnage des destinataires.

## GED de competition

Chaque competition dispose d'une GED simple.

Documents prevus :

- export TXT global ;
- PDF recapitulatif de chaque club ;
- documents publics mis en ligne par l'organisation : affiche, circulaire, reglement, note d'information, plan, résultats ou autre document utile.

Les niveaux 2 et 3 peuvent telecharger :

- le TXT global ;
- les PDF clubs.

Chaque club peut telecharger uniquement son propre PDF.

Tous les documents d'information d'une compétition publiée sont publics et accessibles sans connexion, quelle que soit la région du visiteur. Un administrateur régional peut mettre en ligne ces documents pour une compétition de sa région ; un administrateur national peut le faire pour toutes les compétitions. Les exports TXT et les PDF récapitulatifs des clubs restent privés.

L'onglet Documents présente séparément les documents publics, les documents administratifs et les fichiers techniques. Le TXT source privé des résultats du dernier import figure dans les fichiers techniques, à côté de l'export WinPalme des engagements, avec ses droits et son accès à la demande existants.

Un depot peut contenir plusieurs fichiers. Les formats PDF, bureautiques, images et ZIP sont acceptes dans la limite de 2 Mo par fichier et de 20 documents actifs par competition. Un administrateur national peut dépasser 2 Mo après confirmation explicite, jusqu’au plafond technique de 10 Mo. La limite est vérifiée côté serveur à partir du droit national authentifié, pour les ajouts et remplacements. Les documents déjà publiés ne sont ni retirés ni tronqués par ce changement. Le titre est obligatoire ; la categorie et une description facultative facilitent la consultation. L'identite de l'auteur est visible uniquement par les administrateurs regionaux et nationaux.

Le remplacement du fichier d'un document conserve son chemin et son jeton de téléchargement : son URL publique reste donc stable.

La GED conserve seulement la derniere version des documents. Un remplacement supprime l'ancien fichier et une suppression ne produit pas de notification.

## Exports et PDF

### Export TXT

L'export TXT global contient les engagements de la competition.

Dans le TXT piscine WinPalme, le troisième champ des lignes `REL` des relais Masters contient la lettre du relais (`H` hommes, `F` femmes, `X` mixte) suivie de la tranche d’âge (140, 180, 220 ou 260). Par exemple, la catégorie `R220` donne `H220`, `F220` ou `X220`. Le téléchargement et la pièce jointe de clôture utilisent le même générateur.

Format des officiels confirmé par Antoine le 8 novembre 2026 : piscine et eau libre utilisent le même enregistrement E-NAP `OFF;nom;prénom;code club;date;` à six champs, date `JJ/MM/AAAA` ou vide. Exporter les déclarations de la compétition déjà chargées, dans leur ordre natif et leur bloc fédéral, après nageurs/relais et avant `CEQ` ; les nageurs eau libre sans épreuve restent avant les officiels. Aucun grade, licence ou identifiant ajouté. Les rôles cumulés et liens natifs distincts sont conservés sans déduplication entre `NAG`, `OFF` et `CEQ`. Téléchargement manuel et préparation du TXT envoyé partagent le sérialiseur ; aucun accès aux données supplémentaire ni réécriture des pièces jointes déjà préparées.

Complément explicitement demandé le 8 novembre : la date `OFF` conserve les composantes stockées même invalides, sans conversion `Date` ni correction de base : `0000-00-00` devient `00/00/0000`, `2000-00-00` devient `00/00/2000`, `2000-02-31` devient `31/02/2000`. Une valeur réellement absente reste vide ; une autre forme présente reste dans le champ avec l'échappement TXT existant, sans effacement silencieux. Le lecteur conserve une valeur source dédiée uniquement lorsque la date normalisée de l'officiel l'avait perdue. Les dates utilisées par les interfaces/PDF, les nageurs, chefs d'équipe, âges, catégories et qualifications restent inchangées. Piscine/eau libre et préparation manuelle/automatique partagent ce traitement réservé à OFF ; zéro lecture supplémentaire.

Le format exact sera fourni plus tard.

L'export piscine conserve le format WinPalme existant. Le téléchargement manuel NAP eau libre est ouvert à toutes les compétitions eau libre NAP, avec les mêmes contrôles de droits, de source et de format. Le retrait des restrictions TEST/Andernos est autorisé le 27 octobre ; publication TEST et validation utilisateur sont suivies dans EVOLUTIONS.md, avant toute future publication PROD. Le format conserve les conventions existantes : codes attestés par les exemples Jumièges/Beaumont, première référence native du programme pour les courses classiques, référence vide pour les 150 m élimination et le relais 4 × 1 000 SB mixte. Les temps exportés sont 000001 en individuel et 595999 en relais ; les données natives restent inchangées. Toute course hors correspondances validées bloque le fichier. Pour le relais mixte 4 × 1 000 SB, le marqueur technique natif NAP-0 devient XSE dans le seul téléchargement manuel ; une autre catégorie native non raccordée bloque le fichier. Les abréviations de clubs ne sont pas des clés uniques : chaque bloc CLU conserve son numéro fédéral et son abréviation, y compris deux CPC de numéros fédéraux différents, sans fusion ni alias inventé. Les catégories individuelles sont calculées depuis la date de naissance et l’année de fin de saison (saison du 1er septembre au 31 août), avec les catégories existantes, sans choix Seniors/Masters distinct. Le WID du téléchargement manuel est reconstruit selon la convention e-NAP vérifiée : code du comité organisateur natif + date AAAAMMJJ + identifiant natif de compétition ; Jumièges donne CNNP202606274982. Une lecture par clé primaire vérifie comité/date/identifiant ; comité inconnu ou fiche modifiée bloque le fichier. La validation du TXT Andernos est conservée sans déduire une validation des autres formats eau libre. Le correctif demandé le 27 octobre prépare aussi le TXT eau libre à la clôture vers le contact informatique déclaré, avec le sérialiseur et les contrôles de format existants ; publication spécifique et état de déploiement dans NOTIFICATIONS_COMPETITIONS.md. Ce parcours de clôture est distinct du téléchargement manuel ; le présent retrait de restrictions ne modifie ni ses mails ni ses destinataires.

Il doit etre :

- genere automatiquement a la fermeture des engagements ;
- envoye par mail au responsable informatique ;
- telechargeable dans la GED par les niveaux 2 et 3.

### PDF club

Tous les nageurs inscrits figurent dans le PDF, même sans course individuelle ni relais. Les nageurs sans course individuelle sont présentés dans un tableau complémentaire : « Aucune course engagée » ou « Relais uniquement » selon leur participation déclarée, sans attribution automatique d'un statut de remplaçant. Le forfait nageur est compté une seule fois par inscrit ; seules les courses individuelles et les équipes de relais effectivement engagées produisent les frais correspondants.

Le PDF club est genere :

- a la demande ;
- a la fermeture des engagements.

Il contient :

- chef d'equipe ou renonciation ;
- officiels si requis ;
- nageurs ajoutes a la competition ;
- courses individuelles ;
- relais ;
- frais indicatifs ;
- pour une competition nationale ou internationale, QR code du groupe WhatsApp des chefs d'equipe et lien cliquable lorsqu'il est renseigne ;
- lien « Payer sur HelloAsso » cliquable dans la ligne Paiement lorsque l’adresse est renseignée, ou mention d’attente ;
- rappel du paiement avant la fin de la premiere journee ;
- rappel du surplus forfaitaire de 50 euros si paiement tardif ;
- mention que le recapitulatif est sous reserve de modifications ulterieures.

A la fermeture des engagements, le PDF est envoye a toutes les adresses mail admin du club.

Apres reouverture puis nouvelle fermeture, les documents sont regeneres et les mails sont renvoyes.

## Notifications mail

Contenus harmonisés le 20 octobre 2026 : les cinq mails de compétition (ouverture, récapitulatif club à la fermeture, documents, export WinPalme et officiels) rappellent le lieu, l’adresse et la ville disponibles, sans inventer une adresse absente. Les dates sont écrites en toutes lettres et la clôture indique le jour et l’heure de Paris, par exemple « jeudi 5 novembre 2026 à 23h59 ». Signature : « Nage avec Palmes FFESSM ». Destinataires, pièces jointes, règles de paiement et déclenchements restent inchangés ; aucune réécriture des mails déjà préparés.

Optimisation approuvée le 25 octobre 2026, sur TEST sans mail réel : les contenus identiques d'ouverture et de documents sont envoyés en CCI par lots de 50 adresses ; la clôture regroupe les administrateurs éligibles d'un même club avec son seul PDF, avec division de sécurité au-delà de 50 adresses. Les préférences restent individuelles, vérifiées avant SMTP. Le pied de mail commun renvoie vers Mon compte sans lien personnel. Les documents notifiés dans les cinq minutes suivant le premier dépôt sont regroupés sans décaler l'échéance ; les fichiers restent immédiatement publics. Les tâches persistantes sont déclenchées par l'action serveur. Évolution autorisée le 27 octobre : programmer aussi la clôture à sa date limite, la reprogrammer lorsque cette date change dans LivePalmes, et réduire le contrôle périodique NAP à un secours horaire. Les échéances lointaines utilisent des tâches intermédiaires sans mail ; une tâche obsolète ne peut pas envoyer. Les événements historiques ne sont ni migrés ni rejoués. Voir [le fonctionnement, le budget, l'activation et les preuves TEST](NOTIFICATIONS_COMPETITIONS.md). La bibliothèque documentaire nationale conserve son circuit distinct. Validation utilisateur de la nouvelle version regroupée attendue avant PROD.

### Ouverture des engagements

Lors de l'ouverture des engagements :

- competition nationale : notification a tous les clubs ;
- competition regionale ou departementale : notification aux clubs de la region concernee.

### Fermeture des engagements

A la fermeture :

- le responsable informatique recoit l'export TXT ;
- lorsque la declaration des officiels est requise, le responsable juge recoit un PDF unique regroupant tous les officiels, classe par club puis par nom et prenom, avec leur date de naissance et leur numero de licence ; aucun PDF ni courriel n'est prepare lorsque les officiels ne sont pas requis ;
- chaque club engage recoit son PDF recapitulatif ;
- le PDF est envoye a toutes les adresses mail admin du club.

### Mise en ligne de documents

Lors d'un ajout ou d'un remplacement, l'administrateur peut choisir d'informer les clubs. Un depot groupe produit un seul courriel recapitulatif par destinataire, sans piece jointe, avec la liste des documents et un lien vers la competition.

- competition nationale : notification a tous les administrateurs actifs des clubs ;
- competition regionale ou departementale : notification aux administrateurs actifs des clubs de la region organisatrice et des regions invitees.

Les fichiers possedent une URL publique et sont diffusés dans la fiche du calendrier public dès leur dépôt sur un événement.

L'adresse d'expedition souhaitee est :

```text
livepalmes@nap-ffessm.fr
```

La configuration technique d'envoi mail sera definie plus tard.

## Reouverture des engagements

Un niveau 2 ou 3 peut rouvrir les engagements selon son perimetre.

Regles :

- niveau 2 : competitions departementales ou regionales de sa region ;
- niveau 3 : toutes les competitions.

La reouverture doit etre tracee.

Apres nouvelle fermeture :

- l'export TXT est regenere ;
- les PDF clubs sont regeneres ;
- le PDF consolide des officiels est regenere et renvoye au responsable juge ;
- les mails sont renvoyes ;
- la GED conserve seulement la derniere version.

## Tracabilite

Les actions sensibles doivent etre tracees :

- validation d'une demande d'acces ;
- creation directe d'un acces ;
- desactivation d'un acces ;
- creation ou modification d'une competition ;
- modification impactant des engagements existants ;
- ouverture et fermeture des engagements ;
- reouverture des engagements ;
- action niveau 3 effectuee comme un club ;
- creation d'un nageur ;
- confirmation de changement de club ;
- confirmation de creation malgre alerte doublon ;
- saisie d'un temps manuel ;
- generation des PDF ;
- generation de l'export TXT ;
- envoi ou tentative d'envoi mail.

## Confidentialite

Un club ne voit que ses propres engagements.

Il ne peut pas consulter :

- les nageurs engages par les autres clubs ;
- les relais des autres clubs ;
- les officiels des autres clubs ;
- les statistiques detaillees des autres clubs.

Les niveaux 2 et 3 peuvent consulter les engagements selon leur perimetre.

## Points techniques sensibles

Les sujets suivants devront etre valides avant implementation :

- modele Firestore final ;
- regles de securite Firestore ;
- integration avec les droits existants ;
- generation PDF ;
- generation TXT ;
- stockage des documents de GED ;
- envoi mail depuis `livepalmes@nap-ffessm.fr` ;
- declenchement automatique a la fermeture des engagements ;
- controle fiable des records et MPF ;
- detection de doublons nageurs ;
- performance des recherches dans la base de performances.

## Points reportes apres V1

Sont volontairement reportes :

- quotas automatiques d'officiels selon le nombre de nageurs ;
- paiement integre dans LivePalmes ;
- facturation LivePalmes ;
- versioning complet des documents de GED ;
- format definitif de l'export TXT ;
- regles avancees de derogation sportive ;
- statistiques avancees multi-saisons.

## Etat actuel et prochaines etapes

Le socle decrit dans ce document est maintenant integre au Portail LivePalmes. La phase actuelle consiste a :

- finaliser les parcours existants ;
- les tester avec les differents profils et perimetres ;
- corriger les ecarts constates ;
- ameliorer progressivement l'ergonomie et la fiabilite ;
- ajouter seulement les petits modules complementaires confirmes par l'usage.

Les fonctions presentes dans le code et les tests constituent la reference technique de l'etat reel. Les elements explicitement reportes restent hors du perimetre operationnel tant qu'ils n'ont pas ete developpes et valides.
