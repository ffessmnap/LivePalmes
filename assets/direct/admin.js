(function(global){
  'use strict';
  const env=global.LivePalmesEnvironment;env.assertSafe();
  if(!firebase.apps.length)firebase.initializeApp(env.firebaseConfig);
  const auth=firebase.auth(),service=firebase.app().functions(env.functionsRegion),rpc=service.httpsCallable('manageLivePalmesDirect');
  const esc=value=>String(value??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
  const $=id=>document.getElementById(id),roles={computer:'Bureau des performances',live:'Live',speaker:'Speaker',referee:'Juge arbitre',video:'Juge vidéo',secretary:'Secrétariat'};
  let watcher=null,documents=null,resetController=null,accessPanel=null,consoleHome=null,preparation=null;
  function stopAccess(){global.LivePalmesDirectClubStandingsAdmin?.close();accessPanel?.stop();accessPanel=null;consoleHome?.stop();consoleHome=null;}
  function identity(){return {id:state.competitionId,uid:auth.currentUser?.uid,busy:state.busy};}
  const state={competitionId:null,data:null,competitions:[],groups:[],busy:false,receipt:null,request:0,summarySession:'all',importSession:'all',archiveCorrection:false};
  const requestedSeason=Number(new URLSearchParams(location.search).get('season'));
  $('season').value=String(Number.isInteger(requestedSeason)&&requestedSeason>=1901&&requestedSeason<=2101
    ?requestedSeason:new Date().getFullYear()+(new Date().getMonth()>=8?1:0));
  if(env.isTest){const badge=document.createElement('div');badge.className='direct-test';badge.textContent='Environnement TEST · publications séparées de la PROD';document.body.prepend(badge);}
  function status(message,error=false){$('adminStatus').textContent=message;$('adminStatus').classList.toggle('error',error);}
  async function call(action,data={}){const id=data.competitionId??state.competitionId,uid=auth.currentUser?.uid;try{const archiveCorrection=state.archiveCorrection&&['watchContext','previewBatch','publishBatch','document'].includes(action);const result=await rpc({action,competitionId:state.competitionId,...data,...(archiveCorrection?{archiveCorrection:true}:{})});return result.data;}catch(error){if(String(id)===String(state.competitionId)&&uid===auth.currentUser?.uid&&['archived','disabled','resetting'].includes(error.details?.directState)&&state.data?.config?.state==='active'){watcher?.stop();state.archiveCorrection=false;void loadDetail().catch(()=>status(error.message,true));}throw error;}}
  async function action(task){if(state.busy)return;watcher?.stop();state.busy=true;const uid=auth.currentUser?.uid,controls=[...document.querySelectorAll('button')].map(button=>({button,disabled:button.disabled}));controls.forEach(({button})=>button.disabled=true);try{await task();}catch(error){if(auth.currentUser?.uid===uid)status(error.message||'Action impossible. Actualiser avant de réessayer.',true);}finally{state.busy=false;controls.forEach(({button,disabled})=>{if(button.isConnected)button.disabled=disabled;});}}
  async function loadList(autoOpen=true){
    const uid=auth.currentUser?.uid,year=Number($('season').value),result=await call('list',{year});if(auth.currentUser?.uid!==uid||Number($('season').value)!==year)return;
    state.competitions=result.items;
    $('competitionSelect').innerHTML='<option value="">Choisir une compétition</option>'+result.items.map(e=>`<option value="${esc(e.id)}">${esc(e.date)} · ${esc(e.name)}</option>`).join('');
    global.LivePalmesDirectAccess.competitions($('myCompetitions'),result.items,selectCompetition);
    if(state.competitionId)$('competitionSelect').value='legacy-nap-'+state.competitionId;
    status(`${result.items.length} compétition(s) accessible(s).`);
    const requested=new URLSearchParams(location.search).get('id'),requestedId=requested&&'legacy-nap-'+requested;
    if(!state.competitionId&&autoOpen){if(requestedId&&result.items.some(item=>item.id===requestedId))selectCompetition(requestedId);else if(!requested&&result.items.length===1)selectCompetition(result.items[0].id);else if(requested)status('Cette compétition n’est pas accessible avec ce compte.',true);}
  }
  function selectCompetition(value){$('competitionSelect').value=value;$('competitionSelect').dispatchEvent(new Event('change'));}
  async function loadDetail(eventId){const version=++state.request,id=state.competitionId,uid=auth.currentUser?.uid;const result=await call('detail',{eventId});if(version!==state.request||id!==state.competitionId||uid!==auth.currentUser?.uid)return;state.data=result;render();status('');}
  function showCompetitionPicker(){watcher?.stop();$('competitionPickerCard').hidden=false;($('myCompetitions').querySelector('[data-competition-search]')||$('competitionSelect')).focus();}
  function renderAttachment(data){
    const {competition,linkedCompetitionId,linkedCompetition,permissions}=data;
    const workspace=$('competitionWorkspace');
    async function changeLink(command,targetCompetitionId,message){
      const {id,uid}=identity();
      if(!await global.LivePalmesDirectConfirm.ask(message)||id!==state.competitionId||uid!==auth.currentUser?.uid)return;
      await call(command,{targetCompetitionId,operationKey:crypto.randomUUID(),...(command==='detach'?{attachmentKey:data.attachmentKey}:{})});
      if(id!==state.competitionId||uid!==auth.currentUser?.uid)return;
      await loadDetail();
      status(command==='attach'?'Direct rattaché.':'Rattachement retiré.');
    }
    if(linkedCompetitionId){
      const targetName=linkedCompetition?.name||'Compétition '+linkedCompetitionId;
      const targetDate=linkedCompetition?.date||competition.date;
      const targetSeason=Number(targetDate.slice(0,4))+(targetDate.slice(5,7)>='09'?1:0);
      workspace.innerHTML=`
        <section class="direct-card">
          <h2>${esc(competition.name)}</h2>
          <p>Cette fiche partage le Direct de <strong>${esc(targetName)}</strong>.</p>
          <div class="direct-actions">
            ${linkedCompetition?.direct?.url?`<a href="direct.html?id=${esc(linkedCompetitionId)}" target="_blank" rel="noopener">Ouvrir la page publique</a>`:''}
            ${linkedCompetition?`<a href="direct-admin.html?id=${esc(linkedCompetitionId)}&amp;season=${targetSeason}">Ouvrir son bureau</a>`:''}
            <button type="button" class="secondary" id="changeCompetition">Changer de compétition</button>
            ${permissions.canAttach?'<button type="button" class="secondary" id="detachDirect">Retirer le rattachement</button>':''}
          </div>
        </section>`;
      $('changeCompetition').onclick=showCompetitionPicker;
      $('detachDirect')?.addEventListener('click',()=>action(()=>changeLink('detach',linkedCompetitionId,'Retirer le lien vers le Direct de '+targetName+' pour cette fiche ?')));
      return;
    }
    if(!permissions.canAttach||data.config)return;
    const sourceId='legacy-nap-'+state.competitionId;
    const targets=state.competitions.filter(item=>item.id!==sourceId&&item.level==='national'
      &&item.direct?.state==='active'&&!item.direct.linkedCompetitionId&&!item.canceled
      &&item.date<=competition.date&&(item.endDate||item.date)>=(competition.endDate||competition.date));
    const section=document.createElement('section');
    section.className='direct-card';
    const options=targets.map(item=>`<option value="${esc(item.id)}">${esc(item.name)} · ${esc(global.LivePalmesDirectPresentation.dateRange(item.date,item.endDate))}</option>`).join('');
    section.innerHTML=`
      <details>
        <summary>Rattacher à un Direct existant</summary>
        ${targets.length?`
          <div class="direct-toolbar">
            <label>Compétition qui pilote le Direct
              <select id="attachDirectTarget"><option value="">Choisir une compétition</option>${options}</select>
            </label>
            <button type="button" id="attachDirect" disabled>Rattacher</button>
          </div>
          <p class="direct-note">Cette fiche ouvrira la même page publique. Les séries et les résultats se gèrent depuis le bureau déjà activé.</p>
        `:'<p class="direct-note">Activez d’abord le Direct sur une compétition nationale couvrant les dates de cette fiche.</p>'}
      </details>`;
    workspace.append(section);
    const select=$('attachDirectTarget');
    if(!select)return;
    select.onchange=()=>$('attachDirect').disabled=!select.value;
    $('attachDirect').onclick=()=>action(async()=>{
      const target=targets.find(item=>item.id===select.value);
      if(target)await changeLink('attach',Number(target.id.replace(/^legacy-nap-/,'')),'Rattacher la fiche '+competition.name+' au Direct de '+target.name+' ?');
    });
  }
  function render(){const page=$('competitionWorkspace').closest('.direct-admin');if(page)page.dataset.resultsRunning='false';preparation=null;stopAccess();global.LivePalmesDirectAdminConsoles?.stop();watcher?.reset();const data=state.data;if(!data)return;const {competition,config,permissions}=data;if(config?.state!=='archived')state.archiveCorrection=false;$('competitionPickerCard').hidden=true;
    if(data.linkedCompetitionId){$('directAdminTitle').textContent='Direct rattaché';renderAttachment(data);return;}
    const bureau=permissions.manage||permissions.roles.includes('computer');$('directAdminTitle').textContent=bureau?'Bureau des performances':'Mes consoles';
    if(!bureau){consoleHome=global.LivePalmesDirectAccess.consoles({host:$('competitionWorkspace'),data,id:state.competitionId,current:identity,change:()=>selectCompetition('')});return;}
    if(config?.state==='resetting'){$('competitionWorkspace').innerHTML=`<section class="direct-card"><h2>${esc(competition.name)}</h2><p>Réinitialisation en cours. Les publications sont bloquées jusqu'à la fin de la suppression.</p><p class="direct-note">${Number(data.resetProgress?.files)||0} PDF · ${Number(data.resetProgress?.entries)||0} participations · ${Number(data.resetProgress?.events)||0} épreuves effacées.</p><button id="resumeReset" type="button" class="danger">Reprendre la suppression</button></section>`;$('resumeReset').onclick=()=>resetController.request(true);return;}
    $('competitionWorkspace').innerHTML=`<section class="direct-card direct-meet-card"><div class="bureau-meet-identity"><h2 title="${esc(competition.name)}">${esc(competition.name)}</h2><p class="direct-note">${esc(global.LivePalmesDirectPresentation.dateRange(competition.date,competition.endDate))} · ${esc(competition.location||competition.city)} · Bassin de ${esc(competition.poolLength)} m${config?' · Page publique '+(config.publicVisible?'visible':'masquée'):''}${config?.state==='archived'&&config.configuredState==='active'?' · <span class="direct-archive-note">Archivé automatiquement selon les dates</span>':''}</p></div><div class="direct-actions bureau-meet-actions">${config?'<button id="openSeriesImport" type="button">Importer les séries (PDF)</button><button id="resetDirect" type="button" class="danger">Remise à zéro complète</button>':''}<button id="changeCompetition" type="button" class="secondary">Changer de compétition</button>${config?`<a href="direct.html?id=${state.competitionId}" target="_blank" rel="noopener">Ouvrir la page publique</a><button id="reloadDetail" type="button" class="secondary">Actualiser</button>`:''}</div>${!config?'<p>Le Direct n’est pas encore activé pour cette compétition.</p><button id="activateDirect" type="button">Activer LivePalmes Direct</button>':`<details class="bureau-meet-settings"><summary>Administration du Direct</summary><div class="direct-roles">${Object.entries(roles).map(([key,label])=>`<label><input type="checkbox" name="console" value="${key}" ${config.consoles.includes(key)?'checked':''} ${key==='computer'?'disabled':''}>${label}</label>`).join('')}</div><div class="direct-toolbar"><label>Fonctionnement<select id="directState"><option value="active" ${(config.configuredState||config.state)==='active'?'selected':''}>Actif</option><option value="archived" ${(config.configuredState||config.state)==='archived'?'selected':''}>Archivé · consoles fermées</option><option value="disabled" ${(config.configuredState||config.state)==='disabled'?'selected':''}>Désactivé</option></select></label><label>Page publique<select id="publicVisible"><option value="true" ${config.publicVisible?'selected':''}>Visible</option><option value="false" ${!config.publicVisible?'selected':''}>Masquée</option></select></label><button id="saveSettings" type="button">Enregistrer</button></div></details>`}</section>${config?`<section class="direct-card" id="directImportSummary">${global.LivePalmesDirectAdminSummary.render(data,state.summarySession)}</section><section class="direct-card direct-pdf-imports" id="directPdfImports"><details ${!data.events.length||state.groups.some(group=>!group.published)?'open':''}><summary>Aperçu et paramètres des séries PDF</summary><div class="direct-toolbar direct-upload-toolbar"><label>PDF (plusieurs possibles)<input id="importFiles" type="file" accept="application/pdf,.pdf" multiple></label><button id="parseFiles" type="button" ${config.state!=='active'&&!state.archiveCorrection?'disabled':''}>Lire les PDF</button></div><details><summary>Date et paramètres d’import</summary><div class="direct-grid"><label>Date<input id="importDate" type="date" value="${esc(competition.date)}"></label><label>Session<input id="importSession" value="1" maxlength="64"></label><label>Épreuve si non détectée<input id="importCode" placeholder="Ex. 100sf" maxlength="32"></label><label>Sexe si non détecté<select id="importSex"><option value="F">Femmes</option><option value="M">Hommes</option><option value="X">Mixte</option></select></label><label>Phase<select id="importPhase"><option value="series">Séries</option><option value="finale-A">Finale A</option><option value="finale-B">Finale B</option></select></label></div></details><div id="seriesPdfOptions"></div><div id="importPreviews"></div></details></section><section class="direct-card" data-bureau-publications hidden><details open><summary>Publications des résultats</summary><button id="loadHistory" type="button" class="secondary">Afficher l’historique</button><div id="historyContent"></div></details></section>`:''}`;
    if(config?.state==='archived'){const section=document.createElement('section');section.className='direct-archive-correction';section.innerHTML='<div class="direct-actions"><button type="button" id="archiveCorrection" title="La page publique reste archivée et les consoles restent fermées.">'+(state.archiveCorrection?'Terminer la mise à jour de l’archive':'Mettre à jour l’archive')+'</button></div>';document.querySelector('.bureau-meet-actions').prepend(section);$('archiveCorrection').onclick=()=>{watcher?.stop();state.archiveCorrection=!state.archiveCorrection;render();};$('directPdfImports').hidden=!state.archiveCorrection;}
    if(config?.state==='active'){const section=document.createElement('section');section.className='direct-card direct-documents';section.innerHTML='<details><summary>PDF complets pour le public</summary><div class="direct-grid"><label>Document<select id="documentKind"><option value="series">Séries complètes</option><option value="results">Résultats complets</option></select></label><label>Titre<input id="documentTitle" placeholder="Ex. Résultats complets du samedi" maxlength="160"></label><label>Session (facultative)<input id="documentSession" maxlength="64"></label><label class="wide">PDF complet<input id="documentFile" type="file" accept="application/pdf,.pdf"></label></div><div class="direct-actions"><button id="publishDocument" type="button">Publier le PDF complet</button></div></details>';$('competitionWorkspace').append(section);$('publishDocument').onclick=()=>action(async()=>{const file=$('documentFile').files[0];if(!file||file.size>10*1024*1024)throw Error('Choisir un PDF de 10 Mo maximum.');if(!await global.LivePalmesDirectConfirm.ask('Publier ce PDF complet sur la page publique ?'))return;const pdfDataUrl=await new Promise((resolve,reject)=>{const reader=new FileReader();reader.onload=()=>resolve(reader.result);reader.onerror=reject;reader.readAsDataURL(file);});await call('document',{version:config.version,documentKind:$('documentKind').value,title:$('documentTitle').value,sessionKey:$('documentSession').value,pdfDataUrl,operationKey:crypto.randomUUID()});await loadDetail();status('PDF complet publié.');});}
    const settingsPanel=document.querySelector('.bureau-meet-settings');if(settingsPanel){const tools=document.createElement('div');tools.className='direct-actions bureau-secondary-actions';for(const id of ['resetDirect','changeCompetition','reloadDetail'])if($(id))tools.append($(id));settingsPanel.append(tools);}
    if($('openSeriesImport'))$('openSeriesImport').disabled=config.state!=='active'&&!state.archiveCorrection;
    $('resetDirect')?.addEventListener('click',()=>resetController.request());
    $('openSeriesImport')?.addEventListener('click',()=>{global.LivePalmesDirectBureau?.instance?.showTab('imports');$('directPdfImports').querySelector('details').open=true;$('importFiles').click();});
    if($('importFiles'))$('importFiles').onchange=()=>{if($('importFiles').files.length)$('parseFiles').click();};
    $('changeCompetition').onclick=showCompetitionPicker;
    renderAttachment(data);
    $('activateDirect')?.addEventListener('click',()=>action(async()=>{await call('settings',{consoles:['computer'],state:'active',operationKey:crypto.randomUUID()});await loadDetail();}));
    $('reloadDetail')?.addEventListener('click',()=>action(()=>loadDetail()));
    $('saveSettings')?.addEventListener('click',()=>action(async()=>{await call('settings',{version:config.version,state:$('directState').value,publicVisible:$('publicVisible').value==='true',consoles:preparation?.modeLocked?config.consoles:[...document.querySelectorAll('input[name=console]:checked')].map(n=>n.value),operationKey:crypto.randomUUID()});await loadDetail();}));
    $('parseFiles')?.addEventListener('click',()=>action(async()=>{const id=state.competitionId,uid=auth.currentUser?.uid,files=[...$('importFiles').files];status('Lecture locale des PDF…');const parsed=await global.LivePalmesDirectImport.files(files,'series',{date:$('importDate').value,sessionKey:$('importSession').value,eventCode:$('importCode').value.toLowerCase(),sex:$('importSex').value,phase:$('importPhase').value});if(id!==state.competitionId||uid!==auth.currentUser?.uid)return;state.groups=parsed;await documents.register(files,parsed);if(id!==state.competitionId||uid!==auth.currentUser?.uid)return;renderPreviews();documents.render($('seriesPdfOptions'));status('Aperçu prêt. Contrôler les épreuves et les lignes avant de publier.');}));
    if(permissions.delegate&&settingsPanel)accessPanel=global.LivePalmesDirectAccess.grants({host:settingsPanel,data,id:state.competitionId,call,current:identity,onVersion:version=>{config.version=version;const client=global.LivePalmesDirectBureau.instance?.client;if(client)void client.load(true);}});
    $('loadHistory')?.addEventListener('click',()=>action(()=>history()));
    if(config?.state==='active'&&competition.level==='national'){
      const button=document.createElement('button');button.type='button';button.className='secondary';button.dataset.clubStandingsOpen='';button.textContent='Classements des clubs';
      button.onclick=()=>global.LivePalmesDirectClubStandingsAdmin.open({call,identity,events:data.events,onVersion:version=>{if(Number(version)>Number(config.version))config.version=version;}});
      document.querySelector('.bureau-meet-actions').append(button);
    }
    bindPublications();mountConsoles();
    preparation=global.LivePalmesDirectPreparation?.mount({workspace:$('competitionWorkspace'),data,archiveCorrection:state.archiveCorrection});
    if((config?.state==='active'||config?.state==='archived'&&state.archiveCorrection)&&(permissions.manage||permissions.roles.includes('computer'))){const section=document.createElement('section');section.className='direct-card direct-watch';$('competitionWorkspace').insertBefore(section,$('competitionWorkspace').children[1]||null);watcher?.mount(section,{archiveCorrection:state.archiveCorrection,configurationHost:preparation?.resultsHost});}
    global.LivePalmesDirectBureauLayout?.mount({workspace:$('competitionWorkspace'),data,archiveCorrection:state.archiveCorrection});global.LivePalmesDirectBureau.instance?.showTab(global.LivePalmesDirectBureau.instance.tab||undefined);
    if(state.groups.length)renderPreviews();documents?.render($('seriesPdfOptions'));
  }
  function mountConsoles(){global.LivePalmesDirectAdminConsoles?.mount({host:document.querySelector('.direct-meet-card'),data:state.data,id:state.competitionId,call,current:()=>({id:state.competitionId,uid:auth.currentUser?.uid,busy:state.busy})});}
  function bindPublications(){$('directImportSummary')?.querySelector('[data-summary-session]')?.addEventListener('change',event=>{state.summarySession=event.target.value;$('directImportSummary').innerHTML=global.LivePalmesDirectAdminSummary.render(state.data,state.summarySession);bindPublications();});document.querySelectorAll('[data-visibility]').forEach(button=>button.onclick=()=>action(async()=>{if(!await global.LivePalmesDirectConfirm.ask((button.dataset.visible==='true'?'Rétablir':'Retirer')+' cette publication publique ?'))return;await call('visibility',{version:state.data.config.version,eventId:button.dataset.event,kind:button.dataset.visibility,visible:button.dataset.visible==='true',operationKey:crypto.randomUUID()});await loadDetail();}));}
  function updateSummary(result){if(!state.data||!result.events)return;state.data.events=result.events;Object.assign(state.data.config,{version:result.version??result.config?.version??state.data.config.version,revision:result.revision??result.config?.revision??state.data.config.revision});preparation?.updateImports(state.data);global.LivePalmesDirectBureauLayout?.progress(state.data);const host=$('directImportSummary');if(host){host.innerHTML=global.LivePalmesDirectAdminSummary.render(state.data,state.summarySession);bindPublications();}}
  async function refreshSummary(){const id=state.competitionId,uid=auth.currentUser?.uid,request=state.request,result=await call('detail');if(id!==state.competitionId||uid!==auth.currentUser?.uid||request!==state.request||!state.data||Number(result.config?.version)<Number(state.data.config.version))return;updateSummary(result);}
  function renderPreviews(){
    const host=$('importPreviews');if(!host)return;
    const id=state.competitionId,uid=auth.currentUser?.uid;
    const current=()=>{if(id!==state.competitionId||uid!==auth.currentUser?.uid)throw Error('La compétition ou la connexion a changé. Recharger avant de publier.');};
    global.LivePalmesDirectImportReview.mount(host,state.groups,{initialSession:state.importSession,onSessionChange:value=>state.importSession=value,
      verify:async groups=>{watcher?.stop();current();const result=await call('previewBatch',{groups});current();return result;},
      publish:async(groups,receipt)=>{
        watcher?.stop();current();const result=await call('publishBatch',{groups,fingerprint:receipt.fingerprint,confirmReplacement:Boolean(receipt.replacements?.length)});current();
        const published=new Set(groups.map(group=>group.operationKey));state.groups.forEach(group=>{if(published.has(group.operationKey)){group.published=true;group.selected=false;}});
        updateSummary(result);await documents.publishReady();await loadDetail();status('Publication groupée confirmée : '+result.count+' participations. Le public peut actualiser la page.');
      }
    });
  }
  async function history(cursor=''){const data=await call('history',{cursor});$('historyContent').innerHTML=`<ul>${data.items.map(item=>`<li>${esc(item.created_at)} · ${esc(item.action)} · ${esc(item.source_name||'Action manuelle')}</li>`).join('')}</ul>${data.nextCursor?'<button id="nextHistory" type="button" class="secondary">Page suivante</button>':''}`;$('nextHistory')?.addEventListener('click',()=>action(()=>history(data.nextCursor)));}
  $('signInForm').onsubmit=e=>{e.preventDefault();action(async()=>{await auth.signInWithEmailAndPassword($('email').value,$('password').value).catch(async failure=>{if(failure?.code!=='auth/multi-factor-auth-required')throw failure;await import('../livepalmes-mfa-auth.js?v=20261117-mfa-client-1').catch(()=>{throw new Error('Chargement de la vérification impossible. Conservez vos saisies, puis rechargez la page pour réessayer.');});return global.LivePalmesMfaAuth.resolve(auth,failure);});$('password').value='';});};
  $('signOut').onclick=()=>action(()=>auth.signOut());$('loadCompetitions').onclick=()=>action(()=>loadList(false));
  $('competitionSelect').onchange=()=>{stopAccess();global.LivePalmesDirectAdminConsoles?.stop();watcher?.reset();state.request++;state.archiveCorrection=false;state.groups=[];documents?.clear();state.summarySession='all';state.importSession='all';state.data=null;state.competitionId=$('competitionSelect').value.replace(/^legacy-nap-/,'')||null;$('competitionWorkspace').innerHTML='';$('directAdminTitle').textContent='Mes compétitions';$('competitionPickerCard').hidden=Boolean(state.competitionId);const url=new URL(location.href);if(state.competitionId)url.searchParams.set('id',state.competitionId);else url.searchParams.delete('id');global.history.replaceState(null,'',url);if(state.competitionId)action(()=>loadDetail());};
  watcher=global.LivePalmesDirectWatchUI.create({onAlert:(text,severity='error')=>{const banner=$('watchAlert');banner.hidden=!text;banner.dataset.severity=severity;banner.textContent=text?'Surveillance · '+text:'';global.LivePalmesDirectBureauLayout?.watchAlert();},getIdentity:()=>({id:state.competitionId,uid:auth.currentUser?.uid}),call,onState:watchState=>preparation?.watchState(watchState),onPublished:result=>{global.LivePalmesDirectClubStandingsAdmin?.refresh();if(result.events)updateSummary(result);else refreshSummary().catch(()=>status('Publication confirmée. Actualiser le bilan des imports.',true));status('Publication des résultats : '+result.count+' participations publiées. Le public peut actualiser.');}});
  documents=global.LivePalmesDirectAdminDocuments.create({getGroups:()=>state.groups,getConfig:()=>state.data?.config,call,current:expected=>{const value={id:state.competitionId,uid:auth.currentUser?.uid};if(!value.id||!value.uid||expected&&(expected.id!==value.id||expected.uid!==value.uid))throw Error('La compétition ou la connexion a changé. Recharger avant de publier.');return value;},onVersion:version=>{state.data.config.version=version;},onChange:()=>action(async()=>{await documents.publishReady();await loadDetail();})});
  resetController=global.LivePalmesDirectAdminReset.create({context:()=>({id:state.competitionId,uid:auth.currentUser?.uid,name:state.data?.competition.name,version:state.data?.config.version,resetting:state.data?.config.state==='resetting'}),action,call,stop:()=>watcher.reset(),clear:()=>{global.LivePalmesDirectPreparation?.clearStarted(state.data.competition.id);state.groups=[];documents.clear();state.summarySession='all';state.importSession='all';},refresh:()=>loadDetail(),status});
  auth.onAuthStateChanged(user=>{state.archiveCorrection=false;stopAccess();global.LivePalmesDirectConfirm.close();global.LivePalmesDirectAdminConsoles?.stop();watcher.reset();state.request++;state.groups=[];documents?.clear();state.summarySession='all';state.importSession='all';state.data=null;state.competitionId=null;$('competitionWorkspace').innerHTML='';$('myCompetitions').replaceChildren();$('competitionSelect').innerHTML='<option value="">Choisir une compétition</option>';$('directAdminTitle').textContent='Mes compétitions';$('competitionPickerCard').hidden=false;$('workspace').hidden=!user;$('signInForm').hidden=Boolean(user);$('signOut').hidden=!user;if(user)loadList().catch(error=>status(error.message,true));});
  global.LivePalmesDirectAdmin={history,state,loadDetail,loadList,watcher};
})(window);
