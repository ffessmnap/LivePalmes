import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { test } from 'node:test';
import { readFileSync } from 'node:fs';
import { CentralId, NativeNapId, CivilDate, ClubRecord, ClubImportRow, NapClubProjection, TerritorySourceReference, SyncOperation } from '@livepalmes/contracts';
import { projectPublicClub } from '@livepalmes/core';
import { migrations, initialMigrations } from '../migrations/catalog.mjs';

const require = createRequire(import.meta.url);
const identity = { officialName: 'Club fictif', shortName: 'CF', countryCode: 'FR', territoryId: '4', city: 'Ville fictive', logoRef: null };
const contacts = { streetAddress: 'Adresse fictive', postalCode: '00000', generalEmail: 'fixture@example.invalid', phone: '0000', website: 'https://example.invalid' };
const club = {
  schema: 'club/v1', clubId: '9007199254740993', version: '2', identity, contacts,
  visibility: { publicAddress: false, publicPostalCode: false, publicEmail: false, publicPhone: false, publicWebsite: false },
  structureStatus: 'active', affiliationStatus: 'unknown',
  registrations: [{ federationCode: 'FFESSM', numberRaw: '01-0023', numberNormalized: '01-0023', sourceSystem: 'FIXTURE', confirmedAt: '2027-01-01T10:00:00.000Z', evidenceRef: 'evidence-private' }],
  sourceReferences: [{ sourceSystem: 'NAP', sourceEntity: 'clubs', sourceId: '587' }],
  disciplines: [
    { disciplineCode: 'NAP', federalPractice: 'yes', operationalStatus: 'dormant' },
    { disciplineCode: 'PSP', federalPractice: 'unknown', operationalStatus: 'active' },
  ],
};

test('BIGINT exact, native INT distinct, dates civiles', () => {
  for (const id of ['1','9007199254740993','18446744073709551615']) assert.equal(CentralId.parse(id), id);
  for (const id of [1, '0', '01', '-1', '18446744073709551616', '1e3', 'abc', '']) {
    assert.equal(CentralId.safeParse(id).success, false);
    assert.equal(NativeNapId.safeParse(id).success, false);
  }
  assert.equal(NativeNapId.parse('2147483647'), '2147483647');
  assert.equal(NativeNapId.safeParse(club.clubId).success, false);
  assert.equal(CivilDate.parse('2028-02-29'), '2028-02-29');
  assert.equal(CivilDate.safeParse('2027-02-29').success, false);
});

test('public et privé, numéro fédéral confirmé, indépendance de NAP et PSP', () => {
  assert.deepEqual(ClubRecord.parse(club), club);
  const publicClub = projectPublicClub(club);
  assert.equal(publicClub.clubId, club.clubId);
  assert.deepEqual(publicClub.federationNumbers, [{ federationCode: 'FFESSM', numberRaw: '01-0023' }]);
  assert(!JSON.stringify(publicClub).includes('evidence-private'));
  assert(!JSON.stringify(publicClub).includes('587'));
  for (const key of Object.keys(contacts)) assert.equal(publicClub[key], null);
  assert.equal(projectPublicClub({ ...club, visibility: { ...club.visibility, publicEmail: true } }).generalEmail, contacts.generalEmail);
  assert.deepEqual(publicClub.disciplines, [{ disciplineCode: 'NAP', operationalStatus: 'dormant' }, { disciplineCode: 'PSP', operationalStatus: 'active' }]);
  assert.equal(ClubRecord.safeParse({ ...club, disciplines: [...club.disciplines, club.disciplines[0]] }).success, false);
});

test('import incertain sans numéro confirmé ni identité commune inventée', () => {
  const { territoryId: _, ...importIdentity } = identity;
  const row = {
    schema: 'club-import-row/v1', sourceSystem: 'FIXTURE', contentHash: 'a'.repeat(64), formatVersion: 'csv-v1',
    datasetDate: null, rowNumber: 1, sourceKey: '00023',
    raw: { number: ' 01-0023 ', committee: '12', native: '9007199254740993' },
    normalized: {
      identity: importIdentity, territoryReference: { sourceSystem: 'NAP_NATIVE', sourceCode: '12' },
      contacts, structureStatus: 'unknown', affiliationStatus: 'unknown',
      federationCode: 'FFESSM', numberRaw: ' 01-0023 ', numberNormalized: '01-0023',
      practices: [{ disciplineCode: 'NAP', federalPractice: 'unknown' }],
    },
    proposal: { outcome: 'review', reason: 'Identité non confirmée' },
  };
  assert.deepEqual(ClubImportRow.parse(row), row);
  assert.equal(ClubImportRow.safeParse({ ...row, raw: { number: 23 } }).success, true);
  assert.equal(ClubImportRow.safeParse({ ...row, raw: { nested: { number: 9007199254740992 } } }).success, false);
  assert.equal(ClubImportRow.safeParse({ ...row, proposal: { outcome: 'matched', clubId: club.clubId, reason: 'fixture' } }).success, false);
  assert.equal(ClubImportRow.safeParse({ ...row, normalized: null, proposal: { outcome: 'new', reason: 'fixture' } }).success, false);
  const corse = TerritorySourceReference.parse({ sourceSystem: 'NAP_PORTAL', sourceCode: '12' });
  const nc = row.normalized.territoryReference;
  assert.notDeepEqual(corse, nc);
});

test('projection native uniquement à partir d’une référence NAP, pas du BIGINT commun', () => {
  const projection = { schema: 'nap-club-projection/v1', operationId: 'd3bc1502-3db6-4d05-ac85-12e4b8824d33',
    clubId: club.clubId, expectedClubVersion: '2',
    nativeReference: club.sourceReferences[0], lastNativeFingerprint: 'b'.repeat(64), state: 'confirmed' };
  assert.deepEqual(NapClubProjection.parse(projection), projection);
  assert.equal(NapClubProjection.safeParse({ ...projection, nativeReference: { ...projection.nativeReference, sourceId: club.clubId } }).success, false);
  assert.equal(NapClubProjection.safeParse({ ...projection, nativeReference: { ...projection.nativeReference, sourceSystem: 'OTHER' } }).success, false);
  assert.equal(NapClubProjection.safeParse({ ...projection, lastNativeFingerprint: null }).success, false);
  assert.equal(NapClubProjection.safeParse({ ...projection, state: 'pending', nativeReference: null, lastNativeFingerprint: null }).success, true);
});

test('opérations versionnées, identité polymorphe et UUID canonique', () => {
  const operation = { schema: 'sync-operation/v1', operationId: 'd3bc1502-3db6-4d05-ac85-12e4b8824d33',
    entityType: 'club', entityReference: { type: 'bigint', id: club.clubId }, entityVersion: '1',
    targetSystem: 'NAP', operationKind: 'projection', payloadHash: 'a'.repeat(64), payload: {}, state: 'pending' };
  assert.deepEqual(SyncOperation.parse(operation), operation);
  assert.equal(SyncOperation.safeParse({ ...operation, entityReference: { type: 'uuid', id: club.clubId } }).success, false);
  assert.equal(SyncOperation.safeParse({ ...operation, operationId: operation.operationId.toUpperCase() }).success, false);
});

test('mêmes exports et résultat CommonJS et ESM, famille NAP statique inchangée', () => {
  assert.equal(require('@livepalmes/contracts').CentralId.parse(club.clubId), club.clubId);
  assert.deepEqual(require('@livepalmes/core').projectPublicClub(club), projectPublicClub(club));
  const firebase = JSON.parse(readFileSync(new URL('../../../firebase.json', import.meta.url), 'utf8'));
  assert.equal(firebase.hosting.public, '.');
  assert(firebase.hosting.ignore.includes('tools/**'));
});

test('catalogue ordonné, namespacing et inverses', () => {
  assert.deepEqual(initialMigrations.map(item => item.id), ['001-r10']);
  const tables = migrations.flatMap(item => item.tables);
  assert.equal(tables.length, 40);
  assert.deepEqual(migrations.find(item=>item.id==='004-r13-discipline-admin').tables, ['ms_discipline_changes']);
  assert.deepEqual(migrations.find(item=>item.id==='005-r15-access-admin').tables, ['ms_access_audit_events']);
  assert.deepEqual(migrations.find(item=>item.id==='006-r15-access-workflows').tables, ['ms_access_cases','ms_access_case_events','ms_access_case_notifications']);
  assert.deepEqual(migrations.find(item=>item.id==='007-r16-people').tables, ['ms_people','ms_person_source_ids','ms_person_merges','ms_federal_licenses','ms_current_license_checks','ms_current_discipline_license_decisions','ms_sport_memberships_current','ms_sport_membership_history','ms_sport_role_catalog','ms_sport_functions','ms_person_review_requests','ms_person_changes']);
  assert.equal(new Set(tables).size, tables.length);
  assert(tables.every(name => name.startsWith('ms_')));
});
