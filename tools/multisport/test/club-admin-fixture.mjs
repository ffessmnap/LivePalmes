import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { resolve } from 'node:path';
import { createClubAdminService, ClubAdminError } from '../apps/server/club-admin.mjs';

// Exercise the real MySQL service only after the caller has created and checked
// its disposable localhost fixture. The explicit identity prevents accidental
// reuse against an existing application database.
export async function exerciseClubAdminFixture(pool, expected) {
  const query = async (sql,args=[]) => (await pool.execute(sql,args))[0];
  const [[server]] = await pool.query('SELECT DATABASE() AS db,@@datadir AS datadir,@@port AS port,@@server_uuid AS uuid');
  assert.match(server.db,/^lp_ms_fixture_[a-f0-9]{32}$/);
  assert.equal(server.db,expected.database);
  assert.equal(server.uuid,expected.uuid);
  assert.equal(Number(server.port),expected.port);
  assert.equal(resolve(server.datadir).toLowerCase(),resolve(expected.datadir).toLowerCase());
  const actor = 'CLUB-FIXTURE-ADMIN';
  const clubId = '9007199254740891';
  const secondId = '9007199254740892';
  const disciplineCode = 'CLUB_FIXTURE_OPEN';
  const draftCode = 'CLUB_FIXTURE_PREP';
  const nativeBefore = await query('SELECT * FROM clubs ORDER BY num_club');
  const reason = code => error => error instanceof ClubAdminError && error.code === code;
  const body = (expectedVersion,fields,operationId=randomUUID()) => ({action:'update',operationId,expectedVersion,fields});
  const action = (expectedVersion,disciplineCode,target) => ({action:'discipline',operationId:randomUUID(),expectedVersion,disciplineCode,target});
  const service = createClubAdminService(pool);
  await query("INSERT INTO ms_clubs (id,official_name,short_name,country_code,city,city_search,structure_status) VALUES (?,'Club fictif 1','FIC1','FR','Avant','AVANT','active'),(?,'Club fictif 2','FIC2','FR','Avant','AVANT','active')",[clubId,secondId]);
  await query("INSERT INTO ms_club_federal_registrations (club_id,federation_code,number_raw,number_normalized,source_system,confirmed_at) VALUES (?,'FFESSM','FIXTURE-123','FIXTURE-123','FICTIF',UTC_TIMESTAMP(3))",[clubId]);
  await query("INSERT INTO ms_club_source_ids (club_id,source_system,source_entity,source_id,confirmed_at) VALUES (?,'NAP','clubs','987654321',UTC_TIMESTAMP(3))",[clubId]);
  await query("INSERT INTO ms_club_field_provenance (club_id,field_code,source_type,confirmed_at,club_version) VALUES (?,'city','federal_import',UTC_TIMESTAMP(3),1)",[clubId]);
  await query("INSERT INTO ms_disciplines (code,name,status) VALUES (?,'Discipline ouverte fictive','ouverte'),(?,'Discipline en préparation fictive','preparation')",[disciplineCode,draftCode]);
  const [discipline] = await query('SELECT id FROM ms_disciplines WHERE code=?',[disciplineCode]);
  const disciplineId = String(discipline.id);
  await query('CREATE TABLE ms_fixture_active_entries (club_id BIGINT UNSIGNED NOT NULL, discipline_id BIGINT UNSIGNED NOT NULL,competition_id VARCHAR(40) NOT NULL,name VARCHAR(100) NOT NULL, competition_state VARCHAR(20) NOT NULL, entry_state VARCHAR(20) NOT NULL, PRIMARY KEY(club_id,discipline_id,competition_id), FOREIGN KEY(club_id) REFERENCES ms_clubs(id), FOREIGN KEY(discipline_id) REFERENCES ms_disciplines(id)) ENGINE=InnoDB');
  try {
    const source = {transactional:true,supports:code=>code===disciplineCode,async check(conn,ids) {
      const [rows] = await conn.execute("SELECT competition_id AS competitionId,name FROM ms_fixture_active_entries WHERE club_id=? AND discipline_id=? AND competition_state IN ('future','in_progress') AND entry_state='active' ORDER BY competition_id LIMIT 21",[ids.clubId,ids.disciplineId]);
      return {complete:rows.length<=20,blockingCompetitions:rows.slice(0,20)};
    }};
    const checkedService = createClubAdminService(pool,{engagementSource:source});
    const initial = await service.detail(clubId);
    assert.equal(initial.napReferenced,true); assert.equal(initial.shortName,'FIC1');
    assert.equal(initial.disciplines.find(d=>d.code===disciplineCode).activationAllowed,true);
    const patch = body('1',{city:'Évry-sur-Seine',streetAddress:'12 Rue fictive',publicAddress:true,generalEmail:'club@example.test',website:'https://club.example.test'});
    const first = await service.mutate(clubId,patch,actor);
    assert.equal(first.version,'2'); assert.equal(first.changed,true);
    const after = await service.detail(clubId);
    assert.equal(after.city,'Évry-sur-Seine'); assert.equal(after.contacts.streetAddress,'12 Rue fictive');
    assert.equal(after.visibility.publicAddress,true); assert.equal(after.federalNumber,'FIXTURE-123');
    assert.deepEqual((await query('SELECT official_name,short_name,city_search FROM ms_clubs WHERE id=?',[clubId]))[0],{official_name:'Club fictif 1',short_name:'FIC1',city_search:'EVRY SUR SEINE'});
    const cityProvenance = (await query("SELECT source_type,source_ref,approved_by_uid,club_version FROM ms_club_field_provenance WHERE club_id=? AND field_code='city'",[clubId]))[0];
    assert.deepEqual(cityProvenance,{source_type:'national',source_ref:patch.operationId,approved_by_uid:actor,club_version:'2'});
    assert.deepEqual(await service.mutate(clubId,patch,actor),{...first,replayed:true});
    await assert.rejects(service.mutate(clubId,{...patch,fields:{city:'Autre'}},actor),reason('operation_conflict'));
    await assert.rejects(service.mutate(clubId,patch,'CLUB-FIXTURE-OTHER'),reason('operation_conflict'));
    await assert.rejects(service.mutate(secondId,patch,actor),reason('operation_conflict'));
    const same = body('2',{city:'Évry-sur-Seine'});
    const noChange = await service.mutate(clubId,same,actor);
    assert.equal(noChange.version,'3'); assert.equal(noChange.changed,false);
    assert.deepEqual(await service.mutate(clubId,same,actor),{...noChange,replayed:true});
    assert.equal((await query("SELECT club_version FROM ms_club_field_provenance WHERE club_id=? AND field_code='city'",[clubId]))[0].club_version,'2');
    const competing = await Promise.allSettled([service.mutate(clubId,body('3',{phone:'0123456789'}),actor),service.mutate(clubId,body('3',{postalCode:'12345'}),actor)]);
    assert.equal(competing.filter(x=>x.status==='fulfilled').length,1);
    assert.equal(competing.find(x=>x.status==='rejected').reason.code,'stale_version');
    assert.equal((await service.mutate(clubId,patch,actor)).version,'2');
    await assert.rejects(service.mutate(clubId,action('4','NAP','active'),actor),reason('nap_transition_pending'));
    await assert.rejects(service.mutate(clubId,action('4',draftCode,'active'),actor),reason('discipline_not_open'));
    const activated = await service.mutate(clubId,action('4',disciplineCode,'active'),actor);
    assert.equal(activated.version,'5');
    const active = (await service.detail(clubId)).disciplines.find(d=>d.code===disciplineCode);
    assert.equal(active.federalPractice,'unknown');assert.equal(active.operationalStatus,'active');assert.equal(active.version,'1');
    await assert.rejects(service.mutate(clubId,action('5',disciplineCode,'dormant'),actor),reason('engagement_coverage_unavailable'));
    const writer = await pool.getConnection();
    let attempt;
    try {
      await writer.query('START TRANSACTION READ WRITE');
      await writer.execute('SELECT id FROM ms_clubs WHERE id=? FOR UPDATE',[clubId]);
      attempt = checkedService.mutate(clubId,action('5',disciplineCode,'dormant'),actor);
      // Install a rejection observer immediately; the mutation must wait for the
      // writer's shared club lock before it sees the committed engagement.
      const rejected = assert.rejects(attempt, error => {assert.equal(error.code,'active_engagements');assert.equal(error.blockers[0].competitionId,'P-NEXT');return true;});
      await writer.execute("INSERT INTO ms_fixture_active_entries VALUES (?,?, 'P-NEXT','Compétition prochaine fictive','future','active')",[clubId,disciplineId]);
      await writer.commit();
      await rejected;
    } finally { await writer.rollback(); writer.release(); }
    await query("UPDATE ms_fixture_active_entries SET entry_state='withdrawn' WHERE club_id=? AND discipline_id=?",[clubId,disciplineId]);
    await query("INSERT INTO ms_fixture_active_entries VALUES (?,?,'P-DONE','Compétition terminée fictive','complete','active')",[clubId,disciplineId]);
    const dormant = await checkedService.mutate(clubId,action('5',disciplineCode,'dormant'),actor);
    assert.equal(dormant.version,'6');
    const reactivated = await service.mutate(clubId,action('6',disciplineCode,'active'),actor);
    assert.equal(reactivated.version,'7');
    const current = (await service.detail(clubId)).disciplines.find(d=>d.code===disciplineCode);
    assert.equal(current.operationalStatus,'active'); assert.equal(current.version,'3');
    assert.equal(Number((await query('SELECT COUNT(*) AS count FROM ms_club_changes WHERE club_id=?',[clubId]))[0].count),6);
    assert.deepEqual(await query('SELECT * FROM clubs ORDER BY num_club'),nativeBefore);
    return {clubId,version:reactivated.version,operations:6,nativeUnchanged:true};
  } finally { await query('DROP TABLE ms_fixture_active_entries'); }
}
