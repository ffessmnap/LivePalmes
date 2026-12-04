(function(global){
  'use strict';
  const ui=global.LivePalmesDirectPresentation,esc=ui.esc;
  let current=null,session='all';
  const expanded=new Set();
  const sexLabels={F:'F',M:'H',X:'Mixte'};
  function courseLabel(event,compact){
    const code=String(event.eventCode||'').match(/^(\d+)(?:x(\d+))?([a-z]+)(?:-mi)?$/i);
    const distance=code&&(code[2]?code[1]+' × '+code[2]:code[1]);
    const name=compact&&code?distance+' '+code[3].toUpperCase():event.eventLabel;
    const sex=compact&&event.sex==='X'?'X':sexLabels[event.sex];
    const phase=event.phase!=='series'&&({'finale-A':'Finale A','finale-B':'Finale B'}[event.phase]||event.phase);
    return [[name,sex].filter(Boolean).join(compact?' ':' · '),phase].filter(Boolean).join(' · ');
  }
  function progress(data){
    if(!current?.isConnected)return;
    current.querySelectorAll('[data-progress-event]').forEach(node=>{if(node.open)expanded.add(node.dataset.progressEvent);else expanded.delete(node.dataset.progressEvent);});
    const events=data.events||[],sessions=global.LivePalmesDirectSessions;
    if(session!=='all'&&!sessions.options(events).some(s=>s.key===session))session='all';
    const visible=events.filter(e=>sessions.matches(e,session)),rows=visible.map(e=>({event:e,stats:ui.stats(e,e.id===data.selectedEventId?data.entries:undefined)}));
    const compact=!current.classList.contains('bureau-only');
    const state=row=>!row.stats.seriesEntries?'Non importée':ui.status(row.event,row.event.id===data.selectedEventId?data.entries:undefined).label;
    const label=row=>{const value=state(row);return /termin/i.test(value)?'Terminée':/cours/i.test(value)?'En cours':value==='Non importée'?value:'À venir';};
    current.querySelector('[data-bureau-progress]').innerHTML=`<header class="bureau-monitor-head"><h2>Suivi des séries</h2>${sessions.filter(events,session,'data-monitor-session')}</header><div class="bureau-progress-summary">${rows.filter(r=>label(r)==='Terminée').length} terminées · ${rows.filter(r=>label(r)==='En cours').length} en cours <span>${visible.length} épreuves importées</span></div><div class="bureau-course-columns" aria-hidden="true"><span>Heure</span><span>Course</span><span>Résultats reçus</span><span>État</span></div><div class="bureau-program-list">${rows.map(row=>{const e=row.event,s=row.stats,value=label(row);return `<details class="bureau-course-detail" data-progress-event="${esc(e.id)}" ${expanded.has(e.id)?'open':''}><summary class="bureau-course-row ${value==='En cours'?'current':''}"><time>${esc(e.scheduledAt||'—')}</time><strong title="${esc(courseLabel(e,false))}">${esc(courseLabel(e,compact))}</strong><span class="bureau-course-count"><span class="bureau-sr-only">Séries diffusées : </span>${s.completeSeriesCount} / ${ui.expected(e,s)||'—'}${compact?'':' séries'}<span>${s.resultEntries} / ${s.seriesEntries||'—'} résultats</span></span><span class="bureau-course-state ${value==='Terminée'?'done':value==='En cours'?'ongoing':''}">${value}</span></summary>${ui.heatProgress(e,s)}</details>`;}).join('')||'<p class="bureau-empty">Importer les séries pour afficher le programme.</p>'}</div>`;
    current.querySelector('[data-monitor-session]')?.addEventListener('change',e=>{session=e.target.value;progress(data);});
  }
  function mount({workspace,data,archiveCorrection=false}){
    current=null;expanded.clear();if(!data.config||data.config.state!=='active'&&!(data.config.state==='archived'&&archiveCorrection))return;
    let operations=workspace.querySelector('.direct-bureau-operations');const watch=workspace.querySelector('.direct-watch');if(!watch)return;
    if(!operations&&archiveCorrection){
      operations=document.createElement('section');operations.className='direct-bureau-operations';
      operations.innerHTML='<nav class="bureau-tabs" aria-label="Mise à jour de l’archive"><button type="button" data-archive-tab="follow">Suivi</button><button type="button" data-archive-tab="imports">Imports</button><button type="button" data-archive-tab="history">Historique</button></nav>';
      workspace.append(operations);
    }
    if(!operations)return;
    const root=document.createElement('div');root.className='bureau-layout';root.innerHTML='<div class="bureau-main"></div><aside class="bureau-monitor" aria-label="Suivi des séries"><section class="direct-card bureau-program" data-bureau-progress></section></aside>';
    workspace.append(root);
    const main=root.querySelector('.bureau-main'),preparation=workspace.querySelector('.direct-preparation');
    if(preparation)root.prepend(preparation);
    watch.tabIndex=-1;
    root.insertBefore(watch,main);
    main.append(operations);
    workspace.querySelectorAll('#directImportSummary,#directPdfImports,.direct-documents,[data-bureau-access],[data-bureau-publications]').forEach(node=>{if(!node.closest('.direct-preparation'))main.append(node);});
    current=root;mode(archiveCorrection||data.config.consoles.length===1);progress(data);
    if(archiveCorrection){
      const show=name=>{if(name==='imports')workspace.querySelector('.direct-preparation')?.dispatchEvent(new Event('direct:open-series'));operations.querySelectorAll('[data-archive-tab]').forEach(button=>button.setAttribute('aria-pressed',String(button.dataset.archiveTab===name)));workspace.querySelectorAll('#directImportSummary,#directPdfImports,.direct-documents').forEach(panel=>panel.hidden=name!=='imports');workspace.querySelectorAll('[data-bureau-publications]').forEach(panel=>panel.hidden=name!=='history');tab(name);};
      operations.querySelectorAll('[data-archive-tab]').forEach(button=>button.onclick=()=>show(button.dataset.archiveTab));
      workspace.querySelector('#openSeriesImport')?.addEventListener('click',()=>show('imports'));
      show('follow');
    }
  }
  function watchAlert(){
    if(!current?.isConnected)return;
    const source=document.getElementById('watchAlert'),card=current.querySelector('[data-bureau-watch-alert]');
    if(!card||!source)return;
    card.hidden=source.hidden;
    card.dataset.severity=source.dataset.severity||'';
    card.querySelector('p').textContent=source.textContent.replace(/^Surveillance · /,'');
  }
  function showWatchDiagnostic(){
    const watch=current?.querySelector('.direct-watch');if(!watch)return;
    const issues=watch.querySelector('[data-watch-issues]:not([hidden])');
    if(issues)issues.open=true;
    const target=issues?.querySelector('summary')||watch;
    target.focus({preventScroll:true});target.scrollIntoView({block:'nearest'});
  }
  function mode(solo){if(!current)return;current.classList.toggle('bureau-only',solo);}
  function tab(name){if(!current)return;current.dataset.tab=name;current.querySelector('.bureau-monitor').hidden=current.classList.contains('bureau-only')&&name!=='follow'&&!current.querySelector('.direct-preparation')?.open;}
  global.LivePalmesDirectBureauLayout={mount,progress,mode,tab,watchAlert,showWatchDiagnostic};
})(window);
