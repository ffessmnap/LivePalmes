import assert from 'node:assert/strict';
import {randomUUID,randomBytes} from 'node:crypto';
import {resolve} from 'node:path';
import {setTimeout as delay} from 'node:timers/promises';
import {createAccessAdminService} from '../apps/server/access-admin.mjs';
import {createClubAdminService,ClubAdminError} from '../apps/server/club-admin.mjs';
import {createClubSpaceService} from '../apps/server/club-space.mjs';

export async function exerciseClubSpaceFixture(pool, expected) {
  const query=async(sql,args=[])=>(await pool.execute(sql,args))[0];
  const [[server]]=await pool.query('SELECT DATABASE() db,@@datadir datadir,@@port port,@@server_uuid uuid');
  assert.match(server.db,/^lp_ms_fixture_[a-f0-9]{32}$/);
  assert.equal(server.db,expected.database);assert.equal(server.uuid,expected.uuid);
  assert.equal(Number(server.port),expected.port);assert.equal(resolve(server.datadir).toLowerCase(),resolve(expected.datadir).toLowerCase());

  const own='771001',other='771002',actor='SPACE-PRIMARY',backup='SPACE-BACKUP',outsider='SPACE-OUTSIDER';
  const nativeBefore=await query('SELECT * FROM clubs ORDER BY num_club');
  const deny=code=>error=>error instanceof ClubAdminError&&error.code===code;
  const person=uid=>({uid,name:'Responsable '+uid,email:uid.toLowerCase()+'@example.invalid',usable:true});
  const identities={many:async uids=>new Map(uids.map(uid=>[uid,{...person(uid),usable:uid!=='SPACE-DISABLED'}]))};
  const access=createAccessAdminService(pool),national=createClubAdminService(pool);
  const admin={uid:'SPACE-NATIONAL',legacyGeneral:true,targetActive:true};
  const grant=(uid,clubId)=>access.mutate(uid,{action:'grant',operationId:randomUUID(),roleCode:'club',scope:{type:'club',clubId},expectedVersion:null},admin);
  const body=(version,fields,operationId=randomUUID())=>({action:'update',operationId,expectedVersion:version,fields});
  const discipline=(version,code,target)=>({action:'discipline',operationId:randomUUID(),expectedVersion:version,disciplineCode:code,target});
  await query("INSERT INTO ms_clubs(id,official_name,short_name,country_code,city,structure_status,general_email) VALUES (?,'Club de fixture propre','SPC1','FR','Avant','active','own@example.invalid'),(?,'Autre club fictif','SPC2','FR','Autre','active','private@example.invalid')",[own,other]);
  await query("INSERT INTO ms_club_federal_registrations (club_id,federation_code,number_raw,number_normalized,source_system,confirmed_at) VALUES (?,'FFESSM','SPACE-1','SPACE-1','FICTIF',UTC_TIMESTAMP(3))",[own]);
  await query("INSERT INTO ms_club_source_ids(club_id,source_system,source_entity,source_id,confirmed_at) VALUES (?,'NAP','clubs','771001',UTC_TIMESTAMP(3))",[own]);
  await query("INSERT INTO ms_disciplines(code,name,status) VALUES ('SPACE_OK','Discipline de fixture','ouverte'),('SPACE_WAIT','Discipline non ouverte','preparation')");
  const primary=(await grant(actor,own)).grant;
  await grant(backup,own);await grant('SPACE-DISABLED',own);await grant(outsider,other);
  const service=createClubSpaceService(pool,identities);
  assert.deepEqual((await service.list(actor)).clubs,[{clubId:own,name:'Club de fixture propre'}]);
  await assert.rejects(service.list('SPACE-UNKNOWN'),deny('club_space_denied'));
  await assert.rejects(service.detail(other,actor),deny('club_space_denied'));
  await assert.rejects(service.detail('771003',actor),deny('club_space_denied'));
  await assert.rejects(service.mutate(other,body('1',{phone:'0123456789'}),actor),deny('club_space_denied'));
  await assert.rejects(service.responsibles(other,actor,new URLSearchParams()),deny('club_space_denied'));
  await assert.rejects(service.invitations(other,actor,new URLSearchParams()),deny('club_space_denied'));
  await assert.rejects(service.responsibles(own,actor,new URLSearchParams({cursor:'z'})),deny('club_space_input'));
  const detail=await service.detail(own,actor);
  assert.equal(detail.federalNumber,'SPACE-1');assert.equal(detail.contacts.generalEmail,'own@example.invalid');
  assert.equal(detail.napReferenced,true);assert.equal(detail.disciplines.find(d=>d.code==='NAP').activationAllowed,false);
  await assert.rejects(service.mutate(own,body('1',{shortName:'X'}),actor),deny('invalid_club_change'));
  const patch=body('1',{city:'Après',publicEmail:true,phone:'0123456789'});
  const saved=await service.mutate(own,patch,actor);
  assert.equal(saved.version,'2');assert.equal(saved.changed,true);
  assert.deepEqual(await service.mutate(own,patch,actor),{...saved,replayed:true});
  await assert.rejects(national.mutate(own,patch,actor),deny('operation_conflict'));
  const after=await service.detail(own,actor);
  assert.equal(after.city,'Après');assert.equal(after.visibility.publicEmail,true);assert.equal(after.shortName,'SPC1');
  const provenance=(await query("SELECT source_type,source_ref,approved_by_uid FROM ms_club_field_provenance WHERE club_id=? AND field_code='city'",[own]))[0];
  assert.deepEqual(provenance,{source_type:'club',source_ref:patch.operationId,approved_by_uid:actor});
  assert.equal((await query('SELECT source_ref FROM ms_club_changes WHERE operation_id=?',[patch.operationId]))[0].source_ref,'multisport-club/v1');
  await assert.rejects(service.mutate(own,discipline('2','NAP','active'),actor),deny('nap_transition_pending'));
  await assert.rejects(service.mutate(own,discipline('2','SPACE_WAIT','active'),actor),deny('discipline_not_open'));
  assert.equal((await service.mutate(own,discipline('2','SPACE_OK','active'),actor)).version,'3');
  await assert.rejects(service.mutate(own,discipline('3','SPACE_OK','dormant'),actor),deny('engagement_coverage_unavailable'));

  const memberPage=await service.responsibles(own,actor,new URLSearchParams());
  assert.deepEqual(memberPage.members.map(row=>row.uid),[actor,backup]);
  assert.equal(memberPage.nextCursor,null);
  const invitationRow=async(id,clubId,email)=>query("INSERT INTO ms_access_cases (id,kind,state,creator_uid,contact_email,club_id,token_hash,expires_at) VALUES (?,'invitation','pending',?,?,?, ?,DATE_ADD(UTC_TIMESTAMP(3),INTERVAL 1 DAY))",[id,actor,email,clubId,randomBytes(32).toString('hex')]);
  const invitations=Array.from({length:26},()=>randomUUID()).sort();
  for(let n=0;n<invitations.length;n++)await invitationRow(invitations[n],own,'own'+n+'@example.invalid');
  await invitationRow(randomUUID(),other,'forbidden@example.invalid');
  await query('UPDATE ms_access_cases SET expires_at=DATE_SUB(UTC_TIMESTAMP(3),INTERVAL 1 DAY) WHERE id=?',[invitations[0]]);
  const firstPage=await service.invitations(own,actor,new URLSearchParams());
  assert.equal(firstPage.invitations.length,25);assert.equal(firstPage.nextCursor,invitations[24]);
  assert.equal(firstPage.invitations[0].state,'expired');
  assert(firstPage.invitations.every(row=>!('token_hash' in row)&&row.email!=='forbidden@example.invalid'));
  const second=await service.invitations(own,actor,new URLSearchParams({cursor:firstPage.nextCursor}));
  assert.deepEqual(second.invitations.map(row=>row.id),[invitations[25]]);assert.equal(second.nextCursor,null);

  // A scoped write holds the same catalogue lock as the access writer. The
  // revocation cannot complete while this authorized transaction is in flight.
  let entered,continueWrite;
  const atEngagementCheck=new Promise(resolve=>{entered=resolve;});
  const resume=new Promise(resolve=>{continueWrite=resolve;});
  const guarded=createClubSpaceService(pool,identities,{engagementSource:{transactional:true,supports:code=>code==='SPACE_OK',
    async check(){entered();await resume;return {complete:true,blockingCompetitions:[]};}}});
  const pendingWrite=guarded.mutate(own,discipline('3','SPACE_OK','dormant'),actor);
  await Promise.race([atEngagementCheck,pendingWrite.then(()=>Promise.reject(new Error('Le verrou d’écriture n’est pas exercé.')))]);
  let finished=false;
  const pendingRevocation=access.mutate(actor,{action:'revoke',operationId:randomUUID(),grantId:primary.id,expectedVersion:primary.version},admin).finally(()=>{finished=true;});
  const observedRevocation=pendingRevocation.catch(error=>error);
  try{
    let lockObserved=false;
    for(let n=0;n<30;n++){
      const rows=await query("SELECT COUNT(*) AS waiting FROM performance_schema.data_lock_waits w JOIN performance_schema.data_locks l ON l.ENGINE_LOCK_ID=w.REQUESTING_ENGINE_LOCK_ID AND l.ENGINE=w.ENGINE WHERE l.OBJECT_SCHEMA=DATABASE() AND l.OBJECT_NAME='ms_role_profiles'");
      if(Number(rows[0].waiting)>0){lockObserved=true;break;}
      await delay(50);
    }
    assert.equal(lockObserved,true,'Le retrait attend le verrou commun des habilitations.');
    assert.equal(finished,false);
  }finally{continueWrite();}
  assert.equal((await pendingWrite).version,'4');
  const revoked=await observedRevocation;
  if(revoked instanceof Error)throw revoked;
  assert.equal(revoked.grant.status,'revoked');
  await assert.rejects(service.detail(own,actor),deny('club_space_denied'));
  await assert.rejects(service.mutate(own,body('4',{phone:'0101010101'}),actor),deny('club_space_denied'));
  assert.equal((await service.detail(own,backup)).version,'4');
  assert.equal((await national.detail(other)).contacts.generalEmail,'private@example.invalid');
  assert.deepEqual(await query('SELECT * FROM clubs ORDER BY num_club'),nativeBefore);
}
