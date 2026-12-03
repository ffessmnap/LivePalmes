"use strict";
const assert=require("node:assert/strict"),fs=require("./helpers/source-files"),path=require("node:path"),{chromium}=require("playwright");
const {archive}=require("./winpalme-zip-tests"),{fixture,text,people}=require("./fixtures/nap-import-review-fixture"),{previewNativeImport}=require("../functions/nap-import-preview"),{importPreviewResponse}=require("../functions/nap-import-response");
const portal=fs.readFileSync("portail.html","utf8"),zip=archive([{name:"ExportTxt/27TEST_Export.txt",data:text},{name:"Protocoles/27TEST_ProtocoleComplet_20261014_06553360.pdf",data:"%PDF-1.4\nfixture\n%%EOF"}]);
(async()=>{
 const browser=await chromium.launch({headless:true,...(process.env.LIVEPALMES_BROWSER_EXECUTABLE?{executablePath:process.env.LIVEPALMES_BROWSER_EXECUTABLE}:{})});
 try{for(const width of [390,1440]){
  const page=await browser.newPage({viewport:{width,height:1000},acceptDownloads:true});page.setDefaultTimeout(12000);
  const f=fixture(),calls=[],errors=[];page.on('pageerror',e=>errors.push(e.message));
  let chrono='E',timingWrites=0;
  const execute=f.pool.execute;f.pool.execute=async(query,values)=>{const rows=await execute(query,values);if(query.sql.includes('FROM competitions'))return [rows[0].map(c=>({...c,chrono}))];if(!query.sql.includes('FROM clubs'))return rows;return[[...rows[0].map(c=>c.num_club===106?{...c,federal_club:'01020305'}:c),{num_club:108,abre_club:'ZEB',nom_club:'Zèbre Plongée',federal_club:'99999999'},{num_club:109,abre_club:'AQU',nom_club:'Aqua Libre',federal_club:'11111111'}]];};
  await page.exposeFunction('fixtureCall',async(name,payload)=>{
   calls.push({name,payload:structuredClone(payload)});if(name==='listCompetitionImports')return{imports:[]};
   if(name==='getEngagementCompetition'){
     assert.equal(payload.competitionId,'legacy-nap-5172');
     return {source:'nap',competition:{id:payload.competitionId,name:'Compétition',date:'2026-10-11',nativeCompetitionEditable:true,timingType:'electronic',napFingerprint:'current'}};
   }
   if(name==='updateEngagementCompetition'){
     assert.deepEqual(payload,{competitionId:'legacy-nap-5172',expectedFingerprint:'current',patch:{timingType:'manual'}});
     timingWrites++;chrono='M';return {ok:true};
   }
   if(name==='getNapPerformanceAdministration'){assert.equal(payload.action,'search');const p=people.find(p=>p.id===171);return{swimmers:[{id:'171',lastName:p.nom,firstName:p.prenom,birthDate:p.date,sex:p.sexe,clubId:p.club,club:'ABC',clubName:'Club source'}]};}
   assert.equal(name,'previewCompetitionImport');assert.equal('zipSelection' in payload,false);assert.equal('pdf' in payload,false);
   const r=importPreviewResponse(await previewNativeImport(f.pool,payload));return{...r,previewOnly:timingWrites>0,reviewReady:r.canConfirm,canConfirm:false};
  });
  await page.route('**/*',r=>r.abort());await page.route('https://fixture.test/**',r=>r.fulfill({contentType:'text/html',body:'<!doctype html><html lang="fr"><head><meta charset="utf-8"></head><body class="admin-portal-page"></body></html>'}));await page.goto('https://fixture.test/portail.html#import-competitions');
  await page.evaluate(html=>{
   const doc=new DOMParser().parseFromString(html,'text/html');document.body.append(doc.querySelector('#adminImportView'));document.querySelector('#adminImportView').hidden=false;
   window.LivePalmesEnvironment={sportingDataSource:'nap'};window.LivePalmesAppConfig={firebaseConfig:{}};window.LivePalmesPortalAuth={onChange:()=>{},status:()=>({signedIn:true,available:true}),isAdminAuthenticated:()=>true};
   const service={httpsCallable:name=>async payload=>({data:await fixtureCall(name,payload)})};window.firebase={apps:[{}],initializeApp:()=>{},app:()=>({functions:()=>service}),functions:()=>service};
   const original=URL.createObjectURL.bind(URL);URL.createObjectURL=blob=>{if(blob.type==='application/json')blob.text().then(text=>{window.exportedReport=JSON.parse(text);});return original(blob);};
   Object.defineProperty(navigator,'clipboard',{configurable:true,value:{writeText:async text=>{window.copiedConfirmation=text;}}});
  },portal);
  for(const file of ['styles.css','assets/livepalmes-admin-portal.css','performances/public/import-competitions.css'])await page.addStyleTag({content:fs.readFileSync(file,"utf8")});
  for(const file of ['performances/public/winpalme-zip.js','performances/public/import-confirmation-message.js','performances/public/import-swimmer-creation.js','performances/public/import-swimmer-review.js','performances/public/import-competitions.js'])await page.addScriptTag({path:file});
  await page.locator('#competitionImportOpenButton').click();await page.locator('#competitionImportFile').setInputFiles({name:'fixture.zip',mimeType:'application/zip',buffer:zip});await page.locator('#competitionImportForm button[type="submit"]').click();await page.locator('[data-review-competition]').selectOption('5172');await page.locator('[data-review-refresh]').click();
  await page.locator('details.import-swimmer').first().waitFor({state:'attached'});assert.equal(await page.locator('details.import-swimmer').count(),5);
  const timing=page.locator('[data-review-timing]'),apply=page.locator('[data-apply-timing]');
  await timing.selectOption('M');assert.equal(timingWrites,0);
  page.once('dialog',dialog=>dialog.dismiss());await apply.click();assert.equal(timingWrites,0);
  page.once('dialog',dialog=>dialog.accept());await apply.click();
  await page.getByText('Choix vérifié · Manuel').waitFor();
  assert.equal(timingWrites,1);assert.equal(calls.some(c=>c.name==='createCompetitionImport'),false);
  if(width===390){assert.deepEqual(errors,[]);await page.close();continue;}
  for(const [state,count] of [['matched',3],['review',1],['unknown',1]])assert.match(await page.locator(`[data-review-open="group:${state}"] > summary`).innerText(),new RegExp('\\('+count+'\\)'));
  const readsBeforeMail=f.calls.length;await page.locator('[data-prepare-confirmation]').click();const mail=await page.locator('[data-confirmation-text]').inputValue();assert.match(mail,/DUP Homonyme/);assert.match(mail,/UNKNOWN Inconnu/);assert.match(mail,/CLUBS À CONFIRMER/);assert.match(mail,/n’est pas encore rattaché/);await page.locator('[data-confirmation-copy]').click();assert.equal(await page.evaluate(()=>copiedConfirmation),mail);assert.equal(f.calls.length,readsBeforeMail);
  if(process.env.LIVEPALMES_ZIP_SCREENSHOTS){const out=process.env.LIVEPALMES_IMPORT_SCREENSHOT_DIR||'outputs/zip-review';fs.mkdirSync(out,{recursive:true});await page.locator('.import-confirmation-message').scrollIntoViewIfNeeded();await page.screenshot({path:path.resolve(out,`message-${width}.png`)});}
  await page.evaluate(()=>Object.defineProperty(navigator,'clipboard',{configurable:true,value:{writeText:async()=>{throw Error('unavailable');}}}));await page.locator('[data-confirmation-copy]').click();assert.match(await page.locator('[data-confirmation-status]').innerText(),/Ctrl\+C/);
  await page.locator('[data-review-open="group:matched"] > summary').click();
  const card=name=>page.locator('details.import-swimmer').filter({has:page.locator('summary').filter({hasText:new RegExp('^'+name+' ')})});
  const activate=async(name)=>{const b=page.locator('.import-review-nav [data-review-panel]').filter({hasText:new RegExp('^'+name+' ')});const g=b.locator('..');if(!await g.evaluate(el=>el.open))await g.locator(':scope > summary').click();await b.click();};const choose=async(name,id)=>{await activate(name);await card(name).locator('tr').filter({hasText:'NAP '+id}).getByRole('button',{name:'Choisir',exact:true}).click();};
  await choose('TEST',168);await choose('DUP',169);
  assert.equal(await page.locator('[data-confirmation-text]').count(),0);assert.equal(await page.locator('[data-prepare-confirmation]').isDisabled(),true);
  const unknown=card('UNKNOWN');await activate('UNKNOWN');await unknown.locator('[data-review-query]').fill('KNOWN');await unknown.locator('[data-review-search]').click();await unknown.locator('[data-review-pick]').click();
  await page.locator('[data-review-panel="clubs"]').click();const beforeClub=f.calls.length;const clubSelect=page.locator('[data-review-club="ABC"]');assert.match(await clubSelect.locator('optgroup').first().getAttribute('label'),/Correspondances proposées/);assert.match(await clubSelect.locator('optgroup').first().innerText(),/Club source/);const alphabet=await clubSelect.locator('optgroup').last().locator('option').allTextContents();assert.match(alphabet[0],/Aqua Libre/);assert.match(alphabet.at(-1),/Zèbre/);await page.locator('[data-review-club-search="ABC"]').fill('zebre');assert.equal(await clubSelect.locator('option').count(),2);assert.match(await clubSelect.innerText(),/Zèbre/);await page.locator('[data-review-club-search="ABC"]').fill('99999999');assert.equal(await clubSelect.locator('option').count(),2);await page.locator('[data-review-club-search="ABC"]').fill('');assert.equal(f.calls.length,beforeClub);await clubSelect.selectOption('106');
  await page.locator('[data-review-refresh]').click();await page.locator('[data-review-ack]').first().waitFor({state:'attached'});await activate('TEST');assert.match(await card('TEST').innerText(),/CUR/);assert.match(await card('TEST').innerText(),/Club différent : ABC/);
  await page.locator('[data-review-ack]').check();await page.locator('[data-review-refresh]').click();await page.getByText('Rapprochements contrôlés pour cet aperçu.',{exact:false}).waitFor();assert.equal(await page.locator('[data-nap-save]').isDisabled(),true);
  await activate('TEST');await card('TEST').getByText(/Performances et passages/).click();assert.match(await card('TEST').innerText(),/Premier relayeur/);assert.match(await card('TEST').innerText(),/Temps de passage/);await page.locator('[data-review-panel="bilan"]').click();await page.locator('[data-review-replacement]').check();assert.equal(await page.locator('[data-nap-save]').isDisabled(),true);
  await page.locator('[data-review-panel="relays"]').click();await page.locator('details[data-review-open^="relay:"] > summary').first().click();assert.equal(await page.locator('[data-review-open="relays"] [data-review-pick]').count(),0,'Already resolved relay members do not require another choice');assert.match(await page.locator('[data-review-open="relays"]').innerText(),/aucune nouvelle sélection nécessaire/);
  await page.locator('[data-import-source-fold] > summary').click();const [download]=await Promise.all([page.waitForEvent('download'),page.locator('[data-zip-report]').click()]);assert.equal(download.suggestedFilename(),'controle-import-winpalme.json');await page.waitForFunction(()=>window.exportedReport);const report=await page.evaluate(()=>exportedReport);assert.equal(report.choices.confirmReplacement,true);assert.equal(report.reviewReady,true);assert.equal(report.review.review.groups.length,5);
  const last=calls.filter(c=>c.name==='previewCompetitionImport').at(-1).payload;assert.equal(last.swimmerBindings.filter(b=>b.swimmerId===168).length,2);assert.ok(last.clubAcknowledgements.length);assert.equal(calls.filter(c=>c.name==='getNapPerformanceAdministration').length,1);
  assert.equal(await page.locator('#competitionImportDialog').evaluate(e=>e.scrollWidth>e.clientWidth+1),false);
  if(process.env.LIVEPALMES_ZIP_SCREENSHOTS){const out=process.env.LIVEPALMES_IMPORT_SCREENSHOT_DIR||'outputs/zip-review';fs.mkdirSync(out,{recursive:true});await activate('TEST');await card('TEST').scrollIntoViewIfNeeded();await page.screenshot({path:path.resolve(out,`preview-${width}.png`)});}
  await activate('TEST');await page.locator('[data-review-ack]').uncheck();assert.equal(await page.locator('[data-review-replacement]').isDisabled(),true);assert.equal(await page.locator('[data-review-replacement]').isChecked(),false);
  await page.locator('#competitionImportDialogClose').click();await page.locator('#competitionImportOpenButton').click();assert.equal(await page.locator('#competitionImportFile').inputValue(),'');assert.equal(await page.locator('#competitionImportWarnings').evaluate(e=>e.classList.contains('import-grouped-review')),false);assert.deepEqual(errors,[]);await page.close();
 }console.log('Grouped ZIP review: real preview, 3 states, profile choice/search, clubs, relay/passages, replacement report, no writes; desktop 1440 px passed offline.');}finally{await browser.close();}
})().catch(e=>{console.error(e);process.exitCode=1;});
