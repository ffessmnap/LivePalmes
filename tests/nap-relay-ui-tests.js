"use strict";
const assert=require("node:assert/strict"),fs=require("./helpers/source-files"),vm=require("node:vm");
const source=fs.readFileSync(require.resolve("../assets/livepalmes-admin-portal.js"),"utf8");
// Compare the two real composition validators with the same four synthetic swimmers.
const event = {code:"4X100SF",relayLegs:4};
const date = "2026-12-12";
const seasonYear = require("../functions/backend/server-import-service/import-season-year").createImportService_importSeasonYear().importSeasonYear;
const server = require("../functions/backend/server-entry-model-service/assert-engagement-relay-members").createEntryModelService_assertEngagementRelayMembers({
  cleanText:String, normalizeCategoryCode:String, importSeasonYear:seasonYear, birthYear:value=>Number(value.slice(0,4)),
  ageCategoryFromDates:()=>"M40", HttpsError:class extends Error {constructor(code,message){super(message);this.code=code;}}
});
const uiSource = require("node:fs").readFileSync(require.resolve("../assets/portal/club-entry-views.js"),"utf8");
const checkUI = uiSource.slice(uiSource.indexOf("    function engagementRelayMemberAge("),uiSource.indexOf("    function updateEngagementClubRelaysSummary("));
for (const [category,sum,expected] of [
  ["R140",139,"minimum 140"],["R140",140,""],["R140",179,""],["R140",180,"Choisissez R180"],
  ["R180",179,"minimum 180"],["R180",180,""],["R180",219,""],["R180",220,"Choisissez R220"],
  ["R220",219,"minimum 220"],["R220",220,""],["R220",259,""],["R220",260,"Choisissez R260"],
  ["R140",265,"Choisissez R260"],["R260",259,"minimum 260"],["R260",260,""],["R260",301,""]
]) {
  const age=Math.floor(sum/4);
  const people=Array.from({length:4},(_,i)=>({swimmerIndexId:String(i+1),sex:i%2?"F":"M",
    birthDate:`${2027-(i===3?sum-3*age:age)}-06-01`}));
  const row={category,genderMode:"mixed",eventCode:event.code,manualEntryTime:"4:00.00",memberIds:people.map(p=>p.swimmerIndexId)};
  const scope={portalState:{selectedEngagementCompetition:{date}},portalActions:{engagementCompetitionType:()=>"pool",
    engagementSeasonEndYearFromDate:seasonYear,engagementSwimmerCategory:()=>"M40"},engagementClubRelayEvents:()=>[event],
    engagementClubRelaySwimmerOptions:()=>people,engagementRelayLegCount:()=>4};
  vm.runInNewContext(checkUI,scope);
  const issues=scope.engagementClubRelayValidationIssues([row]);
  const validate=()=>server.assertEngagementRelayMembers(row,event,new Map(people.map(p=>[p.swimmerIndexId,p])),{date});
  if(expected){
    assert.equal(issues.length,1);assert.ok(issues[0].includes(expected));
    assert.throws(validate,error=>error.code==="failed-precondition" && error.message.includes(expected));
  } else {
    assert.equal(issues.length,0);assert.equal(validate().length,4);
  }
}
const draftContext={};vm.createContext(draftContext);
vm.runInContext(source.slice(source.indexOf("  function engagementClubPersistedRelayDraft("),source.indexOf("  function renderEngagementClubRelays(")),draftContext);
assert.equal(draftContext.engagementClubPersistedRelayDraft({category:"S",entryTime:"03:20.00",entryTimeValue:20000},true).manualEntryTime,"03:20.00");
assert.equal(draftContext.engagementClubPersistedRelayDraft({category:"NAP-26",entryTime:"00:03.15",nativeTime:"000315",entryTimeValue:315},true).manualEntryTime,"");
assert.equal(draftContext.engagementClubPersistedRelayDraft({category:"S",manualEntryTime:"03:15.00",entryTime:"03:20.00"}).manualEntryTime,"03:15.00");
const start=source.indexOf("  async function saveEngagementClubRelays("),end=source.indexOf("  async function downloadEngagementClubSummaryPdf",start);
let fail=true,calls=[];
const relay={relayId:"new-client-id",eventCode:"4X100BI",category:"S",genderMode:"mixed",manualEntryTime:"3:15.00",memberIds:[]};
const context={selectedEngagementCompetitionId:"legacy-nap-5162",selectedEngagementCompetition:{napSource:true},engagementClubNativeRelayRetry:null,engagementClubNativeOfficialRetry:null,engagementClubNativeSelectionRetry:null,engagementClubNativeIndividualRetry:null,engagementClubLastPersistedEntry:{napFingerprint:"a".repeat(64),relays:[]},selectedEngagementClubEntry:{},engagementClubRelaysDraft:[],elements:{engagementsClubRelaysMessage:{dataset:{}}},global:{LivePalmesEnvironment:{sportingDataSource:"nap",isTest:true},crypto:{randomUUID:()=>"11111111-1111-4111-8111-111111111111"}},canUse:()=>true,engagementClubRelaysLockReason:()=>"",engagementClubTeamComplete:()=>true,engagementClubRelayValidationIssues:()=>[],setEngagementSaveState:()=>{},renderEngagementClubEntry:()=>{},callFunction:async(name,payload)=>{assert.equal(name,"saveEngagementClubRelays");calls.push(JSON.parse(JSON.stringify(payload)));if(fail)throw new Error("Interrupted");return {entry:{source:"nap"}};}};
vm.createContext(context);vm.runInContext(source.slice(start,end),context);
(async()=>{
  assert.equal(await context.saveEngagementClubRelays(null,{dataset:{}},[relay],"",relay),false);
  fail=false;
  const message={dataset:{}};
  assert.equal(await context.saveEngagementClubRelays(null,message,[{...relay,category:"J"}],"",{...relay,category:"J"}),false);
  assert.equal(await context.saveEngagementClubRelays(null,message,[],"99"),false);
  assert.match(message.textContent,/Une autre action sur un relais reste à vérifier/);
  assert.equal(calls.length,1,"Unrelated actions never resend the pending mutation");
  assert.equal(await context.saveEngagementClubRelays(null,message,[relay],"",relay),true);
  assert.deepEqual(calls[0],calls[1],"Interrupted action keeps exact payload, fingerprint and UUID");assert.equal(context.engagementClubNativeRelayRetry,null);
  assert.equal(calls[0].relayChange.action,"create");assert.equal(calls[0].relayChange.relayId,undefined);assert.equal(calls[0].relays,undefined);
  context.engagementClubLastPersistedEntry.relays=[{relayId:"99"}];
  await context.saveEngagementClubRelays(null,{dataset:{}},[{...relay,relayId:"99"}],"",{...relay,relayId:"99"});assert.equal(calls[2].relayChange.action,"compose");assert.equal(calls[2].relayChange.relayId,"99");
  await context.saveEngagementClubRelays(null,{dataset:{}},[],"99");assert.equal(calls[3].removeRelayId,"99");assert.equal(calls[3].relayChange,undefined);
  assert.equal(context.selectedEngagementClubEntry.source,"nap");
  console.log("Relay UI: only explicit target sent, no unrelated historic relay rewrite, generated id not guessed, retry payload retained; no network.");
})().catch(error=>{console.error(error);process.exitCode=1;});
