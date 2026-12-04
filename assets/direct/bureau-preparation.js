(function(global){
  'use strict';
  const ui=global.LivePalmesDirectPresentation;
  const startedKey=id=>'livepalmes-direct-bureau-started:'+id;
  const startedHere=new Set();
  function markStarted(id,started){
    if(started)startedHere.add(id);else startedHere.delete(id);
    try{if(started)global.localStorage.setItem(startedKey(id),'1');else global.localStorage.removeItem(startedKey(id));}catch{}
  }
  function wasStarted(id){
    if(startedHere.has(id))return true;
    try{return global.localStorage.getItem(startedKey(id))==='1';}catch{return false;}
  }
  function mount({workspace,data,archiveCorrection=false}){
    if(data.config?.state!=='active'&&!(data.config?.state==='archived'&&archiveCorrection))return null;
    const settings=workspace.querySelector('.bureau-meet-settings'),roles=settings?.querySelector('.direct-roles'),importButton=workspace.querySelector('#openSeriesImport'),pdf=workspace.querySelector('#directPdfImports');
    if(!roles||!importButton||!pdf)return null;
    const eventStats=(event,source)=>ui.stats(event,event.id===source.selectedEventId?source.entries:undefined);
    const hasResults=data.events.some(event=>eventStats(event,data).resultEntries>0);
    const hasSeries=data.events.some(event=>eventStats(event,data).seriesEntries>0);
    const id=data.competition.id;
    if(!archiveCorrection&&!hasSeries&&!hasResults)markStarted(id,false);
    let modeLocked=!archiveCorrection&&(hasResults||wasStarted(id));
    const root=document.createElement('details');root.className='direct-preparation';root.open=archiveCorrection||!modeLocked;
    root.innerHTML=`<summary><strong>Préparer le Direct</strong><span data-preparation-summary></span></summary><div class="direct-preparation-steps">
      <section class="direct-card direct-preparation-step"><header><span class="direct-preparation-number">1</span><h2>Choisir le fonctionnement du bureau</h2><button type="button" class="secondary direct-preparation-info" aria-label="À quoi servent les consoles ?" aria-expanded="false" aria-controls="directConsoleHelp">i</button><span class="direct-preparation-state" data-preparation-mode-state></span></header><div class="direct-preparation-body"><div class="direct-preparation-modes" role="group" aria-label="Fonctionnement du bureau"><button type="button" class="secondary" data-preparation-mode="solo">Bureau seul<span>Résultats et suivi des courses</span></button><button type="button" class="secondary" data-preparation-mode="consoles">Avec consoles<span>JA et postes terrain</span></button></div><p id="directConsoleHelp" class="direct-preparation-help" hidden>Avec consoles, les officiels utilisent des <strong>tablettes ou ordinateurs connectés à Internet</strong> pour transmettre et consulter les décisions pendant la compétition. Sans consoles, le bureau suffit pour diffuser les résultats WinPalme.</p><p class="direct-note" data-preparation-lock hidden>Le mode et les consoles sont verrouillés depuis le démarrage du Direct.</p><div data-preparation-roles></div><div class="direct-actions"><button type="button" data-preparation-save hidden>Enregistrer le fonctionnement</button></div></div></section>
      <section class="direct-card direct-preparation-step"><header><span class="direct-preparation-number">2</span><h2>Charger les séries</h2><span class="direct-preparation-state" data-preparation-series-state></span></header><div class="direct-preparation-body"><p class="direct-note" data-preparation-series-count></p><div class="direct-actions" data-preparation-import></div><p class="direct-note">Lire le PDF ne publie rien : contrôler l’aperçu, vérifier puis publier les séries sélectionnées.</p><div data-preparation-pdf></div></div></section>
      <section class="direct-card direct-preparation-step"><header><span class="direct-preparation-number">3</span><h2>Préparer la lecture automatique des résultats</h2></header><div class="direct-preparation-body" data-preparation-results></div></section>
    </div>`;
    const steps=[...root.querySelectorAll('.direct-preparation-step')];
    const stepButtons=steps.map((step,index)=>{
      const body=step.querySelector('.direct-preparation-body'),button=document.createElement('button');
      body.id='directPreparationStep'+(index+1);
      button.type='button';button.className='secondary direct-step-toggle';button.setAttribute('aria-controls',body.id);
      button.onclick=()=>showStep(body.hidden?index+1:0);
      step.querySelector('header').append(button);
      return {button,body};
    });
    function showStep(number){
      stepButtons.forEach(({button,body},index)=>{
        const open=index+1===number;
        steps[index].classList.toggle('is-open',open);
        body.hidden=!open;button.setAttribute('aria-expanded',String(open));button.textContent=open?'Replier':'Ouvrir';
        button.setAttribute('aria-label',(open?'Replier':'Ouvrir')+' · '+steps[index].querySelector('h2').textContent);
      });
    }
    function nextStep(from,to,text){
      const button=document.createElement('button');button.type='button';button.className='secondary direct-step-next';button.textContent=text;
      button.onclick=()=>{showStep(to);stepButtons[to-1].button.focus();};
      stepButtons[from-1].body.append(button);
      return button;
    }
    const continueToSeries=nextStep(1,2,'Continuer vers les séries');
    const continueToFolder=nextStep(2,3,'Continuer vers WinPalme');
    showStep(archiveCorrection?2:modeLocked||hasSeries?3:1);
    root.addEventListener('direct:open-series',()=>{root.open=true;showStep(2);});
    workspace.insertBefore(root,workspace.children[1]||null);
    root.querySelector('summary strong').textContent='Préparation du Direct';
    const modeBadge=document.createElement('span');modeBadge.className='bureau-mode-badge';
    const toggle=document.createElement('button');toggle.type='button';toggle.className='secondary';toggle.textContent='Préparation et réglages';toggle.setAttribute('aria-expanded',String(root.open));toggle.onclick=()=>{root.open=!root.open;if(root.open)root.scrollIntoView({block:'nearest'});};workspace.querySelector('.bureau-meet-actions').prepend(modeBadge,toggle);
    root.addEventListener('toggle',()=>{toggle.setAttribute('aria-expanded',String(root.open));});
    root.querySelector('[data-preparation-roles]').append(roles);root.querySelector('[data-preparation-import]').append(importButton);root.querySelector('[data-preparation-pdf]').append(pdf);
    importButton.textContent='Charger les séries (PDF)';
    if(archiveCorrection)root.querySelector('.direct-preparation-step').hidden=true;
    const boxes=[...roles.querySelectorAll('input[name=console]')],initial=data.config.consoles.slice().sort().join('|');let locked=false,lastActive=false;
    function mode(){return boxes.some(input=>input.value!=='computer'&&input.checked)?'consoles':'solo';}
    function updateMode(){
      const selected=mode(),changed=boxes.filter(input=>input.checked).map(input=>input.value).sort().join('|')!==initial;
      root.querySelectorAll('[data-preparation-mode]').forEach(button=>{button.setAttribute('aria-pressed',String(button.dataset.preparationMode===selected));button.disabled=locked||modeLocked;});
      roles.hidden=selected==='solo';
      boxes.forEach(input=>{input.disabled=locked||modeLocked||input.value==='computer'||input.value==='video'&&data.competition.level!=='national'||input.value==='referee'&&selected==='consoles';input.closest('label').hidden=input.value==='computer';});
      root.querySelector('[data-preparation-save]').hidden=!changed;root.querySelector('[data-preparation-save]').disabled=locked||modeLocked;
      root.querySelector('[data-preparation-lock]').hidden=!modeLocked;
      continueToSeries.disabled=changed;
      modeBadge.hidden=!modeLocked;
      modeBadge.textContent=selected==='solo'?'Bureau seul':'Avec consoles';
      modeBadge.title=modeLocked?'Mode verrouillé depuis le démarrage du Direct':'';
      importButton.textContent=modeLocked?'Mettre à jour les séries (PDF)':'Charger les séries (PDF)';
      root.querySelector('[data-preparation-mode-state]').textContent=modeLocked?'Verrouillé':changed?'À enregistrer':selected==='solo'?'Prêt · bureau seul':'Prêt · avec consoles';
      root.querySelector('[data-preparation-summary]').textContent=archiveCorrection?'Archive · consoles fermées':(selected==='solo'?'Bureau seul':'Avec consoles')+(modeLocked?' · mode verrouillé':'');
    }
    root.querySelectorAll('[data-preparation-mode]').forEach(button=>button.onclick=()=>{if(locked||modeLocked)return;const solo=button.dataset.preparationMode==='solo';boxes.forEach(input=>{if(solo)input.checked=input.value==='computer';else if(input.value==='referee')input.checked=true;});boxes[0]?.dispatchEvent(new Event('change'));updateMode();});
    boxes.forEach(input=>input.addEventListener('change',updateMode));
    root.querySelector('[data-preparation-save]').onclick=()=>{if(!locked&&!modeLocked)workspace.querySelector('#saveSettings')?.click();};
    const info=root.querySelector('.direct-preparation-info');info.onclick=()=>{const help=root.querySelector('#directConsoleHelp');help.hidden=!help.hidden;info.setAttribute('aria-expanded',String(!help.hidden));};
    root.addEventListener('toggle',()=>global.LivePalmesDirectBureauLayout?.tab(global.LivePalmesDirectBureau.instance?.tab||'follow'));
    function updateImports(next=data){
      const events=(next.events||[]).filter(event=>ui.stats(event,event.id===next.selectedEventId?next.entries:undefined).seriesEntries>0);
      if(!archiveCorrection&&(next.events||[]).some(event=>eventStats(event,next).resultEntries>0)){modeLocked=true;updateMode();}
      root.querySelector('[data-preparation-series-state]').textContent=events.length?'Prêt':'À faire';
      continueToFolder.disabled=!events.length;
      root.querySelector('[data-preparation-series-count]').textContent=events.length?events.length+' épreuve(s) avec séries importées.':'Le PDF WinPalme fournit les courses, les nageurs et les lignes.';
    }
    function watchState(state){
      if(!root.isConnected)return;locked=Boolean(state.active||state.busy);
      if(state.active&&!archiveCorrection&&!modeLocked){
        boxes.forEach(input=>{input.checked=data.config.consoles.includes(input.value);});
        modeLocked=true;markStarted(id,true);
      }
      const page=workspace.closest('.direct-admin');if(page)page.dataset.resultsRunning=String(Boolean(state.active));
      updateMode();importButton.disabled=locked;
      for(const selector of ['#saveSettings','#directState','#publicVisible']){const control=workspace.querySelector(selector);if(control)control.disabled=locked;}
      if(state.active&&!lastActive){root.open=false;const bureau=global.LivePalmesDirectBureau.instance;if(bureau)bureau.showTab(data.config.consoles.length===1?'follow':'queue');else workspace.querySelector('[data-archive-tab=follow]')?.click();}
      lastActive=Boolean(state.active);
    }
    updateMode();updateImports();
    return {root,resultsHost:root.querySelector('[data-preparation-results]'),watchState,updateImports,get modeLocked(){return modeLocked;}};
  }
  global.LivePalmesDirectPreparation={mount,clearStarted:id=>markStarted(id,false)};
})(window);
