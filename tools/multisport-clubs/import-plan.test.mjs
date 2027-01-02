import test from "node:test";
import assert from "node:assert/strict";
import { prepareImport } from "./import-plan.ts";
import { createFixtureDirectory, checkDeactivation } from "./rehearsal.ts";
import { fixtureBatch, runFixture, materializeFixture, nativeTerritories, sourceFor, row, native } from "./fixtures.mjs";

const batch = fixtureBatch();
const plan = prepareImport(batch.source, batch.rows, batch.nativeClubs, nativeTerritories);
const proposed = number => plan.proposals.find(item => item.desired.federalNumber === number);
const decision = rowNumber => plan.rowDecisions.find(item => item.rowNumber === rowNumber);

test("exhaustive per-row and per-native coverage, deterministic and no input mutation", () => {
  assert.equal(plan.report.federalRows, 3524);
  assert.equal(plan.report.explainedFederalRows, 3524);
  assert.equal(plan.report.explainedNativeReferences, 13);
  assert.deepEqual(plan.report.federalOutcomes, { certain: 4, grouped: 1, new: 3503, rejected: 6, review: 10 });
  assert.deepEqual(plan.report.nativeOutcomes, { "absent-retained": 1, "historical-foreign-retained": 2, matched: 4, review: 6 });
  const immutable = structuredClone(batch.rows);
  assert.deepEqual(prepareImport(batch.source, [...batch.rows].reverse(), batch.nativeClubs, nativeTerritories), plan);
  assert.deepEqual(batch.rows, immutable);
});

test("leading zero, grouped practice, NAP reference and existing privacy", () => {
  const club = proposed("00012345");
  assert.equal(club.desired.federalNumber, "00012345");
  assert.equal(decision(1).federalNumberRaw, "00012345");
  assert.equal(decision(2).outcome, "grouped");
  assert.deepEqual(club.nativeReference, { sourceSystem: "NAP", sourceEntity: "clubs", sourceId: "81", fingerprint: batch.nativeClubs[0].fingerprint });
  assert.deepEqual(club.desired.disciplines, {
    NAP: { federalPractice: "yes", operationalStatus: "active" },
    PSP: { federalPractice: "yes", operationalStatus: "inactive" }
  });
  assert.deepEqual(club.desired.contacts.generalEmail, { value: "club@example.invalid", source: "club", public: false });
  assert.deepEqual(club.retainedContactFields, ["generalEmail"]);
  assert.equal(club.desired.contacts.phone.public, true);
  assert.equal(club.desired.contacts.postalCode.value, "01230");
  assert.equal(club.desired.contacts.postalCode.public, false);
  const pspOnly = proposed("00012346");
  assert.equal(pspOnly.nativeReference, null);
  assert.deepEqual(pspOnly.desired.nativeIds, []);
  assert.equal(pspOnly.desired.disciplines.PSP.operationalStatus, "inactive");
  assert.equal(pspOnly.desired.disciplines.NAP, undefined);
  const [first, grouped] = plan.contractRows;
  assert.equal(first.stagingKey, grouped.stagingKey);
  assert.equal(grouped.localOutcome, "grouped");
  assert.equal(first.contractRow.proposal.outcome, "new");
  assert.equal(first.contractRow.normalized.numberRaw, "00012345");
  assert.equal(first.contractRow.normalized.numberNormalized, "00012345");
  assert.deepEqual(first.contractRow.normalized.territoryReference, { sourceSystem: "R03-territory-fixtures", sourceCode: "fixture-corse" });
});

test("same sigle with distinct confirmed numbers, no implicit native assignment", () => {
  const a = proposed("00012354");
  const b = proposed("00012355");
  assert.equal(a.desired.shortName, b.desired.shortName);
  assert.notEqual(a.stagingKey, b.stagingKey);
  assert.equal(a.nativeReference.sourceId, "86");
  assert.equal(b.nativeReference, null);
});

test("ambiguous, malformed, duplicated or overlong rows are held for review", () => {
  for (const number of ["00012347", "00012348", "00012350", "00012352", "00012353", "00012356", "00012357", "00012358", "00012359", "00012360"]) {
    assert.equal(proposed(number), undefined);
  }
  assert.deepEqual(decision(6).candidateNativeIds, ["82", "83"]);
  for (const sourceRow of [7, 8, 9]) {
    assert.equal(decision(sourceRow).outcome, "rejected");
    assert.equal(decision(sourceRow).federalNumberNormalized, null);
  }
  assert.equal(decision(7).federalNumberRaw, 12349);
  assert.equal(decision(8).federalNumberRaw, "12349");
  assert.equal(decision(21).outcome, "rejected");
  assert.equal(decision(22).outcome, "review");
  assert.equal(decision(13).outcome, "rejected");
  assert.equal(plan.nativeDecisions.find(n => n.nativeId === "90").outcome, "historical-foreign-retained");
  assert.equal(plan.nativeDecisions.find(n => n.nativeId === "92").outcome, "historical-foreign-retained");
  assert.equal(plan.nativeDecisions.find(n => n.nativeId === "91").outcome, "absent-retained");
});

test("territories depend on the source namespace and missing routing remains unknown", () => {
  const corsica = proposed("00012345");
  const caledonia = proposed("00012351");
  assert.equal(corsica.desired.territoryId, "101");
  assert.equal(corsica.routingRegionId, "101");
  assert.equal(caledonia.desired.territoryId, "102");
  assert.equal(caledonia.nativeReference.sourceId, "84");
  assert.equal(caledonia.routingRegionId, null);
  assert.equal(caledonia.desired.disciplines.NAP.operationalStatus, "dormant");
  assert.ok(decision(12).reasons.includes("unconfirmed-nap-identity"));
  assert.ok(decision(10).reasons.includes("unconfirmed-territory"));
});

test("same batch on a common snapshot gives zero creations and changes", () => {
  const { replay, clubs } = runFixture();
  assert.equal(clubs.length, 3507);
  assert.equal(replay.report.proposedNewCommonClubs, 0);
  assert.equal(replay.report.changedExistingClubs, 0);
  assert.equal(replay.report.federalOutcomes.unchanged, 3507);
  assert.equal(replay.report.commonOutcomes.unchanged, 3507);
  assert.deepEqual(materializeFixture(replay, clubs), clubs);
  assert.deepEqual(materializeFixture(plan, clubs), clubs);
  const club = clubs.find(c => c.federalNumber === "00012345");
  assert.ok(BigInt(club.clubId) > BigInt(Number.MAX_SAFE_INTEGER));
  assert.notEqual(club.clubId, club.nativeIds[0]);
});

test("protected changes, absence, stale version and new private contacts", () => {
  const existing = materializeFixture(plan);
  const first = existing.find(club => club.federalNumber === "00012345");
  const { rows, nativeClubs } = fixtureBatch();
  const changedRows = rows.map(r => [1, 2].includes(r.rowNumber)
    ? { ...r, officialName: "Nouveau nom à valider" } : r);
  const protectedPlan = prepareImport(sourceFor(changedRows), changedRows, nativeClubs, nativeTerritories, existing);
  assert.equal(protectedPlan.proposals.some(p => p.desired.federalNumber === "00012345"), false);
  assert.ok(protectedPlan.rowDecisions[0].reasons.includes("protected-common-identity-change"));
  const reduced = rows.filter(r => r.rowNumber !== 3);
  const absentPlan = prepareImport(sourceFor(reduced), reduced, nativeClubs, nativeTerritories, existing);
  assert.equal(absentPlan.report.commonOutcomes["absent-retained"], 1);
  assert.equal(absentPlan.report.proposedNewCommonClubs, 0);
  const updatedRows = rows.map(r => [1, 2].includes(r.rowNumber)
    ? { ...r, contacts: { ...r.contacts, website: "https://club.example.invalid/" } } : r);
  const update = prepareImport(sourceFor(updatedRows), updatedRows, nativeClubs, nativeTerritories, existing);
  const change = update.proposals.find(p => p.desired.federalNumber === "00012345");
  assert.deepEqual(change.expectedClub, { clubId: first.clubId, version: "1" });
  assert.equal(change.desired.contacts.website.public, false);
  assert.equal(update.report.changedExistingClubs, 1);
  assert.deepEqual(change.changedFields, ["contacts"]);
  assert.deepEqual(update.report.changedExistingFields, { contacts: 1 });
  assert.throws(() => materializeFixture(update, existing.map(c => c === first ? { ...c, version: "2" } : c)), /Version conflict/);
});

test("additional source constraints, conflicting common reference and lost zeros", () => {
  const rows = [row(1, " 00012345 ", "Club simulé corse")];
  const source = sourceFor(rows);
  const padded = prepareImport(source, rows, [native("81", "00012345", "Club simulé corse")], nativeTerritories);
  assert.equal(padded.rowDecisions[0].federalNumberRaw, " 00012345 ");
  assert.equal(padded.rowDecisions[0].federalNumberNormalized, "00012345");
  assert.throws(() => prepareImport({ ...source, expectedRows: 2 }, rows, [], nativeTerritories), /incomplete batch/);
  assert.throws(() => prepareImport({ ...source, coverageConfirmed: false }, rows, [], nativeTerritories), /Unqualified source/);
  assert.throws(() => prepareImport(sourceFor([...rows, ...rows]), [...rows, ...rows], [], nativeTerritories), /Duplicate source row/);
  for (const invalidId of ["0", "01", "-1", "2147483648", "9007199254740993", 81]) {
    assert.throws(() => prepareImport(source, rows, [native(invalidId, "00012345", "Club simulé corse")], nativeTerritories), /Invalid NAP snapshot reference/);
  }
  const maximumNative = prepareImport(source, rows, [native("2147483647", "00012345", "Club simulé corse")], nativeTerritories);
  assert.equal(maximumNative.proposals[0].nativeReference.sourceId, "2147483647");
  const conflicting = [{ ...materializeFixture(padded)[0], federalNumber: "00056789" }];
  const collision = prepareImport(source, rows, [native("81", "00012345", "Club simulé corse")], nativeTerritories, conflicting);
  assert.equal(collision.proposals.length, 0);
  assert.ok(collision.rowDecisions[0].reasons.includes("native-reference-already-linked"));
  const ambiguous = [row(1, "00012345", "Club simulé corse"), row(2, 12345, "Club simulé corse")];
  const lostZeros = prepareImport(sourceFor(ambiguous), ambiguous, [], nativeTerritories);
  assert.equal(lostZeros.proposals.length, 0);
  assert.ok(lostZeros.rowDecisions[0].reasons.includes("unnumbered-federal-identity-candidate"));
  const duplicates = [row(1, "00012345", "Club simulé corse"), row(2, "00012345", "Club simulé corse", { practice: [{ discipline: "PSP", value: "yes" }] })];
  const duplicateClub = prepareImport(sourceFor(duplicates, "club"), duplicates, [], nativeTerritories);
  assert.equal(duplicateClub.proposals.length, 0);
  const possibleNumberChange = prepareImport(source, rows, [native("81", "00012346", "Club simulé corse")], nativeTerritories);
  assert.equal(possibleNumberChange.proposals.length, 0);
  assert.ok(possibleNumberChange.rowDecisions[0].reasons.includes("possible-federal-number-change"));
  const unrelatedUncertain = prepareImport(source, rows, [native("81", null, "Autre club", { numberConfirmed: false })], nativeTerritories);
  assert.equal(unrelatedUncertain.nativeDecisions[0].outcome, "review");
  const longSigle = [row(1, "00012345", "Club simulé corse", { shortName: "X".repeat(41) })];
  const nativeLimit = prepareImport(sourceFor(longSigle), longSigle, [native("81", "00012345", "Club simulé corse")], nativeTerritories);
  assert.equal(nativeLimit.proposals.length, 0);
  assert.ok(nativeLimit.rowDecisions[0].reasons.includes("native-short-name-not-representable"));
  const commonOnly = prepareImport(sourceFor(longSigle), longSigle, [], nativeTerritories);
  assert.equal(commonOnly.proposals[0].desired.shortName.length, 41);
  const unsafe = [row(1, Number.MAX_SAFE_INTEGER + 2, "Club simulé nombre imprécis")];
  const unsafePlan = prepareImport(sourceFor(unsafe), unsafe, [], nativeTerritories);
  assert.equal(unsafePlan.rowDecisions[0].outcome, "rejected");
  assert.equal(unsafePlan.contractRows[0].contractRow.normalized, null);
  assert.deepEqual(unsafePlan.contractRows[0].contractRow.raw.federalNumber, {
    cellType: "number", issue: "unsafe-numeric-cell", observedNumberText: String(unsafe[0].federalNumber)
  });
});

test("pagination over 3507 clubs, stable tie on id, filters and public contact projection", () => {
  const clubs = materializeFixture(plan);
  const list = createFixtureDirectory(clubs);
  const ids = [];
  let next;
  do {
    const result = list({}, next);
    assert.ok(result.clubs.length <= 25);
    ids.push(...result.clubs.map(c => c.clubId));
    next = result.nextCursor;
  } while (next);
  assert.equal(ids.length, clubs.length);
  assert.equal(new Set(ids).size, clubs.length);
  assert.deepEqual(list({ search: "00012345" }).clubs.map(c => c.federalNumber), ["00012345"]);
  const card = list({ search: "club simule corse" }).clubs[0];
  assert.deepEqual(card.contacts, { phone: "0000000000" });
  assert.deepEqual(card.disciplines, ["NAP"]);
  assert.equal(list({ search: "01230" }).clubs.length, 0);
  assert.equal(list({ territoryId: "102" }).clubs.length, 1);
  assert.equal(list({ discipline: "PSP", operationalStatus: "active" }).clubs.length, 0);
  assert.throws(() => list({ search: "autre" }, list({}).nextCursor), /Cursor does not belong/);
  const tied = createFixtureDirectory(clubs.slice(0, 60).map(c => ({ ...c, officialName: "Même nom" })));
  const page1 = tied();
  const page2 = tied({}, page1.nextCursor);
  const page3 = tied({}, page2.nextCursor);
  const tiedIds = [...page1.clubs, ...page2.clubs, ...page3.clubs].map(c => c.clubId);
  assert.equal(new Set(tiedIds).size, 60);
  assert.deepEqual(tiedIds, [...tiedIds].sort((a, b) => BigInt(a) < BigInt(b) ? -1 : 1));
});

test("configured suffix format preserves zeros and supports exact directory lookup", () => {
  const rows = [
    row(1, " 0001234C ", "Club simulé suffixe A"),
    row(2, "0001234NC", "Club simulé suffixe B", { practice: [{ discipline: "PSP", value: "yes" }] }),
    row(3, "1234C", "Club simulé numéro tronqué")
  ];
  const nativeClubs = [native("81", "0001234C", "Club simulé suffixe A", { napOperationalStatus: "active" })];
  const numericSource = sourceFor(rows);
  assert.equal(prepareImport(numericSource, rows, nativeClubs, nativeTerritories).proposals.length, 0);

  // This is a second synthetic source policy, not a federal format decision.
  const source = { ...numericSource, numberFormat: /^\d{7}[A-Z]{1,2}$/ };
  const prepared = prepareImport(source, rows, nativeClubs, nativeTerritories);
  assert.deepEqual(prepared.report.federalOutcomes, { certain: 1, new: 1, rejected: 1 });
  assert.equal(prepared.rowDecisions[0].federalNumberRaw, " 0001234C ");
  assert.equal(prepared.rowDecisions[0].federalNumberNormalized, "0001234C");
  assert.equal(prepared.proposals[0].nativeReference.sourceId, "81");
  assert.equal(prepared.proposals[1].nativeReference, null);

  const clubs = materializeFixture(prepared);
  const directory = createFixtureDirectory(clubs);
  for (const number of ["0001234C", "0001234NC"]) {
    assert.deepEqual(directory({ search: number }).clubs.map(club => club.federalNumber), [number]);
  }
  assert.deepEqual(directory({ search: " 0001234NC " }).clubs.map(club => club.federalNumber), ["0001234NC"]);
  for (const incomplete of ["1234C", "0001234", "0001234c"]) {
    assert.equal(directory({ search: incomplete }).clubs.length, 0);
  }
  const replay = prepareImport(source, rows, nativeClubs, nativeTerritories, clubs);
  assert.equal(replay.report.proposedNewCommonClubs, 0);
  assert.equal(replay.report.changedExistingClubs, 0);

  const conflicting = prepareImport(source, rows, [
    native("81", "0001234C", "Club simulé nom divergent")
  ], nativeTerritories);
  assert.equal(conflicting.rowDecisions[0].outcome, "review");
  assert.ok(conflicting.rowDecisions[0].reasons.includes("unconfirmed-nap-identity"));
});

test("D56 blocks any active future or ongoing engagement for the discipline", () => {
  const blocker = { competitionId: "C1", discipline: "NAP", competitionState: "future", active: true };
  for (const participantType of ["swimmer", "team", "official"]) {
    for (const competitionState of ["future", "in-progress"]) {
      assert.deepEqual(checkDeactivation("NAP", { complete: true, engagements: [{ ...blocker, participantType, competitionState }] }),
        { allowed: false, reason: "active-engagements", blockingCompetitionIds: ["C1"] });
    }
  }
  const nonBlocking = [
    { ...blocker, participantType: "team", active: false },
    { ...blocker, participantType: "swimmer", competitionState: "cancelled" },
    { ...blocker, participantType: "official", competitionState: "finished" },
    { ...blocker, participantType: "swimmer", discipline: "PSP" }
  ];
  assert.equal(checkDeactivation("NAP", { complete: true, engagements: nonBlocking }).allowed, true);
  assert.equal(checkDeactivation("NAP", { complete: false, engagements: [] }).allowed, false);
});
