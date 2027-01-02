import test from 'node:test';
import assert from 'node:assert/strict';
import {createAuthenticatedAdminHandler} from '../apps/server/admin-handler.mjs';
import {ClubTerritoryAdminError, parseClubTerritoryCorrection} from '../apps/server/club-territory-admin.mjs';

const origin='https://livepalmes-test-multisport.web.app';
const command={operationId:'00000000-0000-4000-8000-000000000001',expectedVersion:'1',territoryId:'7',reason:'Motif fictif',evidenceRef:'Référence fictive'};
const req=(path,method='GET',body)=>({url:'/api/multisport/admin/'+path,method,headers:{authorization:'Bearer fixture.token',origin,...(method==='POST'?{'content-type':'application/json'}:{})},body,bodyBytes:body?100:undefined});
function fixture(profile=null,allow=true){
  const calls=[];
  const authorize=(actor)=>{if(!allow)throw new ClubTerritoryAdminError(403,'territory_access_denied','Validateur requis.');assert.equal(actor.uid,'caller');};
  const service={
    async detail(id,actor){calls.push(['detail',id,actor]);authorize(actor);return {clubId:id};},
    async mutate(id,body,actor){calls.push(['mutate',id,actor]);authorize(actor);return parseClubTerritoryCorrection(body);}
  };
  const handler=createAuthenticatedAdminHandler({projectId:'livepalmes-test',verifyToken:async()=>({uid:'caller',aud:'livepalmes-test',iss:'https://securetoken.google.com/livepalmes-test'}),readProfile:async()=>profile,getServices:async()=>{throw Error('Legacy route reached');},getClubTerritory:async()=>service,mutationErrorClasses:[ClubTerritoryAdminError]});
  return {handler,calls};
}
test('territory routes allow a MS-only validator and bind the actor and exact club',async()=>{
  const {handler,calls}=fixture();
  assert.equal((await handler(req('club-territories/10'))).status,200);
  assert.equal((await handler(req('club-territories/10','POST',command))).status,200);
  assert.deepEqual(calls,[['detail','10',{uid:'caller',profile:null}],['mutate','10',{uid:'caller',profile:null}]]);
  assert.equal((await handler(req('club-territories/10','POST',{...command,actor:'spoof'}))).status,400);
  assert.equal((await handler(req('club-territories/10?uid=other'))).status,400);
  assert.equal((await handler(req('club-territories/10','DELETE'))).status,405);
  assert.equal((await handler(req('clubs/10'))).status,403);
  const denied=fixture(null,false);
  assert.equal((await denied.handler(req('club-territories/10'))).status,403);
  assert.equal((await denied.handler(req('club-territories/10','POST',command))).status,403);
});
test('territory routes reject inactive Firebase profiles, foreign origins and missing token',async()=>{
  const inactive=fixture({status:'inactive',capabilities:{'admin.full':true}});
  assert.equal((await inactive.handler(req('club-territories/10'))).status,403);
  assert.deepEqual(inactive.calls,[]);
  const {handler,calls}=fixture();
  assert.equal((await handler({...req('club-territories/10'),headers:{}})).status,401);
  assert.equal((await handler({...req('club-territories/10'),headers:{authorization:'Bearer x',origin:'https://other.invalid'}})).status,403);
  assert.equal((await handler({...req('club-territories/10','POST',command),headers:{authorization:'Bearer x',origin}})).status,415);
  assert.deepEqual(calls,[]);
});
