"use strict";
const assert = require("node:assert/strict");
const fs = require("./helpers/source-files");
const vm = require("node:vm");
const { prepareRequest, prepareResolution } = require("../functions/nap-swimmer-change-requests");
const { fingerprint } = require("../functions/nap-portal-swimmer-change");
const { correctPortalIdentity } = require("../functions/nap-portal-swimmers");
const { createHash } = require("node:crypto");
const before = { id: 42, nom: "EXEMPLE", prenom: "Test", date: "2000-01-01", sexe: "F", club: "106" };
const context = { uid: "club-user", clubId: "106", clubName: "Club test", regionId: "1" };
const input = { napSource: true, swimmerId: "42", expectedFingerprint: fingerprint(before), proposed: { lastName: "CORRIGE", licenseNumber: "" }, reason: "Correction reelle demandee" };
const source = fs.readFileSync("functions/index.js", "utf8");
const requestCode = source.slice(source.indexOf("exports.requestEngagementClubSwimmerChange ="), source.indexOf("exports.listEngagementSwimmerChangeRequests ="));
const resolveCode = source.slice(source.indexOf("exports.resolveEngagementSwimmerChangeRequest ="), source.indexOf("exports.updateEngagementNationalSwimmerIdentity ="));
const stableHash = value => createHash("sha256").update(value).digest("hex");
class CallableError extends Error { constructor(code, message) { super(message); this.code = code; } }
function fixture(options = {}) {
  const records = new Map(), audits = new Map();
  let row = { ...before, actif: 0, wc: null, edf: 0, creation: "2001-01-01 00:00:00", number: null };
  let sqlWrites = 0, notifications = 0, queries = 0, locked = false, releases = 0, failComplete = !!options.failComplete;
  const connection = {
    execute: async (query, params) => {
      queries++;
      if (query.sql.includes("GET_LOCK")) { const acquired = !locked; if (acquired) locked = true; return [[{ acquired: acquired ? 1 : 0 }]]; }
      if (query.sql.includes("RELEASE_LOCK")) { locked = false; return [[{ released: 1 }]]; }
      if (query.sql.includes("FORCE INDEX")) return [[]];
      if (query.sql.startsWith("SELECT")) { assert.match(query.sql,/WHERE id=\?(?: AND NOT EXISTS \(SELECT 1 FROM livepalmes_swimmer_merges WHERE swimmer_id=nageurs.id\))? LIMIT 1/); assert.equal(params[0], 42); return [[{ ...row }]]; }
      assert.ok(query.sql.startsWith("UPDATE nageurs SET")); assert.ok(audits.size, "durable backup must precede SQL");
      sqlWrites++; row.nom = params[0]; return [{ affectedRows: 1 }];
    }, release: () => { releases++; }, destroy: () => { locked = false; }
  };
  const refFor = (recordsMap, id) => ({
    id,
    get: async () => ({ id, exists: recordsMap.has(id), data: () => structuredClone(recordsMap.get(id)) }),
    create: async value => { if (recordsMap.has(id)) throw new Error("already exists"); recordsMap.set(id, structuredClone(value)); },
    set: async (value, config) => {
      if (recordsMap === records && value.status === "approved" && failComplete) { failComplete = false; throw new Error("request store unavailable after SQL"); }
      recordsMap.set(id, structuredClone(config?.merge ? { ...recordsMap.get(id), ...value } : value));
    }
  });
  const sandbox = { exports: {}, onCall: (settings, callback) => Object.assign(callback, { settings }), ENGAGEMENT_SWIMMER_CORRECTION_OPTIONS: {}, ENGAGEMENT_SWIMMER_CORRECTION_MAIL_OPTIONS: { secrets: ["fixture-smtp"] },
    ENVIRONMENT: {sportingDataSource:"nap", projectId: options.project || "livepalmes-test" }, defineSecret: value => value, process: { env: {} }, TypeError, RangeError, HttpsError: CallableError,
    cleanText: value => String(value || ""), cleanFirestoreValue: value => value, stableHash,
    ENGAGEMENT_SWIMMER_CHANGE_REQUESTS_COLLECTION: "requests",
    engagementClubAccessContext: async () => { if (options.clubDenied) throw new CallableError("permission-denied", "denied"); return context; },
    engagementAccessContext: async () => ({ national: options.national !== false, uid: "national-user" }),
    engagementSwimmerChangeRequestItem: doc => { const { nativeBefore, nativeResolution, expectedFingerprint, ...visible } = doc.data(); return visible; },
    writeAuditLogOnce: async () => {},
    sendEngagementSwimmerChangeResolutionNotification: async () => { notifications++; return { status: "sent" }; },
    requestDecisionMailServices: () => ({ projectId: options.project || "livepalmes-test", readTemplates: async () => ({ schema: 1, revision: 0, templates: {} }) }),
    db: {
      collection: name => { assert.ok(["requests", "auditLogs"].includes(name), `old sports collection ${name} forbidden`); return { doc: id => refFor(name === "requests" ? records : audits, id) }; },
      runTransaction: async callback => callback({ get: ref => ref.get(), set: (ref, value, config) => {
        if (value.status === "approved" && failComplete) { failComplete = false; throw new Error("request store unavailable after SQL"); }
        records.set(ref.id, structuredClone(config?.merge ? { ...records.get(ref.id), ...value } : value));
      } })
    },
    require: name => {
      if (name === "./request-decision-mail") return require("../functions/request-decision-mail");
      if (name === "./nap-swimmer-change-requests") return { prepareRequest, prepareResolution };
      assert.equal(name, "./nap-portal-swimmers");
      return { portalPool: () => ({ execute: connection.execute, getConnection: async () => connection }), correctPortalIdentity };
    }
  };
  vm.runInNewContext(requestCode + resolveCode, sandbox);
  return { sandbox, records, audits, row, count: () => ({ sqlWrites, notifications, queries, locked, releases }),
    submit: data => sandbox.exports.requestEngagementClubSwimmerChange({ data: data || input }),
    resolve: data => sandbox.exports.resolveEngagementSwimmerChangeRequest({ data: { ...(data.decision === "rejected" ? { resolutionNote: "Refus motivé" } : {}), ...data } }) };
}
(async () => {
  const settingsTest=fixture(),settingsProd=fixture({project:"livepalmes"});
  assert.deepEqual([...settingsTest.sandbox.exports.resolveEngagementSwimmerChangeRequest.settings.secrets],["fixture-smtp","LIVEPALMES_NAP_PASSWORD"]);
  assert.deepEqual([...settingsProd.sandbox.exports.resolveEngagementSwimmerChangeRequest.settings.secrets],["fixture-smtp","LIVEPALMES_NAP_PASSWORD"],"production uses NAP identity correction");
  let reads = 0;
  const connection = { execute: async (query, params) => { reads++; assert.equal(query.sql, "SELECT id,nom,prenom,date,sexe,number,club FROM nageurs WHERE id=? LIMIT 1"); assert.deepEqual(params, [42]); return [[before]]; } };
  const prepared = await prepareRequest(connection, input, context);
  assert.equal(reads, 1); assert.equal(prepared.proposed.lastName, "CORRIGE"); assert.equal(prepared.expectedFingerprint, fingerprint(before));
  for (const bad of [{ ...input, napSource: false }, { ...input, reason: "" }, { ...input, proposed: { club: "1" } }, { ...input, proposed: { licenseNumber: "A-12-12345" } }]) await assert.rejects(prepareRequest(connection, bad, context), TypeError);
  assert.equal(reads, 1, "invalid input must be rejected before SQL");
  await assert.rejects(prepareRequest(connection, input, { ...context, clubId: "107" }), /club actif/);
  await assert.rejects(prepareRequest(connection, { ...input, expectedFingerprint: "a".repeat(64) }, context), /change/);
  const saved = { ...prepared, clubId: "106" };
  assert.equal(prepareResolution(saved, { decision: "approved" }, "national").proposalAdjusted, false);
  assert.equal(prepareResolution(saved, { decision: "approved", proposed: { lastName: "AUTRE" } }, "national").proposalAdjusted, true);
  assert.throws(() => prepareResolution({ ...saved, clubId: "107" }, { decision: "approved" }, "national"), /incompatible/);
  assert.throws(() => prepareResolution({ ...saved, napSource: false }, { decision: "rejected" }, "national"), /ancienne demande/);
  const f = fixture(); const created = await f.submit();
  assert.equal(f.count().sqlWrites, 0); assert.equal(f.count().notifications, 0); assert.equal(created.request.napSource, true); assert.ok(!created.request.nativeBefore);
  await assert.rejects(f.submit(), error => error.code === "already-exists");
  const decision = { requestId: created.request.id, decision: "approved", actorUid: "spoof" };
  const result = await f.resolve(decision); assert.equal(result.result.source, "nap"); assert.equal(f.row.nom, "CORRIGE"); assert.equal(f.count().sqlWrites, 1); assert.equal(f.count().notifications, 0); assert.equal(f.count().locked, false);
  await f.resolve(decision); assert.equal(f.count().sqlWrites, 1); assert.equal(f.count().notifications, 0, "completed retry must not send duplicate notification");
  const rejected = fixture(); const r = await rejected.submit(); await rejected.resolve({ requestId: r.request.id, decision: "rejected" }); assert.equal(rejected.count().sqlWrites, 0);
  const concurrent = fixture(); const c = await concurrent.submit();
  const outcomes = await Promise.allSettled([concurrent.resolve({ requestId: c.request.id, decision: "approved" }), concurrent.resolve({ requestId: c.request.id, decision: "approved" })]);
  assert.equal(outcomes.filter(item => item.status === "fulfilled").length, 1); assert.equal(concurrent.count().sqlWrites, 1); assert.equal(concurrent.count().notifications, 0);
  const retry = fixture({ failComplete: true }); const pending = await retry.submit(); const retryInput = { requestId: pending.request.id, decision: "approved" };
  await assert.rejects(retry.resolve(retryInput), error => error.code === "unavailable"); assert.equal(retry.count().sqlWrites, 1); assert.equal(retry.count().notifications, 0); assert.equal(retry.count().locked, false);
  await assert.rejects(retry.resolve({ ...retryInput, proposed: { lastName: "DIFFERENT" } }), error => error.code === "failed-precondition");
  await retry.resolve(retryInput); assert.equal(retry.count().sqlWrites, 1); assert.equal(retry.count().notifications, 0);
  const stale = fixture(); const s = await stale.submit(); stale.row.prenom = "MODIFIE"; await assert.rejects(stale.resolve({ requestId: s.request.id, decision: "approved" }), error => error.code === "failed-precondition"); assert.equal(stale.count().sqlWrites, 0);
  assert.equal(stale.records.get(s.request.id).nativeResolution, null, "a failed first decision before SQL must not prevent rejecting the request");
  await stale.resolve({ requestId: s.request.id, decision: "rejected" }); assert.equal(stale.count().sqlWrites, 0);
  const denied = fixture({ national: false }); await assert.rejects(denied.resolve({ requestId: "x", decision: "approved" }), error => error.code === "permission-denied"); assert.equal(denied.count().queries, 0);
  const report=fixture();
  const reportInput={napSource:true,swimmerId:"42",expectedFingerprint:fingerprint(before),reportType:"duplicate",proposed:{},reason:"Deux fiches de la meme personne, accents differents"};
  const reported=await report.submit(reportInput);
  assert.equal(reported.request.reportType,"duplicate");assert.equal(report.count().queries,1);assert.equal(report.count().sqlWrites,0);
  assert.equal(reported.request.current.firstName,reported.request.proposed.firstName);
  await assert.rejects(report.submit(reportInput),e=>e.code==="already-exists");
  assert.equal(require("../functions/request-decision-mail").options({decision:"approved"}).comment, "", "approval comment is optional, including report closure");
  await assert.rejects(report.resolve({requestId:reported.request.id,decision:"approved",resolutionNote:"Verifie",proposed:{lastName:"CHANGE"}}),e=>e.code==="invalid-argument");
  const beforeClose=report.count().queries;
  const closing={requestId:reported.request.id,decision:"approved",resolutionNote:"Verifie : aucune fusion automatique. Intervention separee si necessaire."};
  const closed=await report.resolve(closing);await report.resolve(closing);
  assert.equal(closed.result.reportOnly,true);assert.equal(report.count().queries,beforeClose,"report closure never opens NAP");
  assert.equal(report.count().sqlWrites,0);assert.equal(report.count().notifications,0);
  const badReport=fixture();
  for(const patch of [{reason:""},{expectedFingerprint:"a".repeat(64)},{proposed:{lastName:"CHANGE"}},{reportType:"unknown"}]) {
    await assert.rejects(badReport.submit({...reportInput,...patch}));
  }
  const wrongClub={execute:async()=>[[{...before,club:"999"}]]};
  await assert.rejects(prepareRequest(wrongClub,reportInput,context),/club/);
  const clubDenied = fixture({ clubDenied: true }); await assert.rejects(clubDenied.submit(), error => error.code === "permission-denied"); assert.equal(clubDenied.count().queries, 0);
  const browser = fs.readFileSync("assets/livepalmes-admin-portal.js", "utf8");
  assert.ok(browser.includes("if (swimmer.napSource && elements.engagementsSwimmerCorrectionForm)"));
  assert.ok(browser.includes('String(swimmer.licenseNumber ?? "")'));
  assert.ok(browser.includes('else if(payload.napSource&&!direct)delete payload.proposed.licenseNumber;'));
  const snapshotCode = source.slice(source.indexOf("function engagementSwimmerIdentitySnapshot("), source.indexOf("function cleanEngagementSwimmerIdentityCorrection("));
  const dtoCode = source.slice(source.indexOf("function engagementSwimmerChangeRequestItem("), source.indexOf("async function sendEngagementSwimmerChangeResolutionNotification("));
  const dto = { cleanText: value => String(value || ""), cleanIsoDate: value => value || "", cleanFirestoreValue: value => value,
    require: name => { assert.equal(name, "./request-decision-mail"); return require("../functions/request-decision-mail"); } };
  vm.runInNewContext(snapshotCode + dtoCode, dto);
  const visible = dto.engagementSwimmerChangeRequestItem({ id: "request", data: () => saved });
  assert.equal(visible.napSource, true); assert.equal(visible.current.napSource, true); assert.equal(visible.current.napFingerprint, input.expectedFingerprint);
  assert.ok(!visible.nativeBefore); assert.ok(!visible.expectedFingerprint); assert.ok(!visible.nativeResolution);
  const elements = { engagementsSwimmerCorrectionDialog: { showModal: () => {} } };
  for (const key of ["Form", "License", "Mode", "Source", "Id", "IdentityKey", "LastName", "FirstName", "BirthDate", "Sex", "Title", "Context", "ReasonLabel", "Reason", "Submit"]) elements[`engagementsSwimmerCorrection${key}`] = { dataset: {}, focus: () => {} };
  const ui = { elements, HTMLElement: class {}, engagementClubPeopleRequestVersion:0, engagementSwimmerCorrectionOpener: null, engagementSwimmerCorrectionReview: null,
    resetEngagementSwimmerCorrectionDialog: () => { elements.engagementsSwimmerCorrectionForm.dataset = {}; elements.engagementsSwimmerCorrectionLicense.readOnly = false; },
    engagementSwimmerDisplayName: () => "Test", clubDisplayLabel: () => "Club" };
  vm.runInNewContext(browser.slice(browser.indexOf("  function openEngagementSwimmerCorrectionDialog("), browser.indexOf("  async function submitEngagementSwimmerCorrection(")), ui);
  for (const mode of ["request", "direct", "review"]) {
    ui.openEngagementSwimmerCorrectionDialog({ ...saved.current, licenseNumber: "A-11-526612" }, mode);
    assert.equal(elements.engagementsSwimmerCorrectionForm.dataset.napSource, "true");
    assert.equal(elements.engagementsSwimmerCorrectionLicense.readOnly, mode !== "direct"); assert.equal(elements.engagementsSwimmerCorrectionLicense.value, "A-11-526612");
    assert.equal(elements.engagementsSwimmerCorrectionLastName.maxLength, 64);
    assert.equal(elements.engagementsSwimmerCorrectionReason.required, mode !== "review");
  }
  ui.openEngagementSwimmerCorrectionDialog({...prepared.current,napSource:true,napFingerprint:fingerprint(before)},"duplicate");
  assert.equal(elements.engagementsSwimmerCorrectionMode.value,"duplicate");
  assert.equal(elements.engagementsSwimmerCorrectionTitle.textContent,"Signaler un doublon");
  assert.equal(elements.engagementsSwimmerCorrectionSubmit.textContent,"Envoyer le signalement");
  assert.equal(elements.engagementsSwimmerCorrectionReason.required,true);
  assert.equal(elements.engagementsSwimmerCorrectionLastName.disabled,true);
  const uiCalls=[];
  Object.assign(ui,{global:{confirm:()=>true},formatEngagementSwimmerLicense:()=>"",setFormPending:()=>{},
    callFunction:async(name,payload)=>{uiCalls.push({name,payload});return {ok:true};},
    invalidateEngagementClubSwimmersCache:()=>{},closeEngagementSwimmerCorrectionDialog:()=>{},loadEngagementClubSwimmers:async()=>{}});
  elements.engagementsSwimmerCorrectionForm.reportValidity=()=>true;
  elements.engagementsSwimmerCorrectionReason.value="Deux fiches a verifier";
  vm.runInNewContext(browser.slice(browser.indexOf("  async function submitEngagementSwimmerCorrection("),browser.indexOf("  function normalizeEngagementNationalClub(")),ui);
  await ui.submitEngagementSwimmerCorrection();
  assert.equal(uiCalls.length,1);assert.equal(uiCalls[0].name,"requestEngagementClubSwimmerChange");
  assert.equal(uiCalls[0].payload.reportType,"duplicate");assert.deepEqual(Object.keys(uiCalls[0].payload.proposed),[]);
  elements.engagementsSwimmerCorrectionForm.reportValidity=()=>false;
  await ui.submitEngagementSwimmerCorrection();assert.equal(uiCalls.length,1,"invalid form does not submit");
  ui.openEngagementSwimmerCorrectionDialog({...prepared.current,napSource:true,napFingerprint:fingerprint(before)},"request");
  assert.equal(elements.engagementsSwimmerCorrectionLastName.disabled,false,"correction stays editable after a report");
  const selectedUi = {
    selectedEngagementCompetitionId: "fixture", engagementClubSwimmersRenderedCompetitionId: "fixture",
    selectedEngagementCompetition: {napSource:true}, selectedEngagementClubEntry: {swimmers:[]},
    selectedEngagementClubEntryRowsBySwimmerId:()=>new Map(), elements:{engagementsClubSwimmersForm:{querySelectorAll:()=>[{
      querySelector: selector => selector.includes("-id]") ? {checked:true,dataset:{engagementClubSwimmerId:"42"}} : {value:"a-11-001234"}
    }]}}
  };
  vm.runInNewContext(browser.slice(browser.indexOf("  function selectedEngagementClubSwimmerRows("), browser.indexOf("  function selectedEngagementClubEntryRowsBySwimmerId(")),selectedUi);
  assert.equal(selectedUi.selectedEngagementClubSwimmerRows()[0].licenseNumber,"a-11-001234");
  console.log("Demandes NAP : club, validation nationale, sauvegarde, reprise apres SQL, refus, concurrence et absence d'ancienne base verifies sans reseau ni envoi.");
})().catch(error => { console.error(error); process.exitCode = 1; });
