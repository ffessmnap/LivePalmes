import { createHash } from 'node:crypto';
import { planClubTerritoryImport } from './club-territory-import-plan.mjs';

const sourceSchema='club-territory-import/v1';
const protectedTables=['clubs','ms_territories','ms_territory_source_ids','ms_club_federal_registrations','ms_club_source_ids','ms_club_disciplines','ms_accounts','ms_access_grants','ms_access_audit_events','ms_access_cases','ms_access_case_events','ms_access_case_notifications'];
const canonical=value=>value instanceof Date?value.toISOString():Array.isArray(value)?value.map(canonical):value&&typeof value==='object'?Object.fromEntries(Object.keys(value).sort().map(key=>[key,canonical(value[key])])):value;
export const digest=value=>createHash('sha256').update(JSON.stringify(canonical(value))).digest('hex');
const stable=rows=>rows.map(canonical).sort((a,b)=>JSON.stringify(a).localeCompare(JSON.stringify(b)));
const sameRows=(a,b)=>digest(stable(a))===digest(stable(b));
function ensure(condition,code){if(!condition){const error=new Error(code);error.code=code;throw error;}}
const textId=value=>value===null?null:String(value);
const select=async(conn,sql,args=[]) => (await conn.execute(sql,args))[0];
const next=version=>String(BigInt(version)+1n);
const chunks=(rows,size=100)=>Array.from({length:Math.ceil(rows.length/size)},(_,index)=>rows.slice(index*size,(index+1)*size));
const json=value=>typeof value==='string'?JSON.parse(value):value;
const onlyTarget=(row,ids)=>ids.has(String(row.club_id))&&row.field_code==='territory_id';
const expectedJournal=(row,qualificationDigest)=>({schema:sourceSchema,qualificationDigest,evidenceHash:row.evidenceHash,territoryId:row.territoryId,territoryCode:row.territoryCode,level:row.evidenceLevel});
const expectedBefore=row=>({schema:sourceSchema,expectedVersion:row.expectedVersion,territoryId:null});

async function snapshot(conn,locked){
  const suffix=locked?' FOR SHARE':'';
  const rawClubs=await select(conn,'SELECT * FROM ms_clubs ORDER BY id'+(locked?' FOR UPDATE':''));
  const tableRows={};
  for(const name of protectedTables)tableRows[name]=await select(conn,`SELECT * FROM \`${name}\`${suffix}`);
  const registrations=tableRows.ms_club_federal_registrations.filter(row=>row.federation_code==='FFESSM');
  const byRegistration=new Map(registrations.map(row=>[String(row.club_id),row]));
  const native=new Map(tableRows.clubs.map(row=>[String(row.num_club),row]));
  const mappings=new Map(tableRows.ms_territory_source_ids.filter(row=>row.source_system==='NAP_NATIVE').map(row=>[row.source_code,String(row.territory_id)]));
  const territories=tableRows.ms_territories.map(row=>({id:String(row.id),code:row.code,name:row.name,countryCode:row.country_code,type:row.type,active:row.active,version:String(row.version)}));
  const byTerritory=new Map(territories.map(row=>[row.id,row]));
  const sources=tableRows.ms_club_source_ids.filter(row=>row.source_system==='NAP'&&row.source_entity==='clubs').map(row=>{
    const n=native.get(row.source_id),id=n?mappings.get(String(n.comite_club)):null;
    const region=id?byTerritory.get(id):null,valid=region?.type==='region'&&Number(region.active)===1;
    return {clubId:String(row.club_id),sourceId:row.source_id,territoryId:valid?region.id:null,territoryCode:valid?region.code:null};
  });
  const clubs=rawClubs.map(row=>{
    const reg=byRegistration.get(String(row.id));
    return {id:String(row.id),version:String(row.version),name:row.official_name,shortName:row.short_name,countryCode:row.country_code,structureStatus:row.structure_status,territoryId:textId(row.territory_id),federalNumber:reg?.number_raw??null,federalNumberNormalized:reg?.number_normalized??null};
  });
  const provenance=await select(conn,'SELECT * FROM ms_club_field_provenance'+suffix);
  const journal=await select(conn,'SELECT * FROM ms_club_changes'+suffix);
  const protectedDigests=Object.fromEntries(protectedTables.map(name=>[name,{count:tableRows[name].length,digest:digest(stable(tableRows[name]))}]));
  return {qualified:{project:'livepalmes-test',productionTouched:false,readOnly:true,clubs,sources,territories},rawClubs,provenance,journal,protectedDigests};
}
export async function readClubTerritorySnapshot(conn){
  await conn.query('SET TRANSACTION ISOLATION LEVEL REPEATABLE READ');
  await conn.query('START TRANSACTION WITH CONSISTENT SNAPSHOT, READ ONLY');
  try{return (await snapshot(conn,false)).qualified;}
  finally{await conn.rollback();}
}
function verifyBaseline(original,current,approved,replayed){
  ensure(sameRows(original.sources,current.sources)&&sameRows(original.territories,current.territories),'TERRITORY_SOURCE_DRIFT');
  const expected=original.clubs.map(club=>{
    const plan=approved.get(club.id);
    return replayed&&plan?{...club,territoryId:plan.territoryId,version:next(plan.expectedVersion)}:club;
  });
  ensure(sameRows(expected,current.clubs),'CLUB_SNAPSHOT_DRIFT');
}
function verifyReceipts(state,approved,qualificationDigest){
  const ids=new Set(approved.keys());
  const relevant=state.journal.filter(row=>approved.get(String(row.club_id))?.operationId===row.operation_id);
  const provenance=state.provenance.filter(row=>onlyTarget(row,ids));
  ensure(relevant.length===approved.size&&provenance.length===approved.size,'IMPORT_RECEIPTS_MISSING');
  for(const row of relevant){
    const expected=approved.get(String(row.club_id));
    ensure(row.action==='import-territory'&&row.actor_uid===null&&row.source_ref===expected.sourceRef&&String(row.resulting_version)===next(expected.expectedVersion)&&digest(json(row.before_values))===digest(expectedBefore(expected))&&digest(json(row.after_values))===digest(expectedJournal(expected,qualificationDigest)),'IMPORT_JOURNAL_DIVERGES');
  }
  for(const row of provenance){
    const expected=approved.get(String(row.club_id));
    ensure(row.source_type==='federal_import'&&row.source_ref===expected.sourceRef&&row.approved_by_uid===null&&String(row.club_version)===next(expected.expectedVersion)&&Boolean(row.confirmed_at),'IMPORT_PROVENANCE_DIVERGES');
  }
}
async function writeRows(conn,items,qualificationDigest){
  for(const batch of chunks(items)){
    const series=batch.map((_,index)=>`${index?'UNION ALL ':''}SELECT CAST(? AS UNSIGNED) AS club_id,CAST(? AS UNSIGNED) AS territory_id,CAST(? AS UNSIGNED) AS expected_version`).join(' ');
    const [changed]=await conn.execute(`UPDATE ms_clubs c JOIN (${series}) p ON p.club_id=c.id AND p.expected_version=c.version SET c.territory_id=p.territory_id,c.version=c.version+1,c.updated_at=UTC_TIMESTAMP(3) WHERE c.territory_id IS NULL`,batch.flatMap(row=>[row.clubId,row.territoryId,row.expectedVersion]));
    ensure(changed.affectedRows===batch.length,'UPDATE_COUNT_MISMATCH');
    const provenance=batch.flatMap(row=>[row.clubId,row.sourceRef,next(row.expectedVersion)]);
    const [provenanceResult]=await conn.execute(`INSERT INTO ms_club_field_provenance (club_id,field_code,source_type,source_ref,approved_by_uid,confirmed_at,club_version) VALUES ${batch.map(()=>"(?,'territory_id','federal_import',?,NULL,UTC_TIMESTAMP(3),?)").join(',')}`,provenance);
    ensure(provenanceResult.affectedRows===batch.length,'PROVENANCE_COUNT_MISMATCH');
    const journal=batch.flatMap(row=>[row.clubId,row.operationId,next(row.expectedVersion),row.sourceRef,JSON.stringify(expectedBefore(row)),JSON.stringify(expectedJournal(row,qualificationDigest))]);
    const [journalResult]=await conn.execute(`INSERT INTO ms_club_changes (club_id,operation_id,resulting_version,action,actor_uid,source_ref,before_values,after_values,changed_at) VALUES ${batch.map(()=>"(?,?,?,'import-territory',NULL,?,?,?,UTC_TIMESTAMP(3))").join(',')}`,journal);
    ensure(journalResult.affectedRows===batch.length,'JOURNAL_COUNT_MISMATCH');
  }
}
function verifyApplied(before,after,approved,qualificationDigest){
  ensure(digest(before.protectedDigests)===digest(after.protectedDigests),'PROTECTED_TABLE_DRIFT');
  const ids=new Set(approved.keys()),ops=new Set([...approved.values()].map(row=>row.operationId));
  ensure(sameRows(before.provenance.filter(row=>!onlyTarget(row,ids)),after.provenance.filter(row=>!onlyTarget(row,ids))),'OTHER_PROVENANCE_DRIFT');
  ensure(sameRows(before.journal.filter(row=>!ops.has(row.operation_id)),after.journal.filter(row=>!ops.has(row.operation_id))),'OTHER_JOURNAL_DRIFT');
  const beforeClubs=new Map(before.rawClubs.map(row=>[String(row.id),row]));
  for(const updated of after.rawClubs){
    const prior=beforeClubs.get(String(updated.id)),plan=approved.get(String(updated.id));
    ensure(prior,'CLUB_SET_CHANGED');
    if(plan){
      ensure(String(updated.territory_id)===plan.territoryId&&String(updated.version)===next(plan.expectedVersion),'CLUB_WRITE_DIVERGES');
      ensure(digest({...updated,territory_id:prior.territory_id,version:prior.version,updated_at:prior.updated_at})===digest(prior),'OTHER_CLUB_FIELDS_CHANGED');
    }else ensure(digest(updated)===digest(prior),'OTHER_CLUB_CHANGED');
  }
  ensure(before.rawClubs.length===after.rawClubs.length,'CLUB_SET_CHANGED');
  verifyReceipts(after,approved,qualificationDigest);
}
/** Caller must qualify the connection and provide a durable backup writer. Core owns the transaction. */
export async function executeClubTerritoryImport(conn,{qualification,original,approvedDigest,approvedCount,mode,writeBackup,report={}}){
  ensure(['apply','dry-run','verify'].includes(mode),'INVALID_MODE');
  const planned=planClubTerritoryImport(qualification,original);
  ensure(planned.status==='ready'&&planned.qualificationDigest===approvedDigest&&planned.additions.length===approvedCount&&planned.alreadyPresent.length===0,'QUALIFICATION_NOT_APPROVED');
  const approved=new Map(planned.additions.map(row=>[row.clubId,row]));
  const ids=new Set(approved.keys()),ops=new Set([...approved.values()].map(row=>row.operationId));
  ensure(approved.size===approvedCount,'QUALIFICATION_DUPLICATE');
  let transaction=false;
  try{
    if(mode==='apply'){
      await conn.query('SET TRANSACTION ISOLATION LEVEL SERIALIZABLE');await conn.query('START TRANSACTION READ WRITE');transaction=true;
      // Same ordering as role mutations and the correction service; never create or change a role.
      await conn.execute("SELECT code FROM ms_role_profiles WHERE code='general' FOR SHARE");
    }else{await conn.query('SET TRANSACTION ISOLATION LEVEL REPEATABLE READ');await conn.query('START TRANSACTION WITH CONSISTENT SNAPSHOT, READ ONLY');transaction=true;}
    const before=await snapshot(conn,mode==='apply');
    const plan=planClubTerritoryImport(qualification,before.qualified);
    report.plan={status:plan.status,additions:plan.additions.length,alreadyPresent:plan.alreadyPresent.length,conflicts:plan.conflicts.length,qualificationDigest:plan.qualificationDigest};
    ensure(plan.status==='ready'&&plan.qualificationDigest===approvedDigest,'PLAN_DRIFT');
    const replay=plan.additions.length===0&&plan.alreadyPresent.length===approvedCount;
    ensure(replay||plan.additions.length===approvedCount&&plan.alreadyPresent.length===0,'PARTIAL_OR_UNEXPECTED_PLAN');
    verifyBaseline(original,before.qualified,approved,replay);
    report.before={clubs:before.rawClubs.length,centralTerritories:before.qualified.clubs.filter(row=>row.territoryId!==null).length,protected:before.protectedDigests};
    if(replay){verifyReceipts(before,approved,approvedDigest);report.result={applied:0,alreadyPresent:approvedCount,verifiedReceipts:approvedCount,idempotent:true,protectedUnchanged:true};await conn.rollback();transaction=false;return report;}
    ensure(mode!=='verify','EXPECTED_IMPORT_MISSING');
    ensure(!before.provenance.some(row=>onlyTarget(row,ids))&&!before.journal.some(row=>ops.has(row.operation_id)),'PREEXISTING_IMPORT_EVIDENCE');
    if(mode==='dry-run'){report.result={applied:0,ready:true};await conn.rollback();transaction=false;return report;}
    ensure(typeof writeBackup==='function','BACKUP_REQUIRED');
    const backup={schema:sourceSchema,environment:'TEST',qualificationDigest:approvedDigest,clubFields:before.rawClubs.filter(row=>ids.has(String(row.id))).map(row=>({id:String(row.id),version:String(row.version),territoryId:textId(row.territory_id),updatedAt:row.updated_at})),territoryProvenance:before.provenance.filter(row=>onlyTarget(row,ids)),existingImportJournal:before.journal.filter(row=>ops.has(row.operation_id)),planned:planned.additions};
    ensure(backup.clubFields.length===approvedCount,'BACKUP_COUNT_MISMATCH');
    report.backup=await writeBackup(backup);
    ensure(report.backup?.verified===true&&typeof report.backup.sha256==='string','BACKUP_NOT_VERIFIED');
    await writeRows(conn,plan.additions,approvedDigest);
    const after=await snapshot(conn,true);
    verifyApplied(before,after,approved,approvedDigest);
    const repeat=planClubTerritoryImport(qualification,after.qualified);
    ensure(repeat.status==='ready'&&repeat.additions.length===0&&repeat.alreadyPresent.length===approvedCount,'POST_PLAN_NOT_IDEMPOTENT');
    verifyBaseline(original,after.qualified,approved,true);
    report.after={clubs:after.rawClubs.length,centralTerritories:after.qualified.clubs.filter(row=>row.territoryId!==null).length,protected:after.protectedDigests};
    report.result={applied:approvedCount,alreadyPresent:0,verifiedReceipts:approvedCount,idempotent:true,protectedUnchanged:true};
    await conn.commit();transaction=false;report.committed=true;return report;
  }catch(error){if(transaction)await conn.rollback().catch(()=>{});throw error;}
}
