# Administration des habilitations Multisport — première tranche TEST

<!-- description: Contrats de raccordement Firebase/MySQL, périmètres, parcours et garanties de la première tranche comptes/habilitations. -->

## Identité et autorité

La connexion Firebase TEST existante est utilisée sans modification des comptes, mots de passe, MFA, claims ou documents NAP. Chaque requête vérifie le jeton et sa révocation, puis le profil `users/{uid}` actif. L'administration historique NAP et ses services conservent leurs contrôles et leurs sources. Les chemins Multisport existants clubs et disciplines restent autorisés par le `admin.full` Firebase explicite, sans repli sur un UID historique.

La première tranche enregistre les habilitations Multisport dans les tables `ms_accounts`, `ms_capabilities`, `ms_role_profiles`, `ms_role_profile_versions`, `ms_role_capabilities` et `ms_access_grants` déjà créées. Le journal de changements est ajouté par migration 005. Un compte connecté actif peut consulter son propre contexte, qu'il dispose ou non d'habilitations Multisport. L'annuaire privé des comptes et l'attribution/retrait des habilitations restent accessibles aux administrateurs généraux Firebase actuels. Un nouveau droit MySQL ne donne aucun accès automatique aux écrans NAP ou aux anciens services Multisport. Les profils et délégations MySQL seront raccordés aux nouveaux modules lorsqu'ils seront activés et validés, avec bascule explicite par périmètre. Les invitations, demandes d'accès, création et suspension Firebase, délégations de compétition et profils NAP spécialisés sont des étapes distinctes.

## API et coûts de lecture

Toutes ces routes sont rattachées au service TEST d'administration existant sous `/api/multisport/admin/access/`, avec contrôle de l'origine pour POST, réponse sans cache et aucune modification du droit d'invocation. Le corps d'une mutation ne contient ni acteur ni capacité fournie par le navigateur.
Une lecture bornée du registre SQL sur chaque nouvelle route vérifie que 005 reste appliquée, y compris si le service a déjà ouvert son pool. Les anciens parcours ne font pas cette lecture supplémentaire.

| Route | Autorité | Budget de lecture externe |
| --- | --- | --- |
| GET `me` | Compte Firebase actif, son UID uniquement | Vérification du jeton et du profil ; compte MySQL et habilitations regroupées, aucune requête par ligne. |
| GET `accounts` | Admin général Firebase actif | 26 profils Firestore maximum par page, ou recherche exacte email/UID ; synthèse des habilitations MySQL en lot de 25. Une recherche par UID sans profil peut vérifier en plus le compte MySQL existant. |
| GET `accounts/{uid}` | Admin général Firebase actif | Un profil Firebase et une lecture Auth cible ; compte et habilitations MySQL regroupés. |
| GET `options` | Admin général Firebase actif | Catalogue fixe de rôles, disciplines bornées à 64 et régions bornées à 256. Clubs recherchés via annuaire existant. |
| POST `accounts/{uid}` | Admin général Firebase actif, réévalué côté service | Cible Firebase vérifiée ; contrôle des références et droits dans la transaction MySQL, journal atomique. |

Le statut affiché dans la liste est celui du profil NAP ; le statut réel Firebase Auth est vérifié lors de l'ouverture d'une fiche ou avant une attribution. Une absence de profil actif ou un compte Auth désactivé empêche l'attribution. Le retrait d'un droit existant reste possible sous réserve des protections du serveur. Si l'identité Firebase et son profil ont été supprimés, une recherche exacte de l'ancien UID permet encore de consulter les droits MySQL et de les retirer. Le compte MySQL ne remplace ni le profil de connexion ni son statut. La recherche d'email utilise l'identité Auth existante ; aucun annuaire ne synchronise les adresses vers MySQL.

## Transition de données et vérification

Le lecteur de consultation et le service d'administration TEST doivent accepter le nouveau journal 005 (préparation/appliqué) durant la migration, tout en conservant leurs routes existantes. Seul le service des habilitations exige la migration appliquée. Les régions sont à référencer à partir des sources NAP qualifiées, sans modifier les clubs natifs ni produire de droits automatiquement. La proposition de mapping NAP est relue avant toute reprise réelle, et ne crée aucun droit PSP implicite. La première installation du référentiel puis les écritures fictives ou réelles sur les habilitations sont des opérations distinctes du déploiement de code.

Scénarios de recette : un compte sans droit ne voit que sa propre fiche ; un ancien admin général continue d'accéder au référentiel ; deux rôles de disciplines différentes ne s'additionnent pas pour une opération hors périmètre ; administration de deux clubs, retrait d'une seule habilitation, expiration, version en conflit, demande rejouée, compte Firebase désactivé, NAP et accès directs historiques conservés. Les tests de droits utilisent des profils fictifs et une base MySQL isolée. La validation distante se déroule sur TEST uniquement, après verrouillage du circuit et accord de recette des comptes fictifs si nécessaire.

## Suite du lot

1. Qualifier les territoires rattachés aux clubs et le choix des destinataires des demandes selon le rôle régional, national puis général. Définir l'accès d'un compte exclusivement Multisport sans profil NAP artificiel.
2. Adapter les demandes d'accès et leur suivi depuis les briques NAP existantes. Ajouter un dossier versionné, des décisions et des notifications dédoublonnées ; les tests n'envoient pas de messages réels.
3. Créer le parcours d'invitation et de rattachement à un compte Firebase existant ou nouveau, avec reprise en cas d'interruption entre Firebase et MySQL. Un compte existant conserve ses autres habilitations.
4. Finaliser les remplacements d'administrateurs de club, la suspension, la réactivation et les journaux filtrés par périmètre. Le contrôle du remplacement vérifie actuellement la présence d'un autre administrateur durable actif dans MySQL. Avant les usages réels, vérifier également son état Firebase effectif et coordonner les suppressions de compte. Les opérations Firebase de NAP actuelles réécrivent leurs profils et claims ; les réutiliser seulement après adaptation et validation du périmètre Multisport.
