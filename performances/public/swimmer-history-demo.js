const club = {id: "club-demo", name: "Club des Palmes Démo"};
const linked = {id: "900000001", name: "Alice Démo", birthYear: "2001", napId: "900000001", historyId: "a".repeat(64)};
const archives = {id: "b".repeat(64), name: "Louise Archives", birthYear: "1958", napId: null, historyId: "b".repeat(64)};
const times = {id: "900000003", name: "Jules Chrono", birthYear: "2004", napId: "900000003", historyId: null};
const selected = {id: "900000004", name: "Nina Sélection", birthYear: "1999", napId: "900000004", historyId: "d".repeat(64)};
const swimmers = [linked, archives, times, selected];
export const suggestions = swimmers;
const aliases = new Map([[linked.id, ["Alice Bassin", "Bassin Alice"]]]);

const relay = {year: 2025, circuit: "FR", discipline: "Piscine", kind: "Relais", event: "4 × 100 m · Surface",
  category: "Senior", medalRank: 2, chrono: "2:51.20", club: club.id, hasRoster: 0};
const frenchTitle = {...relay, kind: "Individuel", event: "50 m · Surface", medalRank: 1, chrono: "19.42", hasRoster: 1};
const historicalMedal = {...relay, year: 1982, event: "4 × 200 m · Surface", medalRank: 3, chrono: "7:48.31", hasRoster: 1};
const internationalMedal = {year: 2025, circuit: "EDF", discipline: "Piscine", kind: "Individuel",
  event: "50 m · Surface", category: "Senior", medalRank: 3, chrono: "19.37"};
const editions = [{year: 2025, label: "Mondiaux piscine · Exemple"}, {year: 2024, label: "Europe piscine · Exemple"}];

function career(swimmer, national, international, selections, awards) {
  return {summary: {athlete: swimmer.historyId, name: swimmer.name, birthYear: swimmer.birthYear, napId: swimmer.napId,
    national, international, selections: selections.length}, awards, selections, next: null};
}

const careers = [
  career(linked, [1, 0, 0], [0, 0, 1], editions, [frenchTitle, internationalMedal]),
  career(archives, [0, 0, 1], [0, 0, 0], [], [historicalMedal]),
  career(selected, [0, 0, 0], [0, 0, 0], editions.slice(1), [])
];
const clubCareer = {summary: {...club, national: [1, 1, 1], international: [0, 0, 0], selections: 0},
  awards: [frenchTitle, relay, historicalMedal], next: null};

function normalize(text) {
  return text.toLowerCase().normalize("NFD").replace(/\p{M}/gu, "").trim();
}

export function readHistory(values) {
  if (values.q !== undefined) {
    const tokens = normalize(values.q).split(/\s+/);
    return {swimmers: swimmers.filter(swimmer => [swimmer.name, ...(aliases.get(swimmer.id) || [])].some(name =>
      tokens.every(token => normalize(name).includes(token))))};
  }
  if (values.clubs) return {clubs: [club]};
  if (values.club) return values.club === club.id ? clubCareer : null;
  if (values.nap) return careers.find(row => row.summary.napId === values.nap)?.summary || null;
  return careers.find(row => row.summary.athlete === values.athlete) || null;
}

export function readNap({id, action}) {
  if (action === "category-benchmarks") return {source: "nap", groups: []};
  const swimmer = swimmers.find(row => row.napId === id);
  if (!swimmer) return {source: "nap", swimmer: null};
  const sex = swimmer === times ? "M" : "F";
  const timeValue = swimmer === linked ? 1942 : swimmer === times ? 2085 : 2147;
  const rows = [2025, 2024].map((seasonYear, index) => ({
    id: String(index + 1), swimmerId: swimmer.id, swimmer: swimmer.name, seasonYear, source: "nap", sex,
    competitionId: String(index + 1), competition: "Championnat fictif", date: `${seasonYear}-06-01`,
    location: "Piscine Démo", pool: "50", chrono: "E", course: "50SF", courseShortLabel: "50 m Surface",
    style: "SF", length: 50, category: "S", categoryCode: sex === "F" ? "FSE" : "HSE", categoryLabel: "Senior",
    timeValue: timeValue + 15 * index, club: "CPD", clubName: club.name
  }));
  return {source: "nap", swimmer: {...swimmer, sex, club: "CPD", clubName: club.name, rows}};
}
