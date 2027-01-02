"use strict";

// First real R02 baseline and later comparison: public TEST GETs only.
// No credentials, external links, SQL connection, Firebase SDK or response dump.
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");
const { createHash } = require("node:crypto");

const root = path.resolve(__dirname, "../..");
const hosting = "https://livepalmes-test.web.app";
const reader = "https://europe-west1-livepalmes-test.cloudfunctions.net/readNapPublicSwimmer";
const configPath = "/assets/livepalmes-environment.js";
const pages = ["/", "/calendrier.html", "/competition.html", "/bibliotheque.html", "/performances/records.html",
  "/performances/mpf.html", "/performances/tops.html", "/direct.html", "/portail.html"];
const actions = new Set(["home-events", "calendar-manifest", "calendar-season", "competition", "competition-results",
  "top-metadata", "top", "records", "documents-featured", "documents-catalogue", "direct"]);
const reports = [];

function verifyLocalConfig() {
  const rc = JSON.parse(fs.readFileSync(path.join(root, ".firebaserc")));
  assert.equal(rc.projects.test, "livepalmes-test");
  assert.deepEqual(rc.targets["livepalmes-test"].hosting.app, ["livepalmes-test"]);
  const server = require("../../functions/livepalmes-environment").livePalmesEnvironment({ GCLOUD_PROJECT: "livepalmes-test" });
  assert.equal(server.name, "test");
  assert.equal(server.hostingOrigin, hosting);
  assert.equal(server.sportingDataSource, "nap");
  const source = fs.readFileSync(path.join(root, configPath.slice(1)), "utf8");
  const window = { location: { hostname: new URL(hosting).hostname } };
  const document = { readyState: "loading", addEventListener() {} };
  vm.runInNewContext(source, { window, document }, { timeout: 1000 });
  const client = window.LivePalmesEnvironment;
  assert.equal(client.isTest, true);
  assert.equal(client.firebaseConfig.projectId, "livepalmes-test");
  assert.equal(client.hostingOrigin, hosting);
  assert.equal(client.napReaderUrl, reader);
  return source;
}

async function get(url) {
  const actual = new URL(url);
  const isPage = actual.origin === hosting && [configPath, ...pages].includes(actual.pathname) && !actual.search;
  const isReader = actual.origin + actual.pathname === reader && actions.has(actual.searchParams.get("action"));
  assert(isPage || isReader, "URL publique TEST hors périmètre");
  const response = await fetch(actual, { method: "GET", redirect: "error", credentials: "omit", signal: AbortSignal.timeout(25000) });
  assert.equal(response.url, actual.href, "URL finale différente");
  return { status: response.status, media: response.headers.get("content-type") || "", body: Buffer.from(await response.arrayBuffer()) };
}

function assertNap(data) {
  assert.equal(data.source, "nap", "Source sportive différente");
  assert(!data.error, "Erreur applicative");
}

function measureArray(value, max) {
  assert(Array.isArray(value) && value.length <= max, "Liste absente ou hors borne");
  return value.length;
}

async function api(action, params, summarize) {
  const url = new URL(reader);
  url.searchParams.set("action", action);
  for (const [key, value] of Object.entries(params)) url.searchParams.set(key, String(value));
  const row = { action, params };
  try {
    const response = await get(url);
    row.status = response.status;
    assert.equal(response.status, 200);
    assert.match(response.media, /application\/json/i);
    const data = JSON.parse(response.body.toString("utf8"));
    assertNap(data);
    row.metrics = summarize(data);
    row.ok = true;
    return data;
  } catch (error) {
    row.ok = false;
    row.failure = error.name; // Avoid response fragments and identifier-bearing errors.
    return null;
  } finally { reports.push(row); }
}

function skipped(action, reason) { reports.push({ action, skipped: reason }); }

async function main() {
  const startedAt = new Date().toISOString();
  const source = verifyLocalConfig();
  // Refuse to query the sporting reader if the served client config drifted.
  const config = await get(hosting + configPath);
  assert.equal(config.status, 200);
  assert.equal(config.body.toString("utf8").replace(/\r\n/g, "\n"), source.replace(/\r\n/g, "\n"), "Configuration TEST servie différente");
  reports.push({ action: "hosting-config", status: config.status, ok: true, sha256: createHash("sha256").update(config.body).digest("hex") });

  for (const page of pages) {
    const row = { page };
    try {
      const response = await get(hosting + page);
      row.status = response.status;
      assert.equal(response.status, 200);
      assert.match(response.media, /text\/html/i);
      assert.match(response.body.toString("utf8"), /<html\b/i);
      row.ok = true;
    } catch (error) { row.ok = false; row.failure = error.name; }
    reports.push(row);
  }

  await api("home-events", {}, data => ({ events: measureArray(data.events, 1000), stale: data.stale === true }));
  const manifest = await api("calendar-manifest", {}, data => ({ seasons: measureArray(data.seasons, 202) }));
  const now = new Date();
  const season = now.getUTCFullYear() + Number(now.getUTCMonth() >= 8);
  const calendar = await api("calendar-season", { year: season }, data => ({ events: measureArray(data.events, 500), published: data.events.filter(row => row.resultsPublishedAt).length,
    directAvailable: data.events.filter(row => row.direct?.url).length }));
  const today = now.toISOString().slice(0, 10);
  const recent = calendar?.events.filter(row => row.resultsPublishedAt && row.date <= today && /^\d+$/.test(row.legacyCompetitionId)).sort((a, b) => b.date.localeCompare(a.date) || Number(b.legacyCompetitionId) - Number(a.legacyCompetitionId))[0];
  if (recent) {
    const id = recent.legacyCompetitionId;
    await api("competition", { id }, data => {
      assert.equal(data.event?.legacyCompetitionId, id);
      return { eventFound: true, documents: measureArray(data.event.documents, 101), programPresent: Array.isArray(data.event.program) };
    });
    await api("competition-results", { id }, data => {
      assert.equal(data.competitionId, id);
      assert(Array.isArray(data.groups));
      const rows = data.groups.flatMap(group => group.performances);
      return { groups: data.groups.length, results: rows.length, relayResults: rows.filter(row => row.isRelay).length, markersAvailable: data.markersAvailable === true };
    });
  } else {
    skipped("competition", "Pas de compétition publiée dans la saison observée");
    skipped("competition-results", "Pas de compétition publiée dans la saison observée");
  }
  await api("top-metadata", {}, data => ({ seasons: measureArray(data.seasons, 5000), regions: measureArray(data.regions, 1000) }));
  await api("top", { course: "100SF", sex: "M", season, limit: 10 }, data => {
    const count = measureArray(data.rows, 10);
    assert(data.rows.every((row, i) => row.topRank === i + 1), "Rangs TOP incohérents");
    return { results: count, complete: data.complete === true, ranked: true };
  });
  await api("records", {}, data => {
    assert(Number.isSafeInteger(data.revision) && data.revision > 0);
    return { revision: data.revision, records: measureArray(data.data?.records, 20000), franceRecords: measureArray(data.data?.franceRecords, 20000) };
  });
  await api("documents-featured", {}, data => ({ documents: measureArray(data.documents, 6) }));
  await api("documents-catalogue", {}, data => ({ documents: measureArray(data.documents, 500), hasMore: data.hasMore === true }));

  const availableDirect = calendar?.events.filter(row => /^direct\.html\?id=\d+$/.test(row.direct?.url || ""));
  const direct = availableDirect?.find(row => row.direct.url === "direct.html?id=5148") || availableDirect?.at(-1);
  if (direct) {
    const id = direct.direct.url.split("=")[1];
    await api("direct", { id }, data => {
      assert(Array.isArray(data.events) && Array.isArray(data.entries));
      return { events: data.events.length, entries: data.entries.length, state: data.config?.state,
        publishedQualificationMarkers: data.entries.filter(row => ["Q", "QA", "QB"].includes(row.qualification)).length };
    });
  } else skipped("direct", "Pas de Direct publié dans le calendrier observé");

  skipped("club-directory", "Callable POST getPublicEngagementClubDirectory hors GET public autorisé");
  skipped("qualifications-france-edf", "Parcours du portail avec authentification, hors GET public autorisé");
  const output = { startedAt, finishedAt: new Date().toISOString(), hosting, reader, season, manifestAvailable: Boolean(manifest), reports };
  console.log(JSON.stringify(output, null, 2));
  if (reports.some(row => row.ok === false)) process.exitCode = 1;
}

main().catch(error => { console.error(JSON.stringify({ stage: "preflight", failure: error.name })); process.exitCode = 1; });
