"use strict";

const { prepare, withVersionLock, writePreparedVersion } = require("./nap-history-import");
const { prepareArchiveParts } = require("./nap-history-view-operation");

const fingerprint = /^[a-f0-9]{64}$/;

const journalDdl = `CREATE TABLE livepalmes_history_identity_changes (
  sequence_id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  token CHAR(64) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  before_id CHAR(64) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  after_id CHAR(64) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  kind ENUM('rename','merge','former-name','attach-chronos') NOT NULL,
  kept_id CHAR(64) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  removed_id CHAR(64) CHARACTER SET ascii COLLATE ascii_bin NULL,
  name VARCHAR(190) NOT NULL,
  actor_uid VARCHAR(128) COLLATE utf8mb4_bin NOT NULL,
  confirmed_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  undo_uid VARCHAR(128) COLLATE utf8mb4_bin NULL,
  undone_at TIMESTAMP NULL DEFAULT NULL,
  KEY history_identity_token (token, sequence_id),
  KEY history_identity_reversible (after_id, undone_at, sequence_id),
  FOREIGN KEY (before_id) REFERENCES livepalmes_history_versions (id),
  FOREIGN KEY (after_id) REFERENCES livepalmes_history_versions (id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`;

const kinds = new Set(["rename", "merge", "former-name", "attach-chronos"]);

async function query(connection, sql, values = []) {
  return (await connection.execute({ sql, timeout:10000 }, values))[0];
}

function assertToken(value) {
  if (typeof value !== "string" || !fingerprint.test(value)) throw new TypeError("Référence de correction invalide.");
}

function assertActor(uid) {
  if (typeof uid !== "string" || !uid || uid.length > 128) throw new TypeError("Administrateur national inconnu.");
}

async function archiveDigest(connection, version) {
  const parts = await query(connection, `SELECT part, digest FROM livepalmes_history_view
    WHERE version_id=? ORDER BY part LIMIT 3`, [version]);
  if (!parts.length) return null;
  if (parts.map(row => row.part).join(",") !== "core,frise" || parts[0].digest !== parts[1].digest)
    throw new Error("Présentation historique incomplète.");
  return parts[0].digest;
}

async function latestByToken(connection, token) {
  const [entry] = await query(connection, `SELECT sequence_id,before_id,after_id,undone_at
    FROM livepalmes_history_identity_changes WHERE token=? ORDER BY sequence_id DESC LIMIT 1 FOR UPDATE`, [token]);
  return entry;
}

async function latestReversible(connection, version) {
  const [entry] = await query(connection, `SELECT sequence_id FROM livepalmes_history_identity_changes
    WHERE after_id=? AND undone_at IS NULL ORDER BY sequence_id DESC LIMIT 1 FOR UPDATE`, [version]);
  return entry;
}

function createHistoryIdentityPublication(pool, {writeSnapshot, assertNativeReservations} = {}) {
  const lockOptions = {completeProjections:Boolean(writeSnapshot), assertNativeReservations};
  // The caller supplies the lot and the public export prepared outside the
  // interactive portal. Only verified versions compete for the active pointer.
  async function publish({lot, review, view, uid}) {
    assertActor(uid);
    for (const value of [review?.token, review?.before, review?.after, review?.keep]) assertToken(value);
    const merge = review.kind === "merge" || review.kind === "former-name";
    if (merge) assertToken(review.remove);
    const next = prepare(lot);
    const kept = next.people.find(person => person.id === review.keep);
    if (!kinds.has(review.kind) || review.before === next.id || review.after !== next.id ||
        !kept || kept.name !== review.name || kept.napId !== review.napId ||
        (merge && (next.people.some(person => person.id === review.remove) || review.remove === review.keep)) ||
        (!merge && review.remove !== null))
      throw new RangeError("Le lot ne correspond pas à la correction vérifiée.");
    const {digest, parts} = prepareArchiveParts(view, next.id);
    const verifyActive = async connection => {
      const saved = await latestByToken(connection, review.token);
      if (saved?.before_id !== review.before || saved.after_id !== next.id || saved.undone_at ||
          await archiveDigest(connection, next.id) !== digest)
        throw new RangeError("Cette version active ne correspond pas à la correction.");
    };
    const result = await withVersionLock(pool, review.before, next.id, async connection => {
      if (!await archiveDigest(connection, review.before)) throw new Error("La présentation précédente est indisponible.");
      await writePreparedVersion(connection, next);
      if (writeSnapshot) await writeSnapshot(connection, next.id, lot);
      const savedDigest = await archiveDigest(connection, next.id);
      if (savedDigest && savedDigest !== digest) throw new Error("Une autre présentation existe pour cette version.");
      if (!savedDigest) await query(connection, `INSERT INTO livepalmes_history_view
        (version_id, part, digest, body) VALUES (?, ?, ?, ?), (?, ?, ?, ?)`,
      parts.flatMap(([part, body]) => [next.id, part, digest, body]));
      await query(connection, `INSERT INTO livepalmes_history_identity_changes
        (token, before_id, after_id, kind, kept_id, removed_id, name, actor_uid) VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
      [review.token, review.before, next.id, review.kind, review.keep, review.remove, review.name, uid]);
    }, verifyActive, lockOptions);
    return {...result, token:review.token};
  }

  async function restore({token, uid}) {
    assertToken(token);
    assertActor(uid);
    const [original] = await query(pool, `SELECT before_id,after_id FROM livepalmes_history_identity_changes
      WHERE token=? ORDER BY sequence_id DESC LIMIT 1`, [token]);
    if (!original) throw new RangeError("Correction introuvable.");
    const verifyRestored = async connection => {
      const saved = await latestByToken(connection, token);
      if (saved?.before_id !== original.before_id || saved.after_id !== original.after_id || !saved.undone_at)
        throw new RangeError("Une autre correction est active. Recharge le journal.");
    };
    return withVersionLock(pool, original.after_id, original.before_id, async connection => {
      const saved = await latestByToken(connection, token);
      const latest = await latestReversible(connection, original.after_id);
      if (saved?.sequence_id !== latest?.sequence_id || saved?.before_id !== original.before_id || saved.undone_at)
        throw new RangeError("Une autre correction est active. Recharge le journal.");
      if (!await archiveDigest(connection, original.before_id)) throw new Error("La présentation précédente est indisponible.");
      await query(connection, `UPDATE livepalmes_history_identity_changes SET undone_at=CURRENT_TIMESTAMP, undo_uid=?
        WHERE sequence_id=?`, [uid, saved.sequence_id]);
    }, verifyRestored, lockOptions);
  }

  async function lastOperation() {
    const [reversible] = await query(pool, `SELECT j.name,j.token,j.confirmed_at FROM livepalmes_history_current c
      JOIN livepalmes_history_identity_changes j ON j.after_id=c.version_id AND j.undone_at IS NULL
      WHERE c.singleton=1 ORDER BY j.sequence_id DESC LIMIT 1`);
    const [last] = reversible ? [] : await query(pool, `SELECT name,token,confirmed_at FROM livepalmes_history_identity_changes
      ORDER BY sequence_id DESC LIMIT 1`);
    const entry = reversible || last;
    return { operation:entry ? {name:entry.name, token:entry.token, at:entry.confirmed_at, canUndo:Boolean(reversible)} : null };
  }

  return {publish, restore, lastOperation};
}

module.exports = { createHistoryIdentityPublication, journalDdl };
