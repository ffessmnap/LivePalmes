import { runFixture } from "./fixtures.mjs";
import { createFixtureDirectory } from "./rehearsal.ts";

// Only generated fixtures are accepted by this entry point. The raw source and
// snapshot adapters require the R04/R11 contract and the actual source headers.
if (process.argv.length !== 2) throw new Error("This local rehearsal takes no input file or connection arguments");
const { plan, clubs, replay } = runFixture();
const page = createFixtureDirectory(clubs);
let cursor;
let pages = 0;
const ids = new Set();
let returned = 0;
do {
  const result = page({}, cursor);
  for (const club of result.clubs) ids.add(club.clubId);
  returned += result.clubs.length;
  pages++;
  cursor = result.nextCursor;
} while (cursor);

if (ids.size !== clubs.length || returned !== clubs.length || replay.report.proposedNewCommonClubs || replay.report.changedExistingClubs) {
  throw new Error("Fixture coverage or replay mismatch");
}
console.log(JSON.stringify({
  mode: "synthetic-dry-run",
  initial: plan.report,
  replay: replay.report,
  pagination: { returned, unique: ids.size, pages, pageSize: 25 }
}, null, 2));
