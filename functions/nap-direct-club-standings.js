
'use strict';
const model=require('./nap-direct-model');
const {execute}=require('./nap-query');
const {fail}=require('./nap-direct-store');
const progress=require('./nap-direct-progress');
const marker=model.hash(['direct-club-standings-v1']);
const kinds=['clubs','masters'];
const normalize=value=>String(value??'').trim().normalize('NFD').replace(/\p{M}/gu,'').replace(/\s+/g,' ').toUpperCase();
const read=value=>model.parseJson(value,{});
const slot=()=>({enabled:false,visible:false,roster:null,publication:null});
const loadSql='SELECT after_json FROM livepalmes_direct_publications WHERE environment=? AND competition_id=? AND id=? LIMIT 1';
async function load(store,id,connection){
  const values=[...store.scope(id),marker];
  const rows=connection?await execute(connection,loadSql,values):await store.q(loadSql,values);
  return read(rows[0]?.after_json);
}
function roster(input,mode){
  const {name,teams}=input||{};
  if(!Array.isArray(teams)||!teams.length||teams.length>150)throw new TypeError('Importer entre 1 et 150 équipes.');
  const ids=new Set(),people=new Set();
  const person=value=>{
    const name=model.clean(typeof value==='string'?value:value?.name,120);
    if(!name)throw new TypeError('Un titulaire ou remplaçant est sans nom.');
    return {name};
  };
  return {name:model.clean(name,160),teams:teams.map(team=>{
    if(!team||!Array.isArray(team.members)||!Array.isArray(team.relays)||!Array.isArray(team.individuals))throw new TypeError('Composition d’équipe invalide.');
    const club=normalize(team.club),label=model.clean(team.label,60),match=/^(Hommes|Femmes|Mixte) ([A-Z]{1,3}|\d{1,3})$/i.exec(label);
    const sex=match&&{HOMMES:'M',FEMMES:'F',MIXTE:'X'}[normalize(match[1])];
    if(!/^[A-Z0-9][A-Z0-9 .&'_-]{0,24}$/.test(club)||!sex||(sex==='X')!==(mode==='masters'))throw new TypeError('Club ou catégorie d’équipe invalide : '+[club,label].join(' · '));
    if(team.members.length<4||team.members.length>(sex==='X'?4:6)||sex==='X'&&team.reserve||team.relays.length>12||team.individuals.length>30)throw new TypeError('Composition à vérifier : '+club+' · '+label);
    const id=club+':'+sex+':'+normalize(match[2]);
    if(ids.has(id))throw new TypeError('Équipe en double : '+club+' · '+label);
    ids.add(id);
    const members=team.members.map(person),reserve=team.reserve?person(team.reserve):null;
    const declared=new Set();
    for(const member of [...members,...(reserve?[reserve]:[])]){
      const name=normalize(member.name),key=club+'|'+name;
      if(people.has(key))throw new TypeError('Nom présent plusieurs fois au sein du club '+club+' : '+member.name);
      people.add(key);declared.add(name);
    }
    function courseCode(value){
      const eventCode=model.clean(value,32).toLowerCase();
      if(!/^\d+(?:x\d+)?[a-z]+(?:-mi)?$/.test(eventCode))throw new TypeError('Code d’épreuve invalide : '+eventCode);
      return eventCode;
    }
    const relays=team.relays.map(relay=>{
      const swimmers=(relay.members||[]).map(person);
      if(swimmers.length>6||new Set(swimmers.map(value=>normalize(value.name))).size!==swimmers.length||swimmers.some(value=>!declared.has(normalize(value.name))))throw new TypeError('Composition de relais incohérente : '+club+' · '+label);
      return {eventCode:courseCode(relay.eventCode),entryTime:model.clean(relay.entryTime,24),members:swimmers};
    });
    const individuals=team.individuals.map(entry=>{
      const swimmer=person(entry);
      if(!declared.has(normalize(swimmer.name)))throw new TypeError('Nageur absent de la composition : '+swimmer.name);
      return {...swimmer,eventCode:courseCode(entry.eventCode),entryTime:model.clean(entry.entryTime,24),outside:entry.outside===true};
    });
    return {id,club,label,sex,members,reserve,relays,individuals};
  })};
}
function cleanResults(results){
  return (results||[]).map(({event,eventCode,eventLabel,session,time,timing,rank,place,points,status,relay})=>({event,eventCode,eventLabel,session,time,timing,rank,place,points,status,relay}));
}
function edition(data,updatedAt){
  const teams=data.teams.map(team=>({
    id:team.id,club:team.club,sex:team.sex,label:team.label,rank:team.rank,points:team.points,incomplete:team.incomplete,
    members:(team.members||[]).map(member=>({name:member.name,points:member.points,results:cleanResults(member.results)})),
    reserve:team.reserve?{name:team.reserve.name,points:team.reserve.points,results:cleanResults(team.reserve.results)}:null,
    relays:cleanResults(team.relays).map((relay,index)=>({...relay,members:(team.relays[index].members||[]).map(member=>typeof member==='string'?member:member.name)}))
  }));
  const best=team=>team?{id:team.id,label:team.label,points:team.points}:null;
  const general=(data.general||[]).map(row=>({club:row.club,rank:row.rank,points:row.points,men:best(row.men),women:best(row.women)}));
  return {updatedAt,completeEvents:data.completeEvents,totalEvents:data.totalEvents,teams,general};
}
async function calculate(store,id,competition,mode,config,connection){
  if(!config.enabled||!config.roster)return null;
  const values=store.scope(id);
  const [eventRows,entries]=await Promise.all([
    store.events(id,connection),
    (connection?execute(connection,'SELECT * FROM livepalmes_direct_entries WHERE environment=? AND competition_id=? ORDER BY event_id, series_number, lane, participant_key LIMIT '+(model.MAX_MEET_ENTRIES+1),values):
      store.q('SELECT * FROM livepalmes_direct_entries WHERE environment=? AND competition_id=? ORDER BY event_id, series_number, lane, participant_key LIMIT '+(model.MAX_MEET_ENTRIES+1),values))
  ]);
  if(eventRows.length>model.MAX_EVENTS||entries.length>model.MAX_MEET_ENTRIES)throw fail('Programme trop volumineux.');
  const counts=progress.aggregate(Object.values(entries.reduce((result,row)=>{
    const key=row.event_id+':'+row.series_number;
    const current=result[key]||={event_id:row.event_id,series_number:row.series_number,row_count:0,series_entries:0,result_entries:0,matched_results:0};
    current.row_count++;
    if(row.has_series)current.series_entries++;
    if(row.has_result)current.result_entries++;
    if(row.has_series&&row.has_result)current.matched_results++;
    return result;
  },Object.create(null))));
  const publications=new Map(eventRows.map(event=>[event.id,read(event.publication_state_json)]));
  const events=eventRows.map(row=>store.eventView({...row,progress:counts.get(row.id)||progress.empty()}));
  const eventById=new Map(events.map(event=>[event.id,event]));
  const rows=entries.map(row=>{
    const event=eventById.get(row.event_id);
    return {...model.publicEntry(row,event?.publication.series,event?.publication.results,publications.get(row.event_id)),
      eventId:row.event_id,hasSeries:Boolean(row.has_series),hasResult:Boolean(row.has_result)};
  });
  const date=String(competition.date),seasonYear=Number(competition.seasonYear)||(Number(date.slice(0,4))+(Number(date.slice(5,7))>=9?1:0));
  return require('./nap-direct-club-standings-model').calculate({mode,teams:config.roster.teams,events,entries:rows,seasonYear});
}
async function command(store,id,competition,actor,input){
  const {mode,command='read'}=input;
  if(competition.level!=='national')throw fail('Classements des clubs réservés aux compétitions nationales.','permission-denied');
  if(!kinds.includes(mode))throw new TypeError('Classement inconnu.');
  const status=(state,current,calculation)=>({version:Number(current.version),enabled:state.enabled,
    visible:state.publication?state.visible:Boolean(state.enabled&&state.roster&&state.rosterVisible!==false),roster:state.roster,
    publication:state.publication&&{updatedAt:state.publication.updatedAt,completeEvents:state.publication.completeEvents},calculation});
  if(command==='read'){
    const [current,all]=await Promise.all([store.config(id),load(store,id)]);
    if(store.effectiveState(current)!=='active')throw fail('Activer le Direct pour gérer les classements.');
    const state=all[mode]||slot();
    return status(state,current,await calculate(store,id,competition,mode,state));
  }
  if(!['configure','roster','publish','visibility'].includes(command))throw new TypeError('Commande de classement inconnue.');
  const incoming=command==='roster'?roster(input.roster,mode):null;
  return store.transaction(id,actor,input.version,async(connection,current)=>{
    const all=await load(store,id,connection),state=all[mode]||slot();
    if(command==='configure'){
      if(typeof input.enabled!=='boolean')throw new TypeError('Réglage d’activation invalide.');
      state.enabled=input.enabled;
      if(!state.enabled){
        state.visible=false;
        if(state.roster&&!state.publication)state.rosterVisible=false;
      }
    }
    if(command==='roster'){
      if(!state.enabled)throw fail('Activer ce classement avant de confirmer les compositions.');
      state.roster=incoming;
    }
    if(command==='visibility'){
      if(typeof input.visible!=='boolean')throw new TypeError('Réglage de visibilité invalide.');
      if(input.visible&&(!state.enabled||!state.roster&&!state.publication))throw fail('Confirmer les compositions avant de les rendre visibles.');
      if(state.publication)state.visible=input.visible;
      else state.rosterVisible=input.visible;
    }
    const calculation=await calculate(store,id,competition,mode,state,connection);
    if(command==='publish'){
      if(!calculation?.completeEvents||!calculation.teams.length)throw fail('Attendre la validation de toutes les séries d’une première épreuve.');
      if(calculation.issues.length)throw fail('Résoudre les écarts de composition avant publication.');
      const already=Boolean(state.publication);
      state.publication=edition(calculation,new Date(store.clock()).toISOString());
      if(!already)state.visible=state.rosterVisible!==false;
    }
    all[mode]=state;
    await execute(connection,"INSERT INTO livepalmes_direct_publications (environment,competition_id,id,batch_id,event_id,operation_key,action,source_type,source_name,source_hash,before_json,after_json,created_at,created_by) VALUES (?,?,?,'',NULL,?,'club-standings','standings','','','null',?,UTC_TIMESTAMP(6),?) ON DUPLICATE KEY UPDATE after_json=VALUES(after_json)",[...store.scope(id),marker,marker,JSON.stringify(all),actor.uid]);
    await store.journal(connection,id,actor,{action:'standing-'+command,source:{type:'standings',name:mode},after:{mode,enabled:state.enabled,visible:state.visible,updatedAt:state.publication?.updatedAt||null},operationKey:input.operationKey});
    return status(state,{version:Number(current.version)+1},calculation);
  });
}
async function publicView(store,id,full=false){
  const select=kinds.map(mode=>{
    const field=key=>`JSON_EXTRACT(after_json,'$.${mode}.${key}')`;
    const edition=field('publication'),teams=field('roster.teams');
    return `CASE WHEN JSON_UNQUOTE(${field('enabled')})='true' THEN CASE
      WHEN JSON_TYPE(${edition})='OBJECT' THEN CASE WHEN JSON_UNQUOTE(${field('visible')})='true'
        THEN ${full?edition:'1'} END
      WHEN JSON_LENGTH(${teams})>0 AND COALESCE(JSON_UNQUOTE(${field('rosterVisible')}),'true')='true'
        THEN ${full?teams:'1'} END END AS ${mode}`;
  }).join(',');
  const row=(await store.q('SELECT '+select+' FROM livepalmes_direct_publications WHERE environment=? AND competition_id=? AND id=? LIMIT 1',[...store.scope(id),marker]))[0];
  const available=kinds.filter(mode=>row?.[mode]);
  if(!full)return available;
  return Object.fromEntries(available.map(mode=>{
    const data=read(row[mode]);
    if(!Array.isArray(data))return [mode,data];
    const teams=data.map(({club,label,sex,members,reserve})=>({club,label,sex,
      members:members.map(person=>({name:person.name})),reserve:reserve?{name:reserve.name}:null}));
    teams.sort((a,b)=>a.club.localeCompare(b.club,'fr',{numeric:true})||a.label.localeCompare(b.label,'fr',{numeric:true}));
    return [mode,{kind:'roster',teams}];
  }));
}
module.exports={command,publicView,roster};
