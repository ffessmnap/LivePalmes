// Pure proposal for migration review. The NAP Firebase profile remains authoritative.
// This module never writes, and its result is not an authorization.
export const NAP_ACCESS_CAPABILITIES = Object.freeze([
  'admin.full', 'records.manage', 'consoles.manage', 'consoles.access',
  'competitions.import', 'dtn.view', 'dtn.manage', 'engagements.club.manage',
  'engagements.club.switch', 'engagements.region.manage', 'engagements.national.manage',
]);

// Snapshot of CLUB_REFERENCE_REGION_LABELS from functions/index.js. The test
// compares it with the NAP definition so a legacy change cannot drift silently.
export const NAP_PORTAL_REGIONS = Object.freeze({
  '5': 'CMAS', '1': 'Grand Est', '2': 'Nouvelle Aquitaine', '3': 'Ile de France',
  '6': 'Bretagne Pays de la Loire', '8': 'Centre', '9': 'Guadeloupe',
  '10': 'Pyrénées Méditerranée Occitanie', '11': 'Martinique Guyane', '12': 'Corse',
  '13': 'Hauts de France', '15': 'Normandie', '16': 'Sud', '17': 'Auvergne Rhône Alpes',
  '18': 'Réunion', '22': 'Bourgogne Franche Comté',
});
const roleByCapability = new Map([
  ['admin.full', 'general'],
  ['engagements.national.manage', 'national'],
  ['engagements.region.manage', 'regional'],
  ['engagements.club.manage', 'club'],
]);
const knownCapabilities = new Set(NAP_ACCESS_CAPABILITIES);
const own = (value, key) => Object.hasOwn(value, key);
const record = value => Boolean(value && typeof value === 'object' && !Array.isArray(value));
const text = value => typeof value === 'string' ? value.trim() :
  Number.isSafeInteger(value) ? String(value) : '';
const centralId = value => typeof value === 'string' && /^[1-9][0-9]{0,19}$/.test(value) && BigInt(value) <= 18446744073709551615n;
const nativeClubId = value => /^[1-9][0-9]{0,9}$/.test(value) && Number(value) <= 2147483647;
const normalizedLabel = value => text(value).normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-z0-9]+/gi, '').toLowerCase();
const regionByLabel = new Map(Object.entries(NAP_PORTAL_REGIONS).map(([code, label]) => [normalizedLabel(label), code]));
for (const alias of ['CLUBS ETRANGERS (CMAS)', 'AUTRE / CODE 5']) regionByLabel.set(normalizedLabel(alias), '5');
export const resolveNapPortalRegionCode = value => {
  const clean = text(value);
  return own(NAP_PORTAL_REGIONS, clean) ? clean : regionByLabel.get(normalizedLabel(clean)) || null;
};

export function buildNapAccessReferenceIndex({ napDisciplineId, clubMappings = [], territoryMappings = [] } = {}) {
  const clubs = new Map(), territories = new Map();
  const add = (index, key, row) => {
    if (!index.has(key)) index.set(key, []);
    index.get(key).push(row);
  };
  for (const row of clubMappings) {
    if (row.sourceSystem === 'NAP' && row.sourceEntity === 'clubs' && nativeClubId(text(row.sourceId))) {
      add(clubs, text(row.sourceId), row);
    }
  }
  for (const row of territoryMappings) {
    const code = row.sourceSystem === 'NAP_PORTAL' ? resolveNapPortalRegionCode(row.sourceCode) : null;
    if (code && code !== '5') add(territories, code, row);
  }
  return { napDisciplineId, clubs, territories };
}

function normalizeScope(scope, type) {
  if (!record(scope) || text(scope.scopeType) !== type || !own(scope, 'scopeId')) return null;
  const value = text(scope.scopeId);
  if (type === 'national') return (scope.scopeId === '' || scope.scopeId === null) ? '' : null;
  if (type === 'club') return nativeClubId(value) ? value : null;
  return resolveNapPortalRegionCode(value);
}

function sourceScope(profile, capability, role) {
  const scopeType = role === 'club' ? 'club' : role === 'regional' ? 'region' : 'national';
  const fallback = role === 'club' ? text(profile.clubId) : role === 'regional' ? text(profile.regionId) : '';
  const accessScopes = profile.accessScopes;
  if (accessScopes !== undefined && !record(accessScopes)) return { error: 'invalid_profile_scopes' };
  const explicit = record(accessScopes) && own(accessScopes, capability);
  const scopeId = explicit ? normalizeScope(accessScopes[capability], scopeType) :
    scopeType === 'club' ? (nativeClubId(fallback) ? fallback : null) : scopeType === 'region' ? resolveNapPortalRegionCode(fallback) : '';
  if (scopeId === null) return { error: 'invalid_source_scope' };
  if (scopeType !== 'national' && explicit && fallback) {
    const fallbackId = scopeType === 'club' ? (nativeClubId(fallback) ? fallback : null) : resolveNapPortalRegionCode(fallback);
    if (fallbackId !== scopeId) return { error: 'profile_scope_conflict' };
  }
  if (scopeType === 'region' && scopeId === '5') return { error: 'foreign_region_not_transferable' };
  return { scopeType, scopeId, notes: !explicit && scopeType !== 'national' ? ['legacy_profile_scope_fallback'] : [] };
}

export function legacyNapRegionalScope(profile) {
  if(profile?.status!=='active'||profile.capabilities?.['engagements.region.manage']!==true)return null;
  const source=sourceScope(profile,'engagements.region.manage','regional');
  return source.error?null:source.scopeId;
}

function corroborateGrant(grantsByCapability, capability, scope) {
  if (!grantsByCapability) return 'grant_projection_unavailable';
  const matches = grantsByCapability.get(capability) || [];
  if (matches.length === 0) return 'grant_projection_missing';
  if (matches.length !== 1) return 'grant_projection_duplicate';
  const [grant] = matches;
  if (grant.status !== 'active') return 'grant_projection_inactive';
  if (normalizeScope(grant, scope.scopeType) !== scope.scopeId) return 'grant_projection_scope_conflict';
  return null;
}

function resolveScope(role, source, refs) {
  if (role === 'general') return { scope: { type: 'general' }, review: ['general_requires_explicit_review'] };
  if (!centralId(refs.napDisciplineId)) return { error: 'nap_discipline_unresolved' };
  if (role === 'national') return { scope: { type: 'national', disciplineCode: 'NAP', disciplineId: refs.napDisciplineId }, review: [] };
  if (role === 'regional') {
    const matches = refs.territories.get(source.scopeId) || [];
    if (matches.length !== 1) return { error: matches.length ? 'territory_reference_ambiguous' : 'territory_reference_missing' };
    const [row] = matches;
    if (!centralId(row.territoryId) || row.confirmed !== true || row.active !== true || row.type !== 'region') return { error: 'territory_reference_unqualified' };
    return { scope: { type: 'regional', disciplineCode: 'NAP', disciplineId: refs.napDisciplineId, territoryId: row.territoryId }, review: [] };
  }
  const matches = refs.clubs.get(source.scopeId) || [];
  if (matches.length !== 1) return { error: matches.length ? 'club_reference_ambiguous' : 'club_reference_missing' };
  const [row] = matches;
  if (!centralId(row.clubId) || row.confirmed !== true) return { error: 'club_reference_unqualified' };
  const review = [];
  if (row.napOperationalStatus !== 'active' || ['inactive', 'archived'].includes(row.structureStatus)) review.push('club_operational_status_conflict');
  if (!Array.isArray(row.activeDisciplineCodes) || row.activeDisciplineCodes.some(value => value !== 'NAP')) review.push('club_scope_extends_other_active_disciplines_or_unverified');
  return { scope: { type: 'club', clubId: row.clubId }, review };
}

/**
 * `profile.uid` must come from the verified Firestore document path, never a
 * client-submitted UID. `profile.authState` is independently read from TEST Auth.
 * `observedGrants` may be null for an unavailable projection, or the user's full
 * list of projection records. `refs` is a qualified snapshot of central source
 * IDs, built once per batch. Results deliberately contain no UID/email/name.
 */
export function proposeNapAccessMapping(profile, observedGrants, refs = buildNapAccessReferenceIndex()) {
  const result = { schema: 'nap-access-proposal/v1', profileState: 'unverified', authState: 'unverified', decisions: [], anomalies: [] };
  if (!record(profile) || typeof profile.uid !== 'string' || !profile.uid.trim() || profile.uid.length > 128 || !record(profile.capabilities)) {
    result.anomalies.push('invalid_source_profile');
    return result;
  }
  result.profileState = profile.status === 'active' ? 'active' : 'not_active';
  result.authState = ['active', 'disabled', 'missing'].includes(profile.authState) ? profile.authState : 'unverified';
  const active = Object.entries(profile.capabilities).filter(([, value]) => value === true).map(([key]) => key);
  if (Object.values(profile.capabilities).some(value => typeof value !== 'boolean')) result.anomalies.push('non_boolean_capability');
  const activeKnown = NAP_ACCESS_CAPABILITIES.filter(cap => active.includes(cap));
  if (active.some(cap => !knownCapabilities.has(cap))) result.anomalies.push('unknown_explicit_capability');
  let grants = null;
  if (Array.isArray(observedGrants)) {
    grants = new Map();
    for (const grant of observedGrants) {
      if (!record(grant) || grant.uid !== profile.uid || typeof grant.capability !== 'string') {
        result.anomalies.push('grant_projection_foreign_or_invalid');
        continue;
      }
      if (!grants.has(grant.capability)) grants.set(grant.capability, []);
      grants.get(grant.capability).push(grant);
      if (grant.status === 'active' && !active.includes(grant.capability)) result.anomalies.push('grant_projection_orphan_active');
    }
  }
  if (result.profileState !== 'active' && [...(grants?.values() || [])].some(rows => rows.some(row => row.status === 'active'))) result.anomalies.push('grant_projection_active_on_disabled_profile');
  const block = (sourceCapability, roleCode, reasons) => {
    result.decisions.push({ sourceCapability, roleCode, decision: 'blocked', scope: null, reasons });
    result.anomalies.push(...reasons);
  };
  for (const sourceCapability of activeKnown) {
    const roleCode = roleByCapability.get(sourceCapability) || null;
    if (!roleCode) {
      result.decisions.push({ sourceCapability, roleCode: null, decision: 'deferred', scope: null, reasons: [sourceCapability === 'engagements.club.switch' ? 'legacy_switch_is_contextual_not_a_grant' : 'legacy_specialist_or_console_not_transferred'] });
      continue;
    }
    const blockers = [];
    if (result.profileState !== 'active') blockers.push('source_profile_inactive');
    if (result.authState !== 'active') blockers.push('firebase_auth_not_active_or_unverified');
    for (const reason of ['grant_projection_foreign_or_invalid', 'grant_projection_orphan_active', 'non_boolean_capability', 'unknown_explicit_capability']) {
      if (result.anomalies.includes(reason)) blockers.push(reason);
    }
    const source = sourceScope(profile, sourceCapability, roleCode);
    if (source.error) { block(sourceCapability, roleCode, [...blockers, source.error]); continue; }
    const grantError = corroborateGrant(grants, sourceCapability, source);
    if (grantError) blockers.push(grantError);
    const target = resolveScope(roleCode, source, refs);
    if (target.error) blockers.push(target.error);
    // Continue the read-only diagnosis even without Auth confirmation, but
    // never emit a target scope for any proposal carrying a blocker.
    if (blockers.length) { block(sourceCapability, roleCode, blockers); continue; }
    result.decisions.push({ sourceCapability, roleCode, decision: target.review.length ? 'review' : 'eligible', scope: target.scope, reasons: [...source.notes, ...target.review] });
  }
  result.anomalies = [...new Set(result.anomalies)].sort();
  return result;
}
