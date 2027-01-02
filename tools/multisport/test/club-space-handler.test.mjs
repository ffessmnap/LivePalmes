import test from 'node:test';
import assert from 'node:assert/strict';
import {createAuthenticatedAdminHandler} from '../apps/server/admin-handler.mjs';
import {ClubAdminError} from '../apps/server/club-admin.mjs';
import {createClubSpaceService} from '../apps/server/club-space.mjs';

const origin='https://livepalmes-test-multisport.web.app';
const request=(path,method='GET',body)=>({url:'/api/multisport/admin/'+path,method,
  headers:{authorization:'Bearer fixture.token',origin,...(method==='POST'?{'content-type':'application/json'}:{})},body,bodyBytes:body?100:undefined});
function fixture(profile=null){
  const calls=[];
  const authorize=(id,uid)=>{if(uid!=='caller'||id!=='10')throw new ClubAdminError(403,'club_space_denied','Club non autorisé.');};
  const space={
    async list(uid){calls.push(['list',uid]);return{clubs:[]};},
    async detail(id,uid){calls.push(['detail',id,uid]);authorize(id,uid);return{clubId:id};},
    async mutate(id,body,uid){calls.push(['mutate',id,body,uid]);authorize(id,uid);return{clubId:id};},
    async responsibles(id,uid,query){calls.push(['responsibles',id,uid,query.get('cursor')]);authorize(id,uid);return{members:[],nextCursor:null};},
    async invitations(id,uid,query){calls.push(['invitations',id,uid,query.get('cursor')]);authorize(id,uid);return{invitations:[],nextCursor:null};},
  };
  const handler=createAuthenticatedAdminHandler({projectId:'livepalmes-test',
    verifyToken:async()=>({uid:'caller',aud:'livepalmes-test',iss:'https://securetoken.google.com/livepalmes-test'}),
    readProfile:async()=>profile,getServices:async()=>{calls.push(['legacy']);throw Error('Legacy route reached');},
    getClubSpace:async()=>space,mutationErrorClasses:[ClubAdminError]});
  return {handler,calls};
}

test('space routes accept an authenticated MS-only account and bind caller and exact club',async()=>{
  const {handler,calls}=fixture();
  const body={action:'update',expectedVersion:'1',fields:{phone:'01'}};
  assert.equal((await handler(request('club-space'))).status,200);
  assert.equal((await handler(request('club-space/10'))).status,200);
  assert.equal((await handler(request('club-space/10','POST',body))).status,200);
  assert.deepEqual(calls.slice(0,3),[['list','caller'],['detail','10','caller'],['mutate','10',body,'caller']]);
  assert.equal((await handler(request('club-space/10/responsibles?cursor=20'))).status,200);
  assert.equal((await handler(request('club-space/10/invitations?cursor=fixture'))).status,200);
  assert.deepEqual(calls.slice(-2),[['responsibles','10','caller','20'],['invitations','10','caller','fixture']]);
  for(const path of ['club-space/11','club-space/11/responsibles','club-space/11/invitations'])
    assert.equal((await handler(request(path))).status,403);
  assert.equal((await handler(request('club-space/11','POST',body))).status,403);
  assert.equal((await handler(request('club-space/10?uid=other'))).status,400);
  assert.equal((await handler(request('club-space/10/responsibles','POST',body))).status,405);
  assert.equal((await handler(request('clubs/10'))).status,403);
  assert.equal((await handler(request('clubs/10','POST',body))).status,403);
  assert.equal((await handler(request('catalog'))).status,403);
  assert(!calls.some(call=>call[0]==='legacy'));
});

test('club routes reject an inactive Firebase profile, invalid origin, missing token and non-JSON mutations',async()=>{
  const inactive=fixture({status:'inactive',capabilities:{'engagements.club.manage':true}});
  assert.equal((await inactive.handler(request('club-space'))).status,403);
  assert.equal((await inactive.handler(request('club-space/10'))).status,403);
  assert.deepEqual(inactive.calls,[]);
  const x=fixture();
  assert.equal((await x.handler({...request('club-space'),headers:{}})).status,401);
  assert.equal((await x.handler({...request('club-space'),headers:{authorization:'Bearer x',origin:'https://other.invalid'}})).status,403);
  assert.equal((await x.handler({...request('club-space/10','POST',{}),headers:{authorization:'Bearer x',origin}})).status,415);
  assert.deepEqual(x.calls,[]);
});

test('cursor validation occurs before access to SQL',async()=>{
  const service=createClubSpaceService({getConnection(){throw Error('SQL reached');}},null);
  for(const [kind,params] of [['responsibles','cursor=bad'],['responsibles','cursor=1&cursor=2'],['invitations','cursor=bad'],['invitations','unknown=x']]){
    await assert.rejects(service[kind]('1','caller',new URLSearchParams(params)),error=>error instanceof ClubAdminError&&error.code==='club_space_input');
  }
});
