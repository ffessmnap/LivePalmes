import assert from 'node:assert/strict';
import {chromium} from 'playwright-core';
import {readFile} from 'node:fs/promises';
import {fileURLToPath} from 'node:url';
import {join,extname} from 'node:path';
import {WorkflowRequest,WorkflowDecision,WorkflowInvitation,WorkflowAccept} from '@livepalmes/contracts';
import connectedHosting from '../../multisport-connected-preview.js';
const root=fileURLToPath(new URL('../.local/portal-admin-dist/',import.meta.url)),origin='https://livepalmes-test-multisport.web.app';
const mime={'.html':'text/html','.js':'text/javascript','.css':'text/css'};const now=Math.floor(Date.now()/1000),b64=obj=>Buffer.from(JSON.stringify(obj)).toString('base64url');
const ids=['general','national','club','applicant','invitee'];const token=uid=>`${b64({alg:'none',typ:'JWT'})}.${b64({aud:'livepalmes-test',iss:'https://securetoken.google.com/livepalmes-test',sub:uid,user_id:uid,iat:now,exp:now+3600,auth_time:now,email:uid+'@example.invalid',email_verified:uid!=='signup',firebase:{sign_in_provider:'password'}})}.fixture`;
const disciplines=[{id:'1',code:'NAP',name:'Nage avec palmes',status:'pilote'},{id:'2',code:'PSP',name:'Plongée sportive en piscine',status:'pilote'}];
const regions=[{id:'1',code:'R01',name:'Grand Est'},{id:'2',code:'R12',name:'Corse'}];
const club={id:'1',name:'Club associatif fictif',shortName:'CAF',city:'Ville fictive',federalNumber:'01234567'};
const instant='2027-01-02T10:00:00.000Z';const grant=(roleCode,scope,capability)=>({id:'1',roleCode,roleVersion:'1',scope,scopeLabel:roleCode==='club'?club.name:'PSP',status:'active',effective:true,effectiveAt:instant,expiresAt:null,revokedAt:null,version:'1',capabilities:[capability],activeDisciplineIds:roleCode==='club'?['1','2']:[]});
const context=uid=>{const grants=uid==='club'?[grant('club',{type:'club',clubId:'1'},'ms.club.manage')]:uid==='national'?[grant('national',{type:'national',disciplineId:'2'},'ms.discipline.manage')]:uid==='invitee'&&accepted?[grant('club',{type:'club',clubId:'1'},'ms.club.manage')]:[];return {access:{uid,msStatus:grants.length?'active':'unregistered',revision:grants.length?'1':null,legacyGeneral:uid==='general',managementAllowed:uid==='general',grants},emailVerified:uid!=='signup',canRoster:['general','national'].includes(uid),canReview:['general','national'].includes(uid),canRequest:uid!=='signup',canInvite:uid==='club'||uid==='invitee'&&accepted};};
const reviewId='11111111-1111-4111-8111-111111111111';let requested=null,invited=null,invitationToken=null,accepted=false;const operations=[];
const row=(values={})=>({id:reviewId,kind:'request',state:'pending',clubId:'1',clubName:club.name,disciplineName:'PSP',territoryName:'Grand Est',routingLevel:'regional',contactEmail:'applicant@example.invalid',contactName:'Demandeur fictif',message:null,decisionReason:null,createdAt:instant,expiresAt:null,version:'1',canDecide:true,canRevoke:false,notifications:1,...values});
let reviewCase=row();
const signupCalls=[];
const browser=await chromium.launch({executablePath:process.env.LIVEPALMES_DEMO_BROWSER||'C:/Program Files/Google/Chrome/Application/chrome.exe',headless:true});const unexpected=[];
const sleep=ms=>new Promise(resolve=>setTimeout(resolve,ms));
async function session(uid,hash='',signUp=false){
 const ctx=await browser.newContext({serviceWorkers:'block',viewport:{width:1280,height:850}});
 await ctx.route('**/*',async route=>{const request=route.request(),url=new URL(request.url());
  if(url.origin===origin){
   if(url.pathname.startsWith('/api/multisport/')){
    const path=url.pathname.replace('/api/multisport/admin/','');let body;
    if(path==='workflows/context')body=context(uid);
    else if(path==='catalog')body={totalClubs:1,disciplines:disciplines.map(({id,...d})=>({...d,version:'1',active:0,dormant:0,inactive:1}))};
    else if(path==='directory')body={clubs:[],nextCursor:null};
    else if(path==='workflows/roster')body={disciplines:uid==='national'?[disciplines[1]]:disciplines,regions,cells:(uid==='national'?['2']:['1','2']).flatMap(d=>regions.map(r=>({disciplineId:d,territoryId:r.id,members:d==='1'&&r.id==='1'?[{uid:'historical',name:'Responsable historique',email:'history@example.invalid',source:'nap'}]:[]}))),unresolvedNap:0};
    else if(path==='workflows/options')body={disciplines,clubs:uid==='club'||uid==='invitee'&&accepted?[club]:[],canRequest:true};
    else if(path==='workflows/clubs')body={clubs:[club]};
    else if(path==='workflows/cases'){const view=url.searchParams.get('view');body={cases:view==='review'?[reviewCase]:uid==='applicant'&&requested?[requested]:uid==='club'&&invited?[invited]:[],more:false};}
    else if(path==='workflows/requests'){const input=WorkflowRequest.parse(request.postDataJSON());operations.push(['request',input]);requested=row({id:input.operationId,disciplineName:'NAP',canDecide:false,contactName:null});body=requested;}
    else if(path===`workflows/requests/${reviewId}/decision`){const input=WorkflowDecision.parse(request.postDataJSON());operations.push(['decision',input]);reviewCase={...reviewCase,state:'approved',version:'2',canDecide:false};body=reviewCase;}
    else if(path==='workflows/invitations'){const input=WorkflowInvitation.parse(request.postDataJSON());operations.push(['invite',input]);invitationToken=input.token;invited=row({id:input.operationId,kind:'invitation',disciplineName:null,territoryName:null,routingLevel:null,contactEmail:input.email,contactName:null,expiresAt:'2027-01-09T10:00:00.000Z',canDecide:false,canRevoke:true});body=invited;}
    else if(path==='workflows/invitations/accept'){const input=WorkflowAccept.parse(request.postDataJSON());assert.equal(input.caseId,invited.id);assert.equal(input.token,invitationToken);operations.push(['accept',input]);accepted=true;invited={...invited,state:'accepted',canRevoke:false,version:'2'};body=invited;}
    else {unexpected.push(path);await route.fulfill({status:404,contentType:'application/json',body:'{}'});return;}
    assert.equal(await request.headerValue('authorization'),'Bearer '+token(uid));await route.fulfill({status:200,contentType:'application/json',body:JSON.stringify(body)});return;
   }
   if(!url.pathname.startsWith('/multisport-test/')){unexpected.push(url.pathname);await route.abort();return;}
   const relative=url.pathname.slice('/multisport-test/'.length)||'connected.html';await route.fulfill({status:200,contentType:mime[extname(relative)]||'application/octet-stream',headers:connectedHosting.HEADERS,body:await readFile(join(root,relative))});return;
  }
  if(url.hostname==='identitytoolkit.googleapis.com'){
   const email=uid+'@example.invalid';if(uid==='signup')signupCalls.push(url.pathname);const body=url.pathname.includes('accounts:lookup')?{users:[{localId:uid,email,emailVerified:uid!=='signup',providerUserInfo:[{providerId:'password',email,rawId:email}]}]}:url.pathname.includes('accounts:sendOobCode')?{email}:{localId:uid,email,idToken:token(uid),refreshToken:'fixture-refresh',expiresIn:'3600',registered:true};await route.fulfill({status:200,contentType:'application/json',body:JSON.stringify(body),headers:{'Access-Control-Allow-Origin':origin}});return;
  }
  unexpected.push(url.origin+url.pathname);await route.abort();
 });
 const page=await ctx.newPage();await page.goto(origin+'/multisport-test/'+hash,{waitUntil:'domcontentloaded'});if(signUp){await page.getByRole('button',{name:'Créer un compte',exact:true}).click();await page.getByLabel('Nom et prénom').fill('Compte fictif');}await page.getByLabel('Adresse e-mail').fill(uid+'@example.invalid');await page.getByLabel('Mot de passe').fill('fixture-only');await page.getByRole('button',{name:signUp?'Créer mon compte':'Se connecter',exact:true}).click();return{ctx,page};
}
try{
 const fresh=await session('signup','',true);await fresh.page.getByText('Un lien de vérification a été envoyé à votre adresse.').waitFor();await fresh.page.getByText('Une adresse e-mail vérifiée est nécessaire pour déposer une demande.').waitFor();assert(signupCalls.some(p=>p.includes('accounts:signUp'))&&signupCalls.some(p=>p.includes('accounts:update'))&&signupCalls.some(p=>p.includes('accounts:sendOobCode')));await fresh.ctx.close();
 const g=await session('general'),p=g.page;await p.getByRole('button',{name:'Administrateurs par région'}).click();await p.getByRole('heading',{name:'Grand Est'}).waitFor();await p.getByText('1 responsable(s)',{exact:true}).click();await p.getByText('Responsable historique').waitFor();await p.locator('#roster-discipline').selectOption('2');assert.equal(await p.getByText('Responsable historique').count(),0);await p.setViewportSize({width:390,height:850});assert(await p.evaluate(()=>document.documentElement.scrollWidth<=window.innerWidth+1));await p.setViewportSize({width:1280,height:850});
 await p.getByRole('button',{name:'Demandes et invitations'}).click();await p.getByRole('button',{name:'Valider',exact:true}).click();await p.getByRole('button',{name:'Confirmer',exact:true}).click();await p.getByText('Demande validée.').waitFor();await g.ctx.close();
 const n=await session('national');await n.page.getByRole('button',{name:'Administrateurs par région'}).click();await n.page.locator('#roster-discipline').waitFor();assert.equal(await n.page.locator('#roster-discipline option[value="1"]').count(),0);assert.equal(await n.page.getByRole('button',{name:'Comptes et habilitations'}).count(),0);await n.ctx.close();
 const a=await session('applicant');await a.page.getByRole('heading',{name:'Demander un accès club'}).waitFor();await a.page.locator('#workflow-club-search').fill('Club');await a.page.getByRole('button',{name:'Rechercher',exact:true}).click();await a.page.getByRole('button',{name:'Choisir',exact:true}).click();await a.page.locator('#workflow-discipline').selectOption('1');await a.page.getByRole('button',{name:'Envoyer la demande d’accès'}).click();await a.page.getByText('Votre demande a été enregistrée.').waitFor();await a.ctx.close();
 const c=await session('club');await c.page.getByRole('button',{name:'Demandes et invitations'}).click();await c.page.locator('#workflow-invite-club').selectOption('1');await c.page.locator('#workflow-invite-email').fill('invitee@example.invalid');await c.page.getByRole('button',{name:'Créer l’invitation'}).click();await c.page.locator('#workflow-invite-link').waitFor();const link=await c.page.locator('#workflow-invite-link').inputValue();assert(link.includes('#invitation='));assert.equal(invitationToken.length,64);await c.ctx.close();
 const i=await session('invitee',new URL(link).hash);await i.page.getByRole('button',{name:'Accepter l’invitation'}).click();await i.page.getByText('Invitation acceptée. Vos droits de club sont disponibles.').waitFor();await i.page.getByRole('button',{name:'Mes droits',exact:true}).click();await i.page.getByText(club.name,{exact:true}).waitFor();assert.equal(new URL(i.page.url()).hash,'');await i.ctx.close();
 assert.deepEqual(operations.map(r=>r[0]),['decision','request','invite','accept']);assert.deepEqual(unexpected,[]);console.log('Annuaire régional, décision, demande, invitation et acceptation : navigateur fictif vérifié.');
} finally {await browser.close();}
