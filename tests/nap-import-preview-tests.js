"use strict";
const assert=require("node:assert/strict"),{previewNativeImport}=require("../functions/nap-import-preview");
const {importPreviewResponse}=require("../functions/nap-import-response");
function checkDijon(){
 const {apply,partition,firstCourses}=require("../functions/nap-import-dijon");
 const {membersFor}=require("../functions/nap-public-relay-members");
 const {dijonMembers}=require("../performances/public/winpalme-zip");
 assert.deepEqual([...firstCourses.values()],["50SF","50BI","100BI"]);
 const person=(n,team="HSE",status="NAG")=>({sourceLine:n,swimmerHint:String(n),cells:{20:team},category:"H50+",birthDate:"1977-01-01",kind:"NAG",status,eligible:status==="NAG"});
 const relay=(sourceLine,course,hints)=>({sourceLine,course,memberHints:hints.map(String),kind:"REL",eligible:true,splits:["20.00","40.00","00.00","1:20.00"]});
 const sample=()=>({metadata:{},excluded:[],issues:[{sourceLine:12,code:"unknown-status"}],rows:[
   ...Array.from({length:6},(_,i)=>person(i+1)),...[7,8,9,10].map(i=>person(i,"X40+")),
   {...person(11),entryTime:"59:59.10"},person(12,"HSE","???"),
   relay(13,"6X50SF",[1,2,3,4]),relay(14,"4X100SB",[7,8,9,10])]});
 const a=sample(),b=sample(),extra=[[13,"5","6","1:40.00"]];
 apply(a,{});assert.equal(a.issues.length,1);
 assert.throws(()=>apply(a,{dijonRelays:extra}),/ZIP contrôlé/);
 assert.throws(()=>partition(a,99,extra),/Dijon/);
 partition(a,5148,extra);partition(b,5241,extra);
 assert.deepEqual([a.dijon.individual,a.dijon.clash,b.dijon.individual],[6,1,4]);
 assert.equal(a.rows.at(-1).memberHints.length,6);
 assert.equal(b.rows.at(-1).category,"X180");
 assert.equal(a.issues.length,0);assert(!a.rows.some(r=>r.status==="???"));
 const row={memberIds:[1,2,3,4,5,6],cumulative:["002000","004000","000000","012000","014000","020000"]};
 const legs=membersFor(row,new Map());
 assert.equal(legs.length,6);assert(!legs[2].splitTime&&!legs[3].splitTime&&legs[5].splitTime);
 for(const status of ["DSQ","ABD","FRT"])assert(membersFor({...row,status},new Map()).every(r=>!r.splitTime&&!r.cumulativeTime));
 const names=["A","B","C","D","E","F"];
 const raw=names.map((n,i)=>["NAG",n,"Test","01/01/2000","M","ABC",...Array(16).fill(""),i+1].join(";")).join("\n")+"\nREL;ABC;HSE;6X50SF;;;NAG;;;;;2:00.00;1;2;3;4";
 const lines=["6x50m SF Seniors Hommes","1 Club HSE * ABC 2:00.00",...names.map(n=>n+" Test 00"+(n==="E"?" [20.00] 1:40.00":""))];
 assert.deepEqual(dijonMembers(raw,lines),[[7,"5","6","1:40.00"]]);
 assert.throws(()=>dijonMembers(raw,lines.slice(0,-1)),/Composition/);
}
checkDijon();
const head="REN;05/06/2026;Competition;Ville\nBAS;50;E\nCLU;PAN;Club\n";
const individual=["NAG","TEST","PERSON","01/02/2000","M","PAN","","200SF","1:30.00","HSE","NAG","42.00","00.00","00.00","00.00","1:42.00","","123","1","1","HSE","","912"].join(";");
function fixture({date="2026-06-05",duplicate=false,federalNumber=""}={}){const calls=[];return{calls,pool:{execute:async({sql},values=[])=>{calls.push({sql,values});assert.match(sql,/^SELECT /);if(sql.includes("FROM competitions"))return [[{id:5162,libelle:"Competition",date,lieu:"Ville",bassin:50,chrono:"E"}]];
 if(sql.includes("FROM nageurs"))return [[{id:168,nom:"TEST",prenom:"PERSON",date:"2000-02-01",sexe:"M",club:"106"},...(duplicate?[{id:169,nom:"TEST",prenom:"PERSON",date:"2000-02-01",sexe:"M",club:"106"}]:[])]];
 if(sql.includes("FROM clubs"))return [[{num_club:106,abre_club:"PAN",nom_club:"Club",federal_club:federalNumber}]];
 if(sql.includes("FROM perfs")||sql.includes("FROM livepalmes_performance_imports"))return [[]];throw Error("Unexpected query");}}};}
(async()=>{
 let f=fixture(),result=await previewNativeImport(f.pool,{rawText:head+individual});assert.equal(result.requiresCompetitionChoice,true);assert.equal(importPreviewResponse(result).requiresCompetitionChoice,true);assert.equal(f.calls.length,1);
 f=fixture();result=await previewNativeImport(f.pool,{rawText:head+individual,competitionId:5162,sourceType:"winpalme-zip-preview"});assert.equal(result.canConfirm,false);assert.equal(result.unresolvedClubs.length,1,"ZIP requires a verified federal number or a national choice, never current swimmer club");assert.equal(f.calls.length,7);
 f=fixture();result=await previewNativeImport(f.pool,{rawText:head+individual,competitionId:5162,sourceType:"winpalme-zip-preview",clubBindings:[{code:"PAN",clubId:"106"}]});assert.equal(result.canConfirm,true);assert.equal(result.incoming[0].row.club,"106");
 const numbered=head.replace("CLU;PAN;Club","CLU;PAN;Club;01020304")+individual;
 f=fixture({federalNumber:"01020304"});result=await previewNativeImport(f.pool,{rawText:numbered,competitionId:5162,sourceType:"winpalme-zip-preview"});assert.equal(result.canConfirm,true,"Unique code and exact federal number allow source club matching");assert.equal(f.calls.length,7);
 f=fixture({federalNumber:"01020305"});result=await previewNativeImport(f.pool,{rawText:numbered,competitionId:5162,sourceType:"winpalme-zip-preview"});assert.equal(result.canConfirm,false,"A matching abbreviation must not hide a conflicting federal number");
 f=fixture();result=await previewNativeImport(f.pool,{rawText:head+individual,competitionId:5162});assert.equal(result.canConfirm,true);assert.equal(f.calls.length,5);assert.equal(result.incoming.length,2);const response=importPreviewResponse(result);assert.equal(response.canConfirm,true);assert.equal(response.source,"nap");assert.equal(response.rows[0].sourceLine,4);assert.equal(response.resolved[0].sourceLine,4);assert.equal(JSON.stringify(response).includes("existingRelays"),false);assert.ok(response.diff.summary);assert.equal(result.incoming[0].row.nageur,168,"file hint 912 never overrides exact identity");assert.equal(result.incoming[0].row.tps,"014200");assert.equal(result.incoming[1].row.course,"100SF");assert.equal(result.incoming[1].row.passage,1);assert.match(result.previewFingerprint,/^[a-f0-9]{64}$/);
 f=fixture({duplicate:true});result=await previewNativeImport(f.pool,{rawText:head+individual,competitionId:5162});assert.equal(result.canConfirm,false);assert.equal(result.resolution.unresolved[0].reason,"ambiguous-identity");assert.equal(importPreviewResponse(result).unresolved[0].sourceLine,4);
 f=fixture({date:"2026-06-06"});result=await previewNativeImport(f.pool,{rawText:head+individual,competitionId:5162});assert.equal(result.canConfirm,false);assert.ok(result.issues.some(i=>i.code==="competition-date-mismatch"));
 const blank=individual.split(";");blank[10]="";blank[15]="";
 f=fixture();result=await previewNativeImport(f.pool,{rawText:head+individual+"\n"+blank.join(";"),competitionId:5162,excludedSourceLines:[5]});assert.equal(result.canConfirm,true);assert.equal(result.decoded.excluded.length,1);
 const dq=individual.split(";");dq[10]="DSQ";
 f=fixture();result=await previewNativeImport(f.pool,{rawText:head+dq.join(";"),competitionId:5162});assert.equal(result.canConfirm,true);assert.equal(result.incoming.length,0);assert.equal(result.statusRows.length,1);assert.equal(result.statusRows[0].eligible,false);
 console.log("NAP import preview: bounded grouped reads, explicit competition, exact identities, ambiguity refusal, source status retention and explicit exclusions verified without writes.");
})().catch(e=>{console.error(e);process.exitCode=1;});
