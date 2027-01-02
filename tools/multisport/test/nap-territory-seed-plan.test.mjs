import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { test } from 'node:test';
import { validateNapTerritoryProposal, planNapTerritorySeed } from '../apps/server/nap-territory-seed-plan.mjs';

const require = createRequire(import.meta.url);
const { CLUB_REGIONS, portalRegion } = require('../../../functions/nap-club-values.js');
const { REGIONS } = require('../../../functions/nap-competition-regions.js');
const proposal = JSON.parse(readFileSync(new URL('../reprise-territoires-nap-proposition.json', import.meta.url), 'utf8'));
const empty = () => ({ territories: [], references: [] });

function materializePlan(plan, before = empty()) {
  const territories = [...before.territories, ...plan.additions.territories.map((row, index) => ({ id: (10000n + BigInt(index)).toString(), ...row }))];
  const ids = new Map(territories.map(row => [row.code, row.id]));
  const references = [...before.references, ...plan.additions.references.map(({ territoryCode, ...row }) => ({ ...row, territoryId: ids.get(territoryCode), verifiedAt: '2027-01-02T00:00:00Z' }))];
  return { territories, references };
}

test('territory proposal matches actual native and portal NAP definitions, including Corsica', () => {
  assert(validateNapTerritoryProposal(proposal));
  assert.equal(proposal.territories.length, Object.keys(REGIONS).length);
  for (const region of proposal.territories) {
    const [portal, native] = region.references;
    assert.equal(REGIONS[portal.sourceCode], region.name);
    assert.equal(CLUB_REGIONS[native.sourceCode], region.name);
    assert.equal(portalRegion(native.sourceCode), portal.sourceCode);
  }
  const corsica = proposal.territories.find(region => region.code === 'FFESSM-R12');
  assert.deepEqual(corsica.references.map(ref => [ref.sourceSystem, ref.sourceCode]), [['NAP_PORTAL', '12'], ['NAP_NATIVE', '23']]);
  assert.equal(CLUB_REGIONS[12], 'Nouvelle Calédonie');
  assert.equal(portalRegion(12), 'nap-12');
  for (const unresolved of proposal.unresolvedNativeClubCodes) {
    assert(!proposal.territories.some(region => region.references.some(ref => ref.sourceSystem === 'NAP_NATIVE' && ref.sourceCode === unresolved.nativeCode)));
  }
  const nativeCounts = proposal.territories.reduce((acc, region) => acc + region.testObservation.napClubs, 0);
  const linkedCounts = proposal.territories.reduce((acc, region) => acc + region.testObservation.linkedClubs, 0);
  assert.equal(nativeCounts, proposal.inventory.clubsInProposedRegions);
  assert.equal(linkedCounts, proposal.inventory.linkedClubsInProposedRegions);
  assert.equal(nativeCounts + proposal.unresolvedNativeClubCodes.reduce((acc, region) => acc + region.testObservation.napClubs, 0), proposal.inventory.napClubs);
  assert.equal(linkedCounts + proposal.unresolvedNativeClubCodes.reduce((acc, region) => acc + region.testObservation.linkedClubs, 0), proposal.inventory.centralClubSourceLinks);
});

test('empty seed proposes exactly 15 territories and 30 references, using generated central IDs', () => {
  const plan = planNapTerritorySeed(proposal, empty());
  assert.equal(plan.status, 'ready');
  assert.equal(plan.additions.territories.length, 15);
  assert.equal(plan.additions.references.length, 30);
  for (const territory of plan.additions.territories) {
    assert(!Object.hasOwn(territory, 'id'));
    assert(!Object.hasOwn(territory, 'routingRegionId'));
    assert(!Object.hasOwn(territory, 'parentId'));
  }
  assert(plan.additions.references.every(reference => !Object.hasOwn(reference, 'territoryId')));
  const after = materializePlan(plan);
  assert.deepEqual(planNapTerritorySeed(proposal, after), { status: 'ready', additions: empty(), conflicts: [] });
});

test('existing identical territory can complete missing references without replacing rows', () => {
  const complete = materializePlan(planNapTerritorySeed(proposal, empty()));
  const partial = { territories: complete.territories, references: complete.references.slice(0, -1) };
  const plan = planNapTerritorySeed(proposal, partial);
  assert.equal(plan.status, 'ready');
  assert.equal(plan.additions.territories.length, 0);
  assert.equal(plan.additions.references.length, 1);
  assert.equal(plan.additions.references[0].territoryCode, 'FFESSM-R22');
});

test('existing conflicts block every planned addition and never guess a matching territory', () => {
  const complete = materializePlan(planNapTerritorySeed(proposal, empty()));
  const altered = structuredClone(complete);
  altered.territories[0].active = false;
  altered.references[1].territoryId = altered.territories[1].id;
  const conflict = planNapTerritorySeed(proposal, altered);
  assert.equal(conflict.status, 'blocked');
  assert.deepEqual(conflict.additions, empty());
  assert(conflict.conflicts.some(row => row.reason === 'existing_region_differs'));
  assert(conflict.conflicts.some(row => row.reason === 'existing_source_points_elsewhere'));
  const alias = structuredClone(complete);
  alias.references.push({ sourceSystem: 'NAP_PORTAL', sourceCode: 'Corse', territoryId: alias.territories[0].id });
  const aliasConflict = planNapTerritorySeed(proposal, alias);
  assert(aliasConflict.conflicts.some(row => row.reason === 'existing_portal_source_alias_conflict'));
  const unsafe = structuredClone(proposal);
  unsafe.territories.find(row => row.code === 'FFESSM-R12').references[1].sourceCode = '12';
  assert.throws(() => planNapTerritorySeed(unsafe, empty()), /Invalid territory reference/);
});
