"use strict";

const { createHash } = require("node:crypto");
const { nameVariants } = require("./nap-history-reader");
const historyLinks = require("./nap-history-native-links");

const tables = ["people", "sources", "clubs", "awards", "selections"];
const idPattern = /^[a-f0-9]{64}$/;
const key = (table, row) => table === "selections" ? `${row.person}:${row.edition}` : row.id;
const canonical = value => Array.isArray(value) ? value.map(canonical)
  : value && typeof value === "object"
    ? Object.fromEntries(Object.keys(value).sort().map(field => [field, canonical(value[field])])) : value;
const stringify = value => JSON.stringify(canonical(value));
const sha256 = value => createHash("sha256").update(value).digest("hex");
const integer = (value, min, max) => Number.isInteger(value) && value >= min && value <= max;
const text = (value, max) => typeof value === "string" && value.trim().length > 0 && [...value].length <= max;
const optional = (value, valid) => value === null || valid(value);

function prepare(lot) {
  if (lot?.format !== 1) throw new TypeError("Format de lot historique inconnu.");
  if (!Object.hasOwn(lot, "clubs") && Array.isArray(lot.awards)) {
    const codes = new Set(lot.awards.map(row => row?.club).filter(Boolean));
    lot = {...lot, clubs: [...codes].map(id => ({id, name: id}))};
  }
  const data = {};
  const ids = {};
  for (const table of tables) {
    if (!Array.isArray(lot[table])) throw new TypeError(`Section ${table} absente.`);
    ids[table] = new Set();
    data[table] = lot[table].map(row => {
      if (!row || typeof row !== "object") throw new TypeError(`Entrée ${table} invalide.`);
      const id = key(table, row);
      const validId = table === "selections" || (table === "clubs" ? text(id, 120) : idPattern.test(id || ""));
      if (!validId || ids[table].has(id))
        throw new TypeError(`Identifiant invalide ou dupliqué dans ${table}.`);
      ids[table].add(id);
      return row;
    }).sort((a, b) => key(table, a).localeCompare(key(table, b), "en"));
  }
  const napIds = new Set();
  for (const row of data.people) {
    if (!text(row.name, 190) || !optional(row.birthYear, year => integer(year, 1800, 2199)) ||
        !optional(row.napId, id => integer(id, 1, 2147483647) && !napIds.has(id)) ||
        !Array.isArray(row.aliases) || !row.aliases.every(alias => text(alias, 190)))
      throw new TypeError("Identité historique invalide ou rapprochement NAP dupliqué.");
    if (row.napId !== null) napIds.add(row.napId);
  }
  for (const row of data.sources) {
    if (!integer(row.year, 1900, 2199) || !text(row.title, 255) || !optional(row.coverage, value => text(value, 100)) ||
        !optional(row.url, url => {
          if (!text(url, 4096)) return false;
          const parsed = URL.parse(url);
          return parsed?.protocol === "https:" && !parsed.username && !parsed.password;
        })) throw new TypeError("Source historique invalide.");
  }
  for (const row of data.clubs) if (!text(row.name, 255)) throw new TypeError("Nom de club historique invalide.");
  for (const row of data.awards) {
    if (!integer(row.year, 1900, 2199) || !["FR", "EDF"].includes(row.circuit) || !text(row.discipline, 32) ||
        !text(row.kind, 48) || !text(row.event, 255) || !optional(row.category, value => text(value, 80)) ||
        !optional(row.sex, value => text(value, 16)) || !integer(row.rank, 1, 3) ||
        !optional(row.time, value => text(value, 40)) || !optional(row.club, id => ids.clubs.has(id)) ||
        !optional(row.label, value => text(value, 255)) || !optional(row.source, id => ids.sources.has(id)) ||
        !optional(row.page, value => integer(value, 1, 65535)) || !Array.isArray(row.people) ||
        row.people.length > 255 || new Set(row.people).size !== row.people.length || row.people.some(id => !ids.people.has(id)) ||
        (row.kind === "Individuel" && row.people.length !== 1))
      throw new TypeError(`Médaille historique invalide pour ${row.year} · ${row.event}.`);
  }
  for (const row of data.selections) {
    if (!ids.people.has(row.person) || !/^[\w-]{1,80}$/.test(row.edition) ||
        !integer(row.year, 1900, 2199) || !text(row.label, 255))
      throw new TypeError("Sélection historique invalide.");
  }
  return { id: sha256(stringify(data)), ...data };
}

function preview(lot, previous = null) {
  const next = prepare(lot);
  const before = previous ? prepare(previous) : null;
  const changes = Object.fromEntries(tables.map(table => {
    const existing = new Map((before?.[table] || []).map(row => [key(table, row), stringify(row)]));
    const added = [], updated = [];
    for (const row of next[table]) {
      const id = key(table, row);
      if (!existing.has(id)) added.push(id);
      else if (existing.get(id) !== stringify(row)) updated.push(id);
      existing.delete(id);
    }
    return [table, { total: next[table].length, added, updated, removed: [...existing.keys()] }];
  }));
  const linkedSources = new Set(next.sources.filter(row => row.url).map(row => row.id));
  return { previous: before?.id || null, version: next.id, changes,
    checks: { linkedPeople: next.people.filter(row => row.napId !== null).length,
      awardsWithoutProtocolLink: next.awards.filter(row => !linkedSources.has(row.source)).length,
      teamsWithoutKnownMembers: next.awards.filter(row => !row.people.length).length,
      clubMedalsWithoutRoster: next.awards.filter(row => row.circuit === "FR" && row.club && !row.people.length).length } };
}

async function writeRows(connection, table, columns, rows) {
  for (let offset = 0; offset < rows.length; offset += 250) {
    const group = rows.slice(offset, offset + 250);
    const marks = `(${columns.map(() => "?").join(",")})`;
    await execute(connection, `INSERT INTO livepalmes_history_${table} (${columns.join(",")}) VALUES ${group.map(() => marks).join(",")}`, group.flat());
  }
}

async function execute(connection, sql, values = []) {
  return (await connection.execute({ sql, timeout: 10000 }, values))[0];
}

async function withVersionLock(pool, expected, target, work, verifyUnchanged = null, options = {}) {
  const connection = await pool.getConnection();
  const query = (sql, values) => execute(connection, sql, values);
  let locked = false, started = false, safe = false;
  try {
    await historyLinks.acquireNativeLinkLock(query, 5);
    locked = true;
    await connection.beginTransaction();
    started = true; safe = true;
    const [current] = await execute(connection, "SELECT version_id FROM livepalmes_history_current WHERE singleton=1 FOR UPDATE");
    if (!current) throw new Error("Initialisation du schéma historique requise.");
    if (current.version_id === target) {
      await historyLinks.assertVersionNativeLinks(query, target, {...options, previous:current.version_id});
      if (verifyUnchanged) await verifyUnchanged(connection);
      safe = false; await connection.commit();
      started = false; safe = true;
      return { version: target, changed: false };
    }
    if (current.version_id !== expected) throw new Error("La version active a changé depuis la vérification du lot.");
    await work(connection);
    await historyLinks.assertVersionNativeLinks(query, target, {...options, previous:current.version_id});
    await execute(connection, "UPDATE livepalmes_history_current SET version_id=? WHERE singleton=1", [target]);
    safe = false; await connection.commit();
    started = false; safe = true;
    return { version: target, changed: true };
  } catch (error) {
    try { if (started) await connection.rollback(); }
    catch { safe = false; }
    throw error;
  } finally {
    try { if (locked && Number((await query("SELECT RELEASE_LOCK(?) AS released", [historyLinks.NATIVE_LINK_LOCK]))[0]?.released) !== 1) safe = false; }
    catch { safe = false; }
    if (safe) connection.release(); else connection.destroy();
  }
}

async function writePreparedVersion(connection, next) {
  const version = next.id;
  if ((await execute(connection, "SELECT id FROM livepalmes_history_versions WHERE id=? LIMIT 1", [version])).length) return;
  await writeRows(connection, "versions", ["id"], [[version]]);
  await writeRows(connection, "people", ["version_id", "id", "name", "birth_year", "nap_id"],
    next.people.map(row => [version, row.id, row.name, row.birthYear, row.napId]));
  await writeRows(connection, "aliases", ["version_id", "search_name", "person_id"],
    next.people.flatMap(row => [...new Set([row.name, ...row.aliases].flatMap(nameVariants))].map(name => [version, name, row.id])));
  await writeRows(connection, "sources", ["version_id", "id", "year", "title", "url", "coverage"],
    next.sources.map(row => [version, row.id, row.year, row.title, row.url, row.coverage]));
  await writeRows(connection, "clubs", ["version_id", "id", "name"], next.clubs.map(row => [version, row.id, row.name]));
  await writeRows(connection, "awards", ["version_id", "id", "year", "circuit", "discipline", "kind", "event", "category", "sex",
    "medal_rank", "chrono", "club", "entrant", "source_id", "source_page"],
    next.awards.map(row => [version, row.id, row.year, row.circuit, row.discipline, row.kind, row.event, row.category, row.sex,
      row.rank, row.time, row.club, row.label, row.source, row.page]));
  await writeRows(connection, "members", ["version_id", "person_id", "year", "award_id", "member_order"],
    next.awards.flatMap(row => row.people.map((id, index) => [version, id, row.year, row.id, index + 1])));
  await writeRows(connection, "selections", ["version_id", "person_id", "edition_id", "year", "label"],
    next.selections.map(row => [version, row.person, row.edition, row.year, row.label]));
}

// Called by the isolated integration test; the CLI below only previews a lot.
async function applyLot(pool, lot, reviewed) {
  const next = prepare(lot);
  if (reviewed?.version !== next.id) throw new Error("Le lot a changé depuis la vérification.");
  return withVersionLock(pool, reviewed.previous, next.id, connection => writePreparedVersion(connection, next));
}

async function restoreVersion(pool, expected, target) {
  if (!idPattern.test(expected || "") || (target !== null && !idPattern.test(target || ""))) throw new TypeError("Version historique invalide.");
  return withVersionLock(pool, expected, target, async connection => {
    if (target && !(await execute(connection, "SELECT id FROM livepalmes_history_versions WHERE id=? LIMIT 1", [target])).length)
      throw new Error("Version historique inconnue.");
  });
}

module.exports = { prepare, preview, applyLot, restoreVersion, withVersionLock, writePreparedVersion };
