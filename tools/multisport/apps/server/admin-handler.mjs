import { DirectoryInputError } from '../portal/directory-server.mjs';
import { TEST_PROJECT } from './test-recipe.mjs';

const adminPrefix = '/api/multisport/admin/';
const headers = {'Cache-Control':'private, no-store','X-Content-Type-Options':'nosniff','X-Robots-Tag':'noindex, nofollow'};
const reply = (status, body) => ({status, headers, body});
const testOrigin = origin => /^https:\/\/livepalmes-test(?:--[a-z0-9-]+)?\.web\.app$/.test(origin);

function classifyRoute(method, url) {
  if (!url.pathname.startsWith(adminPrefix)) return null;
  const tail = url.pathname.slice(adminPrefix.length);
  if (tail === 'catalog' && method === 'GET') return {type:'catalog'};
  if (tail === 'directory' && method === 'GET') return {type:'directory'};
  if (tail === 'disciplines' && method === 'POST') return {type:'discipline'};
  const club = /^clubs\/([1-9][0-9]{0,19})$/.exec(tail);
  if (club && (method === 'GET' || method === 'POST')) return {type:method === 'GET' ? 'club-detail' : 'club', id:club[1]};
  if (tail === 'catalog' || tail === 'directory' || tail === 'disciplines' || club) return {type:'method-not-allowed'};
  return null;
}

export function createAuthenticatedAdminHandler({projectId,verifyToken,readProfile,getServices,mutationErrorClasses=[]}) {
  if (projectId !== TEST_PROJECT) throw new Error('Multisport administration is TEST-only.');
  return async request => {
    const url = new URL(request.url, 'https://multisport.invalid');
    const route = classifyRoute(request.method, url);
    if (!route) return reply(404, {error:'Service introuvable.'});
    if (route.type === 'method-not-allowed') return reply(405, {error:'Méthode indisponible.'});
    if (route.type !== 'directory' && url.search) return reply(400, {error:'Paramètre inconnu.'});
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
    if (profile?.status !== 'active' || profile.capabilities?.['admin.full'] !== true) return reply(403, {error:'Accès réservé aux administrateurs généraux.'});
    try {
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
