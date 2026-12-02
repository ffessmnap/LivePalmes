"use strict";
const assert=require("node:assert/strict");
const {randomUUID}=require("node:crypto");
const {createService}=require("./direct-test-clock").serviceModule;
const {attachLinks,readPublic}=require("./direct-test-clock").publicModule;

async function verify({pool,wrapped,id,actor,failJournal}){
  const source=id+1,raceSource=id+2;
  const service=createService({getPool:()=>wrapped,environment:"test",authorize:async()=>({...actor,national:true}),matchRegion:()=>false});
  const call=(action,competitionId,data={})=>service({data:{action,competitionId,...data}});
  const input={targetCompetitionId:id,operationKey:randomUUID()};
  const canonical=(await call("detail",id)).competition;
  await pool.execute("INSERT INTO competitions (id,date,enddate) VALUES (?,?,?),(?,?,?)",[source,canonical.date,canonical.date,raceSource,canonical.date,canonical.date]);
  failJournal(1);
  await assert.rejects(call("attach",source,input),/Interruption/);
  failJournal(0);
  assert.equal((await call("detail",source)).linkedCompetitionId,undefined,"Le journal et le rattachement sont atomiques");
  assert.equal((await call("attach",source,input)).linkedCompetitionId,id);
  assert.equal((await call("attach",source,input)).linkedCompetitionId,id);
  const detail=await call("detail",source);
  assert.equal(detail.linkedCompetitionId,id);
  assert.equal(detail.config,null);
  assert.deepEqual(await readPublic(wrapped,"test",{id:source}),await readPublic(wrapped,"test",{id}));
  const links=await attachLinks(pool,"test",[canonical,detail.competition]);
  assert.equal(links[0].direct.url,links[1].direct.url);
  const sqlProbe={execute:async(options,values)=>{
    const [plan]=await pool.execute({...options,sql:"EXPLAIN "+options.sql},values);
    for(const table of ["d","t","c"])assert.equal(plan.find(row=>row.table===table)?.key,"PRIMARY",`Lecture indexée ${table}`);
    return pool.execute(options,values);
  }};
  await attachLinks(sqlProbe,"test",[canonical,detail.competition]);
  const race=await Promise.allSettled([
    call("attach",raceSource,{...input,operationKey:randomUUID()}),
    call("settings",raceSource,{consoles:[],operationKey:randomUUID()})
  ]);
  assert.equal(race.filter(result=>result.status==="fulfilled").length,1,"Une seule activation ou un seul rattachement peut occuper la fiche");
  const [[resolved]]=await pool.execute("SELECT state FROM livepalmes_direct_competitions WHERE environment=? AND competition_id=?",["test",raceSource]);
  assert.equal(resolved.state,race[0].status==="fulfilled"?"attached":"active");
  const detach={...input,attachmentKey:detail.attachmentKey,operationKey:randomUUID()};
  assert.equal((await call("detach",source,detach)).linkedCompetitionId,null);
  assert.equal((await call("detach",source,detach)).linkedCompetitionId,null);
  assert.deepEqual(await attachLinks(pool,"test",[detail.competition]),[detail.competition]);
}

module.exports={verify};
