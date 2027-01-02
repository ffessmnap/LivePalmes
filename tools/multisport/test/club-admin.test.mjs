import assert from 'node:assert/strict';
import { test } from 'node:test';
import { ClubAdminMutation } from '@livepalmes/contracts';
import { createClubAdminService, ClubAdminError } from '../apps/server/club-admin.mjs';

const clubId = '9007199254740993';
const actor = 'synthetic-admin';
const op = 'df60f6b6-6b69-4a2d-8a5c-56b5c606df01';
const club = {id:clubId,version:'1',official_name:'Fictif',short_name:'FIC',country_code:'FR',city:'Ville',structure_status:'active',archived_at:null,
  street_address:null,postal_code:null,general_email:'legacy-invalide',phone:null,website:'www.legacy.test',public_address:0,public_postal_code:0,public_email:0,public_phone:0,public_website:0,federal_number:'00123',nap_referenced:1};
const discipline = (code,status,operational = null) => ({id:'4',code,name:'Discipline '+code,status,link_version:operational ? '1' : null,federal_practice:operational ? 'yes' : null,operational_status:operational});
function fixture(statements) {
  const stack = [...statements];
  const events = [];
  const conn = {
    async query(sql) { events.push(sql); },
    async execute(sql, args) {
      events.push(sql);
      assert(stack.length, 'Unexpected SQL: '+sql);
      const [match, rows, inspect] = stack.shift();
      assert.match(sql,match); inspect?.(args);
      return [rows];
    },
    async commit() { events.push('commit'); }, async rollback() { events.push('rollback'); }, release() { events.push('release'); },
  };
  return {pool:{async getConnection(){return conn;}},events,done(){assert.equal(stack.length,0);}};
}
const start = () => [[/FROM ms_clubs c WHERE c.id=\? FOR UPDATE/i,[club]], [/FROM ms_club_changes WHERE operation_id=/,[]]];
const rejected = code => error => error instanceof ClubAdminError && error.code === code;
const request = (code,target) => ({action:'discipline',operationId:op,expectedVersion:'1',disciplineCode:code,target});

test('club writes reject identifiers, protected fields, invalid sites and missing revisions', () => {
  const base = {action:'update',operationId:op,expectedVersion:'1'};
  assert(ClubAdminMutation.safeParse({...base,fields:{city:' Ville ',publicEmail:true}}).success);
  for (const fields of [{officialName:'Autre'},{shortName:'X'},{federalNumber:'X'},{countryCode:'ES'},{affiliationStatus:'inactive'}, {website:'javascript:alert(1)'},{website:'https://bob:pwd@club.example'},{website:'club.example'},{generalEmail:'invalide'},{city:'Ville\u0000'},{}, {publicEmail:'true'}]) {
    assert(!ClubAdminMutation.safeParse({...base,fields}).success,JSON.stringify(fields));
  }
  assert(!ClubAdminMutation.safeParse({...base,expectedVersion:1,fields:{city:'Ville'}}).success);
  assert(!ClubAdminMutation.safeParse({...base,operationId:'bad',fields:{city:'Ville'}}).success);
});

test('private detail is bounded and explicitly reports NAP and unavailable modules', async () => {
  const db = fixture([[/FROM ms_clubs c LEFT JOIN ms_club_federal_registrations/, [club]], [/FROM ms_disciplines d LEFT JOIN ms_club_disciplines/, [discipline('NAP','ouverte','active'),discipline('PSP','preparation'),discipline('AUTRE','pilote')]]]);
  const value = await createClubAdminService(db.pool).detail(clubId);
  assert.equal(value.contacts.generalEmail,'legacy-invalide');
  assert.equal(value.contacts.website,'www.legacy.test');
  assert.equal(value.federalNumber,'00123');
  assert.equal(value.disciplines[0].deactivationAllowed,false);
  assert.match(value.disciplines[0].deactivationReason,/NAP/);
  assert.equal(value.disciplines[1].activationAllowed,false);
  assert.equal(value.disciplines[2].activationAllowed,true);
  assert.deepEqual(db.events.slice(-2),['rollback','release']); db.done();
});

test('NAP mutation and unopened activation can never write the legacy tables', async () => {
  for (const [code,status,target,error] of [['NAP','ouverte','active','nap_transition_pending'],['NAP','ouverte','dormant','nap_transition_pending'],['PSP','preparation','active','discipline_not_open']]) {
    const db = fixture([...start(),[/FROM ms_disciplines WHERE code=\? FOR SHARE/,[discipline(code,status)]],...(code==='NAP'?[]:[[/FROM ms_club_disciplines/,[]]])]);
    await assert.rejects(createClubAdminService(db.pool).mutate(clubId,request(code,target),actor),rejected(error));
    assert.notEqual(db.events.at(-2),'commit'); assert.equal(db.events.at(-2),'rollback'); db.done();
    assert(db.events.every(sql => !/\b(UPDATE|INSERT INTO)\s+(?!ms_)\w+/i.test(sql) || /FOR UPDATE/i.test(sql)));
  }
});

test('deactivation is refused on missing or incomplete coverage and returns actual blockers', async () => {
  const sources = [undefined,{transactional:true,supports:()=>true,check:async()=>({complete:false,blockingCompetitions:[]})},
    {transactional:true,supports:()=>true,check:async()=>({complete:true,blockingCompetitions:[{competitionId:'P1',name:'Fictive prochaine'}]})}];
  for (const [index,engagementSource] of sources.entries()) {
    const db = fixture([...start(),[/FROM ms_disciplines WHERE code=\? FOR SHARE/,[discipline('PSP','ouverte')]], [/FROM ms_club_disciplines/,[discipline('PSP','ouverte','active')]]]);
    await assert.rejects(createClubAdminService(db.pool,{engagementSource}).mutate(clubId,request('PSP','dormant'),actor), error => {
      assert(error instanceof ClubAdminError);
      if (index===2) { assert.equal(error.code,'active_engagements'); assert.equal(error.blockers[0].competitionId,'P1'); }
      else assert.equal(error.code,'engagement_coverage_unavailable');
      return true;
    });
    assert.equal(db.events.at(-2),'rollback'); db.done();
  }
});

test('activation is effective for an open non-NAP discipline and does not invent federal practice', async () => {
  const db = fixture([...start(),[/FROM ms_disciplines WHERE code=\? FOR SHARE/,[discipline('PSP','ouverte')]], [/FROM ms_club_disciplines/,[]],
    [/INSERT INTO ms_club_disciplines/,{},args=>assert.deepEqual(args,[clubId,'4','1'])], [/UPDATE ms_clubs/,{affectedRows:1},args=>assert.deepEqual(args,['2',clubId,'1'])],
    [/INSERT INTO ms_club_changes/,{},args=>{assert.equal(args[2],'2'); const after=JSON.parse(args[7]); assert.equal(after.values.federalPractice,'unknown');assert.equal(after.values.operationalStatus,'active');}]]);
  const result = await createClubAdminService(db.pool).mutate(clubId,request('PSP','active'),actor);
  assert.deepEqual(result,{operationId:op,clubId,version:'2',action:'discipline',replayed:false,changed:true});
  assert.equal(db.events.at(-2),'commit'); db.done();
});
