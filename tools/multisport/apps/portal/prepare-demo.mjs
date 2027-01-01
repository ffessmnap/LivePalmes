import { writeFileSync } from 'node:fs';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import { ClubRecord } from '@livepalmes/contracts';
import { runFixture } from '../../../multisport-clubs/fixtures.mjs';

// R03 uses Node's crypto and filesystem-independent, deterministic fixtures.
// Materialize this exclusively synthetic snapshot before bundling the browser.
const { clubs } = runFixture();
// Compile the pure R03 simulator with its own strict compiler options. The
// portal then consumes its JS and declaration exports, leaving R03 untouched
// and retaining the stricter noUncheckedIndexedAccess setting in Vue.
const require = createRequire(import.meta.url);
execFileSync(process.execPath, [
  require.resolve('typescript/bin/tsc'),
  '--target', 'ES2022', '--module', 'ES2022', '--moduleResolution', 'Bundler',
  '--strict', '--skipLibCheck', '--declaration', '--noEmitOnError', '--rewriteRelativeImportExtensions',
  '--outDir', fileURLToPath(new URL('./src/generated-r03/', import.meta.url)),
  fileURLToPath(new URL('../../../multisport-clubs/rehearsal.ts', import.meta.url)),
], { stdio: 'inherit' });
const contactFields = ['streetAddress', 'postalCode', 'generalEmail', 'phone', 'website'];
const visibilityFields = ['publicAddress', 'publicPostalCode', 'publicEmail', 'publicPhone', 'publicWebsite'];
const records = clubs.map(club => {
  const disciplines = ['NAP', 'PSP'].map(code => ({
    disciplineCode: code,
    federalPractice: club.disciplines[code]?.federalPractice ?? 'unknown',
    operationalStatus: club.disciplines[code]?.operationalStatus ?? 'inactive',
  }));
  // Two explicit scenarios for the demo only. Federal practice and native
  // references from the R03 fixture remain untouched.
  if (club.officialName === 'Club simulé corse' || club.officialName === 'Club simulé PSP') {
    const psp = disciplines.find(item => item.disciplineCode === 'PSP');
    psp.operationalStatus = 'active';
  }
  return ClubRecord.parse({
    schema: 'club/v1',
    clubId: club.clubId,
    version: club.version,
    identity: { officialName: club.officialName, shortName: club.shortName || null,
      countryCode: club.countryCode, territoryId: club.territoryId, city: club.city || null, logoRef: null },
    contacts: Object.fromEntries(contactFields.map(field => [field, club.contacts[field]?.value ?? null])),
    visibility: Object.fromEntries(visibilityFields.map((field, index) => [field, club.contacts[contactFields[index]]?.public ?? false])),
    structureStatus: club.structureStatus,
    affiliationStatus: club.affiliationStatus,
    registrations: [{ federationCode: 'FFESSM', numberRaw: club.federalNumber, numberNormalized: club.federalNumber,
      sourceSystem: 'R03-fixtures', confirmedAt: '2027-01-01T00:00:00.000Z', evidenceRef: null }],
    sourceReferences: club.nativeIds.map(sourceId => ({ sourceSystem: 'NAP', sourceEntity: 'clubs', sourceId })),
    disciplines,
  });
});
const findClub = name => {
  const club = records.find(item => item.identity.officialName === name);
  assert(club, 'Scénario R03 absent : ' + name);
  return club;
};
const blocked = findClub('Club simulé corse');
const pspOnly = findClub('Club simulé PSP');
assert.equal(blocked.disciplines.find(item => item.disciplineCode === 'NAP')?.operationalStatus, 'active');
assert.equal(pspOnly.disciplines.find(item => item.disciplineCode === 'NAP')?.operationalStatus, 'inactive');
assert.equal(pspOnly.sourceReferences.length, 0);

writeFileSync(new URL('./src/demo-data.generated.json', import.meta.url),
  JSON.stringify({ clubs: records, blockedClubId: blocked.clubId, pspOnlyClubId: pspOnly.clubId }) + '\n');
console.log(`${records.length} clubs purement fictifs préparés à partir de R03.`);
