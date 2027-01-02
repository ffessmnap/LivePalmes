import { initializeApp,getApps } from 'firebase-admin/app';
import { getAuth } from 'firebase-admin/auth';
import { getFirestore } from 'firebase-admin/firestore';
import { onRequest } from 'firebase-functions/v2/https';
import { defineSecret } from 'firebase-functions/params';
import mysql from 'mysql2/promise';
import { createHash } from 'node:crypto';
import { createDirectoryService } from '../portal/directory-server.mjs';
import { createAuthenticatedDirectoryHandler, TEST_PROJECT } from './auth-handler.mjs';

const recipeSecret=defineSecret('LIVEPALMES_NAP_RECIPE_CONFIG');
let directoryPromise=null;
function configuredProject(){
 const ids=[process.env.GCLOUD_PROJECT,process.env.GOOGLE_CLOUD_PROJECT].filter(Boolean);
 if(!ids.length||ids.some(id=>id!==TEST_PROJECT))throw new Error('TEST project required.');
 return TEST_PROJECT;
}
async function loadDirectory(){
 const project=configuredProject();
 if(!directoryPromise)directoryPromise=(async()=>{
   let recipe=JSON.parse(recipeSecret.value());
   if(project!==TEST_PROJECT||recipe?.scope!==TEST_PROJECT||!['host','database','user','password'].every(k=>typeof recipe[k]==='string'&&recipe[k].trim())||typeof recipe.productionDatabase!=='string'||!Number.isInteger(recipe.port)||recipe.port<1||recipe.port>65535)throw new Error('Invalid TEST recipe.');
   const host=recipe.host.trim(), database=recipe.database.trim(), user=recipe.user.trim(), port=recipe.port;
   if(recipe.productionDatabase.trim()?database.toLowerCase()===recipe.productionDatabase.trim().toLowerCase():!/test|recette|staging/i.test(database))throw new Error('TEST target required.');
   const expected=process.env.LP_MS_TEST_TARGET_DIGEST;
   if(!/^[a-f0-9]{64}$/.test(expected||''))throw new Error('Qualified TEST identity required.');
   const pool=mysql.createPool({host,port,database,user,password:recipe.password,ssl:{rejectUnauthorized:false},connectionLimit:2,queueLimit:8,waitForConnections:true,connectTimeout:10000,dateStrings:true,supportBigNumbers:true,bigNumberStrings:true,multipleStatements:false,enableKeepAlive:true});
   recipe=null;
   let conn;
   try{
    conn=await pool.getConnection();
    const [[r]]=await conn.query('SELECT DATABASE() AS db,@@server_uuid AS uuid,VERSION() AS version');
    if(r.db!==database||!/^9\.7\./.test(r.version)||createHash('sha256').update(JSON.stringify([host,port,database,user,r.uuid])).digest('hex')!==expected)throw new Error('TEST identity mismatch.');
    const [[tls]]=await conn.query("SHOW SESSION STATUS LIKE 'Ssl_cipher'");
    if(!tls.Value)throw new Error('TLS required.');
    const [migrations]=await conn.query('SELECT id,state FROM ms_schema_migrations ORDER BY id');
    if(JSON.stringify(migrations.map(r=>[r.id,r.state]))!==JSON.stringify([['001-r10','applied'],['002-r11-preview','applied']]))throw new Error('Unexpected Multisport schema.');
    return createDirectoryService(pool);
   }catch(error){if(conn)conn.release();conn=null;await pool.end();throw error;}
   finally{if(conn)conn.release();}
 })().catch(error=>{directoryPromise=null;throw error;});
 return directoryPromise;
}
export const multisportReadTest=onRequest({region:'europe-west1',serviceAccount:'206080168534-compute@developer.gserviceaccount.com',secrets:[recipeSecret],invoker:'public',memory:'256MiB',concurrency:8,maxInstances:2,timeoutSeconds:20},async(req,res)=>{
 try{
  configuredProject();
  const app=getApps().find(a=>a.name==='[DEFAULT]')??initializeApp({projectId:TEST_PROJECT});
  if(app.options.projectId!==TEST_PROJECT)throw new Error('Unexpected Firebase project.');
  const auth=getAuth(app),db=getFirestore(app);
  const handler=createAuthenticatedDirectoryHandler({projectId:TEST_PROJECT,verifyToken:token=>auth.verifyIdToken(token,true),readProfile:async uid=>{const snapshot=await db.collection('users').doc(uid).get();return snapshot.exists?snapshot.data():null;},getDirectory:loadDirectory});
  const result=await handler({method:req.method,url:req.originalUrl||req.url,headers:req.headers});
  for(const [key,value] of Object.entries(result.headers))res.set(key,value);
  res.status(result.status).json(result.body);
 }catch{res.set('Cache-Control','private, no-store').status(503).json({error:'Le service TEST est indisponible.'});}
});
