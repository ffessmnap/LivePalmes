import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { createAuthenticatedAdminHandler } from '../apps/server/admin-handler.mjs';
import { assertAccessRecipeSchema, checkRecipeMigrations, configuredProject, createQualifiedRecipePool, TEST_PROJECT } from '../apps/server/test-recipe.mjs';

const origin = 'https://livepalmes-test-multisport.web.app';
const auth = {authorization:'Bearer valid.token',origin};
const prefix = '/api/multisport/admin/';
const req = (path, method='GET', headers=auth, body=undefined, bodyBytes=undefined) => ({url:prefix+path,method,headers,body,bodyBytes});
const write = (path, body, headers=auth, bodyBytes=100) => req(path,'POST',{...headers,'content-type':'application/json'},body,bodyBytes);
class MutationError extends Error { constructor(status,code,message){super(message);this.status=status;this.code=code;} }

function fixture({profile={status:'active',capabilities:{'admin.full':true}},token={uid:'fixture-user',aud:TEST_PROJECT,iss:'https://securetoken.google.com/'+TEST_PROJECT},error=null}={}) {
  const calls=[];
  const handler=createAuthenticatedAdminHandler({projectId:TEST_PROJECT,verifyToken:async value=>{calls.push(['auth',value]);return token;},readProfile:async uid=>{calls.push(['profile',uid]);return profile;},getServices:async()=>{
    calls.push(['services']);
    return {directory:{catalog:async()=>({totalClubs:1,disciplines:[]}),directory:async params=>({search:params.get('search')})},disciplines:{mutate:async (command,uid)=>{calls.push(['discipline',command,uid]);if(error)throw error;return {code:command.code};}},clubs:{detail:async id=>({clubId:id}),mutate:async (id,command,uid)=>{calls.push(['club',id,command,uid]);if(error)throw error;return {clubId:id};}}};
  },mutationErrorClasses:[MutationError]});
  return {handler,calls};
}

test('admin routes are TEST-only and validate access before opening the database', async()=>{
  assert.throws(()=>createAuthenticatedAdminHandler({projectId:'livepalmes'}));
  const x=fixture();
  assert.equal((await x.handler(req('catalog','GET',{}))).status,401);
  assert.equal((await x.handler(req('directory','POST',auth))).status,405);
  assert.equal((await x.handler(req('unknown'))).status,404);
  assert.equal((await x.handler(req('catalog?unknown=1'))).status,400);
  assert.equal((await x.handler(write('disciplines',{},{authorization:auth.authorization}))).status,403);
  assert.equal((await x.handler(write('disciplines',{}, {...auth,origin:'https://livepalmes.web.app'}))).status,403);
  assert.equal((await x.handler(write('disciplines',{}, {...auth,origin:'https://livepalmes-test--unknown.web.app'}))).status,403);
  assert.equal((await x.handler(req('disciplines','POST',auth,{},10))).status,415);
  assert.equal((await x.handler(write('disciplines',{},auth,9000))).status,413);
  assert.deepEqual(x.calls,[]);
  for(const profile of [{status:'inactive',capabilities:{'admin.full':true}},{status:'active',capabilities:{'engagements.club.manage':true}}]){
    const y=fixture({profile});
    assert.equal((await y.handler(write('disciplines',{code:'PSP'}))).status,403);
    assert.equal(y.calls.some(c=>c[0]==='services'),false);
  }
  const prod=fixture({token:{uid:'fixture-user',aud:'livepalmes',iss:'https://securetoken.google.com/livepalmes'}});
  assert.equal((await prod.handler(req('catalog'))).status,401);
  assert.equal(prod.calls.some(c=>c[0]==='profile'),false);
});

test('authenticated dispatch binds actor on server and separates read and write routes',async()=>{
  const x=fixture();
  assert.deepEqual((await x.handler(req('catalog'))).body,{totalClubs:1,disciplines:[]});
  assert.deepEqual((await x.handler(req('directory?search=ABC'))).body,{search:'ABC'});
  assert.deepEqual((await x.handler(req('clubs/123'))).body,{clubId:'123'});
  const command={action:'create',code:'FIXTURE'};
  const response=await x.handler(write('disciplines',command));
  assert.equal(response.status,200);assert.equal(response.headers['Cache-Control'],'private, no-store');
  assert.deepEqual(x.calls.at(-1),['discipline',command,'fixture-user']);
  await x.handler(write('clubs/123',command));
  assert.deepEqual(x.calls.at(-1),['club','123',command,'fixture-user']);
  const y=fixture({error:new MutationError(409,'VERSION_CONFLICT','Club modifié.')});
  assert.deepEqual((await y.handler(write('clubs/123',command))).body,{error:'Club modifié.',code:'VERSION_CONFLICT'});
  const z=fixture({error:new Error('internal fixture detail')});
  assert.equal((await z.handler(write('clubs/123',command))).status,503);
  assert.doesNotMatch(JSON.stringify((await z.handler(write('clubs/123',command))).body),/internal/);
});

test('existing reader accepts only known additive schema while administration requires its journal',()=>{
  const base=['001-r10','002-r11-preview'].map(id=>({id,state:'applied'}));
  const next=[...base,{id:'004-r13-discipline-admin',state:'applied'}];
  checkRecipeMigrations(base);checkRecipeMigrations(next);checkRecipeMigrations(next,{admin:true});
  assert.throws(()=>checkRecipeMigrations(base,{admin:true}));
  assert.throws(()=>checkRecipeMigrations([...base,{id:'003-r12-preview',state:'applied'}]));
  const applying=[...base,{id:'004-r13-discipline-admin',state:'applying'}];
  checkRecipeMigrations(applying);
  assert.throws(()=>checkRecipeMigrations(applying,{admin:true}));
  assert.throws(()=>checkRecipeMigrations([...base,{id:'004-r13-discipline-admin',state:'rolling_back'}]));
  const rights=[...next,{id:'005-r15-access-admin',state:'applied'}];
  checkRecipeMigrations(rights);checkRecipeMigrations(rights,{admin:true});checkRecipeMigrations(rights,{access:true});
  assert.throws(()=>checkRecipeMigrations(next,{access:true}));
  const addingRights=[...next,{id:'005-r15-access-admin',state:'applying'}];
  checkRecipeMigrations(addingRights);checkRecipeMigrations(addingRights,{admin:true});assert.throws(()=>checkRecipeMigrations(addingRights,{access:true}));
  const workflows=[...rights,{id:'006-r15-access-workflows',state:'applied'}];
  checkRecipeMigrations(workflows);checkRecipeMigrations(workflows,{access:true});checkRecipeMigrations(workflows,{workflows:true});
  const addingWorkflows=[...rights,{id:'006-r15-access-workflows',state:'applying'}];
  checkRecipeMigrations(addingWorkflows);checkRecipeMigrations(addingWorkflows,{access:true});assert.throws(()=>checkRecipeMigrations(addingWorkflows,{workflows:true}));
  assert.throws(()=>checkRecipeMigrations(rights,{workflows:true}));
  const people=[...workflows,{id:'007-r16-people',state:'applied'}];
  checkRecipeMigrations(people);checkRecipeMigrations(people,{workflows:true});checkRecipeMigrations(people,{people:true});
  assert.throws(()=>checkRecipeMigrations(workflows,{people:true}));
  const addingPeople=[...workflows,{id:'007-r16-people',state:'applying'}];
  checkRecipeMigrations(addingPeople);checkRecipeMigrations(addingPeople,{workflows:true});assert.throws(()=>checkRecipeMigrations(addingPeople,{people:true}));
  assert.throws(()=>checkRecipeMigrations([...addingWorkflows,people.at(-1)]));
  assert.throws(()=>checkRecipeMigrations([...people,{id:'008-unknown',state:'applied'}]));
  // Late 003 is only compatible with the complete existing 007 sequence.
  const projection={id:'003-r12-preview',state:'applied'};
  const projectionReady=[...base,projection,...people.slice(base.length)];
  checkRecipeMigrations(projectionReady);
  checkRecipeMigrations(projectionReady,{admin:true,access:true,workflows:true,people:true,clubProjection:true});
  assert.throws(()=>checkRecipeMigrations(people,{clubProjection:true}));
  assert.throws(()=>checkRecipeMigrations([...base,projection,...workflows.slice(base.length)]));
  assert.throws(()=>checkRecipeMigrations([...people,projection]));
  const projectionApplying=projectionReady.map(row=>row.id===projection.id?{...row,state:'applying'}:row);
  checkRecipeMigrations(projectionApplying,{admin:true,access:true,workflows:true,people:true});
  assert.throws(()=>checkRecipeMigrations(projectionApplying,{clubProjection:true}));
  assert.throws(()=>checkRecipeMigrations(projectionReady.map(row=>row.id==='007-r16-people'?{...row,state:'applying'}:row)));
  assert.throws(()=>checkRecipeMigrations(projectionReady.map(row=>row.id===projection.id?{...row,state:'rolling_back'}:row)));
  assert.throws(()=>checkRecipeMigrations([...base,{id:'005-r15-access-admin',state:'applied'}]));
  assert.throws(()=>configuredProject({GCLOUD_PROJECT:'livepalmes',GOOGLE_CLOUD_PROJECT:TEST_PROJECT}));
});

test('qualified database must be RECETTE, TLS and an exact server identity',async()=>{
  const recipe={scope:TEST_PROJECT,host:'fixture.example',port:3306,database:'fixture_recette',productionDatabase:'fixture_prod',user:'fixture',password:'fixture-only'};
  const uuid='fixture-server-uuid';
  const digest=createHash('sha256').update(JSON.stringify([recipe.host,recipe.port,recipe.database,recipe.user,uuid])).digest('hex');
  const env={GCLOUD_PROJECT:TEST_PROJECT,LP_MS_TEST_TARGET_DIGEST:digest};
  let released=0,ended=0,opened=0;
  const rows=['001-r10','002-r11-preview','004-r13-discipline-admin'].map(id=>({id,state:'applied'}));
  const makePool=(tls=true, database=recipe.database)=>options=>{
    opened++;assert.equal(options.multipleStatements,false);assert.equal(options.database,recipe.database);assert.ok(options.ssl);
    return {getConnection:async()=>({query:async sql=>sql.startsWith('SELECT DATABASE')?[[{db:database,uuid,version:'9.7.4'}]]:sql.startsWith('SHOW SESSION')?[[{Value:tls?'TLS_AES':''}]]:[rows],release:()=>{released++;}}),end:async()=>{ended++;}};
  };
  await assert.rejects(createQualifiedRecipePool(()=>JSON.stringify({...recipe,database:recipe.productionDatabase}),{env,createPool:makePool()}));
  assert.equal(opened,0);
  await assert.rejects(createQualifiedRecipePool(()=>JSON.stringify(recipe),{env,admin:true,createPool:makePool(false)}));
  await assert.rejects(createQualifiedRecipePool(()=>JSON.stringify(recipe),{env,admin:true,createPool:makePool(true,recipe.productionDatabase)}));
  await createQualifiedRecipePool(()=>JSON.stringify(recipe),{env,admin:true,createPool:makePool()});
  assert.deepEqual([opened,released,ended],[3,3,2]);
});

test('a warm account service must recheck the migration state for every account request',async()=>{
  const rows=['001-r10','002-r11-preview','004-r13-discipline-admin','005-r15-access-admin'].map(id=>({id,state:'applied'}));
  let queries=0;
  const pool={query:async sql=>{assert.equal(sql,'SELECT id,state FROM ms_schema_migrations ORDER BY id');queries++;return [rows];}};
  await assertAccessRecipeSchema(pool);
  rows.at(-1).state='applying';
  await assert.rejects(assertAccessRecipeSchema(pool),/Unexpected Multisport schema/);
  rows.at(-1).state='applied';
  await assertAccessRecipeSchema(pool);
  assert.equal(queries,3);
});
