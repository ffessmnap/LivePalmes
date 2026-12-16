"use strict";

const { COURSES } = require("./dtn-season-engine");
const { civilAt } = require("./nap-paris-time");
const { sourceKey, readEvents, readParticipation } = require("./nap-club-qualification-evidence");
const { sourceAliases } = require("./nap-dtn-source-associations");

function eligibleRows(season, view) {
  const rows = new Map(), grid = [];
  for (const profile of view.profiles) {
    const settings = season.france.find(p => p.id === profile.id);
    if (!settings || settings.enabled === false) continue;
    const eligible = new Set(profile.athletes.map(r => String(r.swimmerId)));
    for (const cell of profile.courses) {
      const {sex, course, threshold, topLimit} = cell;
      grid.push({category: profile.id, sex, course, threshold, topLimit});
      for (const q of cell.qualifiers) {
        const swimmerId = String(q.swimmerId);
        if (!/^[1-9]\d{0,9}$/.test(swimmerId) || !Number.isSafeInteger(q.timeValue) || q.timeValue <= 0 ||
            !Number.isSafeInteger(q.rank) || q.rank <= 0 || q.sex !== sex || q.course !== course) continue;
        const minimum = q.minimum === true && threshold > 0 && q.timeValue <= threshold;
        const top = q.top === true && topLimit === 8 && q.rank <= topLimit &&
          (profile.id === "C" || ["1500SF","400IS"].includes(course));
        if (!minimum && !top) continue;
        const key = swimmerId + "|" + course;
        const old = rows.get(key);
        if (old && (old.timeValue < q.timeValue || old.timeValue === q.timeValue && old.date <= q.date)) continue;
        const born = Number(String(q.birthDate).slice(0,4));
        rows.set(key, {swimmerId, name: q.swimmer || [q.firstName,q.lastName].filter(Boolean).join(" "),
          club: q.club, category: profile.id, sex, course, timeValue: q.timeValue, rank: q.rank,
          minimum, top, threshold, topLimit, competition: q.competition, date: q.date,
          guest: profile.id === "S" && born > 0 && season.year - born >= 40,
          sourceKey: sourceKey(q.competition, q.location, q.date), profileEligible: eligible.has(swimmerId)});
      }
    }
  }
  return {grid, rows: [...rows.values()]};
}

function selectedSource(event, settings) {
  if (!event || settings.competitionMode !== "selected") return false;
  const ids = [String(event.id), "legacy-nap-" + event.id, ...sourceAliases(event.id)];
  return settings.competitions.some(c => ids.includes(c.id));
}

function eligibleSource(row, season, calendar) {
  const event = calendar.bySource.get(row.sourceKey);
  const settings = season.france.find(p => p.id === row.category);
  if (!event || event.canceled || event.date < settings.startDate || event.date > settings.endDate) return false;
  // International competitions have no country field in older NAP views.
  // Use the DTN's explicit selection of qualifying sources for those events.
  if (row.category !== "C") return selectedSource(event,settings) || !event.foreignCommittee && event.level === "national";
  return !event.foreignCommittee && ["regional","departemental","national"].includes(event.level) ||
    season.france.some(p => p.enabled !== false && p.id !== "C" && selectedSource(event,p));
}

function sportingRow(row, settings, person) {
  const {sourceKey: key, profileEligible, ...publicRow} = row;
  const current = e => e.date >= settings.startDate && e.date <= settings.endDate;
  const juniorOrSenior = row.category !== "C";
  const local = person.localEvents.some(e => current(e) &&
    (e.localLevel === "regional" || !juniorOrSenior && e.localLevel === "departemental")) ? "met" : "unconfirmed";
  const meeting = !juniorOrSenior ? "notRequired" : person.overseas === true ? "exempt" :
    person.meetings.some(current) ? "met" : person.overseas === false ? "missing" : "unknown";
  const complete = profileEligible && local === "met" &&
    ["met", "exempt", "notRequired"].includes(meeting);
  const status = !juniorOrSenior && !row.minimum ? "top" : complete && (!row.guest || row.minimum) ? "qualified" :
    row.minimum && meeting === "missing" && profileEligible ? "minimum" : "pending";
  return {...publicRow, status, meeting, local};
}

async function projectClubQualifications(executor, {season, view, clubSwimmers, clubId, mode, category, sex, course}) {
  if (!["summary","club","course"].includes(mode) || mode === "course" &&
      (!["C","J","S"].includes(category) || !["F","M"].includes(sex) || !COURSES.includes(course))) {
    throw new TypeError("Sélection de qualifications invalide.");
  }
  // The participation and overseas provisions below are specific to Forbach.
  if (season.id !== "2026-2027") return {available: false};
  const roster = new Set(clubSwimmers.filter(p => String(p.clubId) === String(clubId)).map(p => String(p.swimmerId || p.id)));
  if (!roster.size) return {available: false};
  const {grid, rows} = eligibleRows(season, view);
  if (!rows.some(r => roster.has(r.swimmerId))) return {available:false};
  const today = civilAt(Date.now()).slice(0,10);
  const calendar = await readEvents(executor, "2026-09-01", today < "2027-04-18" ? today : "2027-04-18");
  const clubRows = rows.filter(r => roster.has(r.swimmerId) && eligibleSource(r,season,calendar));
  const available = clubRows.length > 0;
  if (mode === "summary" || !available) return {available};
  const selection = mode === "club" ? clubRows : rows.filter(r => r.category === category && r.sex === sex &&
    r.course === course && eligibleSource(r,season,calendar));
  const result = {available, ...(mode === "club" ? {grid} : {}), rows: []};
  if (!selection.length) return result;
  const evidence = await readParticipation(executor, [...new Set(selection.map(r => r.swimmerId))], calendar);
  result.rows = selection.map(row => sportingRow(row, season.france.find(p => p.id === row.category),
    evidence.get(row.swimmerId))).sort((a,b) => a.rank-b.rank || a.name.localeCompare(b.name,"fr"));
  return result;
}

module.exports = {projectClubQualifications};
