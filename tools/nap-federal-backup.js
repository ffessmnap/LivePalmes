"use strict";

const fs=require("node:fs"),os=require("node:os"),path=require("node:path"),crypto=require("node:crypto");
const {spawn,execFileSync}=require("node:child_process");
const shared=require("./nap-backup"),settings=require("./nap-federal-backup-config.json");
const {manifest,compare}=require("./nap-federal-backup-manifest");
const {restoreIsolated}=require("./nap-federal-backup-restore");
const {open}=require("./production-backup-crypto");
const CONFIRMATION="NAP-FEDERALE-PROD-SAUVEGARDE-AUTORISEE";
const hash=bytes=>crypto.createHash("sha256").update(bytes).digest("hex");
function fail(code){throw Object.assign(new Error(code),{safeCode:code});}
function toolFingerprint(){
  const files=["nap-federal-backup.js","nap-federal-backup-config.json","nap-federal-backup-manifest.js","nap-federal-backup-restore.js","nap-backup.js","nap-backup-config.json","production-backup-crypto.js"];
  return hash(Buffer.concat(files.map(name=>Buffer.concat([Buffer.from(name+"\0"),fs.readFileSync(path.join(__dirname,name))]))));
}
function checkScheduleProof(env){
  let proof;
  try{proof=JSON.parse(env.NAP_BACKUP_RESTORE_PROOF||"");}catch{fail("FEDERAL_RESTORE_PROOF_REQUIRED");}
  if(env.NAP_BACKUP_SCHEDULE_ENABLED!=="true"||proof?.schema!==2||proof.target!=="federal-production"||proof.toolSha256!==toolFingerprint()||
      proof.folder!==env.NAP_BACKUP_FOLDER_ID||proof.downloadedFromDrive!==true||proof.restoredAndCompared!==true||proof.readOnly!==true||
      !/^[a-f0-9]{64}$/.test(proof.targetHash||"")||!/^[a-f0-9]{64}$/.test(proof.archiveSha256||"")||!Number.isFinite(Date.parse(proof.verifiedAt)))fail("FEDERAL_RESTORE_PROOF_REQUIRED");
  return proof;
}
function gate(env,mode){
  if(env.GITHUB_REF!=="refs/heads/main"||env.BACKUP_TARGET!=="federal"||env.NAP_BACKUP_CONFIRMATION!==CONFIRMATION||!["check","trial","backup"].includes(mode))fail("FEDERAL_BACKUP_NOT_AUTHORIZED");
  if(env.GITHUB_EVENT_NAME==="schedule"){
    if(mode!=="backup")fail("FEDERAL_BACKUP_NOT_AUTHORIZED");
    return checkScheduleProof(env);
  }
  if(env.GITHUB_EVENT_NAME!=="workflow_dispatch")fail("FEDERAL_BACKUP_NOT_AUTHORIZED");
  return null;
}
function connectionOptions(secret){
  let config;
  try{config=JSON.parse(secret);}catch{fail("FEDERAL_BACKUP_CONFIG_REQUIRED");}
  if(config?.scope!=="livepalmes-nap-backup-production"||!["host","database","recipeDatabase","user","password"].every(key=>typeof config[key]==="string"&&config[key].trim())||
     !Number.isInteger(config.port)||config.port<1||config.port>65535||!(/^[a-zA-Z0-9_][a-zA-Z0-9_-]*$/).test(config.database)||!(/^[a-zA-Z0-9_][a-zA-Z0-9_-]*$/).test(config.recipeDatabase))fail("FEDERAL_BACKUP_CONFIG_REQUIRED");
  if(["nage-palmes",config.recipeDatabase.toLowerCase()].includes(config.database.toLowerCase())||config.user.toLowerCase()==="nage-palmes")fail("FEDERAL_BACKUP_TARGET_REFUSED");
  return {host:config.host.trim(),port:config.port,database:config.database,user:config.user.trim(),password:config.password,ssl:{rejectUnauthorized:false},
    connectTimeout:10000,dateStrings:true,supportBigNumbers:true,bigNumberStrings:true,multipleStatements:false};
}
const targetHash=options=>hash(JSON.stringify([options.host,options.port,options.database,options.user]));
function checkReadOnlyGrants(grants,database){
  if(!Array.isArray(grants)||!grants.length||grants.length>100)fail("FEDERAL_BACKUP_GRANTS_REQUIRED");
  const allowed=new Set();
  for(const row of grants){
    const text=String(Object.values(row)[0]);
    const match=/^GRANT (.+?) ON (.+?) TO /i.exec(text);
    if(!match||/WITH GRANT OPTION/i.test(text))fail("FEDERAL_BACKUP_READ_ONLY_REQUIRED");
    const privileges=match[1].split(",").map(p=>p.trim().toUpperCase());
    if(match[2]==="*.*"&&privileges.length===1&&privileges[0]==="USAGE")continue;
    const schemaScope=match[2].replaceAll("`","");
    if(![`${database}.*`,`${database.replaceAll("_","\\_")}.*`].includes(schemaScope)||privileges.some(p=>!["SELECT","SHOW VIEW"].includes(p)))fail("FEDERAL_BACKUP_READ_ONLY_REQUIRED");
    privileges.forEach(p=>allowed.add(p));
  }
  if(!allowed.has("SELECT")||!allowed.has("SHOW VIEW"))fail("FEDERAL_BACKUP_READ_ONLY_REQUIRED");
}
async function inspect(connection,options){
  const q=async sql=>(await connection.query({sql,timeout:10000}))[0];
  const [server]=await q("SELECT VERSION() AS version,DATABASE() AS databaseName");
  if(!/^9\.7\./.test(server?.version||"")||server.databaseName!==options.database)fail("FEDERAL_BACKUP_RUNTIME_DRIFT");
  await q("SET SESSION information_schema_stats_expiry=0");
  const tables=await q(`SELECT TABLE_NAME AS name,TABLE_TYPE AS type,ENGINE AS engine,DATA_LENGTH AS dataBytes,INDEX_LENGTH AS indexBytes FROM information_schema.TABLES WHERE TABLE_SCHEMA=DATABASE() ORDER BY TABLE_NAME LIMIT ${settings.maxTables+1}`);
  const plan=shared.planTables(tables,settings);
  if(tables.some(t=>t.engine!=="InnoDB"))fail("FEDERAL_BACKUP_TRANSACTIONAL_TABLES_REQUIRED");
  checkReadOnlyGrants(await q("SHOW GRANTS"),options.database);
  const tls=await q("SHOW SESSION STATUS LIKE 'Ssl_cipher'");
  if(!tls[0]?.Value)fail("FEDERAL_BACKUP_TLS_REQUIRED");
  // The cutover schema contract has no stored objects. Their full inventory
  // is independently confirmed with the migration account before activation.
  for(const sql of ["SELECT ROUTINE_NAME FROM information_schema.ROUTINES WHERE ROUTINE_SCHEMA=DATABASE() LIMIT 1","SELECT TRIGGER_NAME FROM information_schema.TRIGGERS WHERE TRIGGER_SCHEMA=DATABASE() LIMIT 1","SELECT EVENT_NAME FROM information_schema.EVENTS WHERE EVENT_SCHEMA=DATABASE() LIMIT 1"]){
    if((await q(sql)).length)fail("FEDERAL_BACKUP_STORED_OBJECTS_REQUIRE_REVIEW");
  }
  return {serverVersion:server.version,tables,bytes:plan.bytes};
}
function dumpOptions(database,names){
  if(!/^[a-zA-Z0-9_][a-zA-Z0-9_-]*$/.test(database)||!Array.isArray(names)||!names.length||names.some(name=>!(/^[a-zA-Z0-9_]+$/).test(name)))fail("FEDERAL_BACKUP_DUMP_TABLES_INVALID");
  return ["--defaults-extra-file=/run/nap-client.cnf","--default-character-set=utf8mb4","--ssl-mode=REQUIRED","--set-gtid-purged=OFF","--no-tablespaces","--column-statistics=0","--single-transaction","--skip-lock-tables","--skip-add-locks","--skip-add-drop-table","--quick","--hex-blob","--skip-routines","--skip-events","--skip-triggers","--skip-comments","--order-by-primary",database,...names];
}
function clientArguments(defaults,container,identity={uid:process.getuid?.(),gid:process.getgid?.()}){
  if(!Number.isSafeInteger(identity.uid)||!Number.isSafeInteger(identity.gid)||identity.uid<0||identity.gid<0||!/^livepalmes-nap-federal-dump-[a-f0-9]{16}$/.test(container))fail("FEDERAL_BACKUP_CLIENT_IDENTITY_REQUIRED");
  return ["run","--rm","--name",container,"--user",`${identity.uid}:${identity.gid}`,"--network=host","--read-only","--cap-drop=ALL","--security-opt=no-new-privileges","--mount",`type=bind,source=${defaults},target=/run/nap-client.cnf,readonly`,"--entrypoint=mysqldump",settings.clientImage];
}
const optionValue=value=>'"'+String(value).replace(/\\/g,"\\\\").replace(/"/g,'\\"').replace(/\n/g,"\\n").replace(/\r/g,"\\r")+'"';
async function exportSnapshot(options,tables){
  const directory=fs.mkdtempSync(path.join(os.tmpdir(),"nap-federal-client-")),defaults=path.join(directory,"client.cnf"),container="livepalmes-nap-federal-dump-"+crypto.randomBytes(8).toString("hex");
  let child,timer,expired=false;
  const stop=()=>{
    if(child&&!child.killed)child.kill();
    try{execFileSync("docker",["rm","-f",container],{stdio:"ignore",timeout:15000});}catch{/* --rm normally released it */}
  };
  try{
    fs.writeFileSync(defaults,"[client]\nprotocol=TCP\nhost="+optionValue(options.host)+"\nport="+options.port+"\nuser="+optionValue(options.user)+"\npassword="+optionValue(options.password)+"\n",{flag:"wx",mode:0o600});
    timer=setTimeout(()=>{expired=true;stop();},settings.maxExportMilliseconds);
    child=spawn("docker",[...clientArguments(defaults,container),...dumpOptions(options.database,tables.map(t=>t.name))],{stdio:["ignore","pipe","pipe"]});
    const packed=await shared.collectDump(child,settings);
    if(expired)fail("FEDERAL_BACKUP_EXPORT_TIMEOUT");
    return packed;
  }catch(error){if(expired)fail("FEDERAL_BACKUP_EXPORT_TIMEOUT");throw error;}
  finally{clearTimeout(timer);stop();if(fs.existsSync(defaults))fs.unlinkSync(defaults);fs.rmdirSync(directory);}
}
async function sourceManifest(connection){
  const q=async sql=>(await connection.query({sql,timeout:120000}))[0].map(row=>row.value);
  await connection.query("SET SESSION time_zone='+00:00'");
  await connection.query("SET TRANSACTION ISOLATION LEVEL REPEATABLE READ");
  await connection.query("START TRANSACTION WITH CONSISTENT SNAPSHOT, READ ONLY");
  try{return await manifest(q,settings);}finally{await connection.rollback();}
}
async function googleToken(env){
  const account=JSON.parse(fs.readFileSync(env.GOOGLE_APPLICATION_CREDENTIALS,"utf8"));
  if(account.type!=="service_account"||account.project_id!==settings.serviceAccountProject||account.client_email!==settings.serviceAccount)fail("FEDERAL_BACKUP_ACCOUNT_REQUIRED");
  const {GoogleAuth}=require("../functions/node_modules/google-auth-library");
  const auth=new GoogleAuth({credentials:account,scopes:["https://www.googleapis.com/auth/cloud-platform","https://www.googleapis.com/auth/drive"]});
  const token=await auth.getAccessToken();
  if(!token)fail("FEDERAL_BACKUP_TOKEN_REQUIRED");
  return token;
}
async function readSecret(token){
  const url=`https://secretmanager.googleapis.com/v1/projects/${settings.secretProject}/secrets/${settings.secretName}/versions/latest:access`;
  const response=await fetch(url,{headers:{Authorization:"Bearer "+token},signal:AbortSignal.timeout(30000)});
  if(!response.ok)fail("REMOTE_HTTP_"+response.status);
  const body=await response.json();
  const secret=Buffer.from(body.payload?.data||"","base64").toString("utf8");
  if(!secret)fail("FEDERAL_BACKUP_CONFIG_REQUIRED");
  return secret;
}
async function main(env=process.env,args=process.argv.slice(2)){
  const mode=(args[0]||"--check").replace(/^--/,""),proof=gate(env,mode);
  const folder=env.NAP_BACKUP_FOLDER_ID;
  if(!/^[a-zA-Z0-9_-]{10,150}$/.test(folder||""))fail("DRIVE_FOLDER_REQUIRED");
  const key=shared.encryptionKey(env),token=await googleToken(env),drive=shared.driveClient(token);
  await drive.checkFolder(folder);
  const options=connectionOptions(await readSecret(token)),target=targetHash(options);
  if(proof&&proof.targetHash!==target)fail("FEDERAL_BACKUP_TARGET_REFUSED");
  const mysql=require("../functions/node_modules/mysql2/promise"),connection=await mysql.createConnection(options);
  let packed,downloaded,recoveryPacked;
  try{
    const inspected=await inspect(connection,options);
    const summary={schema:2,target:"federal-production",targetHash:target,serverVersion:inspected.serverVersion,tables:inspected.tables.length,dataAndIndexBytes:inspected.bytes,readOnly:true,lockless:true};
    if(mode==="check"){console.log(JSON.stringify({...summary,checked:true}));return;}
    const before=mode==="trial"?await sourceManifest(connection):null;
    const started=Date.now();
    packed=await exportSnapshot(options,inspected.tables);
    const exportMs=Date.now()-started;
    if(before&&!compare(before,await sourceManifest(connection)).equal)fail("FEDERAL_BACKUP_SOURCE_CHANGED_DURING_TRIAL");
    const outputDir=path.resolve("outputs/nap-backups"),stored=await shared.saveEncrypted({packed,key,drive,folder,outputDir});
    const report={...summary,backupStarted:true,locksReleased:true,stored,exportMs,completedAt:new Date().toISOString()};
    if(before){
      downloaded=await drive.download(folder,stored);
      recoveryPacked=open(downloaded,key);
      const restored=await restoreIsolated({packed:recoveryPacked,reference:before});
      report.recovery=restored;
      report.restoreProof={schema:2,target:"federal-production",targetHash:target,toolSha256:toolFingerprint(),folder,archiveSha256:stored.sha256,downloadedFromDrive:true,restoredAndCompared:restored.restoredAndCompared,readOnly:true,verifiedAt:new Date().toISOString()};
    }
    fs.writeFileSync(path.join(outputDir,"report.json"),JSON.stringify(report,null,2)+"\n",{flag:"wx",mode:0o600});
    console.log(JSON.stringify(report));
  }finally{packed?.fill(0);downloaded?.fill(0);recoveryPacked?.fill(0);key.fill(0);await connection.end();}
}
module.exports={CONFIRMATION,gate,checkScheduleProof,toolFingerprint,connectionOptions,targetHash,checkReadOnlyGrants,inspect,dumpOptions,clientArguments,main};
if(require.main===module)main().catch(error=>{const code=error.safeCode||(/^[A-Z0-9_]+$/.test(error.message||"")?error.message:"FEDERAL_BACKUP_ERROR");console.error(`Sauvegarde NAP arretee : ${code}.`);process.exitCode=1;});
