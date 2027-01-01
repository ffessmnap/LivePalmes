import { searchKey, type CommonClub } from "./import-plan.ts";

type DirectoryFilter = {
  search?: string;
  territoryId?: string;
  discipline?: string;
  operationalStatus?: "inactive" | "active" | "dormant";
  structureStatus?: CommonClub["structureStatus"];
};
type DirectoryCursor = { filterKey: string; nameKey: string; clubId: string };
const PAGE_SIZE = 25;

function compare(a: { nameKey: string; clubId: string }, b: { nameKey: string; clubId: string }): number {
  if (a.nameKey !== b.nameKey) return a.nameKey < b.nameKey ? -1 : 1;
  const left = BigInt(a.clubId);
  const right = BigInt(b.clubId);
  return left < right ? -1 : left > right ? 1 : 0;
}

// Local memory model for keyset contract tests. Real filtering and indexing
// belong to the Socle R11 service with its own access checks and SQL budget.
export function createFixtureDirectory(clubs: readonly CommonClub[]) {
  const sorted = clubs.map(club => ({ club, nameKey: searchKey(club.officialName), clubId: club.clubId })).sort(compare);
  return (filter: DirectoryFilter = {}, cursor?: DirectoryCursor) => {
    const query = filter.search?.trim() ?? "";
    const key = searchKey(query);
    if (query && !key) throw new Error("Invalid search text");
    const filterKey = JSON.stringify([query, filter.territoryId ?? "", filter.discipline ?? "",
      filter.operationalStatus ?? "", filter.structureStatus ?? ""]);
    if (cursor && cursor.filterKey !== filterKey) throw new Error("Cursor does not belong to this search");
    if (filter.operationalStatus && !filter.discipline) throw new Error("Discipline required for an operational filter");
    const matching = sorted.filter(item => {
      const { club, nameKey } = item;
      const discipline = filter.discipline ? club.disciplines[filter.discipline] : undefined;
      if (filter.discipline && !discipline) return false;
      if (filter.operationalStatus && discipline?.operationalStatus !== filter.operationalStatus) return false;
      if (filter.territoryId && club.territoryId !== filter.territoryId) return false;
      if (filter.structureStatus && club.structureStatus !== filter.structureStatus) return false;
      if (cursor && compare(item, cursor) <= 0) return false;
      if (!query) return true;
      if (/^\d+$/.test(query) && club.federalNumber === query) return true;
      return nameKey.startsWith(key) || searchKey(club.shortName).startsWith(key) || searchKey(club.city).startsWith(key) ||
        (club.contacts.postalCode?.public === true && club.contacts.postalCode.value.startsWith(query));
    }).slice(0, PAGE_SIZE + 1);
    const page = matching.slice(0, PAGE_SIZE);
    const last = page.at(-1);
    return {
      clubs: page.map(({ club }) => ({
        clubId: club.clubId, officialName: club.officialName, shortName: club.shortName, federalNumber: club.federalNumber,
        territoryId: club.territoryId, city: club.city,
        disciplines: Object.entries(club.disciplines).filter(([, value]) => value.operationalStatus === "active").map(([code]) => code).sort(),
        contacts: Object.fromEntries(Object.entries(club.contacts).filter(([, contact]) => contact.public).map(([field, contact]) => [field, contact.value]))
      })),
      nextCursor: matching.length > PAGE_SIZE && last ? { filterKey, nameKey: last.nameKey, clubId: last.clubId } : null
    };
  };
}

type EngagementCheck = {
  complete: boolean;
  engagements: readonly {
    competitionId: string;
    discipline: string;
    competitionState: "future" | "in-progress" | "cancelled" | "finished";
    active: boolean;
    participantType: "swimmer" | "team" | "official";
  }[];
};

// This models D56 from an already-authorized, complete engagement snapshot.
// R11/R12 must make the check and actual state transition atomic with writers.
export function checkDeactivation(discipline: string, check: EngagementCheck) {
  if (!check.complete) return { allowed: false, reason: "engagement-check-unavailable", blockingCompetitionIds: [] };
  const blockingCompetitionIds = [...new Set(check.engagements.filter(item =>
    item.discipline === discipline && item.active &&
    (item.competitionState === "future" || item.competitionState === "in-progress")
  ).map(item => item.competitionId))].sort();
  return { allowed: blockingCompetitionIds.length === 0,
    reason: blockingCompetitionIds.length ? "active-engagements" : "no-blocking-engagement",
    blockingCompetitionIds };
}
