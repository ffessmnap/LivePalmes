"use strict";
const { visiblePerformanceSql } = require("./nap-performance-visibility-sql");
const { swimmerIdentityKey: __nativeMember0 } = require("./nap-performance-identity");
const { CURRENT_POOL_COURSES: __nativeMember1, coursePayload: __nativeMember2 } = require("./nap-performance-courses");
const { competitionSeasonYear: __nativeMember3 } = require("./nap-performance-dates");
const rules = { swimmerIdentityKey: __nativeMember0, CURRENT_POOL_COURSES: __nativeMember1, coursePayload: __nativeMember2, competitionSeasonYear: __nativeMember3 };
const duration = require("./nap-duration");
const { performanceRow } = require("./nap-performance-row");
const { MAX_RESULTS } = require("./nap-direct-calendar");
const { positiveId, text } = require("./nap-calendar-values");
const { execute } = require("./nap-query");
const MAX_HISTORY_ROWS = 100000;
const MAX_PARTICIPANTS = 1000;
const PROJECTION = "p.id,p.nageur,p.course,p.cat,p.tps,p.passage,p.relais,c.id AS competition_id,c.libelle,c.lieu,c.date,c.bassin,c.chrono,c.ld,n.nom,n.prenom,n.date AS birth_date,n.sexe";
function personFor(row) {
  const person = { id: String(row.nageur), firstName: text(row.prenom), lastName: text(row.nom), birthDate: row.birth_date, sex: text(row.sexe) };
  person.name = [person.firstName, person.lastName].filter(Boolean).join(" ");
  person.identityKey = rules.swimmerIdentityKey(person.firstName, person.lastName, person.birthDate);
  return person;
}
async function readCompetitionResults(pool, input) {
  const id = positiveId(input);
  let rows = await execute(pool, `SELECT STRAIGHT_JOIN ${PROJECTION},COALESCE(cp.abre_club,cn.abre_club) AS abre_club,COALESCE(cp.nom_club,cn.nom_club) AS nom_club FROM perfs p FORCE INDEX (livepalmes_compet_id) JOIN competitions c ON c.id=p.compet LEFT JOIN nageurs n ON n.id=p.nageur LEFT JOIN clubs cp ON cp.num_club=p.club AND CAST(cp.num_club AS CHAR)=p.club LEFT JOIN clubs cn ON cn.num_club=n.club AND CAST(cn.num_club AS CHAR)=n.club WHERE ${visiblePerformanceSql()} AND p.compet=? ORDER BY p.id LIMIT ${MAX_RESULTS + 1}`, [id]);
  if (rows.length > MAX_RESULTS) throw new RangeError("Resultats trop volumineux.");
  const relays=await execute(pool,"SELECT STRAIGHT_JOIN r.id,r.distance,r.categorie,r.nageur1,r.nageur2,r.nageur3,r.nageur4,r.tps1,r.tps2,r.tps3,r.tps4,cl.abre_club,cl.nom_club FROM perfs_relais r FORCE INDEX (livepalmes_compet_id) LEFT JOIN clubs cl ON cl.num_club=r.club AND CAST(cl.num_club AS CHAR)=r.club WHERE r.compet=? ORDER BY r.id LIMIT 1001",[id]);
  if(relays.length>1000)throw new RangeError("Resultats de relais trop volumineux.");
  const imported=await require("./nap-import-status-results").readImportStatusResults(pool,id,{withFirstRelays:true});
  const hidden=new Set([...imported.firstRelayIds,...(imported.clashIds||[])]);
  rows=rows.filter(row=>!hidden.has(Number(row.id)));
  const six=new Map((imported.six||[]).map(r=>[r.id,r]));
  if(id===5148)for(const r of relays.filter(r=>/^6X/.test(r.distance))){
    const detail=six.get(Number(r.id));
    if(!detail || [1,2,3,4].some(n=>Number(r['nageur'+n])!==detail.members[n-1]||
      duration.parseCompactTime(r['tps'+n])!==duration.parseCompactTime(detail.times[n===4?5:n-1])))
      throw new TypeError("Composition du relais de Dijon à vérifier.");
    r.memberIds=detail.members;r.cumulative=detail.times;
  }
  const relayDetails=require("./nap-public-relay-members"),members=await relayDetails.readMembers(pool,[...relays,...imported.statuses.filter(row=>row.isRelay)]);
  const participants = [...new Set(rows.filter(row => !Number(row.relais)).map(row => Number(row.nageur)).filter(value => value > 0))];
  const personal = new Map(), seasonal = new Map();
  let markersAvailable = participants.length <= MAX_PARTICIPANTS;
  if (markersAvailable && participants.length) {
    const placeholders = participants.map(() => "?").join(",");
    const counted = await execute(pool, `SELECT COUNT(*) AS count FROM (SELECT nageur FROM perfs FORCE INDEX (nageur) WHERE nageur IN (${placeholders}) LIMIT ${MAX_HISTORY_ROWS + 1}) bounded`, participants);
    markersAvailable = Number(counted[0]?.count) <= MAX_HISTORY_ROWS;
    if (markersAvailable) {
      // Keep the original all-history safety count, but transfer only courses
      // displayed in this competition. Other courses cannot affect its PB/SB.
      const courses = [...new Set(rows.map(row => String(row.course || "")))];
      const coursePlaceholders = courses.map(() => "?").join(",");
      const history = await execute(pool, `SELECT STRAIGHT_JOIN ${PROJECTION} FROM perfs p FORCE INDEX (nageur) JOIN competitions c ON c.id=p.compet JOIN nageurs n ON n.id=p.nageur WHERE ${visiblePerformanceSql()} AND p.nageur IN (${placeholders}) AND p.course IN (${coursePlaceholders}) LIMIT ${MAX_HISTORY_ROWS + 1}`, [...participants, ...courses]);
      if (history.length > MAX_HISTORY_ROWS) markersAvailable = false;
      else for (const row of history) {
        const performance = performanceRow(row, personFor(row));
        if (!performance || performance.isIntermediate) continue;
        const key = `${performance.swimmerId}|${performance.course}`, seasonKey = `${key}|${performance.seasonYear}`;
        personal.set(key, Math.min(personal.get(key) ?? Infinity, performance.timeValue));
        seasonal.set(seasonKey, Math.min(seasonal.get(seasonKey) ?? Infinity, performance.timeValue));
      }
    }
  }
  const groups = new Map();
  for (const row of rows) {
    // perfs.relais rows are individual relay legs, not the team's final result.
    if(Number(row.relais)!==0)continue;
    const person = personFor(row), normalized = performanceRow(row, person);
    if (normalized?.isIntermediate || Number(row.passage) > 0) continue;
    const relay = Number(row.relais) !== 0;
    if (!relay && Number(row.ld) !== 1 && !normalized) continue;
    const course = text(row.course), timeValue = normalized?.timeValue || duration.parseCompactTime(row.tps);
    const details = rules.CURRENT_POOL_COURSES.includes(course) ? rules.coursePayload(course) : null;
    const sex = person.sex || (/^F/.test(text(row.cat)) ? "F" : /^H/.test(text(row.cat)) ? "M" : "X");
    const groupKey = `${course}|${sex}|${relay ? "relay" : "individual"}`;
    if (!groups.has(groupKey)) groups.set(groupKey, { eventLabel: `${details?.label || course}${relay ? " · Relais" : ""}`, sexLabel: ({ F: "Femmes", M: "Hommes" })[sex] || "Mixte", performances: [] });
    const key = `${person.id}|${course}`, seasonKey = `${key}|${rules.competitionSeasonYear(row.date)}`;
    groups.get(groupKey).performances.push({ id: String(row.id), swimmer: relay ? text(row.nom_club || row.abre_club) || "Équipe non renseignée" : person.name || "Nageur non renseigné", swimmerId: relay || !person.name ? "" : person.id, isRelay: relay,
      club: text(row.abre_club || row.nom_club), category: normalized?.category || text(row.cat), categoryLabel: normalized?.categoryLabel || text(row.cat),
      time: timeValue ? duration.formatTime(timeValue) : text(row.tps), timeValue: timeValue || Infinity,
      personalBest: markersAvailable && !relay && Boolean(timeValue) && personal.get(key) === timeValue,
      seasonBest: markersAvailable && !relay && Boolean(timeValue) && seasonal.get(seasonKey) === timeValue });
  }
  for(const row of relays) {
    const course=text(row.distance),sex=/^F/.test(row.categorie)?"F":/^H/.test(row.categorie)?"M":"X",key=`${course}|${sex}|relay`,timeValue=duration.parseCompactTime(row.tps4);
    if(!groups.has(key))groups.set(key,{eventLabel:`${course} · Relais`,sexLabel:({F:"Femmes",M:"Hommes"})[sex]||"Mixte",performances:[]});
    groups.get(key).performances.push({id:`relay:${row.id}`,swimmer:text(row.nom_club||row.abre_club)||"Équipe non renseignée",swimmerId:"",isRelay:true,members:relayDetails.membersFor(row,members.profiles),club:text(row.abre_club||row.nom_club),category:text(row.categorie),categoryLabel:text(row.categorie),time:timeValue?duration.formatTime(timeValue):text(row.tps4),timeValue:timeValue||Infinity,personalBest:false,seasonBest:false});
  }
  const statuses=imported.statuses;
  for(const row of statuses) {
    const key=`${row.course}|${row.sex}|${row.isRelay?"relay":"individual"}`;
    if(!groups.has(key))groups.set(key,{eventLabel:`${row.course}${row.isRelay?" · Relais":""}`,sexLabel:({F:"Femmes",M:"Hommes"})[row.sex]||"Mixte",performances:[]});
    const {course,sex,memberIds,...performance}=row;
    groups.get(key).performances.push({...performance,...(row.isRelay?{members:relayDetails.membersFor(row,members.profiles)}:{}),timeValue:Infinity});
  }
  return { source: "nap", readAt: new Date().toISOString(), competitionId: String(id), markersAvailable,relayMembersAvailable:members.available,
    groups: [...groups.values()].map(group => ({ ...group, markersAvailable, performances: group.performances.sort((a, b) => a.timeValue - b.timeValue || a.swimmer.localeCompare(b.swimmer, "fr")).map(({ timeValue, ...performance }) => performance) })) };
}
module.exports = { MAX_HISTORY_ROWS, MAX_PARTICIPANTS, personFor, readCompetitionResults };
