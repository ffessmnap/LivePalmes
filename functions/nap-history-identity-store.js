"use strict";

const {gunzipSync, gzipSync} = require("node:zlib");
const {prepare, withVersionLock} = require("./nap-history-import");
const {nameVariants} = require("./nap-history-reader");
const {birthYear} = require("./nap-public-privacy");
const {searchSwimmers} = require("./nap-public-swimmer-redirect");
const {createHistoryIdentityPublication} = require("./nap-history-identity-publication");
const {buildHistoryIdentityProjection} = require("./nap-history-identity-projection");

const digest = /^[a-f0-9]{64}$/;
const maxBytes = 8_000_000;
const lotDdl = `CREATE TABLE livepalmes_history_identity_lots (
  version_id CHAR(64) CHARACTER SET ascii COLLATE ascii_bin PRIMARY KEY,
  digest CHAR(64) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  body MEDIUMBLOB NOT NULL,
  FOREIGN KEY (version_id) REFERENCES livepalmes_history_versions (id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`;

const limits = {people:5000, aliases:60000, sources:5000, clubs:2000, awards:20000, members:50000, selections:20000};

async function query(pool, sql, values = []) {
  return (await pool.execute({sql,timeout:7000},values))[0];
}

async function activeVersion(pool, expected) {
  const [head] = await query(pool,"SELECT version_id FROM livepalmes_history_current WHERE singleton=1");
  if (!head?.version_id || (expected && expected !== head.version_id))
    throw new RangeError("Le palmarès a changé. Recharge les fiches.");
  return head.version_id;
}

function packLot(lot) {
  const raw = JSON.stringify(lot);
  if (Buffer.byteLength(raw) > maxBytes || lot.people.length > limits.people ||
      lot.awards.length > limits.awards || lot.selections.length > limits.selections ||
      lot.awards.reduce((sum,row)=>sum+row.people.length,0)>limits.members ||
      lot.sources.length > limits.sources || lot.clubs.length > limits.clubs)
    throw new RangeError("Le lot historique dépasse les limites de publication.");
  return gzipSync(raw);
}

async function writeSnapshot(connection, version, lot) {
  const prepared = prepare(lot);
  const [previous] = await query(connection,`SELECT digest FROM livepalmes_history_identity_lots
    WHERE version_id=? LIMIT 1`, [version]);
  if (previous) {
    if (previous.digest !== prepared.id) throw new RangeError("Une autre copie privée existe pour ce lot.");
    return;
  }
  await query(connection,`INSERT INTO livepalmes_history_identity_lots (version_id,digest,body)
    VALUES (?,?,?)`, [version,prepared.id,packLot(lot)]);
}

function readBody(buffer) {
  return JSON.parse(gunzipSync(buffer,{maxOutputLength:maxBytes}));
}

const sqlColumns = {
  people:"id,name,birth_year AS birthYear,nap_id AS napId",
  aliases:"person_id AS person,search_name AS name",
  sources:"id,year,title,url,coverage",
  clubs:"id,name",
  awards:`id,year,circuit,discipline,kind,event,category,sex,medal_rank AS rank,chrono AS time,club,
    entrant AS label,source_id AS source,source_page AS page`,
  members:"person_id AS person,award_id AS award,member_order AS position",
  selections:"person_id AS person,edition_id AS edition,year,label"
};

async function versionRows(pool, version, table) {
  const maximum = limits[table];
  const rows = await query(pool,`SELECT ${sqlColumns[table]} FROM livepalmes_history_${table}
    WHERE version_id=? LIMIT ${maximum+1}`,[version]);
  if (rows.length > maximum) throw new RangeError("Le lot historique dépasse les limites d’initialisation.");
  return rows;
}

function associate(people, aliases, awards, members) {
  const aliasesByPerson = new Map(people.map(person=>[person.id,[]]));
  for (const row of aliases) aliasesByPerson.get(row.person)?.push(row.name);
  const membersByAward = new Map(awards.map(award=>[award.id,[]]));
  for (const row of members) membersByAward.get(row.award)?.push(row);
  return {
    people:people.map(person=>({...person,aliases:aliasesByPerson.get(person.id).sort()})),
    awards:awards.map(award=>({...award,people:membersByAward.get(award.id).sort((a,b)=>a.position-b.position).map(row=>row.person)}))
  };
}

async function seedActiveIdentityLot(pool, version) {
  if (!digest.test(version || "")) throw new TypeError("Version historique à initialiser invalide.");
  await activeVersion(pool,version);
  const tables = Object.keys(sqlColumns);
  const values = {};
  for (const table of tables) values[table] = await versionRows(pool,version,table);
  const {people,awards} = associate(values.people,values.aliases,values.awards,values.members);
  const lot = {format:1,people,awards,clubs:values.clubs,sources:values.sources,selections:values.selections};
  const saved = await withVersionLock(pool,version,version,()=>{},connection=>writeSnapshot(connection,version,lot));
  return {...saved,people:people.length,awards:awards.length,selections:values.selections.length};
}

async function searchCandidates(pool,type,input) {
  if (type === "chronos") {
    const [version,native] = await Promise.all([activeVersion(pool),searchSwimmers(pool,input)]);
    return {swimmers:native.swimmers.map(swimmer=>({
      version,napId:Number(swimmer.id),name:swimmer.name,club:swimmer.club,birthYear:Number(birthYear(swimmer.birthDate))||null
    })),hasMore:native.hasMore};
  }
  const version = await activeVersion(pool);
  const [name] = nameVariants(input);
  if (!name || name.length < 2 || /^\d+$/.test(name)) return {swimmers:[]};
  const matches = await query(pool,`SELECT p.id,p.name,p.birth_year,p.nap_id FROM (
    SELECT person_id FROM livepalmes_history_aliases WHERE version_id=? AND search_name LIKE ?
    ORDER BY search_name,person_id LIMIT 41
  ) a JOIN livepalmes_history_people p ON p.version_id=? AND p.id=a.person_id`,[version,`${name}%`,version]);
  const unique = [...new Map(matches.map(row=>[row.id,row])).values()];
  return {swimmers:unique.slice(0,20).map(row=>({
    version,historyId:row.id,napId:row.nap_id,name:row.name,birthYear:row.birth_year
  })),hasMore:matches.length>=41 || unique.length>20};
}

async function readPreviewLot(pool,data) {
  const merge = data?.kind === "merge" || data?.kind === "former-name";
  const ids = [...new Set(merge ? [data.keep,data.remove] : [data?.keep])];
  if (![data?.version,...ids].every(id=>typeof id === "string" && digest.test(id)))
    throw new TypeError("Identifiant historique invalide.");
  const version = await activeVersion(pool,data.version);
  const placeholders = ids.map(()=>"?").join(",");
  const wherePeople = `version_id=? AND person_id IN (${placeholders})`;
  const parameters = [version,...ids];
  const [selected, linked, memberRows, selections] = await Promise.all([
    query(pool,`SELECT ${sqlColumns.people} FROM livepalmes_history_people WHERE version_id=? AND id IN (${placeholders})`,parameters),
    data.kind === "attach-chronos" && Number.isSafeInteger(data.napId)
      ? query(pool,`SELECT ${sqlColumns.people} FROM livepalmes_history_people WHERE version_id=? AND nap_id=? LIMIT 1`,[version,data.napId]) : [],
    query(pool,`SELECT a.id,a.year,a.circuit,a.discipline,a.kind,a.event,a.category,a.sex,a.medal_rank AS rank,
      a.chrono AS time,a.club,a.entrant AS label,a.source_id AS source,a.source_page AS page,m.person,m.position
      FROM (SELECT ${sqlColumns.members} FROM livepalmes_history_members WHERE ${wherePeople} LIMIT 8193) m
      JOIN livepalmes_history_awards a ON a.version_id=? AND a.id=m.award`,[...parameters,version]),
    query(pool,`SELECT ${sqlColumns.selections} FROM livepalmes_history_selections WHERE ${wherePeople} LIMIT 1025`,parameters)
  ]);
  if (memberRows.length>8192 || selections.length>1024) throw new RangeError("Le palmarès est trop volumineux pour cet aperçu.");
  const members = [];
  const distinct = new Map();
  for (const {person,position,...award} of memberRows) {
    distinct.set(award.id,award);
    members.push({person,position,award:award.id});
  }
  const candidates = [...new Map([...selected,...linked].map(row=>[row.id,row])).values()];
  const {people,awards} = associate(candidates,[],[...distinct.values()],members);
  const sources = [...new Map(awards.filter(row=>row.source).map(row=>[row.source,{id:row.source,year:row.year,title:"Protocole",url:null,coverage:null}])).values()];
  const clubs = [...new Set(awards.map(award=>award.club).filter(Boolean))].map(id=>({id,name:id}));
  return {version,lot:{format:1,people,awards,selections,sources,clubs}};
}

function createHistoryIdentityStore(pool, {assertNativeReservations} = {}) {
  const publication = createHistoryIdentityPublication(pool,{writeSnapshot,assertNativeReservations});
  return {
    search({type,query}) { return searchCandidates(pool,type,query); },
    lastOperation:publication.lastOperation,
    restore:publication.restore,
    readPreviewLot(data) { return readPreviewLot(pool,data); },
    async readActiveLot(expected) {
      if (!digest.test(expected || "")) throw new TypeError("Version historique invalide.");
      const version = await activeVersion(pool,expected);
      const [record] = await query(pool,`SELECT digest,body FROM livepalmes_history_identity_lots
        WHERE version_id=? AND OCTET_LENGTH(body)<=? LIMIT 1`, [version,maxBytes]);
      if (!record) throw new Error("Copie privée de l’Historique indisponible.");
      const lot = readBody(record.body);
      if (prepare(lot).id !== record.digest) throw new Error("Copie privée de l’Historique incohérente.");
      return lot;
    },
    async findNativeSwimmer(id) {
      if (!Number.isSafeInteger(id) || id < 1 || id > 2147483647) return null;
      const [match] = await query(pool,`SELECT n.id,YEAR(n.date) AS birth_year FROM nageurs n
        LEFT JOIN livepalmes_swimmer_merges m ON m.swimmer_id=n.id
        WHERE n.id=? AND m.swimmer_id IS NULL LIMIT 1`, [id]);
      return match ? {id:match.id,birthYear:Number(match.birth_year)||null} : null;
    },
    async activate({lot,review,uid}) {
      const rows = await query(pool,`SELECT part,body FROM livepalmes_history_view
        WHERE version_id=? AND OCTET_LENGTH(body)<=? ORDER BY part LIMIT 2`, [review.before,maxBytes]);
      if (rows.map(row=>row.part).join(",") !== "core,frise") throw new Error("Présentation historique indisponible.");
      const [core,frise] = rows.map(row=>readBody(row.body));
      if (core.version !== frise.version) throw new Error("Les vues historiques ne concordent pas.");
      const view = buildHistoryIdentityProjection({...core,internationalArchive:frise.internationalArchive},lot,review);
      return publication.publish({lot,review,view,uid});
    }
  };
}

module.exports = { createHistoryIdentityStore, lotDdl, seedActiveIdentityLot };
