import assert from 'node:assert/strict';
import {existsSync} from 'node:fs';
import {readFile} from 'node:fs/promises';
import {fileURLToPath} from 'node:url';
import {join,extname} from 'node:path';
import {chromium} from 'playwright-core';
import {ClubAdminMutation} from '@livepalmes/contracts';
import connectedHosting from '../../multisport-connected-preview.js';

const root=fileURLToPath(new URL('../.local/portal-admin-dist/',import.meta.url));
const origin='https://livepalmes-test-multisport.web.app';
const mime={'.html':'text/html','.js':'text/javascript','.css':'text/css'};
const now=Math.floor(Date.now()/1000),b64=obj=>Buffer.from(JSON.stringify(obj)).toString('base64url');
const token=uid=>b64({alg:'none',typ:'JWT'})+'.'+b64({aud:'livepalmes-test',iss:'https://securetoken.google.com/livepalmes-test',sub:uid,user_id:uid,iat:now,exp:now+3600,auth_time:now,email:uid+'@example.invalid',email_verified:true,firebase:{sign_in_provider:'password'}})+'.fixture';
const clubList=[{clubId:'90',name:'Club des dauphins'},{clubId:'91',name:'Club des albatros'}];
const instant='2026-01-02T10:00:00.000Z';
const accessGrant=(club,n)=>({id:String(n),roleCode:'club',roleVersion:'1',scope:{type:'club',clubId:club.clubId},scopeLabel:club.name,status:'active',effective:true,effectiveAt:instant,expiresAt:null,revokedAt:null,version:'1',capabilities:['ms.club.manage'],activeDisciplineIds:['1']});
const hasClub=uid=>uid==='club'||uid==='combined';
const context=uid=>({access:{uid,msStatus:hasClub(uid)?'active':'unregistered',revision:hasClub(uid)?'1':null,legacyGeneral:uid==='combined',managementAllowed:uid==='combined',grants:hasClub(uid)?clubList.map((club,i)=>accessGrant(club,i+1)):[]},emailVerified:true,canRoster:false,canReview:uid==='combined',canRequest:true,canInvite:hasClub(uid)});
function detail(club){
 const discipline=(code,name)=>({code,name,status:'pilote',federalPractice:'unknown',operationalStatus:'inactive',version:null,activationAllowed:code!=='NAP',activationReason:code==='NAP'?'Les engagements et le rattachement NAP restent gérés par LivePalmes NAP pendant la transition.':null,deactivationAllowed:false,deactivationReason:'Le contrôle des engagements de cette discipline n’est pas encore disponible.'});
 return {clubId:club.clubId,version:'1',officialName:club.name,shortName:'SPC'+club.clubId,federalNumber:'F'+club.clubId,countryCode:'FR',city:'Ville initiale',napReferenced:true,coordinatesEditable:true,coordinatesReason:null,contacts:{streetAddress:null,postalCode:null,generalEmail:'club'+club.clubId+'@example.invalid',phone:null,website:null},visibility:{publicAddress:false,publicPostalCode:false,publicEmail:false,publicPhone:false,publicWebsite:false},disciplines:[discipline('NAP','Nage avec palmes'),discipline('PSP','Plongée sportive en piscine')]};
}
const executablePath=[process.env.LIVEPALMES_DEMO_BROWSER,'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe','C:/Program Files/Google/Chrome/Application/chrome.exe'].find(path=>path&&existsSync(path));
const browser=await chromium.launch({executablePath,headless:true,args:['--disable-background-networking']});
async function session(uid,width){
 const records=new Map(clubList.map(club=>[club.clubId,detail(club)]));
 const ctx=await browser.newContext({serviceWorkers:'block',viewport:{width,height:850},isMobile:width<600,hasTouch:width<600});
 const calls=[],operations=[],unexpected=[];
 await ctx.route('**/*',async route=>{
  const request=route.request(),url=new URL(request.url());
  if(url.origin===origin){
   if(url.pathname.startsWith('/api/multisport/')){
    const path=url.pathname.replace('/api/multisport/admin/','');calls.push(path);let body;
    if(path==='workflows/context')body=context(uid);
    else if(path==='catalog'&&uid==='combined')body={totalClubs:2,disciplines:[{code:'NAP',name:'Nage avec palmes',status:'pilote',version:'1',active:0,dormant:0,inactive:2}]};
    else if(path==='directory'&&uid==='combined')body={clubs:[],nextCursor:null};
    else if(path==='club-space'&&hasClub(uid))body={clubs:clubList};
    else if(/^club-space\/(90|91)$/.test(path)&&hasClub(uid)){
     const selected=path.split('/')[1],record=records.get(selected);
     if(request.method()==='POST'){
      const input=ClubAdminMutation.parse(request.postDataJSON());operations.push({clubId:selected,input});assert.equal(input.expectedVersion,record.version);
      if(input.action==='update'){
       const {fields}=input;
       if(fields.city!==undefined)record.city=fields.city;
       if(fields.phone!==undefined)record.contacts.phone=fields.phone;
       if(fields.publicEmail!==undefined)record.visibility.publicEmail=fields.publicEmail;
      }else{
       assert.equal(input.disciplineCode,'PSP');assert.equal(input.target,'active');
       const psp=record.disciplines.find(d=>d.code==='PSP');psp.operationalStatus='active';psp.version='1';
      }
      record.version=String(Number(record.version)+1);
      body={operationId:input.operationId,clubId:selected,version:record.version,action:input.action,changed:true,replayed:false};
     }else body=record;
    }else if(/^club-space\/(90|91)\/responsibles$/.test(path)&&hasClub(uid)){
     const selected=path.split('/')[1];
     body={members:[{uid:'club-fixture',name:selected==='90'?'Responsable dauphins':'Responsable albatros',email:'responsable@example.invalid'}],nextCursor:null};
    }else if(/^club-space\/(90|91)\/invitations$/.test(path)&&hasClub(uid)){
     const selected=path.split('/')[1];
     body={invitations:[{id:'12345678-1234-4123-8123-123456789abc',email:selected==='90'?'invited-dauphins@example.invalid':'invited-albatros@example.invalid',state:'pending',createdAt:instant,expiresAt:'2026-01-09T10:00:00.000Z'}],nextCursor:null};
    }else if(path==='workflows/options')body={disciplines:[],clubs:[],canRequest:true};
    else if(path==='workflows/cases')body={cases:[],more:false};
    else{unexpected.push(path);await route.fulfill({status:403,contentType:'application/json',body:'{}'});return;}
    assert.equal(await request.headerValue('authorization'),'Bearer '+token(uid));await route.fulfill({status:200,contentType:'application/json',body:JSON.stringify(body)});return;
   }
   if(!url.pathname.startsWith('/multisport-test/')){unexpected.push(url.pathname);await route.abort();return;}
   const relative=url.pathname.slice('/multisport-test/'.length)||'connected.html';
   await route.fulfill({status:200,contentType:mime[extname(relative)]||'application/octet-stream',headers:connectedHosting.HEADERS,body:await readFile(join(root,relative))});return;
  }
  if(url.hostname==='identitytoolkit.googleapis.com'){
   const email=uid+'@example.invalid';
   const body=url.pathname.includes('accounts:lookup')?{users:[{localId:uid,email,emailVerified:true,providerUserInfo:[{providerId:'password',email,rawId:email}]}]}:{localId:uid,email,idToken:token(uid),refreshToken:'fixture-refresh',expiresIn:'3600',registered:true};
   await route.fulfill({status:200,contentType:'application/json',body:JSON.stringify(body),headers:{'Access-Control-Allow-Origin':origin}});return;
  }
  unexpected.push(url.origin+url.pathname);await route.abort();
 });
 const page=await ctx.newPage(),errors=[];page.on('pageerror',error=>errors.push(String(error)));
 await page.goto(origin+'/multisport-test/',{waitUntil:'domcontentloaded'});
 await page.getByLabel('Adresse e-mail').fill(uid+'@example.invalid');await page.getByLabel('Mot de passe').fill('fixture-only');
 await page.getByRole('button',{name:'Se connecter',exact:true}).click();
 await page.getByRole('button',{name:uid==='combined'?'Mes clubs':'Mes droits',exact:true}).waitFor();
 return{ctx,page,calls,operations,unexpected,errors};
}
try{
 const no=await session('outsider',1280);
 assert.equal(await no.page.getByRole('button',{name:'Mes clubs',exact:true}).count(),0);
 assert(!no.calls.some(path=>path.startsWith('club-space')));assert.deepEqual(no.errors,[]);assert.deepEqual(no.unexpected,[]);await no.ctx.close();
 const combined=await session('combined',1280);
 await combined.page.getByRole('button',{name:'Mes clubs',exact:true}).click();
 await combined.page.getByRole('button',{name:'Gérer Club des dauphins',exact:true}).click();
 await combined.page.getByText('F90',{exact:true}).waitFor();
 assert(combined.calls.includes('club-space/90'));assert(await combined.page.getByRole('button',{name:'Annuaire des clubs',exact:true}).isVisible());
 assert.deepEqual(combined.errors,[]);assert.deepEqual(combined.unexpected,[]);await combined.ctx.close();
 for(const width of [1440,390,320]){
  const x=await session('club',width),p=x.page;
  const button=(name)=>p.getByRole('button',{name,exact:true});
  const noOverflow=async()=>assert(await p.evaluate(()=>document.documentElement.scrollWidth<=document.documentElement.clientWidth+1),'Débordement '+width);
  assert.deepEqual(x.calls,['workflows/context']);
  await button('Mes clubs').click();await p.getByRole('heading',{name:'Clubs administrés'}).waitFor();
  await button('Gérer Club des dauphins').click();await p.getByText('F90',{exact:true}).waitFor();await noOverflow();
  assert.equal(await p.getByText('private@example.invalid').count(),0);
  assert(await p.locator('.discipline-card.nap button').isDisabled());
  await p.getByLabel('Ville',{exact:true}).fill('Ville corrigée');
  await p.getByLabel('Téléphone',{exact:true}).first().fill('0123456789');
  await p.getByLabel('Courriel général',{exact:true}).last().check();
  await button('Enregistrer les coordonnées').click();await p.getByText('Modifications enregistrées dans le référentiel Multisport.').waitFor();
  await p.locator('.discipline-card.psp button').click();await button('Confirmer').click();await p.locator('.discipline-card.psp').getByText('Active',{exact:true}).waitFor();
  assert(await p.locator('.discipline-card.psp button').isDisabled());
  assert.equal(x.calls.filter(path=>path.endsWith('/responsibles')).length,0);
  await button('Responsables et invitations').click();await p.getByText('Responsable dauphins',{exact:true}).waitFor();await p.getByText('invited-dauphins@example.invalid',{exact:true}).waitFor();await noOverflow();
  assert.equal(await p.getByText('Responsable albatros',{exact:true}).count(),0);
  await button('← Retour à mes clubs').last().click();await button('Gérer Club des albatros').click();await p.getByText('F91',{exact:true}).waitFor();await button('Responsables et invitations').click();await p.getByText('Responsable albatros',{exact:true}).waitFor();await noOverflow();
  await button('Gérer les invitations').click();await p.getByRole('heading',{name:'Demandes d’accès et invitations'}).waitFor();
  assert.deepEqual(x.operations.map(op=>[op.clubId,op.input.action]),[['90','update'],['90','discipline']]);
  assert.deepEqual(x.operations[0].input.fields,{city:'Ville corrigée',phone:'0123456789',publicEmail:true});
  assert.equal(x.calls.filter(path=>path==='club-space/91').length,1);assert.deepEqual(x.errors,[]);assert.deepEqual(x.unexpected,[]);
  await x.ctx.close();console.log(width+'px : accès club, identité protégée, coordonnées, disciplines, responsables et invitations vérifiés.');
 }
}finally{await browser.close();}
