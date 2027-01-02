import { createHash } from "node:crypto";
import { isDeepStrictEqual } from "node:util";
import { prepareImport } from "./import-plan.ts";

const hash = data => createHash("sha256").update(JSON.stringify(data)).digest("hex");
export const territories = {
  corsica: { territoryId: "101", routingRegionId: "101", countryCode: "FR" },
  caledonia: { territoryId: "102", routingRegionId: null, countryCode: "NC" },
  other: { territoryId: "103", routingRegionId: "103", countryCode: "FR" }
};
// Fixture federal codes are fictitious. NAP 12/23 below reflect the actual
// convention; the sample common IDs are deliberately distinct from NAP IDs.
const territoryCodes = new Map([
  ["fixture-corse", territories.corsica],
  ["fixture-nc", territories.caledonia],
  ["fixture-autre", territories.other]
]);
export const nativeTerritories = new Map([
  ["23", territories.corsica],
  ["12", territories.caledonia],
  ["1", territories.other]
]);

export function row(rowNumber, federalNumber, officialName, overrides = {}) {
  return {
    rowNumber, federalNumber, officialName, shortName: officialName, territoryCode: "fixture-corse",
    countryCode: "FR", city: "Ville fictive", structureStatus: "active", affiliationStatus: "active",
    practice: [{ discipline: "NAP", value: "yes" }], ...overrides
  };
}

export function native(nativeId, federalNumber, officialName, overrides = {}) {
  const data = {
    nativeId, federalNumber, numberConfirmed: true, officialName, shortName: officialName,
    nativeTerritoryCode: "23", countryCode: "FR", historicalOrForeign: false, ...overrides
  };
  return { ...data, fingerprint: hash(data) };
}

export function sourceFor(rows, rowMode = "club-per-discipline") {
  return {
    system: "R03-fixtures", datasetDate: "2027-01-01", contentHash: hash(rows),
    formatVersion: "club-import-row/v1", rowMode, expectedRows: rows.length, coverageConfirmed: true,
    // Fixture-only policy, until the SI confirms the real length/convention.
    numberFormat: /^\d{8}$/, territorySourceSystem: "R03-territory-fixtures", territoryCodes, disciplineCodes: new Set(["NAP", "PSP"])
  };
}

export function fixtureBatch() {
  const rows = [
    row(1, "00012345", "Club simulé corse", { contacts: { generalEmail: "federal@example.invalid", postalCode: "01230" } }),
    row(2, "00012345", "Club simulé corse", { practice: [{ discipline: "PSP", value: "yes" }], contacts: { generalEmail: "federal@example.invalid", postalCode: "01230" } }),
    row(3, "00012346", "Club simulé PSP", { practice: [{ discipline: "PSP", value: "yes" }] }),
    row(4, "00012347", "Club simulé doublon A"),
    row(5, "00012347", "Club simulé doublon B"),
    row(6, "00012348", "Club simulé NAP doublonné"),
    row(7, 12349, "Club simulé numéro numérique", { shortName: "NUM" }),
    row(8, "12349", "Club simulé numéro tronqué", { shortName: "TRONC" }),
    row(9, "", "Club simulé sans numéro", { shortName: "SANS" }),
    row(10, "00012350", "Club simulé territoire inconnu", { territoryCode: "12" }),
    row(11, "00012351", "Club simulé NC", { territoryCode: "fixture-nc", countryCode: "NC" }),
    row(12, "00012352", "Club simulé mauvais territoire"),
    row(13, "00012353", "Club simulé contact trop long", { contacts: { phone: "0".repeat(51) } }),
    row(14, "00012354", "Club simulé même sigle", { shortName: "MÊME" }),
    row(15, "00012355", "Club simulé autre même sigle", { shortName: "MÊME" }),
    row(16, "00012356", "Club simulé nom contesté"),
    row(17, "00012357", "Club simulé ancien numéro"),
    row(18, "00012358", "Club simulé répété"),
    row(19, "00012358", "Club simulé répété"),
    row(20, "00012359", "Club simulé preuve insuffisante", { shortName: "INCERTAIN" }),
    row(21, "00012360", "Club simulé ligne invalide", { structureStatus: "bad" }),
    row(22, "00012360", "Club simulé ligne invalide", { practice: [{ discipline: "PSP", value: "yes" }] }),
    row(23, "00012361", "Club simulé candidat historique", { shortName: "HIST" }),
    row(24, "00012362", "Club simulé portée protégée", { shortName: "PROT" })
  ];
  for (let i = 0; i < 3500; i++) {
    rows.push(row(25 + i, String(20000 + i).padStart(8, "0"), `Club fictif ${String(i).padStart(4, "0")}`, {
      shortName: `F${i}`, territoryCode: "fixture-autre", practice: [{ discipline: i % 2 ? "PSP" : "NAP", value: "yes" }]
    }));
  }
  const nativeClubs = [
    native("81", "00012345", "Club simulé corse", { napOperationalStatus: "active", contacts: {
      generalEmail: { value: "club@example.invalid", source: "club", public: false },
      phone: { value: "0000000000", source: "nap", public: true }
    } }),
    native("82", "00012348", "Club simulé NAP doublonné"),
    native("83", "00012348", "Club simulé autre NAP"),
    native("84", "00012351", "Club simulé NC", { nativeTerritoryCode: "12", countryCode: "NC", napOperationalStatus: "dormant" }),
    native("85", "00012352", "Club simulé mauvais territoire", { nativeTerritoryCode: "12", countryCode: "NC" }),
    native("86", "00012354", "Club simulé même sigle", { shortName: "MÊME" }),
    native("87", "00012356", "Club simulé nom précédent"),
    native("88", "00012357", "Club simulé ancien numéro", { numberConfirmed: false }),
    native("89", null, "Club simulé preuve insuffisante", { numberConfirmed: false, shortName: "INCERTAIN" }),
    native("90", null, "Club simulé historique", { historicalOrForeign: true, numberConfirmed: false, shortName: "HIST" }),
    native("91", "55555555", "Club simulé absent", { shortName: "ABS" }),
    native("92", null, "Club hors fédération", { historicalOrForeign: true, numberConfirmed: false, countryCode: "BE", shortName: "ETR" }),
    native("93", "00012362", "Club simulé portée protégée", { shortName: "PROT" })
  ];
  return { rows, nativeClubs, source: sourceFor(rows) };
}

// Fake assignment of decimal IDs and versions for the second dry run only.
// IDs belong to this in-memory model, not to the federated database.
export function materializeFixture(plan, previous = []) {
  const result = new Map(previous.map(club => [club.clubId, club]));
  const byNumber = new Map(previous.map(club => [club.federalNumber, club]));
  const byNative = new Map(previous.flatMap(club => club.nativeIds.map(id => [id, club.clubId])));
  let nextId = previous.reduce((max, club) => BigInt(club.clubId) > max ? BigInt(club.clubId) : max, 9007199254740992n);
  for (const proposal of plan.proposals) {
    const expected = proposal.expectedClub;
    if (expected && result.get(expected.clubId)?.version !== expected.version) throw new Error("Version conflict in fixture");
    if (!proposal.changed) continue;
    const sameNumber = byNumber.get(proposal.desired.federalNumber);
    if (!expected && sameNumber) {
      const { clubId, version, ...existing } = sameNumber;
      if (isDeepStrictEqual(existing, proposal.desired)) continue;
      throw new Error("Federal number conflict in fixture");
    }
    const clubId = expected?.clubId ?? String(++nextId);
    for (const id of proposal.desired.nativeIds) {
      if (byNative.has(id) && byNative.get(id) !== clubId) throw new Error("Native reference conflict in fixture");
      byNative.set(id, clubId);
    }
    const club = { ...structuredClone(proposal.desired), clubId, version: expected ? String(BigInt(expected.version) + 1n) : "1" };
    result.set(clubId, club);
    byNumber.set(club.federalNumber, club);
  }
  return [...result.values()];
}

export function runFixture() {
  const { rows, source, nativeClubs } = fixtureBatch();
  const plan = prepareImport(source, rows, nativeClubs, nativeTerritories);
  const clubs = materializeFixture(plan);
  const replay = prepareImport(source, rows, nativeClubs, nativeTerritories, clubs);
  return { plan, clubs, replay };
}
