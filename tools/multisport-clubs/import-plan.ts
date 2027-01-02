// R03: in-memory preparation. Adapters and persistence will be wired in R04/R11.
export type Practice = "yes" | "no" | "unknown";
export type OperationalStatus = "inactive" | "active" | "dormant";
type StructureStatus = "active" | "inactive" | "archived" | "unknown";
type AffiliationStatus = "active" | "inactive" | "unknown";
type ContactField = "streetAddress" | "postalCode" | "generalEmail" | "phone" | "website";
const contactFields: ContactField[] = ["streetAddress", "postalCode", "generalEmail", "phone", "website"];
export type Contact = { value: string; source: "nap" | "federal_import" | "club" | "national"; public: boolean };
type Contacts = Partial<Record<ContactField, Contact>>;
type Discipline = { federalPractice: Practice; operationalStatus: OperationalStatus };
type Territory = { territoryId: string; routingRegionId: string | null; countryCode: string };

// Provisional boundary of club-import-row/v1. Original spreadsheet headers are
// mapped outside this module, after their source types have been verified.
export type FederalRow = {
  rowNumber: number;
  federalNumber: unknown;
  officialName: unknown;
  shortName?: unknown;
  territoryCode: unknown;
  countryCode: unknown;
  city?: unknown;
  structureStatus: unknown;
  affiliationStatus: unknown;
  practice?: { discipline: unknown; value: unknown }[];
  contacts?: Partial<Record<ContactField, unknown>>;
};
export type Source = {
  system: string;
  datasetDate: string;
  contentHash: string;
  formatVersion: "club-import-row/v1";
  rowMode: "club" | "club-per-discipline";
  expectedRows: number;
  coverageConfirmed: boolean;
  numberFormat: RegExp; // Explicitly qualified by the source adapter.
  territorySourceSystem: string;
  territoryCodes: ReadonlyMap<string, Territory>;
  disciplineCodes: ReadonlySet<string>;
};
export type NativeClub = {
  nativeId: string;
  federalNumber: unknown;
  numberConfirmed: boolean;
  officialName: string;
  shortName: string;
  nativeTerritoryCode: string;
  countryCode: string;
  city?: string;
  historicalOrForeign: boolean;
  fingerprint: string;
  contacts?: Contacts;
  // Supplied by a qualified R12 snapshot, if known. Never inferred from practice.
  napOperationalStatus?: OperationalStatus;
};
export type CommonClub = {
  clubId: string;
  version: string;
  federalNumber: string;
  officialName: string;
  shortName: string;
  territoryId: string;
  countryCode: string;
  city: string;
  structureStatus: StructureStatus;
  affiliationStatus: AffiliationStatus;
  nativeIds: string[];
  contacts: Contacts;
  disciplines: Record<string, Discipline>;
};
type Identity = Omit<CommonClub, "clubId" | "version" | "nativeIds" | "contacts" | "disciplines">;
type PreparedRow = {
  input: FederalRow;
  number: string | null;
  identity: Identity | null;
  practices: Record<string, Practice>;
  contacts: Partial<Record<ContactField, string>>;
  issues: string[];
};
type RowOutcome = "certain" | "new" | "unchanged" | "grouped" | "review" | "rejected";
export type RowDecision = {
  rowNumber: number;
  federalNumberRaw: unknown;
  federalNumberNormalized: string | null;
  outcome: RowOutcome;
  reasons: string[];
  candidateNativeIds: string[];
};
type NativeOutcome = "matched" | "review" | "absent-retained" | "historical-foreign-retained";
export type Proposal = {
  stagingKey: string;
  expectedClub: { clubId: string; version: string } | null;
  routingRegionId: string | null;
  nativeReference: { sourceSystem: "NAP"; sourceEntity: "clubs"; sourceId: string; fingerprint: string } | null;
  desired: Omit<CommonClub, "clubId" | "version">;
  retainedContactFields: ContactField[];
  changedFields: string[];
  changed: boolean;
};
const limits = { officialName: 200, shortName: 64, city: 120, streetAddress: 255, postalCode: 20, generalEmail: 254, phone: 50, website: 512 };
const structures = new Set(["active", "inactive", "archived", "unknown"]);
const affiliations = new Set(["active", "inactive", "unknown"]);
const practiceValues = new Set(["yes", "no", "unknown"]);

export function searchKey(value: string): string {
  return value.normalize("NFD").replace(/\p{M}/gu, "").toUpperCase().replace(/[^\p{L}\p{N}]+/gu, " ").trim();
}

function text(value: unknown, limit: number, required = false): string | null {
  if (value === undefined || value === null) return required ? null : "";
  if (typeof value !== "string" || /[\u0000-\u001f\u007f]/u.test(value)) return null;
  const trimmed = value.trim();
  return trimmed.length <= limit && (!required || trimmed !== "") ? trimmed : null;
}

function federalNumber(value: unknown, source: Source): string | null {
  if (typeof value !== "string" || value.length > 80) return null;
  const normalized = text(value, 80, true);
  if (!normalized || source.numberFormat.global || source.numberFormat.sticky) return null;
  const match = source.numberFormat.exec(normalized);
  return match?.[0] === normalized ? normalized : null;
}

function prepareRow(input: FederalRow, source: Source): PreparedRow {
  const issues: string[] = [];
  const number = federalNumber(input.federalNumber, source);
  if (!number) issues.push("invalid-or-missing-text-number");
  const officialName = text(input.officialName, limits.officialName, true);
  const shortName = text(input.shortName, limits.shortName);
  const city = text(input.city, limits.city);
  if (!officialName || !searchKey(officialName) || shortName === null || city === null) issues.push("invalid-identity-field");
  const countryCode = text(input.countryCode, 2, true);
  const territoryKey = text(input.territoryCode, 64, true);
  const territory = territoryKey ? source.territoryCodes.get(territoryKey) : undefined;
  if (!territory || !countryCode || territory.countryCode !== countryCode) issues.push("unconfirmed-territory");
  if (typeof input.structureStatus !== "string" || !structures.has(input.structureStatus) ||
      typeof input.affiliationStatus !== "string" || !affiliations.has(input.affiliationStatus)) issues.push("unknown-status-code");
  const practices: Record<string, Practice> = {};
  const entries = input.practice ?? [];
  if (!Array.isArray(entries) || (source.rowMode === "club-per-discipline" && entries.length !== 1)) {
    issues.push("invalid-row-granularity");
  } else {
    for (const entry of entries) {
      if (!entry || typeof entry.discipline !== "string" || !source.disciplineCodes.has(entry.discipline) || typeof entry.value !== "string" || !practiceValues.has(entry.value) || Object.hasOwn(practices, entry.discipline)) {
        issues.push("invalid-or-duplicate-practice");
      } else {
        practices[entry.discipline] = entry.value as Practice;
      }
    }
  }
  const contacts: PreparedRow["contacts"] = {};
  for (const field of contactFields) {
    const value = input.contacts?.[field];
    if (value === undefined || value === null) continue;
    const clean = text(value, limits[field]);
    if (clean === null) issues.push("invalid-or-overlong-contact");
    else if (clean) contacts[field] = clean;
  }
  const identity = issues.length ? null : {
    federalNumber: number!, officialName: officialName!, shortName: shortName!, territoryId: territory!.territoryId,
    countryCode: countryCode!, city: city!, structureStatus: input.structureStatus as StructureStatus,
    affiliationStatus: input.affiliationStatus as AffiliationStatus
  };
  return { input, number, identity, practices, contacts, issues: [...new Set(issues)].sort() };
}

function index<T>(values: readonly T[], key: (value: T) => string | null): Map<string, T[]> {
  const result = new Map<string, T[]>();
  for (const value of values) {
    const k = key(value);
    if (!k) continue;
    const group = result.get(k) ?? [];
    group.push(value);
    result.set(k, group);
  }
  return result;
}

function unique<T>(values: Iterable<T>): T[] {
  return [...new Set(values)];
}

function sameIdentity(a: Identity, b: Identity): boolean {
  return searchKey(a.officialName) === searchKey(b.officialName) &&
    a.territoryId === b.territoryId && a.countryCode === b.countryCode &&
    searchKey(a.shortName) === searchKey(b.shortName) &&
    a.structureStatus === b.structureStatus && a.affiliationStatus === b.affiliationStatus;
}

function contactsForImport(existing: Contacts, incoming: PreparedRow["contacts"]): { contacts: Contacts; retained: ContactField[] } {
  const contacts = { ...existing };
  const retained: ContactField[] = [];
  for (const field of contactFields) {
    const value = incoming[field];
    const current = contacts[field];
    if (!value || current?.value === value) continue;
    if (current && (current.source !== "federal_import" || current.public)) {
      retained.push(field);
      continue;
    }
    contacts[field] = { value, source: "federal_import", public: false };
  }
  return { contacts, retained };
}

function countBy<T extends string>(values: readonly T[]): Record<string, number> {
  const result: Record<string, number> = {};
  for (const value of values) result[value] = (result[value] ?? 0) + 1;
  return Object.fromEntries(Object.entries(result).sort(([a], [b]) => a.localeCompare(b)));
}

function assertUnique(ids: readonly string[], label: string): void {
  if (ids.length !== new Set(ids).size) throw new Error(`Duplicate ${label} in snapshot`);
}

function canonical(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(canonical).join(",")}]`;
  if (value !== null && typeof value === "object") {
    return `{${Object.entries(value).sort(([a], [b]) => a.localeCompare(b))
      .map(([k, v]) => `${JSON.stringify(k)}:${canonical(v)}`).join(",")}}`;
  }
  return JSON.stringify(value);
}

// Do not claim that a rounded number represents the original source cell.
// The future spreadsheet adapter must retain the original lexical value
// whenever available. This evidence object describes only what was observed.
function rawEvidence(input: FederalRow): Record<string, unknown> {
  return JSON.parse(JSON.stringify(input, (_key, value: unknown) => {
    if (typeof value === "number" && (!Number.isFinite(value) || (Number.isInteger(value) && !Number.isSafeInteger(value)))) {
      return { cellType: "number", issue: "unsafe-numeric-cell", observedNumberText: String(value) };
    }
    if (typeof value === "bigint") return { cellType: "bigint", issue: "non-text-cell", observedNumberText: String(value) };
    return value;
  })) as Record<string, unknown>;
}

function isPositiveDecimal(value: string): boolean {
  return typeof value === "string" && /^[1-9]\d{0,19}$/.test(value) && BigInt(value) <= 18446744073709551615n;
}

// NAP num_club is a signed SQL INT according to the existing NAP schema
// evidence. Keep the textual reference at the boundary, even in this range.
function isNativeId(value: string): boolean {
  return isPositiveDecimal(value) && BigInt(value) <= 2147483647n;
}

function isCivilDate(value: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const parsed = new Date(`${value}T00:00:00Z`);
  return Number.isFinite(parsed.getTime()) && parsed.toISOString().slice(0, 10) === value;
}

export function prepareImport(
  source: Source,
  inputRows: readonly FederalRow[],
  nativeClubs: readonly NativeClub[],
  nativeTerritories: ReadonlyMap<string, Territory>,
  commonClubs: readonly CommonClub[] = []
) {
  if (!source.coverageConfirmed || !source.system || text(source.system, 40, true) !== source.system ||
      !source.territorySourceSystem || text(source.territorySourceSystem, 40, true) !== source.territorySourceSystem ||
      !isCivilDate(source.datasetDate) ||
      !/^[a-f0-9]{64}$/.test(source.contentHash) || source.formatVersion !== "club-import-row/v1" ||
      !["club", "club-per-discipline"].includes(source.rowMode) || inputRows.length !== source.expectedRows ||
      !inputRows.length || source.numberFormat.global || source.numberFormat.sticky) {
    throw new Error("Unqualified source or incomplete batch");
  }
  if (inputRows.some(row => !Number.isSafeInteger(row.rowNumber) || row.rowNumber < 1 || row.rowNumber > 4294967295)) throw new Error("Invalid source row number");
  assertUnique(inputRows.map(row => String(row.rowNumber)), "source row number");
  if (nativeClubs.some(club => !isNativeId(club.nativeId) || !/^[a-f0-9]{64}$/.test(club.fingerprint))) throw new Error("Invalid NAP snapshot reference");
  if (commonClubs.some(club => !isPositiveDecimal(club.clubId) || !isPositiveDecimal(club.version) ||
      federalNumber(club.federalNumber, source) !== club.federalNumber || club.nativeIds.some(id => !isNativeId(id)))) throw new Error("Invalid common snapshot reference");
  if ([...source.disciplineCodes].some(code => !/^[A-Z][A-Z0-9_-]{0,31}$/.test(code))) throw new Error("Invalid discipline catalog");
  const territoryCatalog = [...source.territoryCodes.values(), ...nativeTerritories.values()];
  if (territoryCatalog.some(value => !isPositiveDecimal(value.territoryId) || !/^[A-Z]{2}$/.test(value.countryCode) ||
      (value.routingRegionId !== null && !isPositiveDecimal(value.routingRegionId)))) throw new Error("Invalid territory catalog");
  for (const group of index(territoryCatalog, value => value.territoryId).values()) {
    if (group.some(territory => canonical(territory) !== canonical(group[0]))) throw new Error("Inconsistent territory catalog");
  }
  assertUnique(nativeClubs.map(club => club.nativeId), "NAP reference");
  assertUnique(commonClubs.map(club => club.clubId), "common ID");
  assertUnique(commonClubs.map(club => club.federalNumber), "confirmed common federal number");
  assertUnique(commonClubs.flatMap(club => club.nativeIds), "confirmed common NAP reference");

  const rows = [...inputRows].sort((a, b) => a.rowNumber - b.rowNumber).map(row => prepareRow(row, source));
  const rowsByNumber = index(rows, row => row.number);
  const nativeByNumber = index(nativeClubs, club => federalNumber(club.federalNumber, source));
  const nativeByName = index(nativeClubs, club => searchKey(club.officialName));
  const nativeByCode = index(nativeClubs, club => searchKey(club.shortName));
  const nativeById = new Map(nativeClubs.map(club => [club.nativeId, club]));
  const unnumberedByName = index(rows.filter(row => !row.number), row =>
    typeof row.input.officialName === "string" ? searchKey(row.input.officialName) : null);
  const commonByNumber = new Map(commonClubs.map(club => [club.federalNumber, club]));
  const commonByNative = new Map(commonClubs.flatMap(club => club.nativeIds.map(id => [id, club] as const)));
  const territoriesById = new Map([...source.territoryCodes.values()].map(territory => [territory.territoryId, territory]));
  const nativeStates = new Map<string, NativeOutcome>(nativeClubs.map(club => [
    club.nativeId, club.historicalOrForeign ? "historical-foreign-retained" :
      !club.numberConfirmed || !federalNumber(club.federalNumber, source) ? "review" : "absent-retained"
  ]));
  for (const group of nativeByNumber.values()) {
    if (group.length > 1) {
      for (const club of group) if (!club.historicalOrForeign) nativeStates.set(club.nativeId, "review");
    }
  }
  const decisions = new Map<number, RowDecision>();
  const proposals: Proposal[] = [];
  const hints = (row: PreparedRow): NativeClub[] => {
    const name = typeof row.input.officialName === "string" ? searchKey(row.input.officialName) : "";
    const code = typeof row.input.shortName === "string" ? searchKey(row.input.shortName) : "";
    return unique([...(row.number ? nativeByNumber.get(row.number) ?? [] : []), ...(nativeByName.get(name) ?? []), ...(nativeByCode.get(code) ?? [])]);
  };
  const record = (row: PreparedRow, outcome: RowOutcome, reasons: string[], candidates: NativeClub[] = []) => {
    decisions.set(row.input.rowNumber, { rowNumber: row.input.rowNumber, federalNumberRaw: row.input.federalNumber,
      federalNumberNormalized: row.number, outcome, reasons: unique(reasons).sort(),
      candidateNativeIds: unique(candidates.map(club => club.nativeId)).sort() });
    if (outcome === "review" || outcome === "rejected") {
      for (const candidate of candidates) {
        if (nativeStates.get(candidate.nativeId) === "absent-retained") nativeStates.set(candidate.nativeId, "review");
      }
    }
  };

  for (const row of rows.filter(row => !row.number)) record(row, "rejected", row.issues, hints(row));
  for (const [number, group] of rowsByNumber) {
    const first = group[0];
    const exact = nativeByNumber.get(number) ?? [];
    const candidates = unique(group.flatMap(hints));
    const identity = first.identity;
    const reasons: string[] = [];
    const practiceEntries = group.flatMap(row => Object.entries(row.practices));
    const duplicatePractices = unique(practiceEntries.map(([discipline]) => discipline)).length !== practiceEntries.length;
    const conflictingRows = group.some(row => !row.identity || !identity ||
      !sameIdentity(identity, row.identity) || identity.city !== row.identity.city ||
      contactFields.some(field => first.contacts[field] !== row.contacts[field]));
    if (group.some(row => row.issues.length)) reasons.push("invalid-row-in-group");
    if (identity && unnumberedByName.has(searchKey(identity.officialName))) reasons.push("unnumbered-federal-identity-candidate");
    if (group.length > 1 && (source.rowMode === "club" || duplicatePractices || conflictingRows)) reasons.push("duplicate-or-conflicting-federal-number");
    if (exact.length > 1) reasons.push("duplicate-nap-number");
    const match = exact.length === 1 ? exact[0] : undefined;
    if (match && (!match.numberConfirmed || match.historicalOrForeign || !identity ||
        searchKey(match.officialName) !== searchKey(identity.officialName) ||
        nativeTerritories.get(match.nativeTerritoryCode)?.territoryId !== identity.territoryId ||
        match.countryCode !== identity.countryCode)) reasons.push("unconfirmed-nap-identity");
    // Capacities of the current NAP reader/writer contract; R12 must qualify
    // representation before projecting any of these values.
    if (match && identity) {
      if (identity.officialName.length > 140) reasons.push("native-name-not-representable");
      if (!identity.shortName || identity.shortName.length > 40) reasons.push("native-short-name-not-representable");
      if (identity.city.length > 100) reasons.push("native-city-not-representable");
      if (first.contacts.postalCode && first.contacts.postalCode.length > 16) reasons.push("native-postal-code-not-representable");
      if (!/^[A-Z0-9][A-Z0-9-]{1,23}$/.test(number)) reasons.push("native-number-not-representable");
    }

    // A name or sigle alone is a review hint. A distinct, confirmed number is
    // evidence against a name-only merge, so colliding sigles can coexist.
    const unresolvedHints = candidates.filter(club => club !== match && !club.historicalOrForeign &&
      (!club.numberConfirmed || !federalNumber(club.federalNumber, source)));
    if (unresolvedHints.length) reasons.push("unresolved-nap-candidates");
    if (!match && identity && candidates.some(club => !club.historicalOrForeign &&
        club.numberConfirmed && federalNumber(club.federalNumber, source) !== number &&
        searchKey(club.officialName) === searchKey(identity.officialName) &&
        nativeTerritories.get(club.nativeTerritoryCode)?.territoryId === identity.territoryId)) {
      reasons.push("possible-federal-number-change");
    }
    const common = commonByNumber.get(number);
    if (common && identity && !sameIdentity(common, identity)) reasons.push("protected-common-identity-change");
    if (match && commonByNative.has(match.nativeId) && commonByNative.get(match.nativeId) !== common) reasons.push("native-reference-already-linked");
    if (match && common && common.nativeIds.length && !common.nativeIds.includes(match.nativeId)) reasons.push("different-existing-native-reference");
    if (common && common.nativeIds.some(id => !nativeById.has(id))) reasons.push("missing-native-snapshot-reference");
    if (common && common.nativeIds.some(id => {
      const native = nativeById.get(id);
      return native && (!native.numberConfirmed || federalNumber(native.federalNumber, source) !== number);
    })) reasons.push("existing-native-number-conflict");
    if (reasons.length || !identity) {
      for (const row of group) record(row, row.issues.length ? "rejected" : "review", [...row.issues, ...reasons], candidates);
      continue;
    }
    const nativeIds = unique([...(common?.nativeIds ?? []), ...(match ? [match.nativeId] : [])]).sort();
    const { contacts, retained } = contactsForImport(common?.contacts ?? match?.contacts ?? {}, first.contacts);
    const disciplines = { ...common?.disciplines };
    if (match?.napOperationalStatus !== undefined && !disciplines.NAP) {
      disciplines.NAP = { federalPractice: "unknown", operationalStatus: match.napOperationalStatus };
    }
    for (const [discipline, practice] of practiceEntries) {
      disciplines[discipline] = { federalPractice: practice, operationalStatus: disciplines[discipline]?.operationalStatus ?? "inactive" };
    }
    const desired = { ...identity, city: common?.city ?? match?.city ?? identity.city, nativeIds, contacts, disciplines };
    // Preserve the existing official spelling if the normalized identity agrees.
    if (common) {
      desired.officialName = common.officialName;
      desired.shortName = common.shortName;
    }
    const changedFields = common ? Object.keys(desired).filter(field => {
      const key = field as keyof typeof desired;
      return canonical(desired[key]) !== canonical(common[key]);
    }) : Object.keys(desired);
    const changed = changedFields.length > 0;
    proposals.push({ stagingKey: `FFESSM:${number}`, expectedClub: common ? { clubId: common.clubId, version: common.version } : null,
      routingRegionId: territoriesById.get(identity.territoryId)?.routingRegionId ?? null,
      nativeReference: match ? { sourceSystem: "NAP", sourceEntity: "clubs", sourceId: match.nativeId, fingerprint: match.fingerprint } : null,
      desired, retainedContactFields: retained, changedFields, changed });
    if (match) nativeStates.set(match.nativeId, "matched");
    record(first, common && !changed ? "unchanged" : match || common ? "certain" : "new",
      retained.length ? ["protected-contact-retained"] : [], match ? [match] : []);
    for (const row of group.slice(1)) record(row, "grouped", [], match ? [match] : []);
  }

  const rowDecisions = [...decisions.values()].sort((a, b) => a.rowNumber - b.rowNumber);
  const nativeDecisions = [...nativeStates].sort(([a], [b]) => a.localeCompare(b)).map(([nativeId, outcome]) => ({ nativeId, outcome }));
  const proposedExisting = new Map(proposals.filter(p => p.expectedClub).map(p => [p.expectedClub!.clubId, p]));
  const commonDecisions = [...commonClubs].sort((a, b) => a.clubId.localeCompare(b.clubId)).map(club => {
    const proposal = proposedExisting.get(club.clubId);
    const outcome = proposal ? (proposal.changed ? "change-proposed" : "unchanged") :
      rowsByNumber.has(club.federalNumber) ? "review-retained" : "absent-retained";
    return { clubId: club.clubId, outcome };
  });
  const proposalsByNumber = new Map(proposals.map(proposal => [proposal.desired.federalNumber, proposal]));
  // Preview of the current Socle wire shape. This local wrapper supplies
  // staging/group context absent from the per-row contract. R11 must process
  // one proposal per group; applying individual rows would duplicate clubs.
  const contractRows = rows.map(row => {
    const decision = decisions.get(row.input.rowNumber)!;
    const proposal = row.number ? proposalsByNumber.get(row.number) : undefined;
    const reason = decision.reasons.join("; ").slice(0, 255) || decision.outcome;
    const contractProposal = decision.outcome === "rejected" ? { outcome: "invalid" as const, reason } :
      !proposal ? { outcome: "review" as const, reason } :
      proposal.expectedClub ? { outcome: "matched" as const, clubId: proposal.expectedClub.clubId, expectedClubVersion: proposal.expectedClub.version, reason } :
      { outcome: "new" as const, reason };
    const identity = row.identity;
    return {
      numberGroupKey: row.number ? `FFESSM:${row.number}` : null,
      stagingKey: proposal?.stagingKey ?? null,
      localOutcome: decision.outcome,
      nativeReference: proposal?.nativeReference ?? null,
      contractRow: {
        schema: "club-import-row/v1" as const,
        sourceSystem: source.system, contentHash: source.contentHash, formatVersion: source.formatVersion,
        datasetDate: source.datasetDate, rowNumber: row.input.rowNumber, sourceKey: null,
        raw: rawEvidence(row.input),
        normalized: identity ? {
          identity: { officialName: identity.officialName, shortName: identity.shortName || null,
            countryCode: identity.countryCode, city: identity.city || null, logoRef: null },
          territoryReference: { sourceSystem: source.territorySourceSystem, sourceCode: text(row.input.territoryCode, 64, true)! },
          contacts: {
            streetAddress: row.contacts.streetAddress ?? null, postalCode: row.contacts.postalCode ?? null,
            generalEmail: row.contacts.generalEmail ?? null, phone: row.contacts.phone ?? null, website: row.contacts.website ?? null
          },
          structureStatus: identity.structureStatus, affiliationStatus: identity.affiliationStatus,
          federationCode: "FFESSM", numberRaw: row.input.federalNumber as string, numberNormalized: identity.federalNumber,
          practices: Object.entries(row.practices).map(([disciplineCode, federalPractice]) => ({ disciplineCode, federalPractice }))
        } : null,
        proposal: contractProposal
      }
    };
  });
  const report = {
    source: { system: source.system, datasetDate: source.datasetDate, contentHash: source.contentHash, formatVersion: source.formatVersion },
    federalRows: rows.length, explainedFederalRows: rowDecisions.length, validNumberGroups: rowsByNumber.size,
    repeatedFederalNumberGroups: [...rowsByNumber.values()].filter(group => group.length > 1).length,
    federalOutcomes: countBy(rowDecisions.map(row => row.outcome)),
    issueCounts: countBy(rowDecisions.flatMap(row => row.reasons)),
    nativeReferences: nativeClubs.length, explainedNativeReferences: nativeDecisions.length,
    repeatedNativeNumberGroups: [...nativeByNumber.values()].filter(group => group.length > 1).length,
    nativeOutcomes: countBy(nativeDecisions.map(row => row.outcome)),
    commonReferences: commonClubs.length, explainedCommonReferences: commonDecisions.length,
    commonOutcomes: countBy(commonDecisions.map(row => row.outcome)),
    proposedClubs: proposals.length, proposedNewCommonClubs: proposals.filter(p => !p.expectedClub).length,
    changedExistingClubs: proposals.filter(p => p.expectedClub && p.changed).length,
    changedExistingFields: countBy(proposals.filter(p => p.expectedClub).flatMap(p => p.changedFields)),
    confirmedExistingNativeReferences: proposals.filter(p => p.nativeReference).length,
    protectedContactFields: proposals.reduce((count, p) => count + p.retainedContactFields.length, 0)
  };
  return { proposals, rowDecisions, nativeDecisions, commonDecisions, contractRows, report };
}
