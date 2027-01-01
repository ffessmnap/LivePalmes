"use strict";

const {createHash}=require("node:crypto");
const hash=bytes=>createHash("sha256").update(bytes).digest("hex");
const identifier=name=>{
  if(typeof name!=="string"||!/^[a-zA-Z0-9_]+$/.test(name))throw new Error("FEDERAL_BACKUP_INVALID_IDENTIFIER");
  return `\`${name}\``;
};
const tableSql="SELECT JSON_OBJECT('name',TABLE_NAME,'engine',ENGINE,'collation',TABLE_COLLATION,'counter',CAST(AUTO_INCREMENT AS CHAR)) AS value FROM information_schema.TABLES WHERE TABLE_SCHEMA=DATABASE() ORDER BY TABLE_NAME";
const columnsSql="SELECT JSON_OBJECT('table',TABLE_NAME,'name',COLUMN_NAME,'type',COLUMN_TYPE,'nullable',IS_NULLABLE,'defaultValue',COLUMN_DEFAULT,'extra',EXTRA,'charset',CHARACTER_SET_NAME,'collation',COLLATION_NAME,'expression',GENERATION_EXPRESSION) AS value FROM information_schema.COLUMNS WHERE TABLE_SCHEMA=DATABASE() ORDER BY TABLE_NAME,ORDINAL_POSITION";
const indexesSql="SELECT JSON_OBJECT('table',TABLE_NAME,'name',INDEX_NAME,'nonUnique',CAST(NON_UNIQUE AS CHAR),'sequence',CAST(SEQ_IN_INDEX AS CHAR),'columnName',COLUMN_NAME,'prefixLength',CAST(SUB_PART AS CHAR),'type',INDEX_TYPE) AS value FROM information_schema.STATISTICS WHERE TABLE_SCHEMA=DATABASE() ORDER BY TABLE_NAME,INDEX_NAME,SEQ_IN_INDEX";
const constraintsSql="SELECT JSON_OBJECT('table',TABLE_NAME,'name',CONSTRAINT_NAME,'type',CONSTRAINT_TYPE) AS value FROM information_schema.TABLE_CONSTRAINTS WHERE TABLE_SCHEMA=DATABASE() ORDER BY TABLE_NAME,CONSTRAINT_NAME";
const foreignKeysSql="SELECT JSON_OBJECT('table',TABLE_NAME,'name',CONSTRAINT_NAME,'columnName',COLUMN_NAME,'sequence',CAST(ORDINAL_POSITION AS CHAR),'targetTable',REFERENCED_TABLE_NAME,'targetColumn',REFERENCED_COLUMN_NAME) AS value FROM information_schema.KEY_COLUMN_USAGE WHERE TABLE_SCHEMA=DATABASE() AND REFERENCED_TABLE_NAME IS NOT NULL ORDER BY TABLE_NAME,CONSTRAINT_NAME,ORDINAL_POSITION";
const parse=value=>typeof value==="string"?JSON.parse(value):value;
const collation=value=>typeof value==="string"?value.replace(/^utf8_/,"utf8mb3_"):value;
function normalizedColumn(column){
  const type=/zerofill/i.test(column.type)?column.type:column.type.replace(/^(tinyint|smallint|mediumint|int|bigint)\(\d+\)/i,"$1");
  const defaultValue=typeof column.defaultValue==="string"&&/^current_timestamp(?:\(\d*\))?$/i.test(column.defaultValue)?column.defaultValue.toUpperCase().replace(/\(\)$/,""):column.defaultValue;
  return {table:column.table,name:column.name,type,nullable:column.nullable,defaultValue,
    extra:/^CURRENT_TIMESTAMP/i.test(String(defaultValue))?String(column.extra).replace(/\bDEFAULT_GENERATED\b/i,"").trim():column.extra,
    charset:column.charset==="utf8"?"utf8mb3":column.charset,collation:collation(column.collation),expression:column.expression};
}
const canonicalKeys=value=>Object.fromEntries(Object.keys(value).sort().map(key=>[key,value[key]]));
async function manifest(read,settings){
  const tables=(await read(tableSql)).map(parse);
  if(!tables.length||tables.length>settings.maxTables||tables.some(t=>t.engine!=="InnoDB"))throw new Error("FEDERAL_BACKUP_TABLE_CONTRACT");
  const columns=(await read(columnsSql)).map(parse);
  const indexes=(await read(indexesSql)).map(parse);
  const constraints=(await read(constraintsSql)).map(parse);
  const foreignKeys=(await read(foreignKeysSql)).map(parse);
  const result=[];let totalRows=0;
  for(const table of tables){
    const tableColumns=columns.filter(c=>c.table===table.name).map(normalizedColumn);
    if(!tableColumns.length)throw new Error("FEDERAL_BACKUP_COLUMNS_REQUIRED");
    const values=tableColumns.map(c=>`IF(${identifier(c.name)} IS NULL,'N',CONCAT('V',HEX(CAST(${identifier(c.name)} AS BINARY))))`);
    const remaining=settings.maxManifestRows-totalRows;
    const rows=await read(`SELECT SHA2(CONCAT_WS('|',${values.join(",")}),256) AS value FROM ${identifier(table.name)} LIMIT ${remaining+1}`);
    totalRows+=rows.length;
    if(totalRows>settings.maxManifestRows)throw new Error("FEDERAL_BACKUP_MANIFEST_BUDGET_EXCEEDED");
    const digest=createHash("sha256");
    for(const row of rows.sort()){
      if(!/^[a-f0-9]{64}$/.test(row))throw new Error("FEDERAL_BACKUP_INVALID_DIGEST");
      digest.update(row);
    }
    const counter=tableColumns.some(c=>/\bauto_increment\b/i.test(c.extra))?String(table.counter):null;
    if(counter!==null&&!/^[1-9]\d*$/.test(counter))throw new Error("FEDERAL_BACKUP_INVALID_COUNTER");
    const schema={engine:table.engine,collation:collation(table.collation),columns:tableColumns,
      indexes:indexes.filter(i=>i.table===table.name).map(canonicalKeys),
      constraints:constraints.filter(c=>c.table===table.name).map(canonicalKeys),
      foreignKeys:foreignKeys.filter(f=>f.table===table.name).map(canonicalKeys)};
    result.push({name:table.name,counter,rows:rows.length,digest:digest.digest("hex"),schemaDigest:hash(JSON.stringify(schema)),schema});
  }
  return result;
}
function compare(reference,actual){
  const byName=new Map(actual.map(t=>[t.name,t]));
  const differences=[];
  for(const table of reference){
    const current=byName.get(table.name);
    if(!current){differences.push({table:table.name,fields:["missing"]});continue;}
    const fields=["counter","rows","digest","schemaDigest"].filter(key=>table[key]!==current[key]);
    if(fields.length)differences.push({table:table.name,fields});
    byName.delete(table.name);
  }
  for(const table of byName.keys())differences.push({table,fields:["unexpected"]});
  return {equal:differences.length===0,tables:reference.length,rows:reference.reduce((sum,t)=>sum+t.rows,0),differences};
}
module.exports={manifest,compare,tableSql,identifier};
