# LivePalmes Direct

<!-- description: Fonctionnement actuel du Direct multi-compétitions, bureau seul ou avec consoles, diffusion publique et distinction avec le dispositif historique. -->

## Heure et navigation publiques — TEST vérifié le 22 novembre 2026

L’heure discrète sous le logo/Mon club représente le dernier résultat TXT publié avec succès, sans faire avancer l’horloge à la simple actualisation. Elle provient en lecture seule du journal existant, sur une fenêtre indexée de 512 lignes récentes maximum, mise en cache par compétition/environnement/révision et partagée entre toutes les vues. Si aucune publication TXT encore publique n’est identifiée dans cette fenêtre, elle reste masquée. Aucune métadonnée nouvelle ni reprise de données anciennes. Les corrections de séries antérieures peuvent redevenir la dernière série affichée à Actualiser ; les séries lentes/rapides conservent leur classement et créneau communs. Quand toutes les courses visibles sont complètes, l’ouverture retrouve la première course ; une actualisation conserve le choix volontaire. Les années discrètes sont affichées après les noms individuels ; les tableaux mobiles utilisent deux chiffres et gardent l’année complète accessible. [État et preuves](releases/EVOLUTIONS.md). Candidat e9f30a08 livré sur TEST après PR #1074 ; deux sources Direct seulement, 119 autres fonctions conservées. Contrôle distant de l’archive publique Paris et vérification finale réussis ; recette utilisateur attendue. Aucun changement PROD.

## Consultation publique compacte — PROD vérifiée le 22 novembre 2026

Demande et complément serveur TEST validés par Antoine : simple pastille d’activation sur l’accueil, accès visible sur la fiche compétition, programmes nageur/club compacts et indication explicite du classement provisoire. Budget de lecture : accueil froid, deux fenêtres NAP existantes de 500 lignes maximum chacune et une seule requête Direct indexée sur les identifiants des compétitions en cours issus des deux fenêtres (au plus 1 000 identifiants, 501 lignes Direct en sortie) ; aucun résultat ni participant chargé. Le cache/coalescing de cinq minutes conserve zéro requête supplémentaire à chaud ; l’action reste une ouverture/actualisation manuelle, sans interrogation périodique. Les fenêtres club/nageur réutilisent leur lot et cache existants, sans requête par ligne ni nouveau listener. Tables, données, règles, droits, imports et calculs sportifs inchangés. Sources : [44962636904](https://github.com/ffessmnap/LivePalmes/actions/runs/44962636904) ; Hosting : [44962944733](https://github.com/ffessmnap/LivePalmes/actions/runs/44962944733) ; contrôle final sans déploiement : [44963279240](https://github.com/ffessmnap/LivePalmes/actions/runs/44963279240). Le fichier central et le helper partagé sont conservés. Intégration validée par Antoine le 22 novembre puis [publiée et vérifiée en PROD](https://github.com/ffessmnap/LivePalmes/actions/runs/44997560639), candidat `723a5a8e`, Hosting `b0e1f0778cceddc7`. Une seule fonction existante est mise à jour ; 118 autres identités sont conservées. [Bilan et contrôles](releases/EVOLUTIONS.md).

## Bureau des performances et choix de la compétition

Mes compétitions met en avant les rencontres en cours et les prochaines. La recherche porte sur le nom, le lieu, le niveau et la date, sans distinction d’accents. Les compétitions passées et annulées restent accessibles. Le filtre utilise la liste des compétitions du compte déjà chargée.

Préparation et réglages ouvre trois étapes repliables : fonctionnement, séries PDF et dossier WinPalme. Le bandeau de publication reste accessible au-dessus du suivi. Avec consoles, les alertes disposent des deux tiers de l’écran sur ordinateur et le suivi affiche les codes courts des courses. Accès consoles présente les liens, la copie et les QR codes des postes autorisés.

Le mode et les consoles sont figés dans le bureau quand des résultats existent ou après le démarrage de la surveillance sur ce navigateur. Une pause permet de remplacer les séries par session ou de vérifier le dossier WinPalme. Une remise à zéro complète permet une nouvelle préparation. Le verrou utilise les agrégats existants et un repère local par compétition.

L’onglet Classements et finales rassemble le mode de classement public et le format des finales par course (sans finale, A ou A et B). Administration du Direct retrouve la remise à zéro complète, les réglages de visibilité et les délégations. Historique conserve la réinitialisation des seules consoles et l’export du journal. Les contrôles et les commandes existants sont réutilisés ; aucun appel supplémentaire lors de la recherche ou du changement de présentation.

## Classements Clubs et Clubs Masters

L’onglet « Suivi du direct » du secrétariat indique pour chaque épreuve la visibilité des séries et des résultats, l’avancement et les résultats non associés ou décisions restant à traiter. Les filtres de session et de vérification travaillent sur les données déjà reçues par la console. L’onglet ne déclenche aucun appel supplémentaire ni action de publication.

Dans un bureau national, « Classements des clubs » ouvre deux formats indépendants. Choisir le format et activer le calcul. Dans les compositions, on peut ajouter une équipe à la main ou importer le fichier XLSX depuis Portail → Engagements → Équipes · Excel. L’aperçu affiche les titulaires et le remplaçant pour le format Clubs. La confirmation d’un import enregistre la composition, le nom du fichier et les inscriptions utiles à l’affectation des résultats. Les lignes administratives sans nageur sont ignorées.

Ouvrir une équipe et choisir « Modifier la composition » pour corriger ses titulaires ou déclarer son remplaçant dans Direct. Les engagements importés sont conservés. Une équipe saisie dans Direct peut renseigner les temps d’engagement des relais présents dans les séries. Enregistrer une composition actualise le calcul privé. Avant la première édition du classement, les corrections confirmées actualisent les équipes engagées. Après cette première édition, le bureau publie les mises à jour du classement.

Le calcul ne compte une épreuve que lorsque toutes les séries attendues sont couvertes. Il traite les épreuves décalées, applique le barème CMAS et la cotation Masters 2026/27, distingue les équipes de même club et exclut le Clash du général. Une affectation ambiguë, une réserve passée titulaire sans preuve dans le dossier, ou un âge Masters manquant bloque la publication. Le brouillon, le nom du fichier et le détail des engagements restent dans le bureau. L’édition explicitement publiée est horodatée. Masquer un classement conserve l’édition ; la remise à zéro complète le supprime avec le journal.

Sur le Direct public, « Classements » prend la place du lien Calendrier dès que les compositions sont confirmées pour un format activé. Avant la première édition, les équipes figurent par ordre alphabétique de club puis d’équipe. Chaque équipe se déplie pour consulter les titulaires et son éventuel remplaçant. Les onglets reprennent les couleurs des épreuves pour les hommes, les femmes et les Masters mixtes. Le général des clubs reste neutre. Un liseré identifie les équipes du club choisi dans cette compétition. Sur téléphone, le détail d’un titulaire ou d’un relais présente l’épreuve et les points sur la première ligne, puis le temps et la place. La première édition publiée prend le relais de la liste des équipes et respecte un éventuel masquage du bureau. Le bureau affiche le club ou l’équipe et l’épreuve associés aux écarts signalés par le calcul.

Budget de lecture : zéro lecture de classement en bureau avant ouverture de la commande. Après activation et confirmation, chaque ouverture ou actualisation lit une ligne d’état et la configuration, puis deux lectures bornées à 301 épreuves et 15 001 lignes par compétition. Une publication recalcule sous le verrou de version Direct. Côté public, une compétition nationale ajoute au plus une lecture primaire sur cache froid par révision pour signaler les formats disponibles. L’ouverture de la fenêtre lit une seule ligne par clé primaire. Pour chaque format, elle retourne soit l’édition visible, soit les noms et équipes confirmés (au plus 150 équipes par format), après le contrôle habituel de visibilité et de rattachement. Aucun appel par équipe ou nageur, aucun nouveau listener, aucune migration.

## Fonctionnement actuel

LivePalmes Direct accompagne les compétitions piscine de tous niveaux issues du calendrier NAP. La préparation des engagements reste dans le Portail LivePalmes.

Le parcours repose sur :

- `direct-admin.html?id=ID_NAP` : bureau, préparation des séries, surveillance des résultats WinPalme, suivi et administration du Direct ;
- `direct-consoles.html?id=ID_NAP&role=ROLE` : consoles complémentaires selon les accès autorisés ;
- `direct.html?id=ID_NAP` : consultation publique ;
- `direct-guide.html` : mode opératoire.

Le bureau peut fonctionner seul. Les consoles complètent ce fonctionnement selon les besoins et les règles d'accès existantes. La vidéo reste réservée au niveau national ; cette restriction ne concerne pas tout le Direct.

Le nouveau parcours utilise les tables Direct dédiées dans NAP, avec séparation des environnements serveur TEST et production. Il conserve les services Firebase existants pour l'authentification, les fonctions serveur et les autres usages prévus.

La consultation publique donne accès aux séries, résultats et documents publiés ; les archives restent consultables après fermeture des consoles.

## Deux fiches nationales pour un même Direct

Depuis une fiche nationale sans Direct, un responsable national peut la rattacher à un Direct national actif dont les dates couvrent la fiche. Le calendrier, la fiche et l’accueil ouvrent alors le Direct principal, avec ses séries et ses résultats. La fiche rattachée propose un raccourci vers le bureau principal, qui garde ses propres contrôles d’accès. Le retrait du rattachement laisse la diffusion principale accessible depuis sa propre fiche.

L’indication publique réutilise la requête groupée du calendrier sur les seuls identifiants affichés, bornée à 501 lignes en retour, avec des jointures par clé primaire. L’ouverture directe par une ancienne adresse de la fiche rattachée ajoute au plus une lecture indexée des métadonnées de la fiche principale, dont le cache public sert aussi les deux entrées. Le bureau charge l’état de rattachement avec la fiche. Afficher la cible d’un rattachement ajoute jusqu’à deux lectures ciblées. Confirmer le lien verrouille les deux lignes de configuration et conserve un reçu dans le journal Direct. La sélection des courses et l’appariement des TXT continuent sur l’identifiant du Direct principal.

## Relais à six des Championnats de France des Clubs

L’aperçu PDF reconnaît les libellés WinPalme « 6x100m SBI », « 6x50m SF » et « 6x50m SBA » en Femmes et Hommes. Il conserve les codes de club avec suffixe d’équipe, ainsi que les numéros de série et de ligne. Les résultats TXT restent associés à la série et à ses lignes par le circuit existant. L’ordre réel des séries Clubs et Masters de Dijon 2026 sera contrôlé sur les nouveaux exports.

Pour Direct, un en-tête d’épreuve qui contient Master ou Masters et Mixte ou Mixed affiche « Masters Mixte », quel que soit le texte entre ces mentions. La catégorie de chaque engagement reste celle de sa ligne PDF. Le contrôle de Dijon 2026 retrouve 45 séries, dont 8 Masters mixtes, et 232 engagements sans doublon de couloir.

## Première ligne utilisée pour les résultats

Le bureau détermine la première ligne en comparant toutes les lignes d’un résultat WinPalme stable aux couloirs de sa série PDF publiée. Une série centrée ou des couloirs vides ne décalent pas les résultats. Le bureau affiche par exemple « Première ligne utilisée : 2 ». Il conserve cette valeur pendant la surveillance et vérifie chaque série avant publication. Le dossier peut être vide au démarrage.

Si les premières séries stables donnent des valeurs contradictoires, la publication attend la saisie de la première ligne puis la reprise. Une série dont la répartition ne correspond pas reste signalée même après une saisie. Choisir à nouveau le dossier lance une nouvelle détection.

## Forfaits sur les listes de départ WinPalme

Le bureau lit la mention FORFAIT avant ou après le temps d’engagement d’une nageuse ou d’un nageur, y compris pour un code équipe comme CLUB_2. L’aperçu et les séries publiées affichent le forfait avec le temps disponible. Le marqueur appartient à la participation dans cette épreuve. Un PDF de séries corrigé le met à jour dans la seule série remplacée ou dans l’épreuve remplacée. Les résultats suivent leur publication WinPalme habituelle.

La publication conserve les marqueurs dans les métadonnées existantes de l’épreuve. L’ouverture, le rafraîchissement et la publication réutilisent les lectures groupées du Direct, sans requête NAP ni lecture Firestore supplémentaire, y compris pour une épreuve complète.

## Import des séries du 25 m apnée

Le bureau reconnaît les en-têtes WinPalme « 25m Apnée - Femmes » et « 25m Apnée - Hommes » sous le code `25ap`. L’aperçu conserve les séries, horaires et couloirs de chaque épreuve.

Pour les noms de nageurs et d’équipes, le bureau conserve les accents et cédilles du PDF. Certains exports WinPalme utilisent des caractères Windows dans une police interprétée en MacRoman. Le lecteur repère ce cas grâce au pied de page et corrige uniquement les fragments écrits avec cette police.

## Import des relais Multi

Le libellé PDF « 4x100m Multi » est reconnu comme le relais `4x100sb`, selon la correspondance confirmée par Antoine le 21 novembre 2026. Les équipes, catégories et positions de série/ligne du document sont conservées, y compris sans horaire disponible. Cette reconnaissance s’applique aux prochaines lectures de PDF ; aucune donnée existante n’est réécrite. Elle ne s’étend pas aux autres distances Multi.

## Vue club compacte et catégories — TEST livré le 20 novembre 2026

Le lot autorisé ajoute au bouton public « Mon club » et à l’en-tête cliquable « Club ▾ » un programme compact par nageur, avec engagements, résultats publiés et places dans la compétition. Le club reste mémorisé et mis en évidence au retour aux épreuves. Le filtre indépendant propose toutes les sessions ou un créneau daté ; les courses sans résultat restent « En attente ». Les relais sont regroupés à part, avec la composition de chaque participation au dépliage. Le lien d’épreuve retrouve sa série. Les classements communs sont calculés sur toutes leurs participations avant filtrage du club ou de la session ; aucune règle sportive ne change.

L’en-tête « Cat. » ouvre la sélection multiple dans une fenêtre accessible au clavier et au toucher, hors du tableau défilant. Son compteur signale le filtre actif. « Toutes les catégories » et la croix rendent le scratch complet ; les raccourcis des pastilles et les séries complètes restent disponibles.

Le bandeau public affiche la ville et les dates. La colonne Club des séries et des résultats présente le sigle commun, y compris pour les relais. Le sélecteur « Mon club » regroupe les codes WinPalme terminés par un souligné et un numéro sous le sigle commun. Le surlignage couvre toutes ces équipes. Le programme conserve le code de chaque relais numéroté. Les compositions Excel du bureau restent la référence pour affecter les nageurs aux équipes.

Budget inchangé : à l’ouverture de « Mon club », au plus un appel groupé existant `view=club`, plafonné à 15 000 participations de la seule compétition, partagé avec recherche et fiches nageurs par révision. Réouverture à révision identique : zéro appel ; choix club/session/catégories et détails : zéro appel. « Actualiser » dans la vue club réutilise une actualisation de l’épreuve, puis une lecture groupée du programme, sans appel par nageur, listener ou minuterie. Aucun accès portail privé, backend, droit, import ou donnée persistante modifié. Les contrôles utilisent des fixtures locales ; aucun test métier réel n’est exécuté. [PR #1054](https://github.com/ffessmnap/LivePalmes/pull/1054), [preuve TEST du commit intégré](https://github.com/ffessmnap/LivePalmes/actions/runs/44711459386) ; lot complet validé par Antoine le 20 novembre, préflight et prérequis PROD réussis ; confirmation Infra restante avant publication.

## Recherche publique et clavier mobile — 13 novembre 2026

La recherche s’ouvre en plein écran sur téléphone ou écran à pointeur tactile, dans la zone visible au-dessus du clavier. Champ et fermeture restent accessibles en haut, résultats défilants dessous. La sélection retire le focus du champ et ouvre la fiche existante, sans modifier session, course ou filtres. Sur ordinateur, le panneau compact est conservé. Aucun nouvel appel par frappe : même lecture groupée et cache existant, aucune écriture ni actualisation automatique publique. Contrôle navigateur isolé à 320/390/430/1440 px avec réduction de la seule zone visible, fermeture native, restauration du défilement et repli sans VisualViewport ; Safari sur iPhone physique reste à essayer.

## Réactivité privée des consoles — TEST déployé le 13 novembre 2026

Accord d’Antoine pour restaurer une réception rapide et tester la fiabilité. NAP reste la référence ; Firestore ne transporte qu’une version privée par compétition/environnement dans `livepalmesDirectSignals/{environment-id}/signal/current`. Le document serveur `private/access` contient au plus 64 comptes et des autorisations temporaires de cinq minutes, délivrées seulement après contrôle NAP du rôle et de l’activation. Un compte actif et cette autorisation sont requis par les règles ; écritures, listes et lecture des autorisations sont interdites au navigateur. Aucun nom, décision, résultat ou accès portail n’est recopié. Modification d’accès/réglage : autorisation du compte concerné retirée, ou autorisations du canal invalidées, puis nouvelle vérification NAP. Les données métier restent protégées par le serveur à chaque récupération.

Après commit NAP seulement, le serveur publie la version croissante configuration/workflow ; les anciens signaux et les reprises identiques ne la font pas reculer. La version durable NAP sert aussi à retenter une diffusion manquée lors du prochain contrôle autorisé : pas de file, scheduler ni table supplémentaire. Une panne du signal ne transforme jamais une décision NAP validée en échec de saisie. Un seul listener par console visible ; arrêt au changement de compte/rôle/compétition, à la fermeture, en archive ou en arrière-plan. Les changements reçus pendant une action sont regroupés et relus ensuite ; brouillons et confirmations restent protégés par leurs versions NAP. Contrôle léger de secours toutes les 60 s quand le canal est confirmé, 15 s en mode dégradé ; reprise immédiate au retour réseau/onglet. Le bureau sur Imports actualise seulement son résumé et le compteur visible dans l’onglet Arbitrage ; retourner sur Arbitrage relit immédiatement les décisions. Le public reste manuel.

Budget supplémentaire borné :

- Ouverture : inscription = une lecture transactionnelle et au plus une écriture du document d’autorisations ; première publication du signal = deux lectures et au plus une écriture. Listener = un document de signal et, au pire, deux lectures de dépendances de règles (compte/autorisation). Contrôles NAP d’inscription : trois requêtes indexées pour un responsable, quatre pour un délégué, une ligne par clé, aucune lecture du programme. Le snapshot initial conserve son budget existant.
- Changement validé : une publication par version, deux lectures Firestore et une écriture au plus, puis au pire trois lectures Firestore par console visible ; récupération NAP habituelle groupée, sans requête par nageur ou par destinataire. Les versions inchangées utilisent un cache mémoire borné à 100 compétitions ; après redémarrage, une vérification Firestore bornée remplace ce cache.
- Rafraîchissement de secours : budget NAP inchangé par appel, quatre fois moins de cycles périodiques lorsque le temps réel est confirmé. Renouvellement d’autorisation environ toutes les trois minutes, une lecture du document d’autorisations et au plus une écriture, puis une vérification du signal (deux lectures et au plus une écriture si version différente) après invalidation du cache ; les règles peuvent réévaluer les autres listeners du canal. Une requête d’inscription n’ajoute aucun droit métier.
- Pire cas de dimensionnement : dix consoles distinctes, quatre heures, 100 changements = 2 400 cycles de secours au lieu de 9 600, environ 800 renouvellements et 1 000 réceptions. En majorant les dépendances à trois lectures pour chaque réévaluation des dix consoles, environ 24 000 lectures de règles liées aux renouvellements, plus 3 000 liées aux changements, inscriptions/transactions et profils des appels privés. Quatre compétitions multiplient ce budget par quatre ; il reste indépendant de la taille totale NAP. Les 400 spectateurs n’écoutent pas ce canal. Aucun engagement de gratuité absolue ni mesure de coût réel revendiqué.

Recette automatisée réussie : droits et refus par compétition, identité et expiration ; signal réel via émulateur Firestore ; absence de publication avant commit/rollback ; panne puis récupération, doublons/ordre inversé, plusieurs compétitions ; réception avec programme/brouillon ouvert, bureau replié, onglet masqué, coupure/reconnexion et fermeture. Les fichiers déployés ont aussi été rejoués sur un service/transport isolé, zéro écriture métier réelle. Sources, règles privées et Hosting TEST confirmés ; contrôle final sans déploiement réussi (preuves dans le registre). La latence d’émulateur ne vaut pas mesure sur tablette physique ou serveur privé distant.

## Console Speaker · observations et palmarès 2026

Le Speaker reprend la maquette validée le 3 décembre 2026. Ses bandeaux sont compacts, le nom complet du club figure sous le nageur et la colonne Observations distingue record détenu, sélection et titre. Le volet nageur présente les engagements et les podiums 2026. Sa largeur se règle au pointeur ou au clavier en paysage et reste mémorisée par compétition sur l’appareil. Les alertes officielles et leur journal suivent le circuit existant.

La console rapproche les participants individuels par nom, prénom et année de naissance. Elle tolère les accents, apostrophes, traits d’union et les deux ordres du nom complet. Une identité ambiguë, une année absente ou un identifiant NAP contradictoire empêche d’attribuer l’observation. En série mixte individuelle, le préfixe F ou H de la catégorie détermine les références applicables. En l’absence de préfixe exploitable, aucune comparaison individuelle n’est faite. Les références RF et RFJ sont réservées au 50 m électronique. La comparaison de la MPF tient compte de la catégorie, de l’épreuve, du sexe et du bassin renseigné dans la référence.

Les écarts sont exprimés au centième à partir de l’engagement. Les limites pour 50, 100, 200, 400, 800 et 1 500 m sont respectivement de 0,30 s, 0,50 s, 1 s, 2 s, 3 s et 5 s. Un titre individuel français doit correspondre à la discipline, à la distance et au sexe de la course. Les mentions EDF et EDFJ 2026 viennent des championnats du monde et d’Europe documentés dans l’Historique. Les Jeux méditerranéens et universitaires sont hors périmètre.

La série reste utilisable pendant l’enrichissement. Le Speaker réutilise le lecteur Records, les deux parties compressées de l’Historique et l’annuaire NAP existants. Budget supplémentaire à l’ouverture pour les observations et les clubs : deux lectures indexées par clé d’archive et au plus une requête d’annuaire bornée à 1 001 lignes, avec cache serveur existant. Les trois appels sont groupés avec le chargement des Records déjà en place. Les changements de série, les rafraîchissements périodiques et le rendu des observations n’ajoutent aucun appel par nageur. Le clic réutilise la lecture groupée du programme existante. « MAJ repères » relance au plus les quatre appels. Une erreur de source conserve l’accès à la série et aux alertes.

## Dispositif historique et transition

L'ancien pilotage national, ses consoles et ses pages publiques constituent un dispositif distinct. Leur présence dans le dépôt ne signifie pas qu'ils soient le parcours de référence.

Le retrait A5 est livré et vérifié sur TEST puis PROD le 19 novembre 2026 : ancien pilotage, six consoles et lecteurs publics historiques retirés, anciennes URL en 404 sans redirection et accès spécifiques fermés. Le nettoyage autorisé de l’ancien Direct 2026 et de ses essais est terminé : quatre documents TEST, 69 documents et un PDF PROD supprimés. Les Records/MPF, le calendrier NAP, les documents courants et le nouveau Direct sont préservés ; [preuves et limites](audit-a5-retrait-ancien-direct.md). Les sections historiques ci-dessous ne constituent plus des instructions de mise en service.

La suppression d'une page n'autorise pas la suppression de ses données, PDF, archives ou objets Storage.

Les sections datées ci-dessous conservent les étapes, budgets, preuves et limites des livraisons. Un statut TEST ou une autorisation du premier pilote décrit son lot à cette date ; il ne remplace pas le fonctionnement actuel ni les preuves ultérieures de `docs/releases/EVOLUTIONS.md`.

## Fiabilisation du bureau et outils publics — 12 novembre 2026

Lot approuvé par Antoine après l’audit Auray et la clôture du chantier AGENTS.md : exports WinPalme, reconstruction explicite d’une archive, suivi compact de la maquette, recherche publique et barre Nageur / Actualiser. TEST uniquement ; aucune recette sur les données réelles, PROD ou console historique.

Les lignes de résultat commencent par un seul chiffre de 1 à 8 suivi immédiatement de `;` ou `:`. Les deux exports WinPalme sont acceptés avec les statuts et passages existants. Bruit de fin de fichier, remplissage et doublons identiques restent ignorés ; un fichier non vide dans un format inconnu est signalé sans bloquer les fichiers compatibles. Le panneau distingue fichiers publiés, ignorés/déjà présents et à vérifier. Lignes, associations, empreintes, stabilité, remplacement et reprise restent contrôlés. Contrôle local Auray : 18 épreuves, 64 séries, 280 participations PDF, 61 fichiers et 269 résultats ; les 11 autres participations appartiennent à un relais sans fichier fourni. Les relais de cet ancien jeu ne prouvent pas l’identité après changement de répartition.

En suivi actif, aucune ligne « Préparer le Direct » : réglages et confirmations repliés, bouton « Réglages de publication » dans le bandeau. Une compétition ayant déjà des résultats s’ouvre avec les réglages fermés. Le statut décrit la publication sur ce poste, pas l’avancement sportif. Heures, compteurs et alertes restent visibles. Bureau seul : pleine largeur ; avec consoles : décisions au centre, suivi permanent à droite. L’onglet Imports ouvre les réglages nécessaires. Le remplacement utilise la confirmation intégrée, sans popup native ; modifier la sélection invalide sa confirmation.

« Mettre à jour l’archive » garde le statut archivé et toutes les consoles fermées. Ce mode local autorise des lots séparés de séries PDF, puis de résultats WinPalme strictement associés aux séries publiées, ainsi que le PDF public des séries. Remplacement, versions et limites sont conservés. Aucun import normal sans ce mode ; résultats PDF et lots mélangeant séries/résultats restent refusés. Après une remise à zéro confirmée, les séries peuvent donc être rechargées sans changer les dates natives, les accès ou l’activation. Le mode n’est pas conservé après déconnexion/changement de compétition. Les résultats masqués restent masqués lors de leur correction. Ce complément remplace l’interdiction initiale d’import des séries et de leur PDF décrite au 11 novembre ci-dessous.

Public : barre flottante unique, centrée en bas sur mobile, en bas à droite sur ordinateur. Boutons de 44 px, Nageur et Actualiser avec heure du dernier succès ; flèche tournante au chargement puis fixe, sans coche ambiguë. La recherche s’ouvre au-dessus, accepte nom/prénom sans distinction d’accents/casse, porte sur toute la compétition et ouvre la fiche existante sans modifier les filtres. Fermeture/effacement et clavier préservés ; marge de fin de page pour ne pas recouvrir le contenu.

Budget avant implémentation : ouverture publique inchangée ; première recherche = un appel groupé existant `view=club`, au plus 15 000 participations de cette compétition, puis zéro lecture par frappe ou ouverture de fiche utilisant le même cache. Au plus 20 suggestions ; recherche locale. Actualisation : appel de course existant et programme complet seulement si la recherche est ouverte et son cache invalidé. Même cache serveur mutualisé par compétition/révision ; aucune lecture Firestore, par nageur, listener ou minuteur réseau ajouté. Imports d’archive : mêmes requêtes/transactions bornées (300 épreuves, 15 000 participations, 1 000 par épreuve), aucun schéma ou droit élargi. Compteurs/compactage locaux. Contrôles : reconstruction après reset sur MySQL isolé et recette navigateur public/archive.

## Bureau — préparation guidée · 12 novembre 2026

Maquette et finitions validées par Antoine, réalisation autorisée jusqu’à TEST : 1 fonctionnement bureau seul/avec consoles, 2 séries PDF, 3 lecture automatique regroupant dossier WinPalme et première ligne utilisée dans les séries. Bureau seul reste présélectionné ; le choix des consoles réutilise l’enregistrement existant, le JA obligatoire et la vidéo nationale. Le « i » explique les tablettes/ordinateurs connectés à Internet. Le bandeau est compact ; le chemin Data → bonne bibliothèque → renc → compétition → ResultatsSeries appartient uniquement au bloc 3. Le mode opératoire en ligne et ses deux copies PDF sont régénérés depuis leurs sources, avec captures fictives.

La première ligne TXT est toujours 1 dans cette interface ; seul le premier numéro utilisé dans les séries est renseigné (bassin de 8 lignes utilisant 2 à 7 : indiquer 2). Le parseur reste inchangé. Une mémorisation standard conserve cette valeur ; une ancienne mémorisation TXT différente de 1 n’est jamais convertie automatiquement : associations revalidées, première ligne des séries à renseigner, explication locale et confirmations habituelles décochées. Aucun réglage ni résultat ancien n’est réécrit à l’ouverture. Dossier choisi, diffusion démarrée et visibilité publique restent distincts ; fichiers présents ignorés par défaut. Les contrôles, empreintes, reçus, confirmations et reprises existants sont conservés, y compris en correction explicite d’archive.

« Résultats en direct non démarrés » est visible avant le lancement ; le bouton est « Démarrer les résultats en direct ». Les réglages concernés sont figés pendant la surveillance ou un envoi engagé. La préparation se replie au démarrage et reste réouvrable avec Arrêter/Reprendre accessibles. Reconfigurer la première ligne après un démarrage conserve le parcours existant : arrêter puis rechoisir le dossier. Aucun dossier obligatoire pour préparer les séries ou utiliser les consoles.

Budget : guidage, aide, choix local du mode et états réutilisent le détail/les agrégats et le seul moteur de surveillance existants : zéro lecture NAP/Firestore/RPC ou minuteur supplémentaire à l’ouverture, à l’action locale, au rafraîchissement et au pire cas. Choix du dossier et diffusion conservent `watchContext`, puis les appels groupés `previewBatch`/`publishBatch`, sans appel par ligne. Aucun backend, règle sportive, droit, schéma, donnée réelle ou ancien Direct modifié. Contrôles ciblés avec fixtures et CI globale requis avant TEST ; recette utilisateur et accord Infra distincts avant toute PROD.

## Archivage selon les dates et correction des résultats · 11 novembre 2026

Le serveur calcule l’archivage à **00 h Europe/Paris, au lendemain du dernier jour de la compétition** : `competitions.enddate`, sinon `date` pour une journée. Aucune règle d’inactivité, aucun délai de 24 h ni horaire de 8 h. Une date absente, invalide ou inversée ne permet pas d’archiver automatiquement. Les états enregistrés désactivé, archivé manuellement et réinitialisation gardent priorité. Corriger les dates peut rétablir un Direct archivé automatiquement, jamais une archive manuelle.

Ce statut effectif ne modifie aucune donnée à la lecture. `config.state` représente le fonctionnement effectif et `config.configuredState` le réglage conservé : enregistrer des consoles ou la visibilité ne transforme pas l’archive automatique en archive manuelle. La mention discrète « Archivé automatiquement selon les dates » explique cette situation. Résultats et PDF existants restent disponibles selon leur visibilité. Les consoles ouvertes cessent leurs commandes et leur polling dès la réponse de fermeture au prochain contrôle ; une surveillance ouverte avant minuit est arrêtée, sans basculer silencieusement en correction.

Un gestionnaire existant ou un compte délégué au bureau peut choisir **« Mettre à jour les résultats de l’archive »**, puis sélectionner le dossier WinPalme et confirmer les associations et la publication. Ce mode local, non mémorisé après déconnexion/changement de compétition, conserve l’archive et les accès ; il ne rouvre aucune console. Seuls les résultats WinPalme des épreuves, séries et lignes déjà importées sont acceptés, avec les empreintes, identités, engagements et catégories existants. Les statuts DSQ/abandon/forfait et temps de passage suivent le traitement habituel. Aucun nouvel import de séries, PDF complet ou changement de visibilité n’est autorisé par cette exception ; un résultat masqué reste masqué lors d’une correction. Pour une compétition désactivée, cette action reste impossible. Les confirmations de remplacement, versions, transactions et reçus idempotents sont conservés, y compris si une opération traverse minuit.

Budget : aucun appel ni polling public ajouté. La lecture publique conserve son unique requête de métadonnées et calcule le statut hors du cache des résultats ; les liens du calendrier réutilisent leurs dates déjà chargées et l’appel groupé existant (501 configurations maximum). Côté privé, la lecture de configuration réutilise la même requête et ajoute une jointure sur les clés primaires compétition/Direct : au plus une ligne de chaque table. Le contexte WinPalme conserve ses limites existantes de 301 épreuves et 15 001 participations, sans requête par nageur. Une fermeture détectée provoque au plus un rechargement ciblé du bureau. Pas de migration, collection, scheduler ou écriture GET.

Contrôles : `tests/direct-date-archive-tests.js`, `tests/direct-date-archive-browser-tests.js` et le complément MySQL isolé vérifient les limites Paris/heure d’été, les caches, les droits existants, les corrections, les refus et le rollback. Aucun fichier réel de compétition n’est publié par ces tests.

## Bureau — complétude des séries et suivi dépliable · 10 novembre 2026

Demande et feu vert TEST d’Antoine : chevron discret par course dans le suivi latéral ou pleine page du bureau seul, détail par série/horaire/résultats reçus/état ; aperçu d’import et réglages plus compacts. Les lignes du tableau des finales se sélectionnent par clic, toucher ou Entrée/Espace ; cliquer sur un champ garde son action sans changer la sélection. Le bloc Affichage public est compact et conserve la légende accessible.

Une ligne numérotée non reconnue dans une série reste dans l’aperçu, avec son texte PDF et sa position, sans déduction d’identité. Les caractères PDF illisibles, identités/années/clubs/positions/temps invalides, doublons et exclusions bloquent la vérification de l’épreuve. Compteur « participations / prêtes / à corriger », accès à la première erreur, correction locale puis confirmation et nouvelle vérification obligatoires ; impossible de publier un reçu antérieur pendant une correction. La sélection d’épreuves/sessions reste possible ; aucune case ne permet d’omettre un nageur à l’intérieur d’une épreuve publiée. Une ligne normale occupe une ligne de tableau, les erreurs/corrections s’ouvrent à la demande. Cas Limoges : le caractère de contrôle du nom en 50 m apnée hommes, série 1 ligne 4, est conservé et signalé pour correction explicite. Aucun réimport réel effectué.

Budget conçu avant implémentation : les compteurs par série viennent des groupes SQL déjà lus par `nap-direct-progress`, toujours une requête bornée à la compétition et 15 001 participations au maximum, refus au-delà de 15 000 ou 1 000 par épreuve. Zéro requête supplémentaire à l’ouverture, au dépliage, à la correction locale ou au rafraîchissement, et aucun nouveau listener/minuteur. Le détail des compteurs par série reste privé ; la projection publique conserve son format. Les 400 spectateurs et 3–4 compétitions conservent leurs caches/cloisonnements existants ; le coût ne dépend pas de la taille globale de NAP. Aucun schéma, index, droit, règle sportive ou écriture métier supplémentaire. Les diagnostics sont locaux et exclus des payloads. Opt-in de diagnostic pour le seul adaptateur Direct ; ancien parseur des consoles conservé.

Publication TEST : complément de sources limité aux deux consommateurs calculés `manageLivePalmesDirect` et `readNapPublicSwimmer`, puis Hosting commun et contrôle final. Aucun ancien contrat remplacé, autre fonction/configuration ou PROD. Les imports/publications restent les actions explicites de l’informaticien.

## Mentions de participation et catégories — 10 novembre 2026

Complément autorisé par Antoine dans l’aparté transmis au chantier Direct : catégories cliquables aussi en engagements, multisélection et effacement local conservés ; seul le scratch est filtré, les séries restent complètes. Les mentions NS, IN et HC sont lues dans les séries PDF, visibles discrètement près du nom dans les séries et à côté de la place dans les résultats. Elles ne signifient ni forfait, ni abandon, ni DSQ : leur chrono reste valide. Elles sont conservées par les corrections de résultats WinPalme. Le nouveau parseur ne reconstitue pas rétroactivement des mentions perdues lors d’un ancien import : réimporter le PDF des séries pour les recevoir, sans correction automatique de données existantes.

Les résultats publics conservent l’ordre des chronos. Un engagement HC affiche seulement « HC » dans la colonne Place et ne consomme aucun rang, au scratch et dans sa catégorie. Le mode par défaut classe les NS et IN avec les autres nageurs. Dans le mode recalculé, les nageurs ordinaires sont classés entre eux et les NS et IN gardent leur position chronométrique parmi tous les temps valides. Les ex æquo partagent une place. La vue série conserve les numéros de couloir.

Libellés demandés : NS — Nageurs étrangers non sélectionnables ; IN — Nageurs invités ; HC — Nageurs hors concours. Définitions complètes accessibles dans les réglages, et par appui sur le code court des séries/résultats publics : fenêtre existante réutilisée, utilisable au toucher/clavier, sans dépendre du survol ni appeler le serveur. La légende explique le mode affiché. Les lignes ne grandissent pas ; les places à quatre chiffres et le code restent dans leur colonne. Le choix du bureau est enregistré immédiatement, avec les contrôles de rôle/version/reçu existants ; un brouillon de finales doit être enregistré avant ce changement indépendant.

Qualifications : NS reste admissible ; HC est exclu du calcul automatique, décision explicite d’Antoine (une exception sportive demanderait une intervention spécifique du JA/bureau). IN est soumis au réglage « Invités maximum par finale », de 0 au nombre de places, confirmé par le bureau selon le règlement applicable. Réglage absent avec IN : avertissement et annonce bloquée, sans exclusion arbitraire ni quota universel déduit du niveau ou de la saison. Le bureau a validé ce paramétrage dans le chat. Chaque finale A puis B applique ce plafond ; les candidats non retenus en A restent examinés pour B et les repêchages recalculent le plafond. Les ex æquo à une limite de places ou du quota IN déclenchent un départage ; les qualifiés certains peuvent être annoncés suivant le circuit existant. Une modification de mention invalide l’ancienne composition et le départage lié aux anciens résultats. Les formats/quotas déjà annoncés sont verrouillés ; un ancien quota absent peut encore être confirmé avant revue de la composition.

Stockage sans migration ni table/colonne supplémentaire : petite carte `participationStatuses` par clé de participation dans le JSON de publication de l’épreuve Direct, au même titre que ses horaires. Écritures seulement pendant l’import des séries, dans sa transaction existante ; les résultats et fichiers WinPalme ne remplacent pas cette carte. Import complet, série isolée, retrait explicite d’une mention et identité de relais remappée respectent leur périmètre. Aucun statut natif NAP n’est changé. Une ancienne interface qui omet la mention ne l’efface pas.

Garde des finales A+B : un ex æquo mixte IN/autre participant à l’entrée de A peut changer le nombre d’invités restant pour B et déplacer des nageurs qui ne sont pas eux-mêmes ex æquo. Si ce quota peut encore contraindre B, seuls les qualifiés certains de A sont annonçables ; B et les autres candidats attendent le départage, avec avertissement bureau/speaker et pré-forfaits empêchés. Après l’ordre explicite, ou après forfait d’un qualifié déjà annoncé rendant le swim-off inutile puis annulation confirmée, la composition complète est recalculée et son annonce complémentaire reste obligatoire. Aucun nouveau mode de classement ni règle d’éligibilité ajouté.

Le mode est un simple champ `rankingMode` du JSON d’état de compétition des consoles déjà présent, projeté par le lecteur public avec sa lecture d’état existante ; aucune migration/table/colonne. Le changement invalide la révision publique sans modifier les événements/chronos/annonces. La remise à zéro des seuls essais des consoles conserve ce choix public ; la remise à zéro complète du Direct reprend le défaut. Les imports antérieurs et le référentiel NAP ne sont pas réécrits.

Budget : métadonnées de participation déjà lues par lot, carte bornée aux participations survivantes de chaque épreuve (1 000 maximum), au plus 15 000 codes dans le programme complet. Zéro requête supplémentaire sur un affichage public peuplé, ses filtres, la légende, une actualisation ou le pire cas 15 000 ; même cache mutualisé par révision. Sur une compétition encore vide, le défaut de cache lit maintenant aussi l’unique état par clé pour exposer le mode configuré : une requête bornée supplémentaire par révision/cache froid, jamais par visiteur ni nageur. Commande de réglage : un profil Firestore, au plus cinq SELECT indexés (compétition native, délégation éventuelle, configuration verrouillée, reçu et état), puis état/reçu et révision publique si nécessaire ; aucune lecture de programme/participation. La relecture normale du bureau réutilise son budget existant. Qualifications calculées en mémoire sur le lot existant ; tests de bout en bout sur fixtures/MySQL isolé, aucun réimport réel par l’agent.

## Sessions publiques et séries décalées — demande du 10 novembre 2026

Après livraison du bureau/accès, Antoine demande un filtre public quand plusieurs sessions existent, une sélection initiale suivant les résultats publiés et un scratch commun aux séries lentes/rapides réparties sur plusieurs sessions. Le PDF de Limoges présente huit sessions, notamment le 1 500 m Surface femmes : série 1/2 en session 1 à 10 h 40, série 2/2 en session 2 à 18 h 40. Imports, clés NAP et correspondance des fichiers WinPalme restent par session ; seul le modèle de lecture publique est regroupé. Les finales A/B restent distinctes.

Regroupement prudent : même code d’épreuve, sexe et phase identique (séries ou meilleures séries), nombre total de séries cohérent et numéros de séries disjoints entre sessions. Une répétition autonome complète ou des numéros qui se recouvrent ne sont pas fusionnés. Des participations ambiguës entre fragments font conserver la vue par session avec avertissement, sans classement commun inventé. Les horaires et numéros originaux restent visibles par série. Avant résultats : engagements communs ; ensuite résultats publiés et classement provisoire commun, suivant le fonctionnement existant. L’épreuve ne devient terminée qu’avec l’ensemble des séries attendu.

À l’ouverture sans lien de course précis : dernière session ayant des résultats publiés, course partielle de cette session si disponible, sinon dernière terminée ; sans résultat, début du programme. L’ordre est celui du programme, pas celui des corrections de fichiers. Une sélection volontaire est conservée lors du bouton Actualiser. Boutons compacts Tous / S1 / S2… sur une ligne défilante, masqués en session unique ; intitulé complet et date disponible dans le nom accessible et le titre. L’heure de dernière actualisation réussie est discrètement intégrée au bouton Actualiser, sans ligne permanente ni mention « manuelle » ; erreurs toujours visibles. Aucun minuteur public. Les dates de session ne sont pas déduites arbitrairement du nombre de sessions : affichage des dates disponibles uniquement.

Budget défini avant implémentation : réemploi du programme/agrégat et du cache mutualisé existants. Ouverture, choix d’une course/session et rafraîchissement conservent un RPC public et les mêmes requêtes : métadonnées ciblées, programme/agrégat en cache, un SELECT de participations par clé compétition et liste bornée d’identifiants source (au plus 300), limité aux 1 000 participations de la course, puis projection privée minimale Q existante. Aucun appel par session ou nageur ; aucune lecture Firestore, nouveau listener, table, migration ou reconstruction de toute la compétition. Filtrage/navigation locaux sans lecture ; seul le choix d’une autre course appelle le serveur. Pire cas de 400 ouvertures concurrentes identiques : une seule lecture groupée de participations partagée par le cache, hors métadonnées existantes. Le programme complet des fiches nageurs conserve son budget séparé de 15 000 lignes maximum. Contrôle MySQL isolé de la lecture IN indexée et régressions des imports/session requis avant TEST.

## Accès par compte et actions bureau — 10 novembre 2026

Antoine autorise l’intégration et TEST du bilan : cartes du bureau sans « Voir la course », contexte course/sexe/session et série/ligne visible, confirmation « Saisi dans WinPalme » à droite. Elle confirme la saisie manuelle et n’écrit jamais dans WinPalme. Dans Consoles et réglages, « Accès et délégations » ouvre une liste des comptes, responsabilités/consoles, expiration et état. Ajout, modification et retrait confirmé remplacent l’ancien formulaire dont un template était affiché littéralement. Un accès retiré peut être rétabli ; aucun compte ni délégation n’est supprimé.

Une délégation cible un compte existant actif, pour la gestion du Direct ou une ou plusieurs consoles activées de cette seule compétition. Les contrôles région/national, bureau, expiration, révocation et version concurrente restent côté serveur ; aucun droit portail, PIN ou règle globale ne change. Une modification par identifiant exige une délégation déjà présente pour cette compétition. Le retrait reste possible si le compte est devenu inactif ou absent. La résolution des identités est groupée et privée, sans secret ni jeton retourné.

Après connexion : Mes compétitions, puis Mes consoles pour les personnes sans responsabilité bureau. Une compétition accessible unique s’ouvre directement ; une URL explicite non autorisée affiche une erreur sans ouvrir une autre compétition. Les consoles activées et autorisées sont des liens tactiles avec copie/QR. Les liens et QR précis conservent leur destination à la connexion. Les responsables retrouvent le bureau existant. L’accueil des consoles n’installe aucun polling privé ; les contrôles d’accès sont renouvelés à l’ouverture de chaque console.

Budget avant implémentation : ouverture initiale, choix, rafraîchissement et retour à la liste réutilisent les appels list/detail existants, sans lecture par carte. Une ouverture du panneau des accès ajoute un RPC à la demande : lecture native ciblée, contrôle de délégation si nécessaire, deux SELECT bornés (configuration et 101 accès maximum ; erreur au-delà de 100), un Auth getUsers groupé et un Firestore getAll de 100 profils maximum, aucune lecture par ligne ni listener. Réouverture locale : zéro appel ; Actualiser relit le même lot. Ajout/modification/retrait réutilisent la transaction et le journal existants ; une modification par UID ajoute une liste bornée, une seule résolution de compte si rétablissement/modification, aucune au retrait. Contrôle des consoles : une lecture de configuration ciblée. Après écriture, retour de version transactionnelle, relecture du panneau et snapshot bureau existant, sans arrêter la surveillance des résultats. Pire cas de quatre bureaux ouvrant 100 délégations chacun : au plus 400 profils, quatre appels groupés Auth et quatre RPC ; coût indépendant du nombre total de comptes/compétitions et aucun impact sur le public. Pas de nouvelle table, migration, écriture métier de recette ni PROD. Tests MySQL isolés requis pour les plans des accès existants et les versions.

## Bureau et finales — maquette validée, intégration TEST du 9 novembre 2026

Antoine valide la maquette puis autorise intégration, vérifications et TEST : bureau pleine largeur avec surveillance et programme quand il est seul ; arbitrage au centre et suivi permanent à droite avec les consoles. Bandeau compact, réglages et accès repliés ; historique unique avec filtres décisions/annonces et publications. L’onglet Finales n’apparaît que si une course est configurée ; son paramétrage reste accessible dans Réglages. Le secrétariat utilise Finales, Notifications et Historique, sans programme ni navigation des séries. La vidéo conserve ses règles et composants historiques ; les validations tactiles sont contrôlées à 1 024 × 768.

Libellés utilisateurs : « Publication des résultats », « Surveillance active / en pause », « Dossier des résultats WinPalme », « Dernier contrôle », « Dernière publication » et « Dernier résultat reçu ». Le format .txt reste mentionné seulement pour identifier les fichiers. Le guide HTML, ses captures/logigrammes et son PDF sont régénérés depuis leurs sources. Les consoles activées proposent leur lien, « Copier » et « QR code » dans le menu Consoles/réglages : génération locale via le fournisseur QR déjà présent, aucun appel métier ou tiers ajouté, aucune connexion ni permission contournée.

Un forfait après 30 minutes reste réservé au finaliste officiellement annoncé : bureau sans secrétariat actif ou secrétariat, avec confirmation explicite `confirmLateWithdrawal=true`. Le serveur refuse le dépassement sans cette confirmation. Échéance et caractère hors délai sont conservés dans le journal privé. Aucun nouveau rôle ni délai automatique.

Le public reçoit uniquement Q (A seule), QA/QB (A+B) par participation, depuis la composition annoncée. Un forfait retire le marqueur au prochain rafraîchissement manuel ; une proposition de repêchage ne donne aucun Q avant son annonce. Les ex æquo non départagés restent sans Q. Aucune identité de compte, décision, heure privée ou liste de réservistes n’est exposée. Temps alignés, écarts discrets, catégories complètes et lignes compactes conservés.

Budget conçu avant implémentation : réemploi des snapshots/agrégats et du minuteur privé existants pour le bureau, sans lecture par course ni nouveau minuteur. Si la sélection mémorisée n’a pas de finale, l’ouverture des Finales au bureau ou du secrétariat sélectionne la première course configurée ; au plus un snapshot ciblé supplémentaire à l’ouverture, sans boucle ni appel par option. Une ouverture publique ou un rafraîchissement de révision non encore en cache ajoute une seule lecture SQL par clé (environnement, compétition, identifiant d’état), limitée à une ligne et à la projection JSON des courses ; zéro lecture supplémentaire sur un cache partagé déjà rempli, aucune lecture Firestore ajoutée. Une action qui change les marqueurs annoncés ajoute un UPDATE de la seule révision publique sous le verrou de configuration existant ; le rejeu idempotent n’écrit pas de nouveau. Les autres actions conservent leur budget. Pire cas : 400 ouvertures concurrentes d’une même sélection partagent la lecture d’état ; sélection privée inchangée, pas de N+1, nouvelle table, migration ou écriture réelle de test.

Publication prévue par le complément fermé aux deux consommateurs Direct calculés, sources/labels TEST seulement, puis Hosting commun et contrôle final. Aucun autre service, configuration, permission ou PROD. Validation de la maquette acquise ; validation utilisateur de la réalisation TEST encore attendue.

## Corrections après audit des consoles — 9 novembre 2026

Le bureau reste unique. Son volet ouvert propose Arbitrage / Finales / Imports / Historique ; le dossier TXT reste visible au-dessus, le détail des imports est affiché à la demande. Le volet, la course et la session sont conservés par compte, compétition et rôle sur cet appareil. L’identifiant de la compétition reste dans l’adresse du bureau. Les commandes sont neutralisées pendant les chargements ; une réponse tardive ne remplace pas une nouvelle sélection.

Les consoles continuent leur lecture privée à 15 secondes pendant un programme, une décision ou des réglages en cours. La fenêtre reste ouverte et la saisie est conservée ; un encart y affiche les informations reçues. Speaker/Live montrent les deux alertes les plus récentes, les précédentes restent dépliables dans une zone bornée, avec un bouton flottant d’accès aux informations. Une commande concurrente est toujours refusée : « Vérifier les changements » relit le contexte et conserve le brouillon, puis demande une nouvelle confirmation explicite. Aucun renvoi automatique après conflit. Un envoi réseau incertain conserve sa clé idempotente existante. Les confirmations courantes utilisent des dialogues HTML, y compris au-dessus d’un brouillon ; la déconnexion les ferme.

Secrétariat : finale sélectionnée et forfaits avant les contextes secondaires, réservistes repliables, échéance de forfait tirée de l’annonce initiale ou individuelle existante. Bureau de secours : mêmes boutons de forfait de 44 px sur tablette. Programme, connexion, annonces et commandes essentielles ont aussi une cible de 44 px aux dimensions tablette, sans augmenter les lignes des nageurs. Les changements de composition précisent entrées/sorties ; les annulations JA conservent leur provenance et les MPF masters féminins sont libellés F30+/F40+ selon le contexte, sans changer les références sportives.

Remise à zéro privée autorisée explicitement par Antoine : dans Historique, « Réinitialiser les consoles » confirme l’effacement des décisions, journal privé, repère JA et formats/annonces de finales de cette seule compétition. Les séries, résultats publics, PDF, configuration d’activation et délégations ne sont pas touchés. Le bureau utilise son accès de console existant, sans nouvelle capacité portail. L’état vide conserve une révision strictement croissante ; état et reçus sont traités sous le même verrou transactionnel. Les anciens reçus privés sont supprimés, seul le reçu technique de la remise à zéro reste pour reprendre une réponse perdue. Un ancien envoi ne peut pas recréer l’état supprimé.

Budget avant implémentation : ouverture, rafraîchissement complet et cycle inchangé conservent les requêtes bornées documentées plus bas. Le cycle de 15 s inclut maintenant les fenêtres ouvertes ; aucun second minuteur, listener ou appel par ligne. Pire cas de 20 postes visibles : 80 cycles/min, environ 240 requêtes SQL/min pour des responsables (une lecture ciblée supplémentaire par délégué), 4 800 profils Firestore/h, hors changements/actions. Les onglets masqués restent en pause. Une vérification de conflit ajoute un seul snapshot complet à la demande. La remise à zéro garde les contrôles d’accès existants et trois lectures transactionnelles par clé (configuration, reçu, état), puis deux écritures et un DELETE des reçus limité par environnement/compétition ; elle ne lit pas le programme ni les participations. Aucun changement de schéma ni de règle sportive, aucun rafraîchissement public automatique.

## Mode opératoire régional et accès depuis le portail

[Guide utilisateur LivePalmes Direct](https://livepalmes.web.app/direct-guide.html), avec PDF illustré téléchargeable, accessible par « Mode opératoire » dans le bureau. Sources : `direct-guide.html` et `assets/direct/guide.css`. Captures générées par `node tools/capture-direct-guide.js`, exclusivement depuis le vrai HTML et une fixture SQL en mémoire, sans donnée ni accès métier réel. Génération des deux copies identiques du PDF (livrable local sous `output/pdf/` et téléchargement Hosting) par `node tools/build-direct-guide.js` ; aucun accès métier ou service réel. Les pages générées sont contrôlées visuellement avant livraison.

Révision du 10 novembre autorisée par Antoine : en-tête et pieds de page sans mention d’environnement, lien du portail relatif dans le HTML pour rester sur l’hôte consulté. Le générateur résout les liens locaux vers la PROD dans le PDF téléchargé ; aucune adresse du serveur de génération n’est conservée. Les trois captures existantes et leurs exemples fictifs ont été relus, sans mention ni lien d’environnement à remplacer. Aucune console, donnée, délégation ou règle sportive modifiée ; livraison [PROD 42919005920](https://github.com/ffessmnap/LivePalmes/actions/runs/42919005920) contrôlée le 10/11/2026 à 23 h 59. HTML et PDF servis conformes au candidat ; lien du PDF vers le portail PROD vérifié.

Le guide couvre le bureau seul, les consoles régionales, les décisions/forfaits/abandons, les finales et enfin la vidéo nationale. Repère de navigation WinPalme fourni par Antoine : Data → bonne bibliothèque → `renc` → rencontre concernée → `ResultatsSeries`.

Le portail ouvre désormais ce bureau via « LivePalmes Direct », même icône, pour les profils régionaux/nationaux et admin.full. Aucun accès serveur changé ; ancien pilotage national encore disponible à son URL, retiré des liens du portail. Budget ajouté du menu, du guide et de son téléchargement : zéro lecture NAP/Firestore, écriture, appel métier ou listener. Les ouvertures du bureau conservent leurs contrôles et budgets existants.

## Six consoles multi-compétitions — ergonomie historique et bureau unique

Une seule page bureau : `direct-admin.html?id=ID_NAP` réunit import PDF, surveillance TXT, décisions à traiter, finales et accès. L’URL du rôle bureau `direct-consoles.html?id=ID_NAP&role=computer` redirige vers ce bureau ; aucun second bureau, iframe ou second abonnement d’authentification. Les réglages et explications facultatives restent repliés ; seules les erreurs utiles sont mises en évidence. Les commandes privées ne coupent pas la surveillance TXT.

`direct-consoles.html?id=ID_NAP&role=ROLE` ouvre le JA (`referee`), la vidéo (`video`), le speaker (`speaker`), le secrétariat (`secretary`) ou le Live (`live`). JA, vidéo, speaker et Live utilisent les vues pures historiques et leurs feuilles de style : mêmes panneaux, lignes cliquables, grille de motifs, pastilles, fenêtres, files vidéo et cartes d’historique. Les sources des anciennes pages nationales générées restent inchangées ; leurs anciennes données/PIN/synchronisations Firestore ne sont pas chargés. Le secrétariat conserve une ergonomie adaptée aux nouvelles finales. Grandes tablettes : JA, vidéo, Live et secrétariat ; bureau et speaker : ordinateur, avec accès tactile maintenu. Aucun environnement métier parallèle, compte de démonstration ou PIN ajouté.

Le bureau peut fonctionner seul. Activer une autre console rend le JA obligatoire ; la vidéo est réservée au niveau national. Le bureau peut déléguer les consoles de cette seule compétition à des comptes LivePalmes actifs existants, éventuellement utiliser le même compte sur plusieurs appareils. Les capacités globales du portail ne changent pas. Un accès désactivé ou expiré est contrôlé de nouveau à chaque appel.

Décisions : forfait vers bureau/secrétariat actif ; abandon vers bureau ; faux départ, départ anticipé de relais et coulée >15 m vers la vidéo lorsqu'elle est activée. Les autres DSQ et toutes les décisions sans vidéo vont directement au bureau et au speaker actif. Une confirmation vidéo crée les tâches officielles ; un refus reste dans l'historique. Annulations JA et réqualifications du délégué déclenchent les corrections nécessaires. Sans speaker, le bureau confirme les annonces effectuées hors application ; sans secrétariat, il saisit les forfaits depuis sa console tablette. La console Live consulte les informations officielles et peut les masquer sur son seul appareil.

Le JA pointe sa série comme repère commun, sans déplacer les autres consoles ni la page publique. Les échanges privés sont relus toutes les 15 secondes, avec pause uniquement en onglet masqué ; les fenêtres et saisies ne suspendent pas la réception. Aucun mode Direct/Manuel supplémentaire. Le public conserve son actualisation manuelle. Les décisions des consoles ne remplacent jamais les temps/statuts des TXT : le bureau les saisit dans WinPalme et attend le fichier corrigé ; une divergence bloque l'annonce des finalistes.

```mermaid
flowchart TD
  JA[Décision du JA] --> Motif{Motif}
  Motif -->|Forfait| BF[Bureau + secrétariat actif]
  Motif -->|Abandon| B[Bureau des performances]
  Motif -->|Autre DSQ| O[Décision officielle]
  Motif -->|Faux départ / relais anticipé / coulée| V{Vidéo activée ?}
  V -->|Non| O
  V -->|Oui, national| JV[Juge vidéo]
  JV -->|Confirmation| O
  JV -->|Refus| H[Historique, sans tâche officielle]
  O --> B
  O --> S[Speaker actif : annonce]
  O --> L[Live actif : information]
  BF --> W[Saisie dans WinPalme]
  B --> W
  W --> T[TXT corrigé validé]
  T --> P[Résultats publics]
  T --> F[Calcul scratch des finalistes]
  F --> D{Ex æquo à une limite ?}
  D -->|Oui| AP[Annonce des seuls qualifiés certains]
  AP --> E[Départage explicite JA / bureau]
  AP --> RF[Forfaits des seuls qualifiés annoncés]
  RF --> U{Départage encore nécessaire ?}
  U -->|Oui| E
  U -->|Non| X[JA / bureau confirme l’annulation du swim-off]
  E --> AC[Annonce complémentaire des nouveaux qualifiés]
  X --> AC
  D -->|Non| A[Annonce officielle complète]
  A --> R[Forfait après annonce : secrétariat ou bureau]
  AC --> R
  R --> C[Composition proposée, puis changement annoncé]
```

Finales au scratch uniquement : réglage groupé ou par course « aucune / A / A+B », avec 6 ou 8 places par finale, indépendant du décalage de ligne TXT. Les séries du même code épreuve/sexe sont regroupées entre sessions, sans inclure les finales déjà importées. Une participation répétée ambiguë bloque le calcul. Toutes les séries doivent avoir leurs résultats ; DSQ, abandon et forfait sont exclus des qualifiés. Un ex æquo à une limite utile (6/7, 12/13, 8/9 ou 16/17) demande un départage explicite JA/bureau ; aucun choix automatique par nom ou ligne. Son ordre est enregistré sans changer les temps. Un swim-off prévu devenu inutile nécessite confirmation d'annulation et information du speaker.

Aucun forfait de finale avant l'annonce officielle des finalistes, y compris pour un repêché encore proposé. La fenêtre existante de 30 minutes commence à l'annonce ; le nouveau réserviste qualifié a sa propre fenêtre après annonce du repêchage. Les pré-forfaits des réservistes ne s'ouvrent qu'après l'annonce initiale. Forfait/réintégration prépare une composition qui reste à annoncer ; l'ancienne composition annoncée est conservée jusqu'à confirmation. Une correction des résultats ou une nouvelle version des séries après annonce impose une revue explicite. Le placement dans les lignes et la saisie des compositions restent dans WinPalme. En cas d’ex æquo, l’annonce initiale peut porter uniquement sur les qualifiés certains : les places restantes sont signalées en attente de départage. Seuls les nageurs nommément annoncés peuvent déclarer forfait ; les nageurs à départager ne peuvent pas être retirés par un pré-forfait. Si un forfait supprime le besoin de départage, le JA/bureau confirme l’annulation du swim-off avant l’annonce complémentaire. Un départage saisi après annonce partielle prépare automatiquement cette nouvelle annonce. Les nouveaux qualifiés obtiennent leur fenêtre de 30 minutes à cette annonce ; les qualifiés certains conservent l’heure initiale.

Persistance : réutilisation des cinq tables Direct existantes, sans table/colonne/collection ou migration. `livepalmes_direct_publications` contient un état privé `console-state` déterministe et des reçus `console-command`, toujours isolés par environnement et compétition. Les commandes verrouillent la configuration, contrôlent sa version et celle du workflow, puis écrivent état et reçu dans une seule transaction. Une réponse perdue se rejoue avec le même identifiant ; une autre action avec cet identifiant est refusée. La révision privée ne modifie pas celle des publications TXT. Réinitialiser le Direct supprime également cet état et cet historique en conservant activation et accès. Bornes : état 2 Mio UTF-8, 2 000 décisions, 5 000 actions ; aucun effacement automatique silencieux.

Budget de lectures prévu (indépendant du volume global NAP) :

- Ouverture/actualisation complète : un profil Firestore actif, métadonnées natives/configuration/révision JSON/état par clé, une délégation par clé si nécessaire, programme limité à 301, agrégat de progression limité à 15 001 et participations sélectionnées limitées à 1 001. Les qualifications multisessions ajoutent une seule lecture `IN` bornée à 15 001 ; la source unique réutilise les participations sélectionnées.
- Cycle inchangé : un profil, métadonnées natives, configuration et révision JSON par clé ; une délégation si nécessaire (3 requêtes SQL pour un responsable, 4 pour un délégué). Aucun programme ni tableau de participants relu. Dix consoles visibles pendant quatre heures représentent au plus 9 600 cycles, hors actions/changements ; les onglets masqués n'en font pas.
- Action : contrôles d'accès existants, verrou de configuration, reçu et état par clé ; programme/épreuve bornés et une lecture groupée qualificative si nécessaire, puis deux écritures privées transactionnelles. Aucun appel par nageur ou course. Les imports conservent leur propre budget.
- Fiche nageur : un lot privé de compétition limité à 15 001, mutualisé et mis en cache par compte/rôle/version ; aucune lecture par course. Records/MPF : un appel groupé existant à l’ouverture du speaker/Live, mutualisé, puis seulement à la demande ; mêmes filtres que le public, sans nouvelle règle sportive.
- Historique : les 300 dernières actions avec le snapshot, export imprimable/PDF en un appel borné aux 5 000 actions. Le bureau unique consulte un signal privé toutes les 15 secondes si des consoles terrain sont actives et le volet arbitrage est fermé, sans relire les participations. Volet ouvert : un seul snapshot avec le même budget que les autres postes, sans signal supplémentaire. Aucun snapshot au montage du volet fermé, aucune requête par ligne. Le public ne reçoit pas cet état.

Les plans et transactions réels sont vérifiés dans le MySQL 5.7 isolé de la CI. Aucune écriture réelle NAP, import de données fictives sur TEST ou activation de console par les tests automatisés. [Livraison TEST contrôlée](https://github.com/ffessmnap/LivePalmes/actions/runs/42521333540), candidat 613b7d25, Hosting 594bf6b282b3901e ; [preuves et limites](releases/EVOLUTIONS.md). Cette première livraison a reçu un retour utilisateur demandant le rétablissement de l’ergonomie historique et un bureau unique ; la correction est [publiée sur TEST](https://github.com/ffessmnap/LivePalmes/actions/runs/42528577712) en c791e1ee, Hosting f73685743f04de63. Bureau unique et vues historiques prêts pour la recette du pilote, qui reste attendue. Aucune autorisation PROD pour ce lot.

## Perimetre

LivePalmes Direct accompagne les compétitions piscine de tous niveaux issues du calendrier NAP. Le nouveau parcours multi-compétitions est publié en PROD. Le dispositif national historique conserve ses pages et ses protections. La préparation des engagements reste dans le Portail LivePalmes.

## Mise en service PROD pour Paris le 7 novembre 2026

La [publication officielle](https://github.com/ffessmnap/LivePalmes/actions/runs/42314016120) promeut le candidat TEST `5b76e1e` après accord explicite d'Antoine et contrôles réussis. Le gestionnaire Direct et le lecteur public sont les deux seuls services actualisés. Les 115 autres révisions et les témoins mail et automates sont conservés. Les 23 fichiers applicatifs servis et le public à 1 280/390/320 px sont vérifiés.

Paris 5220, Championnat régional IDF manche 1 du 7 novembre à la piscine Georges-Hermant, est activé dans le seul environnement `production`. Le compte national existant d'Antoine possède les droits nécessaires. [Bureau PROD](https://livepalmes.web.app/direct-admin.html) et [public Paris](https://livepalmes.web.app/direct.html?id=5220). Le pilote importe ses vrais PDF puis choisit son dossier WinPalme dans Chrome/Edge. Vérifier les premières lignes TXT/PDF à la première ouverture, notamment 1 vers 2 si cette répartition s'applique. L'onglet et le poste doivent rester ouverts et éveillés.

Les sauvegardes ponctuelles avant publication et après activation sont rouvertes, comparées et restaurées dans MySQL 5.7 isolé, avec artefacts chiffrés conservés 14 jours. La restauration préserve notamment le JSON null du journal d'activation. Lors de cette mise en service, les sauvegardes n’étaient pas automatisées et la couverture hébergeur n’était pas attestée. Depuis le 16 novembre, les copies NAP hebdomadaires vers Drive et leurs alertes sont actives, avec récupération isolée prouvée ; voir [NAP_SAUVEGARDES.md](NAP_SAUVEGARDES.md). [Preuves, autorisation et limites](releases/EVOLUTIONS.md).

Après accord ciblé d'Antoine, le compte CI backend reçoit le 7 novembre le rôle `roles/secretmanager.secretAccessor` sur le seul secret `LIVEPALMES_NAP_PASSWORD` du projet `livepalmes`, avec sauvegarde IAM vérifiée et contrôle de dérive. Les sauvegardes ponctuelles et leur mode de lancement restent ceux décrits ci-dessous.

## Public — raccourci catégorie et titre sur une ligne (7 novembre 2026)

Évolution autorisée après le pilote Paris et [livrée sur TEST](https://github.com/ffessmnap/LivePalmes/actions/runs/42406632285) dans le candidat `8b9101a2` : cliquer une pastille de catégorie sur des résultats applique cette catégorie au scratch, avec ses places de catégorie existantes. La multisélection reste disponible ; une croix discrète près du sélecteur permet de tout effacer. Le raccourci ne déclenche pas la fiche nageur, ne filtre pas la composition des séries et ne lit aucune donnée supplémentaire. Le titre du bandeau tient sur une seule ligne, avec ellipse et défilement horizontal du texte complet au toucher/clavier. Périmètre : client public, styles, tests et documentation ; règles sportives, données, backend et consoles inchangés. Recette utilisateur attendue sur cette version, sans promotion PROD.

Budget : ouverture, changement d'épreuve et rafraîchissement identiques à l'existant ; clic sur une catégorie, multisélection, suppression et lecture du titre = zéro appel. Aucun coût supplémentaire dans le pire cas de 1 000 participations par épreuve ; les classements réutilisent les données chargées et le calcul déjà présent, sans nouveau chargement de compétition.

## Lecture TXT — filtre de début de ligne du 7 novembre 2026

Après le pilote Paris confirmé réussi par Antoine, règle explicitement demandée et [livrée sur TEST](https://github.com/ffessmnap/LivePalmes/actions/runs/42404070287) dans le candidat `26b7996b` : seules les lignes commençant exactement par un chiffre de 1 à 8 immédiatement suivi de `;` sont analysées (`^[1-8];`). Les préfixes `4 4`, `4-4`, `6` seul, `4:`, `04;`, `9;`, les espaces avant le chiffre ou entre le chiffre et `;`, le texte et le remplissage sont ignorés. Le BOM UTF-8 éventuel reste pris en charge. Cette règle remplace la tolérance historique du séparateur `:` en début de ligne.

Les sept champs, temps, passages, statuts forfait/absence, abandon et disqualification, doublons identiques ou contradictoires restent contrôlés comme auparavant. Ignorer une ligne ne permet pas de publier une série dont une participation attendue manque : seul le TXT concerné reste à vérifier, les autres continuent. Un fichier sans ligne reconnue reste suivi sans publication ni alerte. Périmètre client et fixtures de tests uniquement, sans évolution des tables, backend ou droits, sans écriture réelle ; budget de lectures serveur inchangé (zéro appel pour filtrer, appels groupés existants pour publier). Livraison limitée à TEST, consoles des juges reportées.

## Direct multi-compétitions — livraison TEST du 6 novembre 2026

Lot regroupé publié sur TEST le 6 novembre à 23 h 43 (Paris), candidat `5b76e1e37eddba618b25c41c92a8168446fe4115`, [publication commune réussie](https://github.com/ffessmnap/LivePalmes/actions/runs/42306711779). Contrôles connectés : quinze fichiers identiques au candidat, public à 1 280/390/320 px sans débordement, 119 fonctions actives avec toutes leurs révisions conservées. Tests de publication sur fixtures uniquement, aucune écriture métier réelle. [Preuves et limites](releases/EVOLUTIONS.md) ; recette de cette nouvelle version attendue.

### Lecture mobile, références et remplissage TXT — livré sur TEST, recette attendue

Complément visuel approuvé par Antoine pendant la livraison précédente : reprendre l'ancienne palette sur le seul libellé de catégorie, dans les séries et les résultats. Le code reçu reste inchangé ; codes WinPalme et libellés déjà connus sont associés à leurs teintes historiques, inconnus neutres. Pas de calcul d'âge ou de reclassement, pas de lecture supplémentaire, pas de changement backend. Pastille compacte avec texte foncé, hauteur inchangée et surbrillance du club conservée ; largeur mobile de catégorie adaptée aux codes à quatre caractères.

Complément TXT précisé ensuite : ignorer les lignes ne contenant que des séparateurs (`;;`) et celles dont le premier champ est `0000` ou `000000` (au moins quatre zéros), sans ignorer un vrai temps `002500` après un numéro de ligne. Les lignes de texte hors format de résultat sont également ignorées ; un numéro de ligne suivi de séparateurs reste contrôlé (temps, statut, passages et doublons contradictoires). Un fichier ne contenant que ce remplissage ne produit ni publication ni avertissement ; la surveillance reste active et traite une version ultérieure contenant des résultats après les deux lectures stables habituelles.

Dernier complément explicitement demandé : vérifier les codes H40+/H60+ sur mobile, regrouper les références sous un bouton Records et réserver RF/RFJ au bassin 50 m avec chronométrage électronique. Le champ calendrier `competition.timingType`, déjà lu et exposé par le service Direct, pilote ce filtre local ; manuel ou inconnu = MPF de toutes les catégories présentes, seniors/juniors compris, comme en bassin 25 m. Aucun nouveau champ, appel ou calcul sportif. Budget inchangé : une lecture Records existante à l'ouverture, zéro requête pour déplier le panneau ou changer de catégorie.

### Reprise TXT et accès public — livré sur TEST, recette attendue

Antoine confirme le 6 novembre que la remise à zéro et l'import précédent fonctionnent ; le refus de reprise provenait de la première ligne restée à 1 au lieu de 2. Nouveau lot autorisé : mémorisation locale des premières lignes et associations par origine, compte et compétition, revalidation contre le programme courant, confirmations toujours décochées et dossier choisi explicitement. Aucun préfixe à saisir : détection des noms `<préfixe>_AS_<session>_<épreuve>_<série>_<course>.txt`, y compris dossier initialement vide ; mélange de compétitions toujours bloquant.

Les lignes strictement identiques répétées dans un TXT sont ignorées (sept champs comparés après séparation et retrait des espaces périphériques). Un même numéro avec des contenus différents reste bloqué. Un TXT incompatible est signalé avec son nom et les lignes TXT, après décalage et importées ; les autres TXT stables continuent, par lots de 100, sans écriture du fichier bloqué. Les corrections compatibles sont reprises automatiquement ; erreur réseau, perte d'accès au dossier ou incohérence serveur restent bloquantes avec reprise explicite. Une correction du seul temps ne change pas l'empreinte des séries.

Budget inchangé : réglages et contrôles locaux = zéro lecture serveur ; ouverture de dossier = un `watchContext` borné existant, lot valide = `previewBatch` puis `publishBatch` existants, aucun appel pour un TXT bloqué localement et aucun appel par nageur. Aucune modification backend, schéma, droit ou donnée native. Recette du bureau sur ordinateur ; public sur ordinateur et mobile.

Colonne publique toujours « Pl. », avec nom accessible et titre précisant scratch ou catégorie. Calendrier et fiche compétition : pastille LivePalmes Direct, pulsation du seul point aux dates de compétition active non annulée ; archive et dates hors compétition fixes, préférence de réduction des animations respectée. Aucun rafraîchissement automatique ajouté.

### Remise à zéro et import des séries par session — livré sur TEST, recette attendue

[PR #742](https://github.com/ffessmnap/LivePalmes/pull/742), [publication TEST contrôlée](https://github.com/ffessmnap/LivePalmes/actions/runs/42292683226) du 6 novembre : candidat `90b77cd785746cb703fdbc2136650c444f4bb2f4`, Hosting `9e1c741fe1a6e453`. CI complète, vrais DELETE en MySQL 5.7 isolé et parcours du bureau sur données fictives réussis ; neuf fichiers servis identiques et page publique vérifiée à 1 280/390/320 px. Aucune remise à zéro ni publication de PDF réelles pendant les contrôles. Activation et accès préservés par les essais ; recette authentifiée par le pilote encore attendue.

Antoine demande l'effacement définitif des imports du Direct, sans historique conservé, et confirme le maintien de l'activation et des accès. Le bouton « Tout réinitialiser » concerne la seule compétition choisie et l'environnement serveur. Confirmation par saisie de SUPPRIMER, arrêt de la veille, contrôle des droits Storage sans les modifier, puis suppression des participations, épreuves, PDF du préfixe dédié (anciennes versions incluses), historique et reçus. Le calendrier, les performances officielles, les comptes, les délégations et les réglages du Direct sont conservés. Aucune remise à zéro réelle n'est comprise dans les contrôles de livraison.

La suppression est reprise par étapes explicites : état interne `resetting`, page publique temporairement masquée, autres écritures bloquées, verrou de configuration et version à chaque étape. Un marqueur opérationnel temporaire dans la table de publications ne contient que phase, compteurs et réglages à restaurer ; aucune copie d'import et aucun marqueur ne subsistent après réussite. Une coupure permet Reprendre la suppression après actualisation. Les versions/révisions restent croissantes pour refuser les demandes anciennes et invalider les caches. Aucune nouvelle table/colonne, règle Firebase ou modification de capacité.

Budget : début = profil privé et éventuelle délégation existants, métadonnées natives par clé, verrou de configuration et un test IAM Storage de lecture avant mutation. Étape = mêmes contrôles, un marqueur par clé, au plus 51 objets Storage listés dans le préfixe environnement/compétition et 50 suppressions (cinq simultanées maximum), au plus 1 000 participations, 301 épreuves et 1 000 entrées d'historique supprimées par requête bornée. Pas de sélection des anciennes données par ligne ni de scan global NAP/Storage. Le bureau limité à la reprise lit trois lots SQL (métadonnées/configuration/marqueur) au lieu du programme complet. Une action du navigateur est bornée à 200 étapes, puis reprise explicite si nécessaire. Hors réinitialisation, les budgets des lectures publiques/privées restent inchangés.

Le bouton Importer les séries (PDF) est dans le bloc de compétition. Le choix de fichiers lance la lecture locale ; l'import PDF de résultats n'est plus proposé dans le bureau. Les exports XML restent hors périmètre. Une option par fichier propose de publier le PDF complet choisi après publication de toutes ses épreuves, sans deuxième sélection de fichier ; un échec laisse une reprise PDF sans remettre en cause les séries publiées. Le dépôt manuel des PDF complets reste disponible. Fichiers limités à 20 × 10 Mo ; publication optionnelle = au plus un appel `document` par fichier, jamais par course. Envoi séquentiel, identifiant stable par nom de fichier et session pour conserver plusieurs PDF tout en remplaçant un fichier corrigé. Le verrou de compétition précède le téléversement pour empêcher une course avec la remise à zéro.

Filtres locaux par session/date dans le suivi et les aperçus, présents seulement à partir de deux sessions. Le filtre d'aperçu borne sélection globale, vérification et publication à la session visible ; changer de filtre invalide la vérification. Aucune épreuve cachée n'est publiée. Un PDF multisession attend toutes ses épreuves avant sa publication complète. Filtrer ne lit aucune donnée supplémentaire et n'arrête pas la veille.

### Passages à la ligne et bureau compact — livré sur TEST, recette attendue

[PR #740](https://github.com/ffessmnap/LivePalmes/pull/740), [publication TEST contrôlée](https://github.com/ffessmnap/LivePalmes/actions/runs/42280483794) du 6 novembre : candidat `722943d59f0c895ad46cdf256e57a260d29b582d`, Hosting `b04f8a27133cd6f0`. CI complète et tests locaux réussis ; dix fichiers servis identiques, page publique vérifiée à 1 280/390/320 px. Les 119 révisions serveur sont conservées. Aucun résultat réel publié pendant les contrôles ; recette WinPalme authentifiée encore attendue.

Lot autorisé par Antoine : détail des passages sous chaque ligne comme French Touch, club sur huit caractères, bandeau public avec dates, bureau compact et décalage configurable entre lignes TXT et PDF. Code exclusivement client ; aucune nouvelle table/colonne, fonction serveur, permission, donnée native ou règle de classement. Budget inchangé : déplier un détail, calculer un split ou traduire une ligne réutilise les données reçues et ne déclenche aucun appel.

Le bureau masque le bloc saison/compétition après choix et propose « Changer de compétition ». Surveillance immédiatement sous l'en-tête de compétition, avant les compteurs ; import PDF replié quand les épreuves existent. Une erreur de veille affiche une alerte persistante et l'état « En pause », avec reprise explicite.

Numérotation : l'informaticien renseigne la première ligne du TXT et celle des séries, identiques par défaut (1/1). Réglage 1/2 = +1 : TXT 1–6 associé aux lignes 2–7 des séries. Valeurs entières 0–20, traduction vérifiée avant le rapprochement et les contrôles serveur existants. Pas de décalage déduit automatiquement ; aucun nageur, club ou regroupement ne peut être deviné dans un TXT sans identité. Réglage verrouillé pendant la veille, reconfiguration via Choisir le dossier. Les résultats publiés conservent les numéros physiques des séries et leurs identifiants source ; aucune réécriture des séries ni des anciens résultats.

Affichage des passages : tableau Passage/Cumul/Split sous le résultat, uniquement si des passages sont disponibles, également utilisé dans la fiche. Arrivée ajoutée au détail lorsqu'elle est connue pour le dernier intervalle. Relais : split par distance de relayeur, calculé seulement si les deux bornes nécessaires sont connues ; dernier 100 m inclus pour un 4 × 100 complet. Passage manquant ou résultat DSQ sans temps final : pas de split inventé. Aucun rang de passage calculé. Dates et huit caractères du club restent lisibles sur téléphone, avec défilement interne du tableau si nécessaire.

### Surveillance TXT et classements — livré sur TEST, recette attendue

Retouches lecture/suivi livrées sur TEST le 6 novembre : majuscules d'affichage des noms, tiret pour absence de référence, passages cumulés nommés et avancement des publications. Le bureau affiche les volumes importés et les résultats reçus par épreuve. Les compteurs sont calculés par un agrégat SQL groupé par épreuve/série sur au plus 15 001 participations de la seule compétition ; limite de 1 000 par épreuve conservée. Aucune table, colonne, donnée native, règle sportive de classement ou capacité d'accès ajoutée. [Publication TEST contrôlée](https://github.com/ffessmnap/LivePalmes/actions/runs/42268312513), recette authentifiée attendue.

Budget de suivi : ouverture privée/Actualiser = une lecture agrégée supplémentaire dans `detail` (cinq lectures SQL bornées avec épreuve sélectionnée, profil et délégation comme auparavant). Public = métadonnées indexées par appel, puis programme et agrégat partagés par compétition/révision/instance et participations de l'épreuve par défaut de cache ; au plus quatre lectures SQL à l'ouverture froide, une seule si la vue est encore en cache, aucune au filtrage. Changer d'épreuve réutilise programme/agrégat et ne charge que ses participations. Publication = l'agrégat final existant de contrôle des limites est enrichi et renvoie aussi les compteurs et versions ; aucun appel supplémentaire après un TXT normal. Une reprise idempotente sans compteurs peut relire `detail` pour rafraîchir le bilan. Aucun timer public ni requête par course.

Le PDF transmet le nombre attendu de séries, conservé dans le JSON de publication de l'épreuve ; les imports partiels fusionnent ce nombre et les imports complets le remplacent. Pour les anciennes publications, les horaires et séries connus servent de référence. « Terminée » exige engagements connus tous couverts, séries attendues complètes et absence de résultat non associé. Une course sans séries de référence reste « En cours ». Les retraits masquent les compteurs correspondants du public ; le bureau garde les volumes importés avec indication de masquage. Aucun résultat ancien n'est réécrit pour cette présentation.

Passages WinPalme confirmés par Antoine : temps final en premier, puis champs cumulés 100/200/400/800/1500 m ; relais par distances de relayeur. Un passage final dupliqué n'est pas répété. Les anciennes valeurs « Passage N » sont nommées à l'affichage sans migration. Auray : 168 passages présents dans 63 TXT vérifiés contre le protocole, dont 108 individuels et 60 de relais. Les champs supérieurs non présents à Auray sont testés sur données fictives selon l'ordre confirmé. Aucun rapprochement KB/M7 dans cette recette.

Version publiée et contrôlée le 6 novembre à 17 h 37 (Paris) ; [preuves de livraison et limites de validation](releases/EVOLUTIONS.md). La recette authentifiée WinPalme reste à effectuer par Antoine. Les tests automatisés et contrôles connectés n'ont publié aucune donnée réelle.

Surveillance navigateur demandée par Antoine, sans attendre un export TXT des séries : les PDF importés fournissent les identités, catégories disponibles et positions. Le bureau choisit le dossier via Chrome/Edge, associe les numéros de session/épreuve WinPalme aux épreuves Direct et confirme la répartition à jour et la publication automatique des corrections. Les fichiers déjà présents sont ignorés par défaut, ou repris après choix explicite. Une seule surveillance par poste est prévue ; utiliser un seul poste émetteur par compétition. Arrêt au changement de compétition, de compte ou lors d'une autre action du bureau ; aucune reprise silencieuse après rechargement. L'onglet doit rester ouvert et le poste éveillé ; l'arrière-plan peut retarder les contrôles. Aucun outil local installé.

Contrôle local toutes les 30 secondes, deux contenus identiques espacés d'au moins une seconde avant envoi ; en rythme normal, délai d'environ 30 à 60 secondes. Limites : 2 000 TXT, 64 Ko par fichier, 4 Mo par dossier, un seul préfixe de compétition, lots de 100 séries au maximum. Noms supportés : `<code>_AS_<session>_<épreuve>_<série>_<course>.txt`. Lignes à sept champs, séparateur `:` ou `;`, temps `MMSSCC`, forfait/absence, abandon et disqualification textuels reconnus ; contenu incomplet ou inconnu refusé. Passages individuels désignés par leur numéro, sans distance inventée ; relais : passages cumulés par distance de relayeur. Aucun classement ni identité n'est déduit du nom d'un TXT. Une suppression de fichier ne retire pas automatiquement une publication.

Le service `watchContext`, réservé au même bureau autorisé, renvoie un snapshot borné des séries publiées et une empreinte par série. Chaque publication utilise `previewBatch` / `publishBatch`, l'empreinte de répartition et les identifiants de participation ; une grille changée ou des lignes manquantes/ajoutées bloquent. Une erreur réseau met la surveillance en pause avec reprise du même lot et du reçu éventuel. Les nouvelles données restent dans les tables Direct et l'historique existants ; ni TXT brut, ni nouvelle table/colonne, ni écriture NAP native. Des équipes homonymes sont distinguées par un identifiant source de position dans l'épreuve ; une catégorie de relais absente du PDF reste vide. Un changement de grille dans WinPalme exige la réimportation des séries et leur contrôle : un TXT sans noms ne permet pas de détecter seul une permutation à effectif identique.

Budget supplémentaire : configuration = un profil Firestore, au plus une délégation SQL, puis quatre lectures NAP bornées (calendrier par clé, configuration par clé, programme limité à 301, participations limitées à 15 001). Cycle sans changement = zéro appel serveur, y compris au rafraîchissement local du dossier. Lot modifié = deux appels privés, deux profils Firestore et au plus deux délégations ; aperçu quatre lectures SQL, publication sept lectures SQL incluant reçu, verrou et agrégation bornée, plus les écritures groupées existantes. Pas d'appel par nageur ou course, ni dépendance au volume total NAP. Ouverture/Actualiser du public et budget du public inchangés ; classement et filtres calculés localement.

Classements confirmés par Antoine : scratch par temps croissant, mêmes temps = mêmes places puis saut (1, 2, 2, 4), forfait/abandon/DSQ sans rang. Avec une ou plusieurs catégories cochées, la colonne « Pl. » (nom accessible « Place dans la catégorie ») donne le rang de chaque nageur dans sa propre catégorie, calculé sur tous les résultats publiés de cette catégorie avant filtrage. Tri commun par temps ; sans filtre, place scratch. Une catégorie absente reste sans place catégorie. Le calcul évolue avec les publications et corrections ; le compteur de publications reste global. Recette authentifiée de la surveillance TEST à effectuer par Antoine, sans publication réelle par les tests automatisés.

Maquette validée par Antoine et publiée sur TEST le 6 novembre 2026 ; [preuves et périmètre de livraison](releases/EVOLUTIONS.md). Le public et le bureau utilisent les mêmes composants que la maquette : scratch automatique résultats/engagements, séries et horaires, fenêtres nageurs, club mis en évidence, navigation colorée compacte et contrôle groupé des imports. Une seule journée masque les choix de jour. Un relais ne nécessite aucune année de naissance ; 595999 reste sans référence et sans comparaison.

Le bureau appelle `previewBatch` puis `publishBatch` : une empreinte couvre toute la sélection et la version de compétition, les remplacements sont confirmés ensemble, puis une transaction publie toutes les épreuves et une seule nouvelle révision publique. Un échec annule le lot entier. La reprise utilise un identifiant stable de sélection et un condensat du contenu, sans double écriture après une réponse perdue. Un chevauchement de documents ou des participations ambiguës bloque l'aperçu. Bornes : 300 groupes, 1 000 participations par épreuve et 15 000 par compétition. Les images avant écriture sont limitées au périmètre de chaque groupe.

Les horaires par série sont validés puis stockés dans le JSON existant `livepalmes_direct_events.publication_state_json.heatSchedule`, avec les deux indicateurs de visibilité. Aucune table ni colonne supplémentaire, aucune migration ou reprise des données déjà importées. `scheduled_at` conserve le départ de l'épreuve ; importer des résultats sans horaires conserve ceux des séries. Un import sans ordre conserve aussi la place connue dans le programme. Les séries déjà importées avec l'ancien adaptateur devront être réimportées par le bureau pour récupérer les horaires perdus ; les PDF par course n'étaient pas conservés.

Budget supplémentaire : aperçu groupé = un profil Firebase et une délégation SQL si nécessaire, métadonnées natives par clé, une configuration, un programme borné et un lot de participations borné (pas de lecture par épreuve). Publication = même contrôle, une lecture de reçu, un verrou de configuration et une agrégation bornée finale ; écritures dans les seules tables Direct, par paquets de 200 participations et journaux par groupe. Les horaires sont lus avec le programme existant, sans requête additionnelle. Fenêtre nageur et choix du club = aucun appel à l'ouverture de page, puis un appel au lot existant `view=club`, plafonné à 15 000 participations et mutualisé par révision ; Actualiser invalide le cache local. Aucune minuterie, aucun listener.

Contrôles réussis : tests de modèle, de transactions et de budgets hors réseau ; deux suites navigateur à 305, 320, 390 et 1 280 px selon le parcours, sans HTTPS externe ; MySQL 5.7 isolé et vérification globale en CI sur le candidat publié. Les fichiers servis sur TEST correspondent au candidat et le gestionnaire refuse les appels sans connexion. Aucun test connecté n'a publié de données réelles ; recette authentifiée par Antoine encore attendue.

Pour réutiliser la maquette hors connexion métier : `node tools/preview-direct.js`, puis `http://127.0.0.1:8765/` et `/bureau`. Données fictives par défaut ; publication simulée dans le stockage local du navigateur, effaçable avec Réinitialiser les exemples. Les outils de maquette restent exclus de Hosting. Contrôle dédié : `node tests/direct-preview-browser-tests.js`.

- Gestion : `direct-admin.html`, connexion LivePalmes habituelle, sélection d'une compétition du calendrier, activation et bureau des performances. Public : `direct.html?id=5220`, lien calculé depuis l'identifiant NAP, sans colonne ajoutée à `competitions`.
- Stockage : cinq tables InnoDB `livepalmes_direct_competitions`, `livepalmes_direct_events`, `livepalmes_direct_entries`, `livepalmes_direct_publications`, `livepalmes_direct_access`. Chaque clé et lecture comprend l'environnement serveur `test` ou `production`. Aucun déplacement, modification ou effacement de données natives. Les identités et clubs importés sont des instantanés ; les liens natifs éventuels n'autorisent aucune écriture de fiche ou de performance.
- Création : opération privée TEST `approved-direct-schema`, workflow manuel `nap-authorized-direct-schema.yml`, confirmation `nap-create-livepalmes-direct-tables`. Préparation, sauvegarde du plan et des empreintes, création des seules tables absentes puis vérification exacte. Aucun `ALTER`, aucune ligne insérée par cette opération ; une structure préexistante incompatible bloque.
- Autorisation du premier pilote du 6 novembre : profil actif relu sans mise à jour de `lastLoginAt`. Gestion nationale explicite ou administration complète ; gestion régionale limitée aux compétitions non nationales de sa région ; délégations dans la nouvelle table, sans modifier les capacités des comptes existants. Le bureau peut régler les consoles. À cette étape, les autres rôles sont prévus dans le modèle d'accès ; les consoles terrain historiques ne sont pas redirigées vers les données NAP par ce premier pilote. Pour les consoles multi-compétitions ajoutées ensuite, voir la section « Six consoles multi-compétitions — ergonomie historique et bureau unique ».
- Import : parseurs PDF existants, au maximum 20 documents de 10 Mo, aperçu local, choix des lignes et contrôle serveur avec empreinte avant publication. Une épreuve complète ou une seule série peut être remplacée après confirmation ; les autres séries et l'autre facette (séries/résultats) sont conservées. Résultats sans séries autorisés. Historique structuré, demandes de publication rejouables sans doublon, transaction commune aux tables nouvelles. Les PDF par course ne sont pas stockés ; les PDF complets sont publiés séparément dans un chemin Storage TEST/PROD distinct.
- Temps : valeur reçue conservée, centièmes numériques, `595999` / `59:59.99` = absence de référence (`NULL`), sans écart ni couleur de comparaison. Les vues Direct recalculent scratch et places par catégorie selon les règles confirmées ci-dessus ; les places de la source restent conservées dans les données importées.
- Public : navigation inspirée de French Touch Taranto (jours/tous les jours, épreuves, séries/résultats, vue club), catégories multiples sur les résultats, bouton flottant Actualiser. Aucune minuterie de rafraîchissement. Métadonnées du calendrier relues lors des appels ; données sportives mises en cache par révision publiée, avec mutualisation des appels identiques en cours. Les archives restent consultables quand les consoles sont fermées.
- Références : source officielle NAP ; MPF communes aux deux bassins, sans filtrage sur `length` (distance de la course), selon confirmation explicite du 6 novembre. Bassin 25 m ou 50 m sans chronométrage électronique déclaré : MPF des catégories présentes, juniors/seniors inclus ; bassin 50 m électronique : RF/RFJ des catégories concernées et MPF des autres catégories. Les RF/RFJ sans champ bassin restent des références 50 m selon la règle validée. Aucun calcul d'homologation.

Budget cible et bornes : ouverture publique ou Actualiser = une requête de métadonnées par clé primaire, puis au plus deux requêtes (programme et participations) lors d'un défaut de cache pour la révision/vue. Un changement d'épreuve ajoute le même lot borné ; filtres locaux sans requête. Au plus 300 épreuves, 1 000 participations par épreuve et 15 000 par compétition (phases comprises). La vue club charge un seul lot borné de la compétition, jamais un appel par course. Références RF/MPF : un appel groupé séparé. Calendrier : une requête groupée supplémentaire pour les liens Direct sur au plus 500 compétitions ; table non installée = aucun lien, sans reconstruction. Profil privé : une lecture Firestore par action ; délégation : une lecture SQL par clé pour un utilisateur non responsable. Métadonnées réutilisées dans la même action ; pas de scan des performances historiques ajouté. Historique : pages de 50, lecture de 51 lignes. Écritures par lots de 200 dans les seules nouvelles tables. Plans SQL, transactions et reprises vérifiés dans MySQL 5.7 isolé ; simulation de 400 appels identiques sans réseau externe. Charge NAP réelle non mesurée. Les cinq tables ont été créées et vérifiées par l'opération privée autorisée, sans ligne métier écrite ; voir les preuves dans `docs/releases/EVOLUTIONS.md`.

Préparation PROD autorisée le 6 novembre pour Paris 5220. Le contrat `direct-production-policy.py` reste lié au candidat `5b76e1e`, à sa preuve TEST et à la dernière PROD. Une comparaison structurelle vérifie les gestionnaires et initialisations conservés, puis limite la publication au nouveau gestionnaire Direct et au lecteur public. La configuration du lecteur reste conservée et les témoins mail et automates sont comparés avant et après.

La sauvegarde générale `tools/nap-backup-config.json` reste désactivée. Le workflow dédié `livepalmes-direct-data.yml` sauvegarde uniquement les lignes `production` des cinq tables Direct. Snapshot transactionnel borné à 200 000 lignes par table et 64 Mio, chiffré avec le mécanisme existant, rouvert, comparé et restauré dans MySQL 5.7 isolé. Les artefacts chiffrés sont conservés 14 jours. Conserver la clé backend d'origine pendant cette rétention, comme pour le retour arrière du code. Une restauration métier réelle exige une demande explicite et une revue de dérive.

Pour les sauvegardes ponctuelles de démarrage, `direct-backup-transfer.js` utilise l'accès Google existant de l'opérateur, puis chiffre le snapshot pour les clés publiques de sauvegarde CI. Le workflow le déchiffre, le contrôle et le rechiffre sous son format habituel, avec restauration isolée. Le mot de passe NAP n'est pas transféré à la CI. Ce transfert de démarrage est limité à 50 Ko chiffrés et trente minutes. La sauvegarde est ponctuelle, son activation reste manuelle. L'activation métier est limitée à Paris 5220 après vérification de ses métadonnées et des droits du compte national existant, avec les seules tables Direct.

## Dispositif national historique — fonctionnement et maintenance

Le Direct historique comprend les consoles :

- Live ;
- Speaker ;
- Juge arbitre ;
- Juge video ;
- Bureau des performances ;
- Secretariat.

Il comprend aussi la publication des series, resultats, medailles, PDF et archives de la competition nationale concernee.

## Pages du dispositif historique

Cette liste concerne l'ancien dispositif national. Les entrées du nouveau parcours sont décrites dans « Fonctionnement actuel ».

- `pilotage-livepalmes.html` : accueil et pilotage du Direct ;
- `live.html` ;
- `speaker.html` ;
- `ja.html` ;
- `video.html` ;
- `bureau-perf.html` ;
- `secretariat.html` ;
- `series-public.html` et `resultats.html` : affichage public ;
- `medailles.html` : tableau des medailles ;
- `pdf.html`, `series-pdf.html` et `resultat-pdf.html` : vues PDF.

## Démarrage local du dispositif historique

Demarrer le serveur local depuis la racine du depot :

```powershell
node tools/serve-local.js
```

Ouvrir ensuite :

```text
http://localhost:4173/pilotage-livepalmes.html
```

Ce serveur distribue les fichiers du depot sans les publier sur Internet. Il doit rester ouvert pendant le test.

Attention : sauf utilisation explicite des emulateurs prevus, une page locale peut encore se connecter au projet Firebase configure. Ne pas effectuer d'import, de publication ou d'ecriture pendant un simple controle local sans avoir confirme l'environnement et obtenu l'autorisation necessaire.

## Mettre à jour les séries du dispositif historique

1. Ouvrir le pilotage de LivePalmes Direct avec un compte autorise.
2. Utiliser l'action `Admin series`.
3. Choisir le PDF et le mode d'import adapte.
4. Controler le contenu detecte avant de confirmer l'import.
5. Verifier l'affichage des series et les pages PDF.
6. Publier seulement selon la procedure autorisee.

L'import et la publication de series touchent aux donnees de competition. Ils ne doivent pas etre testes sur Firebase de production sans validation explicite.

## Pages consoles générées du dispositif historique

Les pages de roles sont generees depuis `pilotage-livepalmes.html` avec :

```powershell
node tools/build-console-pages.js
```

Pages concernees :

- `live.html` ;
- `speaker.html` ;
- `ja.html` ;
- `video.html` ;
- `bureau-perf.html` ;
- `secretariat.html`.

La verification globale controle leur synchronisation.

## Historique DSQ, forfaits et abandons

Cette fonction concerne uniquement LivePalmes Direct.

L'historique des disqualifications, forfaits et abandons est conserve dans le navigateur pendant l'utilisation. Le bouton `RAZ historique` est disponible sur la console Bureau des performances.

L'export PDF de cet historique est disponible sur les consoles Juge arbitre, Juge video et Bureau des performances.

## Verification et publication

Avant publication :

```powershell
node tools/verify-livepalmes.js
```

Pour un controle navigateur :

```powershell
node tools/verify-livepalmes.js --browser
```

Les tests manuels des series, resultats, PDF, finalistes, medailles et acces Firebase restent necessaires selon le changement realise.

La publication doit suivre `docs/agents/PUBLICATION.md`. Aucun deploiement Firebase ou envoi vers GitHub ne doit etre effectue sans autorisation explicite.
