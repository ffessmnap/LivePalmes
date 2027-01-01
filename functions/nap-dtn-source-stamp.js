"use strict";
const {createHash}=require("node:crypto");
const {visibilityStamp}=require("./nap-performance-visibility");
const TABLES=["clubs","competitions","nageurs","perfs"];
const MAX_SOURCE_ROWS=200000;
// Match the native DTN page projection. A primary-key-bearing 256-bit digest
// per row, combined with the exact count, is independent of row execution order.
// Limit the source window to the active season and, when present, its draft.
const SEASON_DIGEST_SQL=`SELECT COUNT(*) AS rows_count,HEX(BIT_XOR(row_digest)) AS fingerprint FROM (SELECT UNHEX(SHA2(JSON_ARRAY(p.id,p.course,p.cat,p.tps,p.passage,p.relais,c.id,c.libelle,c.lieu,c.date,c.bassin,c.chrono,c.ld,n.id,n.nom,n.prenom,n.date,n.sexe,n.club,COALESCE(cp.num_club,cn.num_club),COALESCE(cp.abre_club,cn.abre_club),COALESCE(cp.nom_club,cn.nom_club),COALESCE(cp.comite_club,cn.comite_club)),256)) AS row_digest FROM competitions c FORCE INDEX (livepalmes_date_id) STRAIGHT_JOIN perfs p FORCE INDEX (livepalmes_compet_id) ON p.compet=c.id LEFT JOIN nageurs n ON n.id=p.nageur LEFT JOIN clubs cp ON cp.num_club=p.club AND CAST(cp.num_club AS CHAR)=p.club LEFT JOIN clubs cn ON cn.num_club=n.club AND CAST(cn.num_club AS CHAR)=n.club LEFT JOIN livepalmes_performance_visibility lpv FORCE INDEX (PRIMARY) ON lpv.performance_id=p.id AND lpv.hidden=1 WHERE c.date>=? AND c.date<=? AND lpv.performance_id IS NULL LIMIT ${MAX_SOURCE_ROWS+1}) AS season_rows`;
function digestPlanIndexed(plan) {
  if(!Array.isArray(plan)||!plan.length)return false;
  // The only permitted unindexed result is the explicitly capped derived table.
  return plan.every(r=>/^<derived\d+>$/.test(String(r.table)) || r.table==null&&/^(?:Impossible WHERE|No tables used|no matching row in const table)/i.test(String(r.Extra||"")) || ["const","system"].includes(r.type) || r.type!=="ALL"&&Boolean(r.key));
}
async function transactionalStamp(execute,years) {
  if(!Array.isArray(years)||years.length<1||years.length>2||years.some(y=>!Number.isInteger(y)||y<2001||y>2100)||years.length===2&&years[1]!==years[0]+1)throw new TypeError("Saisons de suivi DTN invalides.");
  const [visibility]=await execute("SELECT ENGINE FROM information_schema.TABLES WHERE TABLE_SCHEMA=DATABASE() AND TABLE_NAME='livepalmes_performance_visibility'");
  if(visibility?.ENGINE!=="InnoDB")throw new TypeError("Suivi du masquage NAP indisponible.");
  const values=[`${years[0]-1}-09-01`,`${years.at(-1)}-08-31`];
  if(!digestPlanIndexed(await execute(`EXPLAIN ${SEASON_DIGEST_SQL}`,values)))throw new TypeError("Plan de suivi des modifications DTN a verifier.");
  const [row]=await execute(SEASON_DIGEST_SQL,values),count=Number(row?.rows_count);
  if(!Number.isSafeInteger(count)||count<0||count>MAX_SOURCE_ROWS||!/^[a-f0-9]{64}$/i.test(row?.fingerprint||""))throw new TypeError("Suivi des modifications DTN hors limites ou indisponible.");
  return {fingerprint:createHash("sha256").update(JSON.stringify({version:"innodb-season-v1",years,count,digest:row.fingerprint.toLowerCase()})).digest("hex"),transactional:true};
}
// Fixed budget: two metadata reads plus one indexed visibility revision row,
// and one session-only cache setting on MySQL 8.
// MyISAM timestamps are usable only on a supported server with settled writes.
async function sourceStamp(pool,{settled=false,years}={}) {
  const connection=await pool.getConnection();
  const execute=async(sql,values=[])=>(await connection.execute({sql,timeout:10000},values))[0];
  try {
    const [server]=await execute("SELECT VERSION() AS version,@@version_compile_os AS os");
    if(!server || !/^Linux/i.test(server.os||"") || !/^[589]\./.test(server.version||"") || /MariaDB/i.test(server.version)) throw new TypeError("Suivi des modifications NAP a verifier avant calcul DTN.");
    if(/^[89]\./.test(server.version)) await execute("SET SESSION information_schema_stats_expiry=0");
    const rows=(await execute("SELECT TABLE_NAME,ENGINE,UNIX_TIMESTAMP(UPDATE_TIME) AS changed_at,UNIX_TIMESTAMP() AS server_now FROM information_schema.TABLES WHERE TABLE_SCHEMA=DATABASE() AND TABLE_NAME IN ('clubs','competitions','nageurs','perfs') ORDER BY TABLE_NAME LIMIT 5"));
    if(rows.length===4&&rows.every((r,i)=>r.TABLE_NAME===TABLES[i]&&r.ENGINE==="InnoDB")&&/^[89]\./.test(server.version))return await transactionalStamp(execute,years);
    if(rows.length!==4 || rows.some((r,i)=>r.TABLE_NAME!==TABLES[i] || r.ENGINE!=="MyISAM" || !Number.isSafeInteger(Number(r.changed_at)) || Number(r.changed_at)<=0 || !Number.isSafeInteger(Number(r.server_now)))) throw new TypeError("Suivi des modifications NAP indisponible.");
    if(settled && rows.some(r=>Number(r.server_now)-Number(r.changed_at)<2)) throw new TypeError("NAP vient d'etre modifiee. Reessayez le calcul dans quelques secondes.");
    const visibility=await visibilityStamp(connection,{settled});
    const fingerprint=createHash("sha256").update(JSON.stringify({native:rows.map(r=>[r.TABLE_NAME,Number(r.changed_at)]),visibility})).digest("hex");
    return {fingerprint,latestChange:Math.max(...rows.map(r=>Number(r.changed_at)))};
  }finally {connection.release();}
}
module.exports={TABLES,SEASON_DIGEST_SQL,sourceStamp};
