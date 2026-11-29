"use strict";

const { searchSwimmers } = require("./nap-public-swimmer-redirect");
const { birthYear } = require("./nap-public-privacy");
const { swimmerId } = require("./nap-swimmer-values");

const idPattern = /^[a-f0-9]{64}$/;
const resultLimit = 25;

function searchName(value) {
  return value.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase()
    .replaceAll("œ", "oe").replaceAll("æ", "ae").replace(/[^a-z0-9]+/g, " ").trim();
}

function nameVariants(value) {
  const words = searchName(value).split(" ");
  return words.flatMap((_, index) => {
    const variant = [...words.slice(index), ...words.slice(0, index)].join(" ");
    return variant ? [variant.slice(0, 190)] : [];
  });
}

async function rows(pool, sql, values = []) {
  return (await pool.execute({ sql, timeout: 3500 }, values))[0];
}

async function activeVersion(pool) {
  const [active] = await rows(pool, "SELECT version_id FROM livepalmes_history_current WHERE singleton=1");
  return active?.version_id ?? null;
}

function pageCursor(after, version) {
  if (after === null) return null;
  const cursor = /^([a-f0-9]{64})\.(\d{4})\.([a-f0-9]{64})$/.exec(String(after));
  if (!cursor) throw new TypeError("Page de palmarès invalide.");
  if (version !== cursor[1]) throw new RangeError("Le palmarès a été mis à jour. Rechargez la fiche.");
  return [Number(cursor[2]), Number(cursor[2]), cursor[3]];
}

function medalPage(version, awards) {
  const page = awards.slice(0, resultLimit);
  const last = page[page.length - 1];
  return { awards: page, next: awards.length > resultLimit ? `${version}.${last.year}.${last.id}` : null };
}

async function search(pool, input, nativeSearch = searchSwimmers) {
  if (typeof input !== "string" || input.trim().length < 2 || input.trim().length > 80)
    throw new TypeError("Recherche entre 2 et 80 caractères requise.");
  const query = input.trim().replace(/\s+/g, " ");
  const name = searchName(query);
  const [version, native] = await Promise.all([activeVersion(pool), nativeSearch(pool, query)]);
  const nativeById = new Map(native.swimmers.map(swimmer => [String(swimmer.id), {
    id: String(swimmer.id), name: swimmer.name, sex: swimmer.sex, club: swimmer.club,
    birthYear: birthYear(swimmer.birthYear || swimmer.birthDate), napId: String(swimmer.id), historyId: null
  }]));
  const history = new Map();
  let hasMore = Boolean(native.hasMore);
  if (version) {
    const matching = name.length < 2 || /^\d+$/.test(query) ? [] : await rows(pool, `
      SELECT p.id, p.name, p.birth_year, p.nap_id FROM (
        SELECT person_id FROM livepalmes_history_aliases
        WHERE version_id=? AND search_name LIKE ?
        ORDER BY search_name, person_id LIMIT 41
      ) a JOIN livepalmes_history_people p ON p.version_id=? AND p.id=a.person_id`, [version, `${name}%`, version]);
    hasMore ||= matching.length >= 41;
    const nativeIds = [...nativeById.keys()];
    const linked = nativeIds.length ? await rows(pool, `SELECT id, name, birth_year, nap_id
      FROM livepalmes_history_people FORCE INDEX (history_nap_id)
      WHERE version_id=? AND nap_id IN (${nativeIds.map(() => "?").join(", ")})`, [version, ...nativeIds]) : [];
    for (const person of [...matching, ...linked]) {
      const napId = person.nap_id ? String(person.nap_id) : null;
      const entry = nativeById.get(napId) || { id: napId || person.id, name: person.name, napId, birthYear: String(person.birth_year || "") };
      entry.historyId = person.id;
      if (!nativeById.has(napId)) history.set(person.id, entry);
    }
  }
  const matches = [...nativeById.values(), ...history.values()];
  matches.sort((a, b) => Number(nameVariants(b.name).includes(name)) - Number(nameVariants(a.name).includes(name)) ||
    a.name.localeCompare(b.name, "fr") || a.id.localeCompare(b.id, "en"));
  return { swimmers: matches.slice(0, 20), hasMore: hasMore || matches.length > 20 };
}

async function findPerson(pool, version, id, isNap) {
  if (isNap) id = swimmerId(id);
  else if (typeof id !== "string" || !idPattern.test(id)) throw new TypeError("Identifiant historique invalide.");
  if (!version) return null;
  const column = isNap ? "nap_id" : "id";
  const [person] = await rows(pool, `SELECT id, name, birth_year, nap_id FROM livepalmes_history_people
    WHERE version_id=? AND ${column}=? LIMIT 1`, [version, id]);
  return person || null;
}

async function readSummary(pool, version, person) {
  const parameters = [version, person.id];
  const [counts, [selectionCount]] = await Promise.all([
    rows(pool, `SELECT a.circuit, a.medal_rank, COUNT(*) AS total FROM (
      SELECT award_id FROM livepalmes_history_members WHERE version_id=? AND person_id=? LIMIT 4097
    ) m JOIN livepalmes_history_awards a ON a.version_id=? AND a.id=m.award_id GROUP BY a.circuit, a.medal_rank`, [...parameters, version]),
    rows(pool, `SELECT COUNT(*) AS total FROM (SELECT edition_id FROM livepalmes_history_selections
      WHERE version_id=? AND person_id=? LIMIT 513) s`, parameters)
  ]);
  const selections = Number(selectionCount.total);
  if (selections > 512 || counts.reduce((sum, count) => sum + Number(count.total), 0) > 4096)
    throw new RangeError("Palmarès trop volumineux pour cette consultation.");
  const national = [0, 0, 0];
  const international = [0, 0, 0];
  for (const count of counts) (count.circuit === "FR" ? national : international)[count.medal_rank - 1] = Number(count.total);
  return { athlete: person.id, name: person.name, birthYear: person.birth_year, napId: person.nap_id, national, international, selections };
}

async function summaryByNapId(pool, id) {
  const version = await activeVersion(pool);
  const person = await findPerson(pool, version, id, true);
  return person ? readSummary(pool, version, person) : null;
}

async function career(pool, id, after = null) {
  const version = await activeVersion(pool);
  const cursor = pageCursor(after, version);
  const person = await findPerson(pool, version, id, false);
  if (!person) return null;
  const parameters = [version, person.id];
  const range = cursor ? " AND (year<? OR (year=? AND award_id<?))" : "";
  if (cursor) parameters.push(...cursor);
  const [summary, awards, selections] = await Promise.all([
    readSummary(pool, version, person),
    rows(pool, `SELECT a.id, a.year, a.circuit, a.discipline, a.kind, a.event, a.category,
      a.medal_rank AS medalRank, a.chrono, a.club, a.entrant, s.url, a.source_page AS sourcePage
      FROM (SELECT year, award_id FROM livepalmes_history_members WHERE version_id=? AND person_id=?${range}
        ORDER BY year DESC, award_id DESC LIMIT ${resultLimit + 1}) m
      JOIN livepalmes_history_awards a ON a.version_id=? AND a.id=m.award_id
      LEFT JOIN livepalmes_history_sources s ON s.version_id=a.version_id AND s.id=a.source_id
      ORDER BY m.year DESC, m.award_id DESC`, [...parameters, version]),
    cursor ? [] : rows(pool, `SELECT year, label FROM livepalmes_history_selections
      WHERE version_id=? AND person_id=? ORDER BY year DESC, edition_id DESC LIMIT 512`, [version, person.id])
  ]);
  return { summary, ...medalPage(version, awards), selections };
}

async function clubs(pool) {
  const version = await activeVersion(pool);
  const directory = version ? await rows(pool, `SELECT id, name FROM livepalmes_history_clubs
    WHERE version_id=? ORDER BY name, id LIMIT 1001`, [version]) : [];
  if (directory.length > 1000) throw new RangeError("Annuaire des clubs à paginer.");
  return { clubs: directory };
}

async function clubCareer(pool, id, after = null) {
  if (typeof id !== "string" || !id.trim() || id.length > 120) throw new TypeError("Club historique invalide.");
  const version = await activeVersion(pool);
  const cursor = pageCursor(after, version);
  if (!version) return null;
  const [club] = await rows(pool, "SELECT id, name FROM livepalmes_history_clubs WHERE version_id=? AND id=? LIMIT 1", [version, id]);
  if (!club) return null;
  const range = cursor ? " AND (year<? OR (year=? AND id<?))" : "";
  const [counts, awards] = await Promise.all([
    cursor ? [] : rows(pool, `SELECT medal_rank, COUNT(*) AS total FROM (
      SELECT medal_rank FROM livepalmes_history_awards WHERE version_id=? AND club=? AND circuit='FR' LIMIT 4097
    ) club_medals GROUP BY medal_rank`, [version, club.id]),
    rows(pool, `SELECT a.id, a.year, a.circuit, a.discipline, a.kind, a.event, a.category, a.medal_rank AS medalRank,
      a.chrono, a.entrant, s.url, a.source_page AS sourcePage,
      EXISTS (SELECT 1 FROM livepalmes_history_members m WHERE m.version_id=a.version_id AND m.award_id=a.id) AS hasRoster
      FROM (SELECT * FROM livepalmes_history_awards WHERE version_id=? AND club=? AND circuit='FR'${range}
        ORDER BY year DESC, id DESC LIMIT ${resultLimit + 1}) a
      LEFT JOIN livepalmes_history_sources s ON s.version_id=a.version_id AND s.id=a.source_id
      ORDER BY a.year DESC, a.id DESC`, [version, club.id, ...(cursor || [])])
  ]);
  if (counts.reduce((sum, count) => sum + Number(count.total), 0) > 4096)
    throw new RangeError("Palmarès du club trop volumineux pour cette consultation.");
  const national = [0, 0, 0];
  for (const count of counts) national[count.medal_rank - 1] = Number(count.total);
  const page = awards.map(award => ({...award, hasRoster: Number(award.hasRoster) > 0}));
  return { summary: { ...club, national, international: [0, 0, 0], selections: 0 }, ...medalPage(version, page) };
}

async function years(pool) {
  const version = await activeVersion(pool);
  if (!version) return {years: []};
  const data = await rows(pool, `SELECT year, MAX(coverage LIKE '%partiel%') AS partial
    FROM (SELECT year, coverage FROM livepalmes_history_sources WHERE version_id=? LIMIT 1501) s
    GROUP BY year ORDER BY year DESC`, [version]);
  return {years: data.map(row => ({year: row.year, partial: Number(row.partial) > 0}))};
}

async function podiums(pool, input) {
  const year = Number(input.year);
  const circuit = input.circuit || "FR";
  if (!Number.isInteger(year) || year < 1900 || year > 2199 || !["FR", "EDF"].includes(circuit))
    throw new TypeError("Édition historique invalide.");
  const version = await activeVersion(pool);
  const after = input.after ?? null;
  const cursor = pageCursor(after, version);
  const discipline = input.discipline;
  if (!["Piscine", "Eau libre"].includes(discipline) || cursor && cursor[0] !== year)
    throw new TypeError("Filtre de podium invalide.");
  if (!version) return {awards: [], next: null};
  const where = cursor ? " AND id<?" : "";
  const page = await rows(pool, `SELECT a.id, a.year, a.circuit, a.discipline, a.kind, a.event, a.category, a.sex,
    a.medal_rank AS medalRank, a.chrono, a.club, a.entrant, c.name AS clubName, s.url, a.source_page AS sourcePage
    FROM (SELECT * FROM livepalmes_history_awards WHERE version_id=? AND circuit=? AND year=? AND discipline=?${where}
      ORDER BY id DESC LIMIT ${resultLimit + 1}) a
    LEFT JOIN livepalmes_history_clubs c ON c.version_id=a.version_id AND c.id=a.club
    LEFT JOIN livepalmes_history_sources s ON s.version_id=a.version_id AND s.id=a.source_id
    ORDER BY a.id DESC`, [version, circuit, year, discipline, ...(cursor ? [cursor[2]] : [])]);
  const result = medalPage(version, page);
  if (!result.awards.length) return result;
  const ids = result.awards.map(row => row.id);
  const members = await rows(pool, `SELECT m.award_id, p.id, p.name FROM livepalmes_history_members m
    JOIN livepalmes_history_people p ON p.version_id=m.version_id AND p.id=m.person_id
    WHERE m.version_id=? AND m.award_id IN (${ids.map(() => "?").join(",")}) ORDER BY m.award_id, m.member_order LIMIT 6375`, [version, ...ids]);
  const byAward = new Map(result.awards.map(award => [award.id, []]));
  for (const member of members) byAward.get(member.award_id).push({id: member.id, name: member.name});
  return {...result, awards: result.awards.map(award => ({...award, people: byAward.get(award.id)}))};
}

async function readPublic(pool, input) {
  const keys = ["q", "nap", "athlete", "club", "clubs", "years", "year"].filter(key => Object.hasOwn(input, key));
  if (keys.length !== 1) throw new TypeError("Consultation du palmarès invalide.");
  const [key] = keys;
  if (key === "q") return search(pool, input.q);
  if (key === "nap") return summaryByNapId(pool, input.nap);
  if (key === "athlete") return career(pool, input.athlete, input.after ?? null);
  if (key === "club") return clubCareer(pool, input.club, input.after ?? null);
  if (key === "clubs") return clubs(pool);
  if (key === "years") return years(pool);
  return podiums(pool, input);
}

async function readArchive(pool, part) {
  if (!["core", "frise"].includes(part)) throw new TypeError("Partie de l’archive invalide.");
  const [archive] = await rows(pool, `SELECT v.body FROM livepalmes_history_current c
    JOIN livepalmes_history_view v ON v.version_id=c.version_id AND v.part=? WHERE c.singleton=1 LIMIT 1`, [part]);
  return archive?.body || null;
}

module.exports = { nameVariants, search, summaryByNapId, career, clubs, clubCareer, readPublic, readArchive };
