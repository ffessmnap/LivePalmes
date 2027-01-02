import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { createDisciplineAdminService, DisciplineAdminError } from '../apps/server/discipline-admin.mjs';

// Synthetic fixture only. The caller creates and verifies a fresh local MySQL
// database and applies the exact catalogue migrations before calling this suite.
export async function exerciseDisciplineAdmin(pool) {
  const [[identity]] = await pool.query('SELECT DATABASE() AS db, @@datadir AS datadir');
  assert.match(identity.db, /^lp_ms_fixture_[a-f0-9]{32}$/);
  assert.match(identity.datadir, /[\\/]fixture-[^\\/]+[\\/]?$/i);
  const service = createDisciplineAdminService(pool);
  const actor = 'fixture-admin';
  const code = 'FIXTURE_DISCIPLINE';
  const snapshot = async () => (await pool.query("SELECT CAST(id AS CHAR) AS id, code, name, status, CAST(version AS CHAR) AS version FROM ms_disciplines WHERE code IN ('NAP','PSP') ORDER BY id"))[0];
  const nativeDisciplines = await snapshot();
  const [[beforeClubs]] = await pool.query('SELECT COUNT(*) AS count FROM ms_club_disciplines');
  const create = { action:'create', operationId:randomUUID(), code, name:"Discipline d'essai", status:'ouverte' };
  const duplicate = await Promise.all([service.mutate(create, actor), service.mutate(create, actor)]);
  assert.deepEqual(duplicate[0],duplicate[1]);
  assert.equal(duplicate[0].discipline.version,'1');
  const [[firstReceipt]] = await pool.execute('SELECT COUNT(*) AS count FROM ms_discipline_changes WHERE operation_id=?',[create.operationId]);
  assert.equal(Number(firstReceipt.count),1);

  const edit = { action:'update', operationId:randomUUID(), code, name:'Nom modifié', status:'pilote', expectedVersion:'1' };
  const contenders = await Promise.allSettled([service.mutate(edit, actor), service.mutate({ ...edit, operationId:randomUUID(), name:'Autre nom' }, actor)]);
  assert.equal(contenders.filter(item=>item.status==='fulfilled').length,1);
  const conflict = contenders.find(item=>item.status==='rejected');
  assert(conflict.reason instanceof DisciplineAdminError && conflict.reason.code==='VERSION_CONFLICT');
  const winner = contenders.find(item=>item.status==='fulfilled').value;
  assert.equal(winner.discipline.version,'2');
  const noOp = { ...edit, name:winner.discipline.name, status:winner.discipline.status, expectedVersion:'2', operationId:randomUUID() };
  assert.equal((await service.mutate(noOp,actor)).changed,false);
  assert.deepEqual(await service.mutate(create,actor),duplicate[0]);
  await assert.rejects(() => service.mutate(create,'fixture-other-admin'), error=>error.code==='OPERATION_CONFLICT');
  const [[audits]] = await pool.execute('SELECT COUNT(*) AS count FROM ms_discipline_changes WHERE discipline_id=(SELECT id FROM ms_disciplines WHERE code=?)',[code]);
  assert.equal(Number(audits.count),3);

  // Fail exactly the journal insert on a real open transaction and check that
  // its discipline insertion was rolled back by the application.
  const faultyPool = { async getConnection() {
    const connection = await pool.getConnection();
    return {
      query: connection.query.bind(connection), beginTransaction: connection.beginTransaction.bind(connection),
      commit: connection.commit.bind(connection), rollback: connection.rollback.bind(connection), release: connection.release.bind(connection),
      async execute(sql, params) {
        if (sql.startsWith('INSERT INTO ms_discipline_changes')) throw new Error('Fixture journal unavailable');
        return connection.execute(sql,params);
      },
    };
  } };
  const rollbackCommand = { ...create, operationId:randomUUID(), code:'FIXTURE_ROLLBACK' };
  await assert.rejects(() => createDisciplineAdminService(faultyPool).mutate(rollbackCommand,actor),/Fixture journal unavailable/);
  const [[rolledBack]] = await pool.execute('SELECT COUNT(*) AS count FROM ms_disciplines WHERE code=?',[rollbackCommand.code]);
  assert.equal(Number(rolledBack.count),0);
  assert.equal((await service.mutate(rollbackCommand,actor)).discipline.version,'1');
  assert.deepEqual(await snapshot(),nativeDisciplines);
  assert.deepEqual((await pool.query('SELECT COUNT(*) AS count FROM ms_club_disciplines'))[0][0],beforeClubs);
  console.log('Administration disciplines MySQL : création concurrente idempotente, conflit de version, journal atomique, NAP et clubs préservés.');
}
