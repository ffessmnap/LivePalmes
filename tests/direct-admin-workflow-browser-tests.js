'use strict';
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),{createHash}=require('node:crypto');
const {startStaticServer,launchBrowser,evaluate,waitFor}=require('../tools/capture-portal-design');
const pdf='%PDF-1.4\nDocument fictif de contrôle',hash=createHash('sha256').update(pdf).digest('hex');
async function clickVisible(client,selector){
  const position=await evaluate(client,
    'const element=document.querySelector('+JSON.stringify(selector)+');'+
    'if(!element||element.disabled||!element.getClientRects().length)return null;'+
    'element.scrollIntoView({block:"center",inline:"nearest"});'+
    'const r=element.getBoundingClientRect(),x=r.left+r.width/2,y=r.top+r.height/2;'+
    'return element.contains(document.elementFromPoint(x,y))?{x,y}:null');
  assert.ok(position,'Commande visible et cliquable : '+selector);
  await client.send('Input.dispatchMouseEvent',{type:'mousePressed',button:'left',clickCount:1,...position});
  await client.send('Input.dispatchMouseEvent',{type:'mouseReleased',button:'left',clickCount:1,...position});
}
function install(input){
  window.__pdf=input.pdf;window.__pdfHash=input.hash;window.__calls=[];window.__answer=null;window.__pickerCount=0;window.__failResetOnce=true;
  const competition={id:'legacy-nap-900001',name:'Compétition fictive multisession',date:'2026-11-07',endDate:'2026-11-07',city:'Paris',poolLength:'50'};
  const events=[1,2].map(number=>({id:String(number).repeat(64),eventCode:number===1?'100sf':'200sf',eventLabel:number===1?'100 m Surface':'200 m Surface',sex:'F',phase:'series',date:'2026-11-07',sessionKey:String(number),sessionLabel:number===1?'Matin':'Après-midi',publication:{series:true,results:false},progress:{entries:1,seriesEntries:1,resultEntries:0,matchedResults:0,seriesCount:1,completeSeriesCount:0,unassignedResults:0}}));
  const data=window.__server={competition,events,entries:[],selectedEventId:events[0].id,permissions:{manage:true,delegate:false,roles:['computer']},config:{state:'active',publicVisible:true,consoles:['computer'],version:1,revision:1,documents:[]}};
  const mode=new URL(location.href).searchParams.get('access');
  const liveMode=mode==='bureau-live'||mode==='bureau-published';
  if(mode){data.config.consoles=['computer','referee','speaker','secretary'];data.permissions=mode==='manager'||liveMode?{manage:true,delegate:true,roles:[]}:{manage:false,delegate:false,roles:['referee','speaker']};}
  if(mode==='bureau-published'){data.events[0].publication.results=true;Object.assign(data.events[0].progress,{resultEntries:1,matchedResults:1,completeSeriesCount:1});}
  const races={},workflow={races,lanes:8,rankingMode:'scratch',alerts:liveMode?[{id:'decision-fixture',eventId:events[0].id,eventLabel:events[0].eventLabel,createdAt:'2026-11-07T09:00:00Z',type:'forfait',displayName:'Alice EXEMPLE',club:'CLUBTEST',sex:'F',session:1,series:1,lane:1,computerStatus:'pending'}]:[],history:[]};
  window.showDirectoryPicker=async()=>({name:'ResultatsSeries',async *values(){if(window.__folderProblem)throw Error('Coupure réseau fictive');}});
  window.__grants=[{uid:'judge',manage:false,consoles:['referee'],active:true,expiresAt:'2099-01-01T00:00:00Z',account:{label:'Camille EXEMPLE',email:'juge@example.test',active:true}}];
  const api=async request=>{
    window.__calls.push(structuredClone(request));
    if(request.action==='list')return {items:mode==='multiple'?[competition,{...competition,id:'legacy-nap-900002',name:'Deuxième compétition fictive',city:'Évry-Courcouronnes',level:'regional',direct:{state:'active'}}]:[competition]};
    if(request.action==='detail')return structuredClone(data);
    if(liveMode&&request.action==='consoleSnapshot')return structuredClone({...data,configVersion:data.config.version,revision:data.config.revision,workflow,finalOptions:data.events});
    if(liveMode&&request.action==='consoleSignal')return {pending:workflow.alerts.length,finalChanges:0};
    if(liveMode&&request.action==='watchContext')return structuredClone(data);
    if(liveMode&&request.action==='settings'){
      if(request.version!==data.config.version)throw Error('Version des réglages périmée');
      Object.assign(data.config,{state:request.state,publicVisible:request.publicVisible,consoles:request.consoles});
      return {ok:true,version:++data.config.version};
    }
    if(liveMode&&request.action==='consoleCommand'){
      if(request.command==='rankingMode')workflow.rankingMode=request.rankingMode;
      else if(request.command==='configure'){workflow.lanes=request.lanes;for(const event of request.events)races[event.id]=event;}
      else throw Error('Commande console fictive non prévue : '+request.command);
      return {ok:true,revision:++data.config.revision};
    }
    if(request.action==='consoleSnapshot'||request.action==='consoleSignal')throw Error('Interdit dans cette fixture d’accueil');
    if(request.action==='grants')return {items:structuredClone(__grants)};
    if(request.action==='grant'){if(request.version!==data.config.version)throw Error('La compétition a changé. Actualiser avant de confirmer.');let item=__grants.find(item=>item.uid===request.uid||item.account.email===request.email);if(item)Object.assign(item,{manage:request.manage,consoles:request.consoles,active:request.active,expiresAt:request.expiresAt});else __grants.push({uid:'new',manage:request.manage,consoles:request.consoles,active:true,expiresAt:request.expiresAt,account:{label:'Alex EXEMPLE',email:request.email,active:true}});return {ok:true,version:++data.config.version};}
    if(request.action==='previewBatch')return {fingerprint:'fixture',replacements:[]};
    if(request.action==='publishBatch'){data.config.version++;data.config.revision++;return {ok:true,count:request.groups.reduce((n,group)=>n+group.rows.length,0),events:structuredClone(data.events),version:data.config.version,revision:data.config.revision};}
    if(request.action==='document'){if(request.version!==data.config.version)throw Error('Version PDF périmée');const document={id:'series:'+request.sessionKey+':'+input.hash.slice(0,16),kind:'series',hash:input.hash,title:request.title};data.config.documents.push(document);return {ok:true,document,version:++data.config.version};}
    if(request.action==='reset'){
      if(request.version!==data.config.version)throw Error('Version reset périmée');
      if(request.phase==='begin'){if(request.confirmation!=='supprimer-direct-900001')throw Error('Confirmation absente');data.config.state='resetting';data.config.publicVisible=false;data.resetProgress={phase:'files',files:0,entries:0,events:0};return {complete:false,version:++data.config.version,progress:data.resetProgress};}
      if(window.__failResetOnce){window.__failResetOnce=false;throw Error('Coupure fictive');}
      data.events=[];data.entries=[];data.selectedEventId=null;data.config.documents=[];data.config.state='active';data.config.publicVisible=true;delete data.resetProgress;return {complete:true,version:++data.config.version,progress:{files:1,entries:2,events:2}};
    }
    throw Error('Appel fictif non prévu : '+request.action);
  };
  let user={uid:'fixture'};window.prompt=()=>window.__answer;window.confirm=()=>true;
  window.firebase={apps:[{}],auth:()=>({get currentUser(){return user;},onAuthStateChanged:callback=>{window.__logout=()=>{user=null;callback(null);};queueMicrotask(()=>callback(user));},signOut:async()=>window.__logout()}),app:()=>({functions:()=>({httpsCallable:()=>async request=>({data:await api(request)})})})};
  const nativeClick=HTMLInputElement.prototype.click;HTMLInputElement.prototype.click=function(){if(this.id==='importFiles'){window.__pickerCount++;return;}return nativeClick.call(this);};
}
(async()=>{const {server,baseUrl}=await startStaticServer();let browser;try{browser=await launchBrowser();const client=browser.client,output=path.resolve('tmp/direct-admin-workflow');fs.mkdirSync(output,{recursive:true});await client.send('Page.addScriptToEvaluateOnNewDocument',{source:'('+install.toString()+')('+JSON.stringify({pdf,hash})+')'});
  for(const width of [1280,390,320]){
    await client.send('Emulation.setDeviceMetricsOverride',{width,height:980,deviceScaleFactor:1,mobile:width<700});await client.send('Page.navigate',{url:baseUrl+'/direct-admin.html'});assert.ok(await waitFor(client,"document.querySelector('#competitionSelect')?.options.length===2",10000));
    await evaluate(client,"document.querySelector('#competitionSelect').value='legacy-nap-900001';document.querySelector('#competitionSelect').dispatchEvent(new Event('change'))");assert.ok(await waitFor(client,"document.querySelector('#openSeriesImport')",5000));
    assert.equal(await evaluate(client,"return Boolean(document.querySelector('.direct-preparation #openSeriesImport'))&&!document.querySelector('#importKind')"),true,'Import séries dans la préparation, aucun import de résultats PDF');
    assert.deepEqual(await evaluate(client,"return [...document.querySelectorAll('.direct-preparation-step h2')].map(node=>node.textContent)"),['Choisir le fonctionnement du bureau','Charger les séries','Préparer la lecture automatique des résultats']);
    assert.ok(await evaluate(client,"return document.querySelector('[data-preparation-results]').textContent.includes('Data → bonne bibliothèque → renc')&&!document.querySelector('[data-watch-txt-first]')"),'Chemin WinPalme dans le seul bloc résultats ; aucun choix de première ligne TXT');
    await evaluate(client,"window.__beforePreparation=__calls.length;const step=document.querySelector('[aria-controls=directPreparationStep1]');if(step.getAttribute('aria-expanded')==='false')step.click();document.querySelector('.direct-preparation-info').click()");
    assert.ok(await evaluate(client,"return !document.querySelector('#directConsoleHelp').hidden&&document.querySelector('#directConsoleHelp').textContent.includes('connectés à Internet')"),'Aide accessible par clic/toucher');
    await evaluate(client,"document.querySelector('.direct-preparation-info').click();document.querySelector('[data-preparation-mode=consoles]').click()");
    assert.ok(await evaluate(client,"return document.querySelector('input[name=console][value=referee]').checked&&document.querySelector('input[name=console][value=referee]').disabled&&!document.querySelector('[data-preparation-save]').hidden"),'Avec consoles réutilise le JA obligatoire et attend l’enregistrement explicite');
    await evaluate(client,"document.querySelector('[data-preparation-mode=solo]').click()");
    assert.equal(await evaluate(client,'return __calls.length'),await evaluate(client,'return __beforePreparation'),'Aides et préparation locale sans appel supplémentaire');
    await evaluate(client,"document.querySelector('#directPreparationStep1 .direct-step-next').click()");
    assert.equal(await evaluate(client,"return [...document.querySelectorAll('.direct-step-toggle')].map(button=>button.getAttribute('aria-expanded')).join('|')"),'false|true|false','Les étapes réduisent la hauteur et le bouton Suivant ouvre les séries');
    {const preparationShot=await client.send('Page.captureScreenshot',{format:'png'});fs.writeFileSync(path.join(output,'preparation-'+width+'.png'),Buffer.from(preparationShot.data,'base64'));}
    await evaluate(client,"document.querySelector('[data-summary-session]').value=document.querySelector('[data-summary-session]').options[2].value;window.__beforeFilter=__calls.length;document.querySelector('[data-summary-session]').dispatchEvent(new Event('change'))");
    assert.equal(await evaluate(client,"return document.querySelectorAll('.direct-admin-program tbody tr').length"),1);assert.equal(await evaluate(client,'return __calls.length'),await evaluate(client,'return __beforeFilter'),'Filtre local sans lecture');
    await evaluate(client,`window.LivePalmesDirectImport.files=async(files,kind)=>{if(kind!=='series')throw Error('Import résultats interdit dans ce bureau');return [1,2].map(number=>({kind:'series',selected:true,event:{eventCode:number===1?'100sf':'200sf',eventLabel:number===1?'100 m Surface':'200 m Surface',sex:'F',phase:'series',date:'2026-11-07',sessionKey:String(number),sessionLabel:number===1?'Matin':'Après-midi'},rows:[{lastName:'EXEMPLE',firstName:'Alice',birthYear:2008,club:'CLUBTEST',series:1,lane:1,entryTime:'01:00.00',selected:true}],source:{type:'pdf',name:files[0].name,hash:__pdfHash},operationKey:'fixture-operation-'+number}));};document.querySelector('#openSeriesImport').click();const transfer=new DataTransfer();transfer.items.add(new File([__pdf],'series.pdf',{type:'application/pdf'}));document.querySelector('#importFiles').files=transfer.files;document.querySelector('#importFiles').dispatchEvent(new Event('change'));`);
    assert.ok(await waitFor(client,"document.querySelector('[data-series-pdf]')&&document.querySelector('[data-import-session]')",5000));assert.equal(await evaluate(client,'return __pickerCount'),1);
    await evaluate(client,"document.querySelector('[data-series-pdf]').checked=true;document.querySelector('[data-series-pdf]').dispatchEvent(new Event('change'));const filter=document.querySelector('[data-import-session]');filter.value=filter.options[1].value;filter.dispatchEvent(new Event('change'))");
    assert.equal(await evaluate(client,"return document.querySelectorAll('[data-group]').length"),1,'Une seule session en aperçu');
    await evaluate(client,"document.querySelector('[data-batch-verify]').click()");assert.ok(await waitFor(client,"!document.querySelector('[data-batch-publish]').disabled",5000));await evaluate(client,"document.querySelector('[data-batch-publish]').click()");assert.ok(await waitFor(client,"__calls.filter(call=>call.action==='publishBatch').length===1&&!LivePalmesDirectAdmin.state.busy",5000));
    assert.equal(await evaluate(client,"return __calls.find(call=>call.action==='publishBatch').groups.length"),1,'Aucune épreuve cachée publiée');assert.equal(await evaluate(client,"return __calls.filter(call=>call.action==='document').length"),0,'Le PDF multisession attend toutes ses épreuves');
    await evaluate(client,"const filter=document.querySelector('[data-import-session]');filter.value=filter.options[2].value;filter.dispatchEvent(new Event('change'));document.querySelector('[data-batch-verify]').click()");assert.ok(await waitFor(client,"!document.querySelector('[data-batch-publish]').disabled",5000));await evaluate(client,"document.querySelector('[data-batch-publish]').click()");assert.ok(await waitFor(client,"__calls.filter(call=>call.action==='document').length===1&&!LivePalmesDirectAdmin.state.busy",5000));
    const request=await evaluate(client,"return __calls.find(call=>call.action==='document')");assert.equal(request.fromSeriesImport,true);assert.equal(request.pdfDataUrl,'data:application/pdf;base64,'+Buffer.from(pdf).toString('base64'));assert.equal(request.sessionKey,'all');assert.equal(await evaluate(client,'return __pickerCount'),1,'Le PDF choisi est réutilisé');
    assert.equal(await evaluate(client,'return document.documentElement.scrollWidth<=innerWidth'),true);let shot=await client.send('Page.captureScreenshot',{format:'png'});fs.writeFileSync(path.join(output,'import-'+width+'.png'),Buffer.from(shot.data,'base64'));
    await evaluate(client,"document.querySelector('#resetDirect').click()");assert.equal(await evaluate(client,"return __calls.filter(call=>call.action==='reset').length"),0,'Annuler ne supprime rien');
    await evaluate(client,"window.__answer='SUPPRIMER';document.querySelector('#resetDirect').click()");assert.ok(await waitFor(client,"document.querySelector('#resumeReset')&&!LivePalmesDirectAdmin.state.busy",5000),'Reprise proposée après coupure');assert.equal(await evaluate(client,'return __server.config.state'),'resetting');
    shot=await client.send('Page.captureScreenshot',{format:'png'});fs.writeFileSync(path.join(output,'reset-pending-'+width+'.png'),Buffer.from(shot.data,'base64'));
    await evaluate(client,"document.querySelector('#resumeReset').click()");assert.ok(await waitFor(client,"document.querySelector('#adminStatus').textContent.includes('Direct réinitialisé')",5000));assert.deepEqual(await evaluate(client,'return __server.config.consoles'),['computer']);assert.equal(await evaluate(client,'return __server.config.state'),'active');assert.equal(await evaluate(client,'return __server.events.length+__server.config.documents.length'),0);assert.equal(await evaluate(client,"return document.querySelectorAll('[data-summary-session],[data-import-session]').length"),0,'Pas de filtre avec aucune session');
    assert.equal(await evaluate(client,'return document.documentElement.scrollWidth<=innerWidth'),true);
  }
  for(const width of [1366,1024,390,320]){
    await client.send('Emulation.setDeviceMetricsOverride',{width,height:900,deviceScaleFactor:1,mobile:width<700});
    await client.send('Page.navigate',{url:baseUrl+'/direct-admin.html?access=single'});assert.ok(await waitFor(client,"document.querySelectorAll('.direct-console-choice').length===2",5000),'Compétition unique ouverte automatiquement');
    assert.equal(await evaluate(client,"return document.querySelector('#directAdminTitle').textContent"),'Mes consoles');assert.deepEqual(await evaluate(client,"return [...document.querySelectorAll('.direct-console-choice>a')].map(a=>new URL(a.href).searchParams.get('role'))"),['referee','speaker']);
    assert.equal(await evaluate(client,"return Boolean(document.querySelector('#openSeriesImport,#resetDirect,#saveSettings,.direct-watch,[data-manage-access]'))"),false,'Aucun outil bureau pour les consoles seules');assert.equal(await evaluate(client,"return __calls.filter(c=>c.action.startsWith('console')||c.action==='grants').length"),0,'Aucun polling privé ni liste des comptes sur l’accueil consoles');
    assert.equal(await evaluate(client,'return document.documentElement.scrollWidth<=innerWidth'),true);let shot=await client.send('Page.captureScreenshot',{format:'png'});fs.writeFileSync(path.join(output,'mes-consoles-'+width+'.png'),Buffer.from(shot.data,'base64'));
    await evaluate(client,"document.querySelector('[data-my-competitions]').click()");assert.ok(await evaluate(client,"return !document.querySelector('#competitionPickerCard').hidden&&!document.querySelector('.direct-console-home')"));
    await client.send('Page.navigate',{url:baseUrl+'/direct-admin.html?access=multiple'});assert.ok(await waitFor(client,"document.querySelectorAll('[data-competition-id]').length===2",5000));assert.equal(await evaluate(client,'return LivePalmesDirectAdmin.state.competitionId'),null);
    await evaluate(client,"window.__beforeSearch=__calls.length;const search=document.querySelector('[data-competition-search]');search.value='evry regional';search.dispatchEvent(new Event('input'))");
    assert.deepEqual(await evaluate(client,"return [...document.querySelectorAll('[data-competition-id]')].map(button=>button.dataset.competitionId)"),['legacy-nap-900002'],'Recherche accent-insensible sur ville et niveau');
    assert.match(await evaluate(client,"return document.querySelector('[data-competition-id]').textContent"),/Direct activé/);
    await evaluate(client,"const search=document.querySelector('[data-competition-search]');search.value='lieu introuvable';search.dispatchEvent(new Event('input'))");
    assert.equal(await evaluate(client,"return document.querySelectorAll('[data-competition-id]').length"),0);assert.match(await evaluate(client,"return document.querySelector('[data-competition-results]').textContent"),/Aucune compétition/);
    assert.equal(await evaluate(client,'return __calls.length'),await evaluate(client,'return __beforeSearch'),'Recherche entièrement locale');
    await evaluate(client,"const search=document.querySelector('[data-competition-search]');search.value='multisession';search.dispatchEvent(new Event('input'));document.querySelector('[data-competition-id]').click()");assert.ok(await waitFor(client,"document.querySelectorAll('.direct-console-choice').length===2",5000));
    await client.send('Page.navigate',{url:baseUrl+'/direct-admin.html?access=single&id=900002'});assert.ok(await waitFor(client,"document.querySelector('#adminStatus').classList.contains('error')",5000));assert.equal(await evaluate(client,"return __calls.filter(c=>c.action==='detail').length"),0,'Un lien non autorisé ne bascule pas silencieusement vers une autre compétition');
    await client.send('Page.navigate',{url:baseUrl+'/direct-admin.html?access=manager'});assert.ok(await waitFor(client,"document.querySelector('[data-manage-access]')",5000));
    assert.equal(await evaluate(client,"return __calls.filter(c=>c.action==='grants').length"),0,'Liste des accès chargée seulement à la demande');assert.equal(await evaluate(client,"return document.querySelector('#competitionWorkspace').textContent.includes('${Object.entries')"),false);
    await evaluate(client,"window.__watchStops=0;LivePalmesDirectAdmin.watcher.stop=()=>__watchStops++;document.querySelector('.bureau-meet-settings').open=true;document.querySelector('[data-manage-access]').click()");assert.ok(await waitFor(client,"document.querySelector('.direct-access-row')",5000));
    assert.equal(await evaluate(client,"return document.querySelector('.direct-access-row').textContent.includes('Camille EXEMPLE')"),true);assert.equal(await evaluate(client,"return document.querySelector('#delegateActive')"),null);assert.equal(await evaluate(client,"return document.querySelector('.direct-access-dialog').scrollWidth<=document.querySelector('.direct-access-dialog').clientWidth"),true,'Dialogue sans débordement horizontal');
    assert.ok(await evaluate(client,"const r=document.querySelector('.direct-access-dialog').getBoundingClientRect();return r.left>=0&&r.right<=visualViewport.width"),'Dialogue contenu dans l’écran '+width+' '+JSON.stringify(await evaluate(client,"const r=document.querySelector('.direct-access-dialog').getBoundingClientRect();return {left:r.left,right:r.right,w:innerWidth,v:visualViewport.width,css:getComputedStyle(document.querySelector('.direct-access-dialog')).width}")));
    shot=await client.send('Page.captureScreenshot',{format:'png'});fs.writeFileSync(path.join(output,'acces-'+width+'.png'),Buffer.from(shot.data,'base64'));
    await evaluate(client,"document.querySelector('[data-access-add]').click();const f=document.querySelector('[data-access-form]');f.elements.email.value='alex@example.test';f.elements.expiry.value='2099-01-01T12:00';f.querySelectorAll('input[name=console]').forEach(input=>input.checked=['referee','speaker'].includes(input.value));f.requestSubmit()");assert.ok(await waitFor(client,"document.querySelectorAll('.direct-access-row').length===2",5000));assert.deepEqual(await evaluate(client,"return __calls.find(c=>c.action==='grant').consoles"),['referee','speaker']);
    await evaluate(client,"document.querySelector('[data-access-edit=\"1\"]').click();const f=document.querySelector('[data-access-form]');f.querySelectorAll('input[name=console]').forEach(input=>input.checked=input.value==='secretary');f.requestSubmit()");assert.ok(await waitFor(client,"document.querySelector('[data-access-form]').hidden&&__grants[1].consoles[0]==='secretary'",5000));
    await evaluate(client,"document.querySelector('[data-access-remove=\"1\"]').click()");assert.ok(await waitFor(client,"document.querySelector('[data-confirm-cancel]')",3000));await evaluate(client,"document.querySelector('[data-confirm-cancel]').click()");assert.equal(await evaluate(client,'return __grants[1].active'),true,'Annulation du retrait sans effet');
    await evaluate(client,"document.querySelector('[data-access-remove=\"1\"]').click()");assert.ok(await waitFor(client,"document.querySelector('[data-confirm-accept]')",3000));await evaluate(client,"document.querySelector('[data-confirm-accept]').click()");assert.ok(await waitFor(client,"__grants[1].active===false&&document.querySelector('[data-access-items]').textContent.includes('Retiré')",5000));assert.equal(await evaluate(client,'return __watchStops'),0,'Gestion des accès sans arrêter la surveillance');
    await evaluate(client,"document.querySelector('[data-access-add]').click();const f=document.querySelector('[data-access-form]');f.elements.manage.value='true';f.elements.manage.dispatchEvent(new Event('change'))");assert.ok(await evaluate(client,"return document.querySelector('[data-access-form] fieldset').hidden"));
    await evaluate(client,'__logout()');assert.ok(await evaluate(client,"return !document.querySelector('.direct-access-dialog')&&!document.querySelector('dialog[open]')&&document.querySelector('#workspace').hidden"),'Déconnexion : dialogue et données privées retirés');
  }
  await client.send('Emulation.setDeviceMetricsOverride',{width:1280,height:950,deviceScaleFactor:1,mobile:false});
  await client.send('Page.navigate',{url:baseUrl+'/direct-admin.html?access=bureau-live'});
  assert.ok(await waitFor(client,"document.querySelector('[data-bureau-tab=settings]')",5000));
  assert.equal(await evaluate(client,"return document.querySelector('.bureau-layout > .direct-watch')!==null"),true,'Bandeau de publication au-dessus des alertes et du suivi');
  assert.ok(await evaluate(client,"const a=document.querySelector('.bureau-main').getBoundingClientRect(),s=document.querySelector('.bureau-monitor').getBoundingClientRect();return a.width>s.width&&a.right<=s.left&&Math.abs(a.top-s.top)<3&&document.querySelector('.bureau-action').textContent.includes('Alice EXEMPLE')"),'Alertes principales à gauche et séries compactes à droite');
  const course=await evaluate(client,"const label=document.querySelector('.bureau-monitor .bureau-course-row strong');return {label:label.textContent,title:label.title||label.closest('summary').title}");
  assert.match(course.label,/100\s+SF/);assert.match(course.title,/100 m Surface/);
  await evaluate(client,"const share=document.querySelector('.bureau-console-access');share.open=true;share.querySelector('[data-console-share=qr]').click()");
  assert.ok(await waitFor(client,"document.querySelector('.direct-console-share[open] canvas:not([hidden])')",5000),'QR actif pour une console autorisée');
  const consoleUrl=new URL(await evaluate(client,"return document.querySelector('.direct-console-share[open] input[type=url]').value"));
  assert.equal(consoleUrl.searchParams.get('id'),'900001');assert.equal(consoleUrl.searchParams.get('role'),'referee');
  await evaluate(client,"document.querySelector('.direct-console-share[open] button').click();document.querySelector('.bureau-console-access').open=false");
  assert.match(await evaluate(client,"return document.querySelector('[data-bureau-tab=settings]').textContent"),/Classements et finales/);
  await clickVisible(client,'.bureau-tools > summary');
  await clickVisible(client,'.bureau-tools [data-bureau-tab=settings]');
  await evaluate(client,"const ranking=document.querySelector('#consoleRankingMode');ranking.value='classified';ranking.dispatchEvent(new Event('change',{bubbles:true}))");
  assert.ok(await waitFor(client,"__calls.some(c=>c.action==='consoleCommand'&&c.command==='rankingMode'&&c.rankingMode==='classified')&&!LivePalmesDirectBureau.instance.state.loading",5000),'Réglage du classement par la commande existante');
  assert.deepEqual(await evaluate(client,"return [...document.querySelector('[data-format]').options].map(option=>option.value)"),['none','a','ab']);
  await evaluate(client,"const format=document.querySelector('[data-format]');format.value='ab';format.dispatchEvent(new Event('input',{bubbles:true}));document.querySelector('[data-console-action=configure]').click()");
  assert.ok(await waitFor(client,"document.querySelector('[data-bureau-tab=finals]')&&!LivePalmesDirectBureau.instance.state.loading",5000),'Finales accessibles dès le premier format actif');
  assert.deepEqual(await evaluate(client,"return __calls.find(c=>c.action==='consoleCommand'&&c.command==='configure').events.map(e=>e.format)"),['ab','none']);
  assert.equal(await evaluate(client,"return document.querySelector('[data-preparation-mode=solo]').disabled"),false,'Le mode reste modifiable avant le démarrage');
  const preparationToggle='.bureau-meet-actions button[aria-expanded]';
  await clickVisible(client,'[aria-controls=directPreparationStep1]');
  await clickVisible(client,preparationToggle);
  assert.equal(await evaluate(client,"return document.querySelector('.direct-preparation').open"),false);
  await clickVisible(client,preparationToggle);
  await clickVisible(client,'[aria-controls=directPreparationStep3]');
  await evaluate(client,"const original=LivePalmesDirectTxt.createRunner;LivePalmesDirectTxt.createRunner=options=>original({...options,interval:30})");
  await clickVisible(client,'[data-watch-folder]');
  assert.ok(await waitFor(client,"document.querySelector('[data-watch-authorize]')",5000));
  assert.equal(await evaluate(client,"return LivePalmesDirectAdmin.watcher.active"),false,'Choisir le dossier ne démarre pas la surveillance');
  await clickVisible(client,'[data-watch-grid]');
  await clickVisible(client,'[data-watch-authorize]');
  await clickVisible(client,'[data-watch-start]');
  assert.ok(await waitFor(client,"LivePalmesDirectAdmin.watcher.active&&document.querySelector('[data-preparation-mode=solo]').disabled",5000));
  await clickVisible(client,'[data-watch-stop]');
  assert.ok(await waitFor(client,"!LivePalmesDirectAdmin.watcher.active&&!document.querySelector('#openSeriesImport').disabled",5000),'Après la pause, les séries peuvent être remplacées');
  assert.equal(await evaluate(client,"return document.querySelector('[data-preparation-mode=solo]').disabled"),true,'Le mode reste verrouillé pendant une pause');
  assert.equal(await evaluate(client,"return __calls.filter(c=>c.action==='publishBatch').length"),0,'Le scénario sans fichiers ne publie aucune donnée fictive');
  assert.equal(await evaluate(client,"return document.querySelector('.direct-preparation').open"),false,'La préparation se replie au lancement');
  assert.ok(await evaluate(client,"return document.querySelector('.bureau-mode-badge')?.textContent.includes('Avec consoles')"),'Mode affiché après le démarrage');
  await evaluate(client,'window.__folderProblem=true');
  await clickVisible(client,'[data-watch-resume]');
  assert.ok(await waitFor(client,"document.querySelector('[data-bureau-watch-alert]:not([hidden])')?.textContent.includes('Coupure réseau fictive')&&!LivePalmesDirectAdmin.watcher.active",5000),'Coupure WinPalme reprise dans les alertes centrales');
  await clickVisible(client,'[data-bureau-watch-detail]');
  assert.equal(await evaluate(client,"return document.activeElement===document.querySelector('.direct-watch')"),true,'Accès direct au diagnostic depuis l’alerte');
  await evaluate(client,'window.__folderProblem=false');
  await clickVisible(client,'[data-watch-resume]');
  assert.ok(await waitFor(client,"LivePalmesDirectAdmin.watcher.active&&document.querySelector('[data-bureau-watch-alert]').hidden",5000));
  await clickVisible(client,'[data-watch-stop]');
  assert.ok(await waitFor(client,"!LivePalmesDirectAdmin.watcher.active&&!document.querySelector('#openSeriesImport').disabled",5000));
  await clickVisible(client,'.bureau-tools > summary');
  await clickVisible(client,'.bureau-meet-settings > summary');
  await evaluate(client,"document.querySelector('#publicVisible').value='false'");
  await clickVisible(client,'#saveSettings');
  assert.ok(await waitFor(client,"__calls.some(c=>c.action==='settings')&&!LivePalmesDirectAdmin.state.busy",5000));
  const settingsRequest=await evaluate(client,"return __calls.find(c=>c.action==='settings')");
  assert.equal(settingsRequest.publicVisible,false,'Les réglages généraux s’appliquent après la pause');
  assert.deepEqual(settingsRequest.consoles.sort(),['computer','referee','secretary','speaker'],'Les réglages généraux conservent le mode verrouillé');
  await evaluate(client,'window.__beforeBureauReload=true');
  await client.send('Page.reload');
  assert.ok(await waitFor(client,"!window.__beforeBureauReload&&document.querySelector('[data-preparation-mode=solo]')?.disabled&&document.querySelector('.bureau-tools #resetDirect')",10000),'Le nouveau document conserve le verrou et la commande de remise à zéro');
  await clickVisible(client,'.bureau-tools > summary');
  await clickVisible(client,'.bureau-meet-settings > summary');
  await evaluate(client,"window.__answer='SUPPRIMER'");
  await clickVisible(client,'#resetDirect');
  assert.ok(await waitFor(client,"document.querySelector('#resumeReset')&&!LivePalmesDirectAdmin.state.busy",5000));
  await evaluate(client,"document.querySelector('#resumeReset').click()");
  assert.ok(await waitFor(client,"document.querySelector('[data-preparation-mode=solo]')?.disabled===false",5000),'Une RAZ complète permet une nouvelle préparation');
  assert.deepEqual(await evaluate(client,"return __server.config.consoles"),['computer','referee','speaker','secretary'],'La RAZ conserve les droits et consoles configurées');
  await client.send('Page.navigate',{url:baseUrl+'/direct-admin.html?access=bureau-published'});
  assert.ok(await waitFor(client,"document.querySelector('[data-preparation-mode=solo]')?.disabled",5000),'Les résultats existants verrouillent le mode même sans lancement sur le poste');
  assert.deepEqual(browser.client.events.filter(event=>event.method==='Runtime.exceptionThrown').map(event=>event.params.exceptionDetails.text),[]);
  console.log('Bureau Direct : import par session, RAZ et reprise, liens et QR, classement et finales, alertes et suivi, verrouillage après lancement et rechargement. Contrôles sur fixtures uniquement.');
}finally{browser?.cleanup();server.close();}})().catch(error=>{console.error(error);process.exitCode=1;});
