"use strict";
const {gunzipSync} = require("node:zlib");
const {swimmerId} = require("./nap-swimmer-values");

// A named lock shared by every native deletion/merge and every history
// activation. nageurs is MyISAM, so an InnoDB row lock alone cannot protect
// a link until the version pointer commits.
const NATIVE_LINK_LOCK = "livepalmes_history_native_links";
const NATIVE_LINK_TABLE_LOCKS = "livepalmes_history_current READ,livepalmes_history_versions READ,livepalmes_history_people READ";
const MAX_VERSIONS = 64;
const MAX_LINKS = 5000;
const MAX_PREFLIGHT_SOURCES = 25;
const MAX_PROJECTION_BYTES = 8_000_000;
const MAX_NEW_LINKS = 50;

async function acquireNativeLinkLock(query, wait = 0) {
  const [row] = await query("SELECT GET_LOCK(?,?) AS acquired", [NATIVE_LINK_LOCK, wait]);
  if (Number(row?.acquired) !== 1)
    throw new TypeError("Une opération sur les liens du palmarès est en cours. Réessayez.");
}

// Called under the same native LOCK TABLES as the deletion. The composite
// existing index begins with version_id; use a bounded set of exact pairs.
async function readNativeLinks(query, ids) {
  const [current] = await query("SELECT version_id FROM livepalmes_history_current WHERE singleton=1");
  const versions = await query(`SELECT id FROM livepalmes_history_versions FORCE INDEX (PRIMARY) ORDER BY id LIMIT ${MAX_VERSIONS + 1}`);
  if (!current || (current.version_id !== null && !versions.some(row => row.id === current.version_id)) || versions.length > MAX_VERSIONS)
    throw new TypeError("Versions du palmarès à vérifier avant cette opération.");
  if (!versions.length) return new Map();
  const versionMarks = versions.map(() => "?").join(","), idMarks = ids.map(() => "?").join(",");
  const maximum = versions.length * ids.length;
  const matches = await query(`SELECT version_id,nap_id FROM livepalmes_history_people FORCE INDEX (history_nap_id)
    WHERE version_id IN (${versionMarks}) AND nap_id IN (${idMarks}) LIMIT ${maximum + 1}`, [...versions.map(row => row.id), ...ids]);
  if (matches.length > maximum) throw new TypeError("Rattachements du palmarès à vérifier.");
  const linked = new Map();
  for (const row of matches) {
    const id = Number(row.nap_id);
    linked.set(id, Boolean(linked.get(id) || row.version_id === current.version_id));
  }
  return linked;
}

async function assertNativeSourceUnlinked(query, id, action) {
  const linked = await readNativeLinks(query, [id]);
  if (!linked.has(id)) return;
  const visible = linked.get(id) ? "au palmarès actif" : "à une version conservée du palmarès";
  if (action === "merge") throw new TypeError(`Cette fiche source est rattachée ${visible}. Conservez la fiche liée si les deux fiches représentent la même personne. Si elles sont toutes deux rattachées, faites vérifier les identités avant de fusionner.`);
  throw new TypeError(`Cette fiche est rattachée ${visible}. Désactivez-la si nécessaire ; sa suppression est refusée.`);
}

// A read-only check for the portal before its single/group confirmation.
// Each later destructive operation still performs the authoritative guard.
async function preflightNativeMerge(pool, data) {
  const target = swimmerId(data?.targetSwimmerId);
  if (!Array.isArray(data?.sourceSwimmerIds) || !data.sourceSwimmerIds.length || data.sourceSwimmerIds.length > MAX_PREFLIGHT_SOURCES)
    throw new TypeError("Sélection de nageurs à vérifier invalide.");
  const sources = [...new Set(data.sourceSwimmerIds.map(swimmerId))];
  if (sources.length !== data.sourceSwimmerIds.length || sources.includes(target)) throw new TypeError("Sélection de nageurs à vérifier invalide.");
  const connection = await pool.getConnection();
  const query = async (sql, values = []) => (await connection.execute({sql,timeout:10000},values))[0];
  let locked = false, tableLocked = false, safe = false;
  try {
    await acquireNativeLinkLock(query);
    locked = true; safe = true;
    safe = false;
    await connection.query({sql:`LOCK TABLES ${NATIVE_LINK_TABLE_LOCKS}`,timeout:10000});
    tableLocked = true; safe = true;
    const linked = await readNativeLinks(query, [...sources,target]);
    return {ok:true,blocked:sources.filter(id=>linked.has(id)).map(id=>({id:String(id),active:linked.get(id)})),targetLinked:linked.has(target)};
  } finally {
    try { if (tableLocked) await connection.query({sql:"UNLOCK TABLES",timeout:10000}); } catch { safe = false; }
    try { if (locked && Number((await query("SELECT RELEASE_LOCK(?) AS released",[NATIVE_LINK_LOCK]))[0]?.released) !== 1) safe = false; } catch { safe = false; }
    if (safe) connection.release(); else connection.destroy();
  }
}

function projectionInvalid() { return new RangeError("Les rattachements du snapshot privé, de la vue publique et des tables du palmarès ne concordent pas. Activation refusée."); }
function readProjection(body) {
  if (!Buffer.isBuffer(body) || body.length > MAX_PROJECTION_BYTES) throw projectionInvalid();
  try { return JSON.parse(gunzipSync(body,{maxOutputLength:MAX_PROJECTION_BYTES})); } catch { throw projectionInvalid(); }
}
function verifyMap(expected, pairs) {
  const seen = new Map();
  for (const [history,nap] of pairs) {
    if (!expected.has(history) || seen.has(history) || expected.get(history) !== String(nap)) throw projectionInvalid();
    seen.set(history,String(nap));
  }
  if (seen.size !== expected.size) throw projectionInvalid();
}
function verifyPublicLinks(expected,core) {
  if (!Array.isArray(core.identities) || !Array.isArray(core.links) || core.identities.length > MAX_LINKS || core.links.length > MAX_LINKS) throw projectionInvalid();
  const identities = new Map(core.identities.map(row=>[row.historical,row.database]));
  const redirects = new Map((core.identityEdits?.redirects || []).map(row=>[row.from,row.to]));
  verifyMap(expected,core.links.map(row=>[identities.get(redirects.get(row.historical) || row.historical),row.napId]));
}
async function assertVersionProjections(query, version, expected, completeProjections) {
  const known = await query("SELECT TABLE_NAME FROM information_schema.TABLES WHERE TABLE_SCHEMA=DATABASE() AND TABLE_NAME IN ('livepalmes_history_identity_lots','livepalmes_history_view')");
  const tables = new Set(known.map(row=>row.TABLE_NAME));
  const snapshot = tables.has("livepalmes_history_identity_lots") ? await query(`SELECT IF(OCTET_LENGTH(body)<=?,body,NULL) AS body
    FROM livepalmes_history_identity_lots WHERE version_id=? LIMIT 1`,[MAX_PROJECTION_BYTES,version]) : [];
  if (snapshot.length) {
    const lot = readProjection(snapshot[0].body);
    if (!Array.isArray(lot.people) || lot.people.length > MAX_LINKS) throw projectionInvalid();
    verifyMap(expected,lot.people.filter(row=>row.napId != null).map(row=>[row.id,row.napId]));
  } else if (completeProjections) throw projectionInvalid();
  const parts = tables.has("livepalmes_history_view") ? await query(`SELECT part,IF(OCTET_LENGTH(body)<=?,body,NULL) AS body
    FROM livepalmes_history_view WHERE version_id=? ORDER BY part LIMIT 3`,[MAX_PROJECTION_BYTES,version]) : [];
  if (parts.length) {
    if (parts.map(row=>row.part).join(",") !== "core,frise") throw projectionInvalid();
    const [core,frise] = parts.map(row=>readProjection(row.body));
    if (core.version !== version || frise.version !== version) throw projectionInvalid();
    verifyPublicLinks(expected,core);
  } else if (completeProjections) throw projectionInvalid();
}

// Called while the publication transaction owns the common named lock.
// Validate the full target version, including every existing projection.
// Bootstrap can legitimately precede generation of the private/public view.
async function assertVersionNativeLinks(query, version, {completeProjections = false, previous = null, assertNativeReservations} = {}) {
  if (version === null) return;
  const linked = await query(`SELECT p.id,p.nap_id,n.id AS native_id,m.swimmer_id AS merged_id
    FROM livepalmes_history_people p FORCE INDEX (history_nap_id)
    LEFT JOIN nageurs n FORCE INDEX (PRIMARY) ON n.id=p.nap_id
    LEFT JOIN livepalmes_swimmer_merges m FORCE INDEX (PRIMARY) ON m.swimmer_id=p.nap_id
    WHERE p.version_id=? AND p.nap_id IS NOT NULL ORDER BY p.nap_id LIMIT ${MAX_LINKS + 1}`, [version]);
  if (linked.length > MAX_LINKS || linked.some(row => row.native_id == null || row.merged_id != null))
    throw new RangeError("Un rattachement Chronos de cette version n’est plus valide. Faites vérifier le palmarès avant son activation.");
  if (assertNativeReservations && version !== previous) {
    const prior = previous === null ? [] : await query(`SELECT nap_id FROM livepalmes_history_people FORCE INDEX (history_nap_id)
      WHERE version_id=? AND nap_id IS NOT NULL LIMIT ${MAX_LINKS + 1}`, [previous]);
    if (prior.length > MAX_LINKS) throw projectionInvalid();
    const priorIds = new Set(prior.map(row=>Number(row.nap_id)));
    const newIds = linked.map(row=>Number(row.nap_id)).filter(id=>!priorIds.has(id));
    if (newIds.length > MAX_NEW_LINKS) throw new RangeError("Trop de nouveaux rattachements Chronos pour cette activation. Une préparation spécifique est requise.");
    if (newIds.length) await assertNativeReservations(newIds);
  }
  await assertVersionProjections(query,version,new Map(linked.map(row=>[row.id,String(row.nap_id)])),completeProjections);
}

async function assertNoPendingNativeMerges(db, ids) {
  if (!Array.isArray(ids) || !ids.length || ids.length > MAX_NEW_LINKS || !ids.every(id=>Number.isSafeInteger(id) && id > 0)) throw new TypeError("Rattachements Chronos à vérifier invalides.");
  const refs = ids.map(id=>db.collection("auditLogs").doc(`nap-swimmer-merge-person-${id}`));
  const docs = await db.getAll(...refs);
  if (docs.length !== refs.length || docs.some(doc=>doc.exists && doc.data().state !== "complete"))
    throw new RangeError("Une fusion de nageur est en attente. Terminez-la avant de rattacher cette fiche au palmarès.");
}

module.exports = {assertNoPendingNativeMerges,NATIVE_LINK_LOCK, NATIVE_LINK_TABLE_LOCKS, acquireNativeLinkLock, assertNativeSourceUnlinked, assertVersionNativeLinks, preflightNativeMerge};
