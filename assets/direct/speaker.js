(function(global){
  'use strict';
  const model=global.LivePalmesDirectSpeakerData,ui=global.LivePalmesDirectPresentation,esc=ui.esc;
  const $=id=>document.getElementById(id);
  const initials=['','Or','Argent','Bronze'];
  const colors=['','gold','silver','bronze'];
  const sectionName={Senior:'Élite',Junior:'junior'};
  const refLabel=(view,r)=>r.recordType||'MPF '+view.categoryLabel(model.categoryName(r.category),r.sex);
  const categoryClass=(view,value)=>{
    const code=model.category(value);
    return code==='P'?'speaker-cat-poussin':code==='B'?'speaker-cat-benjamin':view.categoryClass(model.categoryName(value));
  };
  function decorate(data,event,sources,records){
    const refs=model.references(data.competition,data.entries,event,records);
    const lookup=new Map();
    for(const row of data.entries){
      const identity=model.identity(ui.name(row),model.birth(row.birthYear));
      if(!identity||row.kind==='relay')continue;
      if(lookup.has(identity))lookup.set(identity,lookup.get(identity)===row.key?row.key:null);
      else lookup.set(identity,row.key);
    }
    const distinct=row=>lookup.get(model.identity(ui.name(row),model.birth(row.birthYear)))===row.key;
    return {
      refs,club:row=>model.clubName(sources.clubs,row),
      profile:row=>distinct(row)?model.achievement(sources.history,row.source||row):null,
      held:row=>distinct(row)?refs.filter(record=>model.holds(row.source||row,event,record)):[],
      gap:row=>model.gap(row,event,refs)
    };
  }
  function header(view,event,refs,recordKey){
    const groups=event.sex==='X'?['F','M','X']:[event.sex],selected=refs.find(row=>row._key===recordKey);
    const items=groups.map(sex=>{
      const list=refs.filter(row=>row.sex===sex);
      if(!list.length)return '';
      const named=event.sex==='X'&&sex!=='X'?'<span class="speaker-ref-sex">'+view.sex(sex)+'</span>':'';
      const markup=list.map(record=>global.LivePalmesHeaderView.renderHeaderReferenceChipsHtml({
        recordRows:[record],selectedRecordKey:recordKey,helpers:{
          categoryClass:r=>categoryClass(view,r)+' speaker-ref-'+(record.recordType||'mpf').toLowerCase(),
          recordKey:r=>r._key,shortRecordLabel:r=>refLabel(view,r)
        }
      })).join('');
      return '<span class="speaker-ref-group">'+named+markup+'</span>';
    }).join('');
    return '<span class="speaker-panel-refs">'+items+'</span>'+
      (selected?'<span class="header-ref-details speaker-panel-ref-details">'+
        global.LivePalmesHeaderView.renderSelectedHeaderReferenceDetailsHtml(selected,{
          shortRecordLabel:r=>refLabel(view,r),recordDescription:r=>[r.swimmer,r.club,r.date,r.location||r.place].filter(Boolean).join(' · ')
        })+'</span>':'');
  }
  function rowHelpers(view,event,speaker){
    return {
      categoryClass:value=>categoryClass(view,value),
      categoryLabel:(value,sex)=>view.categoryLabel(model.categoryName(value),sex),
      renderEdfBadges:row=>{
        const sex=model.rowSex(row,event);
        return event.sex==='X'&&row.kind!=='relay'&&sex?'<span class="speaker-row-sex">'+(sex==='M'?'H':sex)+'</span>':'';
      },
      renderRecordGapAlert:row=>{
        const closest=speaker.gap(row);
        if(!closest)return '';
        const type=closest.record.recordType,delta=(closest.delta/100).toFixed(2).replace('.',',');
        return '<span class="record-gap" title="Écart sur le temps d’engagement">à '+delta+' s '+(type?'du '+esc(type):'de la MPF')+'</span>';
      },
      rowReference:row=>{
        const profile=speaker.profile(row);
        const notes=speaker.held(row).map(record=>({style:'record',label:record.recordType?record.recordType+' détenu':'MPF détenue',title:refLabel(view,record)}));
        for(const level of profile?.teams||[]){
          notes.push({style:'team',label:(level==='Junior'?'EDFJ':'EDF')+' '+model.year,title:'Équipe de France '+level.toLowerCase()+' '+model.year});
        }
        for(const title of model.title(row,event,profile)){
          notes.push({style:'title',label:'Ch. France '+(title==='Junior'?'Jr':'Élite')+' '+model.year,title:'Championnat de France '+sectionName[title]+' '+model.year});
        }
        return notes.length?'<div class="speaker-observation-list">'+notes.map(note=>'<span class="speaker-observation '+note.style+'" title="'+esc(note.title)+'">'+esc(note.label)+'</span>').join('')+'</div>':'';
      }
    };
  }
  function medalList(title,rows,course){
    if(!rows?.length)return '';
    const ordered=rows.slice().sort((a,b)=>Number(b.course===course)-Number(a.course===course)||a.rank-b.rank);
    const content=ordered.map(medal=>'<li><span class="speaker-medal medal-'+colors[medal.rank]+'" aria-hidden="true"></span><span><strong>'+
      initials[medal.rank]+'</strong> · '+esc(medal.event)+
      '<small>'+esc([medal.meet||sectionName[medal.division],medal.time].filter(Boolean).join(' · '))+'</small></span></li>').join('');
    return '<div class="detail-section"><h5>'+esc(title)+'</h5><ul class="speaker-medal-list">'+content+'</ul></div>';
  }
  function person(view,swimmer,entries,events,event,speaker){
    const course=model.raceCode(event.eventCode),profile=speaker.profile(swimmer),sex=model.rowSex(swimmer,event);
    const name=ui.name(swimmer);
    const infos=[...(profile?.teams||[])].map(level=>({info:'Équipe de France '+level.toLowerCase()+' '+model.year}));
    const held=speaker.held(swimmer).map(row=>({...row,eventId:row.course,category:model.categoryName(row.category)}));
    return global.LivePalmesSwimmerDetailsView.render({swimmer:{...swimmer,club:speaker.club(swimmer),sex},
      entries:[],escapeHtml:esc,categoryClass:value=>categoryClass(view,value),categoryLabel:(value,sex)=>view.categoryLabel(model.categoryName(value),sex),
      formatName:()=>name,getBirthYearLabel:global.LivePalmesPeople.getBirthYearLabel,swimmerInfos:infos,heldRecords:held,
      eventLabel:()=>event.eventLabel,renderCompetitionStatBadges:()=>'',renderEdfBadges:()=>'',renderRecordFlag:record=>esc(record.recordType||'MPF'),
      renderRecordCategoryFlag:record=>esc(record.category||'')})+
      medalList('Médailles internationales '+model.year,profile?.medals,course)+
      medalList('Championnats de France '+model.year,profile?.awards,course)+
      '<div class="detail-section"><h5>Programme</h5>'+entries.map(row=>{
        const race=events.get(row.eventId);
        return '<div class="detail-row"><button type="button" class="swimmer-button" data-person-event="'+esc(race.id)+'" data-person-series="'+esc(row.series)+'">'+
          esc(race.eventLabel)+' · '+view.sex(race.sex)+' · S'+esc(row.series)+' · L'+esc(row.lane)+'</button><strong>'+esc(row.seedTime)+'</strong></div>';
      }).join('')+'</div>';
  }
  function createSources(readClubs,changed){
    const state={clubs:null,history:null,failed:false};
    let loading=null,started=false;
    const fetchArchive=async archive=>{
      const url=new URL(global.LivePalmesEnvironment.napReaderUrl);
      url.search=new URLSearchParams({action:'palmares',archive});
      const result=await fetch(url,{signal:AbortSignal.timeout(15000)});
      if(!result.ok)throw Error('Palmarès NAP indisponible.');
      return result.json();
    };
    function load(refresh=false){
      if(loading)return loading;
      if(started&&!refresh)return Promise.resolve();
      started=true;
      state.failed=false;
      const clubs=Promise.resolve().then(readClubs).then(value=>{state.clubs=model.clubDirectory(value);changed();});
      const history=Promise.all(['core','frise'].map(fetchArchive)).then(([core,frise])=>{state.history=model.history(core,frise);changed();});
      loading=Promise.allSettled([clubs,history]).then(results=>{state.failed=results.some(result=>result.status==='rejected');changed();})
        .finally(()=>{loading=null;});
      return loading;
    }
    return {state,load};
  }
  function createSplitter(root,competitionId){
    const storageKey='direct-speaker-width:'+competitionId;
    let preferred=null,drag=null;
    try{const saved=Number(localStorage.getItem(storageKey));if(saved>=200)preferred=saved;}catch{}
    const bounds=layout=>({min:200,max:Math.max(200,Math.floor(layout.clientWidth-530)),initial:Math.round(layout.clientWidth*.29)});
    function constrain(width,limits){return Math.max(limits.min,Math.min(limits.max,Math.round(width)));}
    function sync(open){
      const handle=$('speakerSplitter');
      if(!handle)return;
      const layout=handle.parentElement;
      layout.toggleAttribute('data-details-open',Boolean(open));
      handle.hidden=!open||!global.matchMedia('(min-width:800px)').matches;
      if(handle.hidden)return;
      const limits=bounds(layout),width=constrain(preferred??limits.initial,limits);
      layout.style.setProperty('--speaker-detail-width',width+'px');
      handle.setAttribute('aria-valuemin',limits.min);
      handle.setAttribute('aria-valuemax',limits.max);
      handle.setAttribute('aria-valuenow',width);
      handle.setAttribute('aria-valuetext',width+' pixels pour la fiche nageur');
    }
    function apply(handle,width,save=false){
      preferred=constrain(width,bounds(handle.parentElement));sync(true);
      if(save)try{localStorage.setItem(storageKey,String(preferred));}catch{}
    }
    root.addEventListener('pointerdown',event=>{
      const handle=event.target.closest('#speakerSplitter');
      if(!handle||event.button!==0)return;
      event.preventDefault();handle.focus({preventScroll:true});handle.setPointerCapture(event.pointerId);
      handle.toggleAttribute('data-dragging',true);
      drag={handle,id:event.pointerId,x:event.clientX,width:Number(handle.getAttribute('aria-valuenow'))};
    });
    root.addEventListener('pointermove',event=>{
      if(drag?.id===event.pointerId&&drag.handle===$('speakerSplitter'))apply(drag.handle,drag.width+drag.x-event.clientX);
    });
    for(const kind of ['pointerup','pointercancel','lostpointercapture'])root.addEventListener(kind,event=>{
      if(drag?.id!==event.pointerId)return;
      const handle=drag.handle;drag=null;
      handle.toggleAttribute('data-dragging',false);
      if(handle===$('speakerSplitter'))apply(handle,Number(handle.getAttribute('aria-valuenow')),true);
    });
    root.addEventListener('keydown',event=>{
      const handle=event.target.closest('#speakerSplitter');
      if(!handle)return;
      const width=Number(handle.getAttribute('aria-valuenow')),step=event.shiftKey?40:16,limits=bounds(handle.parentElement);
      const positions={ArrowLeft:width+step,ArrowRight:width-step,Home:limits.min,End:limits.max};
      if(!Object.hasOwn(positions,event.key))return;
      event.preventDefault();apply(handle,positions[event.key],true);
    });
    global.addEventListener('resize',()=>sync(!$('swimmerDetails')?.hidden));
    return {sync};
  }
  global.LivePalmesDirectSpeaker={decorate,header,rowHelpers,person,createSources,createSplitter};
})(window);
