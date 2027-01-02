import assert from 'node:assert/strict';
import { chromium } from 'playwright-core';
import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { join, extname } from 'node:path';
import { AccessAdminMutation } from '@livepalmes/contracts';
import { createAuthenticatedAdminHandler } from '../apps/server/admin-handler.mjs';
import connectedHosting from '../../multisport-connected-preview.js';

const root = fileURLToPath(new URL('../.local/portal-admin-dist/', import.meta.url));
const origin = 'https://livepalmes-test-multisport.web.app';
const mime = { '.html':'text/html', '.js':'text/javascript', '.css':'text/css' };
const now = Math.floor(Date.now()/1000), b64 = obj => Buffer.from(JSON.stringify(obj)).toString('base64url');
const adminUid = 'fixture-admin', memberUid = 'fixture-member';
const token = uid => `${b64({alg:'none',typ:'JWT'})}.${b64({aud:'livepalmes-test',iss:'https://securetoken.google.com/livepalmes-test',sub:uid,user_id:uid,iat:now,exp:now+3600,auth_time:now,email:`${uid}@example.invalid`,email_verified:true,firebase:{sign_in_provider:'password'}})}.fixture`;
let memberStatus='active';
const profile = uid => ({uid,email:`${uid}@example.invalid`,displayName:uid===adminUid?'Gestionnaire fictif':'Membre fictif',firebaseStatus:uid===memberUid?memberStatus:'active',legacyGeneral:uid===adminUid});
const grants = [], operations = [];
const roles = [{code:'national',label:'Administrateur national',scopeType:'national',capabilities:['ms.discipline.manage'],version:'1'}];
const disciplines = [{id:'1',code:'NAP',name:'Nage avec palmes',status:'pilote'},{id:'2',code:'PSP',name:'Plongée sportive en piscine',status:'pilote'}];
const detail = uid => ({uid,msStatus:uid===memberUid&&grants.length?'active':'unregistered',revision:uid===memberUid&&grants.length?String(operations.length):null,grants:uid===memberUid?grants:[]});
const handler = createAuthenticatedAdminHandler({
  projectId:'livepalmes-test',verifyToken:async value=>{const uid=[adminUid,memberUid].find(item=>token(item)===value);assert(uid);return {uid,aud:'livepalmes-test',iss:'https://securetoken.google.com/livepalmes-test'};},
  readProfile:async uid=>({status:'active',capabilities:{'admin.full':uid===adminUid}}),
  getServices:async()=>({directory:{catalog:async()=>({totalClubs:0,disciplines:disciplines.map(({id,...d})=>({...d,version:'1',active:0,dormant:0,inactive:0}))}),directory:async()=>({clubs:[],nextCursor:null})}}),
  getAccessServices:async()=>({self:async (uid,{legacyGeneral})=>({...detail(uid),legacyGeneral,managementAllowed:legacyGeneral}),
    options:async()=>({roles,disciplines,territories:[]}),summaries:async uids=>uids.map(uid=>({uid,msStatus:detail(uid).msStatus,grantCount:detail(uid).grants.filter(g=>g.effective).length})),
    mutate:async (uid,body,actor)=>{
      assert.equal(uid,memberUid);assert.deepEqual(actor,{uid:adminUid,legacyGeneral:true,targetActive:true});
      const command=AccessAdminMutation.parse(body);operations.push(command);const instant='2027-01-02T10:00:00.000Z';
      if(command.action==='grant') {assert.deepEqual(command.scope,{type:'national',disciplineId:'2'});assert.equal(command.expectedVersion,null);grants.push({id:'1',roleCode:'national',roleVersion:'1',scope:command.scope,scopeLabel:'Plongée sportive en piscine (PSP)',status:'active',effective:true,effectiveAt:instant,expiresAt:null,revokedAt:null,version:'1',capabilities:['ms.discipline.manage'],activeDisciplineIds:[]});}
      else {assert.equal(command.grantId,'1');assert.equal(command.expectedVersion,'1');Object.assign(grants[0],{status:'revoked',effective:false,revokedAt:instant,version:'2'});}
      return {operationId:command.operationId,grant:grants[0],accountVersion:String(operations.length),replayed:false,changed:true};
    }}),
  accessProfiles:{list:async params=>({accounts:(params.get('search')?[memberUid]:[adminUid,memberUid]).map(profile),nextCursor:null}),detail:async uid=>({...detail(uid),...profile(uid),legacyCapabilities:uid===adminUid?['admin.full']:['club.manage']}),target:async uid=>({account:profile(uid),targetActive:true})},
});
const browser=await chromium.launch({executablePath:process.env.LIVEPALMES_DEMO_BROWSER||'C:/Program Files/Google/Chrome/Application/chrome.exe',headless:true});
const unexpected=[];
async function session(uid){
  const context=await browser.newContext({serviceWorkers:'block',viewport:{width:1280,height:850}}), requests=[];
  await context.route('**/*',async route=>{
    const request=route.request(), url=new URL(request.url());
    if(url.origin===origin){
      if(url.pathname.startsWith('/api/multisport/')){
        requests.push(`${request.method()} ${url.pathname}`);
        const response=await handler({method:request.method(),url:url.pathname+url.search,headers:await request.allHeaders(),body:request.method()==='POST'?request.postDataJSON():undefined,bodyBytes:request.postDataBuffer()?.length});
        await route.fulfill({status:response.status,headers:response.headers,contentType:'application/json',body:JSON.stringify(response.body)});return;
      }
      if(!url.pathname.startsWith('/multisport-test/')){unexpected.push(url.origin+url.pathname);await route.abort();return;}
      const relative=url.pathname.slice('/multisport-test/'.length)||'connected.html';
      await route.fulfill({status:200,contentType:mime[extname(relative)]||'application/octet-stream',headers:connectedHosting.HEADERS,body:await readFile(join(root,relative))});return;
    }
    if(url.hostname==='identitytoolkit.googleapis.com'){
      const email=`${uid}@example.invalid`;
      const response=url.pathname.includes('accounts:lookup')?{users:[{localId:uid,email,emailVerified:true,providerUserInfo:[{providerId:'password',email,rawId:email}]}]}:{localId:uid,email,idToken:token(uid),refreshToken:'fixture-refresh',expiresIn:'3600',registered:true};
      await route.fulfill({status:200,contentType:'application/json',body:JSON.stringify(response),headers:{'Access-Control-Allow-Origin':origin}});return;
    }
    unexpected.push(url.origin+url.pathname);await route.abort();
  });
  const page=await context.newPage();await page.goto(origin+'/multisport-test/',{waitUntil:'domcontentloaded'});
  await page.getByLabel('Adresse e-mail').fill(`${uid}@example.invalid`);await page.getByLabel('Mot de passe').fill('fixture-only');await page.getByRole('button',{name:'Se connecter'}).click();
  return {page,context,requests};
}
try {
  const admin=await session(adminUid), a=admin.page;
  await a.getByRole('button',{name:'Comptes et habilitations'}).click();
  await a.getByRole('button',{name:'Voir les habilitations de Membre fictif'}).click();
  await a.getByRole('heading',{name:'Droits historiques NAP'}).waitFor();
  await a.getByRole('button',{name:'Ajouter une habilitation'}).click();
  await a.locator('#access-role').selectOption('national');await a.locator('#access-discipline').selectOption('2');
  await a.getByRole('button',{name:'Préparer l’attribution'}).click();assert.equal(operations.length,0);
  await a.getByRole('button',{name:'Confirmer l’attribution'}).click();await a.getByText('Habilitation Multisport enregistrée.',{exact:true}).waitFor();assert.equal(operations.length,1);
  const member=await session(memberUid), m=member.page;
  await m.getByRole('heading',{name:'Mes habilitations'}).waitFor();await m.getByText('Plongée sportive en piscine (PSP)').waitFor();
  assert.equal(await m.getByRole('button',{name:'Comptes et habilitations'}).count(),0);
  assert.deepEqual(member.requests,['GET /api/multisport/admin/workflows/context','GET /api/multisport/admin/access/me']);
  memberStatus='inactive';
  await a.getByRole('button',{name:'Actualiser la fiche'}).click();
  await a.getByText(/compte Firebase doit être actif/i).waitFor();
  assert(await a.getByRole('button',{name:'Ajouter une habilitation'}).isDisabled());
  assert(await a.getByRole('button',{name:/Retirer Administrateur national/}).isEnabled());
  memberStatus='active';
  await a.getByRole('button',{name:'Actualiser la fiche'}).click();
  await a.getByRole('button',{name:'Ajouter une habilitation'}).waitFor();
  await a.getByText(/compte Firebase doit être actif/i).waitFor({state:'hidden'});
  await a.getByRole('button',{name:/Retirer Administrateur national/}).click();assert.equal(operations.length,1);
  await a.getByRole('button',{name:'Confirmer le retrait'}).click();await a.getByText('Habilitation Multisport retirée.').waitFor();assert.equal(operations.length,2);
  await m.getByRole('button',{name:'Actualiser mes droits'}).click();await m.getByText('Aucune habilitation Multisport effective.').waitFor();
  assert(member.requests.every(path=>['GET /api/multisport/admin/access/me','GET /api/multisport/admin/workflows/context'].includes(path)));
  for(const page of [a,m]){await page.setViewportSize({width:390,height:850});assert(await page.evaluate(()=>document.documentElement.scrollWidth <= window.innerWidth+1));}
  assert.deepEqual(unexpected,[]);await member.context.close();await admin.context.close();
  console.log('Parcours comptes : attribution PSP, lecture personnelle isolée, retrait et rafraîchissement, mobile, aucun appel extérieur.');
} finally { await browser.close(); }
