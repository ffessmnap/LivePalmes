"use strict";
const assert = require("node:assert/strict");
const { build } = require("../functions/nap-notification-txt");
const water = require("../functions/winpalme-open-water-manual");

async function run() {
  const row = { id_course: 120, course: "1500", sexe: "M", relais: 0, wplabel: "LD1500", longueur: 1500,
    style: "SF", type_: 1, nbnageur: 1, mixte: 0, ld: 1, actif: 1, validation: 1 };
  const competition = { id: "5136", name: "Fixture", date: "2026-11-01", competitionType: "openWater",
    events: [{ code: "OW1500SF", type: "individual", nativeCourses: [row] }] };
  const entries = [{ clubId: "1", clubCode: "TEST", relays: [], officials: [{lastName:"FICTIF",firstName:"Élodie",birthDate:"1980-02-29"}], swimmers: [
    { firstName: "Test", lastName: "Nageur", birthDate: "2000-01-01", sex: "M", swimmerIndexId: "1",
      category: "NAP-unknown", individualEntries: [{ eventCode: "OW1500SF", nativeTime: "599999", entryTime: "59:59.99" }] },
    { firstName: "Test", lastName: "Sans course", birthDate: "2000-01-01", sex: "M", swimmerIndexId: "2", individualEntries: [] }
  ] }];
  const clubs = new Map([["1", { clubCode: "TEST", federalNumber: "07780252", regionId: "2" }]]);
  const before = JSON.stringify([competition, entries]);
  let reads = 0, poolCalls = 0;
  const services = { pool: { execute: async (query, values) => {
    reads++;
    assert.match(query.sql, /FORCE INDEX \(PRIMARY\)/);
    if (query.sql.includes("FROM competitions ")) { assert.deepEqual(values, [5136]); return [[{ id: 5136, date: competition.date, comite: 2 }]]; }
    assert.match(query.sql, /WHERE id IN \(\?\).*LIMIT 301/); assert.deepEqual(values, [120]);
    return [[{ ...row, id: 120 }]];
  } }, category: () => "S", fileName: () => "fixture.txt", poolTxt: (_event, normalized) => {
    poolCalls++;
    assert.equal(normalized[0].swimmers[0].individualEntries[0].entryTimeMode, "default595999");
    return { buffer: Buffer.from("pool"), fileName: "pool.txt" };
  } };
  const result = await build(competition, entries, clubs, services);
  assert.equal(reads, 2); assert.equal(poolCalls, 0); assert.equal(result.fileName, "fixture.txt");
  const text = result.buffer.toString("utf8");
  assert.match(text, /WID;[A-Z]+202611015136/);
  assert.match(text, /DIS;LD1500;1500;1500;SF;1;1;120;0/);
  assert.match(text, /LD1500;000001;HSE/);
  assert.match(text, /NAG;Sans course;Test;01\/01\/2000;M;TEST;;REL;000000;;2;;/);
  assert.equal(text.split("\r\n").filter(line=>line.startsWith("OFF;")).length,1);
  assert.ok(text.indexOf("NAG;Sans course;")<text.indexOf("OFF;"));
  const native = await water.readManualOpenWaterCompetition(services.pool, competition);
  const manual = water.buildNativeManualOpenWaterTxt(native, water.prepareManualOpenWaterEntries(entries)
    .map(entry => ({ ...entry, swimmers: entry.swimmers.map(person => ({ ...person, category: "S" })) })), clubs);
  const content = buffer => buffer.toString("utf8").split("\r\n").filter(line => !line.startsWith("XXX;GENERER PAR"));
  assert.deepEqual(content(result.buffer), content(manual.buffer), "same validated serializer as the manual download");
  assert.equal(JSON.stringify([competition, entries]), before, "no native mutation");
  reads = 0;
  const many = [{ ...entries[0], swimmers: Array.from({ length: 200 }, (_, i) => ({ ...entries[0].swimmers[0], swimmerIndexId: String(i + 1) })) }];
  await build(competition, many, clubs, services); assert.equal(reads, 2, "constant reads with 200 swimmers");
  reads = 0;
  await build({ ...competition, competitionType: "pool" }, entries, clubs, services);
  assert.equal(poolCalls, 1); assert.equal(reads, 0, "pool keeps its existing builder and read budget");
  // Exercise the real pool download handler and mail builder with no services.
  const {createDocumentsService_buildEngagementCompetitionTxt}=require("../functions/backend/server-documents-service/build-engagement-competition-txt");
  const builders=createDocumentsService_buildEngagementCompetitionTxt({ageCategoryFromDates:()=>"S",
    buildWinPalmeCompetitionTxt:require("../functions/winpalme-export").buildWinPalmeCompetitionTxt,engagementPdfFileName:()=>"fixture"});
  const poolCompetition={...competition,competitionType:"pool"},poolEntries=entries.map(entry=>({...entry,swimmers:entry.swimmers.map(person=>({...person,
    individualEntries:person.individualEntries.map(course=>({...course,eventCode:"50SF"}))}))}));
  const {createCompetitionHandlers_generateEngagementCompetitionTxtExport}=require("../functions/backend/portal-competition-handlers/generate-engagement-competition-txt-export");
  const downloadPool=async (downloadEntries, selectedCompetition=poolCompetition)=>createCompetitionHandlers_generateEngagementCompetitionTxtExport({...builders,ENVIRONMENT:{sportingDataSource:"nap"},
    HttpsError:class extends Error {constructor(code,message){super(message);this.code=code;}},
    cleanText:value=>String(value||""),engagementAccessContext:async()=>({}),engagementClubEntryHasParticipants:()=>true,
    nativeAdminCompetitionEntries:async()=>({competition:selectedCompetition,entries:downloadEntries,clubsById:clubs,sqlBudget:{queriesMax:24}})})
    .generateEngagementCompetitionTxtExport({data:{competitionId:competition.id}});
  const downloaded=await downloadPool(poolEntries);
  const mailed=await build(poolCompetition,poolEntries,clubs,{...services,poolTxt:builders.buildEngagementCompetitionTxt});
  const downloadedBuffer=Buffer.from(downloaded.txtBase64,"base64");
  assert.deepEqual(content(downloadedBuffer),content(mailed.buffer),"Real manual pool handler and mail serializer keep identical content");
  const registeredOnlyLine = "NAG;Sans course;Test;01/01/2000;M;TEST;;REL;000000;;2;;";
  assert.ok(content(downloadedBuffer).includes(registeredOnlyLine), "Un nageur piscine sans course reste importable");
  assert.ok(downloadedBuffer.toString("utf8").indexOf(registeredOnlyLine) < downloadedBuffer.toString("utf8").indexOf("OFF;"));
  assert.match(downloadedBuffer.toString("utf8"),/\r\nOFF;FICTIF;Élodie;TEST;29\/02\/1980;\r\n/);
  assert.equal(downloaded.sqlBudget.queriesMax,24);assert.equal(reads,0,"Shared OFF serialization adds no data access");
  const teams=require("../functions/nap-team-entries");
  const clubsCompetition={...poolCompetition,entryFormat:"clubs",entryRulesVersion:teams.VERSION};
  const clubRoster=teams.decorate({...poolEntries[0],nativeOptions:{submission_metadata:{
    [teams.KEY]:{teams:[{id:"A",members:["1"],reserve:"2"}],outside:["3"],individuals:[]}
  }},swimmers:["1","2","3"].map(id=>({...poolEntries[0].swimmers[0],swimmerIndexId:id,
    lastName:"FICTIF"+id,individualEntries:[{eventCode:"50SF",nativeTime:"599999"}]}))},clubsCompetition);
  const clubsBefore=JSON.stringify(clubRoster);
  const clubsExport=await downloadPool([clubRoster],clubsCompetition);
  const nag=buffer=>content(buffer).filter(line=>line.startsWith("NAG;"));
  const hcLines=nag(Buffer.from(clubsExport.txtBase64,"base64"));
  assert.deepEqual(hcLines.map(line=>line.split(";").slice(5,9)),
    [["TEST","","50SF","595999"],["TEST","HC","50SF","595999"],["TEST","HC","50SF","595999"]]);
  const plain=clubsExport=>Buffer.from(clubsExport.txtBase64,"base64");
  async function closureAttachment(event, roster) {
    let captured;
    const {page}=require("../functions/nap-notification-pages");
    const result=await page({kind:"closure",phase:"exports",cursor:""}, {...event,computerEmail:"informatique@example.org"}, {
      recipients:async()=>[],
      entries:async()=>({source:"nap",entries:roster,clubsById:clubs}),
      hasParticipants:()=>true,
      txt:(event, roster, clubs)=>build(event,roster,clubs,{...services,poolTxt:builders.buildEngagementCompetitionTxt}),
      persistAttachment:async(_event,file,metadata)=>{captured=file;return metadata;},
      mail:(type,_event,_recipient,details)=>({type,...details})
    });
    assert.equal(result.jobs[0].type,"entries_txt");
    assert.equal(result.jobs[0].attachments[0].fileName,captured.fileName);
    return captured;
  }
  for(const entryFormat of ["classic","clubs_masters"]){
    const other=await downloadPool([clubRoster],{...clubsCompetition,entryFormat});
    assert.ok(nag(plain(other)).every(line=>line.split(";")[6]===""));
  }
  const shared=await closureAttachment(clubsCompetition,[clubRoster]);
  assert.deepEqual(content(plain(clubsExport)),content(shared.buffer),
    "Les deux exports Clubs ont le même contenu, y compris les champs HC");
  assert.equal(clubsExport.fileName,shared.fileName);
  assert.equal(clubsExport.sqlBudget.queriesMax,24);
  assert.equal(JSON.stringify(clubRoster),clubsBefore);
  const rosterWithReserveOnly = {...clubRoster, swimmers: clubRoster.swimmers.map(swimmer =>
    swimmer.teamRole === "reserve" ? {...swimmer, individualEntries: []} : swimmer)};
  const reserveTxt = plain(await downloadPool([rosterWithReserveOnly], clubsCompetition));
  const reserveRecords = nag(reserveTxt).map(line => line.split(";"));
  assert.deepEqual(reserveRecords.filter(fields => fields[10] === "2"),
    [["NAG","FICTIF2","Test","01/01/2000","M","TEST","","REL","000000","","2","",""]]);
  assert.deepEqual(reserveRecords.filter(fields => fields[10] !== "2"),
    hcLines.map(line => line.split(";")).filter(fields => fields[10] !== "2"));
  assert.deepEqual(content(reserveTxt),content((await closureAttachment(clubsCompetition,[rosterWithReserveOnly])).buffer));
  const unsortedClubs = new Map([
    ["1", { clubCode: "ZBC", federalNumber: "07780251" }],
    ["2", { clubCode: "ABC", federalNumber: "07780252" }],
    ["3", { clubCode: "ABC", federalNumber: "07780253" }],
    ["4", { clubCode: "MBC", federalNumber: "07780254" }]
  ]);
  const unsortedEntries = ["3", "4", "1", "2"].map(clubId => ({
    ...entries[0], clubId, clubCode: clubId === "1" ? "zbc" : "",
    clubName: `Nom ${5 - Number(clubId)}`
  }));
  const poolUnsortedEntries = unsortedEntries.map(entry => ({
    ...entry, swimmers: poolEntries[0].swimmers
  }));
  const expectedClubs = ["ABC:07780252", "ABC:07780253", "MBC:07780254", "zbc:07780251"];
  for (const [event, roster] of [[poolCompetition, poolUnsortedEntries], [competition, unsortedEntries]]) {
    const sorted = await build(event, roster, unsortedClubs, {...services, poolTxt:builders.buildEngagementCompetitionTxt});
    const clubOrder = content(sorted.buffer).filter(line => line.startsWith("CLU;")).map(line => {
      const [, code, , federalNumber] = line.split(";");
      return `${code}:${federalNumber}`;
    });
    assert.deepEqual(clubOrder, expectedClubs);
    assert.deepEqual(roster.map(entry => entry.clubId), ["3", "4", "1", "2"]);
  }
  // The format drives the manual download, including teams entered before this change.
  const teamCompetition = {...poolCompetition, entryFormat:"clubs_masters", date:"2026-12-12"};
  const memberIds = ["1","2","3","4"];
  const team = {letter:"A", members:memberIds, relays:[{nativeRelayId:"7"}]};
  const membersAt = (ages, season = 2027) => ages.map((age, i) => ({
    swimmerIndexId:memberIds[i], sex:i % 2 ? "F" : "M", birthDate:`${season-age}-12-31`
  }));
  const teamEntries = members => [{...poolEntries[0], clubCode:"TEST",
    teamEntries:{teams:[team]}, relays:[{relayId:"7",category:"S",genderMode:"mixed",eventCode:"4X100SB",members}]}];
  const downloadTeam = (members, competition = teamCompetition) => downloadPool(teamEntries(members),competition);
  for (const [sum, code] of [[140,"X140"],[179,"X140"],[180,"X180"],[219,"X180"],[220,"X220"],[259,"X220"],[260,"X260"]]) {
    const age = Math.floor(sum / 4);
    const members = membersAt([age, age, age, sum - 3*age]);
    const txt = await downloadTeam(members);
    assert.ok(Buffer.from(txt.txtBase64,"base64").toString("utf8").includes(`;${code};4X100SB;`));
    const automatic = await closureAttachment(teamCompetition,teamEntries(members));
    assert.deepEqual(content(plain(txt)),content(automatic.buffer));
    assert.equal(txt.sqlBudget.queriesMax,24);
  }
  const borderline = membersAt([45,45,45,45]);
  const summer = await downloadTeam(borderline, {...teamCompetition,id:"edition-ete",date:"2026-08-31"});
  assert.match(Buffer.from(summer.txtBase64,"base64").toString("utf8"),/;X140;4X100SB;/);
  for (const [members, reason] of [[[], /quatre titulaires/],[membersAt([34,35,35,35]),/139 ans/],
    [[borderline[1],borderline[0],...borderline.slice(2)],/ordre/],
    [[{...borderline[0],birthDate:""},...borderline.slice(1)],/naissance/]]) {
    await assert.rejects(downloadTeam(members), error => error.code === "failed-precondition" && /TEST · équipe A/.test(error.message) && reason.test(error.message));
    await assert.rejects(build(teamCompetition,teamEntries(members),clubs,{...services,poolTxt:builders.buildEngagementCompetitionTxt}),reason);
  }
  const masterCategories=["R140","R180","R220","R260"];
  const masterEntries=poolEntries.map(entry=>({...entry,relays:["mixed","female","male"].flatMap(genderMode=>masterCategories.map(category=>({
    category,genderMode,eventCode:"4X100SB",entryTime:"4:40.00",members:["1","2","3","4"].map(swimmerIndexId=>({swimmerIndexId}))
  })))}));
  const masterBefore=JSON.stringify(masterEntries);
  const masterDownloaded=await downloadPool(masterEntries),masterTxt=Buffer.from(masterDownloaded.txtBase64,"base64").toString("utf8");
  assert.deepEqual(masterTxt.split("\r\n").filter(line=>line.startsWith("REL;")),
    ["X140","X180","X220","X260","FR140","FR180","FR220","FR260","HR140","HR180","HR220","HR260"]
      .map(category=>`REL;TEST;${category};4X100SB;044000;1;2;3;4;`));
  const masterAutomatic=await build(poolCompetition,masterEntries,clubs,{...services,poolTxt:builders.buildEngagementCompetitionTxt});
  assert.deepEqual(content(masterAutomatic.buffer),content(Buffer.from(masterTxt)));
  assert.match(masterAutomatic.buffer.toString("utf8"),/REL;TEST;X180;/);
  assert.equal(masterDownloaded.sqlBudget.queriesMax,24);
  assert.equal(JSON.stringify(masterEntries),masterBefore,"Aucune catégorie source ni composition réécrite");
  for(const [raw,expected] of [["0000-00-00","00/00/0000"],["2000-00-00","00/00/2000"],["2000-02-31","31/02/2000"],
    ["2000-13-40","40/13/2000"],["2000-01-01","01/01/2000"],[null,""],[undefined,""],["",""],["00/00/2000","00/00/2000"],["inconnue","inconnue"]]) {
    for(const event of [poolCompetition,competition]) {
      const source=event.competitionType==="pool"?poolEntries:entries;
      const datedEntries=source.map(entry=>({...entry,officials:entry.officials.map(person=>({...person,txtBirthDate:raw}))}));
      const beforeDates=JSON.stringify(datedEntries);reads=0;
      const prepared=await build(event,datedEntries,clubs,{...services,poolTxt:builders.buildEngagementCompetitionTxt});
      assert.equal(reads,event.competitionType==="pool"?0:2,"Dates do not add queries");
      const manualBuffer=event.competitionType==="pool"?Buffer.from((await downloadPool(datedEntries)).txtBase64,"base64"):
        water.buildNativeManualOpenWaterTxt(native,water.prepareManualOpenWaterEntries(datedEntries)
          .map(entry=>({...entry,swimmers:entry.swimmers.map(person=>({...person,category:"S"}))})),clubs).buffer;
      assert.deepEqual(content(prepared.buffer),content(manualBuffer),"Pool/water manual and automatic TXT preserve the same OFF source date");
      const off=prepared.buffer.toString("utf8").split("\r\n").find(line=>line.startsWith("OFF;")).split(";");
      assert.equal(off[4],expected);assert.equal(off.length,6);assert.equal(JSON.stringify(datedEntries),beforeDates);
    }
  }
  await assert.rejects(build({ ...competition, competitionType: "meeting" }, entries, clubs, services), /incompatible/);
  await assert.rejects(build(competition, entries, clubs, { ...services, pool: { execute: async () => [[]] } }), /Reference e-NAP/);
  await assert.rejects(build(competition, entries, clubs, { ...services, pool: { execute: async query =>
    query.sql.includes("FROM competitions ") ? [[{ id: 5136, date: competition.date, comite: 2 }]] : [[]] } }), /Catalogue eau libre/);
  console.log("Notification TXT: identical water serialization, registered-only swimmers, fixed two-read budget, no mutation and closed failure passed.");
}
run().catch(error => { console.error(error); process.exitCode = 1; });
