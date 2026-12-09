'use strict';
const assert=require('node:assert/strict');
const XLSX=require('../performances/public/vendor/xlsx.full.min.js');
const {startStaticServer,launchBrowser,evaluate,waitFor}=require('../tools/capture-portal-design');
const {roster}=require('../functions/nap-direct-club-standings');

function workbook(sheets){
  const book=XLSX.utils.book_new();
  for(const [name,rows] of Object.entries(sheets))XLSX.utils.book_append_sheet(book,XLSX.utils.aoa_to_sheet(rows),name);
  return XLSX.write(book,{type:'base64',bookType:'xlsx'});
}

function install({validWorkbook,mastersWorkbook,invalidWorkbook}){
  const competition={id:'legacy-nap-900001',name:'Championnat des clubs fictif',level:'national',date:'2026-12-12',endDate:'2026-12-13',city:'Dijon',poolLength:50};
  const relay={id:'relay-w',phase:'series',sex:'F',eventCode:'6x50sf',eventLabel:'Relais 6 × 50 m Surface',
    sessionKey:'1',sessionLabel:'Session 1',publication:{series:true,results:false}};
  const data={competition,events:[relay],entries:[],selectedEventId:null,permissions:{manage:true,delegate:false,roles:['computer']},config:{state:'active',publicVisible:true,consoles:['computer'],version:1,revision:1,documents:[]}};
  const initial=()=>({enabled:false,visible:false,roster:null,publication:null,calculation:null});
  const saved=JSON.parse(sessionStorage.getItem('direct-standings-fixture')||'null');
  const divisions=saved?.divisions||{clubs:initial(),masters:initial()};
  let version=saved?.version||1;
  const status=division=>{
    const {publication}=division;
    return structuredClone({...division,version,publication:publication&&{updatedAt:publication.updatedAt,completeEvents:publication.completeEvents}});
  };
  function save(){sessionStorage.setItem('direct-standings-fixture',JSON.stringify({divisions,version}));}
  window.__fixture={calls:[],reads:[],errors:[],divisions};
  __fixture.advanceVersion=()=>{version++;};
  window.addEventListener('error',event=>__fixture.errors.push(event.message));
  window.addEventListener('unhandledrejection',event=>__fixture.errors.push(String(event.reason)));

  function api(request){
    __fixture.calls.push(structuredClone(request));
    const {action,mode,command}=request;
    if(action==='list')return {items:[competition,{...competition,id:'legacy-nap-900002',level:'regional',name:'Course régionale fictive'}]};
    if(action==='detail')return request.competitionId==='900002'?{...data,competition:{...competition,id:'legacy-nap-900002',level:'regional'}}:structuredClone(data);
    if(action==='consoleSnapshot'){
      return {...structuredClone(data),configVersion:1,revision:1,workflow:{alerts:[],history:[],races:{},lanes:8,rankingMode:'scratch'},finalOptions:[]};
    }
    if(action!=='clubStandings')throw Error('Appel de test imprévu : '+action);
    const division=divisions[mode];
    if(!division)throw Error('Classement inconnu dans la fixture');
    if(command==='read')return status(division);
    if(request.version!==version)throw Object.assign(Error('Version de classement périmée'),{code:'functions/aborted'});
    if(command==='configure'){
      division.enabled=request.enabled;
      if(!division.enabled)division.visible=false;
    }
    else if(command==='roster'){
      if(!division.roster&&!division.publication)division.visible=true;
      division.roster=request.roster;
      const masters=mode==='masters',id=masters?'masters':'dijon',name=masters?'Palmes Masters Exemple':'Dijon Palmes Exemple',points=masters?501:198;
      const team={id,club:name,label:masters?'Mixte A':'Femmes A',sex:masters?'X':'F',rank:1,points,incomplete:false,
        members:[{name:'EXEMPLE Alice',points:101,results:[{eventLabel:'100 m Surface',rank:1,time:'59.00',points:101}]}],
        relays:[{eventLabel:'Relais Surface',rank:1,time:'03:00.00',points:97,members:['EXEMPLE Alice','EXEMPLE Béatrice']}]};
      division.calculation={mode,completeEvents:1,totalEvents:1,issues:[],teams:[team],
        general:masters?[]:[{id,club:name,rank:1,points,men:null,women:team}]};
    }else if(command==='publish'){
      if(!division.publication)division.visible=true;
      division.publication={...division.calculation,updatedAt:'2026-12-12T12:00:00Z'};
    }else if(command==='visibility')division.visible=request.visible;
    else throw Error('Commande de test imprévue : '+command);
    version++;
    save();
    return status(division);
  }
  const user={uid:'bureau-fixture'};
  window.firebase={apps:[{}],auth:()=>({currentUser:user,onAuthStateChanged:callback=>queueMicrotask(()=>callback(user)),signOut:async()=>{}}),
    app:()=>({functions:()=>({httpsCallable:()=>async request=>({data:api(request)})})})};

  window.fetch=async input=>{
    const params=new URL(input,location.href).searchParams;
    if(params.get('action')==='records')return {ok:true,json:async()=>({data:{records:[],franceRecords:[]}})};
    if(params.get('action')!=='direct')throw Error('Lecture publique de test imprévue');
    const view=params.get('view')||'default';
    __fixture.reads.push(view);
    const available=Object.keys(divisions).filter(mode=>divisions[mode].enabled&&divisions[mode].visible&&(divisions[mode].publication||divisions[mode].roster));
    const visibleStandings=Object.fromEntries(available.map(mode=>[mode,divisions[mode].publication||{kind:'roster',teams:divisions[mode].roster.teams}]));
    const out=view==='standings'?{source:'nap',standings:visibleStandings}:{source:'nap',...data,standingsAvailable:available};
    return {ok:true,json:async()=>structuredClone(out)};
  };
  window.__chooseRoster=format=>{
    const books={clubs:validWorkbook,masters:mastersWorkbook,invalid:invalidWorkbook};
    const bytes=Uint8Array.from(atob(books[format]),char=>char.charCodeAt(0));
    const selection=new DataTransfer();
    selection.items.add(new File([bytes],format+'.xlsx',{type:'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'}));
    const input=document.querySelector('[data-standings-file]');
    input.files=selection.files;
    input.dispatchEvent(new Event('change',{bubbles:true}));
  };
}

async function click(client,selector){
  const activated=await evaluate(client,[
    'const control=document.querySelector('+JSON.stringify(selector)+');',
    'if(!control||control.disabled||!control.getClientRects().length)return false;',
    'control.click();return true;'
  ].join(''));
  assert.ok(activated,'Commande visible et accessible : '+selector);
}

async function main(){
  const validWorkbook=workbook({
    Équipes:[
      ['Club','Équipe','Titulaires','Remplaçant'],
      ['PAN','Femmes A','EXEMPLE Alice / EXEMPLE Béatrice / EXEMPLE Charlotte / EXEMPLE Diane / EXEMPLE Farah / EXEMPLE Gabrielle','EXEMPLE Emma']
    ],
    Individuels:[
      ['Club','Nageur','Rôle','Équipe','Course','Temps','Hors concours'],
      ['PAN','EXEMPLE Alice','Titulaire','Femmes A','100sf','00:59.00','Non'],
      ['PAN','EXEMPLE Béatrice','Titulaire','Femmes A','100sf','01:00.00','Non']
    ],
    Relais:[
      ['Club','Équipe','Relais','Temps','Relayeur 1','Relayeur 2','Relayeur 3','Relayeur 4','Relayeur 5','Relayeur 6'],
      ['PAN','Femmes A','6x50sf','03:00.00','EXEMPLE Alice','EXEMPLE Béatrice','EXEMPLE Charlotte','EXEMPLE Diane','EXEMPLE Emma','EXEMPLE Farah']
    ]
  });
  const mastersWorkbook=workbook({
    Équipes:[['Club','Équipe','Titulaires','Remplaçant'],['PAN','Mixte A','EXEMPLE Hugo / EXEMPLE Isabelle / EXEMPLE Jules / EXEMPLE Karine','']],
    Individuels:[['Club','Nageur','Rôle','Équipe','Course','Temps','Hors concours'],['PAN','EXEMPLE Hugo','Titulaire','Mixte A','100sf','01:06.00','Non']],
    Relais:[['Club','Équipe','Relais','Temps','Relayeur 1','Relayeur 2','Relayeur 3','Relayeur 4'],['PAN','Mixte A','4x50sf','02:00.00','EXEMPLE Hugo','EXEMPLE Isabelle','EXEMPLE Jules','EXEMPLE Karine']]
  });
  const invalidWorkbook=workbook({Documentation:[['Autre document'],['Contenu sans composition']]});
  const {server,baseUrl}=await startStaticServer();
  let browser;
  try{
    browser=await launchBrowser();
    const client=browser.client;
    const adminUrl=baseUrl+'/direct-admin.html?id=900001';
    const publicUrl=baseUrl+'/direct.html?id=900001';
    await client.send('Page.addScriptToEvaluateOnNewDocument',{source:'('+install.toString()+')('+JSON.stringify({validWorkbook,mastersWorkbook,invalidWorkbook})+')'});
    await client.send('Emulation.setDeviceMetricsOverride',{width:1280,height:950,deviceScaleFactor:1,mobile:false});

    await client.send('Page.navigate',{url:publicUrl});
    assert.ok(await waitFor(client,"window.LivePalmesDirectPublic?.state.data&&!LivePalmesDirectPublic.state.loading",5000));
    assert.ok(await evaluate(client,"return document.querySelector('#directClubStandingsButton').hidden&&!document.querySelector('#calendarLink').hidden"));
    await client.send('Page.navigate',{url:adminUrl});
    assert.ok(await waitFor(client,"document.querySelector('[data-club-standings-open]')",5000));
    assert.equal(await evaluate(client,"return __fixture.calls.filter(c=>c.action==='clubStandings').length"),0,'Aucune lecture du classement à l’ouverture du bureau');
    await click(client,'[data-club-standings-open]');
    assert.ok(await waitFor(client,"document.querySelector('#directClubStandingsAdmin[open] [data-standings-enable]:not(:disabled)')",5000));
    assert.equal(await evaluate(client,"return document.querySelector('[data-standings-visible]').disabled"),true,'Pas de visibilité publique avant une première édition');
    await click(client,'[data-standings-enable]');
    assert.ok(await waitFor(client,"__fixture.divisions.clubs.enabled&&document.querySelector('[data-standings-file]:not(:disabled)')",5000));
    assert.equal(await evaluate(client,"return __fixture.divisions.masters.enabled"),false,'Les modes Clubs et Masters sont indépendants');

    await click(client,'[data-standings-add]');
    await evaluate(client,`const form=document.querySelector('[data-standings-editor]');
      form.elements.club.value='SANS';form.elements.label.value='Femmes 1';
      form.elements.members.value='ESSAI Alice\\nESSAI Béatrice\\nESSAI Charlotte\\nESSAI Diane';
      form.elements.reserve.value='ESSAI Alice';form.querySelector('details').open=true;form.elements['relay-6x50sf'].value='03:15.00';`);
    await click(client,'[data-standings-editor] button[type=submit]');
    assert.ok(await waitFor(client,"document.querySelector('[data-standings-editor] .direct-status.error')?.textContent.includes('une seule fois')",5000));
    assert.equal(await evaluate(client,"return __fixture.calls.filter(c=>c.command==='roster').length"),0);
    await evaluate(client,"document.querySelector('[data-standings-editor] [name=reserve]').value='ESSAI Ève';__fixture.advanceVersion();");
    await click(client,'[data-standings-editor] button[type=submit]');
    assert.ok(await waitFor(client,"__fixture.divisions.clubs.roster&&!document.querySelector('[data-standings-editor]')",5000));
    const entered=roster(await evaluate(client,'return __fixture.divisions.clubs.roster'),'clubs');
    assert.equal(entered.teams[0].reserve.name,'ESSAI Ève');
    assert.equal(entered.teams[0].relays[0].entryTime,'03:15.00');
    const requestsAfterManual=await evaluate(client,"return __fixture.calls.filter(c=>c.command==='roster').length");
    assert.equal(requestsAfterManual,2,'Une saisie peut être réessayée après une publication concurrente de résultats');

    await evaluate(client,"__chooseRoster('invalid')");
    assert.ok(await waitFor(client,"document.querySelector('#directClubStandingsAdmin .direct-status.error')?.textContent.includes('Équipes')",5000));
    assert.equal(await evaluate(client,"return __fixture.calls.filter(c=>c.command==='roster').length"),requestsAfterManual,'Fichier hors format sans mise à jour');
    await evaluate(client,"__chooseRoster('clubs')");
    assert.ok(await waitFor(client,"document.querySelector('#directClubStandingsAdmin [data-standings-confirm]:not(:disabled)')?.getClientRects().length",5000),'Aperçu XLSX prêt à confirmer');
    assert.equal(await evaluate(client,"return __fixture.calls.filter(c=>c.command==='roster').length"),requestsAfterManual,'L’aperçu reste local');
    await click(client,'[data-standings-confirm]');
    assert.ok(await waitFor(client,"__fixture.divisions.clubs.roster&&document.querySelector('[data-standings-publish]:not(:disabled)')",5000),'Composition enregistrée explicitement');
    const saved=await evaluate(client,"return __fixture.calls.find(c=>c.roster?.name==='clubs.xlsx')");
    assert.equal(saved.mode,'clubs');
    assert.equal(saved.roster.name,'clubs.xlsx');
    assert.equal(saved.roster.teams.length,1);
    assert.equal(saved.roster.teams[0].club,'PAN');
    assert.equal(saved.roster.teams[0].members.length,6);
    assert.equal(saved.roster.teams[0].relays.length,1);
    assert.equal(saved.roster.teams[0].individuals.length,2);
    await click(client,'[data-standings-team="0"] > summary');
    await click(client,'[data-standings-edit="0"]');
    await evaluate(client,`const form=document.querySelector('[data-standings-editor]');
      form.elements.members.value=form.elements.members.value.replace('EXEMPLE Gabrielle','EXEMPLE Emma');
      form.elements.reserve.value='EXEMPLE Gabrielle';`);
    await click(client,'[data-standings-editor] button[type=submit]');
    assert.ok(await waitFor(client,"__fixture.divisions.clubs.roster.teams[0].reserve.name==='EXEMPLE Gabrielle'&&!document.querySelector('[data-standings-editor]')",5000));
    const updated=roster(await evaluate(client,'return __fixture.divisions.clubs.roster'),'clubs');
    assert.ok(updated.teams[0].members.some(member=>member.name==='EXEMPLE Emma'));
    assert.deepEqual(updated.teams[0].relays,saved.roster.teams[0].relays);
    assert.deepEqual(updated.teams[0].individuals,saved.roster.teams[0].individuals);
    assert.equal(await evaluate(client,'return __fixture.divisions.clubs.publication'),null,'La saisie ne publie pas une édition');
    await client.send('Page.navigate',{url:publicUrl});
    assert.ok(await waitFor(client,"!document.querySelector('#directClubStandingsButton').hidden",5000));
    assert.equal(await evaluate(client,"return __fixture.reads.includes('standings')"),false);
    await click(client,'#directClubStandingsButton');
    assert.ok(await waitFor(client,"document.querySelector('.direct-roster-team')",5000));
    await click(client,'.direct-roster-team > summary');
    for(const width of [390,1280]){
      await client.send('Emulation.setDeviceMetricsOverride',{width,height:950,deviceScaleFactor:1,mobile:false});
      const text=await evaluate(client,"return document.querySelector('#directClubStandingsPublic').innerText");
      assert.match(text,/Équipes engagées/);assert.match(text,/EXEMPLE Emma/);assert.match(text,/Remplaçant\s+EXEMPLE Gabrielle/);
      assert.doesNotMatch(text,/\bpts\b|Classement provisoire|clubs\.xlsx/);
    }
    await client.send('Page.navigate',{url:adminUrl});
    assert.ok(await waitFor(client,"document.querySelector('[data-club-standings-open]')",5000));
    await click(client,'[data-club-standings-open]');
    assert.ok(await waitFor(client,"document.querySelector('[data-standings-publish]:not(:disabled)')",5000));
    await click(client,'[data-standings-publish]');
    assert.ok(await waitFor(client,"__fixture.divisions.clubs.publication&&document.querySelector('[data-standings-visible]').checked&&!document.querySelector('[data-standings-visible]').disabled",5000),'La première édition confirme l’ouverture du classement public');
    await click(client,'[data-standings-visible]');
    assert.ok(await waitFor(client,"!__fixture.divisions.clubs.visible&&document.querySelector('[data-standings-mode=masters]:not(:disabled)')",5000),'L’édition peut être masquée avant de revenir aux réglages');
    await click(client,'[data-standings-mode=masters]');
    assert.ok(await waitFor(client,"__fixture.calls.some(c=>c.command==='read'&&c.mode==='masters')&&!document.querySelector('[data-standings-enable]').checked&&!document.querySelector('[data-standings-enable]').disabled",5000));
    assert.equal(await evaluate(client,"return document.querySelector('[data-standings-visible]').disabled"),true);
    await click(client,'[data-standings-enable]');
    assert.ok(await waitFor(client,"__fixture.divisions.masters.enabled&&document.querySelector('[data-standings-file]:not(:disabled)')",5000));
    await evaluate(client,"__chooseRoster('clubs')");
    assert.ok(await waitFor(client,"document.querySelector('#directClubStandingsAdmin .direct-status.error')?.textContent.includes('Clubs Masters')",5000),'Un export Clubs ne remplace jamais une composition Masters');
    await evaluate(client,"__chooseRoster('masters')");
    assert.ok(await waitFor(client,"document.querySelector('[data-standings-confirm]:not(:disabled)')",5000));
    await click(client,'[data-standings-confirm]');
    assert.ok(await waitFor(client,"__fixture.divisions.masters.roster&&document.querySelector('[data-standings-publish]:not(:disabled)')",5000));
    assert.equal(await evaluate(client,"return __fixture.divisions.masters.roster.teams[0].members.length"),4);
    await click(client,'[data-standings-publish]');
    assert.ok(await waitFor(client,"__fixture.divisions.masters.publication&&document.querySelector('[data-standings-mode=clubs]:not(:disabled)')",5000));
    await click(client,'[data-standings-mode=clubs]');
    assert.ok(await waitFor(client,"document.querySelector('[data-standings-enable]').checked&&!document.querySelector('[data-standings-visible]').disabled",5000));

    await click(client,'[data-standings-visible]');
    assert.ok(await waitFor(client,"__fixture.divisions.clubs.visible",5000),'Affichage public enregistré séparément');
    await evaluate(client,"localStorage.setItem('livepalmes-direct-club:legacy-nap-900001','Dijon Palmes Exemple_2')");
    await client.send('Page.navigate',{url:publicUrl});
    assert.ok(await waitFor(client,"document.querySelector('#directClubStandingsButton:not([hidden]):not(:disabled)')&&!LivePalmesDirectPublic.state.loading",5000));
    assert.deepEqual(await evaluate(client,"return __fixture.reads.filter(view=>view==='standings')"),[],'La page publique ne charge pas les classements avant le clic');
    assert.ok(await evaluate(client,"return document.querySelector('.direct-header-actions #directClubStandingsButton').textContent==='Classements'&&document.querySelector('#calendarLink').hidden"));
    await click(client,'#directClubStandingsButton');
    assert.ok(await waitFor(client,"document.querySelector('#directClubStandingsPublic[open]')?.textContent.includes('Dijon Palmes Exemple')",5000));
    assert.deepEqual(await evaluate(client,"return __fixture.reads.filter(view=>view==='standings')"),['standings'],'Un seul chargement groupé');
    assert.match(await evaluate(client,"return document.querySelector('#directClubStandingsPublic').textContent"),/198/);
    assert.deepEqual(await evaluate(client,"return [...document.querySelectorAll('[data-standings-category]')].map(tab=>tab.textContent)"),['Général clubs','Hommes','Femmes','Masters']);
    assert.equal(await evaluate(client,"return document.querySelector('.direct-standings-mine > summary strong')?.innerText"),'Dijon Palmes Exemple');
    assert.equal(await evaluate(client,"return getComputedStyle(document.querySelector('.direct-standings-mine')).borderInlineStartWidth"),'3px');
    await click(client,'[data-standings-category=men]');
    await click(client,'[data-standings-category=women]');
    await click(client,'#directClubStandingsPublic .direct-standings-team > summary');
    await click(client,'#directClubStandingsPublic .direct-standings-person > summary');
    assert.match(await evaluate(client,"return document.querySelector('#directClubStandingsPublic details[open] .direct-table-wrap').textContent"),/100 m Surface/);
    assert.equal(await evaluate(client,"return document.querySelector('.direct-standings-mine > summary strong')?.innerText"),'Dijon Palmes Exemple · Femmes A');
    assert.equal(await evaluate(client,"return getComputedStyle(document.querySelector('[data-standings-category=women]')).backgroundColor"),'rgb(190, 24, 93)');
    await client.send('Emulation.setDeviceMetricsOverride',{width:320,height:740,deviceScaleFactor:1,mobile:true});
    assert.ok(await evaluate(client,`return [...document.querySelectorAll('.direct-contributions')].every(table=>{
      const points=table.querySelector('.contribution-points'),event=table.querySelector('.contribution-event');
      const time=table.querySelector('.contribution-time'),row=points.getBoundingClientRect();
      return points.innerText.startsWith('+')&&points.innerText.endsWith(' pts')&&row.width>0&&row.right<=window.innerWidth&&
        Math.abs(row.top-event.getBoundingClientRect().top)<3&&time.getBoundingClientRect().top>=row.bottom&&
        table.parentElement.scrollWidth===table.parentElement.clientWidth;
    })`),'Épreuve et points sur la première ligne, temps et place en dessous, en individuel et en relais');
    await click(client,'[data-standings-category=masters]');
    assert.match(await evaluate(client,"return document.querySelector('#directClubStandingsPublic').textContent"),/Palmes Masters Exemple.*501/);
    assert.equal(await evaluate(client,"return document.querySelector('.direct-standings-mine')"),null);
    assert.deepEqual(await evaluate(client,"return __fixture.reads.filter(view=>view==='standings')"),['standings'],'Les catégories et le détail se consultent localement');
    assert.deepEqual(await evaluate(client,'return __fixture.errors'),[]);

    await client.send('Emulation.setDeviceMetricsOverride',{width:390,height:900,deviceScaleFactor:1,mobile:true});
    await client.send('Page.navigate',{url:adminUrl});
    assert.ok(await waitFor(client,"document.querySelector('[data-club-standings-open]')",5000));
    await click(client,'[data-club-standings-open]');
    assert.ok(await waitFor(client,"document.querySelector('[data-standings-visible]')?.checked&&!document.querySelector('[data-standings-visible]').disabled",5000),'Visibilité conservée à la réouverture');
    assert.ok(await evaluate(client,"const dialog=document.querySelector('#directClubStandingsAdmin'),box=dialog.getBoundingClientRect();return box.left>=0&&box.right<=visualViewport.width&&document.documentElement.scrollWidth<=innerWidth"),'Réglages utilisables sur mobile');
    await click(client,'[data-standings-visible]');
    assert.ok(await waitFor(client,"!__fixture.divisions.clubs.visible",5000),'Masquage de l’édition sans effacer sa composition');
    await client.send('Page.navigate',{url:publicUrl});
    assert.ok(await waitFor(client,"window.LivePalmesDirectPublic?.state.data&&!LivePalmesDirectPublic.state.loading",5000));
    assert.ok(await evaluate(client,"return document.querySelector('.direct-header-actions #directClubStandingsButton').textContent==='Classements'&&document.querySelector('#calendarLink').hidden"));
    await click(client,'#directClubStandingsButton');
    assert.ok(await waitFor(client,"document.querySelector('#directClubStandingsPublic[open] [data-standings-category=masters]')",5000));
    assert.deepEqual(await evaluate(client,"return [...document.querySelectorAll('#directClubStandingsPublic [data-standings-category]')].map(button=>button.dataset.standingsCategory)"),['masters'],'Masquer les Clubs laisse publics les seuls Masters');
    assert.doesNotMatch(await evaluate(client,"return document.querySelector('#directClubStandingsPublic').textContent"),/Dijon Palmes Exemple/);
    assert.deepEqual(await evaluate(client,'return __fixture.errors'),[]);

    await client.send('Page.navigate',{url:baseUrl+'/direct-admin.html?id=900002'});
    assert.ok(await waitFor(client,"document.querySelector('#saveSettings')",5000));
    assert.equal(await evaluate(client,"return Boolean(document.querySelector('[data-club-standings-open]'))"),false,'Aucune option classements pour une compétition régionale');
    assert.deepEqual(await evaluate(client,'return __fixture.errors'),[]);
    console.log('Classements Direct navigateur : compositions XLSX, modes distincts, édition, visibilité, affichage public à la demande et mobile vérifiés sur fixtures.');
  }finally{browser?.cleanup();server.closeAllConnections();server.close();}
}

main().catch(error=>{console.error(error);process.exitCode=1;});
