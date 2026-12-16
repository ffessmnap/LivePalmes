"use strict";
const assert = require("node:assert/strict");
const { projectClubQualifications } = require("../functions/nap-club-qualifications");

const startDate = "2026-09-01", endDate = "2027-04-18", date = "2026-11-20";
const season = {id: "2026-2027", year: 2027, france: ["J","C","S"].map(id =>
  ({id, enabled: true, startDate, endDate, competitionMode: id === "C" ? "all" : "selected", competitions: [{id:"5000"}]}))};
const row = (id, value, extra = {}) => ({swimmerId: String(id), swimmer: "Athlète " + id,
  firstName:"Privé", birthDate:"2010-03-08", swimmerIdentityKey:"privé", sex:"F", course:"100SF",
  club: "Sport", date, competition:"Clubs", location:"Dijon", timeValue:value, minimum:true, top:false, rank:id, ...extra});
const profile = (id, qualifiers, topLimit = null) => ({id, athletes:qualifiers,
  courses:[{sex:"F",course:"100SF",threshold:5050,topLimit,qualifiers,nearMinimum:[row(999,5100)]}]});
const view = {profiles:[
  profile("J",[row(1,4200), row(1,4300), row(2,4400), row(3,4500), row(4,4600), row(9,4450)]),
  profile("C",[row(5,5200,{minimum:false,top:true}), row(6,4800)],8),
  profile("S",[row(7,4500,{birthDate:"1980-02-02"}),row(8,4501)])
]};
const clubSwimmers = [1,2,3,4,5,6,7,8,90].map(id=>({id,clubId:"22"}));
const args = {clubSwimmers,view,season,clubId:"22",mode:"club"};
const events = [[5000,"Clubs",2],[5001,"Régional",1],[5002,"Départemental",0],[5221,"Meeting national 1",2],
  [5100,"Meeting national portant un nom semblable",2]].map(([id,libelle,niveau])=>({id,libelle,niveau,date,lieu:"Dijon"}));
const clubs = Array.from({length:9},(_,i)=>({id:i+1,comite_club:[1,1,1,1,1,1,11,404,1][i]}));
const participations = [[1,5221],[1,5001],[2,5001],[3,5221],[4,5002],[5,5002],[6,5002],[7,5001],[8,5001],[9,5001]];
function fixture({plan, calendar=events, relays=[], statuses=[]}={}) {
  const statements=[];
  return {statements, async execute({sql},values) {
    statements.push(sql);
    assert.equal((sql.match(/\?/g)||[]).length, values.length);
    if (sql.startsWith("EXPLAIN ")) return [[plan || {type:"range",key:"test",rows:5}]];
    if (sql.includes("FROM competitions c")) return [calendar.map(r=>({...r,typecnc:r.scope_label === "MONDE" ? 1 :
      r.scope_label === "REGIONAUX" ? 2 : 3}))];
    if (sql.includes("FROM compet_type LIMIT")) return [[{id:1,label:"MONDE"},{id:2,label:"REGIONAUX"},{id:3,label:"AUTRE"}]];
    if (sql.includes("FROM nageurs n")) return [clubs.filter(r => values.includes(String(r.id)))];
    if (sql.includes("FROM perfs_relais")) return [relays.filter(r => values.includes(r.compet))];
    if (sql.includes("FROM livepalmes_performance_imports")) return [[{metadata:{currentImportId:"meeting"}}]];
    if (sql.includes("FROM livepalmes_performance_import_rows")) return [statuses.map((r,i) =>
      ({row_number:i+1,expected_row:{table:"status",row:r}}))];
    assert.match(sql,/FROM perfs p FORCE INDEX \(nageur\)/);
    assert.match(sql,/livepalmes_performance_visibility/);
    return [participations.filter(([id,compet])=>values.includes(String(id)) && values.includes(compet))
      .map(([nageur,compet])=>({nageur,compet}))];
  }};
}
(async()=>{
  const db = fixture(), summary = await projectClubQualifications(db,{...args,mode:"summary"});
  assert.deepEqual(summary,{available:true});
  assert.deepEqual(await projectClubQualifications(db,{...args,clubSwimmers:[{id:90,clubId:22}],mode:"course",category:"J",sex:"F",course:"100SF"}),{available:false});
  assert.deepEqual(await projectClubQualifications(db,{...args,season:{...season,id:"2025-2026"}}),{available:false});
  assert.equal(db.statements.length,3);
  const {rows,grid} = await projectClubQualifications(db,args);
  assert.equal(db.statements.length,14);
  assert.equal(grid.length,3);
  assert.equal(rows.length,8);
  assert.equal(rows[0].timeValue,4200);
  const byId = Object.fromEntries(rows.map(r=>[r.swimmerId,r]));
  assert.equal(byId[1].status,"qualified");
  assert.equal(byId[2].status,"minimum");
  assert.equal(byId[2].meeting,"missing");
  assert.equal(byId[3].status,"pending");
  assert.equal(byId[4].local,"unconfirmed");
  assert.equal(byId[5].status,"top");
  assert.equal(byId[5].topLimit,8);
  assert.equal(byId[6].meeting,"notRequired");
  assert.equal(byId[6].status,"qualified");
  assert.equal(byId[7].status,"qualified");
  assert.equal(byId[7].meeting,"exempt");
  assert.equal(byId[7].guest,true);
  assert.equal(byId[8].meeting,"unknown");
  assert.equal(byId[8].status,"pending");
  assert(!JSON.stringify(rows).includes("privé"));
  assert(!Object.keys(rows[0]).some(k=>["birthDate","sourceKey","firstName","profileEligible"].includes(k)));
  const national = await projectClubQualifications(fixture(),{...args,mode:"course",category:"J",sex:"F",course:"100SF"});
  assert.deepEqual(national.rows.map(r=>r.swimmerId),["1","2","3","4","9"]);
  const ambiguous = await projectClubQualifications(fixture({calendar:[...events,{...events[0],id:5010}]}),args);
  assert.deepEqual(ambiguous,{available:false});
  const foreign = [{...events[0],niveau:0,scope_label:"MONDE",id:6000}];
  assert.deepEqual(await projectClubQualifications(fixture({calendar:foreign}),{...args,mode:"summary",
    clubSwimmers:[{id:5,clubId:22}]}),{available:false});
  const relayAndStatus = await projectClubQualifications(fixture({relays:[{compet:5221,nageur1:2,tps4:"13200"}],
    statuses:[{kind:"NAG",swimmerId:"9",status:"DSQ"},{kind:"NAG",swimmerId:"4",status:"FRT"}]}),
    {...args,mode:"course",category:"J",sex:"F",course:"100SF"});
  assert.equal(relayAndStatus.rows.find(r=>r.swimmerId==="2").status,"qualified");
  assert.equal(relayAndStatus.rows.find(r=>r.swimmerId==="9").status,"qualified");
  assert.equal(relayAndStatus.rows.find(r=>r.swimmerId==="4").meeting,"missing");
  const ranked = row(1,5100,{course:"400IS",minimum:false,top:true});
  const rankedView = {profiles:[{id:"J",athletes:[ranked],courses:[
    {sex:"F",course:"400IS",threshold:5050,topLimit:8,qualifiers:[ranked]}]}]};
  const juniorTop = await projectClubQualifications(fixture(),{...args,view:rankedView});
  assert.equal(juniorTop.rows[0].status,"qualified");
  const bothLevels = events.map(e => e.id===5221 ? {...e,scope_label:"REGIONAUX"} : e);
  const coupled = await projectClubQualifications(fixture({calendar:bothLevels}),args);
  assert.equal(coupled.rows.find(r=>r.swimmerId==="3").status,"qualified");
  await assert.rejects(()=>projectClubQualifications(fixture({plan:{type:"ALL",rows:999}}),args),/Plan/);
  await assert.rejects(()=>projectClubQualifications(fixture(),{...args,mode:"course",category:"J",sex:"",course:"100SF"}),/Sélection/);
  console.log("Projection Qualifications France : OK");
})().catch(err=>{console.error(err);process.exitCode=1;});
