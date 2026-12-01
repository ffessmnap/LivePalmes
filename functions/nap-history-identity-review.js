"use strict";

const { readCurrentAccessProfile } = require("./current-access-profile");
const { planHistoryIdentityChange } = require("./nap-history-identity-plan");

const explicitNational = "engagements.national.manage";

// The store contract is exercised in isolation. Activation and restoration must
// atomically verify the active version and retain the prior version and receipt.
function createHistoryIdentityReview({ db, HttpsError, store, getStore = () => store, writesEnabled = false }) {
  async function actor(request) {
    const { data } = await readCurrentAccessProfile(request, { db, HttpsError });
    if (data.capabilities[explicitNational] !== true)
      throw new HttpsError("permission-denied", "Gestion des identités du palmarès réservée aux administrateurs nationaux.");
    return request.auth.uid;
  }

  async function readPlan(data, store, full = false) {
    const pick = data?.kind === "attach-chronos" && Number.isInteger(data.napId);
    const [input, native] = await Promise.all([
      !full && store.readPreviewLot ? store.readPreviewLot(data) :
        store.readActiveLot(data?.version).then(lot=>({lot,version:data?.version && store.readPreviewLot ? data.version : undefined})),
      pick ? store.findNativeSwimmer(data.napId) : null
    ]);
    let swimmer = native;
    if (Number.isInteger(data?.birthYear) && (data.kind === "merge" || data.kind === "former-name")) {
      const linked = input.lot.people.find(person => person.napId && (person.id === data.keep || person.id === data.remove));
      if (linked) swimmer = await store.findNativeSwimmer(linked.napId);
    }
    return planHistoryIdentityChange(input.lot, data, swimmer, {version:input.version});
  }

  async function preview(request) {
    await actor(request);
    const store = getStore();
    const { lot, ...review } = await readPlan(request.data, store);
    if (store.readPreviewLot) delete review.after;
    return review;
  }

  async function search(request) {
    await actor(request);
    const type = request.data?.type;
    const query = typeof request.data?.query === "string" ? request.data.query.trim() : "";
    if (!["history", "chronos"].includes(type) || query.length < 2 || query.length > 80)
      throw new HttpsError("invalid-argument", "Saisis entre 2 et 80 caractères.");
    return getStore().search({type, query, limit:20});
  }

  async function history(request) {
    await actor(request);
    return getStore().lastOperation();
  }

  async function confirm(request) {
    const uid = await actor(request);
    if (writesEnabled !== true) throw new HttpsError("failed-precondition", "L’enregistrement des corrections n’est pas encore ouvert.");
    const token = request.data?.token;
    if (typeof token !== "string" || !/^[a-f0-9]{64}$/.test(token))
      throw new HttpsError("failed-precondition", "Vérifie l’aperçu avant de confirmer.");
    const store = getStore();
    const { lot, ...review } = await readPlan(request.data, store, true);
    if (token !== review.token)
      throw new HttpsError("failed-precondition", "L’aperçu a changé. Vérifie de nouveau le palmarès.");
    return store.activate({ lot, review, uid });
  }

  async function undo(request) {
    const uid = await actor(request);
    if (writesEnabled !== true) throw new HttpsError("failed-precondition", "L’annulation des corrections n’est pas encore ouverte.");
    const token = request.data?.token;
    if (typeof token !== "string" || !/^[a-f0-9]{64}$/.test(token))
      throw new HttpsError("invalid-argument", "Modification historique inconnue.");
    return getStore().restore({ token, uid });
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
