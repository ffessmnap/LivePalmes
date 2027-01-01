"use strict";

const reasons = {
  NAP_BACKUP_OUTSIDE_NIGHT_WINDOW: "GitHub a lancé la tâche hors du créneau autorisé (mardi de 2 h 13 à 4 h 30). La copie a été arrêtée avant toute connexion SQL.",
  LOCK_TIME_BUDGET_EXCEEDED: "L’export MySQL n’a pas pu se terminer dans la limite de 10 minutes de verrouillage. La limite de sécurité a interrompu la copie.",
  RESTORE_PROOF_REQUIRED: "La preuve de restauration NAP est absente, incompatible avec les outils ou la configuration attendue.",
  FEDERAL_RESTORE_PROOF_REQUIRED: "La preuve de restauration de la base NAP fédérale est absente ou ne correspond plus à la cible et aux outils.",
  FEDERAL_BACKUP_NOT_AUTHORIZED: "La sauvegarde NAP fédérale ne dispose pas de la confirmation et du périmètre attendus.",
  FEDERAL_BACKUP_CONFIG_REQUIRED: "La configuration dédiée à la sauvegarde NAP fédérale est absente ou incomplète.",
  FEDERAL_BACKUP_TARGET_REFUSED: "La destination SQL de sauvegarde fédérale ne correspond pas à la cible de production autorisée.",
  FEDERAL_BACKUP_RUNTIME_DRIFT: "Le serveur fédéral ou le schéma MySQL ne correspond plus aux caractéristiques validées.",
  FEDERAL_BACKUP_READ_ONLY_REQUIRED: "Les privilèges du compte fédéral ne correspondent pas au compte de sauvegarde en lecture seule.",
  FEDERAL_BACKUP_TRANSACTIONAL_TABLES_REQUIRED: "Au moins une table fédérale ne permet plus une sauvegarde transactionnelle cohérente.",
  FEDERAL_BACKUP_TLS_REQUIRED: "La connexion au serveur fédéral ne dispose pas du chiffrement TLS obligatoire.",
  FEDERAL_BACKUP_STORED_OBJECTS_REQUIRE_REVIEW: "Des objets SQL supplémentaires nécessitent une vérification avant la sauvegarde fédérale.",
  FEDERAL_BACKUP_EXPORT_TIMEOUT: "L’export de la base fédérale a dépassé la durée maximale autorisée.",
  FEDERAL_BACKUP_SOURCE_CHANGED_DURING_TRIAL: "La base fédérale a changé pendant l'essai de restauration. Refaire cet essai durant une fenêtre sans écriture.",
  FEDERAL_BACKUP_RESTORED_MANIFEST_DIFFERS: "Les données ou la structure restaurées ne correspondent pas à la sauvegarde fédérale.",
  FEDERAL_BACKUP_MANIFEST_BUDGET_EXCEEDED: "Le nombre de lignes à comparer pendant la restauration fédérale dépasse le budget de vérification autorisé.",
  FEDERAL_BACKUP_ISOLATED_COMMAND_FAILED: "Une commande de restauration dans le serveur MySQL isolé a échoué.",
  FEDERAL_BACKUP_RESTORE_DDL_INVALID: "La structure SQL de la copie fédérale ne correspond pas au manifeste capturé.",
  FEDERAL_BACKUP_RESTORED_TABLES_DIFFER: "L'inventaire des tables restaurées diffère de la base fédérale capturée.",
  FEDERAL_BACKUP_TABLE_CONTRACT: "La structure ou le nombre de tables fédérales nécessite un contrôle avant sauvegarde.",
  FEDERAL_BACKUP_ACCOUNT_REQUIRED: "Le compte de service dédié à la sauvegarde fédérale ne correspond pas au compte attendu.",
  FEDERAL_BACKUP_GRANTS_REQUIRED: "Les privilèges du compte de sauvegarde fédéral n'ont pas pu être vérifiés.",
  FEDERAL_BACKUP_ERROR: "La sauvegarde fédérale a été interrompue. Le détail technique doit être vérifié dans le run.",
  A2_RESTORE_PROOF_REQUIRED: "La preuve de restauration Firebase est absente ou incompatible avec les outils ou le périmètre actuel.",
  A2_AUTH_RECOVERY_POLICY_REQUIRED: "La politique autorisée de récupération des comptes Firebase n’est pas renseignée correctement.",
  BACKUP_DISABLED: "La sauvegarde NAP est désactivée dans la configuration.",
  A2_BACKUP_DISABLED: "La sauvegarde Firebase est désactivée dans la configuration.",
  BACKUP_NOT_AUTHORIZED: "La confirmation de sauvegarde NAP est absente ou incorrecte.",
  A2_BACKUP_NOT_AUTHORIZED: "La confirmation de sauvegarde Firebase est absente ou incorrecte.",
  NAP_PASSWORD_MISSING: "Le mot de passe NAP attendu ne peut pas être utilisé.",
  BACKUP_PRIVILEGES_MISSING: "Les privilèges SQL nécessaires à la copie cohérente ne sont pas disponibles.",
  DUMP_CLIENT_PREFLIGHT_FAILED: "Le contrôle préalable du client MySQL ou de ses options a échoué.",
  DUMP_CLIENT_CONFIG_UNREADABLE: "Le client MySQL ne peut pas lire sa configuration.",
  DUMP_CLIENT_OPTIONS_INVALID: "Le client MySQL refuse une option d’export.",
  DUMP_TLS_FAILED: "La connexion chiffrée TLS du client MySQL a échoué.",
  DUMP_PROCESS_FAILED: "Le processus d’export MySQL s’est arrêté avant de produire un résultat exploitable.",
  EMPTY_DUMP: "L’export MySQL est vide.",
  NAP_RUNTIME_DRIFT: "Le serveur MySQL ne correspond plus aux caractéristiques attendues.",
  DATABASE_BUDGET_EXCEEDED: "La taille de la base NAP dépasse la limite autorisée.",
  SQL_BUDGET_EXCEEDED: "La taille de l’export SQL dépasse la limite autorisée.",
  COMPRESSED_BUDGET_EXCEEDED: "La taille de l’export SQL compressé dépasse la limite autorisée.",
  TABLE_BUDGET_EXCEEDED: "Le nombre de tables NAP dépasse la limite autorisée.",
  STORED_OBJECTS_REQUIRE_REVIEW: "Des routines, événements ou déclencheurs SQL nécessitent une vérification avant sauvegarde.",
  ARCHIVE_BUDGET_EXCEEDED: "L’archive Firebase dépasse la taille maximale autorisée.",
  DOCUMENT_BUDGET_EXCEEDED: "Le volume Firestore dépasse le nombre ou la taille de documents autorisés.",
  DOCUMENT_COUNT_DIFFERS: "Le nombre de documents exportés diffère de l’inventaire initial.",
  AUTH_BUDGET_EXCEEDED: "Le nombre de comptes Firebase dépasse la limite autorisée.",
  AUTH_RECORDS_INCOMPLETE: "L’inventaire des comptes Firebase est incomplet ou contient des entrées inattendues.",
  AUTH_IMPORT_REJECTED: "L’émulateur d’authentification a refusé la récupération de comptes.",
  STORAGE_BUDGET_EXCEEDED: "Le volume des fichiers Storage dépasse une limite autorisée.",
  STORAGE_OBJECT_DIFFERS: "Le contenu d’un fichier Storage diffère de son empreinte ou sa taille attendue.",
  SHARED_DRIVE_FOLDER_NOT_WRITABLE: "Le dossier Drive partagé n’est pas accessible en écriture au compte de sauvegarde.",
  DRIVE_FOLDER_REQUIRED: "Le dossier Drive de sauvegarde n’est pas renseigné correctement.",
  A2_FOLDER_REQUIRED: "Le dossier Drive de sauvegarde Firebase n’est pas renseigné correctement.",
  DRIVE_UPLOAD_VERIFICATION_FAILED: "Le dépôt Drive n’a pas pu être confirmé avec les métadonnées et l’empreinte attendues.",
  DRIVE_UPLOAD_ID_MISSING: "Drive n’a pas retourné l’identifiant du fichier déposé.",
  DRIVE_DOWNLOAD_FAILED: "La copie chiffrée n’a pas pu être téléchargée depuis Drive.",
  DRIVE_DOWNLOAD_DIFFERS: "La copie téléchargée depuis Drive ne correspond pas à l’empreinte attendue.",
  DRIVE_DOWNLOAD_METADATA_DIFFERS: "Les métadonnées de la copie Drive diffèrent du reçu attendu.",
  DRIVE_DOWNLOAD_BUDGET_EXCEEDED: "La taille du téléchargement Drive dépasse la limite autorisée.",
  ENCRYPTION_KEY_REQUIRED: "La clé de chiffrement NAP attendue est absente ou invalide.",
  BACKUP_KEY_REQUIRED: "La clé de chiffrement Firebase attendue est absente ou invalide.",
  ENCRYPTION_VERIFICATION_FAILED: "La vérification du chiffrement de la copie NAP a échoué.",
  RESTORE_EMULATOR_HEAP_EXHAUSTED: "La mémoire Java de l’émulateur de restauration Firebase a été épuisée.",
  RESTORE_EMULATOR_NOT_READY: "Les émulateurs Firebase n’ont pas démarré dans le délai prévu.",
  RESTORE_EMULATOR_EXITED: "Un émulateur Firebase s’est arrêté avant d’être prêt.",
  RESTORE_MODULE_RESOLUTION_FAILED: "Un module nécessaire à l’émulateur Firebase est introuvable.",
  ISOLATED_RESTORE_COMMAND_FAILED: "Une commande de récupération MySQL isolée a échoué.",
  ISOLATED_RESTORE_NOT_READY: "Le serveur MySQL de récupération isolée n’a pas démarré dans le délai prévu.",
  ISOLATED_RESTORE_FAILED: "La récupération isolée a échoué sans autre motif technique exploitable.",
  RESTORE_ISOLATION_REQUIRED: "Les conditions d’isolation de la restauration n’ont pas été confirmées.",
  RESTORE_RECEIPT_INVALID: "Le reçu de comparaison de la restauration Firebase est invalide.",
  RESTORED_SQL_DIFFERS: "Le SQL récupéré ne correspond pas au SQL exporté.",
  RESTORED_FIRESTORE_DATA_DIFFERS: "Les données Firestore restaurées ne correspondent pas aux données exportées.",
  RESTORED_FIRESTORE_COUNT_DIFFERS: "Le nombre de documents Firestore restaurés est différent.",
  RESTORED_AUTH_DIFFERS: "Les comptes Firebase restaurés diffèrent des comptes exportés.",
  RESTORED_AUTH_COUNT_DIFFERS: "Le nombre de comptes Firebase restaurés est différent.",
  RESTORED_FILE_BYTES_DIFFER: "Le contenu d’un fichier restauré diffère du contenu sauvegardé.",
  RESTORED_FILE_METADATA_DIFFERS: "Les métadonnées d’un fichier restauré sont différentes.",
  RESTORED_TOTP_METADATA_DIFFERS: "Les métadonnées TOTP récupérées sont différentes.",
  MONITOR_READ_FAILED: "L’API GitHub n’a pas fourni une réponse exploitable pour le contrôle.",
  MONITOR_RUN_BUDGET_EXCEEDED: "Le nombre de lancements à contrôler dépasse la limite de surveillance.",
  MONITOR_ARTIFACT_BUDGET_EXCEEDED: "Les artefacts du lancement ne peuvent pas être contrôlés dans la limite prévue.",
  OPERATION_FAILED: "Une opération NAP a échoué sans autre motif technique exploitable.",
  A2_BACKUP_FAILED: "Une opération Firebase a échoué sans autre motif technique exploitable."
};

const groupedCodes = [
  [["DEDICATED_ACCOUNT_REQUIRED", "GOOGLE_TOKEN_MISSING", "TOKEN_MISSING", "TLS_REQUIRED"], "L’authentification ou la connexion sécurisée a échoué."],
  [["DUPLICATE_TABLE", "INVALID_TABLE_NAME", "UNSUPPORTED_TABLE_OR_VIEW", "DUMP_TABLE_NAMES_INVALID", "GRANT_BUDGET_EXCEEDED", "LINUX_CLIENT_IDENTITY_REQUIRED"], "Un prérequis technique de l’export NAP a été refusé."],
  [["COUNT_RESPONSE_INVALID", "QUERY_RESPONSE_INVALID", "DOCUMENT_CURSOR_STALLED", "DOCUMENT_PATH_REFUSED", "FIRESTORE_INTEGER_PRECISION_INVALID", "FIRESTORE_VALUE_TYPE_INVALID", "FIRESTORE_VALUE_TYPE_UNSUPPORTED"], "Une réponse ou une donnée Firestore n’a pas passé les vérifications d’export."],
  [["AUTH_CURSOR_STALLED", "AUTH_HASH_CONFIG_REQUIRED", "AUTH_MFA_METADATA_UNSUPPORTED", "AUTH_MFA_RECOVERY_POLICY_REQUIRED", "AUTH_PROVIDER_BUDGET_EXCEEDED", "AUTH_RESPONSE_INVALID", "AUTH_RESTORE_DATA_INVALID", "AUTH_TENANTS_REQUIRE_REVIEW"], "Une condition de récupération des comptes Firebase n’a pas été satisfaite."],
  [["STORAGE_CHECKSUM_REQUIRED", "STORAGE_CURSOR_STALLED", "STORAGE_ARCHIVE_DIFFERS"], "Une vérification des fichiers Storage a échoué."],
  [["PROJECT_REFUSED", "SOURCE_BUCKET_REFUSED", "SOURCE_PROJECT_REFUSED", "SOURCE_URL_REFUSED", "SOURCE_WRITE_REFUSED", "RESPONSE_BUDGET_EXCEEDED"], "Un accès à la source ou une limite de lecture a été refusé par sécurité."],
  [["RESTORE_BUNDLE_INVALID", "RESTORE_CURSOR_STALLED", "RESTORE_IMAGE_INVALID", "RESTORE_LOCAL_ENDPOINT_REQUIRED", "RESTORE_RUNNER_REQUIRED", "RESTORE_TABLES_INVALID", "ISOLATED_RESTORE_TARGET_REQUIRED", "FIXTURE_SECRET_REFUSED"], "Un contrôle technique de la récupération isolée a échoué."],
  [["A2_FIXTURE_MANUAL_REQUIRED", "A2_MAIN_REQUIRED", "A2_TRIAL_MANUAL_REQUIRED", "INVALID_MODE", "DECRYPT_PATHS_REQUIRED"], "Le mode ou le contexte d’exécution n’est pas autorisé."]
];
for (const [codes, reason] of groupedCodes) for (const code of codes) reasons[code] = reason;

function reasonFor(code) {
  if (typeof code !== "string") return undefined;
  if (Object.hasOwn(reasons, code)) return reasons[code];
  const http = /^(REMOTE_HTTP|SOURCE_HTTP|RESTORE_LOCAL_HTTP|RESTORE_FIRESTORE_COMMIT_HTTP|RESTORE_FIRESTORE_READ_HTTP|RESTORE_AUTH_IMPORT_HTTP|RESTORE_AUTH_READ_HTTP|RESTORE_STORAGE_WRITE_HTTP|RESTORE_STORAGE_READ_HTTP)_([345][0-9]{2})$/.exec(code);
  if (http) {
    const labels = { REMOTE_HTTP: "Un service distant utilisé pour la sauvegarde", SOURCE_HTTP: "Une API source Firebase", RESTORE_LOCAL_HTTP: "Un émulateur de récupération", RESTORE_FIRESTORE_COMMIT_HTTP: "L’écriture Firestore dans l’émulateur", RESTORE_FIRESTORE_READ_HTTP: "La relecture Firestore dans l’émulateur", RESTORE_AUTH_IMPORT_HTTP: "L’import des comptes dans l’émulateur", RESTORE_AUTH_READ_HTTP: "La relecture des comptes dans l’émulateur", RESTORE_STORAGE_WRITE_HTTP: "L’écriture Storage dans l’émulateur", RESTORE_STORAGE_READ_HTTP: "La relecture Storage dans l’émulateur" };
    return labels[http[1]] + " a retourné une erreur HTTP " + http[2] + ".";
  }
  const mysql = /^(CLIENT_LOGIN_)?DUMP_MYSQL_([0-9]{3,5})$/.exec(code);
  if (mysql) return (mysql[1] ? "La connexion préalable MySQL" : "L’export MySQL") + " a échoué avec le code MySQL " + mysql[2] + ".";
  if (/^CLIENT_LOGIN_DUMP_(CLIENT_CONFIG_UNREADABLE|CLIENT_OPTIONS_INVALID|TLS_FAILED|PROCESS_FAILED)$/.test(code)) return "La connexion préalable MySQL a échoué. " + reasons[code.slice("CLIENT_LOGIN_".length)];
  return undefined;
}

function diagnosticFromLogs(log, source) {
  const prefix = source === "firebase" ? "A2" : "NAP";
  const pattern = new RegExp("^(?:[0-9T:.-]+Z )?Sauvegarde " + prefix + " arretee : ([A-Z0-9_]{1,100})\\.", "gm");
  const matches = [...String(log).matchAll(pattern)];
  for (const match of matches.reverse()) {
    if (reasonFor(match[1])) return match[1];
  }
  // The NAP preflight throws its safe code directly when the protected proof is invalid.
  if (source === "nap") {
    const preflight = /^(?:[0-9T:.-]+Z )?Error: (RESTORE_PROOF_REQUIRED|BACKUP_DISABLED|BACKUP_NOT_AUTHORIZED|FEDERAL_RESTORE_PROOF_REQUIRED|FEDERAL_BACKUP_NOT_AUTHORIZED)\s*$/m.exec(log);
    if (preflight) return preflight[1];
  }
  return undefined;
}

function stepLabel(name, source) {
  if (!name) return undefined;
  if (name.startsWith("Run google-github-actions/auth@")) return "Authentification Google";
  if (name.startsWith("Run actions/checkout@")) return "Récupération du code";
  if (name.startsWith("Run actions/setup-node@")) return "Préparation de Node.js";
  const labels = {
    "Set up job": "Préparation de l’exécuteur GitHub",
    "Verifier le creneau nocturne avant les secrets et les acces reseau": "Vérification du créneau de nuit",
    "Verifier les garde-fous avant les secrets et les acces reseau": "Vérification des conditions et de la preuve NAP",
    "Verifier les gardes avant secrets et acces reseau": "Vérification des conditions et de la preuve Firebase",
    "Installer les dependances existantes": "Installation des dépendances",
    "Installer le CLI deja verrouille sans script": "Installation des dépendances Firebase",
    "Preparer les outils epingles existants": "Préparation des outils de restauration",
    "Preparer les seuls emulateurs hors donnees reelles": "Préparation des émulateurs isolés",
    "Verifier sauvegarder ou essayer la recuperation isolee": "Export NAP, dépôt Drive ou récupération isolée",
    "Copier ou tester uniquement la recuperation isolee": "Export Firebase, dépôt Drive ou récupération isolée",
    "Conserver la copie chiffree meme si Drive ou la restauration echoue": "Conservation de la copie chiffrée",
    "Conserver uniquement les copies chiffrees": "Conservation des copies chiffrées",
    "Conserver le recu technique sans donnees metier ni secret": "Conservation du reçu technique",
    "Conserver le recu technique sans donnee ni secret": "Conservation du reçu technique"
  };
  return Object.hasOwn(labels, name) ? labels[name] : "Étape technique " + (source === "nap" ? "NAP" : "Firebase");
}

module.exports = { reasonFor, diagnosticFromLogs, stepLabel };
