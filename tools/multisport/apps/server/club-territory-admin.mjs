import { createHash } from 'node:crypto';
import { AccessUid, CentralId, Revision, OperationId } from '@livepalmes/contracts';
import { accessTransaction, workflowAccessContext, evaluateAccess } from './access-admin.mjs';

const journalSchema='club-territory-change/v1';
const sourceRef='multisport-club-territory-admin/v1';
const maxRevision=18446744073709551615n;
export class ClubTerritoryAdminError extends Error {
  constructor(status,code,message){super(message);this.name='ClubTerritoryAdminError';this.status=status;this.code=code;}
}
const fail=(status,code,message)=>{throw new ClubTerritoryAdminError(status,code,message);};
const denied=()=>fail(403,'territory_access_denied','Validation du référentiel commun requise.');
const parse=(schema,value)=>{const checked=schema.safeParse(value);if(!checked.success)fail(400,'territory_input_invalid','Informations de territoire invalides.');return checked.data;};
const nullableId=value=>value===null?null:parse(CentralId,value);
const text=(value,max)=>typeof value==='string'&&value.trim()===value&&value.length>0&&value.length<=max&&!/[\p{Cc}]/u.test(value);
const requestHash=(clubId,input)=>createHash('sha256').update(JSON.stringify([clubId,input.operationId,input.expectedVersion,input.territoryId,input.reason,input.evidenceRef])).digest('hex');
const isArchived=row=>row.structure_status==='archived'||row.archived_at!==null;
const nextVersion=value=>{const version=BigInt(value);if(version>=maxRevision)fail(409,'version_exhausted','Version maximale atteinte.');return String(version+1n);};

export function parseClubTerritoryCorrection(input){
  if(!input||typeof input!=='object'||Array.isArray(input)||Object.keys(input).sort().join(',')!=='evidenceRef,expectedVersion,operationId,reason,territoryId'||!text(input.reason,600)||!text(input.evidenceRef,255))fail(400,'territory_input_invalid','Le motif et la preuve de correction sont obligatoires.');
  return {operationId:parse(OperationId,input.operationId),expectedVersion:parse(Revision,input.expectedVersion),territoryId:nullableId(input.territoryId),reason:input.reason,evidenceRef:input.evidenceRef};
}
export function canValidateClubTerritory(context,actor,at=new Date()){
  const validProfile=!actor?.profile||actor.profile.status==='active';
  return validProfile&&context?.uid===actor?.uid&&context?.msStatus!=='suspended'&&(
    (context.managementAllowed===true&&actor.profile?.status==='active'&&actor.profile.capabilities?.['admin.full']===true)||
    evaluateAccess(context,'ms.reference.validate',{type:'general'},at));
}
const regionView=row=>row?{id:String(row.id),code:row.code,name:row.name}:null;
const sameId=(a,b)=>a===null?b===null:b!==null&&String(a)===String(b);
const territoryView=(current,centralRegion,legacy)=>({territory:current,legacyFallback:legacy,effectiveRegion:centralRegion??legacy});
async function clubRow(conn,id,lock){
  const [[club]]=await conn.execute(`SELECT id,version,territory_id,country_code,structure_status,archived_at FROM ms_clubs WHERE id=?${lock?' FOR UPDATE':''}`,[id]);
  if(!club)fail(404,'club_not_found','Club introuvable.');return club;
}
async function nativeFallback(conn,clubId){
  const [rows]=await conn.execute("SELECT DISTINCT t.id,t.code,t.name FROM ms_club_source_ids s JOIN clubs n ON n.num_club=CAST(s.source_id AS UNSIGNED) JOIN ms_territory_source_ids tr ON tr.source_system='NAP_NATIVE' AND tr.source_code=CAST(n.comite_club AS CHAR) JOIN ms_territories t ON t.id=tr.territory_id WHERE s.club_id=? AND s.source_system='NAP' AND s.source_entity='clubs' AND s.source_id REGEXP '^[1-9][0-9]{0,9}$' AND t.type='region' AND t.active=1 LIMIT 2",[clubId]);
  return rows.length===1?regionView(rows[0]):null;
}
async function currentTerritory(conn,club){
  if(club.territory_id===null)return {territory:null,centralRegion:null};
  const [[row]]=await conn.execute("SELECT t.id,t.code,t.name,r.id AS route_id,r.code AS route_code,r.name AS route_name FROM ms_territories t LEFT JOIN ms_territories r ON t.active=1 AND r.id=COALESCE(t.routing_region_id,IF(t.type='region',t.id,NULL)) AND r.active=1 AND r.type='region' WHERE t.id=?",[String(club.territory_id)]);
  if(!row)fail(503,'territory_integrity','Le référentiel territorial est incohérent.');
  return {territory:regionView(row),centralRegion:row.route_id===null?null:regionView({id:row.route_id,code:row.route_code,name:row.route_name})};
}
async function choices(conn){
  const [rows]=await conn.query("SELECT id,code,name FROM ms_territories WHERE type='region' AND active=1 ORDER BY name,id LIMIT 257");
  if(rows.length>256)fail(503,'territory_integrity','Le référentiel territorial est incohérent.');return rows.map(regionView);
}
async function authorize(conn,actor,write){
  if(!actor||!AccessUid.safeParse(actor.uid).success||(actor.profile&&actor.profile.status!=='active'))denied();
  if(write){
    // Same lock order as access-grant writers, without bootstrapping unrelated catalogue rows.
    await conn.execute("SELECT code FROM ms_role_profiles WHERE code='general' FOR SHARE");
    await conn.execute('SELECT firebase_uid FROM ms_accounts WHERE firebase_uid=? FOR SHARE',[actor.uid]);
  }
  const context=await workflowAccessContext(conn,actor.uid,{legacyGeneral:actor.profile?.status==='active'&&actor.profile.capabilities?.['admin.full']===true});
  if(!canValidateClubTerritory(context,actor))denied();
}
function receipt(input,clubId,version,changed,replayed=false){return {operationId:input.operationId,clubId,version,territoryId:input.territoryId,changed,replayed};}
async function previousReceipt(conn,clubId,actor,input,hash){
  const [[row]]=await conn.execute('SELECT club_id,actor_uid,source_ref,action,resulting_version,after_values FROM ms_club_changes WHERE operation_id=?',[input.operationId]);
  if(!row)return null;
  let after;try{after=typeof row.after_values==='string'?JSON.parse(row.after_values):row.after_values;}catch{after=null;}
  if(String(row.club_id)!==clubId||row.actor_uid!==actor.uid||row.source_ref!==sourceRef||row.action!=='admin-territory'||after?.schema!==journalSchema||after.requestHash!==hash||typeof after.changed!=='boolean')fail(409,'operation_conflict','Cet identifiant d’opération est déjà utilisé.');
  return receipt(input,clubId,String(row.resulting_version),after.changed,true);
}
export function createClubTerritoryAdminService(pool){
  return {
    async detail(rawId,actor){
      const clubId=parse(CentralId,rawId);
      return accessTransaction(pool,true,async conn=>{
        await authorize(conn,actor,false);
        const club=await clubRow(conn,clubId,false);
        const current=await currentTerritory(conn,club),legacy=await nativeFallback(conn,clubId);
        return {clubId,version:String(club.version),...territoryView(current.territory,current.centralRegion,legacy),canClear:!isArchived(club)&&legacy===null,editable:!isArchived(club),regions:await choices(conn)};
      });
    },
    async mutate(rawId,rawInput,actor){
      const clubId=parse(CentralId,rawId),input=parseClubTerritoryCorrection(rawInput),hash=requestHash(clubId,input);
      try{return await accessTransaction(pool,false,async conn=>{
        await authorize(conn,actor,true);
        const club=await clubRow(conn,clubId,true);
        const replay=await previousReceipt(conn,clubId,actor,input,hash);if(replay)return replay;
        if(String(club.version)!==input.expectedVersion)fail(409,'stale_version','La fiche du club a changé. Actualisez-la avant de continuer.');
        if(isArchived(club))fail(409,'club_archived','Ce club est archivé et son historique est conservé.');
        const legacy=await nativeFallback(conn,clubId),current=await currentTerritory(conn,club);
        if(input.territoryId===null&&legacy)fail(409,'legacy_region_fallback','La région NAP de ce club existe et resterait utilisée. La suppression de cette région nécessite un arbitrage dédié.');
        let target=null;
        if(input.territoryId!==null){
          const [[row]]=await conn.execute("SELECT id,code,name,country_code FROM ms_territories WHERE id=? AND type='region' AND active=1 FOR SHARE",[input.territoryId]);
          if(!row)fail(409,'invalid_region','La région est absente ou inactive.');
          if(club.country_code!==null&&row.country_code!==null&&club.country_code!==row.country_code)fail(409,'country_mismatch','La région ne correspond pas au pays enregistré du club.');
          target=regionView(row);
        }
        const version=nextVersion(input.expectedVersion),changed=!sameId(club.territory_id,input.territoryId);
        const [result]=await conn.execute('UPDATE ms_clubs SET territory_id=?,version=?,updated_at=UTC_TIMESTAMP(3) WHERE id=? AND version=?',[input.territoryId,version,clubId,input.expectedVersion]);
        if(result.affectedRows!==1)fail(409,'stale_version','La fiche du club a changé. Actualisez-la avant de continuer.');
        if(changed)await conn.execute("INSERT INTO ms_club_field_provenance (club_id,field_code,source_type,source_ref,approved_by_uid,confirmed_at,club_version) VALUES (?,'territory_id','national',?,?,UTC_TIMESTAMP(3),?) AS incoming ON DUPLICATE KEY UPDATE source_type=incoming.source_type,source_ref=incoming.source_ref,approved_by_uid=incoming.approved_by_uid,confirmed_at=incoming.confirmed_at,club_version=incoming.club_version",[clubId,input.evidenceRef,actor.uid,version]);
        const before={schema:journalSchema,expectedVersion:input.expectedVersion,values:territoryView(current.territory,current.centralRegion,legacy)};
        const after={schema:journalSchema,requestHash:hash,changed,reason:input.reason,evidenceRef:input.evidenceRef,values:territoryView(target,target,legacy)};
        await conn.execute('INSERT INTO ms_club_changes (club_id,operation_id,resulting_version,action,actor_uid,source_ref,before_values,after_values,changed_at) VALUES (?,?,?,\'admin-territory\',?,?,?,?,UTC_TIMESTAMP(3))',[clubId,input.operationId,version,actor.uid,sourceRef,JSON.stringify(before),JSON.stringify(after)]);
        return receipt(input,clubId,version,changed);
      });}catch(error){if(error?.code==='ER_DUP_ENTRY')fail(409,'operation_conflict','Cette opération entre en conflit avec une modification existante.');throw error;}
    },
  };
}
