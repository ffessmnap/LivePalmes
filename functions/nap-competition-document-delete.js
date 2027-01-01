"use strict";

const {createHash}=require("node:crypto");
const {isDeepStrictEqual}=require("node:util");
const {positiveId}=require("./nap-calendar-values");
const documents=require("./nap-competition-documents");
const {documentOptionsContract}=require("./nap-document-options-contract");

async function targetAssociations(query, documentId) {
  const targets=await query("SELECT id,cible FROM documents_cibles FORCE INDEX (livepalmes_document_cible) WHERE document=? ORDER BY cible LIMIT 101", [documentId]);
  if(targets.length>100)throw new RangeError("Trop de rattachements documentaires : maintenance nécessaire.");
  return targets;
}

function deletionPlans(before, authority, targets) {
  // Reuse the exact native document and competition guards, including NULL-safe
  // comparisons. Refuse an unexpected SQL plan before touching either table.
  const plan=documents.writePlan("delete",before,null,authority);
  const prefix="DELETE FROM documents WHERE ", suffix=" LIMIT 1";
  if(!plan.sql.startsWith(prefix)||!plan.sql.endsWith(suffix))throw new TypeError("Plan de suppression documentaire à vérifier.");
  const guard=plan.sql.slice(prefix.length,-suffix.length);
  const parent={sql:`${prefix}${guard} AND NOT EXISTS (SELECT 1 FROM documents_cibles FORCE INDEX (livepalmes_document_cible) WHERE document=?)${suffix}`,
    values:[...plan.values,before.id]};
  const associations=targets.length?{
    sql:`DELETE FROM documents_cibles WHERE document=? AND (id,cible) IN (${targets.map(()=>"(?,?)").join(",")}) AND EXISTS (SELECT 1 FROM documents FORCE INDEX (PRIMARY) WHERE ${guard}) LIMIT 100`,
    values:[before.id,...targets.flatMap(target=>[target.id,target.cible]),...plan.values]
  }:null;
  return {parent,associations};
}

async function mutate(pool,input,services) {
  const id=positiveId(input.competitionId), action="delete";
  if(input.action!==action||typeof input.actorUid!=="string"||!input.actorUid||input.actorUid.length>128)throw new TypeError("Action de document invalide.");
  const documentId=Number(/^nap-([1-9]\d*)$/.exec(input.documentId)?.[1]);
  if(!Number.isSafeInteger(documentId)||documentId>2147483647||documentId<=0)throw new TypeError("Document NAP requis.");
  const connection=await pool.getConnection();
  let locked=false;
  const query=async(sql,values=[])=>(await connection.execute({sql,timeout:10000},values))[0];
  try {
    const lock=`lp-documents-${id}`;
    if(Number((await query("SELECT GET_LOCK(?,0) AS acquired",[lock]))[0]?.acquired)!==1)throw new TypeError("Documents en cours de modification. Réessayez.");
    locked=lock;
    const authority=await services.authorize(connection,id,action);
    if(!authority?.parameter_id)throw new TypeError("Paramètres de compétition NAP requis.");
    const tables=await query("SELECT TABLE_NAME,ENGINE,TABLE_COLLATION FROM information_schema.TABLES WHERE TABLE_SCHEMA=DATABASE() AND TABLE_NAME IN ('documents','documents_cibles','livepalmes_document_options') LIMIT 4");
    if(tables.length!==3||!tables.some(t=>t.TABLE_NAME==='documents'&&['MyISAM','InnoDB'].includes(t.ENGINE))||!tables.some(t=>t.TABLE_NAME==='documents_cibles'&&['MyISAM','InnoDB'].includes(t.ENGINE))||!tables.some(t=>t.TABLE_NAME==='livepalmes_document_options'&&t.ENGINE==='InnoDB'&&t.TABLE_COLLATION==='utf8mb4_unicode_ci'))throw new TypeError("Structure des documents à vérifier.");
    const columns=await query("SELECT COLUMN_NAME,COLUMN_TYPE,IS_NULLABLE,COLUMN_DEFAULT,EXTRA FROM information_schema.COLUMNS WHERE TABLE_SCHEMA=DATABASE() AND TABLE_NAME='livepalmes_document_options' ORDER BY ORDINAL_POSITION LIMIT 13");
    const indexes=await query("SELECT INDEX_NAME,COLUMN_NAME,SEQ_IN_INDEX,NON_UNIQUE,SUB_PART FROM information_schema.STATISTICS WHERE TABLE_SCHEMA=DATABASE() AND TABLE_NAME='livepalmes_document_options' ORDER BY INDEX_NAME,SEQ_IN_INDEX LIMIT 3");
    documentOptionsContract(columns,indexes);
    const current=await documents.rows(connection,id), existing=current.find(row=>Number(row.id)===documentId);
    if(!existing)throw new TypeError("Document introuvable dans cette compétition.");
    if(input.expectedFingerprint!==documents.item(existing).napFingerprint)throw new TypeError("Le document a changé. Rechargez avant d'enregistrer.");
    const triggers=await query("SELECT TRIGGER_NAME FROM information_schema.TRIGGERS WHERE TRIGGER_SCHEMA=DATABASE() AND EVENT_OBJECT_TABLE IN ('documents','documents_cibles','livepalmes_document_options') LIMIT 1");
    if(triggers.length)throw new TypeError("Déclencheur de document à vérifier.");

    // Keep the existing journal identity, including for operations interrupted
    // before this protection was deployed.
    const operation=createHash("sha256").update(JSON.stringify([id,input.actorUid,documentId,action,input.expectedFingerprint||"",null,null])).digest("hex");
    if(await services.audit.read(operation))throw new TypeError("Cette opération dispose déjà d'une sauvegarde. Rechargez ; vérifiez son état avant de la reprendre.");
    const before=Object.fromEntries(documents.FIELDS.map(key=>[key,existing[key]]));
    const previous=existing.document_id==null?null:Object.fromEntries(documents.OPTIONS.map(key=>[key,["document_id","size","version"].includes(key)?Number(existing[key]):existing[key]]));
    if(previous&&(!Number.isSafeInteger(previous.version)||previous.version<1||previous.version>=Number.MAX_SAFE_INTEGER))throw new TypeError("Version de document à vérifier.");
    const targets=await targetAssociations(query,documentId);
    const plans=deletionPlans(before,authority,targets);
    await services.audit.prepare(operation,{kind:"nap-document",competitionId:id,action,actorUid:input.actorUid,before,previous,after:null,extra:null,upload:null,targets});
    if(!isDeepStrictEqual(await services.authorize(connection,id,action),authority))throw new TypeError("La compétition a changé. Rechargez avant d'enregistrer.");

    // MyISAM cannot roll back these writes. Delete only journalled associations
    // first; the guarded parent deletion refuses any remaining or new link.
    if(plans.associations){
      const removed=await query(plans.associations.sql,plans.associations.values);
      if(removed.affectedRows!==targets.length)throw new Error("Rattachements documentaires à vérifier : sauvegarde conservée.");
    }
    const deleted=await query(plans.parent.sql,plans.parent.values);
    if(deleted.affectedRows!==1)throw new Error("Document NAP à vérifier : sauvegarde conservée.");
    await query("DELETE FROM livepalmes_document_options WHERE document_id=? LIMIT 1",[documentId]);
    const verified=await documents.rows(connection,id);
    if(verified.some(row=>Number(row.id)===documentId)||(await targetAssociations(query,documentId)).length)throw new Error("Document et rattachements à vérifier : sauvegarde conservée.");
    await services.audit.complete(operation,{competitionId:id,documentId,action,verified:true});

    let storageDeleted=true;
    if(previous?.storage_path){
      if(!/^competition-documents\/nap\/[a-f0-9-]{36}\.[a-z0-9]+$/.test(previous.storage_path))storageDeleted=false;
      else try{await services.deleteFile(previous.storage_path);}catch{storageDeleted=false;}
    }
    return {ok:true,source:"nap",competitionId:input.competitionId,calendarEventId:input.calendarEventId||"",documentId:`nap-${documentId}`,storageDeleted,documents:verified.map(row=>documents.item(row,{includeUploader:true})).filter(row=>row.url)};
  }finally{
    try{if(locked)await query("SELECT RELEASE_LOCK(?)",[locked]);}finally{connection.release();}
  }
}

module.exports={mutate};
