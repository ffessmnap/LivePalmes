import assert from 'node:assert/strict';
import { chromium } from 'playwright-core';
import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { join,extname } from 'node:path';
import { ClubAdminMutation, DisciplineAdminCommand } from '@livepalmes/contracts';
import { createAuthenticatedAdminHandler } from '../apps/server/admin-handler.mjs';
import connectedHosting from '../../multisport-connected-preview.js';

const root = fileURLToPath(new URL('../.local/portal-admin-dist/',import.meta.url));
const origin = 'https://livepalmes-test-multisport.web.app';
const mime = {'.html':'text/html','.js':'text/javascript','.css':'text/css'};
const now = Math.floor(Date.now()/1000);
const b64 = obj => Buffer.from(JSON.stringify(obj)).toString('base64url');
const idToken = b64({alg:'none',typ:'JWT'})+'.'+b64({aud:'livepalmes-test',iss:'https://securetoken.google.com/livepalmes-test',sub:'test-fixture',user_id:'test-fixture',iat:now,exp:now+3600,auth_time:now,email:'fixture@example.invalid',email_verified:true,firebase:{sign_in_provider:'password'}})+'.fixture';
const credential = {localId:'test-fixture',email:'fixture@example.invalid',idToken,refreshToken:'fixture-refresh',expiresIn:'3600',registered:true};
const blocked = 'Engagements non couverts par cette version.';
const nap = {code:'NAP',name:'Nage avec palmes',status:'pilote',version:'1'};
const psp = {code:'PSP',name:'Plongée sportive en piscine',status:'pilote',version:'1'};
const definitions = [nap, psp];
let detail={clubId:'1',version:'1',officialName:'Club fictif',shortName:'CF',federalNumber:'01234567',countryCode:'FR',city:'Ville fictive',
  contacts:{streetAddress:null,postalCode:null,generalEmail:null,phone:null,website:null},
  visibility:{publicAddress:false,publicPostalCode:false,publicEmail:false,publicPhone:false,publicWebsite:false},napReferenced:true,coordinatesEditable:true,coordinatesReason:null,
  disciplines:[{...nap,federalPractice:'yes',operationalStatus:'active',activationAllowed:false,activationReason:'NAP historique protégée.',deactivationAllowed:false,deactivationReason:'NAP historique protégée.'},{...psp,version:null,federalPractice:'unknown',operationalStatus:'inactive',activationAllowed:true,activationReason:null,deactivationAllowed:false,deactivationReason:blocked}]};
const writes=[];
const catalog = () => ({totalClubs:1,disciplines:definitions.map(d=>({...d,active:detail.disciplines.some(x=>x.code===d.code&&x.operationalStatus==='active')?1:0,dormant:0,inactive:detail.disciplines.some(x=>x.code===d.code&&x.operationalStatus==='active')?0:1}))});
const directory = () => ({clubs:[{clubId:detail.clubId,version:detail.version,officialName:detail.officialName,shortName:detail.shortName,city:detail.city,countryCode:detail.countryCode,federalNumber:detail.federalNumber,napReferenced:detail.napReferenced,disciplines:detail.disciplines.map(d=>({disciplineCode:d.code,federalPractice:d.federalPractice,operationalStatus:d.operationalStatus}))}],nextCursor:null});
const inc = v => String(BigInt(v)+1n);
const handler = createAuthenticatedAdminHandler({projectId:'livepalmes-test',verifyToken:async token=>{assert.equal(token,idToken);return {uid:'test-fixture',aud:'livepalmes-test',iss:'https://securetoken.google.com/livepalmes-test'};},readProfile:async()=>({status:'active',capabilities:{'admin.full':true}}),getAccessServices:async()=>({self:async uid=>({uid,msStatus:'unregistered',revision:null,legacyGeneral:true,managementAllowed:true,grants:[]})}),accessProfiles:{},getServices:async()=>({directory:{catalog:async()=>catalog(),directory:async()=>directory()},disciplines:{mutate:async (input,actor)=>{
  const command=DisciplineAdminCommand.parse(input);assert.equal(actor,'test-fixture');writes.push(command);
  const d={code:command.code,name:command.name,status:command.status,version:'1'};
  assert.equal(command.action,'create');definitions.push(d);
  detail.disciplines.push({...d,version:null,federalPractice:'unknown',operationalStatus:'inactive',activationAllowed:false,activationReason:'Module en préparation.',deactivationAllowed:false,deactivationReason:blocked});
  return {operationId:command.operationId,discipline:d,changed:true};
}},clubs:{detail:async id=>{assert.equal(id,detail.clubId);return detail;},mutate:async(id,input,actor)=>{
  assert.equal(id,detail.clubId);assert.equal(actor,'test-fixture');
  const command=ClubAdminMutation.parse(input);writes.push(command);assert.equal(command.expectedVersion,detail.version);
  if(command.action==='update'){assert.deepEqual(command.fields,{city:'Nouvelle ville'});detail={...detail,city:command.fields.city,version:inc(detail.version)};}
  else{assert.equal(command.disciplineCode,'PSP');assert.equal(command.target,'active');detail={...detail,version:inc(detail.version),disciplines:detail.disciplines.map(d=>d.code==='PSP'?{...d,version:'1',operationalStatus:'active',activationAllowed:false,activationReason:'Déjà active.'}:d)};}
  return {operationId:command.operationId,clubId:id,version:detail.version,action:command.action,replayed:false,changed:true};
}}})});
const browser=await chromium.launch({executablePath:process.env.LIVEPALMES_DEMO_BROWSER||'C:/Program Files/Google/Chrome/Application/chrome.exe',headless:true});
try {
 const context=await browser.newContext({serviceWorkers:'block',viewport:{width:1280,height:850}});
 const unexpected=[];
 await context.route('**/*',async route=>{
  const request=route.request(), url=new URL(request.url());
  if(url.origin===origin){
   if(url.pathname.startsWith('/api/multisport/')){
    const response=await handler({method:request.method(),url:url.pathname+url.search,headers:await request.allHeaders(),body:request.method()==='POST'?request.postDataJSON():undefined,bodyBytes:request.postDataBuffer()?.length});
    await route.fulfill({status:response.status,headers:response.headers,contentType:'application/json',body:JSON.stringify(response.body)});return;
   }
   if(!url.pathname.startsWith('/multisport-test/')){unexpected.push(url.origin+url.pathname);await route.abort();return;}
   const relative=url.pathname.slice('/multisport-test/'.length)||'connected.html';
   const bytes=await readFile(join(root,relative));
   await route.fulfill({status:200,contentType:mime[extname(relative)]||'application/octet-stream',headers:connectedHosting.HEADERS,body:bytes});return;
  }
  if(url.hostname==='identitytoolkit.googleapis.com'){
   const response=url.pathname.includes('accounts:lookup')?{users:[{localId:'test-fixture',email:'fixture@example.invalid',emailVerified:true,providerUserInfo:[{providerId:'password',email:'fixture@example.invalid',rawId:'fixture@example.invalid'}]}]}:credential;
   await route.fulfill({status:200,contentType:'application/json',body:JSON.stringify(response),headers:{'Access-Control-Allow-Origin':origin}});return;
  }
  unexpected.push(url.origin+url.pathname);await route.abort();
 });
 const page=await context.newPage();
 await page.goto(origin+'/multisport-test/',{waitUntil:'domcontentloaded'});
 await page.getByLabel('Adresse e-mail').fill('fixture@example.invalid');await page.getByLabel('Mot de passe').fill('fixture-password');await page.getByRole('button',{name:'Se connecter'}).click();
 await page.getByText('Club fictif',{exact:true}).waitFor();
 await page.getByRole('button',{name:'Gestion des disciplines'}).click();
 await page.locator('#discipline-admin-code').fill('HOCKEY');
 await page.locator('#discipline-admin-name').fill('Hockey fictif');
 await page.getByRole('button',{name:'Préparer le brouillon'}).click();
 assert.equal(writes.length,0);
 await page.getByRole('button',{name:'Enregistrer la discipline'}).click();
 await page.getByRole('button',{name:'Préparer la modification de HOCKEY'}).waitFor();
 assert.equal(writes.length,1);
 await page.getByRole('button',{name:'Annuaire des clubs'}).click();
 await page.getByRole('button',{name:'Gérer Club fictif'}).click();
 await page.locator('#club-editor-city').fill('Nouvelle ville');
 await page.getByRole('button',{name:'Enregistrer les coordonnées'}).click();
 await page.getByText('Modifications enregistrées dans le référentiel Multisport.').waitFor();
 await page.locator('.club-discipline-grid article.nap button').waitFor();
 assert(await page.locator('.club-discipline-grid article.nap button').isDisabled());
 const activate=page.locator('.club-discipline-grid article.psp').getByRole('button',{name:'Activer'});
 await activate.click();
 assert.equal(writes.length,2);
 await page.getByRole('button',{name:'Confirmer'}).click();
 const dormant=page.locator('.club-discipline-grid article.psp').getByRole('button',{name:'Mettre en sommeil'});
 await dormant.waitFor();assert(await dormant.isDisabled());
 assert.equal(writes.length,3);
 for(const width of [1280,390]){
  await page.setViewportSize({width,height:850});
  assert(await page.evaluate(()=>document.documentElement.scrollWidth <= window.innerWidth+1));
 }
 await page.getByRole('button',{name:'Retour à l’annuaire'}).click();
 await page.getByText('CF · Nouvelle ville').waitFor();
 assert.deepEqual(unexpected,[]);
 assert.equal(detail.disciplines.find(d=>d.code==='NAP').operationalStatus,'active');
 console.log('Interface administration TEST synthétique : disciplines, coordonnées, activation PSP, garde-fous NAP/désactivation et responsive vérifiés.');
 await context.close();
} finally { await browser.close(); }
