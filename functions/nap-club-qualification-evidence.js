"use strict";

const { nativeLevel } = require("./nap-calendar-event");
const { indexed } = require("./nap-dtn-source");
const { execute } = require("./nap-query");
const { CLUB_REGIONS } = require("./nap-club-values");
const { cleanText } = require("./nap-performance-identity");
const { parseCompactTime } = require("./nap-duration");
const { readImportStatusResults } = require("./nap-import-status-results");

// Règlement des compétitions nationales 2026/2027, p. 12.
// Native calendar ids of Meeting national 1 and Meeting national 2.
const MEETINGS_2027 = new Set([5221, 5204]);
const OVERSEAS_CLUB_COMMITTEES = new Set([9, 11, 12, 14, 18, 24]);
const MAX_PEOPLE = 800;
const MAX_EVENTS = 500;
const MAX_PARTICIPATIONS = 12000;
const placeholders = values => values.map(() => "?").join(",");

async function readIndexed(executor, sql, params, limit) {
  const plan = await execute(executor, "EXPLAIN " + sql, params);
  if (!indexed(plan) || plan.some(row => row.type === "index")) {
    throw new Error("Plan de lecture des participations à vérifier.");
  }
  const rows = await execute(executor, sql, params);
  if (rows.length > limit) throw new RangeError("Volume des participations trop important.");
  return rows;
}

function sourceKey(competition, location, date) {
  return JSON.stringify([cleanText(competition), cleanText(location), date]);
}

async function readEvents(executor, start, end) {
  const rows = await readIndexed(executor, `SELECT STRAIGHT_JOIN c.id,c.libelle,c.lieu,c.date,c.comite,c.typecnc,cp.niveau,co.canceled
    FROM competitions c FORCE INDEX (livepalmes_date_id)
    LEFT JOIN compet_parametres cp ON cp.compet=c.id
    LEFT JOIN livepalmes_competition_options co ON co.competition_id=c.id
    WHERE c.date>=? AND c.date<=? ORDER BY c.date,c.id LIMIT 501`, [start, end], MAX_EVENTS);
  const events = new Map(), bySource = new Map();
  // The six native scope labels are a small independent dictionary. An explicit
  // limit bounds even an unindexed scan and avoids a join scan per calendar row.
  const scopes = rows.length ? await execute(executor,"SELECT id,label FROM compet_type LIMIT 65") : [];
  if (scopes.length > 64) throw new RangeError("Référentiel des portées trop volumineux.");
  const scopeById = new Map(scopes.map(s => [Number(s.id),String(s.label).trim().toUpperCase()]));
  for (const row of rows) {
    const id = Number(row.id);
    if (!Number.isSafeInteger(id) || id < 1 || events.has(id)) throw new Error("Calendrier NAP ambigu.");
    const level = nativeLevel(row.niveau);
    const nativeScope = scopeById.get(Number(row.typecnc));
    const scopeLevel = {MONDE:"international", EUROPE:"international", FRANCE:"national", ZONE:"regional", REGIONAUX:"regional"}[nativeScope];
    const event = {id, level:["national","international"].includes(scopeLevel) ? scopeLevel : level || scopeLevel,
      date: row.date, canceled: Number(row.canceled) === 1, foreignCommittee:Number(row.comite) === 5,
      localLevel: Number(row.comite) === 5 ? "" : scopeLevel === "regional" || level === "regional" ? "regional" :
        ["national","international"].includes(scopeLevel) ? "" : level};
    events.set(id, event);
    // Older calculated views kept these three source fields but not the id.
    // Do not attribute a performance when two calendar events match.
    const key = sourceKey(row.libelle, row.lieu, row.date);
    bySource.set(key, bySource.has(key) ? null : event);
  }
  return {events, bySource};
}

async function readParticipation(executor, ids, calendar) {
  if (ids.length > MAX_PEOPLE) throw new RangeError("Trop de nageurs dans la sélection.");
  const evidence = new Map(ids.map(id => [id, {meetings: [], localEvents: [], overseas: null}]));
  if (!ids.length) return evidence;
  const clubs = await readIndexed(executor, `SELECT STRAIGHT_JOIN n.id,c.comite_club
    FROM nageurs n FORCE INDEX (PRIMARY) LEFT JOIN clubs c ON c.num_club=n.club AND CAST(c.num_club AS CHAR)=n.club
    WHERE n.id IN (${placeholders(ids)}) ORDER BY n.id LIMIT 801`, ids, MAX_PEOPLE);
  for (const row of clubs) {
    const person = evidence.get(String(row.id)), committee = Number(row.comite_club);
    if (!person) throw new Error("Nageur hors sélection.");
    if (Object.hasOwn(CLUB_REGIONS, committee) && ![4, 5, 19].includes(committee)) {
      person.overseas = OVERSEAS_CLUB_COMMITTEES.has(committee);
    }
  }
  const targets = [...calendar.events.values()].filter(e => !e.canceled &&
    (MEETINGS_2027.has(e.id) || ["regional", "departemental"].includes(e.localLevel)));
  if (!targets.length) return evidence;
  const targetIds = targets.map(e => e.id);
  const results = await readIndexed(executor, `SELECT DISTINCT p.nageur,p.compet
    FROM perfs p FORCE INDEX (nageur)
    LEFT JOIN livepalmes_performance_visibility lpv FORCE INDEX (PRIMARY) ON lpv.performance_id=p.id AND lpv.hidden=1
    WHERE p.nageur IN (${placeholders(ids)}) AND p.compet IN (${placeholders(targetIds)})
    AND lpv.performance_id IS NULL ORDER BY p.nageur,p.compet LIMIT 12001`,
    [...ids, ...targetIds], MAX_PARTICIPATIONS);
  const record = (person, event) => {
    if (MEETINGS_2027.has(event.id)) person.meetings.push(event);
    if (["regional", "departemental"].includes(event.localLevel)) person.localEvents.push(event);
  };
  for (const row of results) {
    const person = evidence.get(String(row.nageur)), event = calendar.events.get(Number(row.compet));
    if (!person || !event || event.canceled) throw new Error("Participation hors sélection.");
    record(person,event);
  }
  // Named membership in a completed native relay or an individual cumulative
  // time certifies actual participation, unlike a provisional entry roster.
  const relays = await readIndexed(executor, `SELECT compet,nageur1,nageur2,nageur3,nageur4,tps1,tps2,tps3,tps4
    FROM perfs_relais FORCE INDEX (livepalmes_compet_id) WHERE compet IN (${placeholders(targetIds)})
    ORDER BY compet,id LIMIT 12001`, targetIds, MAX_PARTICIPATIONS);
  for (const relay of relays) {
    const event = calendar.events.get(Number(relay.compet));
    if (!event || event.canceled) throw new Error("Relais hors sélection.");
    for (let leg = 1; leg <= 4; leg++) {
      const person = evidence.get(String(relay["nageur"+leg]));
      if (person && (parseCompactTime(relay.tps4) > 0 || parseCompactTime(relay["tps"+leg]) > 0)) record(person,event);
    }
  }
  // At most the two national meetings. A DNS/forfait never establishes presence.
  for (const event of targets.filter(e => MEETINGS_2027.has(e.id))) {
    if ([...evidence.values()].every(p => p.meetings.length)) break;
    for (const row of await readImportStatusResults(executor,event.id)) {
      const person = evidence.get(row.swimmerId);
      if (person && !row.isRelay && ["ABD","DSQ"].includes(row.status)) record(person,event);
    }
  }
  return evidence;
}

module.exports = {sourceKey, readEvents, readParticipation};
