# Historique de la nage avec palmes

<!-- description: Préparation des archives, aperçu de l’historique et premier lot NAP vérifié en environnement isolé. -->

La fiche nageur affiche les Records et MPF issus de son lecteur habituel. Le bilan Équipes de France indique aussi le nombre de sélections pour les nageurs sélectionnés sans médaille. Sur TEST, la fiche réunit les vues Chronos et Palmarès. Le paramètre `palmares=demo` conserve la démonstration fictive. L’aperçu local utilise les résultats réels.

## Mise à jour de l’aperçu

Le fichier `historique.json` est une version des données issues du dépouillement local. Le registre des rapprochements reste dans le dossier de travail privé. Chaque entrée contient l’identifiant public NAP, les noms vérifiés, le sexe et l’année de naissance. Un rapprochement ambigu doit être résolu avant réexport. Une identité historique conserve sa fiche même quand aucun identifiant NAP n’est connu.

Pour actualiser le lot, produire l’aperçu Web depuis le projet de dépouillement, puis exécuter depuis la racine de LivePalmes.

```text
python tools/preparer-historique-nap.py chemin/vers/apercu-web.html chemin/prive/vers/rapprochements.json --output dossier-local/historique-nap-test
```

Contrôler la liste des rapprochements, les compteurs par nageur et les liens vers les pièces. Le fichier public porte uniquement l’année de naissance. Les bilans générés contiennent les compteurs et la destination du lien. Le générateur utilise Node.js et le navigateur de vérification pour reprendre les sélections de l’historique, avec une seule entrée par édition même si plusieurs preuves ou alias la mentionnent. Les justificatifs d’identification restent dans le registre de travail. Une fusion d’alias doit préciser l’identité historique conservée et les identités rapprochées.

## Lectures et publication

Dans l’aperçu local, la fiche sélectionnée effectue au plus une lecture statique du bilan par identifiant, y compris si les Records et MPF terminent leur chargement après la fiche. La démonstration sur TEST ne demande aucune lecture de palmarès. Le détail de l’historique se charge à l’ouverture de sa page. Les lectures NAP et Firestore suivent le parcours habituel.

Le dépôt étant public, le lot de résultats réels se prépare hors du dépôt. Pour le publier sur TEST, il faut valider un canal de remise privé puis vérifier le lot sur le site TEST. La mise en ligne publique exige la validation de l’aperçu, des rapprochements et des liens de protocoles.

## Premier lot NAP

Le schéma dans `functions/nap-history-schema.js` définit des tables propres à l’historique. L’identifiant NAP est facultatif et stocké dans l’identité historique. Le schéma et les écritures d’un lot ont pour seules cibles les nouvelles tables. Le lecteur consulte la recherche NAP existante en lecture seule. La suite CI utilise `?palmares=atelier` et une base MySQL isolée. Le parcours `?palmares=nap-test` utilise le lecteur NAP de TEST pour les nageurs, les clubs et les podiums. Il ne s’active que dans l’environnement TEST.

### Préparer et comparer

```text
python tools/preparer-historique-nap.py apercu-web.html rapprochements-prives.json --output dossier-local --prepare-database
node tools/nap-history-import.js dossier-local/lot-nap.json
node tools/nap-history-import.js dossier-local/lot-nap.json lot-precedent.json --details
```

Le premier appel produit un lot complet à partir du dépouillement courant. Le second résume les ajouts, corrections et lignes retirées par rapport au lot précédent, avec les compositions manquantes. Le rapport n’ouvre aucune connexion. Comparer le lot à sa copie doit donner zéro différence. Une correction d’identité qui change la clé issue des archives peut conserver son identifiant public via `--identity-map fichier-prive.json`. Chaque entrée associe l’identifiant généré du nouveau lot à l’identifiant historique à conserver. Le recouvrement de deux identités et les liaisons ambiguës demandent une vérification explicite.

L’opération initiale manuelle `nap-authorized-history-import.yml` appelle uniquement le point d’entrée privé TEST existant. Le lot approuvé est remis au workflow sous forme de secrets d’environnement temporaires chiffrés, en dehors du code et des artefacts. Le workflow sauvegarde le reçu de simulation, compare le schéma avant la création des tables dédiées et relit les compteurs après l’activation. Les rapprochements vérifient les identifiants et les années dans NAP en lecture seule. Le mode de retour arrière remet le pointeur de version à vide tout en conservant le lot importé.

En essai isolé, chaque version complète est stockée et activée dans une transaction. L’activation vérifie la version précédemment relue. Une répétition du même lot est sans effet et une autre version relue peut être réactivée. Un podium par équipe a une seule ligne et associe les membres connus avec leur ordre. Il compte une médaille pour le club identifié, même lorsque la liste des relayeurs est vide. Ajouter la composition enrichit les palmarès des nageurs et conserve le total du club. Les résultats d’un comité ou d’une équipe sans club identifié restent attribués à l’équipe du protocole. Les recherches partagent l’identité historique et le lien NAP. Le résumé des médailles par nageur distingue le circuit national du circuit international et les sélections existent indépendamment des podiums. La projection transmet l’année de naissance seule.

### Limites du lecteur

La recherche combine une réponse du lecteur NAP existant, un accès à la version active, au plus 41 correspondances d’alias indexées et jusqu’à 20 liaisons NAP recherchées ensemble. L’atelier reprend la liste de suggestions bornée. Le résumé d’une fiche fait au plus quatre requêtes, avec un plafond de 4 097 lignes de médailles et 513 sélections pour la personne sélectionnée. Le détail charge au plus 26 entrées de médailles à la fois et fait au plus six requêtes. L’annuaire des clubs fait deux lectures et contrôle un plafond de 1 000 entrées. Un palmarès de club fait au plus quatre lectures, borne le calcul des médailles à 4 097 résultats du club et affiche 25 lignes par page. Le calcul du total utilise les podiums, tandis que la page consulte la présence d’une composition pour les lignes affichées. Les requêtes se fondent sur la même version au sein d’une réponse. Aucun accès Firestore supplémentaire.

Le premier lot couvre les compteurs et le détail des palmarès nageurs, le total des médailles et le détail des podiums par club et les podiums nationaux et internationaux par édition. Les podiums font au plus trois lectures par page. Le lecteur borne chaque page à 26 résultats et regroupe les noms en une seule lecture. Le choix de l’année indique les relevés partiels déjà signalés dans les archives. Les courbes historiques et le récapitulatif des médailles par nageur dans la fiche du club restent à raccorder.

## Interface de référence

`performances/historique.html` reprend l’interface de l’aperçu Web validé, sa frise, ses podiums, ses courbes et son récapitulatif des clubs. Elle réutilise le bandeau et le pied de page LivePalmes. Les anciens liens TEST vers `palmares-nageur.html` redirigent vers cette interface. Les liens de fiche utilisent la correspondance entre les identités historiques et le lot NAP. La recherche combine les archives locales à la vue avec une lecture NAP après la saisie, et ajoute les fiches qui contiennent uniquement des chronos.

```text
node tools/ouvrir-historique-reference.js dossier-local
node tools/preparer-historique-reference.js dossier-local chemin-prive/affichage-historique.json
```

La préparation contrôle les 1 533 identités du lot actif et les années de naissance. Les données d’affichage sont associées à cette même version dans la table dédiée `livepalmes_history_view`. Celle-ci complète les données de la frise qui ne figurent pas dans les seules places médaillées et sélections. L’opération `view` réutilise le canal d’import privé et compare l’empreinte du fichier avant tout ajout. Son lecteur public TEST fait deux lectures indexées, une pour la page principale et une pour la frise. Les deux réponses sont compressées et portent le même identifiant de version. L’application accède aux chronos et aux compteurs via les lecteurs NAP en place.

Aix Natation (`AN`) et Pays d’Aix Natation (`PAN`) partagent le palmarès de Pays d’Aix Natation. La fiche et ses anciens liens regroupent les médailles sous les deux noms. L’application applique ce rapprochement à la lecture et conserve les libellés des protocoles dans le lot source.

Sur TEST, le bandeau public affiche l’accès à l’Historique dans le bloc Performances de l’accueil et dans la rangée des pages de palmarès. Recherche nageur ouvre la fiche commune depuis ses suggestions. Le classement de l’Historique regroupe les médailles recensées par personne et ouvre directement son palmarès.

Le rapprochement à la consultation conserve les liens déjà vérifiés. Lorsqu’une recherche complète trouve exactement une identité historique et une fiche NAP pour le même nom complet et la même année de naissance, les deux entrées sont réunies même si le prénom et le nom sont dans un ordre différent. Les réponses tronquées, les homonymes et les années manquantes ne déclenchent aucune association automatique.

La fiche de référence est `performances/nageur.html`. Un nageur rapproché utilise son identifiant NAP et une identité historique seule utilise l’identifiant opaque de l’archive. La fiche présente les deux boutons uniquement si les deux vues sont disponibles. Les liens des podiums, des clubs, du classement et de la frise choisissent Palmarès. Les résultats et records ouvrent Chronos. Les anciens liens individuels redirigent vers la fiche.

La fiche NAP met en cache le bilan par identifiant. Sur Chronos, elle affiche les totaux positifs de médailles internationales et françaises, ainsi que les sélections pour les nageurs sans médaille internationale. Si le lecteur ne trouve pas de bilan par identifiant NAP, la fiche réutilise une correspondance trouvée dans la recherche ou consulte le nom complet. Dans ce cas, au plus une requête supplémentaire vers la première page du palmarès fournit le bilan. Chaque demande reste bornée par les limites du lecteur existant.

Le détail historique se charge au premier affichage de Palmarès avec les deux lectures indexées existantes. Pour une identité dont le compteur de sélections est absent du rapprochement vérifié, une seule demande bornée par identifiant opaque réutilise la première page du lecteur de palmarès. Elle utilise au plus six requêtes SQL indexées, avec des limites de 26 médailles et de 512 sélections. Ce budget s’applique aussi au rafraîchissement. Le classement et les changements de volet ne déclenchent pas cette demande. Le volet Équipes de France s’affiche dès la première sélection ou médaille internationale. Les lignes d’édition y sont repliées à l’ouverture et le défilement se fait dans la page principale. La fiche conserve ce contenu pendant les allers-retours entre onglets. Une entrée par le palmarès peut lancer une recherche par nom complet pour vérifier l’accès aux chronos. Le premier choix de Chronos charge alors la fiche et les repères NAP par le parcours habituel.

## Administration des identités du palmarès

Le lecteur compatible avec les fusions et les anciens liens est en PROD. Le module est accessible aux seuls administrateurs nationaux. En PROD, ils peuvent confirmer et annuler une correction. TEST reste en mode aperçu. Les vérifications d’écriture utilisent un lot fictif isolé. TEST et PROD partagent le même pointeur d’archive NAP.

L’ouverture et le rafraîchissement de l’écran ne déclenchent aucune lecture métier. Chaque action authentifiée réutilise deux lectures Firestore au plus pour la session et le profil. La recherche historique utilise deux lectures SQL, jusqu’à 41 lignes d’alias et 20 suggestions renvoyées. La recherche Chronos ajoute la lecture du pointeur au lecteur NAP existant. L’aperçu utilise entre quatre et six lectures SQL, plafonnées à 8 192 associations de médailles et 1 024 sélections. Le journal utilise au plus deux lectures indexées. Ces budgets de consultation ne changent pas avec les vérifications d’activation.

La confirmation relit la copie privée bornée à 8 Mo, les deux fragments publics et, pour un rattachement, l’identité NAP. La transaction contrôle encore la version active avant d’écrire le lot et les deux vues par groupes de 250. L’annulation garde le journal et remet la version précédente en service uniquement si la correction à annuler est toujours active. Les tables `nageurs` et `perfs` sont lues en consultation et restent hors des écritures de ces opérations.

La mise en service du module nécessite le callable d’administration `manageNapHistoryIdentity` dans le projet PROD. Le point d’entrée d’initialisation reste réservé à TEST. Le circuit standard de sources existantes ne crée pas de fonction. La publication du module a donc besoin d’un parcours de création dédié, validé dans Infra, avec vérification des permissions, preuve du callable et possibilité de fermer immédiatement les écritures. L’interface d’administration s’ouvre après la vérification du callable cible. Une première correction réelle reste une opération de données distincte.

Le préparateur `tools/prepare-history-identity-production.js` utilise le paquet fonctions courant et ne garde qu’un export. Il prépare le service dans le projet `livepalmes`, avec le secret NAP existant, la session du portail et le profil national contrôlés avant l’accès SQL. Le paquet initial impose `LIVEPALMES_HISTORY_IDENTITY_WRITES=false`. Le parcours d’activation exige le candidat TEST exact et la preuve d’installation. Il sauvegarde puis ouvre et compare le code et la configuration du callable avant de passer le seul indicateur à `true`. Il vérifie la même archive, le même droit d’invocation et la conservation des 119 autres fonctions. Hosting publie ensuite le menu réservé aux profils nationaux. Le retour en aperçu rétablit les variables sauvegardées avec la valeur `false` sur ce seul service, après vérification de la révision active, et referme les boutons via la référence Hosting précédente si nécessaire. Les corrections déjà effectuées sont conservées.

La découverte `historyIdentityInstall=true` est limitée à Hosting et à la création de ce service dans le workflow des prérequis. Une requête groupée contrôle les permissions de création, de dépôt des sources et de lecture et configuration de l’invocation HTTPS sur Cloud Run (Functions de deuxième génération). L’inventaire courant, borné à 500 fonctions, sert à attester l’absence de l’export et à identifier le compte runtime de `getNapPerformanceAdministration`. Une lecture vérifie la capacité d’utiliser ce compte. La découverte n’accorde aucun droit et ne publie aucun fichier.

## Raccord pour la mise en ligne

Sur les domaines publics de production, l’Historique utilise le lecteur NAP de production. Les liens TEST gardent leur lecteur et leur mode actuels. L’accueil, la navigation Performances, la recherche et la fiche nageur suivent cette configuration. Le lecteur public réutilise le lot versionné des tables dédiées et les projections existantes qui publient l’année de naissance. Le point d’entrée privé d’import reste propre à TEST.

Le changement d’environnement conserve le budget de lecture du parcours TEST et réutilise le même compte MySQL applicatif. L’ouverture ou le rafraîchissement de l’Historique fait deux lectures indexées du lot actif. La fiche ordinaire lit d’abord le bilan par identifiant NAP et ne charge le détail qu’à l’ouverture de Palmarès. Un filtre de podium ou l’ouverture d’une édition dans le palmarès réutilise l’archive en mémoire. La première ouverture sur un nom sans bilan direct réutilise la recherche bornée, puis le lecteur par identifiant opaque.

## Gestion des identités du palmarès · préparation

L’écran de l’administration nationale permet de corriger un nom, regrouper deux palmarès, conserver un nom attesté en compétition ou rattacher un palmarès à des chronos. La fiche publique garde l’identifiant choisi et le protocole original reste consultable. Si les deux fiches du palmarès indiquent des années de naissance différentes, l’administrateur choisit explicitement l’une des deux années d’après les sources. L’aperçu indique les années avant et après correction et le nombre de podiums transférés. Une année incompatible avec la fiche Chronos déjà rattachée, deux fiches Chronos différentes ou des résultats contradictoires bloquent la fusion. L’annulation restaure aussi les années d’origine.

Le service préparé vérifie le profil actif et la capacité explicite `engagements.national.manage` pour l’aperçu, la confirmation et l’annulation. Le droit régional, club, DTN ou d’administration générale seul ne suffit pas. La confirmation recalcule le plan et exige l’empreinte de l’aperçu. Le plan conserve l’ordre et le club des relais et regroupe les sélections identiques d’une même édition. Le comparatif ne publie aucune date de naissance complète.

L’écran du portail utilise les cinq opérations du service pour rechercher, prévisualiser, confirmer, consulter la dernière modification et l’annuler. Le parcours du portail a été vérifié avec un journal persistant et des fiches fictives.

L’enregistrement préparé pour NAP a été vérifié sur MySQL 5.7 isolé. Le lot, les deux parties de l’affichage public et le journal sont enregistrés dans la même transaction avant de changer la version visible. Une panne ou une autre correction entre-temps laisse la version en cours active. L’annulation restaure le lot et les vues précédentes, consigne son auteur et ne s’applique qu’à la dernière correction encore active. Les champs privés et les dates de naissance complètes sont refusés dans les vues.

Le service de l’administration nationale utilise la base NAP partagée sur TEST et PROD. TEST permet la recherche et l’aperçu. La confirmation et l’annulation sont disponibles en PROD et changent la version officielle. La recette d’écriture utilise un stockage isolé avec des fiches fictives.

Le lot backend TEST `history-identities` installe `manageNapHistoryIdentity` et le point d’entrée privé d’initialisation. Ce dernier accepte uniquement la version NAP approuvée et initialise les deux tables dédiées sans modifier le pointeur public. Le service prépare les deux vues à partir de la version actuelle. Le nom porté en compétition reste lisible sur les résultats concernés et l’ancien lien d’un palmarès fusionné ouvre la fiche conservée. Le prochain import annuel devra rejouer les rapprochements vérifiés avant de publier le nouveau lot.

### Budget visé pour l’intégration

L’ouverture et le retour sur l’écran sans recherche ne chargent aucune donnée d’archive. La recherche vérifie le profil et utilise au plus deux requêtes NAP, avec 20 fiches affichées. L’aperçu lit les deux dossiers ciblés et au plus 8 192 associations et 1 024 sélections, groupées sans lecture par ligne. Le rapprochement Chronos ajoute au plus deux recherches indexées par identifiant. La confirmation seule charge par identifiant les trois objets de publication, une copie privée et deux vues, et compare son résultat à l’empreinte de l’aperçu. Elle refuse les archives de plus de 8 Mo par objet décompressé, 5 000 fiches ou 20 000 résultats. Le traitement écrit par paquets de 250 lignes. La consultation du journal utilise au plus deux recherches indexées qui retournent une ligne chacune. La restauration vérifie les vues de la version précédente par identifiant et change le pointeur actif sans reconstruire le lot.

Le choix d’année réutilise les deux fiches chargées pour la fusion. Lorsqu’une fiche Chronos est déjà rattachée, l’aperçu et la confirmation font chacun une lecture indexée supplémentaire sur son identifiant. La fréquence d’ouverture, le coût des autres actions et les écritures restent identiques.
