"use strict";
const assert=require("node:assert/strict"),engine=require("../functions/dtn-season-engine"),repo=require("../functions/nap-dtn-season-repository"),seed=require("../functions/config/dtn-season-2025-2026.json");
const {createNativeDtnSeasonService}=require("../functions/nap-dtn-season-service");
function fixture(transactional=false) {
  const s={catalog:{revision:0,current:seed.id,previous:"",draft:""},seasons:new Map([[seed.id,structuredClone(seed)]]),views:new Map(),jobs:new Map(),queries:[],poolCalls:0,calculations:0,commits:0,rollbacks:0,manager:true,denied:false,version:"native-version",busy:false,failDevice:null,sourceChange:false,configChange:false,metadataPools:[],lockKeys:[]};
  let snapshot;
  const executor={execute:async({sql},values=[])=>{
    s.queries.push(sql);
    if(sql.includes("GET_LOCK")) {s.lockKeys.push(values[0]);return [[{acquired:s.busy?0:1}]];}
    if(sql.includes("RELEASE_LOCK")) {assert.equal(values[0],s.lockKeys.at(-1));return [[{}]];}
    if(sql.startsWith("SELECT") && sql.includes("FROM livepalmes_dtn_catalogue")) return [[{revision:s.catalog.revision,saison_active:s.catalog.current,saison_precedente:s.catalog.previous,saison_brouillon:s.catalog.draft}]];
    if(sql.startsWith("SELECT") && sql.includes("FROM livepalmes_dtn_saisons")) return [[...s.seasons.values()].filter(v=>values.includes(v.id)).map(v=>({id:v.id,revision:v.revision,configuration:JSON.stringify(v)}))];
    if(sql.startsWith("SELECT") && sql.includes("FROM livepalmes_dtn_resultats")) return [[...s.views.values()].filter(v=>values.includes(v.id)&&(!sql.includes("AND dispositif=?")||v.device===values.at(-1))).map(v=>({saison:v.id,dispositif:v.device,revision:v.value.revision,empreinte:v.value.fingerprint,contenu:JSON.stringify(v.value)}))];
    if(sql.startsWith("SELECT") && sql.includes("FROM livepalmes_dtn_calculs")) return [[...s.jobs.values()].filter(v=>values.includes(v.saison)).map(v=>({statut:v.statut,erreur:v.erreur,age_seconds:10}))];
    if(sql.startsWith("SELECT") && sql.includes("FROM competitions")) return [s.sourceRows || [{id:1,libelle:"Native",date:"2026-01-01"}]];
    if(sql.startsWith("INSERT INTO livepalmes_dtn_saisons")) {if(s.seasons.has(values[0])) throw new Error("duplicate");s.seasons.set(values[0],JSON.parse(values[2]));return [{affectedRows:1}];}
    if(sql.startsWith("UPDATE livepalmes_dtn_saisons")) {s.seasons.set(values[2],JSON.parse(values[1]));return [{affectedRows:1}];}
    if(sql.startsWith("UPDATE livepalmes_dtn_catalogue")) {s.catalog={revision:values[0],current:values[1],previous:values[2],draft:values[3]};return [{affectedRows:1}];}
    if(sql.startsWith("INSERT INTO livepalmes_dtn_calculs")) {s.jobs.set(values[0],{saison:values[0],operation:values[1],statut:"running",erreur:""});return [{affectedRows:1}];}
    if(sql.startsWith("INSERT INTO livepalmes_dtn_resultats")) {if(s.failDevice===values[1]) throw new Error("Interrupted");s.views.set(`${values[0]}|${values[1]}`,{id:values[0],device:values[1],value:JSON.parse(values[4])});return [{affectedRows:1}];}
    if(sql.startsWith("UPDATE livepalmes_dtn_calculs")) {const failed=sql.includes("'failed'"),j=s.jobs.get(values[failed?1:0]);assert.equal(j.operation,values[failed?2:1]);j.statut=failed?"failed":"completed";j.erreur=failed?values[0]:"";return [{affectedRows:1}];}
    throw new Error(`Unexpected SQL ${sql}`);
  },beginTransaction:async()=>{snapshot=structuredClone({catalog:s.catalog,seasons:s.seasons,views:s.views,jobs:s.jobs});},commit:async()=>s.commits++,rollback:async()=>{s.rollbacks++;Object.assign(s,snapshot);},release:()=>{}};
  s.snapshotQueries=[];s.snapshotCommits=0;s.snapshotRollbacks=0;s.snapshotActive=false;s.acquired=0;
  const reader={execute:async()=>{throw new Error("Unexpected reader statement");},query:async(sql)=>{s.snapshotQueries.push(sql);if(sql.startsWith("START TRANSACTION"))s.snapshotActive=true;},commit:async()=>{s.snapshotCommits++;s.snapshotActive=false;},rollback:async()=>{s.snapshotRollbacks++;s.snapshotActive=false;},release:()=>assert.equal(s.snapshotActive,false)};
  executor.query=async(sql)=>{s.queries.push(sql);assert.equal(sql,"SET TRANSACTION ISOLATION LEVEL READ COMMITTED");};
  const pool={execute:executor.execute,getConnection:async()=>transactional&&s.acquired++>0?reader:executor};
  const service=createNativeDtnSeasonService({getPool:()=>{s.poolCalls++;return pool;},authorize:async()=>{if(s.denied) throw new Error("Denied");},canManage:()=>s.manager,fail:(message,code)=>{throw Object.assign(new Error(message),{code});},stamp:async(metadataPool)=>{s.metadataPools.push(metadataPool===pool?"shared":"held");return {fingerprint:s.version,transactional};},calculate:async(_pool,season)=>{
    if(transactional){assert.notEqual(_pool,pool);assert.equal(s.snapshotActive,true);}
    s.calculations++;if(s.sourceChange) s.version="changed";if(s.configChange) s.seasons.get(season.id).revision++;
    const normalized=engine.validateSeason(season);
    return {generatedAt:s.generatedAt||"2026-10-07T15:00:00.000Z",excludedRows:0,views:Object.fromEntries(engine.DEVICES.map(d=>[d,{source:"nap",revision:normalized.revision,profiles:engine.finish(engine.createAccumulator(normalized,d),normalized,d)}]))};
  }});
  const request=data=>({auth:{uid:"authorized"},data:{id:seed.id,device:"france",...data}});
  return {s,service,request};
}
(async()=>{
  const f=fixture();f.s.denied=true;await assert.rejects(()=>f.service.list(f.request({})),/Denied/);assert.equal(f.s.poolCalls,0);assert.equal(f.s.queries.length,0);f.s.denied=false;
  assert.equal((await f.service.list(f.request({}))).source,"nap");
  const empty=await f.service.overview(f.request({}));assert.equal(empty.hit,false);assert.equal(f.s.calculations,0);assert.ok(f.s.queries.every(q=>q.startsWith("SELECT")));
  const result=await f.service.overview(f.request({rebuild:true}));assert.equal(result.hit,true);assert.equal(result.source,"nap");assert.equal(f.s.views.size,3);assert.equal(f.s.calculations,1);
  const beforeOpening=f.s.queries.length;
  const opening=await f.service.list(f.request({initialDevice:"listing",rebuild:true}));
  assert.equal(opening.initialOverview.id,seed.id);assert.equal(opening.initialOverview.device,"listing");
  assert.deepEqual(opening.initialOverview.view.profiles,f.s.views.get(`${seed.id}|listing`).value.profiles);
  assert.equal(f.s.queries.length-beforeOpening,3,"Opening shares its catalog/settings and reads one result");
  assert.match(f.s.queries.at(-1),/AND dispositif=\? LIMIT 1$/);
  assert.equal(f.s.calculations,1,"Catalog opening never forwards rebuild even if requested");
  await assert.rejects(()=>f.service.list(f.request({initialDevice:"unknown"})),/Dispositif invalide/);
  const noResult=fixture();assert.equal((await noResult.service.list(noResult.request({initialDevice:"edf"}))).initialOverview.view.hit,false);
  assert.equal(noResult.s.queries.length,4,"Missing results add only the existing calculation-status read");assert.equal(noResult.s.calculations,0);
  assert.equal(f.s.lockKeys[0],"livepalmes_dtn_calc","All seasons share one calculation lock to leave the source-reading pool connection available");assert.deepEqual(f.s.metadataPools.slice(-3),["held","held","held"],"Metadata checks during a calculation reuse its held connection");
  const concurrent=fixture();concurrent.s.busy=true;assert.equal((await concurrent.service.overview(concurrent.request({rebuild:true}))).pending,true);assert.equal(concurrent.s.calculations,0);assert.equal(concurrent.s.jobs.size,0);
  assert.equal((await f.service.overview(f.request({}))).hit,true);assert.equal(f.s.calculations,1);
  const storedBefore=structuredClone(f.s.views);
  const checksBefore=f.s.metadataPools.length,queriesBefore=f.s.queries.length;
  f.s.version="changed-clubs-competitions-swimmers-or-performances";
  for(const device of engine.DEVICES) {
    const kept=await f.service.overview(f.request({device}));
    assert.equal(kept.hit,true);assert.equal(kept.generatedAt,result.generatedAt);
    assert.deepEqual(kept.profiles,storedBefore.get(`${seed.id}|${device}`).value.profiles);
  }
  assert.equal(f.s.calculations,1,"consulting after a source change must not recalculate");
  assert.equal(f.s.metadataPools.length,checksBefore,"consultation must not read source stamps");
  assert.equal(f.s.queries.length-queriesBefore,9,"three bounded SELECTs per consultation");
  assert.deepEqual(f.s.views,storedBefore);
  f.s.jobs.set(seed.id,{saison:seed.id,statut:"failed",erreur:"Interrupted"});
  assert.equal((await f.service.overview(f.request({}))).hit,true,"a failed job must not hide the previous result");
  f.s.seasons.get(seed.id).revision++;
  const incompatible=await f.service.overview(f.request({}));
  assert.equal(incompatible.hit,false);assert.deepEqual(incompatible.profiles,[]);
  assert.equal(f.s.calculations,1,"changed settings require an explicit calculation");
  f.s.seasons.get(seed.id).revision--;
  const recovery=fixture();
  const oldResult=await recovery.service.overview(recovery.request({rebuild:true}));
  const savedViews=structuredClone(recovery.s.views);
  recovery.s.generatedAt="2026-10-19T12:00:00.000Z";recovery.s.failDevice="listing";
  await assert.rejects(()=>recovery.service.overview(recovery.request({rebuild:true})),/Interrupted/);
  assert.deepEqual(recovery.s.views,savedViews,"a failed replacement must preserve all three previous views");
  const keptAfterFailure=await recovery.service.overview(recovery.request({}));
  assert.equal(keptAfterFailure.hit,true);assert.equal(keptAfterFailure.generatedAt,oldResult.generatedAt);
  recovery.s.failDevice=null;
  const replaced=await recovery.service.overview(recovery.request({rebuild:true}));
  assert.equal(replaced.generatedAt,recovery.s.generatedAt);
  for(const device of engine.DEVICES) assert.equal((await recovery.service.overview(recovery.request({device}))).generatedAt,replaced.generatedAt);
  const source=(await f.service.sources(f.request({})));assert.deepEqual(source.sources,[{id:"1",name:"Native",date:"2026-01-01"}]);assert.equal(source.cursor,"");
  f.s.sourceRows=Array.from({length:51},(_,i)=>({id:i+1,libelle:`Competition ${i+1}`,date:"2026-01-01"}));
  const page=await f.service.sources(f.request({}));assert.equal(page.sources.length,50);assert.deepEqual(JSON.parse(page.cursor),{date:"2026-01-01",id:50});
  f.s.sourceRows=[{id:4980,libelle:"Native final",date:"2026-05-22"}];
  const last=await f.service.sources(f.request({cursor:page.cursor}));assert.equal(last.sources.length,1);assert.equal(last.cursor,"");assert.deepEqual(last.sources[0].aliases,["e40fe3129ffd5d76286774193a2855ed"]);
  await assert.rejects(()=>f.service.sources(f.request({cursor:'{"date":"2026-01-01","id":"1 OR 1=1"}'})),/Pagination/);
  f.s.manager=false;await assert.rejects(()=>f.service.sources(f.request({})),/Droit/);await assert.rejects(()=>f.service.update(f.request({action:"create"})),/Droit/);
  for(const flag of ["sourceChange","configChange","failDevice"]) {
    const interrupted=fixture();interrupted.s[flag]=flag==="failDevice"?"listing":true;
    await assert.rejects(()=>interrupted.service.overview(interrupted.request({rebuild:true})),/change|Interrupted/);
    assert.equal(interrupted.s.views.size,0);assert.equal(interrupted.s.jobs.get(seed.id).statut,"failed");
    if(flag!=="sourceChange") assert.equal(interrupted.s.rollbacks,1);
  }
  const locked=fixture();locked.s.busy=true;assert.equal((await locked.service.overview(locked.request({rebuild:true}))).pending,true);assert.equal(locked.s.calculations,0);
  const settings=fixture();await assert.rejects(()=>settings.service.update(settings.request({action:"create",id:"2026-2027",catalogRevision:9})),/saisons ont change/);
  const created=await settings.service.update(settings.request({action:"create",id:"2026-2027",catalogRevision:0,duplicate:false}));assert.equal(created.catalog.draft,"2026-2027");assert.ok(engine.DEVICES.every(d=>created.season[d].every(p=>!p.enabled)));
  await assert.rejects(()=>settings.service.update(settings.request({action:"save",id:"2026-2027",catalogRevision:1,revision:99,season:created.season})),/configuration a change/);
  await assert.rejects(()=>settings.service.update(settings.request({action:"activate",id:"2026-2027",catalogRevision:1,revision:1,confirmed:false})),/Confirmez/);
  const historical=fixture(),next=repo.nextDraft(seed);historical.s.catalog={revision:1,current:next.id,previous:seed.id,draft:""};historical.s.seasons.set(next.id,next);
  for(const d of engine.DEVICES) historical.s.views.set(`${seed.id}|${d}`,{id:seed.id,device:d,value:{source:"nap",revision:seed.revision,sourceVersion:"old-source",fingerprint:repo.fingerprint(seed,"old-source"),profiles:[]}});
  assert.equal((await historical.service.overview(historical.request({}))).frozen,true);assert.equal(historical.s.calculations,0);
  const oldOpening=await historical.service.list(historical.request({initialSeasonId:seed.id,initialDevice:"listing"}));
  assert.equal(oldOpening.initialOverview.id,seed.id);assert.equal(oldOpening.initialOverview.view.frozen,true);
  await assert.rejects(()=>historical.service.list(historical.request({initialSeasonId:"2000-2001",initialDevice:"france"})),/Saison non accessible/);
  await assert.rejects(()=>historical.service.overview(historical.request({rebuild:true})),/consultation seule/);
  const modern=fixture(true);assert.equal((await modern.service.overview(modern.request({rebuild:true}))).hit,true);assert.equal(modern.s.snapshotCommits,1);assert.deepEqual(modern.s.snapshotQueries,["SET TRANSACTION ISOLATION LEVEL REPEATABLE READ","START TRANSACTION WITH CONSISTENT SNAPSHOT, READ ONLY"]);assert.ok(modern.s.queries.includes("SET TRANSACTION ISOLATION LEVEL READ COMMITTED"));
  const changed=fixture(true);changed.s.sourceChange=true;await assert.rejects(()=>changed.service.overview(changed.request({rebuild:true})),/NAP a change/);assert.equal(changed.s.views.size,0);
  console.log("Native DTN service: auth before pool, no silent rebuild, all-three atomic views, source/settings conflicts, rollback, existing rights, draft and frozen history verified offline.");
})().catch(e=>{console.error(e);process.exitCode=1;});
