import { NAP_PORTAL_REGIONS, resolveNapPortalRegionCode } from './nap-access-mapping.mjs';

const sourceKey = ({ sourceSystem, sourceCode }) => `${sourceSystem}/${sourceCode}`;
const idIsValid = value => typeof value === 'string' && /^[1-9][0-9]{0,19}$/.test(value) && BigInt(value) <= 18446744073709551615n;

/** Validate the deliberately narrow, first-tranche territory proposal. */
export function validateNapTerritoryProposal(proposal) {
  const portal = Object.entries(NAP_PORTAL_REGIONS).filter(([code]) => code !== '5');
  if (proposal?.schema !== 'nap-territories-proposal/v1' || proposal.status !== 'proposal-only' || proposal.environment !== 'TEST' || !Array.isArray(proposal.territories) || proposal.territories.length !== portal.length) {
    throw new Error('Invalid TEST territory proposal');
  }
  const codes = new Set(), references = new Set();
  for (const [portalCode, name] of portal) {
    const code = `FFESSM-R${portalCode.padStart(2, '0')}`;
    const nativeCode = portalCode === '12' ? '23' : portalCode;
    const region = proposal.territories.find(item => item?.code === code);
    if (!region || codes.has(code) || region.name !== name || region.countryCode !== 'FR' || region.type !== 'region' || region.active !== true || !Array.isArray(region.references) || region.references.length !== 2) throw new Error(`Invalid region ${code}`);
    codes.add(code);
    for (const [sourceSystem, sourceCode] of [['NAP_PORTAL', portalCode], ['NAP_NATIVE', nativeCode]]) {
      const reference = region.references.find(item => item?.sourceSystem === sourceSystem && item.sourceCode === sourceCode);
      if (!reference || references.has(sourceKey(reference)) || reference.rawLabel !== name || typeof reference.evidenceRef !== 'string' || !reference.evidenceRef.trim() || reference.evidenceRef.length > 255) throw new Error(`Invalid territory reference ${sourceSystem}/${sourceCode}`);
      references.add(sourceKey(reference));
    }
  }
  return true;
}

/**
 * Produce only additions. `existing` contains a complete central snapshot of
 * territories and source IDs, camelCase fields, SQL IDs represented as strings.
 * `territoryCode` is resolved to the inserted/generated central ID by an eventual
 * transactional executor. This function performs no database reads or writes.
 */
export function planNapTerritorySeed(proposal, existing) {
  validateNapTerritoryProposal(proposal);
  if (!Array.isArray(existing?.territories) || !Array.isArray(existing?.references)) throw new Error('Complete territory snapshot required');
  const existingByCode = new Map(), existingById = new Map(), existingBySource = new Map();
  for (const row of existing.territories) {
    if (!idIsValid(row?.id) || typeof row.code !== 'string' || existingByCode.has(row.code) || existingById.has(row.id)) throw new Error('Invalid or duplicate existing territory');
    existingByCode.set(row.code, row);
    existingById.set(row.id, row);
  }
  for (const row of existing.references) {
    if (!existingById.has(row?.territoryId) || typeof row.sourceSystem !== 'string' || typeof row.sourceCode !== 'string' || existingBySource.has(sourceKey(row))) throw new Error('Invalid or duplicate existing territory reference');
    existingBySource.set(sourceKey(row), row);
  }
  const additions = { territories: [], references: [] }, conflicts = [];
  const portalMappings = existing.references.filter(row => row.sourceSystem === 'NAP_PORTAL');
  for (const region of proposal.territories) {
    const old = existingByCode.get(region.code);
    if (old) {
      if (old.name !== region.name || old.countryCode !== region.countryCode || old.type !== region.type || old.active !== region.active) conflicts.push({ code: region.code, reason: 'existing_region_differs' });
    } else {
      // IDs, timestamps, parentage and routing are deliberately omitted.
      const { code, name, countryCode, type, active } = region;
      additions.territories.push({ code, name, countryCode, type, active });
    }
    for (const reference of region.references) {
      const found = existingBySource.get(sourceKey(reference));
      if (reference.sourceSystem === 'NAP_PORTAL' && portalMappings.some(row => row.sourceCode !== reference.sourceCode && resolveNapPortalRegionCode(row.sourceCode) === reference.sourceCode)) {
        conflicts.push({ code: region.code, source: sourceKey(reference), reason: 'existing_portal_source_alias_conflict' });
      }
      if (found) {
        if (!old || old.id !== found.territoryId) conflicts.push({ code: region.code, source: sourceKey(reference), reason: 'existing_source_points_elsewhere' });
        else if (found.rawLabel !== reference.rawLabel || !found.verifiedAt) conflicts.push({ code: region.code, source: sourceKey(reference), reason: 'existing_source_not_corroborated' });
      } else {
        additions.references.push({ territoryCode: region.code, ...reference });
      }
    }
  }
  if (conflicts.length) return { status: 'blocked', additions: { territories: [], references: [] }, conflicts };
  return { status: 'ready', additions, conflicts: [] };
}
