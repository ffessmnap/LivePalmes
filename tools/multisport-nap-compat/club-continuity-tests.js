"use strict";

require("../../tests/helpers/offline-network");
const assert = require("node:assert/strict");
const { directory, findClub, fingerprint } = require("../../functions/nap-club-directory");
const { afterRow } = require("../../functions/nap-club-change");
const { readClubsByIds } = require("../../functions/nap-clubs-by-ids");
const { createPublicClubDirectoryReader } = require("../../functions/public-club-directory-cache");
const { readTopMetadata } = require("../../functions/nap-direct-tops");
const regionalRecords = require("../../functions/nap-regional-records");
const { clubIdValue } = require("../../functions/nap-club-account-emails");
const speaker = require("../../assets/direct/speaker-data");

// Synthetic snapshots of the NAP side of a possible projection. The common
// directory is deliberately much larger and uses a different identifier space.
function nativeRow(id, fields = {}) {
  return {
    num_club: id, federal_club: `00${id}`, nom_club: `Club fictif ${id}`,
    abre_club: `CL${id}`, comite_club: 23, actif_club: 1,
    ville: "Ville fictive", postalcode: "00000", ...fields
  };
}

function fixturePool(rows) {
  const calls = [];
  let closed = 0;
  const execute = async ({ sql, values: boundValues }, values = boundValues ?? []) => {
    calls.push(sql);
    if (sql.includes("FROM competitions")) {
      assert.match(sql, /LIMIT 5001/);
      return [[{ date: "2026-12-01" }]];
    }
    assert.match(sql, /FROM clubs/);
    if (sql.includes("WHERE num_club IN")) {
      assert.match(sql, /LIMIT 501/);
      return [rows.filter(row => values.includes(row.num_club))];
    }
    if (sql.includes("WHERE num_club =")) {
      assert.match(sql, /LIMIT 1$/);
      return [rows.filter(row => row.num_club === values[0])];
    }
    assert.match(sql, /LIMIT 1001$/);
    return [rows.slice(0, 1001)];
  };
  return {
    calls, execute, get closed() { return closed; },
    async getConnection() {
      return {
        execute,
        async query(sql) { assert.match(sql, /^(SET TRANSACTION|START TRANSACTION)/); },
        async rollback() { closed++; },
        release() { closed++; }
      };
    }
  };
}

async function main() {
  const original = [
    nativeRow(17, { federal_club: "001234", abre_club: "ABC" }),
    nativeRow(42, {
      federal_club: "001235", abre_club: "ABC", comite_club: 12, actif_club: 0,
      email: "club-fictif@example.invalid", tel: "0000000000", logo: "fixture-logo"
    })
  ];
  const commonDirectory = [
    { commonId: "9007199254740993", napId: "17" },
    { commonId: "9007199254740994", napId: "42" },
    ...Array.from({ length: 5000 }, (_, index) => ({ commonId: String(10000 + index), napId: null, discipline: "PSP" }))
  ];
  // The target snapshot includes both original NAP clubs, including the
  // inactive historical one. Common-only/PSP references have no native row.
  const napRows = original.map(row => ({ ...row }));
  assert.equal(commonDirectory.length, 5002);
  assert.deepEqual(commonDirectory.filter(row => row.napId !== null).map(row => row.napId), ["17", "42"]);
  const before = await directory(fixturePool(original));
  const pool = fixturePool(napRows);
  const after = await directory(pool);
  assert.deepEqual(after.clubs, before.clubs);
  assert.deepEqual(after.sqlBudget, { queriesMax: 1, rowsMax: 1001 });
  assert.equal(after.clubs[0].federalNumber, "001234");
  assert.equal(after.clubs[0].regionId, "12");
  assert.equal(after.clubs[1].regionId, "nap-12");
  assert.equal(after.clubs[1].active, false);
  const topMetadata = await readTopMetadata(fixturePool(napRows));
  assert.deepEqual(topMetadata, await readTopMetadata(fixturePool(original)));
  assert.deepEqual(topMetadata.regions.map(region => region.id), ["23", "12"], "TOP uses native committee IDs");
  const lookup = await readClubsByIds(pool, ["17", "42", "17"]);
  assert.equal(lookup.size, 2);
  assert.equal((await findClub(pool, "42")).napFingerprint, fingerprint(original[1]));
  assert.equal(await findClub(pool, "10000"), null);
  assert.throws(() => clubIdValue(commonDirectory[0].commonId), /Identifiant club NAP/);
  assert.equal(clubIdValue("17"), 17);
  const names = speaker.clubDirectory(after);
  assert.equal(speaker.clubName(names, { clubId: "17", club: "ABC_2" }), "Club fictif 17 · 2");
  assert.equal(speaker.clubName(names, { club: "ABC_2" }), "ABC_2");
  assert.equal(pool.calls.length, 4);

  // Model the native side of a common-coordinate correction, using the
  // existing native value mapper with all the historically required fields.
  // No writer is called and the in-memory NAP identity is never reallocated.
  const corrected = afterRow(napRows[1], { club: { ...after.clubs[1], city: "Autre ville fictive" } });
  assert.deepEqual(corrected, { ...napRows[1], ville: "Autre ville fictive" });
  const correctedDirectory = await directory(fixturePool([napRows[0], corrected]));
  assert.equal(correctedDirectory.clubs[1].clubId, "42");
  assert.equal(correctedDirectory.clubs[1].active, false);
  assert.notEqual(correctedDirectory.clubs[1].napFingerprint, after.clubs[1].napFingerprint);
  for (const field of ["email", "tel", "logo"]) assert.equal(Object.hasOwn(correctedDirectory.clubs[1], field), false);

  let now = 0;
  const nativeBoundary = Array.from({ length: 1000 }, (_, index) => nativeRow(index + 1));
  const boundaryPool = fixturePool(nativeBoundary);
  const cached = createPublicClubDirectoryReader(() => directory(boundaryPool), { now: () => now });
  assert.equal((await cached()).clubs.length, 1000);
  assert.equal((await readTopMetadata(boundaryPool)).source, "nap");
  nativeBoundary.push(nativeRow(1001));
  now += 30000;
  await assert.rejects(() => directory(boundaryPool), RangeError);
  await assert.rejects(cached, RangeError);
  await assert.rejects(() => readTopMetadata(boundaryPool), RangeError);
  const overflowStart = boundaryPool.calls.length;
  await assert.rejects(() => regionalRecords.read(boundaryPool, { sex: "F", region: "1" }), RangeError);
  assert.equal(boundaryPool.calls.length - overflowStart, 1, "No performance scan after directory overflow");
  assert.equal(boundaryPool.closed, 2, "Read-only snapshot rolled back and released");

  // Removing the extra fixture row permits a fresh load, including the
  // regional reader. A previous failure must not become a retained cache hit.
  nativeBoundary.pop();
  assert.equal((await cached()).clubs.length, 1000);
  assert.deepEqual(await regionalRecords.read(boundaryPool, { sex: "F", region: "1" }), { source: "nap", rows: [] });
  assert.equal(boundaryPool.closed, 4);
  console.log("R02 NAP: stable native IDs, separate PSP directory, territorial codes, speaker ambiguity, coordinate privacy, 1000/1001 bounds and retry verified with synthetic snapshots.");
}

main().catch(error => { console.error(error); process.exitCode = 1; });
