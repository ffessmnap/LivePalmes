import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { createRequire } from 'node:module';
import test from 'node:test';
import { DisciplineAdminCommand, DisciplineAdminResult } from '@livepalmes/contracts';
import { createDisciplineAdminService, DisciplineAdminError } from '../apps/server/discipline-admin.mjs';

const admin = 'fixture-admin';
const create = (overrides = {}) => ({ action: 'create', operationId: randomUUID(), code: 'FICTIF',
  name: 'Discipline fictive', status: 'preparation', ...overrides });
const update = (overrides = {}) => ({ ...create(), action: 'update', expectedVersion: '1', ...overrides });
const errorCode = code => error => error instanceof DisciplineAdminError && error.code === code;

function fixture(initial = [{ id: '1', code: 'NAP', name: 'NAP', status: 'pilote', version: '1' }]) {
  let state = { disciplines: structuredClone(initial), receipts: [] };
  const calls = [];
  let failJournal = false;
  return {
    calls,
    get state() { return state; },
    failNextJournal() { failJournal = true; },
    pool: { async getConnection() {
      let transaction;
      return {
        async query(sql) {
          calls.push(sql);
          if (sql.startsWith('SET TRANSACTION')) return [[]];
          assert.match(sql, /FROM ms_disciplines ORDER BY id LIMIT 65 FOR UPDATE/);
          return [transaction.disciplines.slice(0, 65)];
        },
        async beginTransaction() { calls.push('BEGIN'); transaction = structuredClone(state); },
        async execute(sql, values) {
          calls.push(sql);
          if (sql.startsWith('SELECT actor_uid')) return [transaction.receipts.filter(r => r.operation_id === values[0])];
          if (sql.startsWith('INSERT INTO ms_disciplines')) {
            transaction.disciplines.push({ id: String(transaction.disciplines.length + 1), code: values[0], name: values[1], status: values[2], version: '1' });
            return [{ affectedRows: 1 }];
          }
          if (sql.startsWith('SELECT CAST(id')) return [transaction.disciplines.filter(r => r.code === values[0])];
          if (sql.startsWith('UPDATE ms_disciplines')) {
            const row = transaction.disciplines.find(r => r.id === values[2] && r.version === values[3]);
            if (!row) return [{ affectedRows: 0 }];
            row.name = values[0]; row.status = values[1]; row.version = (BigInt(row.version) + 1n).toString();
            return [{ affectedRows: 1 }];
          }
          if (sql.startsWith('INSERT INTO ms_discipline_changes')) {
            if (failJournal) { failJournal = false; throw new Error('Audit deliberately unavailable'); }
            const [operation_id, discipline_id, actor_uid, action, request_hash, changed, before_values, after_values] = values;
            transaction.receipts.push({ operation_id, discipline_id, actor_uid, action, request_hash, changed, before_values, after_values });
            return [{ affectedRows: 1 }];
          }
          throw new Error('Unexpected SQL: ' + sql);
        },
        async commit() { calls.push('COMMIT'); state = transaction; },
        async rollback() { calls.push('ROLLBACK'); },
        release() { calls.push('RELEASE'); },
      };
    } },
  };
}

test('validates writes strictly before opening a database connection', async () => {
  const db = fixture(); const service = createDisciplineAdminService(db.pool);
  const canonical = create({ name: '  Discipline fictive  ' });
  assert.equal(DisciplineAdminCommand.parse(canonical).name, 'Discipline fictive');
  const commonjs = createRequire(import.meta.url)('@livepalmes/contracts');
  assert.deepEqual(commonjs.DisciplineAdminCommand.parse(canonical), DisciplineAdminCommand.parse(canonical));
  for (const payload of [create({ expectedVersion: '1' }), create({ actorUid: 'spoof' }), create({ code: 'lower' }),
    create({ name: ' ' }), create({ name: 'A\u0000B' }), create({ status: 'active' }), create({ operationId: 'invalid' }),
    update({ expectedVersion: '01' }), update({ expectedVersion: '18446744073709551616' }), update({ expectedVersion: undefined })]) {
    await assert.rejects(() => service.mutate(payload, admin), errorCode('INVALID_INPUT'));
  }
  await assert.rejects(() => service.mutate(create(), ''), errorCode('INVALID_ACTOR'));
  assert.deepEqual(db.calls, []);
});

test('creates, modifies and safely replays an exact idempotent request with audited before/after values', async () => {
  const db = fixture(); const service = createDisciplineAdminService(db.pool);
  const command = create();
  const first = await service.mutate(command, admin);
  assert.deepEqual(first, { operationId: command.operationId, discipline: { code: 'FICTIF', name: 'Discipline fictive', status: 'preparation', version: '1' }, changed: true });
  assert.deepEqual(DisciplineAdminResult.parse(first), first);
  const changed = await service.mutate(update({ name: 'Nouveau nom', status: 'ouverte' }), admin);
  assert.equal(changed.discipline.version, '2');
  assert.deepEqual(await service.mutate({ name: command.name, ...command }, admin), first);
  assert.equal(db.state.receipts.length, 2);
  assert.equal(db.state.receipts[0].before_values, null);
  assert.equal(JSON.parse(db.state.receipts[1].before_values).version, '1');
  assert.equal(JSON.parse(db.state.receipts[1].after_values).version, '2');
  assert.equal(db.state.receipts[1].actor_uid, admin);
  assert.deepEqual(db.state.disciplines[0], { id: '1', code: 'NAP', name: 'NAP', status: 'pilote', version: '1' });
  assert.equal(db.calls.filter(call => call === 'COMMIT').length, 3);
  assert.equal(db.calls.filter(call => call === 'RELEASE').length, 3);
  const writes = db.calls.filter(call => /^(INSERT|UPDATE|DELETE)/.test(call));
  assert(writes.every(call => /^(INSERT INTO ms_discipline_changes|INSERT INTO ms_disciplines|UPDATE ms_disciplines)/.test(call)));
});

test('rejects duplicate codes, stale versions, mismatched receipt ownership and unknown disciplines', async () => {
  const db = fixture(); const service = createDisciplineAdminService(db.pool);
  const command = create(); await service.mutate(command, admin);
  await assert.rejects(() => service.mutate(create(), admin), errorCode('CODE_ALREADY_EXISTS'));
  await assert.rejects(() => service.mutate(update({ expectedVersion: '2' }), admin), errorCode('VERSION_CONFLICT'));
  await assert.rejects(() => service.mutate({ ...command, name: 'Autre nom' }, admin), errorCode('OPERATION_CONFLICT'));
  await assert.rejects(() => service.mutate(command, 'autre-admin'), errorCode('OPERATION_CONFLICT'));
  await assert.rejects(() => service.mutate(update({ code: 'ABSENT' }), admin), errorCode('UNKNOWN_DISCIPLINE'));
  assert.equal(db.state.receipts.length, 1);
  assert.equal(db.calls.filter(call => call === 'ROLLBACK').length, 5);
});

test('records a no-op without version bump and preserves integers above safe JavaScript range', async () => {
  const db = fixture([{ id: '9007199254740993', code: 'FICTIF', name: 'Discipline fictive', status: 'preparation', version: '9007199254740993' }]);
  const service = createDisciplineAdminService(db.pool);
  const same = update({ expectedVersion: '9007199254740993' });
  assert.equal((await service.mutate(same, admin)).changed, false);
  const changed = await service.mutate(update({ expectedVersion: same.expectedVersion, status: 'pilote' }), admin);
  assert.equal(changed.discipline.version, '9007199254740994');
  assert.deepEqual(await service.mutate(same, admin), { operationId: same.operationId,
    discipline: { code: 'FICTIF', name: 'Discipline fictive', status: 'preparation', version: same.expectedVersion }, changed: false });
});

test('rolls back a catalogue change if journal insertion fails and permits a retry', async () => {
  const db = fixture(); const service = createDisciplineAdminService(db.pool); const command = create();
  db.failNextJournal();
  await assert.rejects(() => service.mutate(command, admin), /Audit deliberately unavailable/);
  assert.equal(db.state.disciplines.length, 1); assert.equal(db.state.receipts.length, 0);
  assert.equal((await service.mutate(command, admin)).changed, true);
  assert.equal(db.state.disciplines.length, 2); assert.equal(db.state.receipts.length, 1);
});

test('keeps the existing directory limit', async () => {
  const db = fixture(Array.from({ length: 64 }, (_, i) => ({ id: String(i + 1), code: 'D' + i, name: 'Fixture ' + i, status: 'preparation', version: '1' })));
  const service = createDisciplineAdminService(db.pool);
  await assert.rejects(() => service.mutate(create(), admin), errorCode('CATALOG_LIMIT'));
  assert.equal(db.state.disciplines.length, 64);
  assert.equal(db.state.receipts.length, 0);
});

test('discards a broken SQL connection when rollback cannot complete', async()=>{
  const db=fixture();
  db.failNextJournal();
  const pool={async getConnection(){
    const conn=await db.pool.getConnection();
    conn.rollback=async()=>{throw new Error('Fixture connection lost');};
    conn.destroy=()=>db.calls.push('DESTROY');
    return conn;
  }};
  await assert.rejects(createDisciplineAdminService(pool).mutate(create(),admin),/Audit deliberately unavailable/);
  assert(db.calls.includes('DESTROY'));
  assert(!db.calls.includes('RELEASE'));
});
