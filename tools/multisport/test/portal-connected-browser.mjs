import assert from 'node:assert/strict';
import { chromium } from 'playwright-core';
import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { join,extname } from 'node:path';
import connectedHosting from '../../multisport-connected-preview.js';
const root=fileURLToPath(new URL('../.local/portal-connected-dist/',import.meta.url));
const pilot='https://livepalmes-test--connected-fixture.web.app', permanent='https://livepalmes-test-multisport.web.app', blocked='https://livepalmes.web.app';
const catalog={totalClubs:1,disciplines:[{code:'NAP',name:'Nage avec palmes',status:'pilote',version:'1',active:1,dormant:0,inactive:0}]};
const directory={clubs:[{clubId:'1',version:'1',officialName:'Club fictif',shortName:'CF',city:null,countryCode:null,federalNumber:'01234567',napReferenced:true,disciplines:[{disciplineCode:'NAP',federalPractice:'unknown',operationalStatus:'active'}]}],nextCursor:null};
const mime={'.html':'text/html','.js':'text/javascript','.css':'text/css'};
const now=Math.floor(Date.now()/1000);
const b64=obj=>Buffer.from(JSON.stringify(obj)).toString('base64url');
const idToken=b64({alg:'none',typ:'JWT'})+'.'+b64({aud:'livepalmes-test',iss:'https://securetoken.google.com/livepalmes-test',sub:'test-fixture',user_id:'test-fixture',iat:now,exp:now+3600,auth_time:now,email:'fixture@example.invalid',email_verified:true,firebase:{sign_in_provider:'password'}})+'.fixture';
const credential={localId:'test-fixture',email:'fixture@example.invalid',idToken,refreshToken:'fixture-refresh',expiresIn:'3600',registered:true};
const browser=await chromium.launch({executablePath:process.env.LIVEPALMES_DEMO_BROWSER||'C:/Program Files/Google/Chrome/Application/chrome.exe',headless:true});
try{
 for(const mode of ['blocked-host','denied-profile','admin-profile','stable-admin-profile']){
  const site=mode==='stable-admin-profile'?permanent:pilot;
  const context=await browser.newContext({serviceWorkers:'block'});const requests=[];
  await context.route('**/*',async route=>{
   const url=new URL(route.request().url());requests.push(url.origin+url.pathname);
   if([site,blocked].includes(url.origin)){
    if(url.pathname.startsWith('/api/multisport/')){
     assert.equal(mode!=='blocked-host',true);
     assert.equal((await route.request().allHeaders()).authorization,'Bearer '+idToken);
     await route.fulfill({status:mode==='denied-profile'?403:200,contentType:'application/json',body:JSON.stringify(mode==='denied-profile'?{error:'Accès réservé aux administrateurs généraux.'}:url.pathname.endsWith('/disciplines')?catalog:directory)});return;
    }
    if(!url.pathname.startsWith('/multisport-test/')){await route.abort();return;}
    const relative=url.pathname.slice('/multisport-test/'.length)||'connected.html';
    const bytes=await readFile(join(root,relative));await route.fulfill({status:200,contentType:mime[extname(relative)]||'application/octet-stream',headers:connectedHosting.HEADERS,body:bytes});return;
   }
   if(mode==='blocked-host')throw new Error('Rejected host initialized external services: '+url.origin);
   if(url.hostname==='identitytoolkit.googleapis.com'){
    const response=url.pathname.includes('accounts:lookup')?{users:[{localId:'test-fixture',email:'fixture@example.invalid',emailVerified:true,providerUserInfo:[{providerId:'password',email:'fixture@example.invalid',rawId:'fixture@example.invalid'}]}]}:credential;
    await route.fulfill({status:200,contentType:'application/json',body:JSON.stringify(response),headers:{'Access-Control-Allow-Origin':site}});return;
   }
   await route.abort();
  });
  const page=await context.newPage();
  const origin=mode==='blocked-host'?blocked:site;
  await page.goto(origin+'/multisport-test/',{waitUntil:'domcontentloaded'});
  if(mode==='blocked-host'){
   await page.getByText('Cette interface est réservée à LivePalmes TEST.').waitFor();
   assert(requests.every(x=>x.startsWith(blocked+'/multisport-test/')));
  }else{
   await page.getByLabel('Adresse e-mail').fill('fixture@example.invalid');
   await page.getByLabel('Mot de passe').fill('fixture-password');
   await page.getByRole('button',{name:'Se connecter'}).click();
   if(mode==='denied-profile'){
    await page.getByText('Accès réservé aux administrateurs généraux.').waitFor({timeout:15000});
    assert.equal(await page.locator('.club-row').count(),0);
   }else{
    await page.getByText('Club fictif',{exact:true}).waitFor({timeout:15000});
    assert.equal(await page.locator('.club-row').count(),1);
    await page.getByRole('button',{name:'Gestion des disciplines'}).click();
    await page.getByRole('heading',{name:'Disciplines du référentiel'}).waitFor();
   }
   assert(requests.some(x=>x.startsWith(site+'/api/multisport/disciplines')));
  }
  await context.close();
  console.log(mode+' : OK');
 }
}finally{await browser.close();}
