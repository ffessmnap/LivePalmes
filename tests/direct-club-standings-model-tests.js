"use strict";

const assert = require("node:assert/strict");
const {calculate,scoreMasters,CMAS_POINTS} = require("../functions/nap-direct-club-standings-model");

const people = (prefix, count=6) => Array.from({length:count},(_,index) => ({name:prefix+" "+String.fromCharCode(65+index)}));
const member = (team,index=0) => team.members[index];
const team = (id,club,sex,count=6,relayCode="") => {
  const members = people(id,count);
  return {id,club,sex,label:id,members,relays:relayCode ? [{eventCode:relayCode,members}] : []};
};
const event = (id,eventCode,sex,sessionKey="1",expectedSeries=1,schedule=[1],publicResults=true) => ({
  id,eventCode,sex,sessionKey,expectedSeries,heatSchedule:schedule.map(number => ({number})),phase:"series",
  eventLabel:eventCode,publication:{series:true,results:publicResults}
});
const row = (course, club, person, cs, {heat=1,resultStatus="",participationStatus="",year=1987,sex="",hasResult=true}={}) => ({
  key:course.id+"-"+club+"-"+person.name,eventId:course.id,club,lastName:person.name,firstName:"",birthYear:year,sex,
  series:heat,kind:"individual",hasSeries:true,hasResult,participationStatus,result:{cs,status:resultStatus}
});
const relayResult = (course,club,person,options={}) => ({...row(course,club,person,12000,options),kind:"relay",members:[]});

assert.deepEqual(CMAS_POINTS,[50,46,42,39,36,33,30,27,24,22,20,18,16,14,12,10,8,7,6,5,4,3,2,1]);
{
  const panA = team("PAN Hommes A","PAN","H",6,"6x50sf");
  const panB = team("PAN Hommes B","PAN","M",6,"6x50sf");
  const panF = team("PAN Femmes A","PAN","F",4,"6x50sf");
  const abc = team("ABC Hommes","ABC","H",6,"6x50sf");
  const abcF = team("ABC Femmes","ABC","F");
  const clubs = [panA,panB,panF,abc,abcF];
  const male = event("male","50 SF","M");
  const female = event("female","50sf","F");
  const relayM = event("relayM","6x50sf","M");
  const relayF = event("relayF","6x50sf","F");
  const partial = event("partial","100bi","M","2",2);
  const clash = event("clash","50sf","M","4");
  const results = [
    row(male,"PAN_1",member(panA),2350), row(male,"PAN_2",member(panB),2350),
    row(male,"ABC",member(abc),2480),
    row(male,"OUT",{name:"Unrelated Swimmer"},2200,{participationStatus:"HC"}),
    row(female,"PAN",member(panF),2945), row(female,"ABC",member(abcF),null,{resultStatus:"DSQ"}),
    relayResult(relayM,"PAN_1",{name:"PAN"},{}),
    relayResult(relayM,"PAN_2",{name:"PAN"},{resultStatus:"ABD"}),
    relayResult(relayM,"ABC",{name:"ABC"},{resultStatus:"DNS"}),
    relayResult(relayF,"PAN",{name:"PAN"}),
    row(partial,"ABC",member(abc,1),4800),row(clash,"ABC",member(abc,3),2000)
  ];
  const score = calculate({mode:"clubs",teams:clubs,events:[male,female,relayM,relayF,partial,clash],entries:results});
  assert.equal(score.completeEvents,4);
  assert.equal(score.totalEvents,30);
  assert.deepEqual(score.issues,[]);
  assert.deepEqual(score.teams.map(item => [item.id,item.rank,item.points]),[
    [panA.id,1,150],[panB.id,2,50],[abc.id,3,42],[panF.id,1,50],[abcF.id,2,0]
  ]);
  assert.equal(score.teams.find(item=>item.id===abc.id).members[0].results[0].rank,3);
  assert.equal(score.teams.find(item=>item.id===panA.id).relays[0].points,100);
  assert.equal(score.teams.find(item=>item.id===panB.id).relays[0].status,"ABD");
  assert.equal(score.teams.find(item=>item.id===abc.id).relays[0].status,"DNS");
  assert.equal(score.teams.find(item=>item.id===abcF.id).members[0].results[0].status,"DSQ");
  assert.equal(score.teams.find(item=>item.id===panF.id).incomplete,true);
  assert.equal(score.teams.find(item=>item.id===panF.id).relays[0].points,0);
  assert.deepEqual(score.general.map(item=>[item.club,item.rank,item.points]),[["PAN",1,200],["ABC",2,42]]);
}
{
  const twoClubs=[team("ALPHA","AA","F"),team("BETA","BB","F")];
  const splitOne=event("distance-1","800sf","F","1",2,[1]);
  const splitTwo=event("distance-2","800sf","F","3",2,[2]);
  const first=row(splitOne,"AA",member(twoClubs[0]),88000);
  const second=row(splitTwo,"BB",member(twoClubs[1]),88000,{heat:2});
  const args={mode:"clubs",teams:twoClubs,events:[splitOne,splitTwo],entries:[first,second]};
  const complete=calculate(args);
  assert.equal(complete.completeEvents,1);
  assert.deepEqual(complete.general.map(item=>[item.rank,item.points]),[[1,50],[1,50]]);
  assert.ok(complete.general.every(item=>item.men===null));
  assert.equal(calculate({...args,entries:[first]}).completeEvents,0);
  const duplicateHeat={...splitTwo,heatSchedule:[{number:1}]};
  assert.equal(calculate({...args,events:[splitOne,duplicateHeat]}).issues[0].code,"ambiguous-event");
  const noExpected={...splitOne,expectedSeries:undefined};
  const onlyOne=calculate({...args,events:[noExpected],entries:[first]});
  assert.equal(onlyOne.completeEvents,0);
}
{
  const first = team("ONE","ONE","F");
  const second = team("TWO","TWO","F");
  const mixed = event("f50","50sf","F");
  const entries = [row(mixed,"ONE",member(first),2000),row(mixed,"TWO",{name:"Autre"},1800)];
  const score=calculate({mode:"clubs",teams:[first,second],events:[mixed],entries});
  assert.ok(score.issues.some(issue=>issue.code==="unassigned-swimmer"));
  assert.equal(score.completeEvents,0);
  assert.equal(score.teams.find(item=>item.id==="ONE").points,0,"Pas de points sur une course avec affectation indéterminée.");
  const reserve={name:"Jeanne Remplaçante"};
  const reserveRows=[row(mixed,"ONE",reserve,1900)];
  const pending=calculate({mode:"clubs",teams:[{...first,reserve}],events:[mixed],entries:reserveRows});
  assert.equal(pending.completeEvents,0);
  assert.ok(pending.issues.some(issue=>issue.code==="reserve-approval-required"));
  const outside=calculate({mode:"clubs",teams:[{...first,reserve,individuals:[{name:reserve.name,eventCode:"50sf",outside:true}]}],
    events:[mixed],entries:reserveRows});
  assert.equal(outside.completeEvents,1);
  assert.deepEqual(outside.issues,[]);
}
{
  const a=team("PAN Hommes A","PAN","H",6,"6x50sf"), b=team("PAN Hommes B","PAN","H",6,"6x50sf");
  a.relays[0].entryTime="01:55.00";
  b.relays[0].entryTime="02:03.00";
  const race=event("relays-without-suffix","6x50sf","M");
  const fast={...relayResult(race,"PAN",{name:"Relais 1"}),seed:{raw:"01:55.00",cs:11500,status:"known"}};
  const slow={...relayResult(race,"PAN",{name:"Relais 2"}),seed:{raw:"02:03.00",cs:12300,status:"known"},result:{cs:12400,status:""}};
  const args={mode:"clubs",teams:[a,b],events:[race],entries:[fast,slow]};
  const score=calculate(args);
  assert.equal(score.completeEvents,1);
  assert.deepEqual(score.teams.map(item=>[item.id,item.points]),[[a.id,100],[b.id,92]]);
  const indeterminate=calculate({...args,entries:[{...fast,seed:undefined},slow]});
  assert.equal(indeterminate.completeEvents,0);
  assert.ok(indeterminate.issues.some(issue=>issue.code==="unassigned-relay"));
}
{
  assert.equal(scoreMasters("50sf","M",1510,40),1176);
  assert.equal(scoreMasters("50sf","F",1720,40),1176);
  assert.equal(scoreMasters("50bi","F",2130,40),1176);
  assert.equal(scoreMasters("200is","M",7300,40),1176);
  assert.equal(scoreMasters("4x100sb","X",16140,160),2352);
  assert.equal(scoreMasters("50sf","F",1720,29),null);
  assert.equal(scoreMasters("4x100sb","X",16140,500),null);

  function masters(id,club,age) {
    const people = [{name:"Sophie "+id,sex:"F"},{name:"Pierre "+id,sex:"M"},{name:"Léa "+id,sex:"F"},{name:"Yann "+id,sex:"M"}]
      .map(person => ({...person,birthYear:2027 - age}));
    return {id,club,sex:"mixte",label:id,members:people,relays:[{eventCode:"4X100 SB MIXTE",members:[people[1],people[0],people[3],people[2]]}]};
  }
  const masterA=masters("A","AQUA",40), masterB=masters("B","BON",55);
  const female=event("masters-f","50sf","X"), relay=event("masters-r","4x100sb","X","3");
  const rows=[
    row(female,"AQUA",member(masterA),1720,{year:1987,sex:"F"}),
    row(female,"BON",member(masterB),null,{year:1972,sex:"F",resultStatus:"DSQ"}),
    {...relayResult(relay,"AQUA",{name:"A"}),result:{cs:16140,status:""}},
    {...relayResult(relay,"BON",{name:"B"}),result:{cs:16140,status:""}}
  ];
  const score=calculate({mode:"masters",seasonYear:2027,teams:[masterA,masterB],events:[female,relay],entries:rows});
  assert.equal(score.completeEvents,2);
  assert.equal(score.totalEvents,9);
  assert.deepEqual(score.issues,[]);
  assert.deepEqual(score.teams.map(team=>[team.id,team.points,team.rank]),[["A",1176+2352,1],["B",2856,2]]);
  assert.deepEqual(score.teams[0].relays[0].members,masterA.relays[0].members.map(person=>person.name));
  assert.equal(score.teams[0].members[0].birthYear,undefined);
  assert.equal(score.teams[0].members[0].sex,undefined);
  const noPoints = calculate({mode:"masters",seasonYear:2027,teams:[masterA,masterB],events:[],entries:[]});
  assert.deepEqual(noPoints.teams.map(team=>[team.id,team.rank]),[["B",1],["A",2]]);
}
console.log("Direct clubs : barème CMAS, HC et statuts, épreuves complètes, équipes, relais et cotation Masters.");
