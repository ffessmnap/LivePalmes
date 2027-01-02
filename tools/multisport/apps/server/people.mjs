import { createHash, randomUUID } from 'node:crypto';
import { AccessUid, CentralId, PersonLookup, PersonCreate, PersonAttach, PersonRosterStatusChange, PersonRollover, PersonRosterQuery, PersonLookupResult, PersonRosterPage, PersonReceipt, PersonCorrectionRequest, PersonCorrectionDecision, FederalLicenseCheck, FederalLicenseState } from '@livepalmes/contracts';

export class PeopleError extends Error {
  constructor(status,code,message) { super(message); this.name='PeopleError'; this.status=status; this.code=code; }
}
const reject=(status,code,message)=>{throw new PeopleError(status,code,message);};
const conflict=()=>reject(409,'person_stale_version','La fiche ou le rattachement a changé. Actualisez le dossier.');
const digest=value=>createHash('sha256').update(JSON.stringify(value)).digest('hex');
const parse=(schema,value)=>{const checked=schema.safeParse(value);if(!checked.success)reject(400,'invalid_people_input','Données de personne invalides.');return checked.data;};
const json=value=>typeof value==='string'?JSON.parse(value):value;
const sqlTime=value=>value.replace('T',' ').slice(0,-1);
const decimal=value=>String(value);
const numberOrNull=value=>value===null?null:decimal(value);
function nameKey(value) {
  return value.normalize('NFKD').toLowerCase().replace(/\p{M}/gu,'').replace(/œ/g,'oe').replace(/æ/g,'ae').replace(/ß/g,'ss').replace(/[^\p{L}\p{N}]+/gu,' ').trim().replace(/ +/g,' ');
}
export function identityKeys(identity) {
  const first=nameKey(identity.firstName),last=nameKey(identity.lastName);
  if(!first||!last||first.length>120||last.length>120)reject(400,'invalid_identity_search','Nom ou prénom invalide pour la recherche.');
  // One non-unique key includes both name orders and detects reversed names. Sex is deliberately excluded from the key so a disagreement triggers review.
  return {first,last,namesMatch:digest([first,last].sort()),match:digest([...[first,last].sort(),identity.birthDate])};
}
export function currentPeopleSeason(at=new Date()) {
  const parts=new Intl.DateTimeFormat('en-CA',{timeZone:'Europe/Paris',year:'numeric',month:'2-digit',day:'2-digit'}).formatToParts(at);
  const get=key=>parts.find(part=>part.type===key).value;
  const year=Number(get('year')),month=Number(get('month'));
  return {startYear:year-(month<9?1:0),today:`${get('year')}-${get('month')}-${get('day')}`};
}
function identityOf(row) { return {firstName:row.first_name,lastName:row.last_name,birthDate:row.birth_date,sex:row.sex_code,nationality:row.nationality_code}; }
function sameIdentity(row,input,keys) {
  return row.identity_status==='identified'&&row.publication_status!=='anonymized'&&row.first_name_search===keys.first&&row.last_name_search===keys.last&&row.birth_date===input.birthDate&&row.sex_code===input.sex&&
    (row.nationality_code===null||input.nationality===null||row.nationality_code===input.nationality);
}
function assess(rows,input,keys){
  if(!rows.length)return {outcome:'none',candidates:[]};
  if(rows.length!==1)return {outcome:'review',candidates:[]};
  const row=rows[0];
  if(!sameIdentity(row,input.identity,keys)||row.license_number_normalized!==input.licenseNumber)return {outcome:'review',candidates:[]};
  return {outcome:'match',candidates:[{personId:decimal(row.id),identityVersion:decimal(row.identity_version),identity:{...identityOf(row),nationality:input.identity.nationality===null?null:row.nationality_code}}]};
}
export function assessPersonCandidates(rows,input) { return PersonLookupResult.parse(assess(rows,input,identityKeys(input.identity))); }

const personSelect=`p.id,p.first_name,p.last_name,p.birth_date,p.sex_code,p.nationality_code,p.identity_status,p.publication_status,p.first_name_search,p.last_name_search,p.identity_match_key,p.identity_version,p.row_version,l.license_number_normalized,l.license_version,l.federal_validity_end_date,l.federal_club_id,l.facts_observed_at`;
const personFrom='FROM ms_people p LEFT JOIN ms_federal_licenses l ON l.person_id=p.id';
async function candidates(conn,input,keys) {
  const [byNames]=await conn.execute(`SELECT ${personSelect} ${personFrom} WHERE p.identity_match_key=? ORDER BY p.id LIMIT 3`,[keys.match]);
  let byLicense=[];
  if(input.licenseNumber!==null)[byLicense]=await conn.execute(`SELECT ${personSelect} FROM ms_federal_licenses l JOIN ms_people p ON p.id=l.person_id WHERE l.license_number_normalized=? LIMIT 1`,[input.licenseNumber]);
  if(!byNames.length&&!byLicense.length){
    // A name match with a different or unknown birth date merits review before a new identity is created.
    const near=async(last,first)=>(await conn.execute(`SELECT ${personSelect} ${personFrom} WHERE p.last_name_search=? AND p.first_name_search=? ORDER BY p.birth_date,p.id LIMIT 3`,[last,first]))[0];
    byNames.push(...await near(keys.last,keys.first));
    if(keys.last!==keys.first)byNames.push(...await near(keys.first,keys.last));
  }
  return [...new Map([...byNames,...byLicense].map(row=>[decimal(row.id),row])).values()];
}
async function loadPerson(conn,id,lock=false) {
  if(lock)await conn.execute('SELECT id FROM ms_people WHERE id=? FOR UPDATE',[id]);
  const [[row]]=await conn.execute(`SELECT ${personSelect} ${personFrom} WHERE p.id=?`,[id]);
  if(!row)reject(404,'person_not_found','Personne introuvable.');
  return row;
}
async function tx(pool,lockKeys,work) {
  const conn=await pool.getConnection();const acquired=[];let started=false,safe=true;
  try {
    for(const key of [...new Set(lockKeys)].sort()){
      const lock='ms_person:'+digest(key).slice(0,48);
      const [[row]]=await conn.execute('SELECT GET_LOCK(?,2) AS acquired',[lock]);
      if(Number(row.acquired)!==1)reject(409,'people_busy','Une modification de cette fiche est déjà en cours.');
      acquired.push(lock);
    }
    await conn.query('SET TRANSACTION ISOLATION LEVEL READ COMMITTED');
    await conn.query('START TRANSACTION READ WRITE');started=true;
    const result=await work(conn);await conn.commit();started=false;return result;
  }catch(error){
    if(error?.fatal)safe=false;
    if(started)try{await conn.rollback();}catch{safe=false;}
    if(error?.code==='ER_DUP_ENTRY')reject(409,'people_conflict','Une opération ou une référence existe déjà. Actualisez le dossier.');
    throw error;
  }finally{
    if(safe)try{for(const lock of acquired.reverse()){const [[row]]=await conn.execute('SELECT RELEASE_LOCK(?) AS released',[lock]);if(Number(row.released)!==1)safe=false;}}catch{safe=false;}
    if(safe)conn.release();else conn.destroy();
  }
}
async function read(pool,work){const conn=await pool.getConnection();try{return await work(conn);}finally{conn.release();}}
function requestHash(actor,action,input){return digest([actor,action,input]);}
async function replay(conn,actor,action,input){
  const [[row]]=await conn.execute('SELECT actor_uid,action,request_hash,result FROM ms_person_changes WHERE operation_id=?',[input.operationId]);
  if(!row)return null;
  if(row.actor_uid!==actor||row.action!==action||row.request_hash!==requestHash(actor,action,input))reject(409,'people_operation_conflict','Cet identifiant d’opération est déjà utilisé.');
  return PersonReceipt.parse({...json(row.result),replayed:true});
}
async function journal(conn,actor,action,input,person,extra={}){
  const result=PersonReceipt.parse({operationId:input.operationId,personId:decimal(person.id),identityVersion:decimal(person.identity_version),membershipVersion:null,reviewId:null,licenseCheckVersion:null,changed:true,replayed:false,...extra});
  await conn.execute('INSERT INTO ms_person_changes(operation_id,person_id,actor_uid,action,request_hash,result) VALUES (?,?,?,?,?,?)',[input.operationId,result.personId,actor,action,requestHash(actor,action,input),JSON.stringify(result)]);
  return result;
}
async function touchPerson(conn,person){await conn.execute('UPDATE ms_people SET row_version=row_version+1,updated_at=UTC_TIMESTAMP(3) WHERE id=?',[decimal(person.id)]);}
async function scopeData(conn,scope,season,write=true){
  const [[row]]=await conn.execute(`SELECT c.country_code,c.structure_status,cd.operational_status,d.status AS discipline_status,s.status AS season_status,s.start_year FROM ms_club_disciplines cd JOIN ms_clubs c ON c.id=cd.club_id JOIN ms_disciplines d ON d.id=cd.discipline_id JOIN ms_seasons s ON s.id=? WHERE cd.club_id=? AND cd.discipline_id=?${write?' FOR SHARE':''}`,[scope.seasonId,scope.clubId,scope.disciplineId]);
  if(!row)reject(404,'people_scope_not_found','Club, discipline ou saison introuvable.');
  if(write&&(row.structure_status!=='active'||row.operational_status!=='active'||!['pilote','ouverte'].includes(row.discipline_status)||row.season_status!=='current'||Number(row.start_year)!==season.startYear))reject(409,'people_scope_inactive','Club, discipline ou saison indisponible pour cette opération.');
  if(scope.roleCode!=='swimmer'){
    const [[role]]=await conn.execute(`SELECT active FROM ms_sport_role_catalog WHERE discipline_id=? AND role_code=?${write?' FOR SHARE':''}`,[scope.disciplineId,scope.roleCode]);
    if(!role||(write&&Number(role.active)!==1))reject(409,'people_role_unavailable','Fonction non activée dans cette discipline.');
  }
  return row;
}
async function currentMembership(conn,personId,scope,lock=true) {
  const [[row]]=await conn.execute(`SELECT club_id,roster_status AS state,version FROM ms_sport_memberships_current WHERE person_id=? AND discipline_id=? AND season_id=?${lock?' FOR UPDATE':''}`,[personId,scope.disciplineId,scope.seasonId]);
  return row??null;
}
async function currentFunction(conn,personId,scope,lock=true){
  const [[row]]=await conn.execute(`SELECT club_id,state,version FROM ms_sport_functions WHERE person_id=? AND discipline_id=? AND role_code=? AND club_id=? AND season_id=?${lock?' FOR UPDATE':''}`,[personId,scope.disciplineId,scope.roleCode,scope.clubId,scope.seasonId]);
  return row??null;
}
async function membershipHistory(conn,scope,personId,prior,version,status,action,actor,operationId,effectiveDate){
  await conn.execute(`INSERT INTO ms_sport_membership_history(person_id,discipline_id,season_id,membership_version,previous_club_id,represented_club_id,previous_roster_status,roster_status,action,authorized_by_uid,operation_id,effective_date) VALUES (?,?,?,?,?,?,?,?,?,?,?,?)`,[personId,scope.disciplineId,scope.seasonId,version,prior?decimal(prior.club_id):null,scope.clubId,prior?.state??null,status,action,actor,operationId,effectiveDate]);
}
async function attachContext(conn,person,scope,expectedVersion,actor,operationId,season){
  const personId=decimal(person.id),swimmer=scope.roleCode==='swimmer';
  const existing=await (swimmer?currentMembership:currentFunction)(conn,personId,scope);
  if(existing&&decimal(existing.club_id)!==scope.clubId)reject(409,'person_transfer_review','Un autre club détient le rattachement de cette saison. La récupération exige un contrôle de participation.');
  if((existing?decimal(existing.version):null)!==expectedVersion)conflict();
  if(existing?.state==='active')return {membershipVersion:decimal(existing.version),changed:false};
  const version=existing?String(BigInt(existing.version)+1n):'1';
  if(swimmer){
    let action='reactivation';
    if(existing){await conn.execute('UPDATE ms_sport_memberships_current SET roster_status=\'active\',version=?,updated_at=UTC_TIMESTAMP(3) WHERE person_id=? AND discipline_id=? AND season_id=?',[version,personId,scope.disciplineId,scope.seasonId]);}
    else{
      const [[previous]]=await conn.execute('SELECT m.club_id,m.roster_status FROM ms_sport_memberships_current m JOIN ms_seasons s ON s.id=m.season_id WHERE m.person_id=? AND m.discipline_id=? AND s.start_year=? LIMIT 1',[personId,scope.disciplineId,season.startYear-1]);
      if(previous&&decimal(previous.club_id)!==scope.clubId)reject(409,'person_transfer_review','Le dernier club connu est différent. Le contrôle de récupération doit être validé.');
      action=previous?.roster_status==='active'?'rollover':'initial';
      await conn.execute('INSERT INTO ms_sport_memberships_current(person_id,discipline_id,season_id,club_id,roster_status,effective_from,origin_type) VALUES (?,?,?,?,\'active\',?,?)',[personId,scope.disciplineId,scope.seasonId,scope.clubId,season.today,action]);
    }
    await membershipHistory(conn,scope,personId,existing,version,'active',action,actor,operationId,season.today);
  }else if(existing){
    await conn.execute('UPDATE ms_sport_functions SET state=\'active\',version=?,updated_at=UTC_TIMESTAMP(3) WHERE person_id=? AND discipline_id=? AND role_code=? AND club_id=? AND season_id=?',[version,personId,scope.disciplineId,scope.roleCode,scope.clubId,scope.seasonId]);
  }else await conn.execute('INSERT INTO ms_sport_functions(person_id,discipline_id,role_code,club_id,season_id,state) VALUES (?,?,?,?,?,\'active\')',[personId,scope.disciplineId,scope.roleCode,scope.clubId,scope.seasonId]);
  await touchPerson(conn,person);
  return {membershipVersion:version,changed:true};
}
function operationsLocks(input,keys=null){return ['operation:'+input.operationId,...(keys?['identity:'+keys.match,'identity-names:'+keys.namesMatch,...(input.licenseNumber?['license:'+input.licenseNumber]:[])]:[])];}
function ensureIdentityPresent(identity,season){if(identity.birthDate>season.today)reject(400,'person_birth_future','La naissance ne peut pas être dans le futur.');}
function dbInstant(value){return value instanceof Date?value.toISOString():String(value).replace(' ','T').replace(/(?:\.(\d{1,3}))?$/,(_,digits)=>'.'+(digits??'').padEnd(3,'0')+'Z');}
export function effectiveFederalStatus(person,check,seasonId,today){
  if(!person.license_number_normalized||!check||decimal(check.season_id)!==seasonId||decimal(check.expected_identity_version)!==decimal(person.identity_version)||numberOrNull(check.expected_license_version)!==numberOrNull(person.license_version))return 'to_check';
  if(check.verification_status==='verified'){
    if(check.identity_concordance!=='matched'||check.validated_number!==person.license_number_normalized||!person.federal_validity_end_date)return 'to_check';
    if(person.federal_validity_end_date<today)return 'expired';
  }
  return check.verification_status;
}

// The eventual HTTP adapter must supply fresh server-side authority and source coverage.
// A missing adapter is a denial. No NAP/native writes are available in this service.
export function createPeopleService(pool,{authorize,identityCoverage,allowForeignLicenseException,verifyFederalClub,clock=()=>new Date()}={}) {
  async function allowed(actor,action,scope){
    const uid=parse(AccessUid,actor?.uid);
    if(typeof authorize!=='function'||await authorize(actor,action,scope)!==true)reject(403,'people_not_authorized','Accès à cette information ou opération refusé.');
    return uid;
  }
  async function coverage(scope){if(typeof identityCoverage!=='function'||await identityCoverage(scope)!==true)reject(503,'people_identity_coverage_unavailable','Le rapprochement des personnes doit être qualifié avant ce parcours.');}
  async function requireLicense(actor,scope,scopeRow,licenseNumber){
    if(licenseNumber!==null)return;
    if(!scopeRow.country_code||scopeRow.country_code==='FR'||typeof allowForeignLicenseException!=='function'||await allowForeignLicenseException(actor,scope,{countryCode:scopeRow.country_code})!==true)reject(409,'people_license_required','Une licence FFESSM est obligatoire.');
  }
  function season(){return currentPeopleSeason(clock());}
  return {
    async lookup(raw,actor){
      const input=parse(PersonLookup,raw);await allowed(actor,'lookup',input.scope);await coverage(input.scope);const date=season();ensureIdentityPresent(input.identity,date);
      return read(pool,async conn=>{await scopeData(conn,input.scope,date);return assessPersonCandidates(await candidates(conn,input,identityKeys(input.identity)),input);});
    },
    async create(raw,actor){
      const input=parse(PersonCreate,raw),uid=await allowed(actor,'create',input.scope),date=season(),keys=identityKeys(input.identity);ensureIdentityPresent(input.identity,date);await coverage(input.scope);
      return tx(pool,operationsLocks(input,keys),async conn=>{
        const previous=await replay(conn,uid,'create',input);if(previous)return previous;
        const scope=await scopeData(conn,input.scope,date);await requireLicense(actor,input.scope,scope,input.licenseNumber);
        if((await candidates(conn,input,keys)).length)reject(409,'person_duplicate_review','Une fiche correspondante ou proche existe. Réutilisez-la ou demandez une revue nationale.');
        const publicId=randomUUID();const i=input.identity;
        await conn.execute('INSERT INTO ms_people(public_id,first_name,last_name,birth_date,sex_code,nationality_code,identity_status,first_name_search,last_name_search,identity_match_key) VALUES (?,?,?,?,?,?,\'identified\',?,?,?)',[publicId,i.firstName,i.lastName,i.birthDate,i.sex,i.nationality,keys.first,keys.last,keys.match]);
        const [[person]]=await conn.execute('SELECT id,identity_version FROM ms_people WHERE public_id=?',[publicId]);
        if(input.licenseNumber!==null)await conn.execute('INSERT INTO ms_federal_licenses(person_id,license_number_raw,license_number_normalized) VALUES (?,?,?)',[decimal(person.id),raw.licenseNumber,input.licenseNumber]);
        const membership=await attachContext(conn,person,input.scope,null,uid,input.operationId,date);
        return journal(conn,uid,'create',input,person,membership);
      });
    },
    async attach(raw,actor){
      const input=parse(PersonAttach,raw),uid=await allowed(actor,'attach',input.scope),date=season(),keys=identityKeys(input.identity);ensureIdentityPresent(input.identity,date);await coverage(input.scope);
      return tx(pool,operationsLocks(input,keys),async conn=>{
        const previous=await replay(conn,uid,'attach',input);if(previous)return previous;
        const scope=await scopeData(conn,input.scope,date);await requireLicense(actor,input.scope,scope,input.licenseNumber);
        const person=await loadPerson(conn,input.personId,true);
        if(decimal(person.identity_version)!==input.expectedIdentityVersion)conflict();
        const match=assessPersonCandidates(await candidates(conn,input,keys),input);
        if(match.outcome!=='match'||match.candidates[0].personId!==input.personId)reject(409,'person_duplicate_review','Le rapprochement doit être confirmé au niveau national.');
        const membership=await attachContext(conn,person,input.scope,input.expectedMembershipVersion,uid,input.operationId,date);
        return journal(conn,uid,'attach',input,person,membership);
      });
    },
    async rollover(raw,actor){
      const input=parse(PersonRollover,raw),uid=await allowed(actor,'rollover',input.scope),date=season();await coverage(input.scope);
      return tx(pool,operationsLocks(input),async conn=>{
        const previous=await replay(conn,uid,'rollover',input);if(previous)return previous;
        await scopeData(conn,input.scope,date);const person=await loadPerson(conn,input.personId,true);
        if(['merged','archived'].includes(person.identity_status)||person.publication_status==='anonymized')reject(409,'person_identity_review','Cette identité nécessite une procédure spécifique.');
        const [[last]]=await conn.execute('SELECT m.club_id,m.roster_status,m.version FROM ms_sport_memberships_current m JOIN ms_seasons s ON s.id=m.season_id WHERE m.person_id=? AND m.discipline_id=? AND s.start_year=? AND s.status=\'closed\' LIMIT 1',[input.personId,input.scope.disciplineId,date.startYear-1]);
        if(!last||decimal(last.club_id)!==input.scope.clubId||last.roster_status!=='active')reject(409,'person_rollover_unavailable','Aucun rattachement actif du même club dans la saison précédente.');
        if(decimal(last.version)!==input.expectedPreviousMembershipVersion)conflict();
        const existing=await currentMembership(conn,input.personId,input.scope);
        if(existing){
          if(decimal(existing.club_id)!==input.scope.clubId)reject(409,'person_transfer_review','Un rattachement existe déjà pour cette saison.');
          return journal(conn,uid,'rollover',input,person,{membershipVersion:decimal(existing.version),changed:false});
        }
        // Reconduction de l’effectif antérieur : une licence absente ou non contrôlée reste à traiter avant tout engagement.
        await conn.execute('INSERT INTO ms_sport_memberships_current(person_id,discipline_id,season_id,club_id,roster_status,effective_from,origin_type) VALUES (?,?,?,?,\'active\',?,\'rollover\')',[input.personId,input.scope.disciplineId,input.scope.seasonId,input.scope.clubId,date.today]);
        await membershipHistory(conn,input.scope,input.personId,null,'1','active','rollover',uid,input.operationId,date.today);
        await touchPerson(conn,person);return journal(conn,uid,'rollover',input,person,{membershipVersion:'1'});
      });
    },
    async setRosterStatus(raw,actor){
      const input=parse(PersonRosterStatusChange,raw),uid=await allowed(actor,'roster-status',input.scope),date=season();await coverage(input.scope);
      return tx(pool,operationsLocks(input),async conn=>{
        const previous=await replay(conn,uid,'roster-status',input);if(previous)return previous;
        const scope=await scopeData(conn,input.scope,date),person=await loadPerson(conn,input.personId,true);
        const swimmer=input.scope.roleCode==='swimmer',existing=await (swimmer?currentMembership:currentFunction)(conn,input.personId,input.scope);
        if(!existing||decimal(existing.club_id)!==input.scope.clubId)reject(404,'person_membership_not_found','Rattachement introuvable dans ce club.');
        if(decimal(existing.version)!==input.expectedMembershipVersion)conflict();
        if(existing.state===input.status)return journal(conn,uid,'roster-status',input,person,{membershipVersion:decimal(existing.version),changed:false});
        if(input.status==='active'){
          if(person.identity_status!=='identified')reject(409,'person_identity_incomplete','La fiche doit être complétée avant réactivation.');
          await requireLicense(actor,input.scope,scope,person.license_number_normalized);
          const membership=await attachContext(conn,person,input.scope,input.expectedMembershipVersion,uid,input.operationId,date);
          return journal(conn,uid,'roster-status',input,person,membership);
        }
        const version=String(BigInt(existing.version)+1n);
        if(swimmer){
          await conn.execute('UPDATE ms_sport_memberships_current SET roster_status=\'inactive\',version=?,updated_at=UTC_TIMESTAMP(3) WHERE person_id=? AND discipline_id=? AND season_id=?',[version,input.personId,input.scope.disciplineId,input.scope.seasonId]);
          await membershipHistory(conn,input.scope,input.personId,existing,version,'inactive','withdrawal',uid,input.operationId,date.today);
        }else await conn.execute('UPDATE ms_sport_functions SET state=\'inactive\',version=?,updated_at=UTC_TIMESTAMP(3) WHERE person_id=? AND discipline_id=? AND role_code=? AND club_id=? AND season_id=?',[version,input.personId,input.scope.disciplineId,input.scope.roleCode,input.scope.clubId,input.scope.seasonId]);
        await touchPerson(conn,person);return journal(conn,uid,'roster-status',input,person,{membershipVersion:version});
      });
    },
    async roster(raw,actor){
      const input=parse(PersonRosterQuery,raw);await allowed(actor,'roster',input.scope);await coverage(input.scope);const params=[input.scope.clubId,input.scope.disciplineId,input.scope.seasonId];
      const swimmer=input.scope.roleCode==='swimmer';if(!swimmer)params.push(input.scope.roleCode);params.push(input.status,input.cursor??'0');
      const table=swimmer?'ms_sport_memberships_current':'ms_sport_functions',state=swimmer?'roster_status':'state';
      return read(pool,async conn=>{
        await scopeData(conn,input.scope,season(),false);
        const [rows]=await conn.execute(`SELECT p.id,p.identity_version,p.first_name,p.last_name,p.birth_date,p.sex_code,r.version,r.${state} AS state,l.person_id IS NOT NULL AS has_license FROM ${table} r JOIN ms_people p ON p.id=r.person_id LEFT JOIN ms_federal_licenses l ON l.person_id=p.id WHERE r.club_id=? AND r.discipline_id=? AND r.season_id=? ${swimmer?'':'AND r.role_code=?'} AND r.${state}=? AND r.person_id>? ORDER BY r.person_id LIMIT 26`,params);
        const page=rows.slice(0,25);return PersonRosterPage.parse({people:page.map(row=>({personId:decimal(row.id),identityVersion:decimal(row.identity_version),membershipVersion:decimal(row.version),firstName:row.first_name,lastName:row.last_name,birthDate:row.birth_date,sex:row.sex_code,status:row.state,hasLicense:Number(row.has_license)===1})),nextCursor:rows.length>25?decimal(page.at(-1).id):null});
      });
    },
    async requestCorrection(raw,actor){
      const input=parse(PersonCorrectionRequest,raw),uid=await allowed(actor,'request-correction',input.scope),date=season();ensureIdentityPresent(input.proposedIdentity,date);await coverage(input.scope);
      return tx(pool,operationsLocks(input),async conn=>{
        const previous=await replay(conn,uid,'request-correction',input);if(previous)return previous;
        await scopeData(conn,input.scope,date);const person=await loadPerson(conn,input.personId,true);
        if(decimal(person.identity_version)!==input.expectedIdentityVersion)conflict();
        const link=await (input.scope.roleCode==='swimmer'?currentMembership:currentFunction)(conn,input.personId,input.scope);
        if(!link||decimal(link.club_id)!==input.scope.clubId)reject(404,'person_membership_not_found','Rattachement introuvable dans ce club.');
        if(person.identity_status==='merged'||person.publication_status==='anonymized')reject(409,'person_identity_review','Cette identité est réservée à une revue nationale.');
        await conn.execute('INSERT INTO ms_person_review_requests(person_id,discipline_id,club_id,season_id,expected_identity_version,previous_identity,proposed_identity,reason,requested_by_uid) VALUES (?,?,?,?,?,?,?,?,?)',[input.personId,input.scope.disciplineId,input.scope.clubId,input.scope.seasonId,input.expectedIdentityVersion,JSON.stringify(identityOf(person)),JSON.stringify(input.proposedIdentity),input.reason,uid]);
        const [[review]]=await conn.execute('SELECT id FROM ms_person_review_requests WHERE pending_person=?',[input.personId]);
        return journal(conn,uid,'request-correction',input,person,{reviewId:decimal(review.id)});
      });
    },
    async decideCorrection(raw,actor){
      const input=parse(PersonCorrectionDecision,raw);
      // Explicit authority on a specific national correction is checked before reading its private proposal.
      const uid=await allowed(actor,'national-correction',{reviewId:input.reviewId});
      const preliminary=await read(pool,async conn=>{const [[row]]=await conn.execute('SELECT proposed_identity,discipline_id,club_id,season_id FROM ms_person_review_requests WHERE id=?',[input.reviewId]);return row;});
      if(!preliminary)reject(404,'person_review_not_found','Demande de correction introuvable.');
      const reviewScope={reviewId:input.reviewId,disciplineId:decimal(preliminary.discipline_id),clubId:decimal(preliminary.club_id),seasonId:decimal(preliminary.season_id)};
      await allowed(actor,'national-correction-scope',reviewScope);await coverage(reviewScope);
      const proposed=parse(PersonLookup.shape.identity,json(preliminary.proposed_identity)),keys=identityKeys(proposed);
      return tx(pool,operationsLocks(input,keys),async conn=>{
        const previous=await replay(conn,uid,'decide-correction',input);if(previous)return previous;
        const [[review]]=await conn.execute('SELECT * FROM ms_person_review_requests WHERE id=? FOR UPDATE',[input.reviewId]);
        if(!review||review.status!=='pending'||decimal(review.version)!==input.expectedReviewVersion)conflict();
        const sameProposed=Object.entries(proposed).every(([key,value])=>json(review.proposed_identity)[key]===value);
        if(!sameProposed)conflict();
        const person=await loadPerson(conn,decimal(review.person_id),true);
        if(decimal(person.identity_version)!==decimal(review.expected_identity_version))conflict();
        if(!Object.entries(identityOf(person)).every(([key,value])=>json(review.previous_identity)[key]===value))conflict();
        if(input.decision==='approve'){
          if(['merged','archived'].includes(person.identity_status)||person.publication_status==='anonymized')reject(409,'person_identity_review','Cette identité nécessite une procédure spécifique.');
          ensureIdentityPresent(proposed,season());
          const rows=await candidates(conn,{identity:proposed,licenseNumber:person.license_number_normalized},keys);
          if(rows.some(row=>decimal(row.id)!==decimal(person.id)))reject(409,'person_duplicate_review','Une autre fiche correspond à cette identité. Une procédure nationale de fusion ou d’homonymie est requise.');
          await conn.execute('UPDATE ms_people SET first_name=?,last_name=?,birth_date=?,sex_code=?,nationality_code=?,first_name_search=?,last_name_search=?,identity_match_key=?,identity_status=\'identified\',identity_version=identity_version+1,row_version=row_version+1,updated_at=UTC_TIMESTAMP(3) WHERE id=?',[proposed.firstName,proposed.lastName,proposed.birthDate,proposed.sex,proposed.nationality,keys.first,keys.last,keys.match,decimal(person.id)]);
          person.identity_version=String(BigInt(person.identity_version)+1n);
        }
        await conn.execute('UPDATE ms_person_review_requests SET status=?,decided_by_uid=?,decided_at=UTC_TIMESTAMP(3),decision_ref=?,version=version+1 WHERE id=?',[input.decision==='approve'?'approved':'rejected',uid,input.decisionRef,input.reviewId]);
        return journal(conn,uid,'decide-correction',input,person,{reviewId:input.reviewId});
      });
    },
    async recordFederalCheck(raw,actor){
      const input=parse(FederalLicenseCheck,raw),uid=await allowed(actor,'record-federal-check',{personId:input.personId,seasonId:input.seasonId});
      if(input.federalClubId!==null&&(typeof verifyFederalClub!=='function'||await verifyFederalClub(input)!==true))reject(409,'federal_club_unverified','La correspondance du club de licence fédérale doit être qualifiée.');
      const date=season();if(Date.parse(input.checkedAt)>clock().getTime()+300000)reject(400,'person_check_future','La date du contrôle est dans le futur.');
      return tx(pool,operationsLocks(input),async conn=>{
        const previous=await replay(conn,uid,'record-federal-check',input);if(previous)return previous;
        const [[period]]=await conn.execute('SELECT status,start_year FROM ms_seasons WHERE id=? FOR SHARE',[input.seasonId]);
        if(!period||period.status!=='current'||Number(period.start_year)!==date.startYear)reject(409,'person_check_wrong_season','Seul le contrôle fédéral de la saison courante peut être remplacé ici.');
        const person=await loadPerson(conn,input.personId,true);
        if(person.identity_status!=='identified'||person.publication_status==='anonymized')reject(409,'person_identity_review','Cette identité nécessite une procédure spécifique.');
        if(decimal(person.identity_version)!==input.expectedIdentityVersion||numberOrNull(person.license_version)!==input.expectedLicenseVersion)conflict();
        const [[last]]=await conn.execute('SELECT version,checked_at FROM ms_current_license_checks WHERE person_id=? FOR UPDATE',[input.personId]);
        if(last&&dbInstant(last.checked_at)>=input.checkedAt)reject(409,'person_older_check','Une preuve de contrôle plus récente est déjà enregistrée.');
        if(['verified','expired'].includes(input.verificationStatus)&&input.validatedNumber!==person.license_number_normalized)reject(409,'person_license_mismatch','Le numéro contrôlé ne correspond pas à la fiche.');
        if(['verified','expired'].includes(input.verificationStatus)&&input.identityConcordance==='matched'&&input.validatedNumber===person.license_number_normalized&&input.validityEndDate!==null){
          if(person.facts_observed_at!==null&&dbInstant(person.facts_observed_at)>=input.checkedAt)reject(409,'person_older_check','Des faits fédéraux plus récents sont déjà enregistrés.');
          const hasClubFact=input.federalClubId!==null||input.federalClubSourceRef!==null;
          await conn.execute('UPDATE ms_federal_licenses SET registration_status=\'verified\',federal_validity_end_date=?,federal_club_id=IF(?,?,federal_club_id),federal_club_source_ref=IF(?,?,federal_club_source_ref),federal_club_observed_at=IF(?,?,federal_club_observed_at),federal_club_source_code=IF(?,?,federal_club_source_code),facts_observed_at=?,source_code=?,updated_at=UTC_TIMESTAMP(3) WHERE person_id=?',[input.validityEndDate,hasClubFact,input.federalClubId,hasClubFact,input.federalClubSourceRef,hasClubFact,sqlTime(input.checkedAt),hasClubFact,input.source,sqlTime(input.checkedAt),input.source,input.personId]);
        }
        const version=last?String(BigInt(last.version)+1n):'1';
        await conn.execute(`INSERT INTO ms_current_license_checks(person_id,season_id,expected_license_version,expected_identity_version,verification_status,checked_at,checked_by_uid,source_code,evidence_ref,identity_concordance,validated_number,version) VALUES (?,?,?,?,?,?,?,?,?,?,?,?) ON DUPLICATE KEY UPDATE season_id=VALUES(season_id),expected_license_version=VALUES(expected_license_version),expected_identity_version=VALUES(expected_identity_version),verification_status=VALUES(verification_status),checked_at=VALUES(checked_at),checked_by_uid=VALUES(checked_by_uid),source_code=VALUES(source_code),evidence_ref=VALUES(evidence_ref),identity_concordance=VALUES(identity_concordance),validated_number=VALUES(validated_number),version=VALUES(version)`,[input.personId,input.seasonId,input.expectedLicenseVersion,input.expectedIdentityVersion,input.verificationStatus,sqlTime(input.checkedAt),uid,input.source,input.evidenceRef,input.identityConcordance,input.validatedNumber,version]);
        await touchPerson(conn,person);return journal(conn,uid,'record-federal-check',input,person,{licenseCheckVersion:version});
      });
    },
    async federalState(rawPersonId,rawSeasonId,actor){
      const personId=parse(CentralId,rawPersonId),seasonId=parse(CentralId,rawSeasonId);await allowed(actor,'read-federal-check',{personId,seasonId});
      return read(pool,async conn=>{const [[period]]=await conn.execute('SELECT id FROM ms_seasons WHERE id=?',[seasonId]);if(!period)reject(404,'people_scope_not_found','Saison introuvable.');const person=await loadPerson(conn,personId);const [[check]]=await conn.execute('SELECT * FROM ms_current_license_checks WHERE person_id=?',[personId]);
        return FederalLicenseState.parse({personId,identityVersion:decimal(person.identity_version),licenseVersion:numberOrNull(person.license_version),number:person.license_number_normalized,seasonId,verificationStatus:effectiveFederalStatus(person,check,seasonId,season().today),validityEndDate:person.federal_validity_end_date,federalClubId:numberOrNull(person.federal_club_id)});
      });
    },
  };
}
