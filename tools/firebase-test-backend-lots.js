"use strict";

const PROJECT_ID = "livepalmes-test";

const LOTS = Object.freeze({
  "history-identities": ["initializeNapHistoryIdentityTest", "manageNapHistoryIdentity"],
  nap: ["getNapSwimmerPerformances", "exportNapPublicPage", "readNapPublicSwimmer", "syncNapClubAccountEmails", "manageDamienHebertEdition"],
  access: [
    "getCurrentAccessUser", "createOrUpdateAccessUser", "listAccessUsers", "setAccessUserStatus",
    "deleteAccessUser", "requestAccessUserDeletion", "listAccessUserDeletionRequests",
    "resolveAccessUserDeletionRequest", "updateCurrentAccountEmail", "setRolePins", "verifyPin",
    "rebuildAccessDirectoryIndexNextPage", "rebuildAccessDirectorySnapshotNextPage"
  ],
  "engagement-core": [
    "getEngagementAutomaticMailControl", "updateEngagementAutomaticMailControl",
    "grantEngagementQualificationException",
    "acknowledgeEngagementQualificationAlert",
    "listEngagementQualificationSources", "processEngagementQualificationJob", "requestEngagementQualificationDerogation", "listEngagementQualificationRequests", "resolveEngagementQualificationRequest", "revalidateEngagementQualificationCache", "syncEngagementQualificationTargets",
    "listEngagementAccessRequests",
    "syncEngagementClubEntryToCompetitionSummary", "syncEngagementMailRecipientIndex",
    "rebuildEngagementMailRecipientIndexNextPage", "syncEngagementClubPersonToRoster",
    "syncPerformanceSwimmerToEngagementClubRoster", "syncEngagementClubSwimmerToRoster",
    "listEngagementCompetitions", "listEngagementCalendarEvents", "getEngagementCalendarEvent",
    "createEngagementCalendarEvent", "updateEngagementCalendarEvent", "deleteEngagementCalendarEvent",
    "listEngagementOpenWaterCourses", "addEngagementOpenWaterCourse", "setEngagementOpenWaterCourseStatus",
    "getEngagementCompetition", "uploadEngagementCompetitionDocument", "updateEngagementCompetitionDocument",
    "getNationalFeaturedDocuments", "saveNationalFeaturedDocuments",
    "deleteEngagementCompetitionDocument", "previewEngagementCompetitionDocumentNotification",
    "getEngagementClubEntry", "preloadEngagementClubWorkspaces", "generateEngagementClubRecapPdf",
    "listEngagementCompetitionClubRecaps", "getEngagementCompetitionStatistics",
    "generateEngagementClubRecapPdfForAdmin", "generateEngagementCompetitionClubRecapPdfs",
    "generateEngagementCompetitionTxtExport", "saveEngagementClubTeamLeader", "removeEngagementClubTeamLeader",
    "listEngagementClubPeople", "saveEngagementClubPerson", "setEngagementClubPersonStatus",
    "saveEngagementClubOfficials", "listEngagementClubSwimmers", "setEngagementClubSwimmerActivityStatus",
    "rebuildEngagementClubAggregates", "previewEngagementClubSwimmerCreation",
    "previewEngagementClubSwimmerRecovery", "recoverEngagementClubSwimmer", "createEngagementClubSwimmer",
    "listEngagementNationalClubSwimmers", "searchEngagementNationalSwimmers",
    "validateEngagementSwimmerLicenses",
    "requestEngagementClubSwimmerChange", "listEngagementSwimmerChangeRequests",
    "getEngagementNationalAdministrationOverview", "listEngagementNationalClubs",
    "getPublicEngagementClubDirectory", "saveEngagementNationalClub", "deleteEngagementNationalClub",
    "getPortalPendingRequestOverview",
    "setEngagementNationalClubSwimmerStatus", "requestEngagementClubSwimmerDeletion",
    "deleteEngagementNationalClubSwimmer", "listEngagementSwimmerDeletionRequests",
    "resolveEngagementSwimmerDeletionRequest", "searchEngagementNationalSwimmerMergeTargets",
    "listEngagementNationalClubPeople", "setEngagementNationalClubPersonStatus",
    "deleteEngagementNationalClubPerson", "listEngagementNationalAuditLogs",
    "mergeEngagementNationalClubPerson", "previewEngagementClubEntryTimes",
    "getEngagementClubEntryTimeHistory", "previewEngagementClubSwimmerEventTimes",
    "previewEngagementClubSwimmerEventTimesBatch", "saveEngagementClubIndividualEntries",
    "saveEngagementClubSwimmerSelection", "saveEngagementClubSwimmerSelections",
    "saveEngagementClubSwimmers", "saveEngagementClubRelays", "createEngagementCompetition", "managePortalNews",
    "updateEngagementCompetition", "deleteEngagementCompetition", "requestEngagementCompetitionDeletion",
    "listEngagementCompetitionDeletionRequests", "resolveEngagementCompetitionDeletionRequest"
  ],
  performance: [
    "getDtnSeasons", "updateDtnSeason", "getDtnSeasonOverview", "listDtnSeasonSources",
    "previewCompetitionImport", "listCompetitionImports", "updateCompetitionImportRecordAlertDecision",
    "buildDtnQualificationView", "refreshDtnQualificationCache", "getDtnQualificationOverview",
    "refreshDtnListingCache", "getDtnListingOverview", "rebuildPerformanceSwimmerIndexNextPage",
    "rebuildPerformanceTopIndexNextPage", "importHistoricalPerformanceRows", "exportAdditionalPerformanceData",
    "getPerformanceBaseMigrationStatus", "migratePerformanceBaseNextChunk",
    "getPerformancePublicationJobStatus", "getNapPerformanceAdministration"
  ],
  publications: [
    "manageLivePalmesDirect",
    "storeCompetitionPdf", "deleteCompetitionPdf", "syncOfficialResultToPublicIndex",
    "rebuildEngagementCompetitionCalendars",
    "syncEngagementCompetitionToCalendar", "syncEngagementCalendarEventToCalendar",
    "syncPublicRecordsData", "publishPerformancePublicData",
    "createCompetitionImport", "resumeCompetitionImportPublication", "deleteCompetitionImport",
    "publishPerformanceCorrectionJob", "retryPerformancePublicationJob", "savePerformanceCorrection",
    "updateEngagementNationalSwimmerIdentity", "mergeEngagementNationalClubSwimmer",
    "repairEngagementNationalSwimmerMergePublication"
  ],
  email: [
    "prepareEngagementLicenseControlBatch",
    "submitEngagementAccessRequest", "resolveEngagementAccessRequest",
    "updateCurrentEmailNotificationPreferences", "disableCompetitionEmailNotifications",
    "notifyEngagementCompetitionDocuments", "listEngagementCompetitionMailJobs",
    "prepareEngagementOpeningNotificationEmails", "prepareEngagementClubRecapEmails",
    "sendEngagementPreparedEmails", "resolveEngagementSwimmerChangeRequest", "processNapCompetitionNotifications", "processNapNotificationTask"
  ],
  schedulers: ["resumePerformancePublicationJobs", "closeDueEngagementCompetitions"]
});

// NAP-retired endpoints stay declared/deployed for compatibility. Ordinary
// and targeted lots omit them; no remote deletion is requested by this list.
const NAP_RETIRED_FUNCTIONS = Object.freeze([
  "rebuildEngagementCompetitionCalendars",
  "syncEngagementCompetitionToCalendar",
  "syncEngagementCalendarEventToCalendar",
  "syncEngagementClubEntryToCompetitionSummary",
  "syncEngagementClubPersonToRoster",
  "syncPerformanceSwimmerToEngagementClubRoster",
  "syncEngagementClubSwimmerToRoster",
  "rebuildEngagementClubAggregates",
  "requestEngagementClubSwimmerDeletion",
  "listEngagementSwimmerDeletionRequests",
  "resolveEngagementSwimmerDeletionRequest",
  "previewEngagementClubEntryTimes",
  "saveEngagementClubSwimmers",
  "requestEngagementCompetitionDeletion",
  "resolveEngagementCompetitionDeletionRequest",
  "resumeCompetitionImportPublication",
  "refreshDtnQualificationCache",
  "getDtnQualificationOverview",
  "refreshDtnListingCache",
  "getDtnListingOverview",
  "rebuildPerformanceSwimmerIndexNextPage",
  "rebuildPerformanceTopIndexNextPage",
  "importHistoricalPerformanceRows",
  "exportAdditionalPerformanceData",
  "publishPerformancePublicData",
  "getPerformanceBaseMigrationStatus",
  "migratePerformanceBaseNextChunk",
  "publishPerformanceCorrectionJob",
  "resumePerformancePublicationJobs",
  "getPerformancePublicationJobStatus",
  "retryPerformancePublicationJob",
  "syncEngagementQualificationTargets",
  "revalidateEngagementQualificationCache",
  "requestEngagementQualificationDerogation",
  "listEngagementQualificationRequests",
  "resolveEngagementQualificationRequest",
  "repairEngagementNationalSwimmerMergePublication",
  "buildDtnQualificationView",
  "preloadEngagementClubWorkspaces"
]);
// Audited endpoints with no current NAP caller. Keep declarations for rollback,
// but never recreate them through an ordinary or targeted publication lot.
const NAP_UNUSED_FUNCTIONS = Object.freeze([
  "syncPublicRecordsData",
  "listEngagementNationalClubSwimmers",
  "getEngagementNationalAdministrationOverview",
  "listEngagementCompetitionDeletionRequests"
]);
const retiredNapNames = new Set([...NAP_RETIRED_FUNCTIONS, ...NAP_UNUSED_FUNCTIONS]);
function activeLotFunctions(lot) {
  if (!Object.prototype.hasOwnProperty.call(LOTS, lot)) throw new Error("Lot Firebase inconnu: " + lot);
  return LOTS[lot].filter(name => !retiredNapNames.has(name));
}

const METADATA = Object.freeze({
  "history-identities": {
    secrets: ["LIVEPALMES_NAP_PASSWORD"],
    apis: ["cloudfunctions.googleapis.com", "run.googleapis.com", "cloudbuild.googleapis.com", "artifactregistry.googleapis.com", "secretmanager.googleapis.com", "firestore.googleapis.com"],
    iam: ["roles/cloudfunctions.developer", "roles/iam.serviceAccountUser", "runtime: roles/secretmanager.secretAccessor limité au secret NAP TEST"],
    dependencies: ["Projet livepalmes-test uniquement", "Session du portail et capacité nationale", "NAP partagée, tables dédiées à l’Historique", "Copie privée du lot courant", "Lot spécialisé exclu de all-safe"]
  },
  nap: {
    secrets: ["LIVEPALMES_NAP_PASSWORD"],
    apis: ["cloudfunctions.googleapis.com", "run.googleapis.com", "cloudbuild.googleapis.com", "artifactregistry.googleapis.com", "secretmanager.googleapis.com"],
    iam: ["roles/cloudfunctions.developer", "roles/iam.serviceAccountUser", "runtime: roles/secretmanager.secretAccessor limite aux secrets NAP TEST"],
    dependencies: ["MySQL NAP : SELECT borne sur perfs", "Auth : admin.full", "TLS obligatoire sans verification du certificat", "Annuaire comptes : synchronisation PROD uniquement, sans acces sur TEST", "Lot specialise exclu de all-safe"]
  },
  bootstrap: {
    secrets: [],
    apis: ["firestore.googleapis.com", "firebaserules.googleapis.com", "cloudfunctions.googleapis.com", "run.googleapis.com", "cloudbuild.googleapis.com", "artifactregistry.googleapis.com"],
    iam: ["roles/datastore.indexAdmin", "roles/firebaserules.admin", "roles/cloudfunctions.developer", "roles/iam.serviceAccountUser"],
    dependencies: ["Firestore: users; règles; 11 index composites", "Auth: jeton Firebase requis par getCurrentAccessUser"]
  },
  access: {
    secrets: ["LIVEPALMES_NAP_PASSWORD"],
    apis: ["cloudfunctions.googleapis.com", "run.googleapis.com", "cloudbuild.googleapis.com", "artifactregistry.googleapis.com", "firestore.googleapis.com", "identitytoolkit.googleapis.com"],
    iam: ["roles/cloudfunctions.developer", "roles/iam.serviceAccountUser", "runtime: roles/datastore.user + administration Firebase Auth"],
    dependencies: ["Firestore: users, accès, annuaires, grants, audit", "Auth: utilisateurs, custom claims, révocation", "NAP: createOrUpdateAccessUser seulement, club par cle primaire pour la creation regionale"]
  },
  "engagement-core": {
    secrets: [],
    apis: ["cloudfunctions.googleapis.com", "run.googleapis.com", "cloudbuild.googleapis.com", "artifactregistry.googleapis.com", "firestore.googleapis.com", "eventarc.googleapis.com", "pubsub.googleapis.com", "storage.googleapis.com"],
    iam: ["roles/cloudfunctions.developer", "roles/eventarc.admin", "roles/iam.serviceAccountUser", "runtime: roles/datastore.user + objectAdmin limité au bucket Firebase Storage TEST"],
    dependencies: ["Firestore: engagement*, users, performances et audit", "Storage TEST: livepalmes-test.firebasestorage.app", "Auth: identité et capacités"]
  },
  performance: {
    secrets: [],
    apis: ["cloudfunctions.googleapis.com", "run.googleapis.com", "cloudbuild.googleapis.com", "artifactregistry.googleapis.com", "firestore.googleapis.com", "eventarc.googleapis.com", "pubsub.googleapis.com", "storage.googleapis.com"],
    iam: ["roles/cloudfunctions.developer", "roles/eventarc.admin", "roles/iam.serviceAccountUser", "runtime: roles/datastore.user + objectViewer limité aux sources publiques TEST"],
    dependencies: ["Firestore: performance*, imports et caches DTN", "Storage/Hosting TEST: lecture des sources DTN et migration", "Auth: capacité competitions.import ou dtn.view"]
  },
  publications: {
    secrets: [],
    apis: ["cloudfunctions.googleapis.com", "run.googleapis.com", "cloudbuild.googleapis.com", "artifactregistry.googleapis.com", "firestore.googleapis.com", "eventarc.googleapis.com", "pubsub.googleapis.com", "storage.googleapis.com"],
    iam: ["roles/cloudfunctions.developer", "roles/eventarc.admin", "roles/iam.serviceAccountUser", "runtime: roles/datastore.user + objectAdmin limité au bucket public TEST"],
    dependencies: ["Firestore TEST: résultats, calendrier, records et performances", "Storage TEST: livepalmes-test-public-data-206080168534"]
  },
  email: {
    secrets: ["LIVEPALMES_NAP_PASSWORD", "LIVEPALMES_SMTP_HOST", "LIVEPALMES_SMTP_PORT", "LIVEPALMES_SMTP_USER", "LIVEPALMES_SMTP_PASS", "LIVEPALMES_SMTP_SECURE", "LIVEPALMES_MAIL_FROM", "LIVEPALMES_NOTIFICATION_LINK_SECRET"],
    apis: ["cloudfunctions.googleapis.com", "run.googleapis.com", "cloudbuild.googleapis.com", "artifactregistry.googleapis.com", "firestore.googleapis.com", "secretmanager.googleapis.com", "cloudtasks.googleapis.com"],
    iam: ["roles/cloudfunctions.developer", "roles/iam.serviceAccountUser", "roles/cloudtasks.queueAdmin limité à la file TEST", "runtime: roles/datastore.user + roles/secretmanager.secretAccessor limité aux secrets TEST ; cloudtasks.enqueuer sur la file, run.invoker sur le worker et actAs sur son propre compte"],
    dependencies: ["Firestore TEST: users, demandes, shards et engagementMailJobs", "Auth TEST", "Notifications TEST redirigees uniquement vers livepalmes@nap-ffessm.fr", "Hosting TEST pour les liens de préférences"]
  },
  schedulers: {
    secrets: ["LIVEPALMES_NAP_PASSWORD", "LIVEPALMES_SMTP_HOST", "LIVEPALMES_SMTP_PORT", "LIVEPALMES_SMTP_USER", "LIVEPALMES_SMTP_PASS", "LIVEPALMES_SMTP_SECURE", "LIVEPALMES_MAIL_FROM", "LIVEPALMES_NOTIFICATION_LINK_SECRET"],
    apis: ["cloudfunctions.googleapis.com", "run.googleapis.com", "cloudbuild.googleapis.com", "artifactregistry.googleapis.com", "firestore.googleapis.com", "storage.googleapis.com", "cloudscheduler.googleapis.com", "secretmanager.googleapis.com"],
    iam: ["roles/cloudfunctions.developer", "roles/cloudscheduler.admin", "roles/iam.serviceAccountUser", "runtime: rôles Firestore/Storage/Secret Manager TEST des traitements appelés"],
    dependencies: ["Firestore TEST: engagementClosureQueue et performancePublicationJobs", "Buckets TEST", "Notifications TEST redirigees pour closeDueEngagementCompetitions"]
  }
});

const ALL_SAFE_LOTS = Object.freeze(["access", "engagement-core", "performance", "publications"]);
// Exact TEST-only exceptions: NAP resolution and notification previews have
// neither SMTP bindings nor sends. PROD remains email and outside ordinary PROD.
const TEST_NON_MAIL_FUNCTIONS = Object.freeze(["prepareEngagementLicenseControlBatch", "resolveEngagementSwimmerChangeRequest",
  "notifyEngagementCompetitionDocuments", "listEngagementCompetitionMailJobs",
  "prepareEngagementOpeningNotificationEmails", "prepareEngagementClubRecapEmails", "sendEngagementPreparedEmails"]);

// Toute Function susceptible d'écrire dans le bucket public, ou de créer/rejouer
// un job qui y écrit, doit être déclarée ici. Les seules exceptions hors du lot
// publications sont documentées : résolution email d'une identité et scheduler.
const PUBLICATION_EFFECT_FUNCTIONS = Object.freeze([
  "manageLivePalmesDirect",
  "storeCompetitionPdf", "deleteCompetitionPdf", "syncOfficialResultToPublicIndex",
  "rebuildEngagementCompetitionCalendars", "syncEngagementCompetitionToCalendar",
  "syncEngagementCalendarEventToCalendar", "syncPublicRecordsData", "publishPerformancePublicData",
  "createCompetitionImport", "resumeCompetitionImportPublication", "deleteCompetitionImport",
  "publishPerformanceCorrectionJob", "retryPerformancePublicationJob", "savePerformanceCorrection",
  "updateEngagementNationalSwimmerIdentity", "mergeEngagementNationalClubSwimmer",
  "repairEngagementNationalSwimmerMergePublication", "resolveEngagementSwimmerChangeRequest",
  "resumePerformancePublicationJobs"
]);

module.exports = { NAP_RETIRED_FUNCTIONS, NAP_UNUSED_FUNCTIONS, activeLotFunctions, ALL_SAFE_LOTS, LOTS, METADATA, PROJECT_ID, PUBLICATION_EFFECT_FUNCTIONS, TEST_NON_MAIL_FUNCTIONS };
