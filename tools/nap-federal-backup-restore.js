"use strict";

const {execFileSync}=require("node:child_process");
const {randomBytes}=require("node:crypto");
const zlib=require("node:zlib");
const {manifest,compare,tableSql,identifier}=require("./nap-federal-backup-manifest");
const settings=require("./nap-federal-backup-config.json");
const database="nap_federal_restore";
function isolatedArguments(container,image=settings.clientImage){
  if(!/^livepalmes-nap-federal-restore-[a-f0-9]{16}$/.test(container)||image!==settings.clientImage)throw new Error("FEDERAL_BACKUP_ISOLATED_TARGET_REQUIRED");
  return ["run","-d","--name",container,"--label","livepalmes.nap-federal-restore=true","--network","none","--memory","2g","--cpus","2","--env","MYSQL_ROOT_PASSWORD",image,
    "--skip-log-bin","--local-infile=0","--secure-file-priv=NULL","--event-scheduler=OFF","--mysqlx=0"];
}
const decodeRows=bytes=>bytes.toString("utf8").split(/\r?\n/).filter(Boolean);
function preserveCollations(raw,reference){
  const text=raw.toString("utf8");
  if(!Buffer.from(text,"utf8").equals(raw))throw new Error("FEDERAL_BACKUP_DUMP_ENCODING_INVALID");
  const tables=new Map(reference.map(table=>[table.name,table.schema])),seen=new Set();
  const result=text.replace(/^CREATE TABLE(?: IF NOT EXISTS)?\s+`([a-zA-Z0-9_]+)`\s*\([\s\S]*?^\).*?;\r?$/gm,(ddl,name)=>{
    const schema=tables.get(name);
    if(!schema||!/^\w+$/.test(schema.collation)||seen.has(name))throw new Error("FEDERAL_BACKUP_RESTORE_DDL_INVALID");
    seen.add(name);
    const columns=new Map(schema.columns.map(c=>[c.name,c])),lines=ddl.split("\n");
    for(let i=1;i<lines.length-1;i++){
      const field=/^\s*`([^`]+)`/.exec(lines[i]);
      if(!field)continue;
      const column=columns.get(field[1]);
      if(!column||!column.collation||!/\bCHARACTER SET\s+\w+/i.test(lines[i])||/\bCOLLATE\s+\w+/i.test(lines[i]))continue;
      if(!/^\w+$/.test(column.collation))throw new Error("FEDERAL_BACKUP_RESTORE_DDL_INVALID");
      lines[i]=lines[i].replace(/\bCHARACTER SET\s+\w+/i,value=>`${value} COLLATE ${column.collation}`);
    }
    const tail=lines.length-1;
    if(/\bCOLLATE(?:=|\s+)\w+/i.test(lines[tail]))lines[tail]=lines[tail].replace(/\bCOLLATE(?:=|\s+)\w+/i,`COLLATE=${schema.collation}`);
    else {
      if(!/\bDEFAULT CHARSET=\w+/i.test(lines[tail]))throw new Error("FEDERAL_BACKUP_RESTORE_DDL_INVALID");
      lines[tail]=lines[tail].replace(/\bDEFAULT CHARSET=\w+/i,value=>`${value} COLLATE=${schema.collation}`);
    }
    return lines.join("\n");
  });
  if(seen.size!==tables.size)throw new Error("FEDERAL_BACKUP_RESTORE_DDL_INVALID");
  return Buffer.from(result,"utf8");
}
async function restoreIsolated({packed,reference,run,pause=ms=>new Promise(resolve=>setTimeout(resolve,ms))}){
  if(!Array.isArray(reference)||!reference.length||reference.length>settings.maxTables||reference.some(row=>!row.name||!Number.isSafeInteger(row.rows)))throw new Error("FEDERAL_BACKUP_MANIFEST_REQUIRED");
  const container="livepalmes-nap-federal-restore-"+randomBytes(8).toString("hex"),password=randomBytes(32).toString("hex");
  const env={...process.env,MYSQL_ROOT_PASSWORD:password,MYSQL_PWD:password};
  const execute=run||((args,options={})=>{
    try{return execFileSync("docker",args,{env,stdio:["pipe","pipe","ignore"],timeout:15000,maxBuffer:settings.maxSqlBytes,...options});}
    catch{throw new Error("FEDERAL_BACKUP_ISOLATED_COMMAND_FAILED");}
  });
  const mysqlArgs=["exec","--env","MYSQL_PWD",container,"mysql","-uroot","--batch","--raw","--skip-column-names","--default-character-set=utf8mb4"];
  const read=async sql=>decodeRows(execute([...mysqlArgs,database,"-e",`SET SESSION time_zone='+00:00'; SET SESSION information_schema_stats_expiry=0; ${sql}`],{timeout:120000}));
  let created=false,raw,normalized;
  try{
    created=true;
    execute(isolatedArguments(container));
    let ready=false;
    for(let attempt=0;attempt<60;attempt++){
      try{execute([...mysqlArgs,"-e","SELECT 1"]);ready=true;break;}catch{await pause(1000);}
    }
    if(!ready)throw new Error("FEDERAL_BACKUP_ISOLATED_NOT_READY");
    execute([...mysqlArgs,"-e",`CREATE DATABASE ${identifier(database)} CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci`]);
    raw=zlib.gunzipSync(packed,{maxOutputLength:settings.maxSqlBytes});
    normalized=preserveCollations(raw,reference);
    execute(["exec","-i","--env","MYSQL_PWD",container,"mysql","-uroot","--default-character-set=utf8mb4","--binary-mode",database],{input:normalized,timeout:300000});
    const restoredTables=(await read(tableSql)).map(value=>JSON.parse(value));
    if(restoredTables.length!==reference.length||restoredTables.some(table=>table.engine!=="InnoDB"))throw new Error("FEDERAL_BACKUP_RESTORED_TABLES_DIFFER");
    // A native restore may derive a lower auto-increment counter on an emptied
    // table. Recover its captured value on this disposable server only.
    for(const table of reference){
      const restored=restoredTables.find(row=>row.name===table.name);
      if(!restored)throw new Error("FEDERAL_BACKUP_RESTORED_TABLES_DIFFER");
      if(table.counter!==null&&String(restored.counter)!==table.counter){
        if(!/^[1-9]\d*$/.test(table.counter))throw new Error("FEDERAL_BACKUP_INVALID_COUNTER");
        execute([...mysqlArgs,database,"-e",`SET SESSION sql_mode='NO_AUTO_VALUE_ON_ZERO'; ALTER TABLE ${identifier(table.name)} AUTO_INCREMENT=${table.counter}`],{timeout:180000});
      }
    }
    const result=compare(reference,await manifest(read,settings));
    if(!result.equal)throw new Error("FEDERAL_BACKUP_RESTORED_MANIFEST_DIFFERS");
    return {restoredAndCompared:true,tables:result.tables,rows:result.rows,sqlBytes:raw.length};
  }finally{
    raw?.fill(0);normalized?.fill(0);
    if(created)execute(["rm","-f","-v",container]);
  }
}
module.exports={isolatedArguments,restoreIsolated,preserveCollations};
