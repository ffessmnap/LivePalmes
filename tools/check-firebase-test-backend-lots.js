"use strict";

const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const {historyIdentityTestFunctions, historyIdentityTestSource} = require("./prepare-history-identities-test-functions");
const {
  ALL_SAFE_LOTS, LOTS, METADATA, PROJECT_ID, PUBLICATION_EFFECT_FUNCTIONS, NAP_RETIRED_FUNCTIONS, NAP_UNUSED_FUNCTIONS
} = require("./firebase-test-backend-lots");

const root = path.join(__dirname, "..");
const backend = fs.readFileSync(path.join(root, "functions", "index.js"), "utf8");
function functionNames(source) {
  return [...source.matchAll(/^\s*exports\.([A-Za-z0-9_]+)\s*=\s*on(?:Call|Schedule|TaskDispatched|DocumentCreated|DocumentUpdated|DocumentWritten|Request)\s*\(/gm)]
    .map(match=>match[1]);
}
const exported = functionNames(backend);
const historyExports = functionNames(historyIdentityTestSource);
// Keep retirement tombstones to prevent reintroduction. Only absent, explicitly
// retired exports may remain in the historical lot inventory. The removed
// Records trigger is the only UNUSED declaration allowed to be absent.
const classified = Object.values(LOTS).flat().filter(name =>
  exported.includes(name) || !(NAP_RETIRED_FUNCTIONS.includes(name) ||
    name === "syncPublicRecordsData" && NAP_UNUSED_FUNCTIONS.includes(name)));

assert.equal(PROJECT_ID, "livepalmes-test");
assert.deepEqual(historyExports.sort(), [...historyIdentityTestFunctions].sort(), "Le lot des identités TEST déclare ses deux exports attendus.");
assert.ok(!historyExports.some(name=>exported.includes(name)||classified.includes(name)), "Le lot des identités TEST doit rester séparé du backend commun.");
assert.equal(new Set(exported).size, exported.length, "Un export Firebase est déclaré plusieurs fois.");
assert.equal(new Set(classified).size, classified.length, "Une Function appartient à plusieurs lots.");
assert.deepEqual([...classified].sort(), [...exported].sort(), "Chaque export doit appartenir exactement à un lot.");
assert.deepEqual(ALL_SAFE_LOTS, ["access", "engagement-core", "performance", "publications"]);
assert.ok(!ALL_SAFE_LOTS.includes("email") && !ALL_SAFE_LOTS.includes("schedulers"));

const emailSecrets = new Set(METADATA.email.secrets);
assert.deepEqual(require("./firebase-test-backend-lots").TEST_NON_MAIL_FUNCTIONS,["prepareEngagementLicenseControlBatch", "resolveEngagementSwimmerChangeRequest",
  "notifyEngagementCompetitionDocuments", "listEngagementCompetitionMailJobs",
  "prepareEngagementOpeningNotificationEmails", "prepareEngagementClubRecapEmails", "sendEngagementPreparedEmails"]);
assert.equal(emailSecrets.size, 8);
assert.ok(emailSecrets.has('LIVEPALMES_NAP_PASSWORD'));
assert.deepEqual(METADATA.access.secrets, ["LIVEPALMES_NAP_PASSWORD"]);
for (const lot of ["engagement-core", "performance", "publications"]) {
  assert.deepEqual(METADATA[lot].secrets, [], `${lot} ne doit exiger aucun secret email.`);
}
assert.deepEqual(LOTS.schedulers.sort(), ["closeDueEngagementCompetitions", "resumePerformancePublicationJobs"]);
assert.ok(!LOTS.performance.includes("resumePerformancePublicationJobs"));

const publicationFunctions = new Set(LOTS.publications);
for (const forbidden of ["storeCompetitionPdf", "deleteCompetitionPdf", "syncOfficialResultToPublicIndex", "syncPublicRecordsData", "publishPerformancePublicData"]) {
  assert.ok(publicationFunctions.has(forbidden));
}

const publicationEffects = new Set(PUBLICATION_EFFECT_FUNCTIONS);
assert.equal(publicationEffects.size, PUBLICATION_EFFECT_FUNCTIONS.length, "Effet public déclaré plusieurs fois.");
for (const lot of ["access", "engagement-core", "performance"]) {
  assert.ok(!LOTS[lot].some((name) => publicationEffects.has(name)), `${lot} contient une Function à effet public.`);
}
assert.deepEqual(
  PUBLICATION_EFFECT_FUNCTIONS.filter((name) => !publicationFunctions.has(name)).sort(),
  ["resolveEngagementSwimmerChangeRequest", "resumePerformancePublicationJobs"],
  "Seules l'action email mixte et la reprise planifiée peuvent avoir un effet public hors publications."
);

for (const name of [
  "createCompetitionImport", "resumeCompetitionImportPublication", "deleteCompetitionImport",
  "publishPerformanceCorrectionJob", "retryPerformancePublicationJob",
  "updateEngagementNationalSwimmerIdentity", "mergeEngagementNationalClubSwimmer",
  "repairEngagementNationalSwimmerMergePublication", "savePerformanceCorrection"
]) assert.ok(publicationFunctions.has(name), `${name} doit rester dans publications.`);

for (const name of ["importHistoricalPerformanceRows", "migratePerformanceBaseNextChunk"]) {
  assert.ok(LOTS.performance.includes(name), `${name} doit rester une migration Firestore interne.`);
}
assert.ok(!METADATA.performance.iam.join(" ").includes("objectAdmin"), "performance ne doit pas pouvoir administrer le bucket public.");
for (const lot of ["access", "engagement-core", "performance"]) {
  assert.ok(!LOTS[lot].some((name) => publicationFunctions.has(name)), `${lot} contient une publication publique.`);
}

console.log(`Lots Firebase TEST : ${exported.length + historyExports.length} Functions classées exactement une fois.`);
