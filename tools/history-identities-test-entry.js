"use strict";

// This fragment runs in the generated TEST entry point, with the original
// session service and secret binding supplied by the existing NAP builder.
module.exports = String.raw`if (ENVIRONMENT.projectId === "livepalmes-test") {
  const historySql = defineSecret("LIVEPALMES_NAP_PASSWORD");
  const approvedHistoryIdentityVersion = "2eb00b77a41202721c5fa96b758b2abcabae9249db3489ecb854df30dcc62f80";
  exports.initializeNapHistoryIdentityTest = onRequest({
    region:REGION, invoker:"github-livepalmes-test-backend@livepalmes-test.iam.gserviceaccount.com",
    secrets:[historySql], timeoutSeconds:120, maxInstances:1, concurrency:1
  }, async (request,response) => {
    response.set("Cache-Control","no-store");
    if (request.method !== "POST") { response.sendStatus(405); return; }
    if (request.body?.version !== approvedHistoryIdentityVersion) { response.sendStatus(409); return; }
    const pool = createNapPool(historySql.value());
    try {
      const {initialiseHistoryIdentity} = require("./nap-history-identity-setup");
      response.json(await initialiseHistoryIdentity(pool,approvedHistoryIdentityVersion));
    } catch (error) {
      console.error("Initialisation des identités bloquée",error.historyCode || error.code || error.name);
      response.status(409).json({error:"Le lot NAP n’a pas pu être initialisé."});
    } finally { await pool.end(); }
  });
  let historyStore;
  exports.manageNapHistoryIdentity = onCall({
    ...CALLABLE_OPTIONS, secrets:[historySql], timeoutSeconds:90, maxInstances:1, concurrency:2
  }, async request => {
    await portalSessionService().assertSession(request);
    const {createHistoryIdentityReview} = require("./nap-history-identity-review");
    const review = createHistoryIdentityReview({db,HttpsError,writesEnabled:false,getStore() {
      if (!historyStore) {
        const {createHistoryIdentityStore} = require("./nap-history-identity-store");
        historyStore = createHistoryIdentityStore(createNapPool(historySql.value()));
      }
      return historyStore;
    }});
    try { return await review.handle(request); }
    catch (error) {
      if (error instanceof HttpsError) throw error;
      if (error instanceof TypeError || error instanceof RangeError)
        throw new HttpsError("failed-precondition", error.message);
      throw new HttpsError("unavailable", "La gestion des identités du palmarès est indisponible.");
    }
  });
}

`;
