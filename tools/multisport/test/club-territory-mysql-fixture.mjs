import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { resolve } from 'node:path';
import { createClubTerritoryAdminService, ClubTerritoryAdminError } from '../apps/server/club-territory-admin.mjs';
import { createAccessAdminService } from '../apps/server/access-admin.mjs';

// Execute only on the already-attested, disposable localhost fixture.
export async function exerciseClubTerritoryFixture(pool,expected){
  const query=async(sql,args=[])=>(await pool.execute(sql,args))[0];
  const [[server]]=await pool.query('SELECT DATABASE() db,@@datadir datadir,@@port port,@@server_uuid uuid');
  assert.match(server.db,/^lp_ms_fixture_[a-f0-9]{32}$/);assert.equal(server.db,expected.database);assert.equal(server.uuid,expected.uuid);
  assert.equal(Number(server.port),expected.port);assert.equal(resolve(server.datadir).toLowerCase(),resolve(expected.datadir).toLowerCase());
  const nativeBefore=await query('SELECT * FROM clubs ORDER BY num_club');
  const sourceBefore=await query('SELECT * FROM ms_club_source_ids ORDER BY id');
  const clubId='9007199254740993',newClub='9007199254740601',foreign='9007199254740602',frenchRegion='9007199254740603';
  const general={uid:'TERRITORY-LEGACY-FIXTURE',profile:{status:'active',capabilities:{'admin.full':true}}};
  const validator={uid:'TERRITORY-VALIDATOR-FIXTURE',profile:null},national={uid:'TERRITORY-NATIONAL-FIXTURE',profile:null};
  const access=createAccessAdminService(pool),service=createClubTerritoryAdminService(pool);
  const grant=(actor,roleCode,scope)=>access.mutate(actor.uid,{operationId:randomUUID(),action:'grant',roleCode,scope,expectedVersion:null},{uid:general.uid,legacyGeneral:true,targetActive:true});
  const command=(territoryId,expectedVersion,fields={})=>({operationId:randomUUID(),expectedVersion,territoryId,reason:'Correction territoriale fictive',evidenceRef:'preuve-fictive',...fields});
  const denied=code=>error=>error instanceof ClubTerritoryAdminError&&error.code===code;
  await grant(validator,'reference-validator',{type:'general'});await grant(national,'national',{type:'national',disciplineId:'1'});
  const initial=await service.detail(clubId,general);assert.equal(initial.legacyFallback.id,'2');assert.equal(initial.canClear,false);
  await assert.rejects(service.mutate(clubId,command(null,initial.version),validator),denied('legacy_region_fallback'));
  await assert.rejects(service.detail(clubId,national),denied('territory_access_denied'));
  const correction=command('1',initial.version),first=await service.mutate(clubId,correction,validator);
  assert(first.changed);assert.deepEqual(await service.mutate(clubId,correction,validator),{...first,replayed:true});
  const changed=await service.detail(clubId,general);assert.equal(changed.territory.id,'1');assert.equal(changed.effectiveRegion.id,'1');assert.equal(changed.legacyFallback.id,'2');
  const restore=await service.mutate(clubId,command('2',changed.version),general);assert(restore.changed);
  await query("INSERT INTO ms_clubs(id,official_name,country_code) VALUES (?,'Territoire fictif','FR'),(?,'Territoire étranger fictif','DE')",[newClub,foreign]);
  await query("INSERT INTO ms_territories(id,code,name,country_code,type) VALUES (?,'TERR_FICTIF_FR','Région fictive France','FR','region')",[frenchRegion]);
  await assert.rejects(service.mutate(foreign,command(frenchRegion,'1'),general),denied('country_mismatch'));
  const before=await service.detail(newClub,validator);assert.equal(before.effectiveRegion,null);assert(before.canClear);
  const attempts=await Promise.allSettled([service.mutate(newClub,command('1',before.version),general),service.mutate(newClub,command('2',before.version),validator)]);
  assert.equal(attempts.filter(x=>x.status==='fulfilled').length,1);assert.equal(attempts.find(x=>x.status==='rejected').reason.code,'stale_version');
  const assigned=await service.detail(newClub,general);assert(assigned.territory);await service.mutate(newClub,command(null,assigned.version),validator);assert.equal((await service.detail(newClub,validator)).effectiveRegion,null);
  const provenance=await query("SELECT source_type,source_ref,approved_by_uid FROM ms_club_field_provenance WHERE club_id=? AND field_code='territory_id'",[newClub]);
  assert.deepEqual(provenance,[{source_type:'national',source_ref:'preuve-fictive',approved_by_uid:validator.uid}]);
  const journal=await query("SELECT action,actor_uid,after_values FROM ms_club_changes WHERE club_id=? ORDER BY resulting_version",[newClub]);assert.equal(journal.length,2);assert(journal.every(row=>row.action==='admin-territory'));
  assert.equal(Number((await query("SELECT COUNT(*) n FROM ms_club_changes WHERE club_id=?",[foreign]))[0].n),0);
  assert.deepEqual(await query('SELECT * FROM clubs ORDER BY num_club'),nativeBefore);assert.deepEqual(await query('SELECT * FROM ms_club_source_ids ORDER BY id'),sourceBefore);
  return {nativeUnchanged:true};
}
