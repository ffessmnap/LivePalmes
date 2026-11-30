"use strict";

const { readCurrentAccessProfile } = require("./current-access-profile");
const { planHistoryIdentityChange } = require("./nap-history-identity-plan");

const explicitNational = "engagements.national.manage";

// The store contract is exercised in isolation. Activation and restoration must
// atomically verify the active version and retain the prior version and receipt.
function createHistoryIdentityReview({ db, HttpsError, store }) {
  async function actor(request) {
    const { data } = await readCurrentAccessProfile(request, { db, HttpsError });
    if (data.capabilities[explicitNational] !== true)
      throw new HttpsError("permission-denied", "Gestion des identités du palmarès réservée aux administrateurs nationaux.");
    return request.auth.uid;
  }

  async function readPlan(data) {
    const pick = data?.kind === "attach-chronos" && Number.isInteger(data.napId);
    const lot = await store.readActiveLot();
    const swimmer = pick ? await store.findNativeSwimmer(data.napId) : null;
    return planHistoryIdentityChange(lot, data, swimmer);
  }

  async function preview(request) {
    await actor(request);
    const { lot, ...review } = await readPlan(request.data);
    return review;
  }

  async function search(request) {
    await actor(request);
    const type = request.data?.type;
    const query = typeof request.data?.query === "string" ? request.data.query.trim() : "";
    if (!["history", "chronos"].includes(type) || query.length < 2 || query.length > 80)
      throw new HttpsError("invalid-argument", "Saisis entre 2 et 80 caractères.");
    return store.search({type, query, limit:20});
  }

  async function history(request) {
    await actor(request);
    return store.lastOperation();
  }

  async function confirm(request) {
    const uid = await actor(request);
    const token = request.data?.token;
    if (typeof token !== "string" || !/^[a-f0-9]{64}$/.test(token))
      throw new HttpsError("failed-precondition", "Vérifie l’aperçu avant de confirmer.");
    const { lot, ...review } = await readPlan(request.data);
    if (token !== review.token)
      throw new HttpsError("failed-precondition", "L’aperçu a changé. Vérifie de nouveau le palmarès.");
    return store.activate({ lot, review, uid });
  }

  async function undo(request) {
    const uid = await actor(request);
    const token = request.data?.token;
    if (typeof token !== "string" || !/^[a-f0-9]{64}$/.test(token))
      throw new HttpsError("invalid-argument", "Modification historique inconnue.");
    return store.restore({ token, uid });
  }

  const operations = { search, preview, confirm, undo, history };
  return {
    ...operations,
    handle(request) {
      const method = request.data?.operation;
      if (!Object.hasOwn(operations, method))
        throw new HttpsError("invalid-argument", "Action sur le palmarès inconnue.");
      return operations[method](request);
    }
  };
}

module.exports = { createHistoryIdentityReview };
