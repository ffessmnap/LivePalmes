import { createHash, randomUUID } from 'node:crypto';
import { closeSync, existsSync, fsyncSync, openSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, isAbsolute, relative, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { assertWorkflowRecipeSchema, createQualifiedRecipePool } from './apps/server/test-recipe.mjs';
import { executeClubTerritoryImport } from './apps/server/club-territory-import-executor.mjs';

const approvedDigest='0220aed2dd19796d602a97ffd91789868043bf30e2aa7a83d7e844b561921887';
const targetDigest='392985859bb844d70ee0a6ab71efa20e515af2588c74fa3ea2beb8674af7f9f1';
const approvedCount=1242;
const [modeArg,preparationArg]=process.argv.slice(2);
const mode={'--dry-run':'dry-run','--apply':'apply','--verify':'verify'}[modeArg];
if(!mode||!preparationArg||process.argv.length!==4)throw Error('Usage: apply-club-territory-import.mjs --dry-run|--apply|--verify <preparation>');
const base=resolve(preparationArg),worktree=fileURLToPath(new URL('../..',import.meta.url));
const outside=relative(worktree,base);
if(!isAbsolute(outside)&&outside!=='..'&&!outside.startsWith('..'+sep))throw Error('External preparation directory required');
const stamp=new Date().toISOString().replaceAll(':','-')+'-'+randomUUID();
const reportFile=resolve(base,`territory-import-${mode}-${stamp}.json`);
const backupFile=resolve(base,`territory-import-backup-${stamp}.json`);
const report={project:'livepalmes-test',productionTouched:false,mode,targetDigest,approvedDigest,approvedCount,startedAtUtc:new Date().toISOString(),passed:false};
const saveReport=()=>writeFileSync(reportFile,JSON.stringify(report,null,2)+'\n',{mode:0o600});
const parse=buffer=>JSON.parse(buffer.toString('utf8').replace(/^\uFEFF/,''));
const sha=buffer=>createHash('sha256').update(buffer).digest('hex');
const ensure=(condition,code)=>{if(!condition){const error=new Error(code);error.code=code;throw error;}};
let pool,conn,locks=[];
try{
  ensure(existsSync(base),'MISSING_PREPARATION');
  ensure(process.env.GCLOUD_PROJECT==='livepalmes-test'&&(!process.env.GOOGLE_CLOUD_PROJECT||process.env.GOOGLE_CLOUD_PROJECT==='livepalmes-test')&&process.env.LP_MS_TEST_TARGET_DIGEST===targetDigest,'TEST_ENVIRONMENT_REQUIRED');
  if(mode==='apply')ensure(process.env.LP_MS_APPLY_CLUB_TERRITORIES==='1242','STRICT_APPLY_GATE_REQUIRED');
  const preflight=parse(readFileSync(resolve(dirname(base),'rapprochement-clubs-2026/test-application-20270102/preflight.json')));
  ensure(preflight.passed&&preflight.project==='livepalmes-test'&&preflight.productionTouched===false&&preflight.targetDigest===targetDigest&&preflight.tlsConfirmed===true&&preflight.schemaScopedRW===true,'TEST_PREFLIGHT_REQUIRED');
  const qualification=parse(readFileSync(resolve(base,'territory-qualification-v6.json')));
  const snapshotFile=readFileSync(resolve(base,'test-identity-snapshot.json'));
  const original=parse(snapshotFile);
  ensure(sha(snapshotFile)===qualification.sourceHashes.snapshot&&original.clubs.length===1965&&original.sources.length===641&&original.territories.length===15&&original.sources.filter(row=>row.territoryCode!==null).length===606,'ORIGINAL_SNAPSHOT_MISMATCH');
  let recipe=readFileSync(0,'utf8').replace(/^\uFEFF/,'').trim();
  pool=await createQualifiedRecipePool(()=>recipe,{env:process.env,admin:true,access:true});recipe='';
  await assertWorkflowRecipeSchema(pool);
  conn=await pool.getConnection();
  await conn.query("SET SESSION time_zone='+00:00',SESSION lock_wait_timeout=20,SESSION innodb_lock_wait_timeout=20");
  if(mode==='apply'){
    for(const prefix of ['ms:schema:','ms:clubs:']){
      const [[row]]=await conn.execute('SELECT GET_LOCK(CONCAT(?,DATABASE()),0) AS ok',[prefix]);
      ensure(Number(row.ok)===1,'TEST_ADVISORY_LOCK_UNAVAILABLE');locks.push(prefix);
    }
  }
  const writeBackup=async value=>{
    const payload=Buffer.from(JSON.stringify(value,null,2)+'\n','utf8');
    const fd=openSync(backupFile,'wx',0o600);
    try{writeFileSync(fd,payload);fsyncSync(fd);}finally{closeSync(fd);}
    const verified=readFileSync(backupFile);
    const proof={file:backupFile,sha256:sha(payload),bytes:payload.length,verified:sha(verified)===sha(payload)&&parse(verified).clubFields.length===approvedCount};
    ensure(proof.verified,'BACKUP_READBACK_FAILED');
    report.backup=proof;report.phase='backup-fsynced-before-write';saveReport();
    return proof;
  };
  await executeClubTerritoryImport(conn,{qualification,original,approvedDigest,approvedCount,mode,writeBackup,report});
  report.passed=true;report.phase='completed';
}catch(error){
  report.errorCode=/^[A-Z0-9_]+$/.test(String(error.code||''))?error.code:'IMPORT_FAILED';process.exitCode=1;
}finally{
  if(conn){for(const prefix of locks.reverse())await conn.execute('SELECT RELEASE_LOCK(CONCAT(?,DATABASE()))',[prefix]).catch(()=>{});conn.release();}
  if(pool)await pool.end().catch(()=>{});
  report.completedAtUtc=new Date().toISOString();saveReport();
  console.log(JSON.stringify({passed:report.passed,mode,plan:report.plan,result:report.result,reportFile,backup:report.backup,errorCode:report.errorCode}));
}
