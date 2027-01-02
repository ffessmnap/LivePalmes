import assert from 'node:assert/strict';
import {existsSync} from 'node:fs';
import {readFile} from 'node:fs/promises';
import {fileURLToPath} from 'node:url';
import {join,extname} from 'node:path';
import {chromium} from 'playwright-core';
import {ClubTerritoryCorrection} from '@livepalmes/contracts';
import connectedHosting from '../../multisport-connected-preview.js';

const root=fileURLToPath(new URL('../.local/portal-admin-dist/',import.meta.url));
const origin='https://livepalmes-test-multisport.web.app';
const mime={'.html':'text/html','.js':'text/javascript','.css':'text/css'};
const now=Math.floor(Date.now()/1000), b64=obj=>Buffer.from(JSON.stringify(obj)).toString('base64url');
const token=uid=>b64({alg:'none',typ:'JWT'})+'.'+b64({aud:'livepalmes-test',iss:'https://securetoken.google.com/livepalmes-test',sub:uid,user_id:uid,iat:now,exp:now+3600,auth_time:now,email:uid+'@example.invalid',email_verified:true,firebase:{sign_in_provider:'password'}})+'.fixture';
const region1={id:'10',code:'R01',name:'Grand Est'},region2={id:'11',code:'R02',name:'Nouvelle Aquitaine'};
const club={id:'90',name:'Club fictif du référentiel',shortName:'CF',city:'Ville fictive',federalNumber:'F90'};
function context(uid,roleUid=uid){
 const legacyGeneral=roleUid==='legacy',validator=roleUid==='validator',national=roleUid==='national';
 const role=validator?'reference-validator':'national';
 const grants=validator||national?[{id:'1',roleCode:role,roleVersion:'1',scope:validator?{type:'general'}:{type:'national',disciplineId:'1'},scopeLabel:'Fictif',status:'active',effective:true,effectiveAt:'2026-01-02T10:00:00.000Z',expiresAt:null,revokedAt:null,version:'1',capabilities:validator?['ms.reference.validate']:['ms.discipline.manage'],activeDisciplineIds:[]}]:[];
 return {access:{uid,msStatus:grants.length?'active':'unregistered',revision:grants.length?'1':null,legacyGeneral,managementAllowed:legacyGeneral,grants},emailVerified:true,canRoster:legacyGeneral||national,canReview:legacyGeneral||national,canRequest:true,canInvite:false};
}
const executablePath=[process.env.LIVEPALMES_DEMO_BROWSER,'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe','C:/Program Files/Google/Chrome/Application/chrome.exe'].find(p=>p&&existsSync(p));
const browser=await chromium.launch({executablePath,headless:true,args:['--disable-background-networking']});
async function session(uid,width){
 const ctx=await browser.newContext({serviceWorkers:'block',viewport:{width,height:850},isMobile:width<600,hasTouch:width<600});
 const calls=[],writes=[],unexpected=[];
 let detail={clubId:club.id,version:'1',territory:null,legacyFallback:region1,effectiveRegion:region1,canClear:false,editable:true,regions:[region1,region2]};
 await ctx.route('**/*',async route=>{
  const request=route.request(),url=new URL(request.url());
  if(url.origin===origin){
   if(url.pathname.startsWith('/api/multisport/')){
    const path=url.pathname.replace('/api/multisport/admin/','');calls.push(path);let body;
    if(path==='workflows/context')body=context(uid,uid==='validator-later'?(calls.filter(entry=>entry===path).length>1?'validator':'national'):uid);
    else if(path==='catalog'&&uid==='legacy')body={totalClubs:1,disciplines:[{code:'NAP',name:'Nage avec palmes',status:'pilote',version:'1',active:0,dormant:0,inactive:1}]};
    else if(path==='directory'&&uid==='legacy')body={clubs:[],nextCursor:null};
    else if(path==='workflows/clubs'&&['legacy','validator','validator-later'].includes(uid)){assert.equal(url.searchParams.get('search'),'CF');body={clubs:[club]};}
    else if(path==='club-territories/90'&&['legacy','validator','validator-later'].includes(uid)){
      if(request.method()==='POST'){
       const command=ClubTerritoryCorrection.parse(request.postDataJSON());writes.push(command);assert.equal(command.expectedVersion,detail.version);assert.equal(command.territoryId,region2.id);
       detail={...detail,territory:region2,effectiveRegion:region2,version:'2'};
       body={operationId:command.operationId,clubId:club.id,version:'2',territoryId:region2.id,changed:true,replayed:false};
      }else body=detail;
    }else{unexpected.push(path);await route.fulfill({status:403,contentType:'application/json',body:JSON.stringify({error:'Périmètre refusé'})});return;}
    assert.equal(await request.headerValue('authorization'),'Bearer '+token(uid));await route.fulfill({status:200,contentType:'application/json',body:JSON.stringify(body)});return;
   }
   if(!url.pathname.startsWith('/multisport-test/')){unexpected.push(url.pathname);await route.abort();return;}
   const relative=url.pathname.slice('/multisport-test/'.length)||'connected.html';await route.fulfill({status:200,contentType:mime[extname(relative)]||'application/octet-stream',headers:connectedHosting.HEADERS,body:await readFile(join(root,relative))});return;
  }
  if(url.hostname==='identitytoolkit.googleapis.com'){
   const email=uid+'@example.invalid';const body=url.pathname.includes('accounts:lookup')?{users:[{localId:uid,email,emailVerified:true,providerUserInfo:[{providerId:'password',email,rawId:email}]}]}:{localId:uid,email,idToken:token(uid),refreshToken:'fixture-refresh',expiresIn:'3600',registered:true};
   await route.fulfill({status:200,contentType:'application/json',body:JSON.stringify(body),headers:{'Access-Control-Allow-Origin':origin}});return;
  }
  unexpected.push(url.origin+url.pathname);await route.abort();
 });
 const page=await ctx.newPage();await page.goto(origin+'/multisport-test/',{waitUntil:'domcontentloaded'});await page.getByLabel('Adresse e-mail').fill(uid+'@example.invalid');await page.getByLabel('Mot de passe').fill('fixture-only');await page.getByRole('button',{name:'Se connecter',exact:true}).click();
 return {ctx,page,calls,writes,unexpected};
}
try{
 for(const [uid,width] of [['legacy',1440],['validator',390],['validator-later',390]]){
  const x=await session(uid,width),p=x.page;
  if(uid==='validator-later'){await p.getByRole('heading',{name:'Mes habilitations',exact:true}).waitFor();assert.equal(await p.getByRole('button',{name:'Territoires des clubs',exact:true}).count(),0);await p.getByRole('button',{name:'Actualiser mes droits',exact:true}).click();}
  await p.getByRole('button',{name:'Territoires des clubs',exact:true}).click();
  await p.locator('#territory-club-search').fill('CF');await p.getByRole('button',{name:'Rechercher',exact:true}).click();await p.getByRole('button',{name:'Choisir',exact:true}).click();
  await p.getByText('Région utilisée pour les demandes',{exact:false}).waitFor();assert(await p.getByText('Référence géographique NAP : Grand Est',{exact:true}).isVisible());
  assert(await p.locator('#territory-region option[value=""]').isDisabled());
  await p.locator('#territory-region').selectOption(region2.id);assert(await p.getByRole('button',{name:'Enregistrer le rattachement'}).isDisabled());
  await p.locator('#territory-reason').fill('Vérification fictive');await p.locator('#territory-proof').fill('Référence fictive 2027');await p.getByRole('button',{name:'Enregistrer le rattachement'}).click();await p.getByText('Rattachement territorial enregistré.',{exact:true}).waitFor();
  await p.waitForFunction(()=>document.querySelector('#territory-region')?.value==='11');assert.equal(x.writes.length,1);assert.equal(x.writes[0].reason,'Vérification fictive');assert(await p.evaluate(()=>document.documentElement.scrollWidth<=document.documentElement.clientWidth+1));assert.deepEqual(x.unexpected,[]);
  if(uid==='validator')assert(!x.calls.some(p=>p==='catalog'||p==='directory'));
  await x.ctx.close();
 }
 const n=await session('national',390);await n.page.getByRole('heading',{name:'Mes habilitations',exact:true}).waitFor();assert.equal(await n.page.getByRole('button',{name:'Territoires des clubs',exact:true}).count(),0);assert.deepEqual(n.unexpected,[]);await n.ctx.close();
 console.log('Validation territoriale fictive : général historique, validateur MS, national exclu, affichage et correction versionnée.');
}finally{await browser.close();}
