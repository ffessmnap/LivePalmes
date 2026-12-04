"use strict";
const model=require("./nap-direct-model"),{createStore,fail}=require("./nap-direct-store"),{createConsoleStore}=require('./nap-direct-console-store');
const attachment=require("./nap-direct-attachment");
function createService({getPool,environment,authorize,lookupUser,lookupAccounts,matchRegion,storeDocument,purgeDocuments,checkResetDocuments,realtime,onRealtimeError=()=>{},clock=Date.now}) {
  async function context(store,id,actor) {
    const {competition,attachment:linked}=await store.native(id,{includeAttachment:true});
    const canAttach=actor.national===true&&competition.level==='national';
    const root=actor.national===true || actor.region===true && competition.level!=='national' && competition.level!=='international' && matchRegion(actor.regionId,competition.regionId);
    const grant=root||linked?null:await store.access(id,actor.uid);
    return {competition,linked,canAttach,root,manage:root||Boolean(grant?.can_manage),roles:root?model.ROLES:model.parseJson(grant?.allowed_consoles_json,[])};
  }
  return async function manage(request) {
    const actor=await authorize(request),input=request.data||{},store=createStore(getPool(),environment,{clock});
    if(input.action==='list') {
      const year=Number(input.year);if(!Number.isInteger(year)||year<1901||year>2101)throw new TypeError("Saison invalide.");
      const season=await require("./nap-direct-calendar").readCalendarSeason(getPool(),year);
      const all=season.events.filter(e=>e.eventType==='pool');if(!all.length)return {items:[]};
      const ids=all.map(e=>model.competitionId(e.id)),marks=ids.map(()=>'?').join(',');
      const configurations=await store.q(`SELECT d.competition_id,d.state,d.public_visible,d.enabled_consoles_json,d.documents_json,d.version,d.public_revision,c.date AS direct_date,c.enddate AS direct_enddate FROM livepalmes_direct_competitions d LEFT JOIN competitions c ON c.id=d.competition_id WHERE d.environment=? AND d.competition_id IN (${marks}) LIMIT 501`,[environment,...ids]);
      const grants=await store.q(`SELECT competition_id,can_manage,allowed_consoles_json FROM livepalmes_direct_access WHERE environment=? AND user_uid=? AND active=1 AND (expires_at IS NULL OR expires_at>UTC_TIMESTAMP(6)) AND competition_id IN (${marks}) LIMIT 501`,[environment,actor.uid,...ids]);
      const byId=new Map(configurations.map(r=>[Number(r.competition_id),r])),byGrant=new Map(grants.map(r=>[Number(r.competition_id),r]));
      return {items:all.filter(e=>actor.national||actor.region&&!['national','international'].includes(e.level)&&matchRegion(actor.regionId,e.regionId)||byGrant.has(model.competitionId(e.id))).map(e=>({...e,direct:store.configView(byId.get(model.competitionId(e.id)))}))};
    }
    const id=model.competitionId(input.competitionId),permissions=await context(store,id,actor);
    if(input.action==='attach'||input.action==='detach'){
      if(!permissions.canAttach)throw fail("Rattachement réservé au responsable national pour les compétitions nationales.","permission-denied");
      return store.changeAttachment(permissions.competition,actor,input,input.action==='attach');
    }
    if(!permissions.manage&&!permissions.roles.length)throw fail("Aucun accès au Direct de cette compétition.","permission-denied");
    if(permissions.linked){
      if(input.action!=='detail')throw fail("Ouvrir le bureau du Direct rattaché pour cette action.");
      const linkedCompetitionId=attachment.targetId(permissions.linked);
      let linkedCompetition=null;
      if(linkedCompetitionId){
        const target=await store.native(linkedCompetitionId).catch(error=>{if(error.directCode==='not-found'||error.directCode==='failed-precondition')return null;throw error;});
        if(target){
          const current=await store.config(linkedCompetitionId),state=store.effectiveState(current);
          const direct=current?.public_visible&&['active','archived'].includes(state)?{state,url:`direct.html?id=${linkedCompetitionId}`}:null;
          linkedCompetition={id:target.id,name:target.name,date:target.date,direct};
        }
      }
      return {competition:permissions.competition,config:null,events:[],entries:[],linkedCompetitionId,linkedCompetition,attachmentKey:attachment.attachmentKey(permissions.linked),permissions:{manage:false,delegate:false,roles:[],canAttach:permissions.canAttach}};
    }
    if(input.action==='detail'){
      if(!permissions.manage){
        const config=await store.config(id),effective=store.effectiveState(config),enabled=model.parseJson(config?.enabled_consoles_json,[]);
        const allowed=effective==='active'?permissions.roles.some(role=>enabled.includes(role)):effective==='archived'&&permissions.roles.includes('computer')&&enabled.includes('computer');
        if(!allowed)throw fail('Aucune console active pour ce compte.','permission-denied');
      }
      return {...await store.detail(id,input.eventId),permissions:{manage:permissions.manage,delegate:permissions.manage||permissions.roles.includes('computer'),roles:permissions.roles,canAttach:permissions.canAttach}};
    }
    const consoles=createConsoleStore(getPool(),store);
    async function optionalSignal(task){let timer;try{return await Promise.race([task(),new Promise((_,reject)=>{timer=setTimeout(()=>reject(Error('Signal momentanément indisponible.')),2000);})]);}catch(error){try{onRealtimeError(error);}catch{}}finally{clearTimeout(timer);}}
    async function finish(result,{head=result,revokeUid,clear=false}={}){
      if(realtime)await optionalSignal(async()=>{const relay=typeof realtime==='function'?realtime():realtime;if(clear||revokeUid)await relay.revoke({id,uid:clear?undefined:revokeUid});if(!head||head.revision===undefined||head.configVersion===undefined)head=await consoles.head(id);await relay.publish({id,head});});
      return result;
    }
    if(input.action==='consoleSubscribe'){
      const head=await consoles.subscription(id,input,permissions);
      if(!realtime)throw fail('Signal temps réel indisponible. Le suivi périodique reste actif.','unavailable');
      return (typeof realtime==='function'?realtime():realtime).subscribe({id,uid:actor.uid,head});
    }
    if(input.action==='consoleSignal')return finish(await consoles.signal(id,input,permissions));
    if(input.action==='consoleSnapshot')return finish(await consoles.snapshot(id,input,permissions));
    if(input.action==='consoleAllData')return consoles.allData(id,input,permissions);
    if(input.action==='consoleHistory')return consoles.history(id,input,permissions);
    // A failed wake-up must never turn a committed NAP decision into a failed command.
    if(input.action==='consoleCommand')return finish(await consoles.command(id,actor,input,permissions));
    const canWrite=permissions.manage||permissions.roles.includes('computer');
    if(!canWrite)throw fail("Bureau des performances requis pour cette action.","permission-denied");
    if(input.action==='clubStandings'){
      if(!permissions.manage){
        const config=store.configView(await store.config(id));
        if(!config?.consoles.includes('computer'))throw fail('Console du bureau inactive.','permission-denied');
      }
      return require('./nap-direct-club-standings').command(store,id,permissions.competition,actor,input);
    }
    if(input.action==='watchContext')return store.watchContext(id,input);
    if(input.action==='reset'){
      if(typeof purgeDocuments!=='function'||typeof checkResetDocuments!=='function')throw fail('Service de suppression des PDF indisponible. Aucune réinitialisation engagée.');
      return finish(await store.reset(id,actor,input,purgeDocuments,checkResetDocuments),{clear:true});
    }
    if(input.action==='settings') {
      if(!permissions.manage&&!permissions.roles.includes('computer'))throw fail("Gestion du Direct requise.","permission-denied");
      if(!await store.config(id)&&!permissions.root)throw fail("Activation réservée au responsable régional ou national.","permission-denied");
      return finish(await store.settings(id,actor,input),{clear:true});
    }
    if(input.action==='preview')return store.preview(id,input);
    if(input.action==='publish')return finish(await store.publish(id,actor,input));
    if(input.action==='previewBatch'){const result=await store.previewBatch(id,input);return {version:result.version,fingerprint:result.fingerprint,replacements:result.replacements};}
    if(input.action==='publishBatch')return finish(await store.publishBatch(id,actor,input));
    if(input.action==='visibility')return finish(await store.visibility(id,actor,input));
    if(input.action==='history')return store.history(id,input.cursor);
    if(input.action==='document') {
      return finish(await store.document(id,actor,input,()=>storeDocument(input,id)));
    }
    if(input.action==='grants'||input.action==='grant') {
      if(!canWrite)throw fail("Délégation réservée au bureau des performances de cette compétition.","permission-denied");
      if(input.action==='grants'){
        const [items,current]=await Promise.all([store.grants(id),store.config(id)]),accounts=items.length&&lookupAccounts?await lookupAccounts(items.map(item=>item.uid)):[],byUid=new Map(accounts.map(account=>[account.uid,account]));
        return {version:Number(current.version),items:items.map(item=>({...item,expiresAt:item.expiresAt?new Date(typeof item.expiresAt==='string'&&!item.expiresAt.includes('T')?item.expiresAt.replace(' ','T')+'Z':item.expiresAt).toISOString():null,account:byUid.get(item.uid)||{label:'Compte indisponible',email:'',active:false}}))};
      }
      let target;
      if(input.uid){
        const uid=model.clean(input.uid,128),existing=(await store.grants(id)).find(item=>item.uid===uid);
        if(!existing)throw fail("Cet accès n’existe pas pour cette compétition.","not-found");
        target=input.active===false?{uid,active:true}:(await lookupAccounts([uid]))[0];
      }else target=await lookupUser(model.clean(input.email,180));
      if(!target?.uid||target.active!==true)throw fail("Compte LivePalmes actif existant requis.","not-found");
      if(input.active!==false){
        const current=await store.config(id),enabled=model.parseJson(current?.enabled_consoles_json,[]);
        if(input.manage!==true&&!(input.consoles||[]).length)throw new TypeError('Choisir au moins une console.');
        if((input.consoles||[]).some(role=>!enabled.includes(role)))throw new TypeError('Choisir uniquement les consoles activées pour cette compétition.');
      }
      return finish(await store.grant(id,actor,input,target),{revokeUid:target.uid});
    }
    throw new TypeError("Action Direct inconnue.");
  };
}
async function readActor(request,{db,adminUids}) {
  const uid=request.auth?.uid;if(!uid)throw fail("Connexion LivePalmes requise.","unauthenticated");
  function AccessError(code,message,details){return Object.assign(fail(message,code),details?{details}:{});}
  const {data}=await require("./current-access-profile").readCurrentAccessProfile(request,{db,HttpsError:AccessError});
  const capabilities=data.capabilities||{},scope=data.accessScopes?.['engagements.region.manage']||{};
  return {uid,label:model.clean(data.displayName||[data.firstName,data.lastName].filter(Boolean).join(' ')||data.email||'Compte LivePalmes',160),national:capabilities['admin.full']===true||capabilities['engagements.national.manage']===true,region:capabilities['engagements.region.manage']===true,regionId:scope.scopeId||data.regionId||''};
}
module.exports={createService,readActor};
