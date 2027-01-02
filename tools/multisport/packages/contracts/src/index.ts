import { z } from 'zod';

const UINT64_MAX = 18446744073709551615n;
export const CentralId = z.string().refine(value => /^[1-9][0-9]{0,19}$/.test(value) && BigInt(value) <= UINT64_MAX,
  { message: 'BIGINT UNSIGNED décimal canonique positif requis', abort: true });
export const Revision = CentralId;
export const OperationId = z.string().regex(/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);
export const Sha256 = z.string().regex(/^[a-f0-9]{64}$/);
const text = (length: number) => z.string().min(1).max(length);
const nullableText = (length: number) => text(length).nullable();
export const CivilDate = z.iso.date();
export const UtcInstant = z.iso.datetime({ precision: 3 });
export const TypedEntityReference = z.discriminatedUnion('type', [
  z.strictObject({ type: z.literal('bigint'), id: CentralId }),
  z.strictObject({ type: z.literal('uuid'), id: OperationId }),
]);
export const SyncOperation = z.strictObject({
  schema: z.literal('sync-operation/v1'),
  operationId: OperationId,
  entityType: text(32),
  entityReference: TypedEntityReference,
  entityVersion: Revision,
  targetSystem: text(40),
  operationKind: text(40),
  payloadHash: Sha256,
  payload: z.json(),
  state: z.enum(['pending', 'processing', 'confirmed', 'anomaly']),
});
export const SourceReference = z.strictObject({
  sourceSystem: text(40),
  sourceEntity: text(40),
  sourceId: text(128),
});
export const TerritorySourceReference = z.strictObject({
  sourceSystem: text(40),
  sourceCode: text(64),
});
export const FederalRegistration = z.strictObject({
  federationCode: text(32),
  numberRaw: text(80),
  numberNormalized: text(80),
  sourceSystem: text(40),
  confirmedAt: UtcInstant,
  evidenceRef: nullableText(255),
});
export const StructureStatus = z.enum(['active', 'inactive', 'archived', 'unknown']);
export const AffiliationStatus = z.enum(['active', 'inactive', 'unknown']);
export const FederalPractice = z.enum(['yes', 'no', 'unknown']);
export const OperationalStatus = z.enum(['inactive', 'active', 'dormant']);
export const DisciplineCode = z.string().regex(/^[A-Z][A-Z0-9_-]{0,31}$/);
export const ClubDiscipline = z.strictObject({
  disciplineCode: DisciplineCode,
  federalPractice: FederalPractice,
  operationalStatus: OperationalStatus,
});
export const ClubIdentity = z.strictObject({
  officialName: nullableText(200),
  shortName: nullableText(64),
  countryCode: z.string().regex(/^[A-Z]{2}$/).nullable(),
  territoryId: CentralId.nullable(),
  city: nullableText(120),
  logoRef: nullableText(512),
});
export const ClubContacts = z.strictObject({
  streetAddress: nullableText(255),
  postalCode: nullableText(20),
  generalEmail: nullableText(254),
  phone: nullableText(50),
  website: nullableText(512),
});
export const ClubVisibility = z.strictObject({
  publicAddress: z.boolean(),
  publicPostalCode: z.boolean(),
  publicEmail: z.boolean(),
  publicPhone: z.boolean(),
  publicWebsite: z.boolean(),
});
export const ClubRecord = z.strictObject({
  schema: z.literal('club/v1'),
  clubId: CentralId,
  version: Revision,
  identity: ClubIdentity,
  contacts: ClubContacts,
  visibility: ClubVisibility,
  structureStatus: StructureStatus,
  affiliationStatus: AffiliationStatus,
  registrations: z.array(FederalRegistration),
  sourceReferences: z.array(SourceReference),
  disciplines: z.array(ClubDiscipline),
}).superRefine((club, ctx) => {
  const unique = (keys: string[]) => new Set(keys).size === keys.length;
  if (!unique(club.registrations.map(item => item.federationCode))
      || !unique(club.sourceReferences.map(item => JSON.stringify([item.sourceSystem, item.sourceEntity, item.sourceId])))
      || !unique(club.disciplines.map(item => item.disciplineCode))) {
    ctx.addIssue({ code: 'custom', message: 'Références et disciplines du club uniques' });
  }
});
export type ClubRecord = z.infer<typeof ClubRecord>;

// Raw staging can describe malformed cells too. Preserve exact identifier
// lexemes as strings in the adapter and reject already unsafe JSON integers.
const RawValue = z.json().refine(function isSafe(value): boolean {
  if (typeof value === 'number') return !Number.isInteger(value) || Number.isSafeInteger(value);
  if (value !== null && typeof value === 'object') return Object.values(value).every(isSafe);
  return true;
}, 'Entier JSON brut non représentable sans perte');

// A proposed number carries no assertion that the number belongs to this club.
export const ClubImportRow = z.strictObject({
  schema: z.literal('club-import-row/v1'),
  sourceSystem: text(40),
  contentHash: Sha256,
  formatVersion: text(32),
  datasetDate: CivilDate.nullable(),
  rowNumber: z.number().int().min(1).max(4294967295),
  sourceKey: nullableText(128),
  raw: z.record(z.string(), RawValue),
  normalized: z.strictObject({
    identity: ClubIdentity.omit({ territoryId: true }),
    territoryReference: TerritorySourceReference.nullable(),
    contacts: ClubContacts,
    structureStatus: StructureStatus,
    affiliationStatus: AffiliationStatus,
    federationCode: text(32).nullable(),
    numberRaw: nullableText(80),
    numberNormalized: nullableText(80),
    practices: z.array(z.strictObject({ disciplineCode: DisciplineCode, federalPractice: FederalPractice })),
  }).nullable(),
  proposal: z.discriminatedUnion('outcome', [
    z.strictObject({ outcome: z.literal('matched'), clubId: CentralId, expectedClubVersion: Revision, reason: text(255) }),
    z.strictObject({ outcome: z.literal('new'), reason: text(255) }),
    z.strictObject({ outcome: z.literal('review'), reason: text(255) }),
    z.strictObject({ outcome: z.literal('invalid'), reason: text(255) }),
  ]),
}).superRefine((row, ctx) => {
  if ((row.proposal.outcome === 'new' || row.proposal.outcome === 'matched') && row.normalized === null) {
    ctx.addIssue({ code: 'custom', message: 'Données normalisées nécessaires pour proposer un rapprochement ou une création' });
  }
  if (row.normalized?.numberNormalized && (!row.normalized.numberRaw || !row.normalized.federationCode)) {
    ctx.addIssue({ code: 'custom', message: 'Numéro normalisé accompagné du numéro lu et de son organisme' });
  }
});
export type ClubImportRow = z.infer<typeof ClubImportRow>;

// Signed INT in the current NAP fixtures; the actual native column must be
// qualified before integration. The adapter alone may convert this string.
export const NativeNapId = CentralId.refine(value => BigInt(value) <= 2147483647n,
  'Référence NAP hors plage INT signée');
export const NapSourceReference = z.strictObject({
  sourceSystem: z.literal('NAP'),
  sourceEntity: z.literal('clubs'),
  sourceId: NativeNapId,
});
export const NapClubProjection = z.strictObject({
  schema: z.literal('nap-club-projection/v1'),
  operationId: OperationId,
  clubId: CentralId,
  expectedClubVersion: Revision,
  nativeReference: NapSourceReference.nullable(),
  lastNativeFingerprint: Sha256.nullable(),
  state: z.enum(['pending', 'processing', 'confirmed', 'anomaly']),
}).superRefine((value, ctx) => {
  if ((value.lastNativeFingerprint !== null && value.nativeReference === null)
      || (value.state === 'confirmed' && (value.nativeReference === null || value.lastNativeFingerprint === null))) {
    ctx.addIssue({ code: 'custom', message: 'Identité native et empreinte confirmées ensemble' });
  }
});
export type NapClubProjection = z.infer<typeof NapClubProjection>;

export const DisciplineLifecycle = z.enum(['preparation', 'pilote', 'ouverte', 'suspendue']);
export const DisciplineIdentity = z.strictObject({
  code: DisciplineCode,
  name: text(120),
  status: DisciplineLifecycle,
});
export type DisciplineIdentity = z.infer<typeof DisciplineIdentity>;
export const DirectoryDiscipline = DisciplineIdentity.extend({
  version: Revision,
  active: z.number().int().nonnegative(),
  dormant: z.number().int().nonnegative(),
  inactive: z.number().int().nonnegative(),
});
export const DirectoryCatalog = z.strictObject({
  totalClubs: z.number().int().nonnegative(),
  disciplines: z.array(DirectoryDiscipline),
});
export type DirectoryCatalog = z.infer<typeof DirectoryCatalog>;
export const DirectoryClub = z.strictObject({
  clubId: CentralId,
  version: Revision,
  officialName: nullableText(200),
  shortName: nullableText(64),
  city: nullableText(120),
  countryCode: z.string().regex(/^[A-Z]{2}$/).nullable(),
  federalNumber: nullableText(80),
  napReferenced: z.boolean(),
  disciplines: z.array(ClubDiscipline),
});
export const DirectoryPage = z.strictObject({
  clubs: z.array(DirectoryClub).max(25),
  nextCursor: z.string().max(1024).nullable(),
});
export type DirectoryPage = z.infer<typeof DirectoryPage>;

export * from './discipline-admin.js';
export * from './club-admin.js';

export * from './access-admin.js';
export * from './access-directory.js';
export * from './access-workflows.js';
export * from './club-space.js';
export * from './club-territory.js';
export * from './people.js';
