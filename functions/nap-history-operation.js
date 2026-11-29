"use strict";

const {createHash} = require("node:crypto");
const {ddl} = require("./nap-history-schema");
const {prepare, applyLot, restoreVersion} = require("./nap-history-import");

const confirmation = "livepalmes-palmares-nap-test";
const approvedFirstVersion = "7fa871f452a2996d433ec6fc1acfdb277509541021816ad3cbcf78b7c1ab706b";
const structure = ddl.map(sql => ({name: /^CREATE TABLE (livepalmes_history_\w+) \(/.exec(sql)[1], sql}));
const resultTables = {people: "people", sources: "sources", clubs: "clubs", awards: "awards", selections: "selections"};
const hash = value => createHash("sha256").update(JSON.stringify(value)).digest("hex");
const planHash = hash(ddl);
const identity = /^[a-f0-9]{64}$/;

async function query(connection, sql, values = []) {
  return (await connection.execute({sql, timeout: 10000}, values))[0];
}

function definition(sql) {
  const lines = sql.toLowerCase().replace(/`/g, "").split(/\r?\n/).slice(1);
  const storage = lines.pop().replace(/[\s=]+/g, "");
  const columns = [], keys = [], foreign = [];
  for (let line of lines) {
    line = line.trim().replace(/,$/, "").replace(/\b(tinyint|smallint|int|bigint)\(\d+\)/g, "$1")
      .replace(/ default null\b| character set utf8mb4\b/g, "").replace(/\s*([(),])\s*/g, "$1")
      .replace(/^constraint \w+ /, "");
    if (line.startsWith("foreign key")) foreign.push(line);
    else if (/^(?:unique |primary )?key\b/.test(line)) keys.push(line);
    else if (line.endsWith(" primary key")) {
      keys.push(`primary key(${line.split(" ")[0]})`);
      columns.push(line.replace(/ primary key$/, " not null"));
    } else if (line) columns.push(line.replace(/(?<!not) null$/, ""));
  }
  return {columns, keys, foreign: foreign.sort(), storage};
}

function verifyTable(expected, actual) {
  const a = definition(expected), b = definition(actual);
  if (a.storage !== b.storage || hash(a.columns) !== hash(b.columns) || hash(a.foreign) !== hash(b.foreign) ||
      a.keys.some(key => !b.keys.includes(key)) || b.keys.some(key => !a.keys.includes(key) &&
        !a.foreign.some(reference => key.startsWith("key ") && key.endsWith(reference.match(/^foreign key\([^)]*\)/)[0].slice(11)))))
    throw new Error("Une table du palmarès présente une structure inattendue.");
}

async function inspect(connection) {
  const names = structure.map(table => table.name);
  const marks = names.map(() => "?").join(",");
  const found = new Set((await query(connection, `SELECT TABLE_NAME FROM information_schema.TABLES
    WHERE TABLE_SCHEMA=DATABASE() AND TABLE_NAME IN (${marks})`, names)).map(table => table.TABLE_NAME));
  const triggers = await query(connection, `SELECT TRIGGER_NAME FROM information_schema.TRIGGERS
    WHERE TRIGGER_SCHEMA=DATABASE() AND EVENT_OBJECT_TABLE IN (${marks}) LIMIT 1`, names);
  if (triggers.length) throw new Error("Déclencheur inattendu sur les tables du palmarès.");
  const existing = [];
  for (const table of structure) {
    if (!found.has(table.name)) continue;
    const [actual] = await query(connection, `SHOW CREATE TABLE ${table.name}`);
    verifyTable(table.sql, actual["Create Table"]);
    existing.push(table.name);
  }
  const [current] = found.has("livepalmes_history_current")
    ? await query(connection, "SELECT version_id FROM livepalmes_history_current WHERE singleton=1") : [];
  return {existing, activeVersion: current?.version_id ?? null};
}

async function verifiedLinks(connection, next) {
  const linked = next.people.filter(person => person.napId !== null);
  if (!linked.length || linked.length > 40) throw new Error("Périmètre des rapprochements inattendu.");
  const native = await query(connection, `SELECT n.id, YEAR(n.date) AS birth_year, m.target_id
    FROM nageurs n LEFT JOIN livepalmes_swimmer_merges m ON m.swimmer_id=n.id
    WHERE n.id IN (${linked.map(() => "?").join(",")})`, linked.map(person => person.napId));
  const byId = new Map(native.map(person => [Number(person.id), person]));
  if (linked.some(person => !(byId.get(person.napId)?.birth_year === person.birthYear) || byId.get(person.napId)?.target_id != null))
    throw new Error("Un rapprochement NAP demande une vérification.");
  return linked.length;
}

async function withStructureLock(pool, handler) {
  const connection = await pool.getConnection();
  let locked = false;
  try {
    const [result] = await query(connection, "SELECT GET_LOCK('livepalmes_history_structure',0) AS acquired");
    if (Number(result.acquired) !== 1) throw new Error("Opération du palmarès déjà en cours.");
    locked = true;
    return await handler(connection);
  } finally {
    try { if (locked) await query(connection, "SELECT RELEASE_LOCK('livepalmes_history_structure')"); }
    catch { connection.destroy(); }
    finally { connection.release(); }
  }
}

async function approvedHistoryOperation(pool, input, expected = approvedFirstVersion) {
  if (input?.confirmation !== confirmation || input.version !== expected || !identity.test(expected) ||
      !["prepare", "apply", "verify", "deactivate"].includes(input.phase)) throw new TypeError("Périmètre d’import invalide.");
  return withStructureLock(pool, async connection => {
    const before = await inspect(connection);
    const proof = {source: "nap", mode: "approved-history-archive", planHash, schemaHash: hash(before), version: expected, ...before};
    if (before.activeVersion && before.activeVersion !== expected) throw new Error("Une autre version du palmarès est active.");
    if (input.phase === "verify") {
      const totals = {};
      if (before.activeVersion !== expected || before.existing.length !== structure.length) throw new Error("Version du palmarès indisponible.");
      for (const [field, table] of Object.entries(resultTables)) {
        const [row] = await query(connection, `SELECT COUNT(*) AS count FROM livepalmes_history_${table} WHERE version_id=?`, [expected]);
        totals[field] = Number(row.count);
      }
      return {...proof, totals};
    }
    if (input.phase === "deactivate") {
      if (input.schemaHash !== proof.schemaHash || before.activeVersion !== expected) throw new Error("La version active a changé.");
      await restoreVersion(pool, expected, null);
      return {...proof, activeVersion: null};
    }
    const next = prepare(input.lot);
    if (next.id !== expected) throw new Error("Le lot ne correspond pas à la version autorisée.");
    const linked = await verifiedLinks(connection, next);
    const totals = Object.fromEntries(Object.keys(resultTables).map(field => [field, next[field].length]));
    if (input.phase === "prepare") return {...proof, totals, linked};
    if (input.schemaHash !== proof.schemaHash || input.planHash !== planHash) throw new Error("Le schéma a changé depuis la simulation.");
    const created = [];
    for (const table of structure) if (!before.existing.includes(table.name)) {
      await query(connection, table.sql);
      created.push(table.name);
    }
    // This singleton belongs to the new tables and survives a retry after partial DDL.
    await query(connection, "INSERT IGNORE INTO livepalmes_history_current (singleton, version_id) VALUES (1, NULL)");
    const after = await inspect(connection);
    if (after.existing.length !== structure.length) throw new Error("Création des tables incomplète.");
    const applied = await applyLot(pool, input.lot, {previous: before.activeVersion, version: expected});
    return {...proof, existing: after.existing, created, activeVersion: applied.version, changed: applied.changed, totals, linked};
  });
}

module.exports = {approvedHistoryOperation, approvedFirstVersion, confirmation, planHash, verifyTable};
