import test from 'node:test';
import assert from 'node:assert/strict';
import { createAuthenticatedAdminHandler } from '../apps/server/admin-handler.mjs';
const origin='https://livepalmes-test-multisport.web.app';
const headers={authorization:'Bearer fixture.token',origin};
const request=(path,method='GET',body)=>({url:'/api/multisport/admin/'+path,method,headers:method==='POST'?{...headers,'content-type':'application/json'}:headers,body,bodyBytes:body?100:undefined});
function fixture({profile={status:'active',capabilities:{'admin.full':true}},managementAllowed=profile.capabilities?.['admin.full']===true}={}){
 const calls=[];
 const access={
  async self(uid,opts){calls.push(['self',uid,opts]);return {uid,legacyGeneral:opts.legacyGeneral,managementAllowed,msStatus:'active',revision:'1',grants:[]};},
  async options(){calls.push(['options']);return {roles:[]};},
  async summaries(uids){calls.push(['summaries',uids]);return uids.map(uid=>({uid,msStatus:'active',revision:'1',grantCount:2}));},
  async mutate(uid,body,actor){calls.push(['mutate',uid,body,actor]);return {operationId:body.operationId};},
 };
 const accessProfiles={async list(params){calls.push(['list',params.get('search')]);return {accounts:[{uid:'fixture-target',email:null,displayName:null,firebaseStatus:'active',legacyGeneral:false}],nextCursor:null};},async detail(uid,service){assert.equal(service,access);calls.push(['detail',uid]);return {uid};},async target(uid){calls.push(['target',uid]);return {account:{uid},targetActive:true};}};
 const handler=createAuthenticatedAdminHandler({projectId:'livepalmes-test',verifyToken:async()=>({uid:'fixture-caller',aud:'livepalmes-test',iss:'https://securetoken.google.com/livepalmes-test'}),readProfile:async()=>profile,getServices:async()=>{calls.push(['legacy']);return {directory:{catalog:async()=>({totalClubs:1})}};},getAccessServices:async()=>{calls.push(['access']);return access;},accessProfiles});
 return {handler,calls};
}

test('non-general accounts see their own access context only, never private accounts or old administration',async()=>{
 const x=fixture({profile:{status:'active',capabilities:{'engagements.club.manage':true}}});
 const result=await x.handler(request('access/me'));assert.equal(result.status,200);assert.equal(result.body.uid,'fixture-caller');assert.equal(result.body.managementAllowed,false);
 assert.equal((await x.handler(request('access/me?uid=fixture-target'))).status,400);
 for(const path of ['access/accounts','access/accounts/fixture-target','access/options','catalog','clubs/1'])assert.equal((await x.handler(request(path))).status,403);
 assert.equal((await x.handler(request('access/accounts/fixture-target','POST',{action:'grant'}))).status,403);
 assert.deepEqual(x.calls,[['access'],['self','fixture-caller',{legacyGeneral:false}]]);
 const suspended=fixture({profile:{status:'inactive',capabilities:{'admin.full':true}}});assert.equal((await suspended.handler(request('access/me'))).status,403);assert.deepEqual(suspended.calls,[]);
});

test('general admin directory and grant mutation recheck authority and bind target/actor server-side',async()=>{
 const x=fixture();
 const page=await x.handler(request('access/accounts?search=fixture-target'));assert.equal(page.status,200);assert.equal(page.body.accounts[0].grantCount,2);
 assert.deepEqual(x.calls.slice(-2),[['list','fixture-target'],['summaries',['fixture-target']]]);
 assert.equal((await x.handler(request('access/accounts/fixture-target'))).status,200);
 const body={action:'grant',operationId:'fixture-operation'};
 const change=await x.handler(request('access/accounts/fixture-target','POST',body));assert.equal(change.status,200);
 assert.deepEqual(x.calls.at(-1),['mutate','fixture-target',body,{uid:'fixture-caller',legacyGeneral:true,targetActive:true}]);
 assert.equal((await x.handler(request('access/accounts/fixture-target?uid=other'))).status,400);
 const unavailable=fixture({managementAllowed:false});assert.equal((await unavailable.handler(request('access/accounts'))).status,403);assert(!unavailable.calls.some(c=>c[0]==='list'));
 assert.equal((await unavailable.handler(request('catalog'))).status,200);
});

test('future MySQL general grants cannot bypass legacy admin gate for existing modules',async()=>{
 const x=fixture({profile:{status:'active',capabilities:{}},managementAllowed:true});
 assert.equal((await x.handler(request('catalog'))).status,403);
 assert.equal((await x.handler(request('access/accounts'))).status,403);
 assert.deepEqual(x.calls,[]);
});
