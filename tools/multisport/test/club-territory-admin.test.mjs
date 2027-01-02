import { test } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { AccessGrant } from '@livepalmes/contracts';
import { canValidateClubTerritory, parseClubTerritoryCorrection, createClubTerritoryAdminService } from '../apps/server/club-territory-admin.mjs';

const admin={uid:'legacy-fixture',profile:{status:'active',capabilities:{'admin.full':true}}};
const actor={uid:'modern-fixture',profile:null};
const at='2027-01-03T00:00:00.000Z';
const input=(territoryId='10',expectedVersion='1',fields={})=>({operationId:randomUUID(),expectedVersion,territoryId,reason:'Correction de test',evidenceRef:'source-fictive',...fields});
const grant=(roleCode,scope,capabilities)=>AccessGrant.parse({id:'1',roleCode,roleVersion:'1',scope,scopeLabel:'Fictif',status:'active',effective:true,effectiveAt:'2027-01-01T00:00:00.000Z',expiresAt:null,revokedAt:null,version:'1',capabilities,activeDisciplineIds:[]});
const context=grants=>({uid:actor.uid,msStatus:'active',revision:'1',grants,managementAllowed:false});
const deny=code=>error=>error.code===code;

test('territory command contract is strict and correction authority is global validator, not ordinary national or club',()=>{
 const good=input();assert.deepEqual(parseClubTerritoryCorrection(good),good);
 for(const body of [{...good,actor:'spoof'},{...good,reason:''},{...good,evidenceRef:' '},{...good,territoryId:10},{...good,expectedVersion:'0'}])assert.throws(()=>parseClubTerritoryCorrection(body),deny('territory_input_invalid'));
 const validator=grant('reference-validator',{type:'general'},['ms.reference.validate']);
 const national=grant('national',{type:'national',disciplineId:'1'},['ms.discipline.manage','ms.access.region.grant','ms.access.club.review.national']);
 const regional=grant('regional',{type:'regional',disciplineId:'1',territoryId:'2'},['ms.region.manage','ms.access.club.review.regional']);
 assert(canValidateClubTerritory(context([validator]),actor,at));
 assert(!canValidateClubTerritory(context([national]),actor,at));
 assert(!canValidateClubTerritory(context([regional]),actor,at));
 assert(!canValidateClubTerritory({...context([validator]),msStatus:'suspended'},actor,at));
 assert(!canValidateClubTerritory(context([validator]),{...actor,profile:{status:'inactive'}},at));
 assert(canValidateClubTerritory({uid:admin.uid,msStatus:'unregistered',revision:null,grants:[],managementAllowed:true},admin,at));
});

function fakePool({legacy=true,countryCode='FR'}={}){
 const state={club:{id:'100',version:'1',territory_id:null,country_code:countryCode,structure_status:'active',archived_at:null},fallback:legacy?{id:'20',code:'NAP-R20',name:'Région héritée'}:null,journal:[],provenance:[],calls:[]};
 const region={id:'10',code:'COMMON-R10',name:'Région corrigée',country_code:'FR'};
 const out=rows=>[rows];
 const conn={
  async query(sql){state.calls.push(sql);if(sql.startsWith('SELECT UTC_TIMESTAMP'))return out([{now:at}]);if(sql.startsWith('SELECT id,code,name FROM ms_territories'))return out([region]);return out([]);},
  async execute(sql,args=[]){state.calls.push(sql);
   if(sql.startsWith('SELECT code FROM ms_role_profiles')||sql.startsWith('SELECT firebase_uid FROM ms_accounts')||sql.startsWith('SELECT firebase_uid,status,version'))return out([]);
   if(sql.startsWith('SELECT id,version,territory_id,country_code'))return out([structuredClone(state.club)]);
   if(sql.startsWith('SELECT DISTINCT t.id,t.code,t.name'))return out(state.fallback?[state.fallback]:[]);
   if(sql.startsWith('SELECT t.id,t.code,t.name,r.id'))return out([{...region,route_id:region.id,route_code:region.code,route_name:region.name}]);
   if(sql.startsWith('SELECT id,code,name,country_code FROM ms_territories'))return out(args[0]===region.id?[region]:[]);
   if(sql.startsWith('SELECT club_id,actor_uid,source_ref,action'))return out(state.journal.filter(row=>row.operationId===args[0]));
   if(sql.startsWith('UPDATE ms_clubs')){state.club.territory_id=args[0];state.club.version=args[1];return [{affectedRows:1}];}
   if(sql.startsWith('INSERT INTO ms_club_field_provenance')){state.provenance.push(args);return [{affectedRows:1}];}
   if(sql.startsWith('INSERT INTO ms_club_changes')){state.journal.push({club_id:args[0],operationId:args[1],resulting_version:args[2],actor_uid:args[3],source_ref:args[4],action:'admin-territory',before_values:args[5],after_values:args[6]});return [{affectedRows:1}];}
   throw Error('Unexpected SQL '+sql);
  },
  async rollback(){state.calls.push('ROLLBACK');},async commit(){state.calls.push('COMMIT');},release(){},
 };return {state,pool:{async getConnection(){return conn;}}};
}

test('display distinguishes central and effective legacy region; clear cannot fake removal of a fallback',async()=>{
 const {state,pool}=fakePool();const service=createClubTerritoryAdminService(pool);
 const detail=await service.detail('100',admin);
 assert.equal(detail.territory,null);assert.equal(detail.legacyFallback.id,'20');assert.equal(detail.effectiveRegion.id,'20');assert.equal(detail.canClear,false);
 await assert.rejects(service.mutate('100',input(null),admin),deny('legacy_region_fallback'));
 assert.equal(state.club.version,'1');assert.equal(state.journal.length,0);
 const command=input();const receipt=await service.mutate('100',command,admin);
 assert.deepEqual(receipt,{operationId:command.operationId,clubId:'100',version:'2',territoryId:'10',changed:true,replayed:false});
 assert.deepEqual(await service.mutate('100',command,admin),{...receipt,replayed:true});
 assert.equal(state.journal.length,1);assert.equal(state.provenance.length,1);
 assert.equal(JSON.parse(state.journal[0].before_values).values.effectiveRegion.id,'20');
 assert.equal(JSON.parse(state.journal[0].after_values).values.effectiveRegion.id,'10');
 assert.equal(JSON.parse(state.journal[0].after_values).reason,command.reason);
 assert(state.calls.some(sql=>sql.endsWith('FOR UPDATE')&&sql.startsWith('SELECT id,version,territory_id')));
 assert(state.calls.every(sql=>!/^UPDATE (clubs|ms_accounts|ms_access_grants)\b/i.test(sql)));
 await assert.rejects(service.mutate('100',input(),admin),deny('stale_version'));
});
test('without fallback, a clear can be recorded; unknown authority and country mismatch do not write',async()=>{
 const {state,pool}=fakePool({legacy:false});const service=createClubTerritoryAdminService(pool);
 await assert.rejects(service.detail('100',actor),deny('territory_access_denied'));
 await service.mutate('100',input(),admin);
 const cleared=await service.mutate('100',input(null,'2'),admin);assert.equal(cleared.changed,true);assert.equal(state.club.territory_id,null);
 assert.equal((await service.detail('100',admin)).effectiveRegion,null);
 const foreign=fakePool({legacy:false,countryCode:'DE'});await assert.rejects(createClubTerritoryAdminService(foreign.pool).mutate('100',input(),admin),deny('country_mismatch'));assert.equal(foreign.state.journal.length,0);
});
