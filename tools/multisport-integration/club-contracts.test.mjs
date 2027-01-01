import assert from 'node:assert/strict';
import test from 'node:test';
import { ClubImportRow, NapClubProjection } from '../multisport/packages/contracts/dist/esm/index.js';
import { runFixture } from '../multisport-clubs/fixtures.mjs';

// Run after npm test in tools/multisport has built the shared contracts.
// This integration test uses synthetic data only.
const { plan, replay } = runFixture();

test('club import and replay conform to the shared contract', () => {
  const rows = [...plan.contractRows, ...replay.contractRows];
  assert.equal(rows.length, 7048);
  for (const { contractRow } of rows) {
    assert.equal(ClubImportRow.safeParse(contractRow).success, true, `Invalid import row ${contractRow.rowNumber}`);
  }
  assert.equal(replay.report.proposedNewCommonClubs, 0);
  assert.equal(replay.report.changedExistingClubs, 0);
});

test('only confirmed native club references form valid projection messages', () => {
  const proposals = plan.proposals.filter(proposal => proposal.nativeReference);
  assert.equal(proposals.length, 4);
  for (const [index, proposal] of proposals.entries()) {
    const { fingerprint, ...nativeReference } = proposal.nativeReference;
    const message = {
      schema: 'nap-club-projection/v1',
      operationId: `10000000-0000-4000-8000-00000000000${index + 1}`,
      clubId: String(9007199254740993n + BigInt(index)),
      expectedClubVersion: '1',
      nativeReference,
      lastNativeFingerprint: fingerprint,
      state: 'pending',
    };
    assert.equal(NapClubProjection.safeParse(message).success, true);
  }
});
