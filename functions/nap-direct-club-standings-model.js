"use strict";

const direct = require("./nap-direct-model");
const courses = require("./nap-direct-public-courses");

const CMAS_POINTS = Object.freeze([50,46,42,39,36,33,30,27,24,22,20,18,16,14,12,10,8,7,6,5,4,3,2,1]);
const CLUB_INDIVIDUALS = ["50sf","100sf","200sf","400sf","800sf","50ap","100is","200is","50bi","100bi","200bi","400bi"];
const CLUB_RELAYS = ["6x100sbi","6x50sf","6x50sba"];
const MASTERS_INDIVIDUALS = new Map([
  ["50sf",[1510,1720,2.5]], ["50bi",[1840,2130,3]], ["200is",[7300,8100,2.2]],
  ["400sf",[17700,19300,2.5]], ["100bi",[4080,4620,3]], ["200sf",[7900,8750,2.5]],
  ["200bi",[9220,10400,3]], ["100sf",[3420,3820,2.5]]
]);
const MASTERS_RELAY = "4x100sb";
const MAX_TEAMS = 500;
const OUTCOMES = new Map([
  ["dsq","DSQ"], ["dq","DSQ"], ["disqualification","DSQ"],
  ["ab","ABD"], ["abd","ABD"], ["abandon","ABD"], ["dnf","ABD"],
  ["dns","DNS"], ["abs","DNS"], ["forfait","DNS"], ["absent","DNS"], ["frt","DNS"]
]);

function nameKey(value) {
  return String(value || "").normalize("NFD").replace(/\p{M}/gu,"").toLowerCase()
    .replace(/œ/g,"oe").replace(/æ/g,"ae").replace(/[^\p{L}\p{N}]+/gu," ").trim();
}

function sexCode(value) {
  return {f:"F",femme:"F",femmes:"F",h:"M",m:"M",homme:"M",hommes:"M",x:"X",mixte:"X"}[nameKey(value)] || "";
}

function eventCode(value) {
  return String(value || "").toLowerCase().replace(/×/g,"x").replace(/\s+/g,"")
    .replace(/(?:-mi|mixte)$/,"").replace(/^(\d+(?:x\d+)?)m(?=[a-z])/, "$1").replace(/^(\d+)bix$/, "$1bi");
}

const clubCode = value => String(value || "").trim().toUpperCase();
const eventSex = event => sexCode(event.sex);
const personSex = row => sexCode(row.sex) || ({F:"F",H:"M"}[String(row.category || "")[0]?.toUpperCase()] || "");
const validYear = value => Number.isInteger(Number(value)) && Number(value) >= 1900 && Number(value) <= 2100;
const explicitYear = row => validYear(row.birthYear) ? Number(row.birthYear) : null;
const displayName = row => String(typeof row === "string" ? row : row.name || [row.firstName,row.lastName].filter(Boolean).join(" ")).trim();
const swimmerKeys = row => new Set([nameKey(displayName(row)),
  nameKey([row.firstName,row.lastName].filter(Boolean).join(" ")),
  nameKey([row.lastName,row.firstName].filter(Boolean).join(" "))].filter(Boolean));
const sameName = (left,right) => [...left].some(key => right.has(key));
const nonFinisher = row => OUTCOMES.get(nameKey(row.result?.status)) || "";
const timeCs = row => Number.isSafeInteger(row.result?.cs) && row.result.cs > 0 ? row.result.cs : null;
const isOutside = row => String(row.participationStatus || row.participation || "").toUpperCase() === "HC";

function scoreMasters(code, sex, time, age) {
  if (!Number.isSafeInteger(time) || time <= 0 || !Number.isInteger(age)) return null;
  if (code === MASTERS_RELAY) {
    if (age < 120 || age >= 500) return null;
    const base = Math.floor(1000 * (16140 / time) ** 2.8);
    return 2 * Math.floor(base * 400 / (500 - age));
  }
  const parameters = MASTERS_INDIVIDUALS.get(code);
  if (!parameters || !["F","M"].includes(sex) || age < 30 || age >= 125) return null;
  const [male,female,exponent] = parameters;
  const base = Math.floor(1000 * ((sex === "F" ? female : male) / time) ** exponent);
  return Math.floor(base * 100 / (125 - age));
}

function slotsFor(mode) {
  if (mode === "masters") return [...MASTERS_INDIVIDUALS.keys(),MASTERS_RELAY].map(code => "X:" + code);
  return ["F","M"].flatMap(sex => [...CLUB_INDIVIDUALS,...CLUB_RELAYS].map(code => sex + ":" + code));
}

function completeEvent(event, rows, expectedHeats) {
  if (!event.publication?.series || !event.publication?.results || !expectedHeats.length) return false;
  const expected = new Set(expectedHeats);
  const completed = new Set();
  for (const row of rows) {
    const heat = Number(row.series);
    if (!expected.has(heat) || row.hasSeries === false || row.hasResult === false) return false;
    if (row.result?.status ? !nonFinisher(row) : timeCs(row) === null) return false;
    completed.add(heat);
  }
  const progress = event.progress;
  return completed.size === expected.size &&
    (!progress || (progress.seriesEntries === rows.length && progress.matchedResults === rows.length &&
      !progress.unassignedResults && progress.completeSeriesCount === expected.size));
}

function scopeEvents(mode, events, byEvent, enabledEventIds, issue) {
  const slots = slotsFor(mode);
  const eligible = new Set(slots);
  const configured = enabledEventIds ? new Set(enabledEventIds) : null;
  const bySlot = new Map(slots.map(slot => [slot,[]]));
  for (const item of events) {
    const code = eventCode(item.eventCode);
    const sex = eventSex(item);
    const slot = sex + ":" + code;
    const session = String(item.sessionKey);
    if (!eligible.has(slot) || !["1","2","3"].includes(session) || !["series","meilleure-serie"].includes(item.phase) ||
        (configured && !configured.has(item.id))) continue;
    if (mode === "masters" && /\b(?:clash|defi)\b/.test(nameKey(item.eventLabel))) continue;
    bySlot.get(slot).push({...item,eventCode:code,sex});
  }

  return slots.map(slot => {
    const events = bySlot.get(slot).sort(courses.order);
    if (events.length === 0) return null;
    const event = events[0];
    const fragments = courses.sourceEvents(events,event);
    const declared = Number(event.expectedSeries);
    if (fragments.length !== events.length) {
      issue("ambiguous-event","Plusieurs épreuves correspondent à la même course du classement.", {eventId:event.id});
      return null;
    }
    const rounds = fragments.map(fragment => {
      const expected = Number(fragment.expectedSeries);
      const schedule = (fragment.heatSchedule || []).map(heat => Number(heat.number));
      const rows = byEvent.get(fragment.id) || [];
      return {id:fragment.id, rows, schedule, expected};
    });
    let complete;
    if (fragments.length === 1) {
      const {expected,rows,schedule} = rounds[0];
      // The schedule can represent a partially imported race; expectedSeries is the whole event.
      const heats = schedule.length ? schedule : [...new Set(rows.map(row => Number(row.series)))];
      complete = expected > 0 && heats.length === expected && heats.every(heat => heat >= 1 && heat <= expected) &&
        completeEvent(event,rows,heats);
    } else {
      const heats = rounds.flatMap(round => round.schedule);
      complete = declared > 0 && new Set(heats).size === declared && heats.length === declared &&
        heats.every(heat => heat >= 1 && heat <= declared) &&
        rounds.every((round,index) => completeEvent(fragments[index],round.rows,round.schedule));
    }
    return {event, rounds, complete};
  }).filter(Boolean);
}

function normalizeTeams(mode, input, issue) {
  const teams = [];
  const byId = new Set();
  const byLabel = new Set();
  for (const raw of input) {
    const id = String(raw.id || "");
    const club = clubCode(raw.club);
    const sex = sexCode(raw.sex);
    const label = String(raw.label || "").trim();
    const labelKey = [club,sex,nameKey(label)].join("|");
    if (!id || !club || !label || (mode === "masters" ? sex !== "X" : !["F","M"].includes(sex)) ||
        byId.has(id) || byLabel.has(labelKey)) {
      issue("team-identity","Une équipe a un club, un libellé ou un identifiant manquant ou dupliqué.", {teamId:id});
      continue;
    }
    byId.add(id);
    byLabel.add(labelKey);
    const target = mode === "masters" ? 4 : 6;
    const members = Array.isArray(raw.members) ? raw.members : [];
    const reserve = raw.reserve || null;
    const invalidSize = !members.length || members.length > target || (mode === "masters" && (members.length !== 4 || reserve));
    if (invalidSize) issue("team-size","L’effectif de l’équipe est à vérifier.", {teamId:id});
    const people = [...members,...(reserve ? [reserve] : [])].map((person,index) => ({
      id:String(person.id || index+1), name:displayName(person), keys:swimmerKeys(person), nativeId:person.id == null ? "" : String(person.id),
      birthYear:explicitYear(person), sex:personSex(person) || (sex === "X" ? "" : sex),
      identity:null, reserve:index >= members.length, points:0, results:[]
    }));
    if (people.some(person => !person.name || (sex !== "X" && person.sex !== sex))) {
      issue("team-member","Un titulaire ou remplaçant a une identité ou un sexe à vérifier.", {teamId:id});
    }
    const team = {id,club,sex,label,code:clubCode(raw.code),incomplete:members.length !== target,
      members:people.filter(person => !person.reserve),reserve:people.find(person => person.reserve),
      individuals:Array.isArray(raw.individuals) ? raw.individuals : [],
      relays:Array.isArray(raw.relays) ? raw.relays : [],suffixes:new Set(),points:0,relayResults:[]};
    teams.push(team);
  }
  return teams;
}

function clubFor(rawClub, byClub) {
  const code = clubCode(rawClub);
  if (byClub.has(code)) return {club:code,suffix:""};
  const match = /^(.+)[_-](\d+)$/.exec(code);
  if (match && byClub.has(match[1])) return {club:match[1],suffix:match[2]};
  return {club:code,suffix:""};
}

function compatible(person,rowKeys,rowId,year,sex) {
  return (person.nativeId && rowId ? person.nativeId === rowId : sameName(person.keys,rowKeys)) &&
     (!person.birthYear || !year || person.birthYear === year) && (!person.sex || !sex || person.sex === sex);
}

function matchingPeople(row, event, byClub) {
  const ref = clubFor(row.club,byClub);
  const rawTeams = byClub.get(ref.club) || [];
  const sex = personSex(row) || (event.sex === "X" ? "" : event.sex);
  const keys = swimmerKeys(row);
  const year = explicitYear(row);
  const rowId = row.swimmerId == null ? "" : String(row.swimmerId);
  let matches = rawTeams.flatMap(team =>
    [...team.members,...(team.reserve ? [team.reserve] : [])].filter(person => compatible(person,keys,rowId,year,sex))
      .map(person => ({team,person})));
  if (ref.suffix && matches.length > 1) {
    const exact = matches.filter(({team}) => team.code === clubCode(row.club));
    if (exact.length) matches = exact;
  }
  return {matches,ref,sex,year};
}

function individualIsOutside(team, person, code) {
  return team.individuals.some(entry => eventCode(entry.eventCode || entry.event) === code && entry.outside === true &&
    sameName(swimmerKeys(entry),person.keys));
}

function assignIdentities(scoped, byClub, seasons, mode, issue) {
  // Resolve using all imported start-list rows before scoring: Masters relay ages come from the roster.
  const resolved = new Map();
  for (const {event,rounds} of scoped) {
    if (/^\d+x/.test(event.eventCode)) continue;
    for (const row of rounds.flatMap(round => round.rows)) {
      const {matches,ref,sex,year} = matchingPeople(row,event,byClub);
      if (matches.length !== 1) continue;
      const {team,person} = matches[0];
      resolved.set(row,{team,person});
      const code = clubCode(row.club);
      if (ref.suffix && !isOutside(row) && !person.reserve) {
        team.suffixes.add(ref.suffix);
        if (team.code && team.code !== code) {
          issue("team-code-conflict","Le code d’équipe des séries contredit la composition confirmée.", {teamId:team.id,eventId:event.id});
        }
      }
      const identity = {year:year || person.birthYear,sex:sex || person.sex,nativeId:row.swimmerId || null};
      if (!person.identity) person.identity = identity;
      else {
        const previous = person.identity;
        if ((previous.year && identity.year && previous.year !== identity.year) ||
            (previous.sex && identity.sex && previous.sex !== identity.sex) ||
            (previous.nativeId && identity.nativeId && previous.nativeId !== identity.nativeId)) {
          issue("swimmer-identity","Deux identités correspondent au même nageur dans les séries.", {teamId:team.id});
        }
        person.identity = {year:previous.year || identity.year,sex:previous.sex || identity.sex,
          nativeId:previous.nativeId || identity.nativeId};
      }
    }
  }

  if (mode === "masters") {
    for (const teams of byClub.values()) {
      for (const team of teams) {
        const sexes = team.members.map(person => person.identity?.sex || person.sex);
        if (sexes.includes("")) issue("masters-sex-missing","Vérifier le sexe de chaque titulaire Masters dans les séries.", {teamId:team.id});
        else if (sexes.filter(sex => sex === "F").length !== 2 || sexes.filter(sex => sex === "M").length !== 2) {
          issue("masters-sex-composition","Une équipe Masters doit compter deux femmes et deux hommes.", {teamId:team.id});
        }
        for (const person of team.members) {
          const year = person.identity?.year || person.birthYear;
          const age = year ? seasons - year : null;
          if (!(age >= 30 && age < 125)) {
            issue("masters-age-missing","L’âge sportif d’un titulaire Masters est manquant ou invalide.", {teamId:team.id});
          }
        }
      }
    }
  }
  for(const teams of byClub.values()) {
    const suffixes = new Map();
    const people = new Map();
    for(const team of teams) {
      for (const person of [...team.members,...(team.reserve ? [team.reserve] : [])]) {
        const year = person.identity?.year || person.birthYear;
        const sex = person.identity?.sex || person.sex;
        const id = person.identity?.nativeId || person.nativeId;
        for (const name of person.keys) {
          const claimed = people.get(name) || [];
          if (claimed.some(item => (!item.year || !year || item.year === year) && (!item.sex || !sex || item.sex === sex) &&
              (!item.id || !id || String(item.id) === String(id)))) {
            issue("duplicate-roster-member","Une même identité figure plusieurs fois dans les compositions.",{teamId:team.id});
          }
          claimed.push({year,sex,id});
          people.set(name,claimed);
        }
      }
      if(team.suffixes.size > 1) issue("team-code-conflict","Un même effectif porte plusieurs codes d’équipe dans les séries.", {teamId:team.id});
      for(const suffix of team.suffixes) {
        const key = team.sex+"|"+suffix;
        if(suffixes.has(key)) issue("team-code-conflict","Le même code des séries correspond à deux équipes.", {teamId:team.id});
        suffixes.set(key,team.id);
      }
    }
  }
  return resolved;
}

function relayMembersMatch(people, members) {
  if (people.length !== members.length || !people.length) return false;
  const remaining = [...people];
  for (const official of members) {
    const keys = swimmerKeys(official);
    const matches = remaining.filter(person => sameName(person.keys,keys));
    if (matches.length !== 1) return false;
    remaining.splice(remaining.indexOf(matches[0]),1);
  }
  return true;
}

function matchingRelay(row, event, byClub) {
  const {club,suffix} = clubFor(row.club,byClub);
  const raw = (byClub.get(club) || []).filter(team => team.sex === event.sex);
  const declarations = raw.flatMap(team => team.relays.filter(relay =>
    (relay.eventId && relay.eventId === row.eventId) || eventCode(relay.eventCode || relay.event) === event.eventCode)
    .map(relay => ({team,relay})));
  const byEntry = declarations.filter(({relay}) => relay.entryKey && relay.entryKey === row.key);
  if (byEntry.length) return byEntry;
  if (suffix) {
    const bySuffix = declarations.filter(({team}) => team.code === clubCode(row.club) || team.suffixes.has(suffix));
    if (bySuffix.length) return bySuffix;
  }
  if (row.members?.length) {
    const byPeople = declarations.filter(({team}) => relayMembersMatch(team.members,row.members));
    if (byPeople.length) return byPeople;
  }
  if (row.seed?.status === "known" && row.seed.cs != null) {
    const byTime = declarations.filter(({relay}) => {
      const seed = direct.time(relay.entryTime,true);
      return seed.status === "known" && seed.cs === Number(row.seed.cs);
    });
    if (byTime.length) return byTime;
  }
  const remaining = declarations.filter(({relay}) => !relay.entryKey || relay.entryKey === row.key);
  if (!remaining.length && raw.length === 1 && raw[0].incomplete) {
    return [{team:raw[0],relay:{members:[]}}];
  }
  return remaining;
}

function assignCourse(raced, resolved, byClub, issue) {
  const {event,rounds} = raced;
  const code = event.eventCode;
  const isRelay = /^\d+x/.test(code);
  const assigned = [];
  const seenTeams = new Set();
  for (const row of rounds.flatMap(round => round.rows)) {
    if (isOutside(row)) continue;
    let team, person, relay;
    if (isRelay) {
      const matched = matchingRelay(row,event,byClub);
      if (matched.length !== 1) {
        issue("unassigned-relay","Rattacher le relais à une seule équipe dans les compositions.", {eventId:event.id,club:clubCode(row.club)});
        continue;
      }
      ({team,relay} = matched[0]);
      if ([relay.members,row.members].some(members => members?.length && !relayMembersMatch(team.members,members))) {
        issue("relay-roster-conflict","Les relayeurs de l’épreuve ne correspondent pas aux titulaires confirmés.", {teamId:team.id,eventId:event.id});
        continue;
      }
    } else {
      const match = resolved.get(row);
      if (!match) {
        const {matches} = matchingPeople(row,event,byClub);
        issue(matches.length ? "ambiguous-swimmer" : "unassigned-swimmer",
          "Rattacher le nageur à une seule équipe dans les compositions.", {eventId:event.id,club:clubCode(row.club)});
        continue;
      }
      ({team,person} = match);
      if (individualIsOutside(team,person,code)) continue;
      if (person.reserve) {
        issue("reserve-approval-required","Un remplaçant apparaît sans mention hors concours. Vérifier la décision du délégué.", {teamId:team.id,eventId:event.id});
        continue;
      }
    }
    if (seenTeams.has(team.id)) {
      issue("duplicate-team-entry","Plusieurs performances comptent pour la même équipe sur une épreuve.", {teamId:team.id,eventId:event.id});
      continue;
    }
    seenTeams.add(team.id);
    assigned.push({row,team,person,relay,rank:null});
  }
  return assigned;
}

function scoreCourse(mode,event,assigned,seasonYear,issue) {
  const code = event.eventCode;
  const isRelay = /^\d+x/.test(code);
  const competitors = assigned.filter(item => !nonFinisher(item.row) && !(item.relay && item.team.incomplete))
    .sort((a,b) => timeCs(a.row) - timeCs(b.row));
  let previousTime = null, rank = 0;
  competitors.forEach((item,index) => {
    const currentTime = timeCs(item.row);
    if (currentTime !== previousTime) rank = index+1;
    item.rank = rank;
    previousTime = currentTime;
  });
  const resultRows = [];
  for (const {row,team,person,relay,rank} of assigned) {
    const status = nonFinisher(row) || (isRelay && team.incomplete ? "Équipe incomplète" : "");
    const time = timeCs(row);
    let points = 0;
    if (!status) {
      if (mode === "clubs") {
        points = (CMAS_POINTS[rank-1] || 0) * (isRelay ? 2 : 1);
      } else {
        const age = isRelay ? team.members.reduce((sum,member) => sum + (seasonYear - (member.identity?.year || member.birthYear)),0)
          : seasonYear - (person.identity?.year || person.birthYear);
        points = scoreMasters(code,isRelay ? "X" : person.identity?.sex || person.sex,time,age);
        if (points === null) {
          issue("masters-scoring","Le temps ou l’âge sportif nécessaire à la cotation Masters est invalide.", {teamId:team.id,eventId:event.id});
          continue;
        }
      }
    }
    const result = {eventId:row.eventId || event.id,eventCode:code,eventLabel:event.eventLabel,rank,
      time:time ? row.result.raw || "" : "",timeCs:time,status,points};
    if (isRelay) {
      const ordered = relay.members?.length ? relay.members.map(displayName) : team.members.map(member => member.name);
      result.members = ordered;
    }
    resultRows.push({team,person,result});
  }
  return resultRows;
}

function forPublicTeam(team, seasonYear, masters) {
  const member = ({id,name,points,results}) => ({id,name,points,results});
  return {id:team.id,club:team.club,sex:team.sex,label:team.label,incomplete:team.incomplete,
    points:team.points,rank:null,members:team.members.map(member),relays:team.relayResults,
    ...(team.reserve ? {reserve:member(team.reserve)} : {}),
    ...(masters ? {ageTotal:team.members.reduce((sum,person) => {
      const year = person.identity?.year || person.birthYear;
      return year ? sum + seasonYear-year : sum;
    },0)} : {})};
}

function assignRanks(rows, score, sortByLabel) {
  rows.sort((a,b) => score(b)[0]-score(a)[0] || score(b)[1]-score(a)[1] || sortByLabel(a,b));
  let previous = null;
  let rank = 0;
  rows.forEach((row,index) => {
    const value = score(row);
    if (!previous || previous[0] !== value[0] || previous[1] !== value[1]) rank = index+1;
    row.rank = rank;
    previous = value;
  });
  return rows;
}

function generalRanking(teams) {
  const clubs = new Map();
  for (const team of teams) {
    if (!clubs.has(team.club)) clubs.set(team.club,{id:team.club,club:team.club,points:0,rank:null,men:null,women:null});
    const club = clubs.get(team.club);
    const division = team.sex === "F" ? "women" : "men";
    if (!club[division] || team.points > club[division].points) club[division] = team;
  }
  for (const club of clubs.values()) club.points = (club.men?.points || 0)+(club.women?.points || 0);
  return assignRanks([...clubs.values()],club => [club.points,0],(a,b) => a.club.localeCompare(b.club,"fr"));
}

function calculate({mode, seasonYear, teams:roster=[], events=[], entries=[], enabledEventIds}) {
  if (!["clubs","masters"].includes(mode)) throw new TypeError("Type de classement inconnu.");
  if (!Array.isArray(roster) || roster.length > MAX_TEAMS || !Array.isArray(events) || events.length > direct.MAX_EVENTS ||
      !Array.isArray(entries) || entries.length > direct.MAX_MEET_ENTRIES ||
      (mode === "masters" && (!Number.isInteger(seasonYear) || seasonYear < 1901 || seasonYear > 2101))) {
    throw new TypeError("Données de classement invalides ou trop volumineuses.");
  }
  const byEvent = new Map();
  for (const item of entries) {
    if (!byEvent.has(item.eventId)) byEvent.set(item.eventId,[]);
    const rows = byEvent.get(item.eventId);
    if (rows.length >= direct.MAX_ENTRIES) throw new RangeError("Épreuve trop volumineuse pour le classement.");
    rows.push(item);
  }
  const issues = [];
  const blockedEvents = new Set();
  const seenIssues = new Set();
  let issueCount = 0;
  const issue = (code,message,detail={}) => {
    if (detail.eventId) blockedEvents.add(detail.eventId);
    const key = JSON.stringify([code,detail]);
    if (seenIssues.has(key)) return;
    seenIssues.add(key);
    issueCount++;
    if (issues.length < 100) issues.push({code,message,...detail});
  };
  if (!roster.length) issue("roster-required","Confirmer les compositions des équipes avant de publier.");
  const byClub = new Map();
  const teams = normalizeTeams(mode,roster,issue);
  for (const team of teams) {
    if (!byClub.has(team.club)) byClub.set(team.club,[]);
    byClub.get(team.club).push(team);
  }
  const scoped = scopeEvents(mode,events,byEvent,enabledEventIds,issue);
  const resolved = assignIdentities(scoped,byClub,seasonYear,mode,issue);
  let completeEvents = 0;
  for (const raced of scoped) {
    const count = issueCount;
    const assigned = assignCourse(raced,resolved,byClub,issue);
    // Missing roster assignments can change every CMAS place. Hold the entire course.
    if (!raced.complete || issueCount !== count || raced.rounds.some(round=>blockedEvents.has(round.id))) continue;
    const rows = scoreCourse(mode,raced.event,assigned,seasonYear,issue);
    if (issueCount !== count) continue;
    completeEvents++;
    for (const {team,person,result} of rows) {
      team.points += result.points;
      if (person) {
        person.points += result.points;
        person.results.push(result);
      } else team.relayResults.push(result);
    }
  }
  for (const team of teams) {
    for (const person of team.members) {
      if (person.results.length > 2) {
        issue("too-many-individuals","Un nageur est compté sur plus de deux épreuves individuelles.",{teamId:team.id});
      }
    }
  }
  const masters = mode === "masters";
  const publicTeams = teams.map(team => forPublicTeam(team,seasonYear,masters));
  const orderTeams = (a,b) => a.club.localeCompare(b.club,"fr") || a.label.localeCompare(b.label,"fr");
  const ranked = (masters ? ["X"] : ["M","F"]).flatMap(sex =>
    assignRanks(publicTeams.filter(team => team.sex === sex),team => [team.points,masters ? team.ageTotal : 0],orderTeams));
  return {mode,completeEvents,totalEvents:slotsFor(mode).length,teams:ranked,general:masters ? [] : generalRanking(ranked),issues,
    ...(issueCount > issues.length ? {additionalIssues:issueCount-issues.length} : {})};
}

module.exports = {calculate,scoreMasters,CMAS_POINTS};
