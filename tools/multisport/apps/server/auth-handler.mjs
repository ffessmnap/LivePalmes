import { DirectoryInputError } from '../portal/directory-server.mjs';
export const TEST_PROJECT='livepalmes-test';
export function createAuthenticatedDirectoryHandler({projectId,verifyToken,readProfile,getDirectory}) {
  if(projectId!==TEST_PROJECT) throw new Error('Multisport service is TEST-only.');
  return async request => {
    const headers={'Cache-Control':'private, no-store','X-Content-Type-Options':'nosniff','X-Robots-Tag':'noindex, nofollow'};
    const reply=(status,body)=>({status,headers,body});
    if(request.method!=='GET')return reply(405,{error:'Consultation uniquement.'});
    const url=new URL(request.url,'https://multisport.invalid');
    if(!['/api/multisport/directory','/api/multisport/disciplines'].includes(url.pathname))return reply(404,{error:'Service introuvable.'});
    const origin=request.headers.origin;
    if(origin && origin!=='https://livepalmes-test-multisport.web.app' && !/^https:\/\/livepalmes-test(?:--[a-z0-9-]+)?\.web\.app$/.test(origin))return reply(403,{error:'Origine TEST requise.'});
    const authorization=request.headers.authorization;
    if(typeof authorization!=='string'||authorization.length>8192||!/^Bearer [A-Za-z0-9_.-]+$/.test(authorization))return reply(401,{error:'Connexion Firebase TEST requise.'});
    let token;
    try{token=await verifyToken(authorization.slice(7));}catch{return reply(401,{error:'Connexion Firebase TEST requise.'});}
    if(token?.aud!==TEST_PROJECT||token?.iss!=='https://securetoken.google.com/'+TEST_PROJECT||typeof token.uid!=='string'||!token.uid) return reply(401,{error:'Connexion Firebase TEST requise.'});
    let profile;
    try{profile=await readProfile(token.uid);}catch{return reply(503,{error:'Vérification des droits indisponible.'});}
    if(profile?.status!=='active'||profile.capabilities?.['admin.full']!==true)return reply(403,{error:'Accès réservé aux administrateurs généraux.'});
    try{
      const service=await getDirectory();
      return reply(200,url.pathname.endsWith('/disciplines')?await service.catalog():await service.directory(url.searchParams));
    }catch(error){
      if(error instanceof DirectoryInputError)return reply(400,{error:error.message});
      return reply(503,{error:'Le référentiel TEST est temporairement indisponible.'});
    }
  };
}
