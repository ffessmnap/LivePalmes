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
const refused = (code, message) => Object.assign(new Error(message), {historyCode: code});

async function query(connection, sql, values = []) {
  return (await connection.execute({sql, timeout: 10000}, values))[0];
}

const normalizeType = type => String(type).toLowerCase().replace(/\b(tinyint|smallint|int|bigint)\(\d+\)/g, "$1").replace(/,\s*/g, ",");
const splitFields = value => value.split(",").map(field => field.trim());

function definition(sql) {
  const columns = [], keys = new Map(), foreign = [];
  for (const line of sql.trim().split(/\r?\n/).slice(1, -1).map(line => line.trim().replace(/,$/, ""))) {
    const primary = /^PRIMARY KEY \(([^)]+)\)$/.exec(line);
    const secondary = /^(UNIQUE )?KEY (\w+) \(([^)]+)\)$/.exec(line);
    const relation = /^FOREIGN KEY \(([^)]+)\) REFERENCES (\w+) \(([^)]+)\)$/.exec(line);
    if (primary) { keys.set("PRIMARY", [0, splitFields(primary[1])]); continue; }
    if (secondary) { keys.set(secondary[2], [secondary[1] ? 0 : 1, splitFields(secondary[3])]); continue; }
    if (relation) { foreign.push([splitFields(relation[1]), relation[2], splitFields(relation[3])]); continue; }
    const [, name, proposed, options] = /^(\w+) (\w+(?:\([^)]*\))?(?: UNSIGNED)?)(.*)$/i.exec(line);
    const type = normalizeType(proposed);
    if (options.includes("PRIMARY KEY")) keys.set("PRIMARY", [0, [name]]);
    const collation = /COLLATE (\w+)/.exec(options)?.[1] || (/^(?:var)?char\b|^text\b|^enum\b/.test(type) ? "utf8mb4_unicode_ci" : null);
    columns.push([name, type, options.includes("NOT NULL") || options.includes("PRIMARY KEY") ? "NO" : "YES",
      /DEFAULT (\w+)/.exec(options)?.[1].toLowerCase() || null, collation]);
  }
  return {columns, keys, foreign};
}

async function verifyTable(connection, {name, sql}) {
  const expected = definition(sql);
  const tableScope = "TABLE_SCHEMA=DATABASE() AND TABLE_NAME=?";
  const fields = await query(connection, `SELECT COLUMN_NAME, COLUMN_TYPE, IS_NULLABLE, COLUMN_DEFAULT, COLLATION_NAME, EXTRA
    FROM information_schema.COLUMNS WHERE ${tableScope} ORDER BY ORDINAL_POSITION LIMIT 32`, [name]);
  const actual = fields.map(field => [field.COLUMN_NAME, normalizeType(field.COLUMN_TYPE), field.IS_NULLABLE,
    field.COLUMN_DEFAULT == null ? null : String(field.COLUMN_DEFAULT).toLowerCase().replace(/\(\)$/, ""), field.COLLATION_NAME]);
  if (hash(expected.columns) !== hash(actual) || fields.some((field, index) =>
    field.EXTRA && !(field.EXTRA === "DEFAULT_GENERATED" && expected.columns[index]?.[3] === "current_timestamp"))) {
    const index = Math.min(actual.length, expected.columns.length) === 0 ? 0 : expected.columns.findIndex((field, i) => hash(field) !== hash(actual[i] ?? null));
    throw new Error(`Colonnes inattendues dans ${name} (${expected.columns[index]?.[0] || "taille"}).`);
  }
  const indexes = await query(connection, `SELECT INDEX_NAME, COLUMN_NAME, NON_UNIQUE, SUB_PART
    FROM information_schema.STATISTICS WHERE ${tableScope} ORDER BY INDEX_NAME, SEQ_IN_INDEX LIMIT 64`, [name]);
  const actualKeys = new Map();
  for (const index of indexes) {
    if (index.SUB_PART !== null) throw new Error(`Index partiel inattendu dans ${name}.`);
    if (!actualKeys.has(index.INDEX_NAME)) actualKeys.set(index.INDEX_NAME, [Number(index.NON_UNIQUE), []]);
    actualKeys.get(index.INDEX_NAME)[1].push(index.COLUMN_NAME);
  }
  for (const [key, params] of actualKeys) {
    const declared = expected.keys.get(key);
    if (declared ? hash(declared) !== hash(params) : params[0] !== 1 || !expected.foreign.some(([columns]) => hash(columns) === hash(params[1])))
      throw new Error(`Index inattendu dans ${name}.`);
  }
  if ([...expected.keys.keys()].some(key => !actualKeys.has(key))) throw new Error(`Index manquant dans ${name}.`);
  const relations = await query(connection, `SELECT k.CONSTRAINT_NAME, k.COLUMN_NAME, k.REFERENCED_TABLE_NAME, k.REFERENCED_COLUMN_NAME,
    k.REFERENCED_TABLE_SCHEMA=DATABASE() AS same_database, r.UPDATE_RULE, r.DELETE_RULE FROM information_schema.KEY_COLUMN_USAGE k
    JOIN information_schema.REFERENTIAL_CONSTRAINTS r ON r.CONSTRAINT_SCHEMA=k.CONSTRAINT_SCHEMA AND r.CONSTRAINT_NAME=k.CONSTRAINT_NAME
    WHERE k.TABLE_SCHEMA=DATABASE() AND k.TABLE_NAME=? AND k.REFERENCED_TABLE_NAME IS NOT NULL
    ORDER BY k.CONSTRAINT_NAME, k.ORDINAL_POSITION LIMIT 64`, [name]);
  const byConstraint = new Map();
  for (const relation of relations) {
    if (!Number(relation.same_database) || !["RESTRICT", "NO ACTION"].includes(relation.UPDATE_RULE) || !["RESTRICT", "NO ACTION"].includes(relation.DELETE_RULE))
      throw new Error(`Action référentielle inattendue dans ${name}.`);
    if (!byConstraint.has(relation.CONSTRAINT_NAME)) byConstraint.set(relation.CONSTRAINT_NAME, [[], relation.REFERENCED_TABLE_NAME, []]);
    const [columns,, references] = byConstraint.get(relation.CONSTRAINT_NAME);
    columns.push(relation.COLUMN_NAME);
    references.push(relation.REFERENCED_COLUMN_NAME);
  }
  if (hash(expected.foreign.map(hash).sort()) !== hash([...byConstraint.values()].map(hash).sort()))
    throw new Error(`Référence inattendue dans ${name}.`);
}

async function inspect(connection) {
  const names = structure.map(table => table.name);
  const marks = names.map(() => "?").join(",");
  const found = new Map((await query(connection, `SELECT TABLE_NAME, ENGINE, TABLE_COLLATION FROM information_schema.TABLES
    WHERE TABLE_SCHEMA=DATABASE() AND TABLE_NAME IN (${marks})`, names)).map(table => [table.TABLE_NAME, table]));
  const triggers = await query(connection, `SELECT TRIGGER_NAME FROM information_schema.TRIGGERS
    WHERE TRIGGER_SCHEMA=DATABASE() AND EVENT_OBJECT_TABLE IN (${marks}) LIMIT 1`, names);
  if (triggers.length) throw new Error("Déclencheur inattendu sur les tables du palmarès.");
  const existing = [];
  for (const table of structure) {
    if (!found.has(table.name)) continue;
    const actual = found.get(table.name);
    if (actual.ENGINE !== "InnoDB" || actual.TABLE_COLLATION !== "utf8mb4_unicode_ci") throw new Error(`Stockage inattendu dans ${table.name}.`);
    await verifyTable(connection, table);
    existing.push(table.name);
  }
  const [current] = found.has("livepalmes_history_current")
    ? await query(connection, "SELECT version_id FROM livepalmes_history_current WHERE singleton=1") : [];
  return {existing, activeVersion: current?.version_id ?? null};
}

async function verifiedLinks(connection, next) {
  const linked = next.people.filter(person => person.napId !== null);
  if (!linked.length || linked.length > 40) throw refused("LINK_SCOPE", "Périmètre des rapprochements inattendu.");
  const native = await query(connection, `SELECT n.id, YEAR(n.date) AS birth_year, m.target_id
    FROM nageurs n LEFT JOIN livepalmes_swimmer_merges m ON m.swimmer_id=n.id
    WHERE n.id IN (${linked.map(() => "?").join(",")})`, linked.map(person => person.napId));
  const byId = new Map(native.map(person => [Number(person.id), person]));
  if (linked.some(person => Number(byId.get(person.napId)?.birth_year) !== person.birthYear || byId.get(person.napId)?.target_id != null))
    throw refused("LINK_DRIFT", "Un rapprochement NAP demande une vérification.");
  return linked.length;
}

async function withStructureLock(pool, handler) {
  const connection = await pool.getConnection();
  let locked = false;
  try {
    const [result] = await query(connection, "SELECT GET_LOCK('livepalmes_history_structure',0) AS acquired");
    if (Number(result?.acquired) !== 1) throw refused("SCHEMA_LOCK", "Opération du palmarès déjà en cours.");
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
    if (next.id !== expected) throw refused("ARCHIVE_HASH", "Le lot ne correspond pas à la version autorisée.");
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

module.exports = {approvedHistoryOperation, approvedFirstVersion, confirmation, planHash, verifyTable, withStructureLock};
