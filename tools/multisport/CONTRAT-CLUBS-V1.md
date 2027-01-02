# R04 — contrat clubs v1, proposition commune

<!-- description: Formats d'identification, fiche club, import à blanc R03, projection NAP R12 et invariants de coexistence pour revue des trois livrables. -->

**Version de proposition 0.1.0, formats v1.** Les schémas exécutables se trouvent dans [packages/contracts/src/index.ts](packages/contracts/src/index.ts). Ils sont stricts au niveau des propriétés déclarées. Les types TypeScript sont déduits des schémas ; les adaptateurs doivent valider au point d'entrée.

## Identifiants et références

| Champ | Type v1 | Règle |
|---|---|---|
| clubId, territoryId, version, expectedClubVersion | chaîne décimale positive canonique | BIGINT UNSIGNED, 1..18446744073709551615, sans zéros initiaux ; null uniquement pour référence inconnue déclarée nullable. |
| operationId | UUID canonique minuscule | Unique par opération, stable lors des nouvelles tentatives ; UUID RFC en versions 1 à 8. |
| sourceReference | objet sourceSystem, sourceEntity, sourceId | Identifiant source exact, chaîne non vide, limites 40/40/128. Système et entité participent à l'unicité. |
| nativeReference | objet sourceSystem=NAP, sourceEntity=clubs, sourceId | Identifiant num_club canonique, plage 1..2147483647 (INT signé historique confirmé dans les fixtures NAP). Conversion en entier uniquement dans l'adaptateur après contrôle de la nature et de la correspondance. |
| territoryReference | objet sourceSystem, sourceCode | Le code exact appartient au système déclaré. Exemple NAP_NATIVE:12 = Nouvelle-Calédonie ; NAP_PORTAL:12 = Corse ; NAP_NATIVE:23 = Corse. |
| numéro fédéral | chaîne | Valeur brute et normalisée distinctes, 80 caractères max. Les zéros et séparateurs significatifs sont conservés ; la règle de normalisation dépend de l'extraction qualifiée. |
| date civile | AAAA-MM-JJ (DATE) | Valeur inconnue null, dates historiques conservées avec leur précision. |
| instant | AAAA-MM-JJTHH:mm:ss.SSSZ | UTC (DATETIME(3) en base). |
| empreinte | chaîne 64 caractères hexadécimaux minuscules | SHA256, définition des octets hachés explicite par producteur. |

L'identifiant NAP natif, le BIGINT commun, l'UID Firebase et le numéro fédéral sont des catégories distinctes. Les profils et projections Firebase NAP demeurent sur leurs références historiques. Un rapprochement par code territorial seul est invalide.

## Fiche club `club/v1`

Le format est privé et destiné à une interface authentifiée autorisée. Tous les champs ci-dessous sont requis, les valeurs inconnues des champs facultatifs valent null.

| Propriété | Contenu |
|---|---|
| schema, clubId, version | `club/v1`, identifiant commun, révision positive. |
| identity | officialName (200), shortName (64), countryCode (ISO alpha-2, forme 2 lettres majuscules), territoryId, city (120), logoRef (512). |
| contacts | streetAddress (255), postalCode (20), generalEmail (254), phone (50), website (512). |
| visibility | publicAddress, publicPostalCode, publicEmail, publicPhone, publicWebsite, booléens ; choix initiaux privés sauf valorisation autorisée et tracée. |
| structureStatus | active, inactive, archived, unknown. |
| affiliationStatus | active, inactive, unknown. |
| registrations[] | federationCode (32), numberRaw, numberNormalized, sourceSystem, confirmedAt, evidenceRef (255) nullable. Une seule inscription courante par fédération, confirmée. |
| sourceReferences[] | références natives confirmées, uniques par système/entité/ID. |
| disciplines[] | disciplineCode (32, majuscules), federalPractice (yes/no/unknown), operationalStatus (active/inactive/dormant). Une ligne par code. |

Une pratique déclarée ne rend pas une discipline active. Deux disciplines peuvent avoir des états différents. Les inscriptions fédérales ambiguës restent dans l'import/revue et ne sont pas déclarées dans registrations tant que non confirmées. La projection publique de core sélectionne identité et numéros confirmés, et coordonnées selon les booléens de visibilité. Elle est destinée à une fiche dont la publication est déjà autorisée par le futur service ; les décisions d'éligibilité à l'annuaire, la validation d'URL de logo/site et les droits sont à qualifier dans les services R11.

## Import `club-import-row/v1`, R03

Exemple de proposition de rapprochement à examiner, purement fictif :

```json
{
  "schema": "club-import-row/v1",
  "sourceSystem": "FEDERAL_FIXTURE",
  "contentHash": "aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa",
  "formatVersion": "csv-v1",
  "datasetDate": null,
  "rowNumber": 1,
  "sourceKey": "00023",
  "raw": {
    "federal_club": " 01-0023 ",
    "committee": "12"
  },
  "normalized": {
    "identity": {
      "officialName": "Club fictif",
      "shortName": "CF",
      "countryCode": "FR",
      "city": "Ville fictive",
      "logoRef": null
    },
    "territoryReference": {
      "sourceSystem": "NAP_NATIVE",
      "sourceCode": "12"
    },
    "contacts": {
      "streetAddress": null,
      "postalCode": null,
      "generalEmail": null,
      "phone": null,
      "website": null
    },
    "structureStatus": "unknown",
    "affiliationStatus": "unknown",
    "federationCode": "FFESSM",
    "numberRaw": " 01-0023 ",
    "numberNormalized": "01-0023",
    "practices": [
      { "disciplineCode": "NAP", "federalPractice": "unknown" }
    ]
  },
  "proposal": {
    "outcome": "review",
    "reason": "Correspondance du numéro à confirmer"
  }
}
```

- Lot identifié par sourceSystem, contentHash du fichier original, formatVersion du mapping ; format de ligne indépendant, déclaré schema. datasetDate nullable.
- rowNumber entier 1..4294967295, sourceKey null ou texte 128 max. Le JSON raw conserve les données brutes, y compris les formes invalides ; les lexèmes des identifiants doivent être lus sous forme de texte dès l'adaptateur. La validation refuse un entier JSON brut hors plage sûre. Le fichier privé original et son empreinte restent la preuve complète. Aucun chiffre d'identifiant n'est reconstruit après une conversion destructive.
- normalized reprend l'identité sans territoryId, une territoryReference typée nullable, les contacts, statuts, numéro et organisme facultatifs, pratiques déclarées. Un numéro normalisé non null nécessite numéro brut et organisme. Un groupe peut rester en revue avec normalized null.
- proposal est une union discriminée. matched exige clubId et expectedClubVersion, reason. new, review, invalid comportent reason uniquement, longueur 255. Une proposition matched ou new requiert normalized non null. matched reste une proposition d'import, pas une écriture ni une inscription fédérale acquise.
- Le lot doit compter toutes les lignes. Pour un fichier par discipline, une seule proposition agrégée par groupe et aucune application indépendante des lignes. R03 maintient son enveloppe de groupement (stagingKey, numberGroupKey, localOutcome dont grouped, nativeReference candidate) hors contrat individuel. Le SQL de prévisualisation prévoit staging_group_key pour relier chaque ligne à sa proposition ; une opération d'application durable est portée par une ligne d'ancrage et les autres lignes sont reçues dans le même groupe. La référence NAP candidate avant allocation de clubId reste une preuve de proposition ; une référence confirmée est persistée dans ms_club_source_ids uniquement après allocation et vérification. La clé, l'ancrage et l'unicité transactionnelle de groupe sont à valider dans un contrat de lot avec R03/R11 avant writer.

Application ultérieure : comparer la révision, préserver le champ géré par le club, conserver les sources d'origine, laisser en revue les ambiguïtés et absences d'une extraction. Pas de création native pour un club PSP seul. Le choix du numéro fédéral officiel, le territoire et les états de club requièrent le circuit de décision prévu.

## Projection `nap-club-projection/v1`, R12

```json
{
  "schema": "nap-club-projection/v1",
  "operationId": "d3bc1502-3db6-4d05-ac85-12e4b8824d33",
  "clubId": "9007199254740993",
  "expectedClubVersion": "12",
  "nativeReference": {
    "sourceSystem": "NAP",
    "sourceEntity": "clubs",
    "sourceId": "587"
  },
  "lastNativeFingerprint": "bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb",
  "state": "confirmed"
}
```

expectedClubVersion est la révision de la fiche commune à projeter, et doit rester stable pour cet UUID. nativeReference et lastNativeFingerprint sont nuls avant provision, présents tous deux pour une confirmation. Une référence déjà connue peut être fournie dans un état en attente avant relevé de son empreinte. Une empreinte sans référence est refusée. Les états pending, processing, confirmed, anomaly sont techniques.

En accord avec le contrat préparatoire R12, lastNativeFingerprint correspond au lecteur NAP actuel `nap-club-values.fingerprint`. Le futur plan privé du worker, lié par operationId au message `sync-operation/v1` et à la ligne ms_sync_operations, devra contenir le type de commande provision/édition, les champs cibles autorisés, la version de commande et la version précédemment projetée, l'empreinte privée complète des 18 champs natifs (CAS des mutations privées), le hash du payload immuable et la génération d'autorité approuvée. Le payload et son hash doivent être persistés atomiquement avec la version source. Le reçu privé doit confirmer mapping, empreinte et version réellement relus. La forme exacte de ce payload spécialisé, les règles de supersession et la sérialisation canonique des 18 champs restent des arbitrages R12 avant toute opération.

La ligne durable possède une unicité sur référence d'entité typée + version + cible + nature d'opération et une clé primaire UUID. Une nouvelle tentative avec le même UUID et un contenu différent est un conflit. Les états et reçus doivent être comparés avant réessai, la génération active contrôlée, et les inscriptions au calendrier ne peuvent dépendre d'une projection incomplète. Les transactions, l'ordre des révisions, la mise en sommeil et les profils existants restent à valider avec l'adaptateur.

## Points d'intégration immédiats

- R03 doit fournir la référence territoriale structurée, mapper les formats et identifiants source sans perte et conserver les cas par groupe. Les codes réellement utilisés par le SI fédéral restent à confirmer.
- R12 est seul responsable du contrôle de représentabilité dans les longueurs NAP (nom 140, sigle 40, fédéral 24, ville 100, code postal 16 dans les contrats existants). Refuser ou faire revoir tout écart ; les champs propres NAP restent préservés.
- Les données communes restent préparatoires tant que l'autorité n'a pas été transférée avec accord. Les deux contrats candidats n'introduisent aucun accès réel.
