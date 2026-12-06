"use strict";
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const {startStaticServer,launchBrowser,evaluate,waitFor}=require('../tools/capture-portal-design');
const fixture={lastResultsPublishedAt:'2026-11-07T13:32:00.000Z',competition:{id:'legacy-nap-900001',name:'Compétition piscine — démonstration',date:'2026-11-07',endDate:'2026-11-08',city:'Paris',location:'Piscine de démonstration',poolLength:'50'},config:{state:'active',publicVisible:true,consoles:['computer'],version:1,revision:1,documents:[]},events:[{id:'a'.repeat(64),eventCode:'100sf',eventLabel:'100 m Surface',sex:'F',phase:'series',date:'2026-11-07',sessionKey:'1',sessionLabel:'Samedi matin',order:1,publication:{series:true,results:true},expectedSeries:1,progress:{entries:2,seriesEntries:2,resultEntries:2,matchedResults:2,seriesCount:1,resultSeriesCount:1,completeSeriesCount:1,unassignedResults:0}}],selectedEventId:'a'.repeat(64),entries:[{key:'alice',firstName:'Alice',lastName:'Exemple',clubCode:'WWWWWWWW',birthYear:2008,club:'Club de démonstration',category:'FJU',series:1,lane:4,kind:'individual',seed:{raw:'595999',cs:null,status:'no_reference'},result:{raw:'01:10.12',cs:7012,status:''},rank:1,delta:null,members:[],splits:[]},{key:'bea',firstName:'Béatrice',lastName:'ESSAI',birthYear:2005,club:'Autre club',category:'FSE',series:1,lane:5,kind:'individual',seed:{raw:'01:15.00',cs:7500,status:'known'},result:{raw:'01:13.00',cs:7300,status:''},rank:2,delta:-200,members:[],splits:[]}],permissions:{manage:true,delegate:true,roles:['computer']}};
async function checkTimeAlignment(client,width,output){
 const calls=await evaluate(client,'return __directCalls.length');
 const baseline=await evaluate(client,"return document.querySelector('.direct-scratch .direct-participant-row').getBoundingClientRect().height");
 await evaluate(client,`window.__alignmentSaved=structuredClone(LivePalmesDirectPublic.state.data);
 const data=LivePalmesDirectPublic.state.data,source=data.entries[1];
 data.events[0].eventCode='1500sf';data.events[0].eventLabel='1500 m Surface';
 data.entries=[{cs:2300,delta:-200},{cs:7012,delta:12},{cs:111456,delta:0},{cs:7300,delta:null,noReference:true},{cs:null,status:'dsq'},{cs:null,status:'ab'},{cs:null,status:'dns'},{cs:10300,delta:-340,splits:[{distance:100,time:'00:50.00'}]}].map((row,i)=>({...structuredClone(source),key:'align-'+i,qualification:i<3?['QA','QB','Q'][i]:undefined,lastName:'Exemple '+i,lane:i+1,rank:i+1,seed:row.noReference?{cs:null,status:'no_reference'}:source.seed,result:{cs:row.cs,status:row.status||''},delta:row.delta,splits:row.splits||[]}));
 LivePalmesDirectPublic.render();`);
 const layout=await evaluate(client,`return [...document.querySelectorAll('.direct-scratch>.direct-table-wrap>.direct-race-table,.direct-heat-section .direct-race-table')].map(table=>{
 const rows=[...table.querySelectorAll('.direct-participant-row')];
 return rows.map(row=>{const number=row.querySelector('.direct-result-number'),delta=row.querySelector('.direct-delta'),n=number.getBoundingClientRect(),range=document.createRange();if(delta)range.selectNodeContents(delta);const d=delta?range.getBoundingClientRect():null,display=delta?getComputedStyle(delta).display:null,cell=number.closest('td').getBoundingClientRect(),height=row.getBoundingClientRect().height;
 delta?.remove();const plainHeight=row.getBoundingClientRect().height;
 return {text:number.textContent,right:n.right,left:n.left,bottom:n.bottom,cellRight:cell.right,height,plainHeight,delta:d?{right:d.right,top:d.top,display}:null};});});`);
 assert.equal(layout.length,2,'Scratch et séries contrôlés');
 for(const rows of layout){
  assert.equal(rows.length,8);
  assert.ok(Math.max(...rows.map(r=>r.right))-Math.min(...rows.map(r=>r.right))<1,'Tous les temps/statuts alignés, avec ou sans passages : '+JSON.stringify(rows));
  assert.ok(rows.every(r=>r.right<=r.cellRight&&r.height===r.plainHeight&&r.height<=baseline),'Écarts sans agrandir ni déborder les lignes');
  for(const row of rows.filter(r=>r.delta)){
   assert.notEqual(row.delta.display,'none');
   if(width<=600){assert.ok(row.delta.top>=row.bottom-1,'Écart sous le temps sur mobile');assert.ok(Math.abs(row.delta.right-row.right)<1,'Écart aligné sous le temps');}
   else assert.ok(row.delta.right<=row.left-3,'Écart discret à gauche du temps');
  }
  assert.equal(rows.filter(r=>r.delta).length,4,'Sans écart pour une référence absente ou un statut');
 }
 await evaluate(client,"LivePalmesDirectPublic.render()");
 const shot=await client.send('Page.captureScreenshot',{format:'png'});fs.writeFileSync(path.join(output,`times-${width}.png`),Buffer.from(shot.data,'base64'));
 if(width<=600){
  const point=await evaluate(client,"const button=document.querySelector('.direct-scratch [data-splits]');button.scrollIntoView({block:'center',inline:'center'});const box=button.getBoundingClientRect();return {x:box.left+box.width/2,y:box.top+box.height/2}");
  await client.send('Input.dispatchTouchEvent',{type:'touchStart',touchPoints:[point]});await client.send('Input.dispatchTouchEvent',{type:'touchEnd',touchPoints:[]});
  assert.ok(await evaluate(client,"const button=document.querySelector('.direct-scratch [data-splits]');return button.getAttribute('aria-expanded')==='true'&&!document.getElementById(button.getAttribute('aria-controls')).hidden"),'Temps et passages restent utilisables au toucher');
 }
 await evaluate(client,"LivePalmesDirectPublic.state.data=window.__alignmentSaved;delete window.__alignmentSaved;LivePalmesDirectPublic.render()");
 assert.equal(await evaluate(client,'return __directCalls.length'),calls,'Aligner les temps ne lit aucune donnée supplémentaire');
}
async function checkAttachment(client,baseUrl){
 const source=`if(location.search.includes('id=900002')){
   const active={...__directFixture.competition,level:'national',direct:__directFixture.config};
   const alias={...active,id:'legacy-nap-900002',name:'Championnat des Clubs Masters',direct:null};
   const regional={...active,id:'legacy-nap-900003',level:'regional'};
   let attached=false;
   window.firebase.app=()=>({functions:()=>({httpsCallable:()=>async input=>{
     __directCalls.push(input);
     if(input.action==='list')return {data:{items:[active,alias,regional]}};
     if(input.action==='detail')return {data:{competition:alias,config:null,events:[],permissions:{manage:!attached,canAttach:true,roles:[]},...(attached?{linkedCompetitionId:900001,linkedCompetition:{name:active.name,direct:{state:'active',url:'direct.html?id=900001'}},attachmentKey:'fixture-attachment'}:{})}};
     if(input.action==='attach'||input.action==='detach')attached=input.action==='attach';
     return {data:{linkedCompetitionId:attached?900001:null}};
   }})});
 }`;
 const script=await client.send('Page.addScriptToEvaluateOnNewDocument',{source});
 try{
  for(const width of [1280,320]){
   await client.send('Emulation.setDeviceMetricsOverride',{width,height:950,deviceScaleFactor:1,mobile:width<700});
   await client.send('Page.navigate',{url:baseUrl+'/direct-admin.html?id=900002'});
   assert.ok(await waitFor(client,"document.querySelector('#attachDirectTarget')",5000));
   assert.deepEqual(await evaluate(client,"return [...document.querySelector('#attachDirectTarget').options].map(option=>option.value)"),['','legacy-nap-900001']);
   await evaluate(client,"const select=document.querySelector('#attachDirectTarget');select.closest('details').open=true;select.value='legacy-nap-900001';select.dispatchEvent(new Event('change'));document.querySelector('#attachDirect').click()");
   assert.ok(await waitFor(client,"document.querySelector('[data-confirm-cancel]')",2000));
   await evaluate(client,"document.querySelector('[data-confirm-cancel]').click()");
   assert.equal(await evaluate(client,"return __directCalls.filter(input=>input.action==='attach').length"),0);
   await evaluate(client,"document.querySelector('#attachDirect').click();document.querySelector('[data-confirm-accept]').click()");
   assert.ok(await waitFor(client,"document.querySelector('#detachDirect')",3000));
   assert.ok(await evaluate(client,"return document.querySelector('#competitionWorkspace a[href=\"direct.html?id=900001\"]')&&document.querySelector('#competitionWorkspace a[href=\"direct-admin.html?id=900001&season=2027\"]')&&!document.querySelector('#activateDirect,#openSeriesImport')"));
   assert.ok(await evaluate(client,"return document.documentElement.scrollWidth<=innerWidth"));
   const attached=await evaluate(client,"return __directCalls.find(input=>input.action==='attach')");
   assert.equal(attached.competitionId,'900002');assert.equal(attached.targetCompetitionId,900001);assert.ok(attached.operationKey);
   await evaluate(client,"document.querySelector('#detachDirect').click();document.querySelector('[data-confirm-accept]').click()");
   assert.ok(await waitFor(client,"document.querySelector('#attachDirectTarget')",3000));
   assert.equal(await evaluate(client,"return __directCalls.find(input=>input.action==='detach').attachmentKey"),'fixture-attachment');
  }
 }finally{await client.send('Page.removeScriptToEvaluateOnNewDocument',{identifier:script.identifier});}
}
async function main(){const {server,baseUrl}=await startStaticServer(),browser=await launchBrowser(),client=browser.client,output=path.resolve('tmp/direct-browser');fs.mkdirSync(output,{recursive:true});
 try{
  const script=`window.__directFixture=${JSON.stringify(fixture)};window.__directCalls=[];window.__directFailure=false;window.fetch=async function(url){window.__directCalls.push(String(url));if(window.__directFailure)throw Error('Panne réseau fictive');return {ok:true,json:async()=>String(url).includes('action=records')?{source:'nap',data:{records:[],franceRecords:[]}}:{source:'nap',...structuredClone(window.__directFixture)}};};const fixtureUser={uid:'fixture'};window.firebase={apps:[{}],auth:()=>({currentUser:fixtureUser,onAuthStateChanged:callback=>queueMicrotask(()=>callback(fixtureUser)),signOut:async()=>{},signInWithEmailAndPassword:async()=>{}}),app:()=>({functions:()=>({httpsCallable:()=>async input=>{window.__directCalls.push(input.action);if(input.action==='watchContext')return {data:window.__watchContext};if(input.action==='list')return {data:{items:[window.__directFixture.competition]}};if(input.action==='detail')return {data:structuredClone(window.__directFixture)};if(input.action==='previewBatch')return {data:{fingerprint:'fixture',replacements:[]}};if(input.action==='publishBatch'){window.__lastPublishedGroups=structuredClone(input.groups);return {data:{ok:true,count:input.groups.reduce((n,group)=>n+group.rows.length,0),events:structuredClone(window.__directFixture.events),version:++window.__directFixture.config.version,revision:++window.__directFixture.config.revision}};}return {data:{ok:true}};}})})};`;
  await client.send('Page.addScriptToEvaluateOnNewDocument',{source:script});
  for(const width of [1280,768,390,320]){
    await client.send('Emulation.setDeviceMetricsOverride',{width,height:950,deviceScaleFactor:1,mobile:width<700});
    await client.send('Emulation.setTouchEmulationEnabled',{enabled:width<700});
    await client.send('Page.navigate',{url:baseUrl+'/direct.html?id=900001'});assert.ok(await waitFor(client,"document.querySelector('#heatTable')",12000));
    assert.equal(await evaluate(client,'return document.documentElement.scrollWidth<=innerWidth'),true,'Pas de débordement global');
    assert.equal(await evaluate(client,'return LivePalmesDirectPublic.state.mode'),'results');
    await checkTimeAlignment(client,width,output);
    await evaluate(client,"LivePalmesDirectPublic.state.data.competition.name='Championnat régional Île-de-France de nage avec palmes — première manche de la saison 2026–2027 — toutes catégories';LivePalmesDirectPublic.render()");
    assert.ok(await evaluate(client,"const title=document.querySelector('#meetTitle'),css=getComputedStyle(title);return css.whiteSpace==='nowrap'&&css.textOverflow==='ellipsis'&&title.clientHeight<=parseFloat(css.lineHeight)+1&&title.scrollWidth>title.clientWidth&&title.title===title.textContent&&title.tabIndex===0"),'Titre long conservé sur une ligne avec texte complet accessible');
    assert.ok(await evaluate(client,"const title=document.querySelector('#meetTitle');title.scrollLeft=100;const scrolled=title.scrollLeft>0;title.scrollLeft=0;return scrolled"),'Le titre complet reste défilable sur téléphone et ordinateur');
    assert.equal(await evaluate(client,'return document.documentElement.scrollWidth<=innerWidth'),true,'Titre long sans débordement de page');
    const titleShot=await client.send('Page.captureScreenshot',{format:'png'});fs.writeFileSync(path.join(output,`title-${width}.png`),Buffer.from(titleShot.data,'base64'));
    assert.ok(await evaluate(client,"const cell=document.querySelector('.direct-scratch .direct-category-cell'),badge=cell.querySelector('.direct-category-badge'),row=cell.parentElement,html=cell.innerHTML,height=row.getBoundingClientRect().height;const color=getComputedStyle(badge).backgroundColor;cell.textContent=badge.textContent;const plain=row.getBoundingClientRect().height;cell.innerHTML=html;return height===plain&&color==='rgb(235, 251, 238)'"),'Pastille junior colorée sans augmenter la hauteur de ligne');
    assert.ok(await evaluate(client,"const cell=document.querySelector('.direct-heat-section .direct-category-cell');return cell.querySelector('.direct-cat-junior')!==null"),'Même couleur dans les séries');
    assert.ok(await evaluate(client,"const cell=document.querySelector('.direct-scratch .direct-category-cell'),html=cell.innerHTML;const fits=['H40+','H60+','F40+','F60+'].every(code=>{cell.innerHTML=LivePalmesDirectPresentation.categoryBadge(code);const badge=cell.firstElementChild;return badge.textContent===code&&badge.getBoundingClientRect().right<=cell.getBoundingClientRect().right&&cell.scrollWidth<=cell.clientWidth;});cell.innerHTML=html;return fits"),'Codes hommes/femmes à quatre caractères entièrement visibles');
    assert.ok(await evaluate(client,"return document.querySelector('#meetMeta').textContent.includes('7–8 novembre 2026')&&!document.querySelector('#meetMeta').textContent.includes('Séries et résultats')"),'Dates dans le bandeau');
    assert.ok(await evaluate(client,"return getComputedStyle(document.querySelector('.direct-public-topbar')).backgroundImage.includes('linear-gradient')"));
    assert.ok(await evaluate(client,"const club=document.querySelector('.direct-scratch .direct-club-cell abbr');return club.textContent==='WWWWWWWW'&&club.scrollWidth<=club.clientWidth"),'Huit caractères du club entièrement lisibles');
    if(width===320)assert.ok(await evaluate(client,"const wrap=document.querySelector('.direct-scratch .direct-table-wrap');return wrap.scrollWidth>wrap.clientWidth"),'Défilement local sur petit écran');
    assert.equal(await evaluate(client,"return document.querySelector('[data-person=alice]').textContent"),'EXEMPLE Alice');
    assert.equal(await evaluate(client,"return document.querySelector('.direct-seed-cell[title=\"Sans référence\"]').textContent"),'—');
    assert.equal(await evaluate(client,"return document.querySelector('.direct-event-title .direct-race-status').textContent"),'Terminée');
    assert.ok(await evaluate(client,"const el=document.querySelector('#resultsPublishedAt'),header=document.querySelector('.direct-public-topbar'),h=header.getBoundingClientRect().height,box=el.getBoundingClientRect(),club=document.querySelector('#clubHighlight').getBoundingClientRect();el.hidden=true;const sameHeight=header.getBoundingClientRect().height===h;el.hidden=false;return sameHeight&&!el.hidden&&el.closest('.direct-club-control')&&box.top>=club.bottom&&box.bottom<=header.getBoundingClientRect().bottom&&box.left>=0&&box.right<=innerWidth&&el.dateTime==='2026-11-07T13:32:00.000Z'&&el.textContent.includes('14:32')&&getComputedStyle(el).backgroundColor==='rgba(0, 0, 0, 0)' "),'Heure discrète sous Mon club sans augmenter le bandeau, sur téléphone et ordinateur');
    assert.ok(await evaluate(client,"const year=document.querySelector('.direct-scratch .direct-birth-year');const sel=innerWidth<=600?'.direct-year-short':'.direct-year-full';return year.querySelector(sel).textContent===(innerWidth<=600?'08':'2008')&&getComputedStyle(year.querySelector(sel)).display!=='none'&&getComputedStyle(year).fontWeight==='400'"),'Année complète ou abrégée, sans modifier le nom');
    const beforeCategories=await evaluate(client,'return __directCalls.length');
    await evaluate(client,"document.querySelector('[data-open-categories]').focus()");
    await client.send('Input.dispatchKeyEvent',{type:'keyDown',key:'Enter',code:'Enter',windowsVirtualKeyCode:13,text:'\r'});
    await client.send('Input.dispatchKeyEvent',{type:'keyUp',key:'Enter',code:'Enter',windowsVirtualKeyCode:13});
    assert.ok(await evaluate(client,"const dialog=document.querySelector('#directCategories'),box=dialog.getBoundingClientRect();return dialog.open&&box.left>=0&&box.right<=innerWidth&&dialog.scrollWidth<=dialog.clientWidth"),'Cat. ouvre un panneau accessible sans débordement');
    const categoryShot=await client.send('Page.captureScreenshot',{format:'png'});fs.writeFileSync(path.join(output,`categories-${width}.png`),Buffer.from(categoryShot.data,'base64'));
    await client.send('Input.dispatchKeyEvent',{type:'keyDown',key:'Escape',code:'Escape',windowsVirtualKeyCode:27});
    await client.send('Input.dispatchKeyEvent',{type:'keyUp',key:'Escape',code:'Escape',windowsVirtualKeyCode:27});
    assert.ok(await evaluate(client,"return !document.querySelector('#directCategories').open&&document.activeElement.matches('[data-open-categories]')"),'Échap ferme et restitue le focus');

    await evaluate(client,"document.querySelector('.direct-scratch [data-category-filter=FSE]').focus()");
    await client.send('Input.dispatchKeyEvent',{type:'keyDown',key:'Enter',code:'Enter',windowsVirtualKeyCode:13,text:'\r'});
    await client.send('Input.dispatchKeyEvent',{type:'keyUp',key:'Enter',code:'Enter',windowsVirtualKeyCode:13});
    assert.equal(await evaluate(client,"return document.querySelector('.direct-scratch tbody td').textContent"),'1','Cliquer la catégorie passe au classement de celle-ci');
    assert.equal(await evaluate(client,"return document.querySelectorAll('.direct-scratch .direct-participant-row').length"),1);
    assert.equal(await evaluate(client,"return document.querySelectorAll('.direct-heat-section .direct-participant-row').length"),2,'Les séries restent complètes');
    assert.equal(await evaluate(client,"return document.querySelectorAll('.direct-dialog[open]').length"),0,'La catégorie ne déclenche pas la fiche nageur');
    assert.ok(await evaluate(client,"const button=document.querySelector('.direct-scratch [data-open-categories]');return document.activeElement===button&&button.dataset.filtered==='true'&&button.closest('th')!==null"),'Filtre actif compact et focus conservé');
    await evaluate(client,"document.querySelector('[data-clear-categories]').focus()");
    await client.send('Input.dispatchKeyEvent',{type:'keyDown',key:' ',code:'Space',windowsVirtualKeyCode:32,text:' '});
    await client.send('Input.dispatchKeyEvent',{type:'keyUp',key:' ',code:'Space',windowsVirtualKeyCode:32});
    assert.equal(await evaluate(client,"return document.querySelectorAll('.direct-scratch .direct-participant-row').length"),2,'La croix rétablit tout le scratch');
    assert.equal(await evaluate(client,"return document.querySelector('[data-clear-categories]')"),null);
    if(width<700){
      const point=await evaluate(client,"const box=document.querySelector('.direct-heat-section [data-category-filter=FJU]').getBoundingClientRect();return {x:box.left+box.width/2,y:box.top+box.height/2}");
      await client.send('Input.dispatchTouchEvent',{type:'touchStart',touchPoints:[point]});await client.send('Input.dispatchTouchEvent',{type:'touchEnd',touchPoints:[]});
    }else await evaluate(client,"document.querySelector('.direct-heat-section [data-category-filter=FJU]').click()");
    assert.equal(await evaluate(client,"return LivePalmesDirectPublic.state.categories.join(',')"),'FJU','Pastille de série en résultats utilisable au toucher');
    await evaluate(client,"document.querySelector('[data-open-categories]').click();document.querySelector('input[name=category][value=FSE]').checked=true;document.querySelector('#applyCategories').click()");
    assert.equal(await evaluate(client,"return document.querySelectorAll('.direct-scratch .direct-participant-row').length"),2,'Multisélection conservée');
    assert.equal(await evaluate(client,"return document.querySelector('[data-open-categories]').textContent"),'Cat.2');
    await evaluate(client,"document.querySelector('[data-clear-categories]').click()");
    assert.equal(await evaluate(client,'return __directCalls.length'),beforeCategories,'Filtrer et effacer ne lisent aucune donnée supplémentaire');
    await evaluate(client,"window.__directFixture.events[0].progress={entries:2,seriesEntries:2,resultEntries:1,matchedResults:1,seriesCount:1,resultSeriesCount:1,completeSeriesCount:0,unassignedResults:0};window.__directFixture.entries[0].splits=[{distance:'Passage 1',time:'00:35.00'}];window.__directFixture.events[0].eventCode='200sf';window.__directFixture.events[0].eventLabel='200 m Surface';window.__savedSecondResult=window.__directFixture.entries[1].result;window.__directFixture.entries[1].result={raw:'',cs:null,status:''};LivePalmesDirectPublic.state.data=structuredClone(window.__directFixture);LivePalmesDirectPublic.render()");
    assert.equal(await evaluate(client,"return document.querySelector('.direct-event-title .direct-race-status').textContent"),'En cours');
    assert.equal(await evaluate(client,"return document.querySelectorAll('.direct-passages').length"),0,'Plus de tableau collectif de passages');
    assert.ok(await evaluate(client,"const button=document.querySelector('.direct-scratch [data-splits]');return button.getAttribute('aria-expanded')==='false'&&document.getElementById(button.getAttribute('aria-controls')).hidden"));
    await evaluate(client,"window.__callsBeforeSplits=__directCalls.length;document.querySelector('.direct-scratch [data-splits]').focus()");
    await client.send('Input.dispatchKeyEvent',{type:'keyDown',key:'Enter',code:'Enter',windowsVirtualKeyCode:13,text:'\r'});
    await client.send('Input.dispatchKeyEvent',{type:'keyUp',key:'Enter',code:'Enter',windowsVirtualKeyCode:13});
    assert.ok(await evaluate(client,"const button=document.querySelector('.direct-scratch [data-splits]'),detail=document.getElementById(button.getAttribute('aria-controls'));return button.getAttribute('aria-expanded')==='true'&&!detail.hidden&&detail.previousElementSibling.querySelector('[data-person=alice]')&&detail.textContent.includes('100 m')&&detail.textContent.includes('35.00')"),'Passages directement sous la ligne : '+JSON.stringify(await evaluate(client,"const button=document.querySelector('.direct-scratch [data-splits]'),detail=document.getElementById(button.getAttribute('aria-controls'));return {expanded:button.getAttribute('aria-expanded'),hidden:detail.hidden,previous:detail.previousElementSibling.textContent,text:detail.textContent,active:document.activeElement.outerHTML}")));
    assert.equal(await evaluate(client,"return document.querySelectorAll('.direct-dialog[open]').length"),0,'Déplier ne déclenche pas la fiche');
    await evaluate(client,"LivePalmesDirectPublic.render()");
    assert.equal(await evaluate(client,"return document.querySelector('.direct-scratch [data-splits]').getAttribute('aria-expanded')"),'true','Ouverture conservée au rendu');
    await evaluate(client,"document.querySelector('.direct-scratch [data-splits]').focus()");
    await client.send('Input.dispatchKeyEvent',{type:'keyDown',key:' ',code:'Space',windowsVirtualKeyCode:32,text:' '});
    await client.send('Input.dispatchKeyEvent',{type:'keyUp',key:' ',code:'Space',windowsVirtualKeyCode:32});
    assert.equal(await evaluate(client,"return document.querySelector('.direct-scratch [data-splits]').getAttribute('aria-expanded')"),'false','Replier au clavier');
    await evaluate(client,"document.querySelector('.direct-scratch [data-splits]').click()");
    assert.equal(await evaluate(client,'return __directCalls.length'),await evaluate(client,'return __callsBeforeSplits'),'Aucune lecture supplémentaire pour les passages');
    assert.ok(await evaluate(client,"const button=document.querySelector('.direct-scratch [data-splits]');return document.getElementById(button.getAttribute('aria-controls')).textContent.includes('Cumul')"));
    assert.equal(await evaluate(client,'return document.documentElement.scrollWidth<=innerWidth'),true,'Passages sans débordement de page');
    assert.ok(await evaluate(client,"const panel=document.querySelector('.direct-scratch .direct-split-row:not([hidden]) .direct-inline-passages').getBoundingClientRect(),wrap=document.querySelector('.direct-scratch .direct-table-wrap').getBoundingClientRect();return panel.left>=wrap.left&&panel.right<=wrap.right+1"),'Passages lisibles après défilement : '+JSON.stringify(await evaluate(client,"const panel=document.querySelector('.direct-scratch .direct-split-row:not([hidden]) .direct-inline-passages'),wrap=document.querySelector('.direct-scratch .direct-table-wrap');return {width:innerWidth,left:panel.getBoundingClientRect().left,right:panel.getBoundingClientRect().right,wrapLeft:wrap.getBoundingClientRect().left,wrapRight:wrap.getBoundingClientRect().right,scroll:wrap.scrollLeft,position:getComputedStyle(panel).position}")));
    const passageShot=await client.send('Page.captureScreenshot',{format:'png'});fs.writeFileSync(path.join(output,`passages-${width}.png`),Buffer.from(passageShot.data,'base64'));
    await evaluate(client,"window.__directFixture.events[0].eventCode='100sf';window.__directFixture.events[0].eventLabel='100 m Surface';window.__directFixture.entries[1].result=window.__savedSecondResult;window.__directFixture.events[0].progress={entries:2,seriesEntries:2,resultEntries:2,matchedResults:2,seriesCount:1,resultSeriesCount:1,completeSeriesCount:1,unassignedResults:0};window.__directFixture.entries[0].splits=[];LivePalmesDirectPublic.state.data=structuredClone(window.__directFixture);LivePalmesDirectPublic.render()");
    assert.equal(await evaluate(client,"return document.querySelectorAll('.direct-scratch .direct-delta').length"),1,'Aucun comparatif pour 595999');
    assert.equal(await evaluate(client,"return Boolean(document.querySelector('.direct-scratch [title=\"Sans référence\"]'))"),true);
    const refs=await evaluate(client,`window.LivePalmesDirectPublic.state.records={records:[{course:'100sf',sex:'F',length:100,category:'J',sourceCategory:'MPF figée'},{course:'100sf',sex:'F',length:100,category:'S',sourceCategory:'MPF figée'},{course:'100sf',sex:'F',length:100,category:'C',sourceCategory:'MPF figée'}],franceRecords:[{course:'100sf',sex:'F',category:'J',recordType:'RFJ'},{course:'100sf',sex:'F',bassin:50,category:'S',recordType:'RF'}]};const state=window.LivePalmesDirectPublic.state;state.data.competition.poolLength='25';const short=window.LivePalmesDirectPublic.references(state.data.events[0]).map(r=>r.recordType||'MPF');state.data.competition.poolLength='50';state.data.competition.timingType='electronic';const long=window.LivePalmesDirectPublic.references(state.data.events[0]).map(r=>r.recordType||'MPF');state.data.competition.timingType='manual';const manual=window.LivePalmesDirectPublic.references(state.data.events[0]).map(r=>r.recordType||'MPF');state.data.competition.timingType='';const unknown=window.LivePalmesDirectPublic.references(state.data.events[0]).map(r=>r.recordType||'MPF');state.data.competition.timingType='electronic';return {short,long,manual,unknown};`);
    assert.deepEqual(refs.short,['MPF','MPF']);assert.deepEqual(refs.long,['RFJ','RF']);assert.deepEqual(refs.manual,['MPF','MPF']);assert.deepEqual(refs.unknown,['MPF','MPF']);
    await evaluate(client,'LivePalmesDirectPublic.render()');
    assert.equal(await evaluate(client,"return document.querySelector('.direct-records-disclosure').open"),false,'Références repliées par défaut');
    const beforeRecords=await evaluate(client,'return __directCalls.length');
    await evaluate(client,"document.querySelector('.direct-records-disclosure>summary').click()");
    assert.ok(await evaluate(client,"const panel=document.querySelector('.direct-records-disclosure>.direct-records'),box=panel.getBoundingClientRect();return box.left>=0&&box.right<=innerWidth&&panel.textContent.includes('RFJ')"),'Panneau des records accessible dans la largeur mobile');
    assert.equal(await evaluate(client,'return __directCalls.length'),beforeRecords,'Ouvrir les records ne lit aucune donnée supplémentaire');
    await evaluate(client,"document.querySelector('.direct-records-disclosure>summary').click()");
    await evaluate(client,"document.querySelector('[data-open-categories]').click();document.querySelector('input[name=category][value=FJU]').checked=true;document.querySelector('#applyCategories').click()");
    assert.equal(await evaluate(client,"return document.querySelectorAll('.direct-scratch tbody tr').length"),1);
    assert.equal(await evaluate(client,"return document.querySelector('.direct-scratch th').textContent"),'Pl.');
    await evaluate(client,"document.querySelector('input[name=category][value=FJU]').checked=false;document.querySelector('input[name=category][value=FSE]').checked=true;document.querySelector('#applyCategories').click()");
    assert.equal(await evaluate(client,"return document.querySelector('.direct-scratch tbody td').textContent"),'1','La deuxième du scratch est première de sa catégorie');
    await evaluate(client,"document.querySelector('input[name=category][value=FSE]').checked=false;document.querySelector('input[name=category][value=FJU]').checked=true;document.querySelector('#applyCategories').click()");
    await evaluate(client,"window.__directFailure=true;document.querySelector('#directRefresh').click()");assert.ok(await waitFor(client,"document.querySelector('#directStatus').classList.contains('error')",5000));
    assert.equal(await evaluate(client,"return document.querySelectorAll('.direct-scratch tbody tr').length"),1,'Une panne conserve la dernière vue');
    await evaluate(client,"window.__directFailure=false;document.querySelector('#directRefresh').click()");assert.ok(await waitFor(client,"!window.LivePalmesDirectPublic.state.loading",5000));
    assert.equal(await evaluate(client,"return window.LivePalmesDirectPublic.state.categories[0]"),'FJU');
    const shot=await client.send('Page.captureScreenshot',{format:'png'});fs.writeFileSync(path.join(output,`public-${width}.png`),Buffer.from(shot.data,'base64'));
    if(width!==1280)continue;
    await client.send('Page.navigate',{url:baseUrl+'/direct-admin.html'});assert.ok(await waitFor(client,"document.querySelector('#competitionSelect').options.length===2",12000));
    await evaluate(client,"document.querySelector('#competitionSelect').value='legacy-nap-900001';document.querySelector('#competitionSelect').dispatchEvent(new Event('change'))");assert.ok(await waitFor(client,"document.querySelector('#parseFiles')",5000));
    assert.equal(await evaluate(client,'return document.documentElement.scrollWidth<=innerWidth'),true,'Bureau utilisable sur mobile');
    assert.ok(await evaluate(client,"return document.querySelector('#directImportSummary').textContent.includes('Épreuves importées')"));
    assert.equal(await evaluate(client,"return Boolean(document.querySelector('.bureau-layout > .direct-watch'))&&document.querySelector('#directImportSummary').hidden"),true,'La surveillance reste dans le suivi permanent et les imports sont repliés');
    assert.equal(await evaluate(client,"return document.querySelector('#competitionPickerCard').hidden"),true,'Saison et compétition repliées après le choix');
    await evaluate(client,"document.querySelector('#changeCompetition').click()");
    assert.equal(await evaluate(client,"return document.querySelector('#competitionPickerCard').hidden"),false,'Changer de compétition reste accessible');
    await evaluate(client,"document.querySelector('#competitionPickerCard').hidden=true;document.querySelector('#directPdfImports>details').open=true");
    await evaluate(client,`window.LivePalmesDirectImport.files=async()=>[{kind:'series',event:{eventCode:'100sf',eventLabel:'100 m Surface',sex:'F',phase:'series',date:'2026-11-07',sessionKey:'1'},rows:[{lastName:'EXEMPLE',firstName:'Alice',birthYear:2008,club:'CLUB',category:'FJU',series:1,lane:4,entryTime:'595999',selected:true}],source:{type:'pdf',name:'fictif.pdf',hash:'a'.repeat(64)},operationKey:'fixture-operation-00001'}];document.querySelector('#parseFiles').click()`);
    assert.ok(await waitFor(client,"document.querySelector('[data-batch-verify]')",5000));await evaluate(client,"document.querySelector('[data-batch-verify]').click()");assert.ok(await waitFor(client,"!document.querySelector('[data-batch-publish]').disabled",5000));await evaluate(client,"document.querySelector('[data-batch-publish]').click()");assert.ok(await waitFor(client,"document.querySelector('#adminStatus').textContent.includes('Publication groupée confirmée')",5000));
    const adminShot=await client.send('Page.captureScreenshot',{format:'png'});fs.writeFileSync(path.join(output,`admin-${width}.png`),Buffer.from(adminShot.data,'base64'));
    await evaluate(client,`window.__watchContext={...structuredClone(window.__directFixture),entries:window.__directFixture.entries.map(row=>({...row,eventId:'a'.repeat(64),sourceEntryId:null})),seriesFingerprints:{['a'.repeat(64)+':1']:'c'.repeat(64)}};window.__txtBody='3;011012;000000;000000;000000;000000;000000\\n4;011300;000000;000000;000000;000000;000000';window.showDirectoryPicker=async()=>({async *values(){if(window.__emptyFolder)return;yield {kind:'file',name:'DEMO_AS_01_01_01_100SF.txt',getFile:async()=>({name:'DEMO_AS_01_01_01_100SF.txt',size:window.__txtBody.length,arrayBuffer:async()=>new TextEncoder().encode(window.__txtBody).buffer})};}});const original=LivePalmesDirectTxt.createRunner;LivePalmesDirectTxt.createRunner=options=>original({...options,interval:15,now:()=>Date.now()*1000});window.__publishBefore=window.__directCalls.filter(x=>x==='publishBatch').length;LivePalmesDirectAdmin.watcher.mount(document.querySelector('.direct-watch'));document.querySelector('[data-watch-folder]').click();`);
    assert.ok(await waitFor(client,"document.querySelector('[data-watch-grid]')",5000));
    assert.equal(await evaluate(client,'return document.documentElement.scrollWidth<=innerWidth'),true,'Configuration TXT sans débordement à '+width+' px');
    await evaluate(client,"document.querySelector('[data-watch-start]').click()");
    assert.ok(await waitFor(client,"document.querySelector('[data-watch-status]').textContent.includes('Confirmer')",5000));
    assert.equal(await evaluate(client,"return window.__directCalls.filter(x=>x==='publishBatch').length"),await evaluate(client,'return window.__publishBefore'),'Aucune publication sans confirmation');
    await evaluate(client,"for(const attr of ['grid','existing','authorize'])document.querySelector('[data-watch-'+attr+']').checked=true;document.querySelector('[data-watch-start]').click()");
    assert.ok(await waitFor(client,"window.__directCalls.filter(x=>x==='publishBatch').length===window.__publishBefore+1",5000),'Premier TXT publié');
    assert.deepEqual(await evaluate(client,'return __lastPublishedGroups[0].rows.map(row=>row.lane)'),[4,5],'Le TXT 3/4 est publié sur les lignes 4/5 du PDF');
    assert.equal(await evaluate(client,"return document.querySelector('#watchAlert').hidden"),true,'Alerte retirée après démarrage');
    assert.ok(await evaluate(client,"return !document.querySelector('[data-watch-txt-first]')&&document.querySelector('[data-watch-lane-form]').hidden"),'Aucune saisie lorsque les couloirs concordent');
    assert.ok(await evaluate(client,"return document.querySelector('[data-watch-grid]').disabled&&document.querySelector('[data-watch-existing]').disabled&&document.querySelector('[data-watch-authorize]').disabled&&document.querySelector('[data-watch-folder]').disabled&&document.querySelector('[data-preparation-mode=consoles]').disabled&&!document.querySelector('.direct-preparation').open"),'Réglages et confirmations verrouillés ; préparation repliée au démarrage');
    await evaluate(client,"document.querySelector('.direct-preparation').open=true");
    assert.ok(await waitFor(client,"!document.querySelector('.bureau-monitor').hidden&&!document.querySelector('[data-watch-stop]').disabled",1000),'Arrêter reste accessible depuis la préparation rouverte');
    assert.ok(await evaluate(client,"return document.querySelector('[data-watch-lane-summary]').textContent.includes('Première ligne utilisée : 2')"));
    await evaluate(client,"window.__txtBody=window.__txtBody.replace('011012','011011')+'\\n;;\\n000000;000000\\n4 4\\n4-4\\n6'");
    assert.ok(await waitFor(client,"window.__directCalls.filter(x=>x==='publishBatch').length===window.__publishBefore+2",5000),'Une correction du TXT est publiée');
    const watchShot=await client.send('Page.captureScreenshot',{format:'png'});fs.writeFileSync(path.join(output,`watch-${width}.png`),Buffer.from(watchShot.data,'base64'));
    await evaluate(client,"window.__txtBody=window.__txtBody.replace('3;011011','8;011011')");
    assert.ok(await waitFor(client,"!document.querySelector('#watchAlert').hidden && LivePalmesDirectAdmin.watcher.active",5000),'Décalage incompatible : fichier bloqué, surveillance maintenue');
    assert.ok(await evaluate(client,"return !document.querySelector('[data-watch-lane-form]').hidden"),'La question sur la première ligne apparaît en cas de doute');
    assert.equal(await evaluate(client,"return __directCalls.filter(x=>x==='publishBatch').length"),await evaluate(client,'return __publishBefore+2'),'Aucun résultat envoyé avec une répartition incompatible');
    assert.ok(await evaluate(client,"return document.querySelector('[data-watch-phase]').textContent==='Publication automatique active · à vérifier'"));
    await evaluate(client,'scrollTo(0,document.body.scrollHeight)');
    assert.ok(await evaluate(client,"const box=document.querySelector('#watchAlert').getBoundingClientRect();return box.top>=0&&box.bottom<innerHeight"),'Alerte encore visible en bas du bureau');
    await evaluate(client,'scrollTo(0,0)');
    const errorShot=await client.send('Page.captureScreenshot',{format:'png'});fs.writeFileSync(path.join(output,`watch-error-${width}.png`),Buffer.from(errorShot.data,'base64'));
    await evaluate(client,"window.__txtBody=window.__txtBody.replace('8;011011','3;011011')");
    assert.ok(await waitFor(client,"document.querySelector('#watchAlert').hidden && LivePalmesDirectAdmin.watcher.active",5000),'Fichier corrigé repris automatiquement et alerte effacée');
    assert.ok(await evaluate(client,"return document.querySelector('[data-watch-lane-form]').hidden"));
    await evaluate(client,"document.querySelector('[data-watch-stop]').click();window.__txtBody=window.__txtBody.replace('011011','011010')");
    assert.equal(await evaluate(client,'return LivePalmesDirectAdmin.watcher.active'),false);
    await evaluate(client,"LivePalmesDirectAdmin.watcher.mount(document.querySelector('.direct-watch'));document.querySelector('[data-watch-folder]').click()");
    assert.ok(await waitFor(client,"document.querySelector('[data-watch-authorize]')",5000));
    assert.equal(await evaluate(client,"return document.querySelector('[data-watch-lane-form]').hidden"),true,'La reprise redétecte la ligne sans saisie');
    assert.equal(await evaluate(client,"return document.querySelector('[data-watch-prefix]')"),null,'Aucune saisie du préfixe TXT');
    assert.equal(await evaluate(client,"return document.querySelector('[data-watch-authorize]').checked"),false,'Aucune reprise de publication sans confirmation');
    await evaluate(client,"window.__emptyFolder=true;document.querySelector('[data-watch-folder]').click()");
    assert.ok(await waitFor(client,"document.querySelector('[data-watch-existing]')?.parentElement.textContent.includes('0 séries')",5000));
    await evaluate(client,"for(const attr of ['grid','authorize'])document.querySelector('[data-watch-'+attr+']').checked=true;document.querySelector('[data-watch-start]').click()");
    assert.ok(await waitFor(client,'LivePalmesDirectAdmin.watcher.active',5000),'Dossier vide accepté sans préfixe');
    const beforeNew=await evaluate(client,"return __directCalls.filter(x=>x==='publishBatch').length");
    await evaluate(client,'window.__emptyFolder=false');
    assert.ok(await waitFor(client,"__directCalls.filter(x=>x==='publishBatch').length>"+beforeNew,5000),'Premier TXT futur reconnu automatiquement');
    await evaluate(client,"document.querySelector('[data-watch-stop]').click();const key='livepalmes-direct-watch-v1:'+encodeURIComponent(firebase.auth().currentUser.uid)+':'+encodeURIComponent(LivePalmesDirectAdmin.state.competitionId),old=JSON.parse(localStorage.getItem(key));localStorage.setItem(key,JSON.stringify({...old,txtFirstLane:0,seriesFirstLane:1}));window.__legacyPublishCount=__directCalls.filter(x=>x==='publishBatch').length;LivePalmesDirectAdmin.watcher.mount(document.querySelector('.direct-watch'));document.querySelector('[data-watch-folder]').click()");
    assert.ok(await waitFor(client,"document.querySelector('[data-watch-authorize]')",5000));
    assert.ok(await evaluate(client,"return document.querySelector('[data-watch-series-first]').value===''&&document.querySelector('[data-watch-lane-form]').hidden&&!document.querySelector('[data-watch-grid]').checked&&!document.querySelector('[data-watch-authorize]').checked&&!document.querySelector('[data-watch-existing]').checked&&document.querySelector('[data-watch-folder-state]').textContent.includes('à vérifier')"),'Ancien décalage ignoré, confirmations décochées');
    await evaluate(client,"for(const attr of ['grid','authorize'])document.querySelector('[data-watch-'+attr+']').checked=true;document.querySelector('[data-watch-start]').click()");
    assert.ok(await waitFor(client,"LivePalmesDirectAdmin.watcher.active",1000));
    assert.equal(await evaluate(client,"return __directCalls.filter(x=>x==='publishBatch').length"),await evaluate(client,'return __legacyPublishCount'),'Aucun résultat republié depuis un ancien réglage non revalidé');
    await evaluate(client,"document.querySelector('[data-watch-stop]').click();window.__otherWatcher=LivePalmesDirectWatchUI.create({getIdentity:()=>({uid:'autre-compte',id:'legacy-nap-900001'}),call:async()=>__watchContext});__otherWatcher.mount(document.querySelector('.direct-watch'));document.querySelector('[data-watch-folder]').click()");
    assert.ok(await waitFor(client,"document.querySelector('[data-watch-authorize]')",5000));
    assert.equal(await evaluate(client,"return document.querySelector('[data-watch-series-first]').value"),'','Aucune ligne héritée entre comptes');

    await evaluate(client,`window.__emptyFolder=false;
      const eventId=__watchContext.events[0].id;
      __watchContext.entries.push(...__watchContext.entries.filter(row=>row.series===1).map(row=>({...row,series:2})));
      __watchContext.seriesFingerprints[eventId+':2']='d'.repeat(64);
      window.showDirectoryPicker=async()=>({async *values(){
        for(const [series,lanes] of [[1,[3,4]],[2,[4,5]]]){
          const name='DEMO_AS_01_01_0'+series+'_100SF.txt';
          const file=new File([lanes.map(lane=>lane+';011012;;;;;').join(String.fromCharCode(10))],name);
          yield {kind:'file',name,getFile:async()=>file};
        }
      }});
      window.__beforeConflict=__directCalls.filter(x=>x==='publishBatch').length;
      LivePalmesDirectAdmin.watcher.mount(document.querySelector('.direct-watch'));
      document.querySelector('[data-watch-folder]').click()`);
    assert.ok(await waitFor(client,"document.querySelector('[data-watch-authorize]')",5000));
    await evaluate(client,"for(const attr of ['grid','existing','authorize'])document.querySelector('[data-watch-'+attr+']').checked=true;document.querySelector('[data-watch-start]').click()");
    assert.ok(await waitFor(client,"!document.querySelector('[data-watch-resume]').hidden&&!document.querySelector('[data-watch-lane-form]').hidden",5000));
    assert.equal(await evaluate(client,"return __directCalls.filter(x=>x==='publishBatch').length"),await evaluate(client,'return __beforeConflict'));
    await evaluate(client,"document.querySelector('[data-watch-series-first]').value='2';document.querySelector('[data-watch-lane-form]').requestSubmit();document.querySelector('[data-watch-resume]').click()");
    assert.ok(await waitFor(client,"__directCalls.filter(x=>x==='publishBatch').length===__beforeConflict+1",5000));
    assert.deepEqual(await evaluate(client,"return __lastPublishedGroups.map(group=>group.seriesNumber)"),[1],'La saisie manuelle débloque uniquement la série dont tous les couloirs concordent');
    await evaluate(client,"document.querySelector('[data-watch-stop]').click()");

  }
  await checkAttachment(client,baseUrl);
  console.log('Direct navigateur : public à 1280/768/390/320 px, temps alignés et lignes inchangées ; bureau sur ordinateur, tactile, filtres, reprise réseau, aperçu, publication fictive et rattachement. HTTPS externe bloqué.');
 }finally{await browser.client.send('Browser.close').catch(()=>{});browser.cleanup();server.closeAllConnections();server.close();}}
main().catch(error=>{console.error(error);process.exitCode=1;});
