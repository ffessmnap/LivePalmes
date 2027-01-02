# Accès des clubs et annuaire des administrateurs Multisport — TEST

<!-- description: Contrats de la vague 4 pour l’annuaire régional, les demandes, les invitations et les notifications préparées. -->

## Identité et périmètre

Un compte est identifié par son UID Firebase. Un nouveau responsable crée d’abord son compte TEST et fait vérifier son adresse, puis dépose sa demande ou accepte une invitation. Un compte déjà connu utilise sa connexion habituelle. Le service vérifie le jeton et sa révocation. Un profil NAP existant inactif reste refusé. Un compte propre au Multisport peut utiliser ses nouveaux parcours sans fiche NAP artificielle, après vérification de son adresse. Les anciens endpoints NAP et leurs contrôles restent inchangés.

L'administrateur général historique garde son rôle de transition. Un administrateur général Multisport effectif peut superviser les nouveaux dossiers. Les nationaux et régionaux Multisport voient et traitent les demandes de leurs périmètres. Les anciens rôles nationaux/régionaux NAP peuvent consulter l’annuaire historique de leur seule discipline et région autorisées. Cette lecture ne reprend aucune habilitation historique ni autorisation de mutation Multisport.

## Annuaire des administrateurs

La vue affiche les régions et les disciplines autorisées, y compris les cellules sans responsable. Chaque cellule montre les responsables dont l’identité Firebase reste utilisable, avec nom, adresse et provenance Multisport ou NAP historique. Les rôles historiques régionaux sont lus à partir du profil NAP actif, avec contrôle du code de région et de l’identité Firebase. Une ambiguïté régionale est signalée au niveau compétent. Un responsable disposant de plusieurs rôles apparaît dans chaque périmètre concerné, sans doublon dans la même cellule. Les lectures Auth sont groupées par lots de 100 et le périmètre est déterminé côté serveur.

## Demandes et routage

Le demandeur choisit un club du référentiel puis une discipline pilote ou ouverte. Son UID et son adresse vérifiée sont récupérés côté serveur. Un seul dossier ouvert existe par compte et club. Le club conserve son identité commune et la discipline choisie sert au routage.

Le territoire est lu dans le référentiel commun, avec repli sur la référence géographique NAP du même club lorsqu’elle est confirmée, sans reprendre les droits NAP. Les préfixes des numéros fédéraux présentent des correspondances multiples avec les régions dans l’extraction existante ; aucune déduction automatique n’est faite à partir de ces préfixes. Lorsque le territoire est inconnu, la demande passe au niveau national de sa discipline puis au niveau général si nécessaire. Pour un territoire reconnu, le premier niveau est régional. Les destinataires sont les habilitations Multisport effectives, complétées par les administrateurs généraux historiques dans le dernier relais. Les comptes suspendus et adresses non vérifiées hors profil NAP connu sont écartés. Le demandeur ne reçoit pas sa propre demande en qualité de décideur.

Les responsables nationaux et généraux peuvent également superviser les demandes en attente de leur périmètre. Une validation est réservée au niveau compétent et un refus exige un motif. Le serveur recontrôle l’autorité et l’identité du demandeur. La décision et l’habilitation club commune sont inscrites dans une même transaction. Une demande approuvée ne supprime aucun autre droit.

## Invitations

Un administrateur de club Multisport effectif peut inviter un autre responsable de ce même club. L’invitation vaut sept jours et ne peut être acceptée que par un compte Firebase à l’adresse vérifiée exacte. Le jeton aléatoire est partagé par un lien personnel dont le fragment n’est pas envoyé dans les URL serveur ; la base conserve seulement son empreinte. Le responsable peut copier le lien ou le texte du message. L’acceptation vérifie que l’invitant reste habilité, attribue le droit club et journalise l’opération dans la même transaction. Les invitations du club sont visibles de ses responsables et de l’administration générale, qui peuvent retirer une invitation en attente. Une invitation expirée peut être renouvelée. L’attribution d’autres clubs ou d’autres rôles reste distincte.

Le retrait du dernier administrateur durable d’un club contrôle désormais aussi l’existence d’un autre responsable effectivement actif dans Firebase, en complément des habilitations MySQL. Un successeur suspendu ou supprimé ne satisfait pas ce contrôle.

## Notifications et sécurité du pilote

Les destinataires, sujets et textes des courriels de demandes et décisions sont enregistrés dans une file privée, dédoublonnée par adresse et événement. La publication TEST ne branche pas de transport SMTP ni de planificateur. L’invitation ne déclenche aucun mail automatique et son lien peut être copié par le responsable ; la file conserve seulement un message préparé sans le jeton. L’envoi automatique demande un circuit dédié, une identité d’expédition qualifiée, le traitement des livraisons incertaines et un mécanisme protégé de remise du lien d’invitation. Le courriel de vérification Firebase est déclenché par l’utilisateur lorsqu’il crée un compte ou demande de le vérifier. Les tests emploient des fixtures et aucun courriel réel n’est envoyé par la recette.

## Structures et intégration

La migration additive 006 crée `ms_access_cases`, `ms_access_case_events` et `ms_access_case_notifications`. Les anciens comptes, habilitations, clubs, disciplines et journaux sont réutilisés. Les opérations portent un identifiant unique, une version et un historique immuable, y compris les confirmations répétées et les documents expirés. Les anciennes routes acceptent le schéma 006 en préparation et appliqué ; les seules routes `workflows/` exigent 006 appliquée. Les deux services TEST existants sont mis à jour avant la DDL. Les autorisations HTTPS historiques, Firebase et NAP restent distinctes.

Les tests de recette couvrent les périmètres régionaux et disciplinaires, les régions vides, la lecture historique NAP, les relais, les dossiers en double, le refus hors périmètre, la décision concurrente/rejouée, la vérification d’adresse, le lien invalide/expiré, l’invitant désactivé, le retrait d’invitation, le journal et la conservation des données natives. La reprise effective des habilitations NAP et la qualification des territoires des clubs sans référence confirmée restent des étapes distinctes.
