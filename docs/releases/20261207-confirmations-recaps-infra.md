# Confirmations de corrections et récapitulatifs — dossier Infra

<!-- description: Préparation et décision PROD, validations TEST et liaisons SMTP de la livraison du 7 décembre 2026. -->

**Livraison réalisée le 7 décembre 2026.** Antoine a validé et autorisé dans Infra le candidat commun `8192fca6`, qui inclut aussi l’accueil et les dernières évolutions du Direct public. La publication a vérifié les 16 sources, les six liaisons du seul résolveur, les 104 révisions conservées et la version Hosting `a252efb9b7b344f0`. La préparation du candidat antérieur est conservée ci-dessous. [Registre du lot commun](EVOLUTIONS.md#portail-accueil-et-direct--lot-commun-en-prod-le-7-décembre-2026) · [Publication PROD vérifiée](https://github.com/ffessmnap/LivePalmes/actions/runs/47933565916).

**Préparation initiale du 7 décembre 2026.** Antoine avait validé TEST et demandé la préparation du passage en PROD du candidat `d5c2465dd98722769c4ac81c80801f1535ddfa9f`. La référence de départ était `b416f55499eec85a49a00699fd205659eb699774`, Hosting `sites/livepalmes/versions/1dec7c147a895559`. [Dossier issu des deux validations](https://github.com/ffessmnap/LivePalmes/actions/runs/47877643034)

## Contenu validé

- **Portail.** La case de notification commande la confirmation au demandeur d’une correction de fiche nageur ou officiel. Pour le rappel 24 h avant la clôture des engagements et le récapitulatif de clôture des clubs, l’organisateur et l’informatique figurent uniquement en adresses de réponse. L’envoi dédié du TXT WinPalme à l’informatique est conservé. Un mail de confirmation a été reçu dans la boîte de recette le 7 décembre à 17 h 51. Les destinataires des rappels et récaps et la pièce jointe ont été contrôlés sur données fictives. [Application](https://github.com/ffessmnap/LivePalmes/pull/1255) · [TEST commun](https://github.com/ffessmnap/LivePalmes/actions/runs/47871466709) · [Vérification finale](https://github.com/ffessmnap/LivePalmes/actions/runs/47872534903)
- **Direct.** Le même candidat contient la détection et l’affichage de la première ligne du bassin et le guide associé. Antoine a validé cette évolution séparément le 7 décembre. Les deux validations couvrent les treize fichiers applicatifs du diff complet, sept pour les mails et six pour le Direct. [Validation du Direct](https://github.com/ffessmnap/LivePalmes/pull/1253)

## Périmètre technique proposé

Les deux contrôles concordent sur les 120 fonctions installées. Ils sélectionnent les mêmes 16 fonctions que sur TEST et conservent les 104 autres. Le retrait du résolveur de la liste d’exceptions propre à TEST expliquait l’écart initial. La CI de l’outillage a réussi. [Correction](https://github.com/ffessmnap/LivePalmes/pull/1257) · [CI intégrée](https://github.com/ffessmnap/LivePalmes/actions/runs/47877591580) · [Diagnostic et sélection complète](https://github.com/ffessmnap/LivePalmes/actions/runs/47877632913)

| Portée | Fonctions |
| --- | --- |
| Sept fonctions soumises au circuit sensible | `closeDueEngagementCompetitions`, `notifyEngagementCompetitionDocuments`, `processNapCompetitionNotifications`, `processNapNotificationTask`, `resolveEngagementAccessRequest`, `resolveEngagementSwimmerChangeRequest`, `submitEngagementAccessRequest` |
| Neuf autres fonctions dont les dépendances changent | `grantEngagementQualificationException`, `listAccessUserDeletionRequests`, `listEngagementAccessRequests`, `listEngagementSwimmerChangeRequests`, `processEngagementQualificationJob`, `requestAccessUserDeletion`, `requestEngagementClubSwimmerChange`, `resolveAccessUserDeletionRequest`, `updateEngagementCompetition` |

**Un seul changement de configuration est proposé.** Sur `resolveEngagementSwimmerChangeRequest`, conserver la liaison NAP existante et ajouter les six références du service PROD `processNapNotificationTask` avec leurs sélecteurs de version existants. La découverte protégée confirme le même compte d’exécution, le droit de l’utiliser et les permissions contrôlées pour Hosting et les sources. Elle a lu uniquement les métadonnées des liaisons. [Découverte PROD en lecture seule](https://github.com/ffessmnap/LivePalmes/actions/runs/47877960607)

Les six références sont `LIVEPALMES_MAIL_FROM`, `LIVEPALMES_SMTP_HOST`, `LIVEPALMES_SMTP_PORT`, `LIVEPALMES_SMTP_SECURE`, `LIVEPALMES_SMTP_USER` et `LIVEPALMES_SMTP_PASS`.

## Décision proposée à Infra

L’accord demandé porte sur le candidat ci-dessus, Hosting, les sources et labels des 16 fonctions et les six liaisons du seul résolveur. Le périmètre exclut tout changement IAM, toute nouvelle valeur de secret, toute intervention sur une compétition ou une fiche réelle, tout envoi de recette en PROD et toute modification des réglages d’activation ou de la planification des mails.

Le dossier officiel conserve les deux validations et attend l’accord ciblé et la revue backend. Le circuit standard refuse les sept fonctions sensibles et la modification de déclaration dans `functions/index.js`. Infra doit borner le circuit de publication à ce périmètre et faire réussir le précontrôle et les prérequis du plan exact. La découverte en lecture seule atteste les capacités existantes.

Avant publication, le circuit devra comparer l’état frais à la référence et vérifier la sauvegarde chiffrée des archives, labels, liaisons du résolveur et version Hosting. Il devra contrôler les 16 révisions et les 104 fonctions conservées avant de publier Hosting, puis vérifier les fichiers servis. Un retour arrière devra restaurer les sources et labels sauvegardés, la liste initiale des liaisons du résolveur et la version Hosting de référence, sur accord distinct.
