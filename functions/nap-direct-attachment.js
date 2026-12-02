"use strict";
const {execute}=require("./nap-query");
const {lastDay,validDay}=require("./nap-direct-state");
const {competitionId,hash,parseJson}=require("./nap-direct-model");

// This exclusive configuration state holds a reference in the JSON slot for
// consoles. An attached row never owns consoles, publications or participants.
const STATE="attached";

function targetId(row) {
  if(row?.state!==STATE)return null;
  const id=parseJson(row.enabled_consoles_json)?.linkedCompetitionId;
  return Number.isSafeInteger(id)&&id>0&&id!==Number(row.competition_id)?id:null;
}
const attachmentKey=row=>row?.state===STATE?parseJson(row.enabled_consoles_json)?.attachmentKey:null;

function covers(source,target) {
  const end=lastDay(source.date,source.endDate);
  return Boolean(end&&validDay(target.date)&&target.date<=source.date&&lastDay(target.date,target.endDate)>=end);
}

async function change({pool,store,source,actor,input,attach,journal,fail}) {
  const id=source.nativeId, target=competitionId(input.targetCompetitionId);
  if(id===target)throw new TypeError("Choisir un autre Direct.");
  if(!/^[a-zA-Z0-9_-]{16,64}$/.test(input.operationKey||""))throw new TypeError("Identifiant de demande requis.");
  if(!attach&&!/^[a-f0-9]{64}$/.test(input.attachmentKey||""))throw new TypeError("Version du rattachement requise.");
  if(attach){
    const destination=await store.native(target);
    if(destination.level!=="national"||destination.canceled||source.canceled||!covers(source,destination)){
      throw fail("Choisir une compétition nationale dont les dates couvrent celles de cette fiche.");
    }
  }
  const action=attach?"attach":"detach", expected=attach?target:null;
  const key=hash([input.operationKey,null]);
  const connection=await pool.getConnection();
  let started=false;
  try{
    await connection.beginTransaction();started=true;
    const configs=new Map();
    // Both endpoints use the existing configuration key, in canonical lock order.
    for(const key of (attach?[id,target].sort((a,b)=>a-b):[id])){
      configs.set(key,await store.config(key,connection,true));
    }
    const current=configs.get(id), linked=targetId(current);
    const receipt=(await execute(connection,"SELECT action,after_json FROM livepalmes_direct_publications WHERE environment=? AND competition_id=? AND id=? LIMIT 1",[...store.scope(id),key]))[0];
    if(receipt){
      const previous=parseJson(receipt.after_json);
      if(receipt.action!==action||previous?.targetCompetitionId!==target||linked!==expected||
          (attach?attachmentKey(current)!==key:current||previous.attachmentKey!==input.attachmentKey)){
        throw fail("Le rattachement a changé. Actualiser avant de confirmer.","aborted");
      }
    }else if(attach){
      if(current)throw fail("Cette fiche possède déjà un Direct ou un rattachement.");
      if(store.effectiveState(configs.get(target))!=="active")throw fail("Choisir un Direct national actif.");
      await execute(connection,"INSERT INTO livepalmes_direct_competitions (environment,competition_id,state,public_visible,enabled_consoles_json,documents_json,public_revision,version,created_at,updated_at,created_by,updated_by) VALUES (?,?,?,0,?,JSON_ARRAY(),0,1,UTC_TIMESTAMP(6),UTC_TIMESTAMP(6),?,?)",[...store.scope(id),STATE,JSON.stringify({linkedCompetitionId:target,attachmentKey:key}),actor.uid,actor.uid]);
    }else{
      if(linked!==target||attachmentKey(current)!==input.attachmentKey)throw fail("Le rattachement a changé. Actualiser avant de confirmer.","aborted");
      await execute(connection,"DELETE FROM livepalmes_direct_competitions WHERE environment=? AND competition_id=? AND state=?",[...store.scope(id),STATE]);
    }
    if(!receipt)await journal(connection,id,actor,{action,before:{linkedCompetitionId:linked},after:{linkedCompetitionId:expected,targetCompetitionId:target,attachmentKey:attach?key:input.attachmentKey},operationKey:input.operationKey});
    await connection.commit();started=false;
    return {linkedCompetitionId:expected};
  }catch(error){
    if(started)await connection.rollback();
    throw error;
  }finally{
    connection.release();
  }
}

module.exports={STATE,targetId,attachmentKey,change};
