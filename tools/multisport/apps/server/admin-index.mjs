import { initializeApp,getApps } from 'firebase-admin/app';
import { getAuth } from 'firebase-admin/auth';
import { getFirestore } from 'firebase-admin/firestore';
import { onRequest } from 'firebase-functions/v2/https';
import { defineSecret } from 'firebase-functions/params';
import { createDirectoryService } from '../portal/directory-server.mjs';
import { createAuthenticatedAdminHandler } from './admin-handler.mjs';
import { createDisciplineAdminService, DisciplineAdminError } from './discipline-admin.mjs';
import { createClubAdminService, ClubAdminError } from './club-admin.mjs';
import { createClubSpaceService } from './club-space.mjs';
import { createClubTerritoryAdminService, ClubTerritoryAdminError } from './club-territory-admin.mjs';
import { createAccessAdminService, AccessAdminError } from './access-admin.mjs';
import { createAccessProfileDirectory, AccessDirectoryError } from './access-profile-directory.mjs';
import { createAccessWorkflowService, WorkflowError } from './access-workflows.mjs';
import { createWorkflowIdentities } from './access-workflow-identities.mjs';
import { assertAccessRecipeSchema, assertWorkflowRecipeSchema, configuredProject, createQualifiedRecipePool, TEST_PROJECT } from './test-recipe.mjs';

const recipeSecret = defineSecret('LIVEPALMES_NAP_RECIPE_CONFIG');
let servicesPromise = null;
let accessPromise = null;
function loadServices() {
  configuredProject();
  if (!servicesPromise) servicesPromise = createQualifiedRecipePool(()=>recipeSecret.value(), {admin:true})
    .then(pool => ({
      directory:createDirectoryService(pool,{catalogTtlMs:0}),
      disciplines:createDisciplineAdminService(pool),
      clubs:createClubAdminService(pool),
    }))
    .catch(error=>{servicesPromise=null;throw error;});
  return servicesPromise;
}
async function loadAccessPool() {
  configuredProject();
  if (!accessPromise) accessPromise = createQualifiedRecipePool(()=>recipeSecret.value(), {admin:true,access:true})
    .then(pool=>({pool,service:createAccessAdminService(pool)}))
    .catch(error=>{accessPromise=null;throw error;});
  return accessPromise;
}
async function loadAccessServices() {
  const {pool,service}=await loadAccessPool();
  // Only new account routes depend on 005; a warm service rechecks it as well.
  await assertAccessRecipeSchema(pool);
  return service;
}
async function loadWorkflows(identities) {
  const {pool}=await loadAccessPool();
  await assertWorkflowRecipeSchema(pool);
  return createAccessWorkflowService(pool,identities);
}
async function loadClubSpace(identities) {
  const {pool}=await loadAccessPool();
  await assertWorkflowRecipeSchema(pool);
  return createClubSpaceService(pool,identities);
}
async function loadClubTerritory(){
  const {pool}=await loadAccessPool();
  await assertWorkflowRecipeSchema(pool);
  return createClubTerritoryAdminService(pool);
}
async function workflowSchemaReady(){
  try {const {pool}=await loadAccessPool();await assertWorkflowRecipeSchema(pool);return true;}catch{return false;}
}
export const multisportAdminTest = onRequest({region:'europe-west1',serviceAccount:'206080168534-compute@developer.gserviceaccount.com',secrets:[recipeSecret],invoker:'public',memory:'256MiB',concurrency:8,maxInstances:2,timeoutSeconds:20}, async (req,res) => {
  try {
    configuredProject();
    const app = getApps().find(a=>a.name==='[DEFAULT]') ?? initializeApp({projectId:TEST_PROJECT});
    if (app.options.projectId !== TEST_PROJECT) throw new Error('Unexpected Firebase project.');
    const auth = getAuth(app), db = getFirestore(app);
    const identities=createWorkflowIdentities({db,auth});
    const handler = createAuthenticatedAdminHandler({projectId:TEST_PROJECT,verifyToken:token=>auth.verifyIdToken(token,true),readProfile:async uid=>{const snapshot=await db.collection('users').doc(uid).get();return snapshot.exists?snapshot.data():null;},getServices:loadServices,getAccessServices:loadAccessServices,accessProfiles:createAccessProfileDirectory({db,auth,allowMultisportOnly:workflowSchemaReady}),getWorkflows:()=>loadWorkflows(identities),getClubSpace:()=>loadClubSpace(identities),getClubTerritory:loadClubTerritory,verifyClubSuccessors:async uids=>[...(await identities.many(uids)).values()].some(identity=>identity.usable),mutationErrorClasses:[DisciplineAdminError,ClubAdminError,AccessAdminError,AccessDirectoryError,WorkflowError,ClubTerritoryAdminError]});
    const result = await handler({method:req.method,url:req.originalUrl||req.url,headers:req.headers,body:req.body,bodyBytes:req.rawBody?.length});
    for (const [key,value] of Object.entries(result.headers)) res.set(key,value);
    res.status(result.status).json(result.body);
  } catch {
    res.set('Cache-Control','private, no-store').status(503).json({error:'Le service TEST est indisponible.'});
  }
});
