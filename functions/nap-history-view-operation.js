"use strict";

const {createHash} = require("node:crypto");
const {gunzipSync, gzipSync} = require("node:zlib");
const {approvedFirstVersion, confirmation, verifyTable, withStructureLock} = require("./nap-history-operation");
const historyLinks = require("./nap-history-native-links");

const approvedView = "6c032076828de7f5cdd8cc4014a6824a9d4c67a46bdb09617a6eb2a933d2205c";
const table = {name:"livepalmes_history_view", sql:`CREATE TABLE livepalmes_history_view (
  version_id CHAR(64) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  part VARCHAR(8) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  digest CHAR(64) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  body MEDIUMBLOB NOT NULL,
  PRIMARY KEY (version_id, part),
  FOREIGN KEY (version_id) REFERENCES livepalmes_history_versions (id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`};
const sha256 = bytes => createHash("sha256").update(bytes).digest("hex");
const viewPlanHash = sha256(table.sql.replace(/\r\n/g, "\n"));

async function query(connection, sql, values = []) {
  return (await connection.execute({sql, timeout:10000}, values))[0];
}

function splitView(encoded, expected) {
  if (typeof encoded !== "string" || encoded.length > 1450000 || !/^[A-Za-z0-9+/=]+$/.test(encoded))
    throw new TypeError("Lot de présentation non valide.");
  const raw = gunzipSync(Buffer.from(encoded, "base64"), {maxOutputLength:7500000});
  if (sha256(raw) !== expected.digest) throw new TypeError("Empreinte de la présentation différente.");
  return archiveParts(JSON.parse(raw.toString("utf8")), expected.version);
}

function archiveParts({version, internationalArchive, ...core}, expectedVersion) {
  if (version !== expectedVersion || !Array.isArray(internationalArchive?.editions) ||
      !Array.isArray(core.identities) || !Array.isArray(core.links) || !Array.isArray(core.data?.rows) ||
      !Array.isArray(core["international-data"]?.editions)) throw new TypeError("Structure de la présentation non valide.");
  const parts = {core:{version,...core}, frise:{version,internationalArchive}};
  return Object.entries(parts).map(([part, value]) => [part,gzipSync(JSON.stringify(value))]);
}

function validatePublicArchive(value) {
  const birthKeys = new Set(["b", "birth", "birthdate", "birthyear", "dateofbirth", "dob", "naissance", "anneenaissance", "datedenaissance"]);
  const privateKeys = new Set(["identitykey", "swimmeridentitykey", "email", "phone", "licence", "licensenumber"]);
  function visit(item, field = "") {
    if (birthKeys.has(field) && item && item !== "?" && !(Array.isArray(item) ? item : [item]).every(year => /^(?:18|19|20)\d\d$/.test(String(year))))
      throw new Error("L’archive doit contenir uniquement des années de naissance.");
    if (typeof item === "string" && /file:\/\/|[a-z]:[/\\](?:Users|Documents)[/\\]/i.test(item))
      throw new Error("Un chemin local figure dans l’archive.");
    if (Array.isArray(item)) for (const row of item) visit(row);
    else if (item && typeof item === "object") for (const [key, fieldValue] of Object.entries(item)) {
      const normalized = key.toLowerCase().normalize("NFD").replace(/[^a-z]/g, "");
      if (privateKeys.has(normalized)) throw new Error("Un champ privé figure dans l’archive.");
      visit(fieldValue, normalized);
    }
  }
  visit(value);
}

function prepareArchiveParts(value, version) {
  validatePublicArchive(value);
  const raw = JSON.stringify(value);
  if (Buffer.byteLength(raw) > 7500000) throw new RangeError("Présentation du palmarès trop volumineuse.");
  return { digest:sha256(raw), parts:archiveParts(value, version) };
}

async function inspect(connection, expected) {
  const [head] = await query(connection, "SELECT version_id FROM livepalmes_history_current WHERE singleton=1");
  if (head?.version_id !== expected.version) throw new Error("Version active du palmarès différente.");
  const [found] = await query(connection, `SELECT ENGINE, TABLE_COLLATION FROM information_schema.TABLES
    WHERE TABLE_SCHEMA=DATABASE() AND TABLE_NAME='livepalmes_history_view' LIMIT 1`);
  if (!found) return {version:expected.version, exists:false, parts:[]};
  if (found.ENGINE !== "InnoDB" || found.TABLE_COLLATION !== "utf8mb4_unicode_ci" ||
      (await query(connection, `SELECT 1 FROM information_schema.TRIGGERS WHERE TRIGGER_SCHEMA=DATABASE()
        AND EVENT_OBJECT_TABLE='livepalmes_history_view' LIMIT 1`)).length) throw new Error("Structure de présentation inattendue.");
  await verifyTable(connection, table);
  const parts = await query(connection, `SELECT part, digest, LENGTH(body) AS size FROM livepalmes_history_view
    WHERE version_id=? ORDER BY part LIMIT 3`, [expected.version]);
  if (parts.length && (parts.map(row => row.part).join(",") !== "core,frise" ||
      parts.some(row => row.digest !== expected.digest || Number(row.size) < 1))) throw new Error("Présentation déjà différente.");
  return {version:expected.version, exists:true, parts};
}

async function approvedHistoryViewOperation(pool, input, expected = {version:approvedFirstVersion, digest:approvedView}) {
  if (input?.confirmation !== confirmation || input.version !== expected.version || input.digest !== expected.digest ||
      !["prepare", "apply", "verify"].includes(input.phase)) throw new TypeError("Opération de présentation hors périmètre.");
  const payload = input.phase === "verify" ? null : splitView(input.payload, expected);
  return withStructureLock(pool, async connection => {
    const before = await inspect(connection, expected);
    const schemaHash = sha256(JSON.stringify(before));
    const receipt = {source:"nap", mode:"approved-history-view", digest:expected.digest, planHash:viewPlanHash, schemaHash,...before};
    if (input.phase === "prepare") return receipt;
    if (input.phase === "verify") {
      if (before.parts.length !== 2) throw new Error("Présentation incomplète.");
      return receipt;
    }
    if (input.planHash !== viewPlanHash || input.schemaHash !== schemaHash) throw new Error("Le schéma a changé depuis la simulation.");
    const lockedQuery = (sql, values) => query(connection,sql,values);
    let linksLocked = false, started = false, safe = false;
    try {
      await historyLinks.acquireNativeLinkLock(lockedQuery,5);
      linksLocked = true; safe = true;
      const checked = await inspect(connection,expected);
      if (checked.exists !== before.exists || checked.parts.length !== before.parts.length) throw new Error("La présentation a changé depuis la simulation.");
      if (checked.parts.length) {
        await historyLinks.assertVersionNativeLinks(lockedQuery,expected.version);
        return receipt;
      }
    if (!before.exists) {
      await query(connection, table.sql);
      await verifyTable(connection, table);
    }
    safe = false; await connection.beginTransaction();
    started = true; safe = true;
      await query(connection, `INSERT INTO livepalmes_history_view (version_id, part, digest, body) VALUES (?, ?, ?, ?), (?, ?, ?, ?)`,
        payload.flatMap(([part, bytes]) => [expected.version, part, expected.digest, bytes]));
      await historyLinks.assertVersionNativeLinks(lockedQuery,expected.version);
      safe = false; await connection.commit();
      started = false; safe = true;
      return {...receipt,...await inspect(connection, expected), created:!before.exists};
    } catch (error) {
      try { if (started) await connection.rollback(); } catch { safe = false; }
      throw error;
    } finally {
      try { if (linksLocked && Number((await lockedQuery("SELECT RELEASE_LOCK(?) AS released",[historyLinks.NATIVE_LINK_LOCK]))[0]?.released) !== 1) safe = false; }
      catch { safe = false; }
      if (!safe) connection.destroy();
    }
  });
}

module.exports = {approvedHistoryViewOperation, approvedView, viewPlanHash, prepareArchiveParts, validatePublicArchive};
