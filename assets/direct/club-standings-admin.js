
(function(global){
  'use strict';
  const labels={clubs:'Clubs',masters:'Clubs Masters'},ui=global.LivePalmesDirectPresentation,esc=ui.esc;
  let dialog=null,context=null,mode='clubs',value=null,draft=null,editor=null,message='',busy=false,xlsx=null,epoch=0;
  const valid=()=>context&&dialog?.open&&context.id===context.identity().id&&context.uid===context.identity().uid;
  const readName=value=>String(value??'').trim();
  const normal=value=>readName(value).normalize('NFD').replace(/\p{M}/gu,'').replace(/\s+/g,' ').toUpperCase();
  const teamKey=(club,label)=>normal(club)+'|'+normal(label);
  function parse(workbook,name,mode){
    const read=sheet=>{
      const actual=workbook.SheetNames.find(value=>normal(value)===normal(sheet));
      return actual?global.XLSX.utils.sheet_to_json(workbook.Sheets[actual],{raw:false,defval:''}):[];
    };
    const teams=[],byTeam=new Map(),rows=read('Équipes');
    if(!rows.length||!['Club','Équipe','Titulaires','Remplaçant'].every(field=>Object.hasOwn(rows[0],field)))throw Error('Le fichier doit contenir l’onglet « Équipes » de l’export LivePalmes.');
    if(rows.length>150)throw Error('Limiter l’import à 150 lignes d’équipes.');
    for(const entry of rows){
      const club=readName(entry.Club),label=readName(entry.Équipe),reserve=readName(entry.Remplaçant);
      const members=readName(entry.Titulaires).split(/\s*\/\s*/).filter(Boolean).map(name=>({name}));
      if(!members.length&&!reserve)continue;
      const sex=({HOMMES:'M',FEMMES:'F',MIXTE:'X'})[normal(label).split(' ')[0]],key=teamKey(club,label);
      if(!club||!sex||(sex==='X')!==(mode==='masters'))throw Error('Le fichier ne correspond pas au classement '+labels[mode]+'.');
      if(byTeam.has(key))throw Error('Équipe en double : '+club+' · '+label);
      const team={club,label,sex,members,reserve:reserve?{name:reserve}:null,individuals:[],relays:[]};
      teams.push(team);byTeam.set(key,team);
    }
    if(!teams.length)throw Error('Aucune composition renseignée.');
    for(const entry of read('Individuels')){
      const team=byTeam.get(teamKey(entry.Club,entry.Équipe));
      if(team)team.individuals.push({name:readName(entry.Nageur),eventCode:readName(entry.Course),entryTime:readName(entry.Temps),outside:normal(entry['Hors concours'])==='OUI'});
    }
    for(const entry of read('Relais')){
      const team=byTeam.get(teamKey(entry.Club,entry.Équipe));
      if(team)team.relays.push({eventCode:readName(entry.Relais),entryTime:readName(entry.Temps),
        members:Array.from({length:team.sex==='X'?4:6},(_,index)=>readName(entry['Relayeur '+(index+1)])).filter(Boolean).map(name=>({name}))});
    }
    return {name,teams};
  }
  async function library(){
    if(global.XLSX?.read)return global.XLSX;
    if(!xlsx)xlsx=new Promise((resolve,reject)=>{
      const script=document.createElement('script');script.src='performances/public/vendor/xlsx.full.min.js?v=sheetjs-0.20.3';
      script.onload=()=>global.XLSX?.read?resolve(global.XLSX):reject(Error('Lecteur Excel indisponible.'));
      script.onerror=()=>{script.remove();reject(Error('Lecteur Excel indisponible. Réessayer.'));};
      document.head.append(script);
    }).catch(error=>{xlsx=null;throw error;});
    return xlsx;
  }
  function rosterView(roster,editable){
    if(!roster)return '<p class="direct-note">Aucune composition enregistrée.</p>';
    return '<p class="direct-note">'+esc(roster.name)+' · '+roster.teams.length+(roster.teams.length===1?' équipe':' équipes')+'</p><div class="direct-standings-roster">'+
      roster.teams.map((team,index)=>'<details data-standings-team="'+index+'"><summary><strong>'+esc(team.club+' · '+team.label)+'</strong><span>'+team.members.length+' / '+(team.sex==='X'?4:6)+' titulaires'+(team.reserve?' · 1 remplaçant':'')+'</span></summary>'+
      '<div class="direct-standings-people"><div><h4>Titulaires</h4><ol>'+team.members.map(member=>'<li>'+esc(member.name)+'</li>').join('')+'</ol></div>'+
      (mode==='clubs'?'<div><h4>Remplaçant</h4><p>'+esc(team.reserve?.name||'Aucun remplaçant déclaré')+'</p></div>':'')+'</div>'+
      '<p class="direct-note">'+team.individuals.length+' engagements individuels · '+team.relays.length+' relais déclarés</p>'+
      (editable?'<div class="direct-actions direct-standings-team-actions"><button type="button" class="secondary" data-standings-edit="'+index+'">Modifier la composition</button></div>':'')+'</details>').join('')+'</div>';
  }
  function openEditor(index){
    const team=value?.roster?.teams[index],relays=team?.relays||[];
    const relayOptions=new Map(context.events.filter(event=>/^\d+x/.test(event.eventCode)&&event.phase==='series'&&
      (mode==='masters'?event.sex==='X':team?event.sex===team.sex:event.sex!=='X'))
      .map(event=>[event.eventCode,event.eventLabel]));
    for(const relay of relays)relayOptions.delete(relay.eventCode);
    editor={index,club:team?.club||'',label:team?.label||'',members:team?.members.map(member=>member.name).join('\n')||'',
      reserve:team?.reserve?.name||'',relayOptions,relayTimes:{}};
    message='';render(team?'[data-standings-editor] textarea':'[data-standings-editor] [name="club"]');
  }
  function editorView(){
    if(!editor)return '';
    const {index,club,label,members,reserve,relayOptions,relayTimes}=editor;
    const existing=index!==null,masters=mode==='masters';
    return `<form class="direct-standings-editor" data-standings-editor>
      <fieldset ${busy?'disabled':''}>
        <legend>${existing?esc(club+' · '+label):'Nouvelle équipe'}</legend>
        ${existing?'':`<div class="direct-standings-editor-fields">
          <label>Code du club<input name="club" value="${esc(club)}" placeholder="Ex. PAN" maxlength="25" required></label>
          <label>Équipe<input name="label" value="${esc(label)}" placeholder="${masters?'Ex. Mixte A':'Ex. Femmes A ou Hommes 2'}" maxlength="60" required></label>
        </div>`}
        <label>Titulaires <span class="direct-note">${masters?'4 noms, à raison d’un nom par ligne':'4 à 6 noms, à raison d’un nom par ligne'}</span><textarea name="members" rows="${masters?4:6}" required>${esc(members)}</textarea></label>
        ${masters?'':`<label>Remplaçant (facultatif)<input name="reserve" value="${esc(reserve)}" maxlength="120" placeholder="Nom et prénom"></label>`}
        ${relayOptions.size?`<details class="direct-standings-editor-relays" ${Object.keys(relayTimes).length?'open':''}><summary>Ajouter les relais de l’équipe</summary>
          <p class="direct-note">Reprendre le temps d’engagement des séries. Il aide à reconnaître le relais si le club a plusieurs équipes.</p>
          ${[...relayOptions].map(([code,label])=>`<label>${esc(label||code)}<input name="relay-${esc(code)}" value="${esc(relayTimes[code]||'')}" maxlength="24" placeholder="Ex. 03:15.00"></label>`).join('')}</details>`:''}
        <div class="direct-actions"><button type="submit">Enregistrer la composition</button><button type="button" class="secondary" data-standings-cancel-edit>Annuler</button></div>
        <p class="direct-status ${message?'error':''}" role="status">${esc(message||(busy?'Enregistrement…':''))}</p>
      </fieldset>
    </form>`;
  }
  function saveEditor(form){
    if(!editor||busy)return;
    const fields=new FormData(form),previous=value?.roster,teams=[...(previous?.teams||[])];
    const original=teams[editor.index];
    if(!original){editor.club=readName(fields.get('club'));editor.label=readName(fields.get('label'));}
    editor.members=readName(fields.get('members'));editor.reserve=readName(fields.get('reserve'));
    editor.relayTimes=Object.fromEntries([...editor.relayOptions.keys()].map(code=>[code,readName(fields.get('relay-'+code))]).filter(([,time])=>time));
    const members=editor.members.split(/\r?\n/).map(readName).filter(Boolean).map(name=>({name}));
    const names=[...members.map(member=>member.name),...(editor.reserve?[editor.reserve]:[])].map(normal);
    if(new Set(names).size!==names.length){message='Chaque nageur doit figurer une seule fois dans l’équipe.';render('[data-standings-editor] textarea');return;}
    const addedRelays=Object.entries(editor.relayTimes).map(([eventCode,entryTime])=>({eventCode,entryTime,members:[]}));
    const index=editor.index??teams.length;
    teams[index]={...original,club:editor.club,label:editor.label,members,reserve:editor.reserve?{name:editor.reserve}:null,
      individuals:original?.individuals||[],relays:[...(original?.relays||[]),...addedRelays]};
    void request('roster',{roster:{name:previous?.name||'Saisie dans Direct',teams}},'[data-standings-team="'+index+'"] > summary');
  }
  function issueLabel(issue){
    if(typeof issue==='string')return issue;
    const event=context.events.find(item=>item.id===issue.eventId);
    const team=value?.roster?.teams.find(item=>item.id===issue.teamId);
    const label=[team?[team.club,team.label].join(' · '):issue.club,event?.eventLabel,issue.message].filter(Boolean);
    return label.join(' · ');
  }
  function render(focus){
    if(!dialog)return;
    const calculation=value?.calculation,count=calculation?.completeEvents||0;
    const issues=calculation?.issues||[],pending=Boolean(draft);
    const allowed=Boolean(value?.enabled),blocked=busy||Boolean(editor),disabled=blocked?' disabled':'',stamp=ui.publicationTime(value?.publication?.updatedAt);
    const canPublish=allowed&&count&&calculation?.teams?.length&&!issues.length&&!pending;
    const publication=value?.publication?(value.visible?'Classement visible sur le Direct':'Classement masqué'):
      value?.roster?(value.visible?'Équipes engagées visibles sur le Direct':'Équipes engagées masquées'):'Les compositions confirmées apparaîtront sur le Direct.';
    dialog.innerHTML='<header class="direct-dialog-head"><div><h2 id="directClubStandingsTitle">Classements des clubs</h2><p class="direct-note">Compétition nationale</p></div><button type="button" class="secondary" data-standings-close>Fermer</button></header>'+
      '<nav class="bureau-tabs" aria-label="Format du classement">'+Object.entries(labels).map(([id,label])=>'<button type="button" data-standings-mode="'+id+'" aria-pressed="'+(mode===id)+'"'+disabled+'>'+label+'</button>').join('')+'</nav>'+
      '<div class="direct-standings-admin"><section class="direct-card"><h3>Activation et visibilité</h3>'+
      '<label class="direct-standings-check"><input type="checkbox" data-standings-enable '+(allowed?'checked':'')+(blocked||!value?' disabled':'')+'>Activer le classement '+labels[mode]+'</label>'+
      '<label class="direct-standings-check"><input type="checkbox" data-standings-visible '+(value?.visible?'checked':'')+(blocked||!allowed||!value?.publication&&!value?.roster?' disabled':'')+'>'+(value?.publication?'Afficher le classement':'Afficher les équipes engagées')+' sur la page publique</label>'+
      '<p class="direct-note">'+publication+(stamp?' · Mis à jour à '+esc(stamp.time):'')+'</p>'+
      '<a href="direct.html?id='+encodeURIComponent(context.id)+'" target="_blank" rel="noopener">Ouvrir la page publique</a></section>'+
      '<section class="direct-card"><h3>Calcul et publication</h3><p class="direct-note">'+(calculation?count+' / '+calculation.totalEvents+' épreuves comptabilisées.':'Activer le classement et confirmer les compositions pour lancer les contrôles.')+'</p>'+
      (issues.length?'<p class="direct-note">Publication bloquée tant que ces écarts restent à résoudre.</p><details class="direct-standings-issues" open><summary>'+issues.length+' écarts à vérifier</summary><ul>'+issues.slice(0,40).map(issue=>'<li>'+esc(issueLabel(issue))+'</li>').join('')+'</ul></details>':'')+
      '<div class="direct-actions"><button type="button" class="secondary" data-standings-refresh'+disabled+'>Actualiser le calcul</button>'+(count?'<button type="button" class="secondary" data-standings-preview'+disabled+'>Aperçu du calcul</button>':'')+
      '<button type="button" data-standings-publish'+(blocked||!canPublish?' disabled':'')+'>Publier le classement</button></div></section></div>'+
      '<section class="direct-card direct-standings-compositions"><h3>Compositions des équipes</h3>'+
      '<div class="direct-standings-source"><button type="button" class="secondary" data-standings-add'+(blocked||pending||!allowed?' disabled':'')+'>Ajouter une équipe</button>'+
      '<label class="direct-standings-file">Importer l’Excel LivePalmes<input type="file" data-standings-file accept=".xlsx,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"'+(blocked||!allowed?' disabled':'')+'></label></div>'+
      editorView()+rosterView(draft||value?.roster,allowed&&!blocked&&!pending)+(pending?'<p class="direct-note">Vérifiez les équipes avant de remplacer les compositions enregistrées.</p><div class="direct-actions"><button type="button" data-standings-confirm'+disabled+'>Confirmer les compositions</button><button type="button" class="secondary" data-standings-discard'+disabled+'>Annuler cet import</button></div>':'')+'</section>'+
      (editor?'':'<p class="direct-status '+(message?'error':'')+'" role="status">'+esc(message||(busy?'Chargement…':''))+'</p>');
    if(focus){const control=dialog.querySelector(focus);const group=control?.closest('[data-standings-team]');if(group)group.open=true;control?.focus();}
  }
  async function request(command,fields={},focus){
    if(!valid()||busy||editor&&command!=='roster')return;
    const token=++epoch;
    busy=true;message='';render();
    try{
      const payload={mode,command,...(command==='read'?{}:{version:value?.version,operationKey:crypto.randomUUID()}),...fields};
      let data;
      try{data=await context.call('clubStandings',payload);}
      catch(error){
        if(!editor||command!=='roster'||!/^(functions\/)?aborted$/.test(error.code||'')||!valid()||token!==epoch)throw error;
        const latest=await context.call('clubStandings',{mode,command:'read'});
        if(!valid()||token!==epoch)return;
        if(!latest.enabled||JSON.stringify(latest.roster)!==JSON.stringify(value.roster)){
          throw Error('Les compositions ont changé. Annulez cette saisie puis actualisez avant de modifier l’équipe.');
        }
        value=latest;context.onVersion?.(latest.version);
        data=await context.call('clubStandings',{...payload,version:latest.version});
      }
      if(!valid()||token!==epoch)return;
      value=data;context.onVersion?.(data.version);
      if(command==='roster'){draft=null;editor=null;}
    }catch(error){if(valid()&&token===epoch)message=error.message||'Action indisponible. Réessayer.';}
    finally{if(valid()&&token===epoch){busy=false;render(editor?'[data-standings-editor] textarea':focus);}}
  }
  function close(){
    epoch++;context=null;
    if(dialog){dialog.close();dialog.remove();dialog=null;}
  }
  function open(input){
    close();
    context={events:[],...input,...input.identity()};mode='clubs';value=null;draft=null;editor=null;message='';busy=false;
    dialog=document.createElement('dialog');dialog.id='directClubStandingsAdmin';dialog.className='direct-dialog direct-standings-dialog';
    dialog.setAttribute('aria-labelledby','directClubStandingsTitle');document.body.append(dialog);
    dialog.onclose=()=>{if(dialog&&!dialog.open)close();};
    dialog.onclick=event=>{
      const selected=event.target.closest('[data-standings-mode]');
      if(selected&&!busy&&selected.dataset.standingsMode!==mode){mode=selected.dataset.standingsMode;value=null;draft=null;void request('read',{},'[data-standings-mode="'+mode+'"]');return;}
      if(event.target.closest('[data-standings-close]')){close();return;}
      if(event.target.closest('[data-standings-refresh]'))void request('read',{},'[data-standings-refresh]');
      if(event.target.closest('[data-standings-preview]'))global.LivePalmesDirectClubStandingsPublic?.preview(mode,value?.calculation);
      if(event.target.closest('[data-standings-publish]'))void request('publish',{},'[data-standings-publish]');
      if(event.target.closest('[data-standings-confirm]')&&draft)void request('roster',{roster:draft},'[data-standings-refresh]');
      if(event.target.closest('[data-standings-discard]')){draft=null;render('[data-standings-file]');}
      if(event.target.closest('[data-standings-add]'))openEditor(null);
      const edit=event.target.closest('[data-standings-edit]');
      if(edit)openEditor(Number(edit.dataset.standingsEdit));
      if(event.target.closest('[data-standings-cancel-edit]')){
        const index=editor.index;editor=null;message='';render(index===null?'[data-standings-add]':'[data-standings-edit="'+index+'"]');
      }
    };
    dialog.onsubmit=event=>{if(event.target.matches('[data-standings-editor]')){event.preventDefault();saveEditor(event.target);}};
    dialog.onchange=async event=>{
      const field=event.target;
      if(field.matches('[data-standings-enable]'))void request('configure',{enabled:field.checked},'[data-standings-enable]');
      if(field.matches('[data-standings-visible]'))void request('visibility',{visible:field.checked},'[data-standings-visible]');
      if(!field.matches('[data-standings-file]')||!field.files[0]||busy)return;
      const file=field.files[0],token=++epoch;
      busy=true;message='';render();
      try{
        if(!/\.xlsx$/i.test(file.name)||file.size>8*1024*1024)throw Error('Choisir un fichier .xlsx de 8 Mo maximum.');
        const [reader,bytes]=await Promise.all([library(),file.arrayBuffer()]);
        if(!valid()||token!==epoch)return;
        draft=parse(reader.read(bytes,{type:'array',sheetRows:15002}),file.name,mode);
      }catch(error){if(valid()&&token===epoch)message=error.message;}
      finally{if(valid()&&token===epoch){busy=false;render(draft?'[data-standings-confirm]':'[data-standings-file]');}}
    };
    render();dialog.showModal();void request('read');
  }
  global.LivePalmesDirectClubStandingsAdmin={open,close,refresh:()=>request('read')};
})(window);
