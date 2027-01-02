import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { mkdirSync, mkdtempSync, rmSync, existsSync } from 'node:fs';
import { createServer } from 'node:net';
import { join, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { setTimeout as delay } from 'node:timers/promises';
import mysql from 'mysql2/promise';
import { applyDeferredClubProjectionLocal, applyLocal, rollbackLocal } from '../migrations/local-runner.mjs';
import { checkRecipeMigrations } from '../apps/server/test-recipe.mjs';
import { exerciseDisciplineAdmin } from './discipline-admin-mysql.mjs';
import { exerciseClubAdminFixture } from './club-admin-fixture.mjs';
import { exerciseAccessAdminFixture } from './access-admin-fixture.mjs';
import { exerciseAccessWorkflowsFixture } from './access-workflows-fixture.mjs';
import { exerciseClubSpaceFixture } from './club-space-fixture.mjs';
import { exerciseClubTerritoryFixture } from './club-territory-mysql-fixture.mjs';
import { exercisePeopleFixture } from './people-fixture.mjs';

const local = fileURLToPath(new URL('../.local/', import.meta.url));
const basedir = process.env.LP_MS_LOCAL_MYSQL_BASEDIR || join(local, 'mysql-9.7.4-winx64');
const binary = join(basedir, 'bin', 'mysqld.exe');
assert(existsSync(binary), 'Installer le binaire MySQL 9.7.4 dans .local/mysql-9.7.4-winx64');
// A local Windows temporary root avoids database files being held by synced folders.
const fixtureRoot = resolve(process.env.LP_MS_LOCAL_MYSQL_FIXTURE_ROOT || local);
mkdirSync(fixtureRoot, { recursive: true });
const datadir = mkdtempSync(join(fixtureRoot, 'fixture-'));
const database = 'lp_ms_fixture_' + randomUUID().replaceAll('-', '');
const socket = createServer();
await new Promise((resolve, reject) => {
  socket.once('error', reject);
  socket.listen(0, '127.0.0.1', resolve);
});
const port = socket.address().port;
await new Promise(resolve => socket.close(resolve));

const baseArgs = ['--no-defaults', '--basedir=' + basedir, '--datadir=' + datadir];
let server;
let db;
try {
  const initialized = spawnSync(binary, [...baseArgs, '--initialize-insecure'], { encoding: 'utf8', windowsHide: true });
  assert.equal(initialized.status, 0, initialized.stderr || 'Initialisation MySQL impossible');
  server = spawn(binary, [...baseArgs, '--bind-address=127.0.0.1', '--port=' + port,
    '--mysqlx=OFF', '--skip-log-bin', '--console'], { windowsHide: true, stdio: ['ignore', 'ignore', 'pipe'] });
  let diagnostics = '';
  server.stderr.on('data', data => { diagnostics += data.toString(); });
  const config = { host: '127.0.0.1', port, user: 'root', password: '',
    supportBigNumbers: true, bigNumberStrings: true, dateStrings: true, connectTimeout: 1000 };
  for (let attempt = 0; attempt < 60 && !db && server.exitCode === null; attempt++) {
    try { db = await mysql.createConnection(config); } catch { await delay(500); }
  }
  assert(db, diagnostics || 'Impossible de joindre le serveur de fixture');
  const [[serverIdentity]] = await db.query('SELECT @@datadir AS datadir, @@port AS port, @@server_uuid AS uuid, @@version AS version');
  assert.equal(resolve(serverIdentity.datadir).toLowerCase(), resolve(datadir).toLowerCase());
  assert.equal(Number(serverIdentity.port), port);
  assert.match(serverIdentity.version, /^9\.7\.4/);
  await db.query('SET SESSION time_zone = "+00:00", SESSION sql_mode = "STRICT_ALL_TABLES,NO_ZERO_DATE,NO_ZERO_IN_DATE"');
  await db.query('CREATE DATABASE `' + database + '`');
  await db.changeUser({ database });
  await db.query('SET SESSION time_zone = "+00:00", SESSION sql_mode = "STRICT_ALL_TABLES,NO_ZERO_DATE,NO_ZERO_IN_DATE"');
  const identity = { database, uuid: serverIdentity.uuid, datadir, port };
  const q = async (sql, args = []) => (await db.execute(sql, args))[0];
  const rejects = (sql, args) => assert.rejects(() => q(sql, args), error => ['ER_DUP_ENTRY', 'ER_NO_REFERENCED_ROW_2', 'ER_ROW_IS_REFERENCED_2', 'ER_CHECK_CONSTRAINT_VIOLATED', 'ER_DATA_TOO_LONG'].includes(error.code));

  await q('CREATE TABLE clubs (num_club INT PRIMARY KEY, nom_club VARCHAR(100), comite_club INT) ENGINE=InnoDB');
  await q("INSERT INTO clubs VALUES (587, 'Club natif fictif', 12)");
  await assert.rejects(applyLocal(db, { ...identity, database: 'nap_prod' }));
  assert.deepEqual(await applyLocal(db, identity), ['001-r10']);
  assert.deepEqual(await applyLocal(db, identity), []);
  const initialTables = await q("SELECT TABLE_NAME FROM information_schema.TABLES WHERE TABLE_SCHEMA=DATABASE() AND TABLE_NAME LIKE 'ms_%'");
  assert.equal(initialTables.length, 15);
  assert(!initialTables.some(row => row.TABLE_NAME === 'ms_club_disciplines'));
  console.log('R10 : 14 tables métier/techniques + journal de migrations, réexécution vide.');

  await q("INSERT INTO ms_disciplines (id,code,name) VALUES (1,'NAP','NAP'),(2,'PSP','PSP')");
  await q("INSERT INTO ms_territories (id,code,name,type) VALUES (1,'COR','Corse','region'),(2,'NC','Nouvelle-Calédonie','region')");
  await q("INSERT INTO ms_territory_source_ids (territory_id,source_system,source_code,verified_at) VALUES (1,'NAP_PORTAL','12',UTC_TIMESTAMP(3)),(2,'NAP_NATIVE','12',UTC_TIMESTAMP(3))");
  assert.deepEqual((await q("SELECT territory_id FROM ms_territory_source_ids WHERE source_system='NAP_NATIVE' AND source_code='12'"))[0], { territory_id: '2' });
  await rejects("INSERT INTO ms_territory_source_ids (territory_id,source_system,source_code,verified_at) VALUES (1,'NAP_NATIVE','12',UTC_TIMESTAMP(3))");
  await q("INSERT INTO ms_seasons (start_year,label,start_date,end_date,status) VALUES (2026,'2026-2027','2026-09-01','2027-08-31','current')");
  await rejects("INSERT INTO ms_seasons (start_year,label,start_date,end_date,status) VALUES (2027,'2027-2028','2027-09-01','2028-08-31','current')");
  await rejects("INSERT INTO ms_seasons (start_year,label,start_date,end_date,status) VALUES (2027,'2027-2028','2027-09-02','2028-08-31','planned')");
  await q("INSERT INTO ms_clubs (id,official_name,territory_id) VALUES (9007199254740993,'Club commun fictif',2),(9007199254740994,'Club PSP fictif',1)");
  assert.equal((await q('SELECT id FROM ms_clubs ORDER BY id LIMIT 1'))[0].id, '9007199254740993');
  assert.equal((await q('SELECT public_email FROM ms_clubs ORDER BY id LIMIT 1'))[0].public_email, 0);
  await rejects("INSERT INTO ms_clubs (official_name,structure_status) VALUES ('Invalide','active-nap')");
  await q("INSERT INTO ms_club_federal_registrations (club_id,federation_code,number_raw,number_normalized,source_system,confirmed_at) VALUES (9007199254740993,'FFESSM','01-0023','01-0023','FICTIF',UTC_TIMESTAMP(3))");
  await rejects("INSERT INTO ms_club_federal_registrations (club_id,federation_code,number_raw,number_normalized,source_system,confirmed_at) VALUES (9007199254740994,'FFESSM','01-0023','01-0023','FICTIF',UTC_TIMESTAMP(3))");
  await q("INSERT INTO ms_club_source_ids (id,club_id,source_system,source_entity,source_id,confirmed_at) VALUES (1,9007199254740993,'NAP','clubs','587',UTC_TIMESTAMP(3)),(2,9007199254740994,'FICTIF','clubs','587',UTC_TIMESTAMP(3))");
  await rejects("INSERT INTO ms_club_source_ids (club_id,source_system,source_entity,source_id,confirmed_at) VALUES (9007199254740994,'NAP','clubs','587',UTC_TIMESTAMP(3))");
  await rejects('DELETE FROM ms_clubs WHERE id=9007199254740993');

  await q("INSERT INTO ms_accounts (firebase_uid,status) VALUES ('FICTIF','active')");
  await q("INSERT INTO ms_role_profiles (code) VALUES ('test_club')");
  await q("INSERT INTO ms_role_profile_versions (role_code,version,approved_at) VALUES ('test_club',1,UTC_TIMESTAMP(3))");
  const grant = "INSERT INTO ms_access_grants (account_uid,role_code,role_version,scope_type,club_id,discipline_id,status,effective_at) VALUES ('FICTIF','test_club',1,'club',9007199254740993,?,'active',UTC_TIMESTAMP(3))";
  await q(grant, [null]);
  await rejects(grant, [null]);
  await rejects(grant, [1]);
  const operation = "INSERT INTO ms_sync_operations (operation_id,entity_type,entity_ref_type,entity_ref,entity_version,target_system,operation_kind,payload_hash,payload,available_at) VALUES (?,'club','bigint',?,1,'NAP','projection',REPEAT('a',64),JSON_OBJECT(),UTC_TIMESTAMP(3))";
  await q(operation, ['d3bc1502-3db6-4d05-ac85-12e4b8824d33', '18446744073709551615']);
  await rejects(operation, ['d3bc1502-3db6-4d05-ac85-12e4b8824d34', '18446744073709551615']);
  await rejects(operation, ['d3bc1502-3db6-4d05-ac85-12e4b8824d34', '18446744073709551616']);
  console.log('Identifiants, territoire source, saisons, unicités, FK, visibilité et portée de droit contrôlés.');

  assert.deepEqual(await applyLocal(db, identity, { previews: true }), ['002-r11-preview','003-r12-preview','004-r13-discipline-admin','005-r15-access-admin','006-r15-access-workflows','007-r16-people']);
  assert.deepEqual(await applyLocal(db, identity, { previews: true }), []);
  await q("INSERT INTO ms_club_disciplines (club_id,discipline_id,federal_practice,operational_status) VALUES (9007199254740994,2,'yes','active')");
  const batch = "INSERT INTO ms_federal_import_batches (id,source_system,source_ref,content_hash,format_version,status) VALUES (?,'FICTIF','fixture',REPEAT('a',64),'1','preview')";
  await q(batch, [1]);
  await rejects(batch, [2]);
  const sourceRow = "INSERT INTO ms_federal_import_rows (batch_id,source_row_number,raw_data,outcome,review_status) VALUES (1,1,JSON_OBJECT('number','01-0023'),'review','pending')";
  await q(sourceRow);
  await rejects(sourceRow);
  await rejects("INSERT INTO ms_club_discipline_contacts (club_id,discipline_id,function_label) VALUES (9007199254740994,1,'contact fictif')");
  await rejects("INSERT INTO ms_nap_club_projection (club_id,native_reference_id) VALUES (9007199254740994,1)");
  await rejects("INSERT INTO ms_nap_club_projection (club_id,native_reference_id) VALUES (9007199254740994,2)");
  await q("INSERT INTO ms_nap_club_projection (club_id,native_reference_id,last_confirmed_version,last_native_fingerprint,state,confirmed_at) VALUES (9007199254740993,1,1,REPEAT('a',64),'confirmed',UTC_TIMESTAMP(3))");
  console.log('Prévisualisations R11/R12 : activation PSP seule et projection native liée au bon club/source.');

  const adminPool = mysql.createPool({...config,database,connectionLimit:4});
  try {
    await exerciseDisciplineAdmin(adminPool);
    const accessResult = await exerciseAccessAdminFixture(adminPool, identity);
    assert.equal(accessResult.nativeUnchanged,true);
    console.log('Administration habilitations MySQL : '+accessResult.operations+' opérations journalisées, table native inchangée.');
    await exerciseAccessWorkflowsFixture(adminPool,identity);
    await exerciseClubSpaceFixture(adminPool,identity);
    console.log('Espace club MySQL : périmètres, provenance, invitations et sérialisation des habilitations vérifiés.');
    console.log('Demandes, invitations et annuaire régional MySQL : étanchéité des périmètres et journalisation vérifiées.');
    const peopleResult = await exercisePeopleFixture(adminPool, identity);
    assert.equal(peopleResult.nativeUnchanged,true);
    console.log('Personnes et licences MySQL : '+peopleResult.operations+' opérations journalisées, table native inchangée.');
    const clubsResult = await exerciseClubAdminFixture(adminPool, identity);
    assert.equal(clubsResult.nativeUnchanged,true);
    console.log('Administration clubs MySQL : '+clubsResult.operations+' opérations journalisées, table native inchangée.');
    assert.equal((await exerciseClubTerritoryFixture(adminPool,identity)).nativeUnchanged,true);
    console.log('Territoires des clubs : correction, autorité, concurrence, fallback NAP et journal vérifiés.');
  } finally { await adminPool.end(); }

  await q("ALTER TABLE ms_clubs ADD COLUMN fixture_drift INT NULL");
  await assert.rejects(applyLocal(db, identity, { previews: true }), /Dérive/);
  await q("ALTER TABLE ms_clubs DROP COLUMN fixture_drift");
  await rollbackLocal(db, identity);
  assert.deepEqual(await q("SELECT num_club,nom_club FROM clubs"), [{ num_club: 587, nom_club: 'Club natif fictif' }]);
  const after = await q("SELECT TABLE_NAME FROM information_schema.TABLES WHERE TABLE_SCHEMA=DATABASE()");
  assert.deepEqual(after.map(row => row.TABLE_NAME), ['clubs']);
  assert.deepEqual(await applyLocal(db,identity),['001-r10']);
  await assert.rejects(applyDeferredClubProjectionLocal(db,identity), /incomplètes/);
  const targeted={previews:true,adminWithoutProjection:true};
  assert.deepEqual(await applyLocal(db,identity,targeted),['002-r11-preview','004-r13-discipline-admin','005-r15-access-admin','006-r15-access-workflows','007-r16-people']);
  assert.deepEqual(await applyLocal(db,identity,targeted),[]);
  const [targetedRows]=await db.query('SELECT id FROM ms_schema_migrations ORDER BY id');
  assert.deepEqual(targetedRows.map(row=>row.id),['001-r10','002-r11-preview','004-r13-discipline-admin','005-r15-access-admin','006-r15-access-workflows','007-r16-people']);
  assert.equal((await q("SELECT TABLE_NAME FROM information_schema.TABLES WHERE TABLE_SCHEMA=DATABASE() AND TABLE_NAME='ms_nap_club_projection'")).length,0);
  // Rehearse a populated 007 database, rather than only the empty tables.
  await q("INSERT INTO ms_clubs(id,official_name,short_name) VALUES (19,'Club test projection','CTP')");
  await q("INSERT INTO ms_club_source_ids(club_id,source_system,source_entity,source_id,confirmed_at) VALUES (19,'NAP','clubs','587',UTC_TIMESTAMP(3))");
  await q("INSERT INTO ms_people(id,public_id,first_name,last_name,identity_status) VALUES (21,'ad457b09-8852-4840-811e-1de3c0e8a511','Prénom fictif','Nom fictif','incomplete')");
  await q("INSERT INTO ms_federal_licenses(person_id,license_number_raw,license_number_normalized) VALUES (21,'Z-99-987654321','Z-99-987654321')");
  const [beforeLate]=await db.query('SELECT id,checksum,state,schema_hash FROM ms_schema_migrations ORDER BY id');
  const beforeCommonLate={clubs:await q('SELECT * FROM ms_clubs ORDER BY id'),sources:await q('SELECT * FROM ms_club_source_ids ORDER BY id'),people:await q('SELECT * FROM ms_people ORDER BY id'),licenses:await q('SELECT * FROM ms_federal_licenses ORDER BY person_id')};
  const [nativeBeforeLate]=await db.query('SELECT * FROM clubs ORDER BY num_club');
  assert.deepEqual(await applyDeferredClubProjectionLocal(db,identity),['003-r12-preview']);
  assert.deepEqual(await applyDeferredClubProjectionLocal(db,identity),[]);
  const [afterLate]=await db.query('SELECT id,checksum,state,schema_hash FROM ms_schema_migrations ORDER BY id');
  assert.deepEqual(afterLate.filter(row=>row.id!=='003-r12-preview'),beforeLate);
  checkRecipeMigrations(afterLate,{admin:true,access:true,workflows:true,people:true,clubProjection:true});
  assert.deepEqual(await q('SELECT * FROM ms_nap_club_projection'),[]);
  assert.deepEqual(await q('SELECT * FROM ms_clubs ORDER BY id'),beforeCommonLate.clubs);
  assert.deepEqual(await q('SELECT * FROM ms_club_source_ids ORDER BY id'),beforeCommonLate.sources);
  assert.deepEqual(await q('SELECT * FROM ms_people ORDER BY id'),beforeCommonLate.people);
  assert.deepEqual(await q('SELECT * FROM ms_federal_licenses ORDER BY person_id'),beforeCommonLate.licenses);
  assert.deepEqual(await q('SELECT * FROM clubs ORDER BY num_club'),nativeBeforeLate);
  await rollbackLocal(db,identity);
  assert.deepEqual(await q('SELECT * FROM clubs ORDER BY num_club'),nativeBeforeLate);
  console.log('Ordre RECETTE 001+002+004+005+006+007 puis 003 : ajout à vide, empreintes et rejeu vérifiés.');
  await q('CREATE TABLE ms_disciplines (collision INT)');
  await assert.rejects(applyLocal(db, identity), /Collision/);
  await q('DROP TABLE ms_disciplines');
  assert.deepEqual(await applyLocal(db, identity), ['001-r10']);
  await q("UPDATE ms_schema_migrations SET state='applying'");
  await assert.rejects(applyLocal(db, identity), /interrompue/);
  console.log('Rollback, protection de la table native, collision et interruption contrôlés.');
  console.log('MySQL ' + serverIdentity.version + ' : réussite des scénarios isolés.');
} catch (error) {
  console.error(error);
  process.exitCode = 1;
} finally {
  if (db) {
    // Shutdown only after checking this is the server started from the fixture.
    try {
      const [[row]] = await db.query('SELECT @@datadir AS datadir');
      if (resolve(row.datadir).toLowerCase() === resolve(datadir).toLowerCase()) {
        await db.query('SHUTDOWN');
      }
    } catch { /* The connection can close before the SHUTDOWN response. */ }
    await db.end().catch(() => {});
  }
  if (server && server.exitCode === null) {
    await Promise.race([new Promise(resolve => server.once('exit', resolve)), delay(3000)]);
    if (server.exitCode === null) {
      const exited = new Promise(resolve => server.once('exit', resolve));
      server.kill();
      await exited;
    }
  }
  assert(resolve(datadir).startsWith(fixtureRoot + sep) && resolve(datadir).split(sep).at(-1).startsWith('fixture-'));
  try {
    rmSync(datadir, { recursive: true, force: true, maxRetries: 10, retryDelay: 500 });
  } catch (error) {
    console.error('Nettoyage de la fixture à reprendre :', datadir, error.code);
    process.exitCode = 1;
  }
}
