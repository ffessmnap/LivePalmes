import { createHash, randomUUID, timingSafeEqual } from 'node:crypto';
import { WorkflowContext, RegionalRoster, WorkflowOptions, WorkflowClubSearch, WorkflowCases, WorkflowCase, WorkflowRequest, WorkflowDecision, WorkflowInvitation, WorkflowAccept, WorkflowRevoke } from '@livepalmes/contracts';
import { accessTransaction, workflowAccessContext, workflowKnownRoles, grantClubForWorkflow, evaluateAccess } from './access-admin.mjs';
import { legacyNapRegionalScope } from './nap-access-mapping.mjs';
import { readDirectoryQuery } from '../portal/directory-server.mjs';

export class WorkflowError extends Error {constructor(status,code,message){super(message);this.name='WorkflowError';this.status=status;this.code=code;}}
const fail=(status,code,message)=>{throw new WorkflowError(status,code,message);};
const denied=()=>fail(403,'workflow_denied','Vous ne disposez pas des droits nécessaires pour ce périmètre.');
const invalid=()=>fail(400,'workflow_invalid','Les informations de cette opération sont invalides.');
const parse=(schema,value)=>{const result=schema.safeParse(value);if(!result.success)invalid();return result.data;};
const hash=value=>createHash('sha256').update(value).digest('hex');
const email=value=>typeof value==='string'?value.trim().toLowerCase():'';
const label=(value,fallback)=>typeof value==='string'&&value.trim()?value.trim():fallback;
const sqlTime=value=>value.replace('T',' ').slice(0,-1);
function instant(value){if(value===null)return null;if(value instanceof Date)return value.toISOString();return new Date(String(value).replace(' ','T')+(/Z$/.test(String(value))?'':'Z')).toISOString();}
const params=values=>values.map(()=>'?').join(',');
const scope=(disciplineId,territoryId)=>territoryId?{type:'regional',disciplineId,territoryId}:{type:'national',disciplineId};
const general=context=>context.managementAllowed||evaluateAccess(context,'ms.access.manage',{type:'general'});
const effective=context=>context.grants.filter(g=>g.effective&&g.status==='active');
const clubScopes=context=>effective(context).filter(g=>g.roleCode==='club'&&g.scope.type==='club');
const canManageClub=(context,clubId)=>evaluateAccess(context,'ms.club.manage',{type:'club',clubId});
function canReview(context,row){
  if(general(context))return true;
  const disciplineId=String(row.discipline_id),territoryId=row.territory_id===null?null:String(row.territory_id);
  return evaluateAccess(context,'ms.access.club.review.national',scope(disciplineId,null))||Boolean(territoryId&&evaluateAccess(context,'ms.access.club.review.regional',scope(disciplineId,territoryId)));
}
function actorCanRoster(actor,context){return general(context)||effective(context).some(g=>['national','regional'].includes(g.roleCode))||actor.profile?.capabilities?.['engagements.national.manage']===true||Boolean(legacyNapRegionalScope(actor.profile));}
function actorCanReview(context){return general(context)||effective(context).some(g=>['national','regional'].includes(g.roleCode));}
function visiblePair(actor,context,discipline,region){
  if(general(context))return true;
  if(evaluateAccess(context,'ms.discipline.manage',scope(discipline.id,null))||evaluateAccess(context,'ms.region.manage',scope(discipline.id,region.id)))return true;
  const legacyRegion=legacyNapRegionalScope(actor.profile);
  return discipline.code==='NAP'&&(actor.profile?.capabilities?.['engagements.national.manage']===true||Boolean(legacyRegion&&region.napPortalCode===legacyRegion));
}

const caseSelect=`SELECT x.*,COALESCE(c.official_name,c.short_name,CONCAT('Club ',c.id)) AS club_name,d.name AS discipline_name,t.name AS territory_name,
 (SELECT COUNT(*) FROM ms_access_case_notifications n JOIN ms_access_case_events e ON e.operation_id=n.event_id WHERE e.case_id=x.id) AS notification_count,
 (x.expires_at IS NOT NULL AND x.expires_at<=UTC_TIMESTAMP(3)) AS is_expired FROM ms_access_cases x JOIN ms_clubs c ON c.id=x.club_id LEFT JOIN ms_disciplines d ON d.id=x.discipline_id LEFT JOIN ms_territories t ON t.id=x.territory_id`;
async function readCase(conn,id,lock=false){const [[row]]=await conn.execute('SELECT *, (expires_at IS NOT NULL AND expires_at<=UTC_TIMESTAMP(3)) AS is_expired FROM ms_access_cases WHERE id=?'+(lock?' FOR UPDATE':''),[id]);if(!row)fail(404,'case_not_found','Demande ou invitation introuvable.');return row;}
async function describedCase(conn,id){const [[row]]=await conn.execute(caseSelect+' WHERE x.id=?',[id]);if(!row)fail(404,'case_not_found','Demande ou invitation introuvable.');return row;}
function renderCase(row,context,actor){
 const state=row.state==='pending'&&Number(row.is_expired)===1?'expired':row.state;
 return WorkflowCase.parse({id:row.id,kind:row.kind,state,clubId:String(row.club_id),clubName:row.club_name,disciplineName:row.discipline_name,territoryName:row.territory_name,routingLevel:row.routing_level,contactEmail:row.contact_email,contactName:row.contact_name,message:row.message,decisionReason:row.decision_reason,createdAt:instant(row.created_at),expiresAt:instant(row.expires_at),version:String(row.version),canDecide:row.kind==='request'&&state==='pending'&&canReview(context,row)&&row.applicant_uid!==actor.uid,canRevoke:row.kind==='invitation'&&state==='pending'&&(general(context)||canManageClub(context,String(row.club_id))),notifications:Number(row.notification_count)});
}
async function event(conn,operationId,caseId,actor,action,requestHash,version){
 await conn.execute('INSERT INTO ms_access_case_events(operation_id,case_id,actor_uid,action,request_hash,case_version) VALUES (?,?,?,?,?,?)',[operationId,caseId,actor,action,requestHash,version]);
}
async function replay(conn,actor,action,input){
 const digest=hash(JSON.stringify(input));const [[row]]=await conn.execute('SELECT * FROM ms_access_case_events WHERE operation_id=?',[input.operationId]);
 if(row&&(row.actor_uid!==actor.uid||row.action!==action||row.request_hash!==digest))fail(409,'operation_conflict','Cette opération a déjà été utilisée.');
 return {digest,caseId:row?.case_id??null};
}
const portalUrl='https://livepalmes-test-multisport.web.app/multisport-test/';
function notificationContent(kind,details){
 const club=details.clubName||'votre club';
 const signature=['','Sportivement,','LivePalmes Multisport – FFESSM'];
 if(kind==='request')return {subject:'Nouvelle demande d’accès LivePalmes Multisport',body:['Bonjour,','',`Une demande d’accès a été déposée pour le club ${club} (${details.disciplineName}).`,'Vous pouvez la consulter dans votre espace de demandes.',portalUrl,...signature].join('\n')};
 if(kind==='approved')return {subject:'Votre demande d’accès LivePalmes a été validée',body:['Bonjour,','',`Votre accès au club ${club} a été validé. Vous pouvez retrouver vos habilitations dans LivePalmes Multisport.`,portalUrl,...signature].join('\n')};
 if(kind==='rejected')return {subject:'Votre demande d’accès LivePalmes a été refusée',body:['Bonjour,','',`Votre demande d’accès au club ${club} a été refusée.`,`Motif : ${details.reason}`,portalUrl,...signature].join('\n')};
 return {subject:'Invitation à administrer un club LivePalmes',body:['Bonjour,','',`Vous avez été invité à administrer le club ${club}. Le responsable vous transmettra un lien personnel.`,portalUrl,...signature].join('\n')};
}
async function enqueue(conn,eventId,kind,recipients,details,manual=false){
 const seen=new Set();
 const content=notificationContent(kind,details);
 for(const recipient of recipients){const address=email(recipient.email);if(!address||seen.has(address))continue;seen.add(address);
  await conn.execute('INSERT INTO ms_access_case_notifications(event_id,recipient_uid,recipient_email,recipient_key,kind,subject,body_text,state) VALUES (?,?,?,?,?,?,?,?)',[eventId,recipient.uid??null,address,hash(address),kind,content.subject,content.body,manual?'manual':'pending']);
 }
}
async function activeClub(conn,id){const [[row]]=await conn.execute("SELECT id,official_name,short_name,territory_id,country_code FROM ms_clubs WHERE id=? AND structure_status<>'archived' AND archived_at IS NULL FOR SHARE",[id]);if(!row)fail(404,'club_not_found','Club introuvable ou archivé.');return row;}
async function availableDiscipline(conn,id){const [[row]]=await conn.execute("SELECT id,code,name FROM ms_disciplines WHERE id=? AND status IN ('pilote','ouverte') FOR SHARE",[id]);if(!row)fail(409,'discipline_unavailable','Cette discipline n’est pas disponible pour les demandes.');return row;}
async function routingRegion(conn,club){
 if(club.territory_id!==null){
  const [[r]]=await conn.execute("SELECT r.id FROM ms_territories t JOIN ms_territories r ON r.id=COALESCE(t.routing_region_id,IF(t.type='region',t.id,NULL)) WHERE t.id=? AND t.active=1 AND r.active=1 AND r.type='region'",[String(club.territory_id)]);
  if(r)return String(r.id);
 }
 // A confirmed NAP source identifies the federal club and its geographic
 // region. The chosen discipline is kept separate when looking up recipients.
 const [rows]=await conn.execute("SELECT DISTINCT t.id FROM ms_club_source_ids s JOIN clubs n ON n.num_club=CAST(s.source_id AS UNSIGNED) JOIN ms_territory_source_ids tr ON tr.source_system='NAP_NATIVE' AND tr.source_code=CAST(n.comite_club AS CHAR) JOIN ms_territories t ON t.id=tr.territory_id WHERE s.club_id=? AND s.source_system='NAP' AND s.source_entity='clubs' AND s.source_id REGEXP '^[1-9][0-9]{0,9}$' AND t.type='region' AND t.active=1 LIMIT 2",[String(club.id)]);
 return rows.length===1?String(rows[0].id):null;
}
async function roleCandidates(conn,role,disciplineId=null,territoryId=null){
 const known=await workflowKnownRoles(conn,[role]);if(!known.length)return [];
 const where=role==='regional'?['g.discipline_id=? AND g.territory_id=?',[disciplineId,territoryId]]:role==='national'?['g.discipline_id=?',[disciplineId]]:['g.scope_type=\'general\'',[]];
 const [rows]=await conn.execute(`SELECT DISTINCT g.account_uid FROM ms_access_grants g JOIN ms_accounts a ON a.firebase_uid=g.account_uid WHERE g.role_code=? AND g.role_version=1 AND g.scope_type=? AND g.status='active' AND g.revoked_at IS NULL AND a.status='active' AND g.effective_at<=UTC_TIMESTAMP(3) AND (g.expires_at IS NULL OR g.expires_at>UTC_TIMESTAMP(3)) AND ${where[0]} LIMIT 501`,[role,role,...where[1]]);
 if(rows.length>500)fail(503,'routing_limit','Trop de responsables à vérifier.');return rows.map(r=>r.account_uid);
}
async function routeRequest(conn,identities,disciplineId,territoryId,applicantUid){
 const levels=territoryId?['regional','national','general']:['national','general'];
 for(const level of levels){
  let uids=await roleCandidates(conn,level,disciplineId,territoryId);
  if(level==='general')uids=[...new Set([...uids,...await identities.historicalGenerals()])];
  uids=uids.filter(uid=>uid!==applicantUid);
  if(uids.length>500)fail(503,'routing_limit','Trop de responsables à vérifier.');
  if(uids.length){const [suspended]=await conn.execute(`SELECT firebase_uid FROM ms_accounts WHERE status='suspended' AND firebase_uid IN (${params(uids)})`,uids);const deniedUids=new Set(suspended.map(r=>r.firebase_uid));uids=uids.filter(uid=>!deniedUids.has(uid));}
  const users=await identities.many(uids);
  const recipients=[...users.values()].filter(i=>i.usable&&i.email&&(i.emailVerified||i.profile?.status==='active'&&email(i.profile.email)===i.email));
  if(recipients.length||level==='general')return {level,recipients};
 }
 throw Error('Routing unavailable');
}
async function verifiedContact(identities,actor){const value=await identities.current(actor.uid);if(!value.usable||!value.emailVerified||!value.email||email(value.email)!==email(actor.email)||!actor.emailVerified)fail(403,'email_verification_required','Vérifiez votre adresse e-mail et reconnectez-vous.');return value;}
function queryReview(context){
 if(general(context))return {filter:'1=1',args:[]};
 const parts=[],args=[];
 for(const grant of effective(context)){
  const s=grant.scope;
  if(grant.roleCode==='national'&&s.type==='national'){parts.push('x.discipline_id=?');args.push(s.disciplineId);}
  if(grant.roleCode==='regional'&&s.type==='regional'){parts.push('(x.discipline_id=? AND x.territory_id=?)');args.push(s.disciplineId,s.territoryId);}
 }
 return {filter:parts.length?'('+parts.join(' OR ')+')':'0=1',args};
}

export function createAccessWorkflowService(pool,identities){
 const read=fn=>accessTransaction(pool,true,fn);
 const write=async fn=>{try{return await accessTransaction(pool,false,fn);}catch(error){if(error?.code==='ER_DUP_ENTRY')fail(409,'duplicate_workflow','Une demande ou invitation existe déjà. Actualisez votre espace.');throw error;}};
 const contextFor=(conn,actor,lock=false)=>workflowAccessContext(conn,actor.uid,{legacyGeneral:actor.profile?.status==='active'&&actor.profile.capabilities?.['admin.full']===true,lock});
 const withContext=(conn,actor,lock=false)=>contextFor(conn,actor,lock).then(context=>{if(context.msStatus==='suspended')denied();return context;});
 return {
  async context(actor){return read(async conn=>{const access=await contextFor(conn,actor);const enabled=access.msStatus!=='suspended';return WorkflowContext.parse({access,emailVerified:actor.emailVerified===true,canRoster:enabled&&actorCanRoster(actor,access),canReview:enabled&&actorCanReview(access),canRequest:enabled&&actor.emailVerified===true,canInvite:enabled&&clubScopes(access).length>0});});},
  async options(actor){return read(async conn=>{const context=await withContext(conn,actor);const [disciplines]=await conn.query("SELECT CAST(id AS CHAR) id,code,name,status FROM ms_disciplines WHERE status IN ('pilote','ouverte') ORDER BY code LIMIT 65");const ids=clubScopes(context).map(g=>g.scope.clubId);const [clubs]=ids.length?await conn.execute(`SELECT CAST(c.id AS CHAR) id,COALESCE(c.official_name,c.short_name,CONCAT('Club ',c.id)) name,c.short_name shortName,c.city,f.number_raw federalNumber FROM ms_clubs c LEFT JOIN ms_club_federal_registrations f ON f.club_id=c.id AND f.federation_code='FFESSM' WHERE c.id IN (${params(ids)}) ORDER BY name`,ids):[[]];return WorkflowOptions.parse({disciplines,clubs,canRequest:actor.emailVerified===true});});},
  async clubs(actor,query){return read(async conn=>{await withContext(conn,actor);const normalized=readDirectoryQuery(query);if(!normalized.search||normalized.discipline||normalized.cursor)invalid();const prefix=normalized.search+'%',numberPrefix=normalized.search.replaceAll(' ','')+'%';const [clubs]=await conn.execute("SELECT CAST(c.id AS CHAR) id,COALESCE(c.official_name,c.short_name,CONCAT('Club ',c.id)) name,c.short_name shortName,c.city,f.number_raw federalNumber FROM (SELECT id FROM ms_clubs WHERE name_search LIKE ? UNION SELECT id FROM ms_clubs WHERE short_name_search LIKE ? UNION SELECT id FROM ms_clubs WHERE city_search LIKE ? UNION SELECT club_id FROM ms_club_federal_registrations WHERE federation_code='FFESSM' AND number_normalized LIKE ?) q JOIN ms_clubs c ON c.id=q.id LEFT JOIN ms_club_federal_registrations f ON f.club_id=c.id AND f.federation_code='FFESSM' WHERE c.structure_status<>'archived' AND c.archived_at IS NULL ORDER BY name,c.id LIMIT 25",[prefix,prefix,prefix,numberPrefix]);return WorkflowClubSearch.parse({clubs});});},
  async roster(actor){return read(async conn=>{
   const context=await withContext(conn,actor);if(!actorCanRoster(actor,context))denied();
   const [disciplines]=await conn.query('SELECT CAST(id AS CHAR) id,code,name,status FROM ms_disciplines ORDER BY code LIMIT 65');
   const [regions]=await conn.query("SELECT CAST(t.id AS CHAR) id,t.code,t.name,s.source_code napPortalCode FROM ms_territories t LEFT JOIN ms_territory_source_ids s ON s.territory_id=t.id AND s.source_system='NAP_PORTAL' WHERE t.active=1 AND t.type='region' ORDER BY t.name,t.id LIMIT 257");
   if(disciplines.length>64||regions.length>256||new Set(regions.map(r=>r.id)).size!==regions.length)fail(503,'roster_limit','Le référentiel régional est incohérent.');
   const cells=new Map();for(const d of disciplines)for(const r of regions)if(visiblePair(actor,context,d,r))cells.set(d.id+':'+r.id,{disciplineId:d.id,territoryId:r.id,members:new Map()});
   if(!cells.size)return RegionalRoster.parse({disciplines:[],regions:[],cells:[],unresolvedNap:0});
   const visibleDisciplines=disciplines.filter(d=>[...cells.values()].some(c=>c.disciplineId===d.id));
   const visibleRegions=regions.filter(r=>[...cells.values()].some(c=>c.territoryId===r.id));
   const known=await workflowKnownRoles(conn,['regional']);
   const [grants]=known.length?await conn.execute(`SELECT g.account_uid,CAST(g.discipline_id AS CHAR) disciplineId,CAST(g.territory_id AS CHAR) territoryId FROM ms_access_grants g JOIN ms_accounts a ON a.firebase_uid=g.account_uid WHERE g.role_code='regional' AND g.role_version=1 AND g.scope_type='regional' AND g.status='active' AND g.revoked_at IS NULL AND a.status='active' AND g.effective_at<=UTC_TIMESTAMP(3) AND (g.expires_at IS NULL OR g.expires_at>UTC_TIMESTAMP(3)) AND g.discipline_id IN (${params(visibleDisciplines)}) AND g.territory_id IN (${params(visibleRegions)}) LIMIT 501`,[...visibleDisciplines.map(d=>d.id),...visibleRegions.map(r=>r.id)]):[[]];
   if(grants.length>500)fail(503,'roster_limit','Trop d’administrateurs ou de régions.');
   function add(uid,d,r,source){const cell=cells.get(d+':'+r);if(!cell)return;const previous=cell.members.get(uid);cell.members.set(uid,previous&&previous!==source?'both':source);}
   for(const g of grants)add(g.account_uid,g.disciplineId,g.territoryId,'multisport');
   let unresolvedNap=0;const nap=visibleDisciplines.find(d=>d.code==='NAP');
   if(nap){
    const historical=await identities.historicalRegional();
    for(const entry of historical){const r=regions.find(x=>x.napPortalCode&&x.napPortalCode===entry.regionCode);if(r)add(entry.uid,nap.id,r.id,'nap');else if(general(context)||actor.profile?.capabilities?.['engagements.national.manage']===true||evaluateAccess(context,'ms.discipline.manage',scope(nap.id,null)))unresolvedNap++;}
   }
   const people=await identities.many([...new Set([...cells.values()].flatMap(cell=>[...cell.members.keys()]))]);
   const output=[...cells.values()].map(cell=>({disciplineId:cell.disciplineId,territoryId:cell.territoryId,members:[...cell.members].filter(([uid])=>people.get(uid)?.usable).map(([uid,source])=>({uid,name:people.get(uid).name,email:people.get(uid).email,source})).sort((a,b)=>(a.name??a.email??a.uid).localeCompare(b.name??b.email??b.uid,'fr'))}));
   return RegionalRoster.parse({disciplines:visibleDisciplines,regions:visibleRegions.map(({napPortalCode,...r})=>r),cells:output,unresolvedNap});
  });},
  async cases(actor,view,page=0){
   if(!Number.isInteger(page)||page<0||page>999)invalid();
   return read(async conn=>{
    const context=await withContext(conn,actor);
    let filter,args;
    if(view==='review'){
     if(!actorCanReview(context))denied();
     const scopeQuery=queryReview(context);
     filter=general(context)?'1=1':"x.kind='request' AND "+scopeQuery.filter;
     args=scopeQuery.args;
    }else if(view==='mine'){
     const current=actor.emailVerified?await identities.current(actor.uid):null;
     const verifiedAddress=current?.usable&&current.emailVerified&&email(current.email)===email(actor.email)?email(current.email):null;
     const managedClubs=[...new Set(clubScopes(context).map(g=>g.scope.clubId))].filter(id=>canManageClub(context,id));
     const clauses=['x.creator_uid=?','x.applicant_uid=?'];
     args=[actor.uid,actor.uid];
     if(verifiedAddress){clauses.push("(x.kind='invitation' AND x.contact_email=?)");args.push(verifiedAddress);}
     if(managedClubs.length){clauses.push("(x.kind='invitation' AND x.club_id IN ("+params(managedClubs)+"))");args.push(...managedClubs);}
     filter='('+clauses.join(' OR ')+')';
    }else invalid();
    const [rows]=await conn.execute(caseSelect+' WHERE '+filter+' ORDER BY (x.state=\'pending\') DESC,x.created_at DESC,x.id DESC LIMIT 101 OFFSET '+String(page*100),args);
    return WorkflowCases.parse({cases:rows.slice(0,100).map(row=>renderCase(row,context,actor)),more:rows.length>100});
   });
  },
  async request(actor,raw){
   const input=parse(WorkflowRequest,raw);
   const contact=await verifiedContact(identities,actor);
   return write(async conn=>{
    const context=await withContext(conn,actor);
    const op=await replay(conn,actor,'request',input);
    if(op.caseId)return renderCase(await describedCase(conn,op.caseId),context,actor);
    const club=await activeClub(conn,input.clubId);
    const discipline=await availableDiscipline(conn,input.disciplineId);
    if(canManageClub(context,input.clubId))fail(409,'already_club_admin','Vous disposez déjà d’un accès à ce club.');
    const territory=await routingRegion(conn,club);
    const route=await routeRequest(conn,identities,input.disciplineId,territory,actor.uid);
    await conn.execute(`INSERT INTO ms_access_cases(id,kind,creator_uid,applicant_uid,contact_email,contact_name,club_id,discipline_id,territory_id,routing_level,message)
      VALUES (?,'request',?,?,?,?,?,?,?,?,?)`,[input.operationId,actor.uid,actor.uid,contact.email,contact.name,input.clubId,input.disciplineId,territory,route.level,input.message??null]);
    await event(conn,input.operationId,input.operationId,actor.uid,'request',op.digest,'1');
    await enqueue(conn,input.operationId,'request',route.recipients,{clubName:club.official_name||club.short_name,disciplineName:discipline.name});
    return renderCase(await describedCase(conn,input.operationId),context,actor);
   });
  },
  async decide(actor,id,raw){
   const input=parse(WorkflowDecision,raw),action=input.decision;
   if(action==='reject'&&!input.reason)invalid();
   return write(async conn=>{
    const context=await withContext(conn,actor,true);
    const op=await replay(conn,actor,action,{...input,id});
    if(op.caseId){
     const prior=await describedCase(conn,op.caseId);
     if(!canReview(context,prior)||prior.applicant_uid===actor.uid)denied();
     return renderCase(prior,context,actor);
    }
    const row=await readCase(conn,id,true);
    if(row.kind!=='request'||!canReview(context,row)||row.applicant_uid===actor.uid)denied();
    if(row.state!=='pending'||String(row.version)!==input.expectedVersion)fail(409,'stale_case','Cette demande a déjà changé.');
    let grant=null;
    if(action==='approve'){
     const target=await identities.current(row.applicant_uid);
     if(!target.usable||!target.emailVerified||email(target.email)!==row.contact_email)fail(409,'applicant_unavailable','Le compte demandeur ou son adresse vérifiée a changé.');
     grant=await grantClubForWorkflow(conn,{uid:row.applicant_uid,clubId:String(row.club_id),actorUid:actor.uid,operationId:input.operationId,reason:'Validation de demande club'});
    }
    const next=String(BigInt(row.version)+1n),state=action==='approve'?'approved':'rejected';
    await conn.execute('UPDATE ms_access_cases SET state=?,decision_uid=?,decision_reason=?,decision_at=UTC_TIMESTAMP(3),updated_at=UTC_TIMESTAMP(3),resulting_grant_id=?,version=? WHERE id=?',[state,actor.uid,input.reason??null,grant,next,id]);
    await event(conn,input.operationId,id,actor.uid,action,op.digest,next);
    const resultingCase=await describedCase(conn,id);
    await enqueue(conn,input.operationId,state,[{uid:row.applicant_uid,email:row.contact_email}],{clubName:resultingCase.club_name,reason:input.reason});
    return renderCase(await describedCase(conn,id),context,actor);
   });
  },
  async invite(actor,raw){
   const input=parse(WorkflowInvitation,raw);
   return write(async conn=>{
    const context=await withContext(conn,actor,true);
    if(!canManageClub(context,input.clubId))denied();
    const op=await replay(conn,actor,'invite',input);
    if(op.caseId)return renderCase(await describedCase(conn,op.caseId),context,actor);
    const club=await activeClub(conn,input.clubId);
    const [[old]]=await conn.execute("SELECT id,version FROM ms_access_cases WHERE pending_invitation_key=CONCAT(?,':',?) AND expires_at<=UTC_TIMESTAMP(3) FOR UPDATE",[input.email,input.clubId]);
    if(old){
     const next=String(BigInt(old.version)+1n);
     await conn.execute("UPDATE ms_access_cases SET state='expired',decision_uid=?,decision_at=UTC_TIMESTAMP(3),updated_at=UTC_TIMESTAMP(3),version=? WHERE id=?",[actor.uid,next,old.id]);
     await event(conn,randomUUID(),old.id,actor.uid,'expire',hash(old.id),next);
    }
    await conn.execute("INSERT INTO ms_access_cases(id,kind,creator_uid,contact_email,club_id,token_hash,expires_at) VALUES (?,'invitation',?,?,?,?,DATE_ADD(UTC_TIMESTAMP(3),INTERVAL 7 DAY))",[input.operationId,actor.uid,input.email,input.clubId,hash(input.token)]);
    await event(conn,input.operationId,input.operationId,actor.uid,'invite',op.digest,'1');
    await enqueue(conn,input.operationId,'invitation',[{email:input.email}],{clubName:club.official_name||club.short_name},true);
    return renderCase(await describedCase(conn,input.operationId),context,actor);
   });
  },
  async accept(actor,raw){
   const input=parse(WorkflowAccept,raw),contact=await verifiedContact(identities,actor);
   return write(async conn=>{
    const context=await withContext(conn,actor,true);
    const op=await replay(conn,actor,'accept',input);
    if(op.caseId)return renderCase(await describedCase(conn,op.caseId),context,actor);
    const row=await readCase(conn,input.caseId,true);
    if(row.kind!=='invitation'||row.contact_email!==contact.email||!row.token_hash||!timingSafeEqual(Buffer.from(row.token_hash,'hex'),Buffer.from(hash(input.token),'hex')))denied();
    if(row.state!=='pending'||Number(row.is_expired)===1)fail(409,'invitation_expired','Cette invitation est expirée ou n’est plus disponible.');
    const inviter=await identities.current(row.creator_uid);
    if(!inviter.usable)fail(409,'inviter_unavailable','Le responsable à l’origine de l’invitation n’est plus habilité.');
    const inviterContext=await workflowAccessContext(conn,row.creator_uid,{lock:false});
    if(!canManageClub(inviterContext,String(row.club_id)))fail(409,'inviter_unavailable','Le responsable à l’origine de l’invitation n’est plus habilité.');
    const grant=await grantClubForWorkflow(conn,{uid:actor.uid,clubId:String(row.club_id),actorUid:actor.uid,operationId:input.operationId,reason:'Acceptation d’invitation club'});
    const next=String(BigInt(row.version)+1n);
    await conn.execute("UPDATE ms_access_cases SET state='accepted',applicant_uid=?,contact_name=?,decision_uid=?,decision_at=UTC_TIMESTAMP(3),updated_at=UTC_TIMESTAMP(3),resulting_grant_id=?,version=? WHERE id=?",[actor.uid,contact.name,actor.uid,grant,next,row.id]);
    await event(conn,input.operationId,row.id,actor.uid,'accept',op.digest,next);
    return renderCase(await describedCase(conn,row.id),await workflowAccessContext(conn,actor.uid),actor);
   });
  },
  async revoke(actor,id,raw){
   const input=parse(WorkflowRevoke,raw);
   return write(async conn=>{
    const context=await withContext(conn,actor,true);
    const op=await replay(conn,actor,'revoke',{...input,id});
    if(op.caseId){const prior=await describedCase(conn,op.caseId);if(!general(context)&&!canManageClub(context,String(prior.club_id)))denied();return renderCase(prior,context,actor);}
    const row=await readCase(conn,id,true);
    if(row.kind!=='invitation'||(!general(context)&&!canManageClub(context,String(row.club_id))))denied();
    if(row.state!=='pending'||String(row.version)!==input.expectedVersion)fail(409,'stale_case','Cette invitation a déjà changé.');
    const next=String(BigInt(row.version)+1n);
    await conn.execute("UPDATE ms_access_cases SET state='revoked',decision_uid=?,decision_reason=?,decision_at=UTC_TIMESTAMP(3),updated_at=UTC_TIMESTAMP(3),version=? WHERE id=?",[actor.uid,input.reason??null,next,id]);
    await event(conn,input.operationId,id,actor.uid,'revoke',op.digest,next);
    return renderCase(await describedCase(conn,id),context,actor);
   });
  },
 };
}
