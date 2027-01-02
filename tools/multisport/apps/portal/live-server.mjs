import { createServer } from 'node:http';
import { readFile as fileRead } from 'node:fs/promises';
import { readFileSync } from 'node:fs';
import { extname, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createHash } from 'node:crypto';
import assert from 'node:assert/strict';
import mysql from 'mysql2/promise';
import { createDirectoryService, DirectoryInputError } from './directory-server.mjs';

const port = Number(process.env.LP_MS_PORT || 8765);
assert(Number.isInteger(port) && port > 1024 && port <= 65535);
const expectedTarget = process.env.LP_MS_TEST_TARGET_DIGEST;
assert(/^[a-f0-9]{64}$/.test(expectedTarget || ''), 'The qualified TEST target digest is required.');
delete process.env.LP_MS_TEST_TARGET_DIGEST;
let recipe;
try { recipe = JSON.parse(readFileSync(0, 'utf8')); } catch { throw new Error('TEST configuration is required on stdin.'); }
assert(recipe?.scope === 'livepalmes-test');
assert(['host','database','user','password'].every(key => typeof recipe[key] === 'string' && recipe[key].trim()));
assert(Number.isInteger(recipe.port) && recipe.port > 0 && recipe.port <= 65535);
const database = recipe.database.trim(), user = recipe.user.trim(), host = recipe.host.trim();
assert(typeof recipe.productionDatabase === 'string');
assert(recipe.productionDatabase.trim() ? database.toLowerCase() !== recipe.productionDatabase.trim().toLowerCase() : /test|recette|staging/i.test(database));
const pool = mysql.createPool({host,port:recipe.port,database,user,password:recipe.password,ssl:{rejectUnauthorized:false},connectionLimit:2,queueLimit:8,waitForConnections:true,connectTimeout:10000,dateStrings:true,supportBigNumbers:true,bigNumberStrings:true,multipleStatements:false,enableKeepAlive:true});
const identityPort=recipe.port;
recipe=null;
let connection;
try {
  connection=await pool.getConnection();
  const [[identity]]=await connection.query('SELECT DATABASE() AS db,@@server_uuid AS uuid,VERSION() AS version');
  const digest=createHash('sha256').update(JSON.stringify([host,identityPort,database,user,identity.uuid])).digest('hex');
  assert.equal(identity.db,database);assert.equal(digest,expectedTarget);assert.match(identity.version,/^9\.7\./);
  const [[ssl]]=await connection.query("SHOW SESSION STATUS LIKE 'Ssl_cipher'");assert(ssl.Value,'TLS required.');
  const [migrations]=await connection.query('SELECT id,state FROM ms_schema_migrations ORDER BY id');
  assert.deepEqual(migrations.map(r=>[r.id,r.state]),[['001-r10','applied'],['002-r11-preview','applied']]);
} catch(e) { if(connection)connection.release();await pool.end();throw new Error('TEST identity or Multisport schema not confirmed.'); }
connection.release();

const directory=createDirectoryService(pool);
const root=resolve(fileURLToPath(new URL('../../.local/portal-live-dist/',import.meta.url)));
const contentTypes={'.html':'text/html; charset=utf-8','.js':'text/javascript; charset=utf-8','.css':'text/css; charset=utf-8','.svg':'image/svg+xml','.png':'image/png'};
const headers={'Cache-Control':'no-store','X-Content-Type-Options':'nosniff','Referrer-Policy':'no-referrer','X-Robots-Tag':'noindex, nofollow','Content-Security-Policy':"default-src 'none'; script-src 'self'; style-src 'self'; connect-src 'self'; img-src 'self'; font-src 'self'; base-uri 'none'; frame-ancestors 'none'; form-action 'self'"};
function json(response,status,payload) { response.writeHead(status,{...headers,'Content-Type':'application/json; charset=utf-8'});response.end(JSON.stringify(payload)); }
const server=createServer(async (req,res)=>{
  try {
    if(req.headers.host !== '127.0.0.1:'+port) {json(res,403,{error:'Accès local uniquement.'});return;}
    if(req.method!=='GET') {json(res,405,{error:'Le référentiel TEST est en lecture seule.'});return;}
    const url=new URL(req.url ?? '/', 'http://127.0.0.1:'+port);
    if(url.origin!=='http://127.0.0.1:'+port) {json(res,403,{error:'Accès local uniquement.'});return;}
    if(url.pathname==='/api/multisport/disciplines') {json(res,200,await directory.catalog());return;}
    if(url.pathname==='/api/multisport/directory') {json(res,200,await directory.directory(url.searchParams));return;}
    if(url.pathname.startsWith('/api/')) {json(res,404,{error:'Service introuvable.'});return;}
    const name=url.pathname==='/'?'live.html':decodeURIComponent(url.pathname.slice(1));
    const filename=resolve(root,name);
    if(!filename.startsWith(root+sep)||!contentTypes[extname(filename)]||!(name==='live.html'||/^assets\/[A-Za-z0-9_.-]+$/.test(name))) {json(res,404,{error:'Page introuvable.'});return;}
    const bytes=await fileRead(filename);
    res.writeHead(200,{...headers,'Content-Type':contentTypes[extname(filename)]});res.end(bytes);
  } catch(e) {
    if(e instanceof DirectoryInputError) {json(res,400,{error:e.message});return;}
    if(e?.code==='ENOENT') {json(res,404,{error:'Page introuvable.'});return;}
    console.error('Multisport TEST read failed:',String(e?.code || e?.name || 'Error').replace(/[^A-Z_a-z0-9]/g,'').slice(0,60));
    json(res,503,{error:'Le référentiel TEST est temporairement indisponible.'});
  }
});
server.on('error',async error=>{console.error('Local TEST server unavailable:',error.code||error.name);await pool.end();process.exitCode=1;});
await new Promise((ok,fail)=>{server.once('error',fail);server.listen(port,'127.0.0.1',ok);});
console.log('LivePalmes Multisport TEST connected in read-only mode: http://127.0.0.1:'+port+'/');
async function close(){server.close();await pool.end();}
process.once('SIGINT',close);process.once('SIGTERM',close);
