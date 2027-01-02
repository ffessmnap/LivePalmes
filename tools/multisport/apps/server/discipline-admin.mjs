import { createHash } from 'node:crypto';
import { DisciplineAdminCommand, DisciplineAdminResult } from '@livepalmes/contracts';

const MAX_DISCIPLINES = 64;
const MAX_REVISION = '18446744073709551615';
const RETRYABLE = new Set(['ER_LOCK_DEADLOCK', 'ER_LOCK_WAIT_TIMEOUT', 'ER_DUP_ENTRY']);

export class DisciplineAdminError extends Error {
  constructor(status, code, message) {
    super(message);
    this.name = 'DisciplineAdminError';
    this.status = status;
    this.code = code;
  }
}
function reject(status, code, message) { throw new DisciplineAdminError(status, code, message); }
function requestHash(command) {
  const values = [command.action, command.code, command.name, command.status, command.expectedVersion ?? null];
  return createHash('sha256').update(JSON.stringify(values)).digest('hex');
}
function snapshot(row) {
  return { code: row.code, name: row.name, status: row.status, version: String(row.version) };
}
function result(operationId, discipline, changed) {
  return DisciplineAdminResult.parse({ operationId, discipline, changed });
}
function json(value) { return typeof value === 'string' ? JSON.parse(value) : value; }

async function mutateInTransaction(conn, command, actorUid, hash) {
  // The catalogue is bounded by the directory contract. A locking read in id
  // order serialises its writers and, under REPEATABLE READ, protects the
  // insert gap as well. A club writer can lock a discipline row independently.
  // Budget per transaction: at most 65 catalogue rows, one receipt and one
  // indexed re-read on creation; at most one catalogue write and one audit.
  const [rows] = await conn.query(`SELECT CAST(id AS CHAR) AS id, code, name, status, CAST(version AS CHAR) AS version
    FROM ms_disciplines ORDER BY id LIMIT ${MAX_DISCIPLINES + 1} FOR UPDATE`);
  const [[receipt]] = await conn.execute(`SELECT actor_uid, request_hash, changed, after_values
    FROM ms_discipline_changes WHERE operation_id = ? FOR UPDATE`, [command.operationId]);
  if (receipt) {
    if (receipt.actor_uid !== actorUid || receipt.request_hash !== hash) {
      reject(409, 'OPERATION_CONFLICT', 'Cet identifiant de modification est déjà utilisé.');
    }
    return result(command.operationId, json(receipt.after_values), Number(receipt.changed) === 1);
  }

  if (rows.length > MAX_DISCIPLINES) reject(409, 'CATALOG_LIMIT', 'Le catalogue dépasse la limite de 64 disciplines.');
  const existing = rows.find(row => row.code === command.code);
  let after;
  let before = null;
  let changed = true;
  let disciplineId;

  if (command.action === 'create') {
    if (existing) reject(409, 'CODE_ALREADY_EXISTS', 'Ce code de discipline est déjà utilisé.');
    if (rows.length >= MAX_DISCIPLINES) reject(409, 'CATALOG_LIMIT', 'Le catalogue a atteint sa limite de 64 disciplines.');
    await conn.execute('INSERT INTO ms_disciplines (code, name, status) VALUES (?, ?, ?)',
      [command.code, command.name, command.status]);
    const [[created]] = await conn.execute(`SELECT CAST(id AS CHAR) AS id, code, name, status, CAST(version AS CHAR) AS version
      FROM ms_disciplines WHERE code = ?`, [command.code]);
    if (!created) throw new Error('Discipline insérée introuvable');
    disciplineId = created.id;
    after = snapshot(created);
  } else {
    if (!existing) reject(404, 'UNKNOWN_DISCIPLINE', 'Cette discipline est introuvable.');
    before = snapshot(existing);
    if (before.version !== command.expectedVersion) {
      reject(409, 'VERSION_CONFLICT', 'La discipline a été modifiée. Actualisez le référentiel avant de réessayer.');
    }
    disciplineId = existing.id;
    changed = before.name !== command.name || before.status !== command.status;
    after = before;
    if (changed) {
      if (before.version === MAX_REVISION) reject(409, 'VERSION_LIMIT', 'La version de cette discipline a atteint sa limite.');
      const [update] = await conn.execute(`UPDATE ms_disciplines SET name = ?, status = ?, version = version + 1,
        updated_at = CURRENT_TIMESTAMP(3) WHERE id = ? AND version = ?`,
      [command.name, command.status, disciplineId, command.expectedVersion]);
      if (update.affectedRows !== 1) reject(409, 'VERSION_CONFLICT', 'La discipline a été modifiée. Actualisez le référentiel avant de réessayer.');
      after = { ...before, name: command.name, status: command.status, version: (BigInt(before.version) + 1n).toString() };
    }
  }

  const response = result(command.operationId, after, changed);
  await conn.execute(`INSERT INTO ms_discipline_changes
    (operation_id, discipline_id, actor_uid, action, request_hash, changed, before_values, after_values)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?)`, [command.operationId, disciplineId, actorUid, command.action,
    hash, Number(changed), before === null ? null : JSON.stringify(before), JSON.stringify(response.discipline)]);
  return response;
}

export function createDisciplineAdminService(pool) {
  async function mutate(input, actorUid) {
    if (typeof actorUid !== 'string' || actorUid.length < 1 || actorUid.length > 128 || actorUid.trim() !== actorUid || /[\p{Cc}]/u.test(actorUid)) {
      reject(403, 'INVALID_ACTOR', 'Identité administrateur invalide.');
    }
    const parsed = DisciplineAdminCommand.safeParse(input);
    if (!parsed.success) reject(400, 'INVALID_INPUT', 'Les données de la discipline sont invalides.');
    const command = parsed.data;
    const hash = requestHash(command);
    for (let attempt = 0; attempt < 3; attempt++) {
      const conn = await pool.getConnection();
      let started = false;
      let destroyed = false;
      try {
        await conn.query('SET TRANSACTION ISOLATION LEVEL REPEATABLE READ');
        await conn.beginTransaction();
        started = true;
        const response = await mutateInTransaction(conn, command, actorUid, hash);
        await conn.commit();
        return response;
      } catch (error) {
        if (started) {
          try { await conn.rollback(); } catch { destroyed = true; conn.destroy(); throw error; }
        }
        // A duplicate or an InnoDB lock conflict may be caused by another
        // delivery of this operation. The next transaction checks its receipt.
        if (!RETRYABLE.has(error?.code)) throw error;
        if (attempt === 2) reject(503, 'RETRY_LATER', 'Le catalogue est occupé. Réessayez la même modification.');
      } finally { if (!destroyed) conn.release(); }
    }
  }
  return { mutate };
}
