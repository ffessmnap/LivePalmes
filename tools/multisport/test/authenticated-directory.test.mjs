import test from 'node:test';
import assert from 'node:assert/strict';
import { createAuthenticatedDirectoryHandler, TEST_PROJECT } from '../apps/server/auth-handler.mjs';
function setup({token,profile,authError=false,profileError=false}={}){
 let profiles=0,services=0,reads=0,revocations=0;
 const handler=createAuthenticatedDirectoryHandler({projectId:TEST_PROJECT,verifyToken:async value=>{revocations++;assert.equal(value,'valid.token');if(authError)throw Error();return token??{uid:'fixture',aud:TEST_PROJECT,iss:'https://securetoken.google.com/'+TEST_PROJECT};},readProfile:async uid=>{profiles++;assert.equal(uid,'fixture');if(profileError)throw Error();return profile??{status:'active',capabilities:{'admin.full':true}};},getDirectory:async()=>{services++;return{catalog:async()=>{reads++;return{totalClubs:1,disciplines:[]};},directory:async()=>{reads++;return{clubs:[],nextCursor:null};}};}});
 return {handler,counts:()=>({profiles,services,reads,revocations})};
}
const request=(headers={},method='GET',url='/api/multisport/directory')=>({headers,method,url});
test('sole TEST project and strictly read-only route',async()=>{
 assert.throws(()=>createAuthenticatedDirectoryHandler({projectId:'livepalmes'}));
 const x=setup();
 assert.equal((await x.handler(request({authorization:'Bearer valid.token'},'POST'))).status,405);
 assert.equal((await x.handler(request({authorization:'Bearer valid.token'},'GET','/other'))).status,404);
 assert.equal((await x.handler(request({authorization:'Bearer valid.token',origin:'https://livepalmes.web.app'}))).status,403);
 assert.deepEqual(x.counts(),{profiles:0,services:0,reads:0,revocations:0});
});
test('rejects unauthenticated, revoked, wrong-project and unauthorized profiles before SQL',async()=>{
 const x=setup();assert.equal((await x.handler(request())).status,401);assert.equal(x.counts().reads,0);
 const revoked=setup({authError:true});assert.equal((await revoked.handler(request({authorization:'Bearer valid.token'}))).status,401);assert.equal(revoked.counts().services,0);assert.equal(revoked.counts().profiles,0);
 const other=setup({token:{uid:'fixture',aud:'livepalmes',iss:'https://securetoken.google.com/livepalmes'}});assert.equal((await other.handler(request({authorization:'Bearer valid.token'}))).status,401);assert.equal(other.counts().profiles,0);
 for(const profile of [{status:'inactive',capabilities:{'admin.full':true}},{status:'active',capabilities:{'engagements.national.manage':true}},{status:'active',capabilities:{'engagements.club.manage':true}}]){
  const y=setup({profile});assert.equal((await y.handler(request({authorization:'Bearer valid.token'}))).status,403);assert.equal(y.counts().services,0);
 }
 const failed=setup({profileError:true});assert.equal((await failed.handler(request({authorization:'Bearer valid.token'}))).status,503);assert.equal(failed.counts().services,0);
});
test('only active general administrator receives read-only data, no cache',async()=>{
 const x=setup();
 const response=await x.handler(request({authorization:'Bearer valid.token',origin:'https://livepalmes-test--connected-test.web.app'},'GET','/api/multisport/disciplines'));
 assert.equal(response.status,200);assert.equal(response.body.totalClubs,1);assert.equal(response.headers['Cache-Control'],'private, no-store');assert.deepEqual(x.counts(),{profiles:1,services:1,reads:1,revocations:1});
});

test('permanent TEST site and existing preview origins are allowed while other sites are refused',async()=>{
 const x=setup();
 for(const origin of ['https://livepalmes-test-multisport.web.app','https://livepalmes-test--connected-test.web.app'])assert.equal((await x.handler(request({authorization:'Bearer valid.token',origin}))).status,200);
 assert.equal((await x.handler(request({authorization:'Bearer valid.token',origin:'https://livepalmes-multisport.web.app'}))).status,403);
});
