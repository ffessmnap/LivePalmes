# Espace des responsables de club Multisport — première tranche

<!-- description: Contrats de gestion des clubs propres au responsable Multisport, habilitation transactionnelle, données et limites de transition NAP. -->

## Parcours et périmètre

Après connexion Firebase TEST, le titulaire d’une habilitation Multisport de club effective accède à **Mes clubs**. Le serveur fournit uniquement les clubs de cette personne. Une personne cumulant l’administration générale historique et un droit club dispose également de l’entrée Mes clubs dans son interface générale. La fiche réutilise le contrat et l’éditeur de l’[administration du référentiel des clubs](CONTRAT-ADMIN-CLUBS.md).

- Consulter les coordonnées privées du club, les modifier et choisir leur visibilité. Le nom, le sigle, le numéro fédéral, le pays, le territoire et les références historiques sont protégés.
- Activer les disciplines Multisport en statut pilote ou ouvert. La mise en sommeil reste disponible uniquement avec une couverture complète et transactionnelle des engagements à venir et en cours. Aucun adaptateur d’engagements réel n’est raccordé.
- Consulter les responsables effectifs du club et ses invitations, avec pagination. La disponibilité d’un responsable tient aussi compte de son compte Firebase et de son éventuel profil LivePalmes, comme l’annuaire régional.
- Créer ou retirer une invitation dans le module existant Demandes et invitations. Aucun courriel automatique supplémentaire n’est déclenché par cet espace.

Les rattachements NAP et leurs données natives restent dans le parcours NAP actuel. Les coordonnées modifiées dans le référentiel commun et leurs options de visibilité seront reprises par le socle Multisport ; la visibilité publique NAP actuelle ne change pas.

## API privée

Toutes les routes sont dans le service d’administration TEST, avec les mêmes contrôles de session, d’origine, de format, de taille de commande et de cache privé. L’UID de l’acteur vient du jeton Firebase contrôlé côté serveur. Un profil Firebase désactivé bloque l’accès. Les nouveaux comptes propres à Multisport peuvent utiliser le service lorsqu’ils disposent réellement de leur droit SQL.

| Route | Contrat |
| --- | --- |
| GET /api/multisport/admin/club-space | ClubSpaceList, clubs administrés, au plus 128, déduits des habilitations effectives. |
| GET /api/multisport/admin/club-space/{id} | ClubAdminDetail, fiche commune privée. |
| POST /api/multisport/admin/club-space/{id} | ClubAdminMutation, résultat ClubAdminReceipt. |
| GET /api/multisport/admin/club-space/{id}/responsibles?cursor=... | ClubSpaceResponsiblePage, au plus 25 responsables utilisables, prochain curseur décimal de grant. |
| GET /api/multisport/admin/club-space/{id}/invitations?cursor=... | ClubSpaceInvitationPage, au plus 25 invitations, prochain curseur UUID. |

Les deux listes de détail sont paginées par clé et filtrées au préalable sur le club autorisé. Une invitation contient son adresse de contact, son état, ses dates de création et d’échéance. Le jeton, son empreinte et les détails de livraison ne font partie d’aucune réponse. Les invitations en attente dont la date est passée apparaissent expirées sans écriture implicite. Les responsables dont le compte de connexion est inutilisable ne sont pas publiés. Une page de responsables peut donc être vide avec une page suivante disponible.

Un compte sans droit club effectif reçoit 403. Les autres clubs, même lorsqu’un identifiant est connu, reçoivent le même refus. Les anciens endpoints généraux restent soumis à leur contrôle d’administration historique. Les paramètres des routes sont stricts.

Le moteur contrôle la capacité `ms.club.manage` pour le périmètre exact `{type:'club',clubId}`. Le droit club permet de gérer les coordonnées et d’activer des disciplines autorisées, même si aucune discipline n’est encore active. Une habilitation d’une autre nature ne s’ajoute pas artificiellement au périmètre club.

## Transactions et journal

L’éditeur club effectue le contrôle du droit SQL dans la transaction de lecture ou d’écriture. Lors d’une écriture, il acquiert d’abord le verrou commun du moteur d’habilitations puis la ligne du club. Une révocation concurrente doit donc attendre la fin d’une écriture déjà autorisée ; toute écriture après le retrait échoue.

Les contrôles de version, l’idempotence, le journal et les protections du référentiel général sont réutilisés. La provenance des coordonnées modifiées est `club` dans ms_club_field_provenance (UID et UUID de la commande). ms_club_changes distingue l’origine de ce parcours par `multisport-club/v1`. Une opération déjà exécutée dans un autre espace ne peut pas être rejouée avec le même UUID.

L’autorisation et les écritures sont locales au nouveau référentiel dans cette tranche ; aucune projection NAP ni mutation de droit historique n’est ajoutée.

## Coût estimé

Chaque route vérifie le jeton, lit au plus un profil Firestore et vérifie le journal des migrations SQL avant d’utiliser le service. Une connexion froide qualifie aussi l’identité du serveur, TLS et le schéma (jusqu’à trois requêtes SQL supplémentaires une seule fois). Au démarrage, le client utilise le contexte d’habilitations existant ; l’écran n’effectue aucune requête supplémentaire avant l’ouverture de Mes clubs.

- Liste de mes clubs : un appel HTTP et jusqu’à sept requêtes SQL d’autorisation (compte, heure, grants, catalogue groupé, liens actifs groupés), au plus 128 grants et 64 disciplines par club. Aucun chargement de l’annuaire fédéral.
- Fiche d’un club : le même contrôle puis les deux requêtes indexées du service existant (un club par identifiant, 64 disciplines au maximum).
- Responsables et invitations : chargement volontaire de deux endpoints, en parallèle. Chaque endpoint refait le contrôle SQL. Les responsables utilisent ensuite une requête filtrée par club (26 lignes utiles au maximum pour paginer), une lecture Firestore groupée de 25 profils et un appel Firebase Auth groupé de 25 comptes. Les invitations utilisent une requête filtrée par club et curseur (26 lignes utiles au maximum).
- Écriture de coordonnées : contrôle verrouillé du droit, jusqu’à cinq requêtes de plus pour le verrou catalogue, puis jusqu’à cinq requêtes pour la mutation et son journal. Une seule relecture du détail après réussite.
- Écriture de discipline : même contrôle. Le service existant vérifie la discipline et son rattachement puis modifie le lien, la version du club et son journal. Un contrôle d’engagements est nécessaire uniquement pour une mise en sommeil couverte.

Les recherches sont bornées par club, compte ou petit catalogue, sans requête par ligne. Le staff ne se charge qu’à l’ouverture du volet correspondant. Le retour à la liste réutilise les clubs déjà chargés tant que l’utilisateur n’effectue pas une actualisation.

## Vérification

Les tests Node contrôlent les routes, les origines, les comptes absents ou désactivés et les paramètres. Une fixture MySQL locale jetable vérifie les droits réels, la provenance, les refus NAP, la pagination des invitations, les réponses privées, le retrait concurrent et la table NAP inchangée. Le navigateur synthétique vérifie le parcours complet sur ordinateur et mobile sans requête externe. Ces contrôles n’effectuent aucune publication ni mutation d’une base distante.
