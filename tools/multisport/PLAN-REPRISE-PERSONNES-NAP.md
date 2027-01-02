# Reprise des personnes NAP et ouverture de la PSP

<!-- description: Plan de transition opérationnel après 007, preuve de couverture d'identité indispensable avant l'ouverture PSP, reprise des contrôles de licences et répétition locale sur fixtures. -->

Complément au [contrat des personnes 007](CONTRAT-PERSONNES-MULTISPORT.md). La reprise des personnes est indépendante de la mise à disposition de leurs tables. Le principe retenu est une identité commune, avec maintien des identifiants NAP, des résultats publiés, des règles sportives et de la continuité du portail.

## 1. Inventaire de travail

Les mesures agrégées TEST du 2 janvier 2027 orientent la charge, sans constituer un inventaire nominatif validé.

| Source NAP | Volume TEST | Décision proposée |
| --- | ---: | --- |
| `nageurs` | 15 824 | Identité, référence native, licence éventuelle, club et état courant. 7 479 sans numéro, dont 3 885 actuellement actifs ; 51 naissances absentes ou à zéro. |
| `officiels` et options | 1 688 et 544 | Identité et fonction, club et options existantes. 1 638 sans licence. Les 33 paires avec un numéro nageur commun sont des candidats ; 27 identités/dates concordent et six nécessitent une revue renforcée. |
| `livepalmes_swimmer_merges` | 2 799 | 2 799 cibles résolues, aucune ancienne source encore présente. Conserver les liens publics et l'origine de la fusion. |
| Affectations `chefsdequipe` / `officielsengager` | 13 787 / 16 354 | Conserver les anciennes affectations et références, notamment `club` et `pourclub` distincts. Aucune conversion automatique en fonction courante. |
| `perfs` / `perfs_relais` | 493 113 / 8 522 | Contrôles de continuité et preuve de participation NAP ; aucun recalcul ni modification. |
| Licences par saison et contrôles de compétition | 1 262 lignes, 30 bilans courants, 66 révisions historiques | Préparer uniquement la preuve actuelle utile et préserver les bilans NAP versionnés. |

Le référentiel historique vivant, les alias et les versions du palmarès sont à recenser à l'aide de `livepalmes_history_current`, `livepalmes_history_people` et `livepalmes_history_aliases`. Le bilan chiffré final inclura ces références, avec leur version exacte.

## 2. Cinq étapes de transition

| Étape | Travail et preuve attendue |
| --- | --- |
| A — extraction privée de RECETTE | Après qualification d'accès, prendre un instantané transactionnel en lecture seule sur les tables InnoDB concernées. Paginer les clés primaires et vérifier l'identité de la base, les bornes, le nombre exact de lignes par famille, les empreintes des colonnes et des sources, et la version du palmarès. Les données nominatives restent dans un dossier privé contrôlé ; la synthèse contient des comptes et des empreintes. |
| B — répétition sans écriture | Normaliser les noms et la licence avec les mêmes conventions que le futur service de création. Produire une proposition déterministe par référence source, une liste de doutes, leurs clés de réservation et le plan de redirections. Conserver les valeurs brutes dans le dossier privé. Un numéro identique accompagné d'une identité divergente ne constitue jamais une identité confirmée. |
| C — reprise dans les seules tables communes | Après validation de chaque lot, conserver les références natives, attribuer ou réutiliser les identifiants centraux dans des transactions idempotentes, isoler les références non rapprochées et installer leurs réservations. Vérifier la réexécution vide, les liens publics, les effectifs et les contrôles avant d'étendre le lot. Cette étape utilise les écritures d'une future procédure qualifiée ; le présent simulateur ne les exécute pas. |
| D — rattrapage des évolutions NAP | Relever les créations, corrections, fusions, suppressions et rattachements depuis l'instantané. Un simple dernier identifiant ne détecte ni modification ni suppression. Au premier passage, préférer une nouvelle lecture bornée par pages avec comparaison des empreintes par identifiant, ou un journal de mutations exhaustif démontré. Vérifier les conflits avec les personnes centrales déjà présentes. |
| E — barrière commune et ouverture | Raccorder tous les écrivains d'identité concernés à une même autorité centrale et au même verrou avant la création, la correction, la licence ou la fusion. Rejouer le contrôle des différences dans une fenêtre maîtrisée, qualifier le circuit sur TEST, vérifier les droits et activer les parcours PSP lorsqu'il respecte tous les critères de couverture. Les services NAP continuent leurs fonctions historiques via les références conservées. |

Après l'étape B, les groupes sont à valider selon les cas suivants.

- Une source unique avec licence au format actuel et identité complète peut proposer une personne centrale, sous réserve d'une recherche exhaustive des autres sources. Un couple nageur/officiel peut proposer une même personne lorsque licence, nom, prénom, naissance et sexe concordent. Les identifiants sources restent distincts même lorsqu'ils portent la même valeur numérique.
- Une référence centrale déjà confirmée est conservée. Un rapprochement par licence et identité concordantes peut proposer un lien vers la personne existante. Les divergences, inversions du nom/prénom, doubles références de même type ou plusieurs personnes centrales restent en revue. Les noms identiques et dates différentes avec des numéros distincts peuvent représenter deux homonymes ; pas de fusion automatique.
- Une ancienne fiche sans licence reste identifiable par son contexte et ses sources. Si plusieurs personnes plausibles existent, réserver les clés et attendre le national. Les fiches même actives avec numéro absent ne sont pas déclarées éligibles. Une identité totalement inexploitable est isolée explicitement, conserve sa référence historique et un éventuel nouveau rapprochement exige une preuve nationale.
- Les redirections natives doivent résoudre leur cible, y compris les chaînes éventuelles. Une cible absente, un cycle, une source encore présente ou un conflit avec un identifiant central déjà attribué sont bloquants pour le rapprochement concerné. Les alias historiques restent résolubles vers la cible vérifiée. Le palmarès sans lien natif confirmé reste une source distincte ; ses alias utilisables alimentent aussi la revue, sans déduire une identité ni une naissance absente.

## 3. Condition de mise en service de `identityCoverage`

La méthode 007 de création vérifie aujourd'hui le référentiel commun uniquement. Une extraction historique ou une requête NAP de lecture exécutée avant la création PSP ne suffit pas à garantir l'absence de doublon. Une création NAP concurrente pourrait survenir entre cette lecture et l'insertion. Les verrous actuellement employés dans `nap-swimmer-creation.js`, `nap-club-person-create.js`, `nap-swimmer-merge.js`, `nap-person-merge.js` et `nap-swimmer-recovery.js` ont des conventions différentes du verrou `ms_person` de 007.

La recommandation est de **conserver les parcours utilisateur NAP, tout en raccordant leurs commandes d'identité à l'autorité commune avant les premières créations PSP réelles**. Les autres traitements NAP continuent leurs propres calculs sportifs et leurs références natives. Les écrivains à inventorier incluent le portail et le national, les imports de compétition, les créations et corrections de licences, le contrôle d'extension, les récupérations, les fusions et suppressions de nageurs et officiels, ainsi que tout accès natif autorisé hors portail. Le contrôle doit démontrer que chacun des écrivains d'identité emploie la même protection. Pour les données présentes dans une seule base fédérale InnoDB, préparer la transaction commune et les preuves de compatibilité. Si une projection doit rester asynchrone ou comporte une intervention externe, conserver l'opération et ses réservations jusqu'à sa résolution vérifiée ; aucun second écrivain indépendant ne doit décider la création de la même identité.

Un tableau de réservation futur devra recenser les clés de recherche bloquantes des cas en revue, en utilisant les mêmes clés numéros/noms/identité et les alias historiques. Les conflits et leurs références restent privés. Le futur service relira ces réservations dans la transaction sous le même verrou que la recherche centrale. Une réservation indisponible ou ambiguë refuse la création et propose une revue nationale. Le schéma 007 actuel ne comporte pas encore cette table de préparation, donc un lot additif et sa qualification seront nécessaires. Les historiques dont les informations sont réellement inutilisables pourront rester isolés, sans empêcher les cas nouveaux portant des preuves complètes. Ils ne seront jamais réattribués automatiquement.

Le signal `identityCoverage` ne devient vrai que pour une preuve serveur fraîche de RECETTE comprenant simultanément les éléments suivants.

1. Inventaire complet attesté, sans référence source non classée, avec comptes source exacts et empreinte de plan approuvée. Le rapprochement d'une personne réelle conserve toutes ses références autorisées.
2. Reprise rejouée avec les résultats attendus, absence de doublon certain, réservations en place et recherche de création testée pour chaque catégorie de doute. Les identités isolées ont une décision de conservation explicite. Les références actives et les redirections anciennes sont résolues ou protégées par leur revue et leur réservation.
3. Modifications NAP survenues entre l'instantané et l'ouverture réconciliées. La dernière qualification couvre les écrivains et l'état des sources au moment de la mise en service.
4. Verrou/autorité commun démontré lors de créations concurrentes NAP et PSP, corrections, reprises et fusions. L'absence de la source, du verrou ou d'une preuve récente ferme la création. Une approbation TEST ne vaut pas autorisation PROD.
5. Droits serveur qualifiés, mesures techniques et parcours NAP vérifiés avant/après. Les résultats, URLs, protocoles et données sportives restent comparables et les comptes historiques actifs conservent leurs accès existants.

L'adaptateur actuel reste fermé tant que ces preuves ne sont pas réunies. Une démonstration de la PSP avec des fixtures ou un espace de préparation sans création nominale réelle est possible avant cela. Une phase anticipée limitée aux identités déjà rapprochées exigerait un contrôle distinct de fraîcheur et de portée, et ne doit pas rendre le booléen global vrai ni ouvrir les créations.

## 4. Licence fédérale et extension Chrome unique

L'extension actuelle exporte déjà un lot (`lot_id`), une saison, un identifiant NAP (`livepalmes_id`), les noms, la naissance, la licence saisie, le contexte de compétition, les faits FFESSM, les indicateurs de comparaison et la date du contrôle. La reprise conserve cette expérience utilisateur. Le lot commun devra dédoublonner les personnes par identifiant central, rattacher les références NAP et PSP concernées et enregistrer une seule preuve. La table commune des contrôles courants est mise à jour par une opération idempotente et les bilans de chaque compétition continuent à figer leur situation et leur règle spécifique. Tant que la source de vérité NAP reste native, son contrôle actuel reste en service. Le raccordement au contrôle commun permettra ensuite de réutiliser une même preuve entre sports, sans deux validations indépendantes du même fait fédéral.

Avant l'import d'un retour, conserver le manifeste serveur de l'export, le hash des champs d'origine, la référence native et la personne commune, les versions d'identité et de licence, la saison choisie et la date requise NAP. Revalider ces éléments avec le retour et la source actuelle. Une ligne rejouée conserve la même opération (lot et source). Une ligne altérée ou ancienne après correction est refusée. Une personne présente dans plusieurs compétitions ou disciplines produit un seul contrôle courant, et un conflit de preuves reste à arbitrer. Une référence native redirigée depuis l'export nécessite une relecture du rapprochement et des versions. La procédure native utilise encore `admin_import` et `national_manual` et ses bilans restent accessibles.

| Statut actuel de l'extension | Contrôle fédéral commun proposé |
| --- | --- |
| `validable` | Numéro déclaré confirmé, identité exacte, date fédérale interprétable. Proposer le fait vérifié et la décision NAP applicable. |
| `licence_expiree` | Date insuffisante au regard du 31 décembre de l'année de fin de saison NAP. Elle peut rester valable aujourd'hui pour le fait fédéral. Ex. au 2 janvier 2027, une date du 30 juin 2027 est factuellement vérifiée mais insuffisante pour NAP 2026-2027. Une date déjà passée donne l'état fédéral expiré. Date inconnue ou doute, revue. |
| `anomalie_licence` | Numéro discordant pour une identité concordante. Revue nationale et aucun remplacement automatique de la licence. |
| `anomalie_identite` | Identité proche ou contradictoire. Revue et aucun fait fédéral validé. |
| `ambigu` / `introuvable` | Ambigu ou non trouvé si la recherche complète est justifiée. Échec technique, état non conclusif. |
| `national_manual` NAP | Décision sportive nationale spécifique à NAP. Elle peut être reconnue par NAP sans preuve de date fédérale et n'alimente donc pas automatiquement une validité commune ni une décision PSP. |

La comparaison du nom actuellement faite par l'extension tolère des sous-chaînes. Pour l'autorité commune, vérifier à nouveau une concordance complète avec les deux ordres du nom et prénom normalisés et la date exacte. Les noms supplémentaires ou discordants nécessitent une revue, sans modifier le comportement du contrôle NAP existant. Le champ `structure_ffessm` est une indication dont le lien fédéral reste à qualifier ; `club_livepalmes` est un contexte sportif. Aucune des deux valeurs ne remplace le club de licence sur la seule foi d'un libellé. Une épreuve à cheval sur deux saisons conserve la saison choisie ; son éventuel contrôle d'ancienne période est inscrit dans le bilan concerné, sans remplacer la preuve commune courante.

La future API FFESSM réutilisera le même modèle (numéro, identité, preuve fédérale, date, club fédéral, versions) et les mêmes contrôles de doublon. Les décisions officielles de la PSP, particulièrement les qualifications, diplômes et niveaux, restent à valider par ses référents.

## 5. Recette et réversibilité

Le module pur `reconciliation/people-rehearsal.mjs` permet de répéter sur des données fictives les propositions, les clés de réservation, les redirections et le contrôle de licence. `node --test test/people-reconciliation.test.mjs` vérifie la cohérence du résultat. Il n'ouvre ni base, ni fichier de données personnelles, ni service distant et ne produit aucune opération d'import. Les empreintes détectent aussi un changement d'une ligne brute qui conserverait la même classification, ou une redirection modifiée vers le même groupe final.

Pour le futur passage RECETTE, exiger un lot complet avec zéro référence non classée, réservations et rejouabilité prouvées. Tester notamment le rapprochement nageur/officiel, six cas de licences divergentes, homonymes, dates absentes, identités historiques, fusion et ancienne URL, récupération NAP, création NAP/PSP concurrente incluant une reprise après interruption, et contrôle d'extension rejoué. Comparer les tables natives et les agrégats sportifs sur un instantané ou en tenant compte des seules mutations métier légitimes intervenues pendant l'essai. Vérifier l'identité, les clubs et performances des fiches de référence, relevés TOP/records/MPF, qualifications, Direct et versions des bilans NAP. Après activation de futures écritures PSP, un retour arrière ferme les nouveaux parcours en conservant les actions et leur journal ; la suppression globale des tables ou la restauration aveugle d'un ancien instantané n'est pas une stratégie viable.

La reprise réelle, le futur stockage des dossiers/réservations, le raccordement des écrivains et l'ouverture des parcours feront l'objet de livraisons et décisions séparées. Le simulateur et les tests ci-dessus ne modifient pas la publication TEST en cours.
