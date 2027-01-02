import { DirectoryInputError } from '../portal/directory-server.mjs';
import { TEST_PROJECT } from './test-recipe.mjs';

const adminPrefix = '/api/multisport/admin/';
const headers = {'Cache-Control':'private, no-store','X-Content-Type-Options':'nosniff','X-Robots-Tag':'noindex, nofollow'};
const reply = (status, body) => ({status, headers, body});
const testOrigin = origin => origin === 'https://livepalmes-test-multisport.web.app';

function classifyRoute(method, url) {
  if (!url.pathname.startsWith(adminPrefix)) return null;
  const tail = url.pathname.slice(adminPrefix.length);
  const territoryClub = /^club-territories\/([1-9][0-9]{0,19})$/.exec(tail);
  if(territoryClub) return {type:method==='GET'?'club-territory-detail':method==='POST'?'club-territory-change':'method-not-allowed',id:territoryClub[1]};
  if (tail === 'club-space') return {type:method==='GET'?'club-space-list':'method-not-allowed'};
  const scopedClub = /^club-space\/([1-9][0-9]{0,19})(?:\/(responsibles|invitations))?$/.exec(tail);
  if (scopedClub) {
    if (method === 'GET') return {type:scopedClub[2]?'club-space-'+scopedClub[2]:'club-space-detail',id:scopedClub[1]};
    if (method === 'POST' && !scopedClub[2]) return {type:'club-space-change',id:scopedClub[1]};
    return {type:'method-not-allowed'};
  }
  if(tail.startsWith('workflows/')) {
    const leaf=tail.slice('workflows/'.length);
    if(['context','options','roster','clubs','cases'].includes(leaf))return {type:method==='GET'?'workflow-'+leaf:'method-not-allowed'};
    if(['requests','invitations','invitations/accept'].includes(leaf))return {type:method==='POST'?({requests:'workflow-request',invitations:'workflow-invite','invitations/accept':'workflow-accept'})[leaf]:'method-not-allowed'};
    const action=/^(requests|invitations)\/([0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12})\/(decision|revoke)$/.exec(leaf);
    if(action&&((action[1]==='requests'&&action[3]==='decision')||(action[1]==='invitations'&&action[3]==='revoke')))return {type:method==='POST'?action[3]==='decision'?'workflow-decide':'workflow-revoke':'method-not-allowed',id:action[2]};
    return null;
  }
  if (tail === 'access/me' && method === 'GET') return {type:'access-self'};
  if (tail === 'access/options' && method === 'GET') return {type:'access-options'};
  if (tail === 'access/accounts' && method === 'GET') return {type:'access-list'};
  const account = /^access\/accounts\/([^/]+)$/.exec(tail);
  if (account && (method === 'GET' || method === 'POST')) {
    try { return {type:method === 'GET' ? 'access-detail' : 'access-change',uid:decodeURIComponent(account[1])}; } catch { return null; }
  }
  if (tail === 'access/me' || tail === 'access/options' || tail === 'access/accounts' || account) return {type:'method-not-allowed'};
  if (tail === 'catalog' && method === 'GET') return {type:'catalog'};
  if (tail === 'directory' && method === 'GET') return {type:'directory'};
  if (tail === 'disciplines' && method === 'POST') return {type:'discipline'};
  const club = /^clubs\/([1-9][0-9]{0,19})$/.exec(tail);
  if (club && (method === 'GET' || method === 'POST')) return {type:method === 'GET' ? 'club-detail' : 'club', id:club[1]};
  if (tail === 'catalog' || tail === 'directory' || tail === 'disciplines' || club) return {type:'method-not-allowed'};
  return null;
}

export function createAuthenticatedAdminHandler({projectId,verifyToken,readProfile,getServices,getAccessServices,accessProfiles,getWorkflows,getClubSpace,getClubTerritory,verifyClubSuccessors,mutationErrorClasses=[]}) {
  if (projectId !== TEST_PROJECT) throw new Error('Multisport administration is TEST-only.');
  return async request => {
    const url = new URL(request.url, 'https://multisport.invalid');
    const route = classifyRoute(request.method, url);
    if (!route) return reply(404, {error:'Service introuvable.'});
    if (route.type === 'method-not-allowed') return reply(405, {error:'Méthode indisponible.'});
    if (!['directory','access-list','workflow-clubs','workflow-cases','club-space-responsibles','club-space-invitations'].includes(route.type) && url.search) return reply(400, {error:'Paramètre inconnu.'});
    const origin = request.headers.origin;
    if (origin && (typeof origin !== 'string' || !testOrigin(origin))) return reply(403, {error:'Origine TEST requise.'});
    if (request.method === 'POST' && (!origin || !testOrigin(origin))) return reply(403, {error:'Origine TEST requise.'});
    if (request.method === 'POST') {
      const contentType = request.headers['content-type'];
      if (typeof contentType !== 'string' || !/^application\/json(?:\s*;\s*charset=utf-8)?$/i.test(contentType)) return reply(415, {error:'Format JSON requis.'});
      if (!request.body || typeof request.body !== 'object' || Array.isArray(request.body)) return reply(400, {error:'Données de modification invalides.'});
      if (!Number.isSafeInteger(request.bodyBytes) || request.bodyBytes < 1 || request.bodyBytes > 8192) return reply(413, {error:'Données de modification trop volumineuses.'});
    }
    const authorization = request.headers.authorization;
    if (typeof authorization !== 'string' || authorization.length > 8192 || !/^Bearer [A-Za-z0-9_.-]+$/.test(authorization)) return reply(401, {error:'Connexion Firebase TEST requise.'});
    let token;
    try { token = await verifyToken(authorization.slice(7)); } catch { return reply(401, {error:'Connexion Firebase TEST requise.'}); }
    if (token?.aud !== TEST_PROJECT || token?.iss !== 'https://securetoken.google.com/'+TEST_PROJECT || typeof token.uid !== 'string' || !token.uid || token.uid.length > 128) return reply(401, {error:'Connexion Firebase TEST requise.'});
    let profile;
    try { profile = await readProfile(token.uid); } catch { return reply(503, {error:'Vérification des droits indisponible.'}); }
    const workflowRoute=route.type.startsWith('workflow-');
    const clubSpaceRoute=route.type.startsWith('club-space-');
    const territoryRoute=route.type.startsWith('club-territory-');
    if (profile?.status !== 'active' && (!(workflowRoute||clubSpaceRoute||territoryRoute) || profile)) return reply(403, {error:route.type.startsWith('access-')||workflowRoute||clubSpaceRoute||territoryRoute?'Compte LivePalmes désactivé ou absent.':'Accès réservé aux administrateurs généraux.'});
    const legacyGeneral = profile?.capabilities?.['admin.full'] === true;
    if (!workflowRoute && !clubSpaceRoute && !territoryRoute && route.type !== 'access-self' && !legacyGeneral) return reply(403, {error:'Accès réservé aux administrateurs généraux.'});
    try {
      if(territoryRoute){
        if(!getClubTerritory)return reply(503,{error:'La correction territoriale TEST est indisponible.'});
        const service=await getClubTerritory(),actor={uid:token.uid,profile};
        return route.type==='club-territory-detail'?reply(200,await service.detail(route.id,actor)):reply(200,await service.mutate(route.id,request.body,actor));
      }
      if(clubSpaceRoute){
        if(!getClubSpace)return reply(503,{error:'L’espace club TEST est indisponible.'});
        const space=await getClubSpace();
        switch(route.type){
          case 'club-space-list':return reply(200,await space.list(token.uid));
          case 'club-space-detail':return reply(200,await space.detail(route.id,token.uid));
          case 'club-space-change':return reply(200,await space.mutate(route.id,request.body,token.uid));
          case 'club-space-responsibles':return reply(200,await space.responsibles(route.id,token.uid,url.searchParams));
          case 'club-space-invitations':return reply(200,await space.invitations(route.id,token.uid,url.searchParams));
        }
      }
      if(workflowRoute){
        if(!getWorkflows)return reply(503,{error:'Les demandes et invitations TEST sont indisponibles.'});
        const workflows=await getWorkflows(),actor={uid:token.uid,email:token.email??null,emailVerified:token.email_verified===true,profile};
        switch(route.type){
          case 'workflow-context':return reply(200,await workflows.context(actor));
          case 'workflow-options':return reply(200,await workflows.options(actor));
          case 'workflow-roster':return reply(200,await workflows.roster(actor));
          case 'workflow-clubs':return reply(200,await workflows.clubs(actor,url.searchParams));
          case 'workflow-cases':{
            if([...url.searchParams.keys()].some(key=>!['view','page'].includes(key))||url.searchParams.getAll('view').length!==1||url.searchParams.getAll('page').length>1)return reply(400,{error:'Vue inconnue.'});
            const page=url.searchParams.get('page')??'0';if(!/^(0|[1-9][0-9]{0,2})$/.test(page))return reply(400,{error:'Page inconnue.'});
            return reply(200,await workflows.cases(actor,url.searchParams.get('view'),Number(page)));
          }
          case 'workflow-request':return reply(200,await workflows.request(actor,request.body));
          case 'workflow-decide':return reply(200,await workflows.decide(actor,route.id,request.body));
          case 'workflow-invite':return reply(200,await workflows.invite(actor,request.body));
          case 'workflow-accept':return reply(200,await workflows.accept(actor,request.body));
          case 'workflow-revoke':return reply(200,await workflows.revoke(actor,route.id,request.body));
        }
      }
      if (route.type.startsWith('access-')) {
        if (!getAccessServices || !accessProfiles) return reply(503, {error:'Le référentiel des habilitations TEST est indisponible.'});
        const access = await getAccessServices();
        const self = await access.self(token.uid,{legacyGeneral});
        if (route.type === 'access-self') return reply(200,self);
        if (!self.managementAllowed) return reply(403, {error:'Administration des habilitations indisponible pour ce compte.'});
        switch (route.type) {
          case 'access-options': return reply(200,await access.options());
          case 'access-list': {
            const page = await accessProfiles.list(url.searchParams,access);
            const summaries = page.accounts.length ? await access.summaries(page.accounts.map(account=>account.uid)) : [];
            const byUid = new Map(summaries.map(summary=>[summary.uid,summary]));
            return reply(200,{...page,accounts:page.accounts.map(account=>{const summary=byUid.get(account.uid);return summary?{...account,msStatus:summary.msStatus,grantCount:summary.grantCount}:account;})});
          }
          case 'access-detail': return reply(200,await accessProfiles.detail(route.uid,access));
          case 'access-change': {
            const target = await accessProfiles.target(route.uid,access);
            return reply(200,await access.mutate(target.account.uid,request.body,{uid:token.uid,legacyGeneral,targetActive:target.targetActive,...(verifyClubSuccessors?{verifyClubSuccessors}:{})}));
          }
          default: return reply(404,{error:'Service introuvable.'});
        }
      }
      const {directory, disciplines, clubs} = await getServices();
      switch (route.type) {
        case 'catalog': return reply(200, await directory.catalog());
        case 'directory': return reply(200, await directory.directory(url.searchParams));
        case 'discipline': return reply(200, await disciplines.mutate(request.body, token.uid));
        case 'club-detail': return reply(200, await clubs.detail(route.id));
        case 'club': return reply(200, await clubs.mutate(route.id, request.body, token.uid));
        default: return reply(404, {error:'Service introuvable.'});
      }
    } catch (error) {
      if (error instanceof DirectoryInputError) return reply(400, {error:error.message});
      if (mutationErrorClasses.some(Type => error instanceof Type) && [400,403,404,409,422,423,503].includes(error.status) && typeof error.code === 'string') {
        const blockers = Array.isArray(error.blockers) ? error.blockers.filter(item => item && typeof item.competitionId === 'string' && typeof item.name === 'string').slice(0,20).map(item=>({competitionId:item.competitionId,name:item.name})) : undefined;
        return reply(error.status, {error:error.message,code:error.code,...(blockers ? {blockers} : {})});
      }
      return reply(503, {error:'L’administration TEST est temporairement indisponible.'});
    }
  };
}
