import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {createRequire} from 'node:module';
import test from 'node:test';
import { AccessAdminMutation, AccessGrant, AccessSelf } from '@livepalmes/contracts';
import { canManageFutureGrant, createAccessAdminService, evaluateAccess, AccessAdminError } from '../apps/server/access-admin.mjs';
const timestamp='2027-01-02T10:00:00.000Z';
const until='2027-01-03T10:00:00.000Z';
const grant=(roleCode,scope,capabilities,overrides={})=>AccessGrant.parse({id:'1',roleCode,roleVersion:'1',scope,scopeLabel:'Fictif',status:'active',effective:true,effectiveAt:timestamp,expiresAt:until,revokedAt:null,version:'1',capabilities,activeDisciplineIds:[],...overrides});
const ctx=(grants,msStatus='active')=>({uid:'FixtureUID',msStatus,revision:'2',grants});
const at='2027-01-02T12:00:00.000Z';
const national=grant('national',{type:'national',disciplineId:'11'},['ms.discipline.manage','ms.access.region.grant','ms.access.club.review.national']);
const regional=grant('regional',{type:'regional',disciplineId:'22',territoryId:'7'},['ms.region.manage','ms.access.club.review.regional'],{id:'2'});
const club=grant('club',{type:'club',clubId:'9007199254740997'},['ms.club.manage'],{id:'3',activeDisciplineIds:['11','22']});
const validator=grant('reference-validator',{type:'general'},['ms.reference.validate'],{id:'4'});
const general=grant('general',{type:'general'},['ms.access.manage','ms.admin.common','ms.reference.validate'],{id:'5'});

test('Access mutation contracts protect opaque UID, complete scopes, versions and command payload',()=>{
  const valid={action:'grant',operationId:randomUUID(),roleCode:'regional',scope:{type:'regional',disciplineId:'9007199254740999',territoryId:'7'},expectedVersion:null};
  assert.deepEqual(AccessAdminMutation.parse(valid),valid);
  assert.deepEqual(createRequire(import.meta.url)('@livepalmes/contracts').AccessAdminMutation.parse(valid),valid);
  for(const payload of [{...valid,actorUid:'spoof'},{...valid,scope:{type:'regional',disciplineId:'11'}},{...valid,roleCode:'club'},{...valid,scope:{...valid.scope,clubId:'1'}},{...valid,scope:{...valid.scope,disciplineId:123}},{...valid,expectedVersion:'0'},{...valid,expiresAt:'2027-01-02'},{...valid,reason:'x\u0000y'}])assert(!AccessAdminMutation.safeParse(payload).success);
  assert(!AccessSelf.safeParse({uid:' FixtureUID',msStatus:'unregistered',revision:null,grants:[],legacyGeneral:true,managementAllowed:true}).success);
  assert(AccessSelf.safeParse({uid:'CaseSensitive_A',msStatus:'unregistered',revision:null,grants:[],legacyGeneral:true,managementAllowed:true}).success);
  assert(!AccessSelf.safeParse({uid:'CaseSensitive_A',msStatus:'unregistered',revision:null,grants:[],legacyGeneral:false,managementAllowed:true}).success);
});

test('One grant must contain the capability and full scope; scope cumulation never broadens NAP or PSP',()=>{
  const a=ctx([national,regional,club,validator]);
  assert(evaluateAccess(a,'ms.discipline.manage',{type:'national',disciplineId:'11'},at));
  assert(!evaluateAccess(a,'ms.discipline.manage',{type:'national',disciplineId:'22'},at));
  assert(!evaluateAccess(a,'ms.region.manage',{type:'regional',disciplineId:'11',territoryId:'7'},at));
  assert(evaluateAccess(a,'ms.region.manage',{type:'regional',disciplineId:'22',territoryId:'7'},at));
  assert(!evaluateAccess(a,'ms.region.manage',{type:'regional',disciplineId:'22',territoryId:'8'},at));
  assert(evaluateAccess(a,'ms.club.manage',{type:'club',clubId:'9007199254740997',disciplineId:'11'},at));
  assert(evaluateAccess(a,'ms.club.manage',{type:'club',clubId:'9007199254740997',disciplineId:'22'},at));
  assert(!evaluateAccess(a,'ms.club.manage',{type:'club',clubId:'9007199254740997',disciplineId:'33'},at));
  assert(evaluateAccess(a,'ms.club.manage',{type:'club',clubId:'9007199254740997'},at));
  assert(!evaluateAccess(a,'ms.club.manage',{type:'club',clubId:'9007199254740998'},at));
  assert(evaluateAccess(a,'ms.reference.validate',{type:'general'},at));
  assert(!evaluateAccess(a,'ms.access.manage',{type:'general'},at));
  assert(!evaluateAccess(a,'admin.full',{type:'general'},at));
  assert(!evaluateAccess(ctx([general]),'ms.club.manage',{type:'club',clubId:'4',disciplineId:'11'},at));
});
test('Expired, revoked, suspended or tampered contexts deny; future delegation is explicit and same discipline',()=>{
  assert(!evaluateAccess(ctx([national]),'ms.discipline.manage',{type:'national',disciplineId:'11'},until));
  const revoked={...national,effective:false,status:'revoked',revokedAt:timestamp};
  assert(!evaluateAccess(ctx([revoked]),'ms.discipline.manage',{type:'national',disciplineId:'11'},at));
  assert(!evaluateAccess(ctx([{...national,effective:false}],'suspended'),'ms.discipline.manage',{type:'national',disciplineId:'11'},at));
  assert(!evaluateAccess(ctx([{...national,roleVersion:'2'}]),'ms.discipline.manage',{type:'national',disciplineId:'11'},at));
  assert(!evaluateAccess(ctx([{...national,capabilities:['ms.access.manage']}]),'ms.access.manage',{type:'national',disciplineId:'11'},at));
  assert(canManageFutureGrant(ctx([national]),'regional',{type:'regional',disciplineId:'11',territoryId:'8'},at));
  assert(!canManageFutureGrant(ctx([national]),'regional',{type:'regional',disciplineId:'22',territoryId:'8'},at));
  assert(!canManageFutureGrant(ctx([national]),'general',{type:'general'},at));
  assert(canManageFutureGrant(ctx([general]),'club',{type:'club',clubId:'4'},at));
  assert(!canManageFutureGrant(ctx([general]),'club',{type:'club'},at));
});
test('Legacy Firebase authority is mandatory before any MySQL operation',async()=>{
  let calls=0;const pool={async getConnection(){calls++;throw Error('unexpected database call');}};
  const service=createAccessAdminService(pool);const input={action:'grant',operationId:randomUUID(),roleCode:'general',scope:{type:'general'},expectedVersion:null};
  await assert.rejects(service.mutate('target',input,{uid:'self',legacyGeneral:false,targetActive:true}),error=>error instanceof AccessAdminError&&error.code==='not_authorized');
  await assert.rejects(service.mutate('target',{...input,actorUid:'spoof'},{uid:'self',legacyGeneral:true,targetActive:true}),error=>error.code==='invalid_access_mutation');
  await assert.rejects(service.mutate(' target ',input,{uid:'self',legacyGeneral:true,targetActive:true}),error=>error.code==='invalid_uid');
  await assert.rejects(service.summaries(Array(26).fill('uid')),error=>error.code==='invalid_account_page');
  assert.equal(calls,0);
});
