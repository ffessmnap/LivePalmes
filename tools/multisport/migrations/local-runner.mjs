import { strict as assert } from 'node:assert';
import { migrations, sha256 } from './catalog.mjs';

// Only the freshly provisioned fixture is supported by this runner.
async function assertFixture(connection, identity) {
  assert.match(identity.database, /^lp_ms_fixture_[a-f0-9]{32}$/);
  const [[server]] = await connection.query('SELECT DATABASE() AS db, @@server_uuid AS uuid, @@datadir AS datadir, @@port AS port, @@version AS version');
  assert.equal(server.db, identity.database);
  assert.equal(server.uuid, identity.uuid);
  assert.equal(server.datadir.replaceAll('\\', '/').replace(/\/$/, '').toLowerCase(),
    identity.datadir.replaceAll('\\', '/').replace(/\/$/, '').toLowerCase());
  assert.equal(Number(server.port), identity.port);
  assert.match(server.version, /^(8\.4\.|9\.)/);
}

async function signatures(connection, migration) {
  const shapes = [];
  for (const table of migration.tables) {
    const [[row]] = await connection.query('SHOW CREATE TABLE `' + table + '`');
    shapes.push(row['Create Table'].replace(/ AUTO_INCREMENT=\d+/g, ''));
  }
  return sha256(shapes.join('\n'));
}

async function locked(connection, identity, action) {
  await assertFixture(connection, identity);
  const lock = 'ms:' + identity.database;
  const [[result]] = await connection.execute('SELECT GET_LOCK(?, 0) AS acquired', [lock]);
  assert.equal(Number(result.acquired), 1, 'Migration simultanée');
  try {
    return await action();
  } finally {
    await connection.execute('SELECT RELEASE_LOCK(?)', [lock]);
  }
}

function selection({previews = false, adminWithoutProjection = false} = {}) {
  if (adminWithoutProjection) {
    assert(previews, 'Le journal administration exige les objets R11');
    return migrations.filter(migration=>migration.id !== '003-r12-preview');
  }
  return previews ? migrations : migrations.filter(migration=>migration.stage==='initial');
}

async function ledger(connection, selected) {
  await connection.query(`CREATE TABLE IF NOT EXISTS ms_schema_migrations (
    id VARCHAR(64) COLLATE utf8mb4_0900_bin PRIMARY KEY,
    checksum CHAR(64) NOT NULL,
    stage VARCHAR(16) NOT NULL,
    state VARCHAR(16) NOT NULL,
    schema_hash CHAR(64) NULL,
    completed_at DATETIME(3) NULL
  ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_bin`);
  const [rows] = await connection.query('SELECT * FROM ms_schema_migrations ORDER BY id');
  for (const [index, row] of rows.entries()) {
    const migration = selected[index];
    assert.equal(row.id, migration?.id, 'Historique de migrations incohérent');
    assert.equal(row.checksum, migration.hash, 'Migration modifiée');
    assert.equal(row.stage, migration.stage);
    assert.equal(row.state, 'applied', 'DDL interrompue : recréer la fixture après diagnostic');
    assert.equal(row.schema_hash, await signatures(connection, migration), 'Dérive du schéma');
  }
  return rows;
}

async function applyMigration(connection, migration) {
  const placeholders = migration.tables.map(() => '?').join(',');
  const [collision] = await connection.execute(
    'SELECT TABLE_NAME FROM information_schema.TABLES WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME IN (' + placeholders + ')',
    migration.tables);
  assert.equal(collision.length, 0, 'Collision avec un objet existant');
  await connection.execute('INSERT INTO ms_schema_migrations (id, checksum, stage, state) VALUES (?,?,?,?)',
    [migration.id, migration.hash, migration.stage, 'applying']);
  for (const sql of migration.create) await connection.query(sql);
  await connection.execute('UPDATE ms_schema_migrations SET state = ?, schema_hash = ?, completed_at = UTC_TIMESTAMP(3) WHERE id = ?',
    ['applied', await signatures(connection, migration), migration.id]);
}

export async function applyLocal(connection, identity, options = {}) {
  return locked(connection, identity, async () => {
    const selected = selection(options);
    const rows = await ledger(connection, selected);
    assert(rows.length <= selected.length, 'Prévisualisations présentes : sélection incohérente');
    const applied = [];
    for (const migration of selected.slice(rows.length)) {
      await applyMigration(connection, migration);
      applied.push(migration.id);
    }
    return applied;
  });
}

// Rehearse the exact RECETTE order: 001+002+004+005+006+007, then 003.
// This remains restricted to an identified disposable MySQL fixture.
export async function applyDeferredClubProjectionLocal(connection, identity) {
  return locked(connection, identity, async () => {
    const projection = migrations.find(migration => migration.id === '003-r12-preview');
    const withoutProjection = selection({previews:true,adminWithoutProjection:true});
    const [existing] = await connection.query('SELECT id FROM ms_schema_migrations ORDER BY id');
    if (existing.some(row => row.id === projection.id)) {
      const verified = await ledger(connection, migrations);
      assert.equal(verified.length, migrations.length, 'Prévisualisations incomplètes');
      return [];
    }
    const verified = await ledger(connection, withoutProjection);
    assert.equal(verified.length, withoutProjection.length, 'Prévisualisations RECETTE incomplètes');
    await applyMigration(connection, projection);
    assert.equal((await ledger(connection, migrations)).length, migrations.length);
    return [projection.id];
  });
}

export async function rollbackLocal(connection, identity, {adminWithoutProjection = false} = {}) {
  return locked(connection, identity, async () => {
    const rows = await ledger(connection, selection({previews:true,adminWithoutProjection}));
    for (const row of rows.toReversed()) {
      const migration = migrations.find(item => item.id === row.id);
      await connection.execute('UPDATE ms_schema_migrations SET state = ? WHERE id = ?', ['rolling_back', row.id]);
      for (const sql of migration.rollback) await connection.query(sql);
      await connection.execute('DELETE FROM ms_schema_migrations WHERE id = ?', [row.id]);
    }
    await connection.query('DROP TABLE ms_schema_migrations');
  });
}
