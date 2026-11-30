"use strict";
// Actual team UI and portal styles, synthetic data/RPC only, all HTTPS blocked.
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict');
const {startStaticServer,launchBrowser,evaluate,waitFor}=require('../tools/capture-portal-design');
const root=path.resolve(__dirname,'..');
const events=['50SF','100SF','200SF','400SF','800SF','50AP','100IS','200IS','50BI','100BI','200BI','400BI'].map(code=>({code,label:code,type:'individual'})).concat(['6X100SBI','6X50SF','6X50SBA','4X100SB'].map(code=>({code,label:code,type:'relay'})));
const fixture=`
const factories={};window.LivePalmesPortalDeferred={register:(name,factory)=>factories[name]=factory};window.confirm=()=>true;
const people=Array.from({length:12},(_,i)=>({id:String(i+1),swimmerIndexId:String(i+1),firstName:'Prénom '+(i+1),lastName:'NOM '+(i+1),sex:i<8||i===11?'F':'M',birthDate:'1980-01-01',active:i!==7,clubId:'12',individualEntries:[]}));
window.context={config:{engagementCourseScrollHintSeen:new Set()},state:{activeAuthUid:'fixture',activeEngagementClubId:'12',selectedEngagementCompetitionId:'legacy-nap-42',selectedEngagementCompetition:{id:'legacy-nap-42',napSource:true,nativeReadOnly:true,entryFormat:'clubs',entryRulesVersion:'2026-2027-v1',entryStatus:'open',date:'2026-12-12',events:${JSON.stringify(events)},fees:{teamFee:70,swimmerFee:10,individualEventFee:5}},selectedEngagementClubEntry:{clubId:'12',napFingerprint:'a'.repeat(64),teamEntries:{teams:[],outside:[],individuals:[]},swimmers:[]},engagementClubSwimmers:[...people].reverse(),engagementClubSwimmersLoaded:true},elements:{},actions:{isEngagementAdminMode:()=>window.adminMode===true,canUse:()=>true,escapeHtml:x=>String(x??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c])),engagementClubWriteLockReason:p=>p?.nativeReadOnly?'Native read only':context.state.selectedEngagementCompetition.entryStatus==='closed'?'Les engagements sont fermés.':'',engagementClubTeamComplete:()=>true,engagementClubEntryHasParticipants:()=>context.state.selectedEngagementClubEntry.swimmers.length>0,downloadBase64File:(...args)=>window.downloadedPdf=args,formatShortDate:x=>x,engagementCompetitionType:()=>'pool',engagementSwimmerCategory:person=>person.category||'S',engagementClubProgramSessionsForSex:sessions=>sessions,engagementClubSelectedIndividualEventCodes:person=>new Set(person.individualEventCodes||[]),engagementClubProgramItemLabel:item=>({short:item.eventCode,full:item.eventCode,gender:''}),engagementClubProgramItemAllowsSwimmer:()=>true,engagementEntryTimeDisplayLabel:()=>'',engagementEntryTimeHelpLabel:()=>'',engagementManualIndividualTimesAllowed:()=>true,engagementClubSwimmerSelectionLockReason:()=>'',engagementClubProgramSessionsForEntries:()=>[{label:"Samedi matin",items:[{eventCode:"200SF",genderMode:"female"},{eventCode:"50SF",genderMode:"mixed"}]},{label:"Samedi après-midi",items:[{eventCode:"100SF",genderMode:"mixed"}]}],loadEngagementClubSwimmers:async()=>{},callFunction:async(name,payload)=>{if(name==='generateEngagementClubRecapPdf'){window.pdfRequest=payload;return {pdfBase64:btoa('%PDF-fixture'),fileName:'recap.pdf',contentType:'application/pdf'};}if(name==='listEngagementCompetitionClubRecaps'){if(window.exportDelay)return new Promise(resolve=>{window.finishExport=()=>resolve({entries:window.exportEntries});});return {entries:window.exportEntries};}window.calls.push(payload);if(window.failUnknown)throw new Error('Réponse perdue fictive');if(window.failSave){const e=new Error('Erreur de validation fictive');e.details={retrySameOperation:false};throw e;}if(window.holdSave)await new Promise(resolve=>{window.releaseSave=resolve;});const d=payload.teamDossier;return {entry:{...context.state.selectedEngagementClubEntry,teamEntries:JSON.parse(JSON.stringify(d)),swimmers:d.individuals.map(row=>({swimmerIndexId:row.swimmerId,individualEntries:row.eventCodes.map(eventCode=>({eventCode,entryTime:'25.12'}))})),napFingerprint:'b'.repeat(64)}};},queueEngagementClubEntryMutation:async({execute})=>{try{const r=await execute();context.state.selectedEngagementClubEntry=r.entry;return true;}catch{return false;}}}};window.calls=[];
`;
const html=`<!doctype html><html lang="fr"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><link rel="stylesheet" href="/styles.css"><link rel="stylesheet" href="/assets/livepalmes-admin-portal.css"><link rel="stylesheet" href="/assets/livepalmes-portal-appearance.css"><link rel="stylesheet" href="/assets/livepalmes-portal-workspaces.css"><style>body{padding:12px}main{max-width:1100px}button{cursor:pointer}</style><body class="admin-portal-page"><main><section id="adminEngagementsDetailSwimmersPanel"><form>Original participants</form></section><section id="adminEngagementsDetailEntriesPanel"><form>Original courses</form></section><section id="adminEngagementsDetailRelaysPanel"><form>Original relays</form></section><section id="adminEngagementsDetailSummaryPanel"><section class="admin-engagements-club-summary"><dl id="summary-list"></dl><section id="summary-native" hidden></section><p id="summary-status" hidden></p><div><button id="summary-pdf">Télécharger le PDF</button></div></section></section></main><script>${fixture}</script><script src="/performances/public/vendor/xlsx.full.min.js"></script><script src="/assets/portal/deferred/team-entries.js"></script><script src="/assets/portal/club-entry-views.js"></script><script src="/assets/portal/deferred/competition-actions.js"></script><script>Object.assign(context.elements,{engagementsClubSummaryList:document.getElementById('summary-list'),engagementsClubNativeSummary:document.getElementById('summary-native'),engagementsClubSummaryStatus:document.getElementById('summary-status'),engagementsClubSummaryPdfButton:document.getElementById('summary-pdf')});context.elements.engagementsClubSummaryPdfButton.addEventListener('click',factories['competition-actions'](context,{}).downloadEngagementClubSummaryPdf);window.ui=factories['team-entries'](context);window.LivePalmesPortalDeferred.invoke=(ctx,key,method,args)=>ui[method](...args);window.views=LivePalmesPortalClubEntryViews.create(context);Object.assign(context.actions,{renderEngagementClubEntriesTable:views.renderEngagementClubEntriesTable,initializeEngagementCourseScrollHints:views.initializeEngagementCourseScrollHints});views.renderEngagementClubSwimmers();</script></body></html>`;
async function verifyTeamLifecycle(client, baseUrl, format) {
  const run = code => evaluate(client, code);
  const click = action => run(`document.querySelector('[data-team-entry-mount="swimmers"] [data-team-action="${action}"]').click();`);
  const readSaved = () => run('return context.state.selectedEngagementClubEntry;');
  async function reopen(entry) {
    await client.send('Page.navigate', {url: baseUrl + '/team-fixture.html'});
    assert.ok(await waitFor(client, 'window.ui && document.querySelector("[data-team-action=add]")'));
    await run(`context.state.selectedEngagementCompetition.entryFormat = ${JSON.stringify(format)};
      context.state.selectedEngagementClubEntry = ${JSON.stringify(entry)};
      ui.render('swimmers');`);
  }
  async function confirmAdd() {
    await click('add');
    await run('document.querySelector("dialog button[value=add]").click();');
    assert.ok(await waitFor(client, '!document.querySelector("dialog")'));
  }
  const empty = {clubId:'12', napFingerprint:'initial', swimmers:[], teamEntries:{teams:[], outside:[], individuals:[]}};
  await reopen(empty);
  await click('add');
  await run('document.querySelector("dialog button[value=cancel]").click();');
  assert.ok(await waitFor(client, '!document.querySelector("dialog")'));
  assert.equal(await run('return calls.length'), 0, 'Cancelling addition sends no dossier');

  await confirmAdd();
  assert.ok(await waitFor(client, 'context.state.selectedEngagementClubEntry.teamEntries.teams.length === 1'));
  const added = await readSaved();
  assert.equal(await run('return calls.length'), 1, 'Addition is saved once without a second click');
  assert.equal(added.teamEntries.teams[0].sex, format === 'clubs_masters' ? 'X' : 'F');
  await reopen(added);
  assert.equal(await run('return !!document.querySelector("[data-team-action=remove-team]")'), true);

  await run('window.confirm = () => false;');
  await click('remove-team');
  assert.equal(await run('return calls.length'), 0, 'Cancelling removal sends no dossier');
  assert.ok(await run('return !!document.querySelector("[data-team-action=remove-team]")'));
  await run('window.confirm = () => true;');
  await click('remove-team');
  assert.ok(await waitFor(client, 'context.state.selectedEngagementClubEntry.teamEntries.teams.length === 0'));
  assert.equal(await run('return calls.length'), 1, 'Confirmed removal is saved once without a second click');
  await reopen(await readSaved());
  assert.equal(await run('return !!document.querySelector("[data-team-action=remove-team]")'), false, 'Removed team stays absent on reopening');

  await run('window.holdSave = true;');
  await confirmAdd();
  assert.ok(await waitFor(client, 'typeof window.releaseSave === "function"'));
  await click('remove-team');
  await run('window.holdSave = false; releaseSave();');
  assert.ok(await waitFor(client, 'calls.length === 2 && document.body.textContent.includes("Dossier du club enregistré")'));
  assert.deepEqual(await run('return calls.map(call => call.teamDossier.teams.length)'), [1, 0]);
  assert.equal(await run('return calls[1].expectedFingerprint'), 'b'.repeat(64), 'Queued removal uses confirmed version');
}

async function main(){const {server,baseUrl}=await startStaticServer(new Map([['/team-fixture.html',html]]));const downloadDir = fs.mkdtempSync(path.join(require("node:os").tmpdir(), "livepalmes-team-xlsx-"));
let browser;
try {
  browser = await launchBrowser();
  for (const format of ['clubs', 'clubs_masters']) await verifyTeamLifecycle(browser.client, baseUrl, format);
  await browser.client.send("Browser.setDownloadBehavior", {behavior:"allow", downloadPath:downloadDir, eventsEnabled:true});const c=browser.client,run=code=>evaluate(c,code),click=selector=>run(`document.querySelector(${JSON.stringify(selector)}).click();`),change=(selector,value)=>run(`const x=document.querySelector(${JSON.stringify(selector)});x.value=${JSON.stringify(value)};x.dispatchEvent(new Event('change',{bubbles:true}));`),check=async(code,msg)=>assert.equal(await run('return '+code),true,msg);await c.send('Page.navigate',{url:baseUrl+'/team-fixture.html'});assert.ok(await waitFor(c,'document.querySelector("[data-team-action=add]")'));
await click('[data-team-action=add]');await run('const dialog=document.querySelector("dialog");dialog.returnValue="add";dialog.close();');assert.ok(await waitFor(c,'document.querySelectorAll("[data-team-field=member]").length===6'),'six titulaire slots');
await check('[...document.querySelector("[data-team-field=member]").options].map(x=>x.value).join(",")===",1,12,2,3,4,5,6,7"','active swimmers only and surname order');
await run('document.querySelector("#adminEngagementsDetailEntriesPanel").hidden=true;views.renderEngagementClubEntries();window.inactivePanel=document.querySelector("#adminEngagementsDetailEntriesPanel h4");');
for(let i=0;i<6;i++)await change(`[data-team-field="member"][data-index="${i}"]`,String(i+1));await change('[data-team-field=reserve]','7');await check('calls.length===1&&inactivePanel===document.querySelector("#adminEngagementsDetailEntriesPanel h4")','local roster edits leave hidden panel untouched');
await run('document.querySelector("#adminEngagementsDetailEntriesPanel").hidden=false;views.renderEngagementClubEntries();');
await check('document.querySelectorAll("[data-team-field=course]").length===84&&document.querySelector("#adminEngagementsDetailEntriesPanel tbody tr:last-child").textContent.includes("Remplaçant")','12 individual columns for six members and reserve');
await check('[...document.querySelectorAll(".admin-engagements-club-entry-course-head th")].slice(0,3).map(x=>x.textContent).join(",")==="200SF,50SF,100SF"&&document.querySelector("th[scope=colgroup]").textContent==="Samedi matin"','courses follow session order');
await check('[...document.querySelectorAll(".admin-engagements-club-entry-identity")].map(x=>x.textContent).join(",")==="Nageuse,Naissance,Cat."&&document.querySelector(".admin-engagements-club-entry-row").cells[1].textContent==="1980-01-01"&&document.querySelector(".admin-engagements-club-entry-row").cells[2].textContent==="S"','shared classic headers, birth date and category');
await check('!document.querySelector("[data-team-entry-mount=entries] [data-engagement-club-swimmer-event], [data-team-entry-mount=entries] [data-engagement-club-times-open]")','team controls do not invoke classic mutations');
await run('window.holdSave=true;window.initialRowHeight=document.querySelector(".admin-engagements-club-entries-table tbody tr").getBoundingClientRect().height;');
await click('[data-team-field="course"][data-id="1"][data-code="50SF"]');
assert.ok(await waitFor(c,'calls.length===2&&typeof releaseSave==="function"'));
await click('[data-team-field="course"][data-id="1"][data-code="100SF"]');
await run('window.holdSave=false;releaseSave();');
assert.ok(await waitFor(c,'calls.length===3&&!document.body.textContent.includes("Enregistrement…")'));
await check('calls[2].expectedFingerprint==="b".repeat(64)&&calls[2].teamDossier.individuals[0].eventCodes.length===2','edit during save follows using confirmed fingerprint');
await check('[...document.querySelectorAll("[data-team-field=course]")].filter(x=>x.dataset.id==="1"&&x.checked&&x.parentElement.textContent.includes("25.12")).length===2','confirmed times appear without manual save');
await check('document.querySelector(".admin-engagements-club-entries-table tbody tr").getBoundingClientRect().height===initialRowHeight&&initialRowHeight<=50','classic row stays compact after confirmation');await check('[...document.querySelectorAll("[data-team-field=course]")].filter(x=>x.dataset.id==="1"&&x.disabled).length===10','third individual blocked');
await click('[data-team-action="toggle-relay"][data-code="6X100SBI"]');await check('document.querySelectorAll("[data-team-field=relay-member]").length===6&&!!(document.querySelector(".admin-engagements-club-entries-table").compareDocumentPosition(document.querySelector(".portal-team-relays"))&Node.DOCUMENT_POSITION_FOLLOWING)','six relay positions below individual events');await click('[data-team-action=clear-relay]');
await check('!document.querySelector("[data-team-action=add]").closest("nav")&&document.querySelector("[data-team-action=add]").classList.contains("admin-primary-button")','add team is a distinct primary action');
await check('[...document.querySelectorAll(".portal-team-list")].every(nav=>nav.querySelectorAll("[aria-pressed=true]").length===1&&nav.querySelector("[aria-pressed=true]").dataset.teamAction==="select")','one team is selected');
await check('getComputedStyle(document.querySelector("[data-team-field=member]")).backgroundColor==="rgb(255, 247, 251)"','women participants use the classic pink');
await click('[data-team-entry-mount=swimmers] [data-team-action=outside]');
await check('[...document.querySelectorAll(".portal-team-list")].every(nav=>nav.querySelectorAll("[aria-pressed=true]").length===1&&nav.querySelector("[aria-pressed=true]").dataset.teamAction==="outside")','only standalone HC remains selected');
await change('[data-team-field=outside-choice]','9');
await click('[data-team-action=add-outside]');
await change('[data-team-field=outside-choice]','12');
await click('[data-team-action=add-outside]');
await check('!document.querySelector("[data-team-entry-mount=swimmers] [data-team-field=course]")','participants never show HC course controls');
await check('!document.querySelector("[data-team-entry-mount=entries] [data-team-field=outside-choice]")','entries never show HC declaration controls');
await check('[...document.querySelectorAll("[data-team-entry-mount=entries] .admin-engagements-club-entry-group-head h4")].map(h=>h.textContent).join(",")==="Femmes,Hommes"','HC entries have two gender tables');
await check('[...document.querySelectorAll("[data-team-entry-mount=entries] .admin-engagements-club-entries-table")].map(table=>table.querySelector("[data-team-field=course]").dataset.id).join(",")==="12,9"','each standalone HC swimmer appears in the proper table');
await check('getComputedStyle(document.querySelector(".admin-engagements-club-entries-table tbody tr[data-sex=F] > th")).backgroundColor==="rgb(255, 248, 251)"&&getComputedStyle(document.querySelector(".admin-engagements-club-entries-table tbody tr[data-sex=M] > th")).backgroundColor==="rgb(247, 251, 255)"','HC rows use the classic pink and blue');
await run('document.documentElement.dataset.portalTheme="dark";');
await check('getComputedStyle(document.querySelector(".admin-engagements-club-entries-table tbody tr[data-sex=F] > th")).backgroundColor==="rgb(50, 41, 56)"&&getComputedStyle(document.querySelector(".admin-engagements-club-entries-table tbody tr[data-sex=M] > th")).backgroundColor==="rgb(32, 51, 71)"','HC rows retain the classic cues in dark mode');
await run('delete document.documentElement.dataset.portalTheme;');
await click('[data-team-entry-mount=swimmers] [data-team-action=remove-outside][data-id="12"]');
await click('[data-team-entry-mount=entries] [data-team-field="course"][data-id="9"][data-code="50SF"]');
assert.ok(await waitFor(c,'calls.length===4&&!document.body.textContent.includes("Enregistrement…")'));await check('calls[3].teamDossier.outside[0]==="9"','standalone HC sent with full dossier');await check('document.body.textContent.includes("Dossier du club enregistré")','actual queue boolean result accepted');
await run("views.renderEngagementClubSummary();");await check('document.body.textContent.includes("85,00")','70 team + 10 HC + 5 course');
await check('[...document.querySelectorAll("#adminEngagementsDetailSummaryPanel .portal-team-recap-row")].some(row=>row.textContent.includes("NOM 1 ")&&row.textContent.includes("50SF")&&row.textContent.includes("100SF")&&row.textContent.includes("25.12"))','recap shows each swimmer’s events and times');
await check('[...document.querySelectorAll("#adminEngagementsDetailSummaryPanel .portal-team-recap-row")].some(row=>row.textContent.includes("NOM 9")&&row.textContent.includes("59:59.99"))','recap lists standalone HC at fixed time');
await check('!document.querySelector("#summary-pdf").closest("[hidden]")&&!document.querySelector("#summary-pdf").disabled','existing club PDF button remains accessible');
await click('#summary-pdf');
await check('pdfRequest.competitionId==="legacy-nap-42"&&downloadedPdf[1]==="recap.pdf"&&downloadedPdf[2]==="application/pdf"','real download handler uses the existing server PDF endpoint');
await run("window.failSave=true;ui.render('entries');");await click('[data-team-entry-mount=entries] [data-team-action=save]');assert.ok(await waitFor(c,'calls.length===5&&!document.body.textContent.includes("Enregistrement…")'));await check('!document.querySelector("[data-team-entry-mount=entries] [data-team-action=save]").textContent.includes("Reprendre")','validation error releases operation for editing');
await run('window.failSave=false;window.failUnknown=true;');await click('[data-team-entry-mount=entries] [data-team-action=save]');assert.ok(await waitFor(c,'calls.length===6&&!document.body.textContent.includes("Enregistrement…")'));await check('document.querySelector("[data-team-entry-mount=entries] [data-team-action=save]").textContent.includes("Reprendre")','unknown result preserves same operation');await run('window.failUnknown=false;');await click('[data-team-entry-mount=entries] [data-team-action=save]');assert.ok(await waitFor(c,'calls.length===7&&!document.body.textContent.includes("Enregistrement…")'));await check('calls[5].mutationId===calls[6].mutationId&&JSON.stringify(calls[5])===JSON.stringify(calls[6])','uncertain retry sends identical dossier and operation');
await click('[data-team-entry-mount=entries] [data-team-field="course"][data-id="9"][data-code="100SF"]');await run('context.state.selectedEngagementClubEntry.napFingerprint="c".repeat(64);ui.render("entries");');await click('[data-team-entry-mount=entries] [data-team-action=save]');assert.ok(await waitFor(c,'calls.length===8&&!document.body.textContent.includes("Enregistrement…")'));await check('calls[7].expectedFingerprint==="b".repeat(64)','dirty draft retains original fingerprint, never adopts a concurrent revision');
await run("context.state.selectedEngagementCompetition.entryStatus='closed';ui.render('entries');");await check('document.querySelectorAll("#adminEngagementsDetailEntriesPanel [data-team-field=course]:not(:disabled)").length===0','closure blocks input');
for(const width of [1280,736,390,320]){await c.send('Emulation.setDeviceMetricsOverride',{width,height:900,deviceScaleFactor:1,mobile:width<700});for(const section of ['swimmers','entries','summary']){await run(`ui.render('${section}');`);await check('document.documentElement.scrollWidth<=innerWidth+1','responsive '+section+' '+width);}}
await run("context.state.selectedEngagementCompetition={...context.state.selectedEngagementCompetition,id:'legacy-nap-43',entryFormat:'clubs_masters',entryStatus:'open'};context.state.selectedEngagementCompetitionId='legacy-nap-43';context.state.selectedEngagementClubEntry={...context.state.selectedEngagementClubEntry,teamEntries:{teams:[],outside:[],individuals:[]}};ui.render('swimmers');");await click('[data-team-entry-mount=swimmers] [data-team-action=add]');await run('const dialog=document.querySelector("dialog");dialog.returnValue="add";dialog.close();');assert.ok(await waitFor(c,'document.querySelectorAll("[data-team-field=member]").length===4'),'four Masters slots');await check('!document.querySelector("[data-team-field=reserve]")','no reserve Masters');
for(const [index,id] of ['1','2','9','10'].entries()) await change(`[data-team-field=member][data-index="${index}"]`,id);
await run("ui.render('entries');");
await click('[data-team-action=toggle-relay][data-code="4X100SB"]');
await check('[...document.querySelectorAll(".portal-team-relay-masters select")].map(select=>select.previousElementSibling.textContent).join(",")==="1 · BI · Homme,2 · BI · Femme,3 · SF · Homme,4 · SF · Femme"','Masters relay labels follow the required order');
await check('[...document.querySelectorAll(".portal-team-relay-masters select")].map(select=>[...select.options].slice(1).map(option=>option.value).sort().join("/")).join(",")==="10/9,1/2,10/9,1/2"','only the expected sex is offered in each Masters relay slot');
await check('document.querySelector(".portal-team-relay-masters").textContent.includes("X180 · 188 ans cumulés") && document.querySelector("[data-team-action=confirm-masters-relay]").disabled','Masters category uses all four team members before order selection');
await change('[data-team-field=relay-member][data-index="0"]','9');
await click('[data-team-entry-mount=entries] [data-team-action=save]');
assert.ok(await waitFor(c,'context.state.selectedEngagementClubEntry.teamEntries.teams[0]?.members.includes("10")'));
await check('context.state.selectedEngagementClubEntry.teamEntries.teams[0].relays.length===0 && document.querySelector("[data-team-action=confirm-masters-relay]").disabled','saving the roster does not enter a partly prepared relay');
for(const [index,id] of ['9','1','10','2'].entries()) await change(`[data-team-field=relay-member][data-index="${index}"]`,id);
await click('[data-team-action=confirm-masters-relay]');
assert.ok(await waitFor(c,'context.state.selectedEngagementClubEntry.teamEntries.teams[0]?.relays[0]?.members.join(",")==="9,1,10,2"'));
await run('window.adminMode=true;const form=document.createElement("form"),detail=document.createElement("section");detail.innerHTML="<div class=admin-engagements-detail-actions></div>";document.body.append(form,detail);context.elements.engagementsEditForm=form;context.elements.engagementsDetail=detail;Object.assign(context.state.selectedEngagementCompetition,{entryFormat:"classic",level:"national",competitionType:"pool",teamSchemaReady:true});context.state.nativeCompetitionEditBaseline={name:"Fixture"};ui.renderAdmin();');await check('!context.elements.engagementsEditForm.querySelector("select").disabled&&context.state.nativeCompetitionEditBaseline.entryFormat==="classic"','admin field works without existing supplemental row and baseline is initialized');
await run('context.state.selectedEngagementCompetition.entryFormat="clubs";ui.renderAdmin();');await check('context.elements.engagementsEditForm.querySelector("select").disabled&&!!context.elements.engagementsDetail.querySelector("[data-team-export]")','fixed profile and national Excel');
await run('window.exportEntries=[{clubCode:"FIC",clubName:"Club fictif",teamEntries:{teams:[{id:"a",sex:"F",letter:"A",members:["1","2","3","4","5","6"],reserve:"7",relays:[{eventCode:"6X100SBI",entryTime:"050000",members:["1","2","3","4","5","6"]}]}],outside:["9"],individuals:[]},swimmers:people.map(p=>({...p,teamRole:p.id==="9"?"outside":"titular",teamId:p.id==="9"?"":"a",individualEntries:[{eventCode:"50SF",entryTime:p.id==="9"?"59:59.99":"25.12",horsConcours:p.id==="9"}]}))}];window.exported=null;window.exportDelay=true;const writeWorkbook=XLSX.writeFile.bind(XLSX);XLSX.writeFile=(workbook,filename)=>{writeWorkbook(workbook,filename);window.exported={workbook,filename};};');
await click('[data-team-export]');assert.ok(await waitFor(c,'typeof finishExport==="function"'));await run('context.state.selectedEngagementCompetition={...context.state.selectedEngagementCompetition,entryFormat:"clubs_masters",date:"2027-01-01"};finishExport();');assert.ok(await waitFor(c,'!!exported'));await check('exported.workbook.SheetNames.length===4&&XLSX.utils.sheet_to_json(exported.workbook.Sheets.Relais)[0]["Relayeur 6"].includes("6")','real XLSX workbook retains all six members despite navigation');await check('exported.filename.includes("2026-12-12")&&XLSX.utils.sheet_to_json(exported.workbook.Sheets["Hors concours"])[0]["Hors concours"]==="Oui"','export keeps original competition and separate HC sheet');
const filename = await run("return exported.filename;");
assert.equal(path.basename(filename), filename);
const downloadPath = path.join(downloadDir, filename);
const deadline = Date.now() + 10000;
while (!fs.existsSync(downloadPath) && Date.now() < deadline) {
  await new Promise(resolve => setTimeout(resolve, 100));
}
const reader = require("../performances/public/vendor/xlsx.full.min.js");
const downloaded = reader.read(fs.readFileSync(downloadPath));
assert.deepEqual(downloaded.SheetNames, ["Équipes", "Individuels", "Relais", "Hors concours"]);
assert.match(reader.utils.sheet_to_json(downloaded.Sheets.Relais)[0]["Relayeur 6"], /6/);
assert.equal(reader.utils.sheet_to_json(downloaded.Sheets["Hors concours"])[0]["Hors concours"], "Oui");
await run('Object.assign(context.state.selectedEngagementCompetition,{entryFormat:"classic",level:"regional"});ui.renderAdmin();');await check('!context.elements.engagementsEditForm.querySelector("select")&&!context.elements.engagementsDetail.querySelector("[data-team-export]")','regional detail removes stale national controls');
await run('Object.assign(context.state.selectedEngagementCompetition,{entryFormat:"clubs",level:"national"});ui.renderAdmin();window.adminMode=false;ui.renderAdmin();');await check('!context.elements.engagementsDetail.querySelector("[data-team-export]")','club context cannot retain national export control');
await run('context.state.selectedEngagementCompetition.entryFormat="classic";views.renderEngagementClubSwimmers();');await check('!document.querySelector("#adminEngagementsDetailSwimmersPanel [data-team-entry-mount]")&&!document.querySelector("#adminEngagementsDetailSwimmersPanel form").hidden','return to a classic competition restores the original panel');
assert.deepEqual(c.events.filter(x=>x.method==='Runtime.exceptionThrown').map(x=>x.params.exceptionDetails.text),[]);console.log('Team portal browser: actual UI, roster, course limits, six relay slots, HC, queued save, fees, closure, Masters, real Excel export, admin controls and 1280/736/390/320 passed without external writes.');
}finally{browser?.cleanup();server.close();for(const file of fs.readdirSync(downloadDir)) fs.unlinkSync(path.join(downloadDir,file));fs.rmdirSync(downloadDir);}}
main().catch(error=>{console.error(error);process.exitCode=1;});
