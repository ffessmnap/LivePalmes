import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { NAP_ACCESS_CAPABILITIES, NAP_PORTAL_REGIONS, buildNapAccessReferenceIndex, proposeNapAccessMapping } from '../apps/server/nap-access-mapping.mjs';

const cap = {
  general: 'admin.full', national: 'engagements.national.manage', regional: 'engagements.region.manage',
  club: 'engagements.club.manage', switch: 'engagements.club.switch', records: 'records.manage',
};
const uid = 'fixture-user';
const profile = (capabilities, fields = {}) => ({ uid, status: 'active', authState: 'active', capabilities, ...fields });
const projection = (capability, scopeType = 'national', scopeId = '', fields = {}) => ({ uid, capability, status: 'active', scopeType, scopeId, ...fields });
const club = { sourceSystem: 'NAP', sourceEntity: 'clubs', sourceId: '37', clubId: '9007199254740993', confirmed: true, napOperationalStatus: 'active', structureStatus: 'active', activeDisciplineCodes: ['NAP'] };
const territory = { sourceSystem: 'NAP_PORTAL', sourceCode: '12', territoryId: '74', confirmed: true, active: true, type: 'region' };
const refs = (fields = {}) => buildNapAccessReferenceIndex({ napDisciplineId: '2', clubMappings: [club], territoryMappings: [territory], ...fields });
const propose = (p, grants, reference = refs()) => proposeNapAccessMapping(p, grants, reference);
const decision = result => result.decisions[0];

test('legacy capability and region catalogue cannot drift silently from NAP', () => {
  const source = readFileSync(new URL('../../../functions/index.js', import.meta.url), 'utf8');
  const map = /const CLUB_REFERENCE_REGION_LABELS = \{([\s\S]*?)\};/.exec(source);
  assert(map);
  const pairs = [...map[1].matchAll(/"(\d+)":\s*"([^"]+)"/g)].map(([, key, value]) => [key, value]);
  assert.deepEqual(Object.fromEntries(pairs), NAP_PORTAL_REGIONS);
  const capabilities = /const ACCESS_CAPABILITIES = \[([\s\S]*?)\];/.exec(source);
  assert(capabilities);
  assert.deepEqual([...capabilities[1].matchAll(/"([^"]+)"/g)].map(([, key]) => key), NAP_ACCESS_CAPABILITIES);
});

test('one explicit national capability yields NAP only, never PSP, no identity in result', () => {
  const p = profile({ [cap.national]: true, [cap.general]: false }, { email: 'private@example.invalid', firstName: 'Private' });
  const result = propose(p, [projection(cap.national)]);
  assert.deepEqual(decision(result), { sourceCapability: cap.national, roleCode: 'national', decision: 'eligible', scope: { type: 'national', disciplineCode: 'NAP', disciplineId: '2' }, reasons: [] });
  assert(!JSON.stringify(result).includes(uid));
  assert(!JSON.stringify(result).includes('private@example.invalid'));
  assert(!JSON.stringify(result).includes('PSP'));
});

test('legacy general remains a review even with an explicit positive profile and projection', () => {
  const result = propose(profile({ [cap.general]: true }), [projection(cap.general)]);
  assert.equal(decision(result).decision, 'review');
  assert.deepEqual(decision(result).scope, { type: 'general' });
  assert.deepEqual(decision(result).reasons, ['general_requires_explicit_review']);
});

test('current Firebase auth and active profile are both required', () => {
  for (const p of [profile({ [cap.national]: true }, { status: 'suspended' }), profile({ [cap.national]: true }, { authState: 'disabled' }), profile({ [cap.national]: true }, { authState: 'missing' }), profile({ [cap.national]: true }, { authState: undefined })]) {
    const result = propose(p, [projection(cap.national)]);
    assert.equal(decision(result).decision, 'blocked');
    assert.equal(decision(result).scope, null);
  }
  assert.deepEqual(propose(profile({ [cap.national]: 'true' }), [projection(cap.national)]).decisions, []);
});

test('projection mismatch, absence, duplicate or active projection alone never grants access', () => {
  const p = profile({ [cap.national]: true });
  for (const [grants, reason] of [[null, 'grant_projection_unavailable'], [[], 'grant_projection_missing'], [[projection(cap.national, 'national', '', { status: 'inactive' })], 'grant_projection_inactive'], [[projection(cap.national), projection(cap.national)], 'grant_projection_duplicate'], [[projection(cap.national, 'region', '12')], 'grant_projection_scope_conflict']]) {
    const result = propose(p, grants);
    assert.equal(decision(result).decision, 'blocked');
    assert.equal(decision(result).scope, null);
    assert(result.anomalies.includes(reason));
  }
  const orphan = propose(profile({ [cap.general]: false }), [projection(cap.general)]);
  assert.deepEqual(orphan.decisions, []);
  assert(orphan.anomalies.includes('grant_projection_orphan_active'));
});

test('regional alias and exact source namespace are checked independently', () => {
  const p = profile({ [cap.regional]: true }, { regionId: 'Corse', accessScopes: { [cap.regional]: { scopeType: 'region', scopeId: '12' } } });
  const result = propose(p, [projection(cap.regional, 'region', 'Corse')]);
  assert.deepEqual(decision(result).scope, { type: 'regional', disciplineCode: 'NAP', disciplineId: '2', territoryId: '74' });
  assert.equal(decision(result).decision, 'eligible');
  const wrongNamespace = propose(p, [projection(cap.regional, 'region', 'Corse')], refs({ territoryMappings: [{ ...territory, sourceSystem: 'NAP_NATIVE' }] }));
  assert(wrongNamespace.anomalies.includes('territory_reference_missing'));
  const conflict = propose({ ...p, regionId: 'Ile de France' }, [projection(cap.regional, 'region', 'Corse')]);
  assert(conflict.anomalies.includes('profile_scope_conflict'));
  const foreign = propose(profile({ [cap.regional]: true }, { regionId: 'CMAS' }), [projection(cap.regional, 'region', '5')]);
  assert(foreign.anomalies.includes('foreign_region_not_transferable'));
  const ambiguous = propose(p, [projection(cap.regional, 'region', '12')], refs({ territoryMappings: [territory, { ...territory, sourceCode: 'Corse', territoryId: '75' }] }));
  assert(ambiguous.anomalies.includes('territory_reference_ambiguous'));
});

test('club reference keeps central BIGINT exact and signals broadened or conflicting activation', () => {
  const p = profile({ [cap.club]: true }, { clubId: '37' });
  const result = propose(p, [projection(cap.club, 'club', '37')]);
  assert.deepEqual(decision(result).scope, { type: 'club', clubId: '9007199254740993' });
  assert.equal(decision(result).decision, 'eligible');
  assert(decision(result).reasons.includes('legacy_profile_scope_fallback'));
  for (const row of [{ ...club, napOperationalStatus: 'dormant' }, { ...club, napOperationalStatus: 'inactive' }, { ...club, activeDisciplineCodes: ['NAP', 'PSP'] }]) {
    const reviewed = propose(p, [projection(cap.club, 'club', '37')], refs({ clubMappings: [row] }));
    assert.equal(decision(reviewed).decision, 'review');
    assert.equal(decision(reviewed).scope.clubId, club.clubId);
  }
  const unknown = propose(p, [projection(cap.club, 'club', '37')], refs({ clubMappings: [] }));
  assert(unknown.anomalies.includes('club_reference_missing'));
  const opaque = propose(profile({ [cap.club]: true }, { clubId: 'old-opaque' }), [projection(cap.club, 'club', 'old-opaque')]);
  assert(opaque.anomalies.includes('invalid_source_scope'));
  const conflict = propose(profile({ [cap.club]: true }, { clubId: '38', accessScopes: { [cap.club]: { scopeType: 'club', scopeId: '37' } } }), [projection(cap.club, 'club', '37')]);
  assert(conflict.anomalies.includes('profile_scope_conflict'));
});

test('cumulative native rights remain separate; switch and specialist are never expanded', () => {
  const p = profile({ [cap.national]: true, [cap.regional]: true, [cap.club]: true, [cap.switch]: true, [cap.records]: true }, { regionId: '12', clubId: '37' });
  const result = propose(p, [projection(cap.national), projection(cap.regional, 'region', '12'), projection(cap.club, 'club', '37'), projection(cap.switch), projection(cap.records)]);
  assert.deepEqual(result.decisions.filter(r => r.decision === 'eligible').map(r => r.scope.type).sort(), ['club', 'national', 'regional']);
  assert.deepEqual(result.decisions.filter(r => r.decision === 'deferred').map(r => r.sourceCapability).sort(), [cap.records, cap.switch].sort());
  assert(result.decisions.filter(r => r.decision === 'deferred').every(r => r.scope === null));
});
