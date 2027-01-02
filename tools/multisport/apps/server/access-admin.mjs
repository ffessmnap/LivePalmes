import { createHash } from 'node:crypto';
import { AccessUid, AccessAdminMutation, AccessAdminReceipt, AccessAccountDetail, AccessSelf, AccessAdminOptions, AccessAccountSummary, AccessGrant, AccessScope, AccessResource, AccessCapability, roleScopeType } from '@livepalmes/contracts';

const MAX_REVISION = 18446744073709551615n;
const MAX_GRANTS = 128;
const sourceRef = 'multisport-access-admin/v1';
const roleDefinitions = Object.freeze([
  {code:'general',label:'Administrateur général',scopeType:'general',capabilities:['ms.access.manage','ms.admin.common','ms.reference.validate'],version:'1'},
  {code:'national',label:'Administrateur national',scopeType:'national',capabilities:['ms.discipline.manage','ms.access.region.grant','ms.access.club.review.national'],version:'1'},
  {code:'regional',label:'Administrateur régional',scopeType:'regional',capabilities:['ms.region.manage','ms.access.club.review.regional'],version:'1'},
  {code:'club',label:'Administrateur de club',scopeType:'club',capabilities:['ms.club.manage'],version:'1'},
  {code:'reference-validator',label:'Validateur du référentiel commun',scopeType:'general',capabilities:['ms.reference.validate'],version:'1'},
]);
const rolesByCode = new Map(roleDefinitions.map(role=>[role.code,role]));
const allRoleCodes = roleDefinitions.map(role=>role.code);
const capabilityScopes = new Map(roleDefinitions.flatMap(role=>role.capabilities.map(code=>[code,role.scopeType])));
const sameValues = (a,b) => JSON.stringify(a) === JSON.stringify(b);
const sorted = values => [...values].sort();
const matchers = values => values.map(()=>'?').join(',');

export class AccessAdminError extends Error {
  constructor(status,code,message) { super(message);this.name='AccessAdminError';this.status=status;this.code=code; }
}
const reject = (status,code,message) => { throw new AccessAdminError(status,code,message); };
const conflict = (message='Cette habilitation a changé. Actualisez la fiche avant de continuer.')=>reject(409,'stale_version',message);
const invalidCatalog = ()=>reject(503,'access_catalog_unavailable','Le catalogue des habilitations est incohérent ou indisponible.');
function exactUid(value) {
  const parsed = AccessUid.safeParse(value);
  if(!parsed.success)reject(400,'invalid_uid','Identifiant Firebase invalide.');
  return parsed.data;
}
function nextVersion(current) {
  const number=BigInt(current);
  if(number>=MAX_REVISION)reject(409,'version_exhausted','Version maximale atteinte.');
  return String(number+1n);
}
function utc(value) {
  if(value===null)return null;
  if(value instanceof Date)return value.toISOString();
  const match=/^(\d{4}-\d{2}-\d{2})[ T](\d{2}:\d{2}:\d{2})(?:\.(\d{1,3}))?Z?$/.exec(String(value));
  if(!match)invalidCatalog();
  const iso=match[1]+'T'+match[2]+'.'+(match[3]??'').padEnd(3,'0')+'Z';
  if(!Number.isFinite(Date.parse(iso)))invalidCatalog();
  return iso;
}
const sqlTime = value=>value===null?null:value.replace('T',' ').slice(0,-1);
const jsonValue = value=>typeof value==='string'?JSON.parse(value):value;
const json = value=>value===null?null:JSON.stringify(value);
const label = (name, fallback)=>String(name??'').trim()||fallback;
function makeScope(row) {
  if(row.scope_type==='general'&&row.club_id===null&&row.discipline_id===null&&row.territory_id===null)return {type:'general'};
  if(row.scope_type==='national'&&row.club_id===null&&row.discipline_id!==null&&row.territory_id===null)return {type:'national',disciplineId:String(row.discipline_id)};
  if(row.scope_type==='regional'&&row.club_id===null&&row.discipline_id!==null&&row.territory_id!==null)return {type:'regional',disciplineId:String(row.discipline_id),territoryId:String(row.territory_id)};
  if(row.scope_type==='club'&&row.club_id!==null&&row.discipline_id===null&&row.territory_id===null)return {type:'club',clubId:String(row.club_id)};
  return invalidCatalog();
}
function scopeColumns(scope) {
  const club=scope.clubId??null, discipline=scope.disciplineId??null, territory=scope.territoryId??null;
  return {club,discipline,territory,key:[scope.type,club??'0',discipline??'0',territory??'0'].join(':')};
}
function scopeLabel(scope,row) {
  switch(scope.type){
    case 'general':return 'Ensemble LivePalmes Multisport';
    case 'national':return label(row.discipline_name,scope.disciplineId);
    case 'regional':return label(row.discipline_name,scope.disciplineId)+' · '+label(row.territory_name,scope.territoryId);
    case 'club':return label(row.club_name,'Club '+scope.clubId);
    default:return invalidCatalog();
  }
}
function scopeAvailable(scope,row) {
  if(scope.type==='club')return row.club_state!==null&&row.club_state!=='archived'&&row.club_archived_at===null;
  if(scope.type==='regional')return row.territory_type==='region'&&Number(row.territory_active)===1;
  return true;
}
function effectiveAt(grant,now) {
  return grant.status==='active'&&grant.revokedAt===null&&grant.effectiveAt<=now&&(grant.expiresAt===null||grant.expiresAt>now);
}

// Resource attributes must be resolved from the server, not trusted from a selected UI context.
// A single effective grant must contain the capability AND the entire resource scope.
export function evaluateAccess(context,capability,resource,at=new Date()) {
  const parsed=AccessAccountDetail.safeParse({uid:context?.uid,msStatus:context?.msStatus,revision:context?.revision,grants:context?.grants});
  const target=AccessResource.safeParse(resource);
  const requested=AccessCapability.safeParse(capability);
  if(!parsed.success||!target.success||!requested.success||parsed.data.msStatus!=='active')return false;
  let now;
  try { now=new Date(at).toISOString(); } catch { return false; }
  return parsed.data.grants.some(grant=>{
    const role=rolesByCode.get(grant.roleCode);
    if(!role||grant.roleVersion!==role.version||!sameValues(sorted(grant.capabilities),sorted(role.capabilities))||!grant.capabilities.includes(capability)||!grant.effective||!effectiveAt(grant,now))return false;
    const scope=grant.scope,resource=target.data;
    if(scope.type==='general')return resource.type==='general';
    if(scope.type==='club')return resource.type==='club'&&resource.clubId===scope.clubId&&(!resource.disciplineId||grant.activeDisciplineIds.includes(resource.disciplineId));
    if(resource.type==='general'||resource.disciplineId!==scope.disciplineId)return false;
    if(scope.type==='national')return true;
    return resource.type!=='national'&&resource.territoryId===scope.territoryId;
  });
}
// Documented future delegation rule. Not used to authorize the mutation routes of this phase.
export function canManageFutureGrant(context,roleCode,scope,at=new Date()) {
  const valid=rolesByCode.get(roleCode),parsed=AccessScope.safeParse(scope);
  if(!valid||!parsed.success||valid.scopeType!==parsed.data.type)return false;
  scope=parsed.data;
  if(evaluateAccess(context,'ms.access.manage',{type:'general'},at))return true;
  return roleCode==='regional'&&scope.type==='regional'&&evaluateAccess(context,'ms.access.region.grant',{type:'regional',disciplineId:scope.disciplineId,territoryId:scope.territoryId},at);
}

async function transaction(pool,readOnly,operation) {
  const conn=await pool.getConnection();let started=false,destroyed=false;
  try{
    await conn.query(readOnly?'SET TRANSACTION ISOLATION LEVEL REPEATABLE READ':'SET TRANSACTION ISOLATION LEVEL READ COMMITTED');
    await conn.query(readOnly?'START TRANSACTION WITH CONSISTENT SNAPSHOT, READ ONLY':'START TRANSACTION READ WRITE');started=true;
    const result=await operation(conn);
    if(readOnly)await conn.rollback();else await conn.commit();started=false;return result;
  }catch(error){
    if(started){try{await conn.rollback();}catch{destroyed=true;conn.destroy();throw error;}}
    throw error;
  }finally{if(!destroyed)conn.release();}
}
async function dbNow(conn) {
  const [[row]]=await conn.query('SELECT UTC_TIMESTAMP(3) AS now');return utc(row.now);
}
const accountQuery='SELECT firebase_uid,status,version FROM ms_accounts WHERE firebase_uid=?';
async function account(conn,uid,lock=false) {
  const [[row]]=await conn.execute(accountQuery+(lock?' FOR UPDATE':''),[uid]);return row??null;
}
function accountDetail(uid,row,grants) {
  return AccessAccountDetail.parse({uid,msStatus:row?.status??'unregistered',revision:row?String(row.version):null,grants});
}

async function catalog(conn,codes,requireComplete=true) {
  if(!codes.length)return new Map();
  const placeholders=matchers(codes);
  const [profiles]=await conn.execute(`SELECT code,discipline_id FROM ms_role_profiles WHERE code IN (${placeholders})`,codes);
  const [versions]=await conn.execute(`SELECT role_code,version FROM ms_role_profile_versions WHERE role_code IN (${placeholders}) LIMIT 6`,codes);
  const [permissions]=await conn.execute(`SELECT r.role_code,r.role_version,r.capability_code,c.scope_type FROM ms_role_capabilities r JOIN ms_capabilities c ON c.code=r.capability_code WHERE r.role_code IN (${placeholders}) LIMIT 65`,codes);
  if(versions.length>5||permissions.length>64)invalidCatalog();
  for(const row of profiles)if(!rolesByCode.has(row.code)||row.discipline_id!==null)invalidCatalog();
  for(const row of versions)if(String(row.version)!==rolesByCode.get(row.role_code)?.version)invalidCatalog();
  for(const row of permissions){const role=rolesByCode.get(row.role_code);if(!role||String(row.role_version)!==role.version||!role.capabilities.includes(row.capability_code)||capabilityScopes.get(row.capability_code)!==row.scope_type)invalidCatalog();}
  const complete=new Map();
  for(const code of codes){
    const role=rolesByCode.get(code);if(!role)invalidCatalog();
    const found=profiles.some(row=>row.code===code)&&versions.some(row=>row.role_code===code)&&sameValues(sorted(permissions.filter(row=>row.role_code===code).map(row=>row.capability_code)),sorted(role.capabilities));
    if(found)complete.set(code,role);else if(requireComplete)invalidCatalog();
  }
  return complete;
}
async function ensureCatalog(conn,uid) {
  // One fixed catalogue row serialises writers, including the first seed and last-club-admin decisions.
  const placeholders=matchers(allRoleCodes);
  const [before]=await conn.execute(`SELECT code FROM ms_role_profiles WHERE code IN (${placeholders})`,allRoleCodes);
  await conn.execute("INSERT INTO ms_role_profiles (code,discipline_id) VALUES ('general',NULL) ON DUPLICATE KEY UPDATE code=ms_role_profiles.code");
  const known=await catalog(conn,allRoleCodes,false);
  if(known.size===roleDefinitions.length)return;
  // The only permitted incomplete state is our own new sentinel in a previously empty catalogue.
  // An altered published role must fail closed; never silently repair missing permissions.
  const [current]=await conn.execute(`SELECT code FROM ms_role_profiles WHERE code IN (${placeholders})`,allRoleCodes);
  const [versions]=await conn.execute(`SELECT role_code FROM ms_role_profile_versions WHERE role_code IN (${placeholders}) LIMIT 1`,allRoleCodes);
  if(before.length||!sameValues(current.map(row=>row.code),['general'])||versions.length)invalidCatalog();
  const cp=[...capabilityScopes].map(([code,scope])=>[code,scope]);
  await conn.execute(`INSERT INTO ms_capabilities (code,scope_type) VALUES ${cp.map(()=>'(?,?)').join(',')} ON DUPLICATE KEY UPDATE code=ms_capabilities.code`,cp.flat());
  await conn.execute(`INSERT INTO ms_role_profiles (code,discipline_id) VALUES ${roleDefinitions.map(()=>'(?,NULL)').join(',')} ON DUPLICATE KEY UPDATE code=ms_role_profiles.code`,allRoleCodes);
  await conn.execute(`INSERT INTO ms_role_profile_versions (role_code,version,approved_at,approved_by_uid) VALUES ${roleDefinitions.map(()=>'(?,1,UTC_TIMESTAMP(3),?)').join(',')} ON DUPLICATE KEY UPDATE role_code=ms_role_profile_versions.role_code`,roleDefinitions.flatMap(role=>[role.code,uid]));
  const pairs=roleDefinitions.flatMap(role=>role.capabilities.map(capability=>[role.code,capability]));
  await conn.execute(`INSERT INTO ms_role_capabilities (role_code,role_version,capability_code) VALUES ${pairs.map(()=>'(?,1,?)').join(',')} ON DUPLICATE KEY UPDATE role_code=ms_role_capabilities.role_code`,pairs.flat());
  await catalog(conn,allRoleCodes);
}
const grantColumns=`g.id,g.role_code,g.role_version,g.scope_type,g.club_id,g.discipline_id,g.territory_id,g.scope_key,g.status,g.effective_at,g.expires_at,g.revoked_at,g.version,
 d.name AS discipline_name,t.name AS territory_name,t.type AS territory_type,t.active AS territory_active,c.official_name AS club_name,c.structure_status AS club_state,c.archived_at AS club_archived_at`;
const grantFrom=`FROM ms_access_grants g LEFT JOIN ms_disciplines d ON d.id=g.discipline_id LEFT JOIN ms_territories t ON t.id=g.territory_id LEFT JOIN ms_clubs c ON c.id=g.club_id`;
async function decorateGrants(conn,rows,accountRow,now) {
  const roles=await catalog(conn,[...new Set(rows.map(row=>row.role_code))]);
  const clubIds=[...new Set(rows.filter(row=>row.club_id!==null).map(row=>String(row.club_id)))];
  const clubMemberships=new Map(clubIds.map(id=>[id,[]]));
  if(clubIds.length){
    const [active]=await conn.execute(`SELECT club_id,discipline_id FROM ms_club_disciplines WHERE club_id IN (${matchers(clubIds)}) AND operational_status='active' ORDER BY club_id,discipline_id LIMIT ${MAX_GRANTS*64+1}`,clubIds);
    if(active.length>MAX_GRANTS*64)invalidCatalog();
    for(const row of active){const list=clubMemberships.get(String(row.club_id));if(!list||list.length>=64)invalidCatalog();list.push(String(row.discipline_id));}
  }
  return rows.map(row=>{
    const scope=makeScope(row),role=roles.get(row.role_code);
    if(!role||String(row.role_version)!==role.version||roleScopeType(row.role_code)!==scope.type||scopeColumns(scope).key!==row.scope_key)invalidCatalog();
    const grant={id:String(row.id),roleCode:row.role_code,roleVersion:String(row.role_version),scope,scopeLabel:scopeLabel(scope,row),status:row.status,effectiveAt:utc(row.effective_at),expiresAt:utc(row.expires_at),revokedAt:utc(row.revoked_at),version:String(row.version),capabilities:role.capabilities,activeDisciplineIds:scope.type==='club'?clubMemberships.get(scope.clubId):[]};
    grant.effective=accountRow?.status==='active'&&scopeAvailable(scope,row)&&effectiveAt(grant,now);
    return AccessGrant.parse(grant);
  });
}
async function grantsFor(conn,uid,accountRow,now) {
  if(!accountRow)return [];
  const [rows]=await conn.execute(`SELECT ${grantColumns} ${grantFrom} WHERE g.account_uid=? ORDER BY g.id LIMIT ${MAX_GRANTS+1}`,[uid]);
  if(rows.length>MAX_GRANTS)reject(503,'too_many_grants','Ce compte possède trop d’habilitations pour une consultation complète.');
  return decorateGrants(conn,rows,accountRow,now);
}
async function grantById(conn,uid,id,accountRow,now) {
  const [rows]=await conn.execute(`SELECT ${grantColumns} ${grantFrom} WHERE g.id=? AND g.account_uid=?`,[id,uid]);
  if(rows.length!==1)invalidCatalog();return (await decorateGrants(conn,rows,accountRow,now))[0];
}
async function validateScope(conn,scope) {
  if(scope.type==='club'){
    const [[row]]=await conn.execute('SELECT structure_status,archived_at FROM ms_clubs WHERE id=? FOR SHARE',[scope.clubId]);
    if(!row)reject(404,'club_not_found','Club introuvable.');
    if(row.structure_status==='archived'||row.archived_at!==null)reject(409,'club_archived','Ce club est archivé.');
  }else if(scope.type==='national'||scope.type==='regional'){
    const [[discipline]]=await conn.execute('SELECT id FROM ms_disciplines WHERE id=? FOR SHARE',[scope.disciplineId]);
    if(!discipline)reject(404,'discipline_not_found','Discipline introuvable.');
    if(scope.type==='regional'){
      const [[territory]]=await conn.execute('SELECT type,active FROM ms_territories WHERE id=? FOR SHARE',[scope.territoryId]);
      if(!territory||territory.type!=='region'||Number(territory.active)!==1)reject(409,'invalid_region','La région sélectionnée est absente ou inactive.');
    }
  }
}
const lockGrantColumns='id,account_uid,role_code,role_version,scope_type,club_id,discipline_id,territory_id,scope_key,status,effective_at,expires_at,revoked_at,version';
const hashRequest=(uid,input)=>createHash('sha256').update(JSON.stringify([uid,input.action,input.action==='grant'?[input.roleCode,scopeColumns(input.scope).key,input.expectedVersion,input.expiresAt??null]:[input.grantId,input.expectedVersion],input.reason??null])).digest('hex');
async function replayReceipt(conn,uid,input,actor,hash) {
  const [[row]]=await conn.execute('SELECT actor_uid,target_uid,action,request_hash,after_values,account_version,changed FROM ms_access_audit_events WHERE operation_id=?',[input.operationId]);
  if(!row)return null;
  if(row.actor_uid!==actor||row.target_uid!==uid||row.action!==input.action||row.request_hash!==hash)reject(409,'operation_conflict','Cet identifiant d’opération est déjà utilisé.');
  return AccessAdminReceipt.parse({operationId:input.operationId,grant:jsonValue(row.after_values),accountVersion:String(row.account_version),replayed:true,changed:Number(row.changed)===1});
}
async function advanceAccount(conn,row) {
  const version=nextVersion(String(row.version));
  const [result]=await conn.execute('UPDATE ms_accounts SET version=?,updated_at=UTC_TIMESTAMP(3) WHERE firebase_uid=? AND version=?',[version,row.firebase_uid,String(row.version)]);
  if(result.affectedRows!==1)conflict();return {...row,version};
}
async function preserveLastClubAdmin(conn,row,now,verifySuccessors) {
  if(row.role_code!=='club'||row.status!=='active'||utc(row.effective_at)>now||(row.expires_at!==null&&utc(row.expires_at)<=now))return;
  // The shared catalogue-row lock excludes competing access writers. The club lock also protects against a concurrent scope change.
  await conn.execute('SELECT id FROM ms_clubs WHERE id=? FOR UPDATE',[String(row.club_id)]);
  const [others]=await conn.execute(`SELECT g.account_uid FROM ms_access_grants g JOIN ms_accounts a ON a.firebase_uid=g.account_uid
    WHERE g.club_id=? AND g.role_code='club' AND g.id<>? AND g.status='active' AND g.revoked_at IS NULL AND a.status='active'
      AND g.effective_at<=? AND g.expires_at IS NULL LIMIT 101`,[String(row.club_id),String(row.id),sqlTime(now)]);
  if(!others.length)reject(409,'last_club_admin','Désignez d’abord un autre administrateur de ce club sans échéance.');
  if(verifySuccessors&&!(await verifySuccessors(others.map(item=>item.account_uid))))reject(409,'last_club_admin','Désignez d’abord un autre administrateur actif de ce club sans échéance.');
}
async function grantMutation(conn,uid,input,actor,target,now,verifySuccessors) {
  const role=rolesByCode.get(input.roleCode),{club,discipline,territory,key}=scopeColumns(input.scope);
  if(!role||role.scopeType!==input.scope.type)reject(400,'invalid_scope','Ce rôle ne correspond pas au périmètre.');
  await validateScope(conn,input.scope);
  const expiry=input.expiresAt??null;
  if(expiry!==null&&expiry<=now)reject(400,'invalid_expiry','L’échéance doit être dans le futur.');
  const [[row]]=await conn.execute(`SELECT ${lockGrantColumns} FROM ms_access_grants WHERE account_uid=? AND role_code=? AND scope_key=? FOR UPDATE`,[uid,input.roleCode,key]);
  if(!row){
    if(input.expectedVersion!==null)conflict();
    const [count]=await conn.execute('SELECT id FROM ms_access_grants WHERE account_uid=? LIMIT '+MAX_GRANTS,[uid]);
    if(count.length>=MAX_GRANTS)reject(409,'grant_limit','Ce compte a atteint sa limite d’habilitations.');
    await conn.execute(`INSERT INTO ms_access_grants(account_uid,role_code,role_version,scope_type,club_id,discipline_id,territory_id,status,effective_at,expires_at,actor_uid,source_ref)
      VALUES (?,?,?,?,?,?,?,'active',?,?,?,?)`,[uid,input.roleCode,role.version,input.scope.type,club,discipline,territory,sqlTime(now),sqlTime(expiry),actor,sourceRef]);
    const [[created]]=await conn.execute('SELECT CAST(id AS CHAR) AS id FROM ms_access_grants WHERE account_uid=? AND role_code=? AND scope_key=?',[uid,input.roleCode,key]);
    if(!created)invalidCatalog();return{id:created.id,before:null,changed:true};
  }
  if(String(row.version)!==input.expectedVersion)conflict();
  const before=await grantById(conn,uid,String(row.id),target,now);
  const already=before.status==='active'&&before.effectiveAt<=now&&(before.expiresAt===null||before.expiresAt>now);
  if(already&&before.expiresAt===expiry)return{id:String(row.id),before,changed:false};
  if(already&&before.expiresAt===null&&expiry!==null)await preserveLastClubAdmin(conn,row,now,verifySuccessors);
  const version=nextVersion(String(row.version));
  const [result]=await conn.execute(`UPDATE ms_access_grants SET role_version=?,status='active',effective_at=?,expires_at=?,revoked_at=NULL,version=?,actor_uid=?,source_ref=? WHERE id=? AND version=?`,[role.version,sqlTime(already?before.effectiveAt:now),sqlTime(expiry),version,actor,sourceRef,String(row.id),String(row.version)]);
  if(result.affectedRows!==1)conflict();return{id:String(row.id),before,changed:true};
}
async function revokeMutation(conn,uid,input,actor,target,now,verifySuccessors) {
  const [[row]]=await conn.execute(`SELECT ${lockGrantColumns} FROM ms_access_grants WHERE id=? AND account_uid=? FOR UPDATE`,[input.grantId,uid]);
  if(!row)reject(404,'grant_not_found','Habilitation introuvable pour ce compte.');
  if(String(row.version)!==input.expectedVersion)conflict();
  const before=await grantById(conn,uid,String(row.id),target,now);
  if(row.status==='revoked')return{id:String(row.id),before,changed:false};
  if(target.status==='active')await preserveLastClubAdmin(conn,row,now,verifySuccessors);
  const version=nextVersion(String(row.version));
  const [result]=await conn.execute("UPDATE ms_access_grants SET status='revoked',revoked_at=?,version=?,actor_uid=?,source_ref=? WHERE id=? AND version=?",[sqlTime(now),version,actor,sourceRef,String(row.id),String(row.version)]);
  if(result.affectedRows!==1)conflict();return{id:String(row.id),before,changed:true};
}
async function audit(conn,uid,input,actor,hash,result,accountRow,after) {
  const {club,discipline,territory}=scopeColumns(after.scope);
  await conn.execute(`INSERT INTO ms_access_audit_events(operation_id,actor_uid,target_uid,grant_id,action,request_hash,reason,scope_type,discipline_id,territory_id,club_id,changed,before_values,after_values,account_version)
    VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,[input.operationId,actor,uid,result.id,input.action,hash,input.reason??null,after.scope.type,discipline,territory,club,Number(result.changed),json(result.before),json(after),String(accountRow.version)]);
}

// Workflow mutations share the catalogue lock and journal of direct grants.
// These helpers are deliberately not routes and require the caller's transaction.
export const accessTransaction = transaction;
export async function workflowKnownRoles(conn,codes) { return [...(await catalog(conn,codes,false)).keys()]; }
export async function workflowAccessContext(conn, rawUid, {legacyGeneral=false,lock=false}={}) {
  const uid=exactUid(rawUid);
  if(lock)await ensureCatalog(conn,uid);
  const row=await account(conn,uid,lock);
  const value=accountDetail(uid,row,await grantsFor(conn,uid,row,await dbNow(conn)));
  return AccessSelf.parse({...value,legacyGeneral:legacyGeneral===true,managementAllowed:legacyGeneral===true&&value.msStatus!=='suspended'});
}
export async function grantClubForWorkflow(conn,{uid:rawUid,clubId,actorUid,operationId,reason}) {
  const uid=exactUid(rawUid),actor=exactUid(actorUid);
  const [[existingAudit]]=await conn.execute('SELECT operation_id FROM ms_access_audit_events WHERE operation_id=?',[operationId]);
  if(existingAudit)reject(409,'operation_conflict','Cet identifiant d’opération est déjà utilisé.');
  let target=await account(conn,uid,true);
  if(!target){
    await conn.execute("INSERT INTO ms_accounts(firebase_uid,status) VALUES (?,'active') ON DUPLICATE KEY UPDATE firebase_uid=ms_accounts.firebase_uid",[uid]);
    target=await account(conn,uid,true);
  }
  if(!target||target.status!=='active')reject(409,'account_suspended','Ce compte Multisport est suspendu.');
  const scope={type:'club',clubId};
  const [[prior]]=await conn.execute('SELECT version FROM ms_access_grants WHERE account_uid=? AND role_code=\'club\' AND scope_key=? FOR UPDATE',[uid,scopeColumns(scope).key]);
  const input=AccessAdminMutation.parse({action:'grant',operationId,roleCode:'club',scope,expectedVersion:prior?String(prior.version):null,reason});
  const now=await dbNow(conn),result=await grantMutation(conn,uid,input,actor,target,now);
  if(result.changed)target=await advanceAccount(conn,target);
  const after=await grantById(conn,uid,result.id,target,now);
  await audit(conn,uid,input,actor,hashRequest(uid,input),result,target,after);
  return after.id;
}

export function createAccessAdminService(pool) {
  async function detail(rawUid) {
    const uid=exactUid(rawUid);
    return transaction(pool,true,async conn=>{const row=await account(conn,uid);return accountDetail(uid,row,await grantsFor(conn,uid,row,await dbNow(conn)));});
  }
  return {
    detail,listGrants:detail,
    async self(rawUid,{legacyGeneral=false}={}) {
      const value=await detail(rawUid);return AccessSelf.parse({...value,legacyGeneral:legacyGeneral===true,managementAllowed:legacyGeneral===true&&value.msStatus!=='suspended'});
    },
    async summaries(rawUids) {
      if(!Array.isArray(rawUids)||rawUids.length>25||new Set(rawUids).size!==rawUids.length)reject(400,'invalid_account_page','La liste de comptes est invalide.');
      const uids=rawUids.map(exactUid);if(!uids.length)return [];
      return transaction(pool,true,async conn=>{
        const known=[...(await catalog(conn,allRoleCodes,false)).keys()];
        const countExpr=known.length?`COUNT(CASE WHEN a.status='active' AND g.role_code IN (${matchers(known)}) AND g.role_version=1
          AND g.scope_type=CASE WHEN g.role_code='reference-validator' THEN 'general' ELSE g.role_code END
          AND g.status='active' AND g.revoked_at IS NULL AND g.effective_at<=UTC_TIMESTAMP(3) AND (g.expires_at IS NULL OR g.expires_at>UTC_TIMESTAMP(3))
          AND (g.scope_type<>'club' OR (c.structure_status<>'archived' AND c.archived_at IS NULL))
          AND (g.scope_type<>'regional' OR (t.type='region' AND t.active=1)) THEN 1 END)`:'0';
        const [rows]=await conn.execute(`SELECT a.firebase_uid,a.status,a.version,${countExpr} AS grant_count FROM ms_accounts a LEFT JOIN ms_access_grants g ON g.account_uid=a.firebase_uid
          LEFT JOIN ms_clubs c ON c.id=g.club_id LEFT JOIN ms_territories t ON t.id=g.territory_id WHERE a.firebase_uid IN (${matchers(uids)}) GROUP BY a.firebase_uid,a.status,a.version`,[...known,...uids]);
        const found=new Map(rows.map(row=>[row.firebase_uid,row]));return uids.map(uid=>{const row=found.get(uid);return AccessAccountSummary.parse({uid,msStatus:row?.status??'unregistered',revision:row?String(row.version):null,grantCount:Number(row?.grant_count??0)});});
      });
    },
    async options() {
      return transaction(pool,true,async conn=>{
        const [disciplines]=await conn.query('SELECT id,code,name,status FROM ms_disciplines ORDER BY code LIMIT 65');
        const [territories]=await conn.query("SELECT id,code,name FROM ms_territories WHERE type='region' AND active=1 ORDER BY name,id LIMIT 257");
        if(disciplines.length>64||territories.length>256)invalidCatalog();
        return AccessAdminOptions.parse({roles:roleDefinitions,disciplines:disciplines.map(row=>({...row,id:String(row.id)})),territories:territories.map(row=>({...row,id:String(row.id)}))});
      });
    },
    async mutate(rawUid,rawInput,actorContext) {
      // Only a freshly authenticated Firebase administrator can mutate this tranche.
      // The legacyGeneral and targetActive flags are attestations supplied by the server, never by the client.
      if(actorContext?.legacyGeneral!==true)reject(403,'not_authorized','Seuls les administrateurs généraux actuels peuvent modifier ces habilitations.');
      const actor=exactUid(actorContext.uid),uid=exactUid(rawUid);
      const parsed=AccessAdminMutation.safeParse(rawInput);if(!parsed.success)reject(400,'invalid_access_mutation','Modification d’habilitation invalide.');
      const input=parsed.data,hash=hashRequest(uid,input);
      try{return await transaction(pool,false,async conn=>{
        await ensureCatalog(conn,actor);
        const actorRow=await account(conn,actor,true);if(actorRow?.status==='suspended')reject(403,'actor_suspended','Ce compte est suspendu dans Multisport.');
        const replay=await replayReceipt(conn,uid,input,actor,hash);if(replay)return replay;
        if(input.action==='grant'&&actorContext.targetActive!==true)reject(409,'inactive_firebase_account','Le compte Firebase cible doit être actif.');
        let target=await account(conn,uid,true);
        if(!target){
          if(input.action==='revoke')reject(404,'account_not_found','Ce compte Multisport est introuvable.');
          await conn.execute("INSERT INTO ms_accounts(firebase_uid,status) VALUES (?,'active') ON DUPLICATE KEY UPDATE firebase_uid=ms_accounts.firebase_uid",[uid]);
          target=await account(conn,uid,true);if(!target)invalidCatalog();
        }
        if(input.action==='grant'&&target.status!=='active')reject(409,'account_suspended','Ce compte Multisport est suspendu.');
        const now=await dbNow(conn);
        const result=input.action==='grant'?await grantMutation(conn,uid,input,actor,target,now,actorContext.verifyClubSuccessors):await revokeMutation(conn,uid,input,actor,target,now,actorContext.verifyClubSuccessors);
        if(result.changed)target=await advanceAccount(conn,target);
        const after=await grantById(conn,uid,result.id,target,now);
        await audit(conn,uid,input,actor,hash,result,target,after);
        return AccessAdminReceipt.parse({operationId:input.operationId,grant:after,accountVersion:String(target.version),replayed:false,changed:result.changed});
      });}catch(error){if(error?.code==='ER_DUP_ENTRY')reject(409,'operation_conflict','Cette opération entre en conflit avec une modification existante.');throw error;}
    },
  };
}
