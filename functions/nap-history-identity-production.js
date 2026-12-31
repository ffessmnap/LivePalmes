"use strict";

const {getApps, initializeApp} = require("firebase-admin/app");
const {getFirestore} = require("firebase-admin/firestore");
const {defineSecret} = require("firebase-functions/params");
const {onCall, HttpsError} = require("firebase-functions/v2/https");
const {createPortalSessions} = require("./portal-session");
const {readCurrentAccessProfile} = require("./current-access-profile");
const {createHistoryIdentityReview} = require("./nap-history-identity-review");

const project = process.env.GCLOUD_PROJECT || process.env.GCP_PROJECT || process.env.GOOGLE_CLOUD_PROJECT;
if (project !== "livepalmes") throw new Error("Service des identités réservé au projet livepalmes.");
const writes = process.env.LIVEPALMES_HISTORY_IDENTITY_WRITES;
if (writes !== undefined && !["false", "true"].includes(writes))
  throw new Error("Activation des écritures de palmarès invalide.");

if (!getApps().length) initializeApp();
const db = getFirestore();
const {assertSession} = createPortalSessions({
  getDb: () => db,
  HttpsError,
  readAccessProfile: request => readCurrentAccessProfile(request, {db,HttpsError})
});

const historySql = defineSecret("LIVEPALMES_NAP_PASSWORD");
let store;
const review = createHistoryIdentityReview({
  db,
  HttpsError,
  writesEnabled:writes === "true",
  getStore() {
    if (!store) {
      const {portalPool} = require("./nap-portal-pool");
      const {createHistoryIdentityStore} = require("./nap-history-identity-store");
      const {assertNoPendingNativeMerges} = require("./nap-history-native-links");
      store = createHistoryIdentityStore(portalPool(historySql.value()),{assertNativeReservations:ids=>assertNoPendingNativeMerges(db,ids)});
    }
    return store;
  }
});

exports.manageNapHistoryIdentity = onCall({
  region:"europe-west1", invoker:"public", secrets:[historySql],
  timeoutSeconds:90, maxInstances:1, concurrency:2
}, async request => {
  await assertSession(request);
  try { return await review.handle(request); }
  catch (error) {
    if (error instanceof HttpsError) throw error;
    if (error instanceof TypeError || error instanceof RangeError)
      throw new HttpsError("failed-precondition", error.message);
    throw new HttpsError("unavailable", "La gestion des identités du palmarès est indisponible.");
  }
});
