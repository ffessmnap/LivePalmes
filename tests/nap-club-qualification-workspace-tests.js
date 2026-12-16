"use strict";

const assert = require("node:assert/strict");
const { fingerprint, nextDraft } = require("../functions/nap-dtn-season-repository");
const seed = nextDraft(require("../functions/config/dtn-season-2025-2026.json"));
seed.france.find(profile => profile.id === "J").enabled = true;
const { readClubQualificationWorkspace } = require("../functions/nap-club-qualification-workspace");
const { createClubHandlers_listEngagementClubSwimmers } = require("../functions/backend/portal-club-handlers/list-engagement-club-swimmers");

class HttpsError extends Error {
  constructor(code, message) { super(message); this.code = code; }
}

function fixture() {
  const swimmer = { swimmerId: "8", swimmer: "Nageuse fictive", sex: "F", course: "100SF",
    timeValue: 4400, rank: 1, minimum: true, top: false, date: "2026-12-10",
    competition: "Championnat national fictif", location: "Bassin test" };
  const view = { revision: seed.revision, source: "nap", sourceVersion: "fixture",
    fingerprint: fingerprint(seed, "fixture"), generatedAt: "2026-12-10T12:00:00Z",
    profiles: [{ id: "J", athletes: [swimmer], courses: [{ sex: swimmer.sex, course: swimmer.course,
      threshold: 4450, topLimit: null, qualifiers: [swimmer] }] }] };
  const state = { queries: [], view, roster: [], commits: 0, rollbacks: 0, releases: 0 };
  const connection = {
    async query(sql) { assert.equal(sql, "START TRANSACTION READ ONLY"); },
    async execute({ sql }, values) {
      state.queries.push(sql);
      if (sql.startsWith("EXPLAIN SELECT") && sql.includes("FROM competitions c")) {
        return [[{type:"range",key:"livepalmes_date_id",rows:1}]];
      }
      assert.match(sql, /^SELECT /);
      if (sql.includes("FROM compet_type LIMIT 65")) return [[{id:3,label:"FRANCE"}]];
      if (sql.includes("FROM competitions c FORCE INDEX (livepalmes_date_id)")) {
        return [[{id:5000,libelle:swimmer.competition,lieu:swimmer.location,date:swimmer.date,niveau:2}]];
      }
      if (sql.includes("FROM livepalmes_dtn_catalogue")) {
        return [[{ revision: 1, saison_active: seed.id, saison_precedente: "", saison_brouillon: "2027-2028" }]];
      }
      if (sql.includes("FROM livepalmes_dtn_saisons")) {
        assert.deepEqual(values, [seed.id]);
        return [[{ id: seed.id, revision: seed.revision, configuration: JSON.stringify(seed) }]];
      }
      if (sql.includes("FROM livepalmes_dtn_resultats")) {
        assert.deepEqual(values, [seed.id, "france"]);
        assert.match(sql, /AND dispositif=\? LIMIT 1/);
        return [state.view ? [{ saison: seed.id, dispositif: "france", revision: state.view.revision,
          empreinte: state.view.fingerprint, contenu: JSON.stringify(state.view) }] : []];
      }
      if (sql.includes("FROM nageurs n FORCE INDEX (livepalmes_club_id)")) {
        assert.deepEqual(values, ["42"]);
        assert.match(sql, /swimmer_id=n.id/);
        assert.match(sql, /LIMIT 801$/);
        return [state.roster];
      }
      throw new Error("Lecture inattendue dans la fixture.");
    },
    async commit() { state.commits++; },
    async rollback() { state.rollbacks++; },
    release() { state.releases++; }
  };
  const pool = { getConnection: async () => connection };
  const read = (input) => readClubQualificationWorkspace(pool, "42", input, HttpsError);
  return { state, read };
}

(async () => {
  const denied = createClubHandlers_listEngagementClubSwimmers({
    engagementClubAccessContext: async () => { throw new HttpsError("permission-denied", "Autre club"); },
    get ENVIRONMENT() { throw new Error("Lecture avant autorisation"); }
  });
  await assert.rejects(() => denied.listEngagementClubSwimmers({ data: { qualificationView: "course", activeClubId: "43" } }),
    { code: "permission-denied" });
  const noNap = createClubHandlers_listEngagementClubSwimmers({ engagementClubAccessContext: async () => ({ clubId: "42" }),
    ENVIRONMENT: { sportingDataSource: "other" }, HttpsError });
  await assert.rejects(() => noNap.listEngagementClubSwimmers({ data: { qualificationView: "club" } }),
    { code: "failed-precondition" });

  const { read, state } = fixture();
  await assert.rejects(() => read({ qualificationView: "other" }), { code: "invalid-argument" });
  await assert.rejects(() => read({ qualificationView: "course", profileId: "J", sex: "F", course: "all" }), { code: "invalid-argument" });
  assert.equal(state.queries.length, 0);
  await assert.rejects(() => read({ qualificationView: "club", seasonId: "2027-2028" }), { code: "failed-precondition" });
  assert.equal(state.queries.length, 1);
  assert.equal(state.rollbacks, 1);
  const empty = await read({ qualificationView: "summary", activeClubId: "43", clubId: "43", rebuild: true });
  assert.deepEqual(empty, { ok: true, source: "nap", clubId: "42", seasonId: seed.id, available: false });
  assert.equal(state.commits, 1);
  const course = await read({ qualificationView: "course", profileId: "S", sex: "M", course: "100SF" });
  assert.deepEqual(course, empty);
  state.roster = [{ id: 8 }];
  const visible = await read({ qualificationView: "summary" });
  assert.deepEqual(visible, { ...empty, available: true });
  const otherCourse = await read({ qualificationView: "course", profileId: "S", sex: "M", course: "100SF" });
  assert.deepEqual(otherCourse, { ...visible, rows: [], generatedAt: state.view.generatedAt });
  state.roster = Array.from({ length: 801 }, (_, i) => ({ id: i + 1 }));
  await assert.rejects(() => read({ qualificationView: "club" }), { code: "resource-exhausted" });
  state.view.fingerprint = "stale";
  await assert.rejects(() => read({ qualificationView: "club" }), { code: "failed-precondition" });
  state.view = null;
  await assert.rejects(() => read({ qualificationView: "club" }), { code: "failed-precondition" });
  assert.equal(state.releases, state.commits + state.rollbacks);
  console.log("Club qualification workspace: authorized club, bounded active France view, read-only snapshot and stale/missing results checked.");
})().catch(error => { console.error(error); process.exitCode = 1; });
