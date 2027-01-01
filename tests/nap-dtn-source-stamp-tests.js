"use strict";
const assert=require("node:assert/strict"),{TABLES,SEASON_DIGEST_SQL,sourceStamp}=require("../functions/nap-dtn-source-stamp");
function fixture(extra={}) {
  const state={released:0,queries:[]};
  const connection={release:()=>state.released++,execute:async({sql},values)=>{
    state.queries.push(sql);
    if(sql.startsWith("SELECT VERSION")) return [[{version:extra.version||"5.7.44",os:extra.os||"Linux"}]];
    if(sql.startsWith("SET SESSION")) return [{}];
    if(sql.includes("TABLE_NAME='livepalmes_performance_visibility'")) return [[{ENGINE:extra.visibilityEngine||"InnoDB"}]];
    if(sql===`EXPLAIN ${SEASON_DIGEST_SQL}`)return [[{table:"<derived2>",type:"ALL"},{table:"c",type:extra.unindexed?"ALL":"range",key:extra.unindexed?null:"livepalmes_date_id"},{table:"p",type:"ref",key:"livepalmes_compet_id"}]];
    if(sql===SEASON_DIGEST_SQL){assert.deepEqual(values,extra.bounds||["2026-09-01","2027-08-31"]);return [[{rows_count:extra.count??25,fingerprint:extra.digest||"a".repeat(64)}]];}
    if(sql.includes("FROM livepalmes_performance_visibility")) return [extra.visibility ? [{performance_id:973,version:extra.visibility,changed_at:"2026-10-09 13:00:00.000001",age_seconds:extra.visibilityAge??5}] : []];
    return [TABLES.map(TABLE_NAME=>({TABLE_NAME,ENGINE:extra.engine||"MyISAM",changed_at:extra.changed??100,server_now:105}))];
  }};
  return {state,pool:{getConnection:async()=>connection}};
}
(async()=>{
  const f=fixture(),a=await sourceStamp(f.pool,{settled:true});assert.match(a.fingerprint,/^[a-f0-9]{64}$/);assert.equal(a.latestChange,100);assert.equal(f.state.released,1);assert.equal(f.state.queries.length,3);
  assert.notEqual(a.fingerprint,(await sourceStamp(fixture({visibility:1}).pool)).fingerprint);
  assert.notEqual((await sourceStamp(fixture({visibility:1}).pool)).fingerprint,(await sourceStamp(fixture({visibility:2}).pool)).fingerprint);
  await assert.rejects(()=>sourceStamp(fixture({visibility:1,visibilityAge:0}).pool,{settled:true}),/quelques secondes/);
  assert.notEqual(a.fingerprint,(await sourceStamp(fixture({changed:101}).pool)).fingerprint);
  for(const extra of [{os:"Win64"},{version:"10.6.0-MariaDB"},{engine:"InnoDB"},{changed:null}]) {
    const invalid=fixture(extra);if(extra.changed===null) extra.changed=0;
    await assert.rejects(()=>sourceStamp(fixture(extra).pool),/Suivi/);
    assert.equal(invalid.state.queries.length,0);
  }
  await assert.rejects(()=>sourceStamp(fixture({changed:105}).pool,{settled:true}),/quelques secondes/);
  const modern=fixture({version:"8.0.42"});await sourceStamp(modern.pool);assert.equal(modern.state.queries[1],"SET SESSION information_schema_stats_expiry=0");assert.equal(modern.state.queries.length,4);
  const federal=fixture({version:"9.7.4"});await sourceStamp(federal.pool);assert.equal(federal.state.queries[1],"SET SESSION information_schema_stats_expiry=0");assert.equal(federal.state.queries.length,4);
  const modernOptions={version:"9.7.4",engine:"InnoDB"};
  const content=await sourceStamp(fixture(modernOptions).pool,{years:[2027]});assert.equal(content.transactional,true);assert.match(content.fingerprint,/^[a-f0-9]{64}$/);
  assert.notEqual(content.fingerprint,(await sourceStamp(fixture({...modernOptions,digest:"b".repeat(64)}).pool,{years:[2027]})).fingerprint);
  assert.notEqual(content.fingerprint,(await sourceStamp(fixture({...modernOptions,count:26}).pool,{years:[2027]})).fingerprint);
  assert.notEqual(content.fingerprint,(await sourceStamp(fixture({...modernOptions,bounds:["2026-09-01","2028-08-31"]}).pool,{years:[2027,2028]})).fingerprint);
  await assert.rejects(()=>sourceStamp(fixture({...modernOptions,unindexed:true}).pool,{years:[2027]}),/Plan/);
  await assert.rejects(()=>sourceStamp(fixture({...modernOptions,count:200001}).pool,{years:[2027]}),/hors limites/);
  await assert.rejects(()=>sourceStamp(fixture(modernOptions).pool,{years:[2027,2029]}),/Saisons/);
  console.log("DTN source tracking: fixed metadata, platform/engine guards, settled timestamp precision, change detection and MySQL 8 session cache verified.");
})().catch(e=>{console.error(e);process.exitCode=1;});
