"use strict";

const assert=require("node:assert/strict"),zlib=require("node:zlib"),crypto=require("node:crypto");
const backup=require("../tools/nap-federal-backup"),settings=require("../tools/nap-federal-backup-config.json");
const {manifest,compare,tableSql}=require("../tools/nap-federal-backup-manifest");
const {isolatedArguments,restoreIsolated}=require("../tools/nap-federal-backup-restore");
const config={scope:"livepalmes-nap-backup-production",host:"fixture.invalid",port:3306,database:"prod_fixture",recipeDatabase:"recette_fixture",user:"fixture_ro",password:"synthetic"};
const manual={GITHUB_REF:"refs/heads/main",GITHUB_EVENT_NAME:"workflow_dispatch",BACKUP_TARGET:"federal",NAP_BACKUP_CONFIRMATION:backup.CONFIRMATION};
const proof={schema:2,target:"federal-production",targetHash:backup.targetHash(backup.connectionOptions(JSON.stringify(config))),toolSha256:backup.toolFingerprint(),folder:"fixture-folder-1",archiveSha256:"a".repeat(64),downloadedFromDrive:true,restoredAndCompared:true,readOnly:true,verifiedAt:"2026-12-31T23:59:00Z"};
const scheduled={...manual,GITHUB_EVENT_NAME:"schedule",NAP_BACKUP_SCHEDULE_ENABLED:"true",NAP_BACKUP_FOLDER_ID:proof.folder,NAP_BACKUP_RESTORE_PROOF:JSON.stringify(proof)};
const sha=value=>crypto.createHash("sha256").update(value).digest("hex");
const columns=[{table:"nageurs",name:"id",type:"int",nullable:"NO",defaultValue:null,extra:"auto_increment",charset:null,collation:null,expression:""},{table:"nageurs",name:"nom",type:"varchar(20)",nullable:"NO",defaultValue:"",extra:"",charset:"utf8mb4",collation:"utf8mb4_unicode_ci",expression:""}];
const table={name:"nageurs",engine:"InnoDB",collation:"utf8mb4_unicode_ci",counter:"12"};
const index={table:"nageurs",name:"PRIMARY",nonUnique:"0",sequence:"1",columnName:"id",prefixLength:null,type:"BTREE"};
const constraint={table:"nageurs",name:"PRIMARY",type:"PRIMARY KEY"};
function fixture({counter="12",change=false,engine="InnoDB",reversed=false}={}){
  return async sql=>{
    if(sql===tableSql)return [JSON.stringify({...table,counter,engine})];
    if(sql.includes("information_schema.COLUMNS"))return columns.map(value=>JSON.stringify(value));
    if(sql.includes("information_schema.STATISTICS"))return [JSON.stringify(index)];
    if(sql.includes("information_schema.TABLE_CONSTRAINTS"))return [JSON.stringify(constraint)];
    if(sql.includes("information_schema.KEY_COLUMN_USAGE"))return [];
    assert.match(sql,/SELECT SHA2\(CONCAT_WS/);
    const digests=[sha("fixture 1"),sha(change?"fixture changed":"fixture 2")];
    return reversed?digests.reverse():digests;
  };
}
async function main(){
  for(const env of [{},{...manual,BACKUP_TARGET:"legacy"},{...manual,GITHUB_REF:"refs/heads/feature"},{...manual,NAP_BACKUP_CONFIRMATION:"wrong"}])assert.throws(()=>backup.gate(env,"backup"),/NOT_AUTHORIZED/);
  assert.equal(backup.gate(manual,"trial"),null);
  assert.deepEqual(backup.gate(scheduled,"backup"),proof);
  for(const change of [{target:"legacy"},{schema:1},{restoredAndCompared:false},{readOnly:false},{toolSha256:"b".repeat(64)},{targetHash:""}])assert.throws(()=>backup.gate({...scheduled,NAP_BACKUP_RESTORE_PROOF:JSON.stringify({...proof,...change})},"backup"),/RESTORE_PROOF_REQUIRED/);
  assert.throws(()=>backup.gate(scheduled,"trial"),/NOT_AUTHORIZED/);
  const options=backup.connectionOptions(JSON.stringify(config));assert.deepEqual(options.ssl,{rejectUnauthorized:false});assert.equal(options.database,config.database);
  for(const change of [{scope:"livepalmes-test"},{database:config.recipeDatabase},{database:"nage-palmes"},{database:"--all-databases"},{user:"nage-palmes"},{password:""}])assert.throws(()=>backup.connectionOptions(JSON.stringify({...config,...change})),/CONFIG_REQUIRED|TARGET_REFUSED/);
  const grants=[{grant:"GRANT USAGE ON *.* TO 'fixture'@'%'"},{grant:"GRANT SELECT, SHOW VIEW ON `prod_fixture`.* TO 'fixture'@'%'"}];
  backup.checkReadOnlyGrants(grants,config.database);
  for(const grant of ["GRANT ALL PRIVILEGES ON `prod_fixture`.* TO 'fixture'@'%'","GRANT SELECT, SHOW VIEW ON *.* TO 'fixture'@'%'","GRANT SELECT, SHOW VIEW, LOCK TABLES ON `prod_fixture`.* TO 'fixture'@'%'","GRANT SELECT, SHOW VIEW ON `recette_fixture`.* TO 'fixture'@'%'","GRANT SELECT, SHOW VIEW ON `prod_fixture`.* TO 'fixture'@'%' WITH GRANT OPTION"])assert.throws(()=>backup.checkReadOnlyGrants([{grant}],config.database),/READ_ONLY_REQUIRED/);
  const statements=[];
  const connection={query:async({sql})=>{
    statements.push(sql);
    if(sql.startsWith("SELECT VERSION"))return [[{version:"9.7.4",databaseName:config.database}]];
    if(sql.includes("information_schema.TABLES"))return [[{name:"nageurs",type:"BASE TABLE",engine:"InnoDB",dataBytes:100,indexBytes:50}]];
    if(sql==="SHOW GRANTS")return [grants];
    if(sql.includes("Ssl_cipher"))return [[{Value:"fixture-cipher"}]];
    if(sql.startsWith("SET SESSION"))return [{}];
    return [[]];
  }};
  assert.equal((await backup.inspect(connection,options)).bytes,150);
  assert(statements.every(sql=>/^(SELECT|SHOW|SET SESSION)/.test(sql)));
  const dump=backup.dumpOptions(config.database,["nageurs"]);
  for(const flag of ["--single-transaction","--skip-lock-tables","--set-gtid-purged=OFF","--no-tablespaces","--column-statistics=0","--ssl-mode=REQUIRED","--skip-triggers"])assert(dump.includes(flag));
  assert(!dump.includes("--lock-all-tables")&&!dump.includes("--all-databases")&&!dump.some(v=>v.includes("password")));
  assert.deepEqual(dump.slice(-2),[config.database,"nageurs"]);
  assert.throws(()=>backup.dumpOptions("--all-databases",["nageurs"]),/DUMP_TABLES_INVALID/);
  const client=backup.clientArguments("/tmp/fixture.cnf","livepalmes-nap-federal-dump-"+"b".repeat(16),{uid:1001,gid:1001});
  assert(client.includes("--read-only")&&client.includes(settings.clientImage)&&client.includes("--cap-drop=ALL"));
  const reference=await manifest(fixture(),settings);
  assert.equal(reference[0].rows,2);assert(compare(reference,await manifest(fixture({reversed:true}),settings)).equal);
  assert(!compare(reference,await manifest(fixture({change:true}),settings)).equal);
  assert(!compare(reference,await manifest(fixture({counter:"13"}),settings)).equal);
  await assert.rejects(()=>manifest(fixture({engine:"MyISAM"}),settings),/TABLE_CONTRACT/);
  await assert.rejects(()=>manifest(fixture(),{...settings,maxManifestRows:1}),/MANIFEST_BUDGET_EXCEEDED/);
  const isolated=isolatedArguments("livepalmes-nap-federal-restore-"+"c".repeat(16));assert.equal(isolated[isolated.indexOf("--network")+1],"none");assert(isolated.includes(settings.clientImage));
  assert.throws(()=>isolatedArguments("production"),/ISOLATED_TARGET_REQUIRED/);
  const commands=[],raw=Buffer.from("CREATE TABLE `nageurs` (\n  `id` int NOT NULL AUTO_INCREMENT,\n  `nom` varchar(20) NOT NULL DEFAULT '',\n  PRIMARY KEY (`id`)\n) ENGINE=InnoDB AUTO_INCREMENT=12 DEFAULT CHARSET=utf8mb4;\n"),packed=zlib.gzipSync(raw);
  let counter="11";
  const run=(args,options={})=>{
    commands.push(args);
    if(args[0]==="run"||args[0]==="rm")return Buffer.from("");
    if(args.includes("-i")){assert.match(options.input.toString("utf8"),/DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci/);return Buffer.from("");}
    const sql=args.at(-1);
    if(sql.includes("ALTER TABLE")){assert.match(sql,/AUTO_INCREMENT=12/);counter="12";return Buffer.from("");}
    if(sql.includes("CREATE DATABASE")||sql==="SELECT 1")return Buffer.from("");
    const query=sql.replace(/^SET SESSION time_zone='\+00:00'; SET SESSION information_schema_stats_expiry=0; /,"");
    if(query===tableSql)return Buffer.from(JSON.stringify({...table,counter})+"\n");
    if(query.includes("information_schema.COLUMNS"))return Buffer.from(columns.map(value=>JSON.stringify(value)).join("\n")+"\n");
    if(query.includes("information_schema.STATISTICS"))return Buffer.from(JSON.stringify(index)+"\n");
    if(query.includes("information_schema.TABLE_CONSTRAINTS"))return Buffer.from(JSON.stringify(constraint)+"\n");
    if(query.includes("information_schema.KEY_COLUMN_USAGE"))return Buffer.from("");
    if(query.startsWith("SELECT SHA2"))return Buffer.from([sha("fixture 1"),sha("fixture 2")].join("\n")+"\n");
    throw new Error("Unexpected isolated statement");
  };
  const restored=await restoreIsolated({packed,reference,run});assert(restored.restoredAndCompared);assert.equal(restored.rows,2);assert.equal(commands.at(-1)[0],"rm");
  let removed=false;await assert.rejects(()=>restoreIsolated({packed,reference,run:(args,options)=>{if(args[0]==="rm"){removed=true;return Buffer.from("");}if(args.includes("-i"))throw Error("Interrupted");return run(args,options);}}),/Interrupted/);assert(removed);
  console.log("Federal NAP backup: strict read-only account, explicit isolated target, snapshot dump, full-row/schema comparison, counter restoration, source-bound proof and failure cleanup verified offline.");
}
main().catch(error=>{console.error(error);process.exitCode=1;});
