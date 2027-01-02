import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { closeSync,fsyncSync,openSync,readFileSync,writeFileSync } from 'node:fs';
import { join,resolve } from 'node:path';
import { REGION_CODES,NEW_REGIONS,buildClubTerritoryQualification,planClubTerritoryImport } from '../apps/server/club-territory-import-plan.mjs';
import { executeClubTerritoryImport,readClubTerritorySnapshot } from '../apps/server/club-territory-import-executor.mjs';

export async function exerciseClubTerritoryImportFixture(pool,expected){
  const query=async(sql,args=[])=>(await pool.execute(sql,args))[0];
  const [[server]]=await pool.query('SELECT DATABASE() db,@@datadir datadir,@@port port,@@server_uuid uuid');
  assert.match(server.db,/^lp_ms_fixture_[a-f0-9]{32}$/);assert.equal(server.db,expected.database);assert.equal(server.uuid,expected.uuid);
  assert.equal(Number(server.port),expected.port);assert.equal(resolve(server.datadir).toLowerCase(),resolve(expected.datadir).toLowerCase());
  const codes=[...new Set(Object.values(REGION_CODES))].filter(code=>!NEW_REGIONS.some(row=>row.code===code));
  for(const code of codes)await query("INSERT INTO ms_territories(code,name,country_code,type) VALUES (?,?,'FR','region')",[code,code]);
  const id='9007199254740604',number='02339991',name='Club import territoire fictif';
  await query("INSERT INTO ms_clubs(id,official_name,short_name,country_code) VALUES (?,?,?,'FR')",[id,name,'ITFX']);
  await query("INSERT INTO ms_club_federal_registrations (club_id,federation_code,number_raw,number_normalized,source_system,confirmed_at) VALUES (?,'FFESSM',?,?,'FICTIF',UTC_TIMESTAMP(3))",[id,number,number]);
  const conn=await pool.getConnection();
  try{
    const original=await readClubTerritorySnapshot(conn);
    const qualification=buildClubTerritoryQualification({snapshot:original,importManifest:{target:'TEST_REHEARSAL_ONLY',federal_rows:[{action:'new',federal_number_key:number,federal_number_raw:number,official_name:name}]},federalExtraction:{records:[{category_source:'club',number_raw:number,structure_name:name,source_url:'https://example.invalid/election.pdf',source_document_date:'2026-11-19',source_page:1,source_ordinal:1}]},directory:{zones:[{records:[{number_raw:'02-33-9991',public_id:'fixture',latitude:1,longitude:1}]}]},geojson:{features:[{properties:{code:'75'},geometry:{type:'Polygon',coordinates:[[[0,0],[2,0],[2,2],[0,2],[0,0]]]}}]},departments:[{code:'33',codeRegion:'75'}]});
    const plan=planClubTerritoryImport(qualification,original);assert.equal(plan.additions.length,1);
    const options={qualification,original,approvedDigest:plan.qualificationDigest,approvedCount:1};
    const dry=await executeClubTerritoryImport(conn,{...options,mode:'dry-run'});assert(dry.result.ready);
    const before=(await query('SELECT territory_id,version FROM ms_clubs WHERE id=?',[id]))[0];assert.equal(before.territory_id,null);
    await assert.rejects(executeClubTerritoryImport(conn,{...options,mode:'apply',writeBackup:async()=>({verified:false,sha256:'f'})}),error=>error.code==='BACKUP_NOT_VERIFIED');
    assert.deepEqual((await query('SELECT territory_id,version FROM ms_clubs WHERE id=?',[id]))[0],before);
    const backupPath=join(expected.datadir,'territory-import-fixture-backup.json');
    const writeBackup=async value=>{
      const bytes=Buffer.from(JSON.stringify(value));const fd=openSync(backupPath,'wx');try{writeFileSync(fd,bytes);fsyncSync(fd);}finally{closeSync(fd);}
      const hash=data=>createHash('sha256').update(data).digest('hex');return {verified:hash(bytes)===hash(readFileSync(backupPath)),sha256:hash(bytes)};
    };
    const result=await executeClubTerritoryImport(conn,{...options,mode:'apply',writeBackup});assert(result.committed&&result.result.idempotent&&result.result.protectedUnchanged);
    assert.equal(result.result.applied,1);const after=(await query('SELECT territory_id,version FROM ms_clubs WHERE id=?',[id]))[0];assert.equal(after.territory_id,plan.additions[0].territoryId);
    const repeat=await executeClubTerritoryImport(conn,{...options,mode:'verify'});assert.equal(repeat.result.verifiedReceipts,1);
    const idempotent=await executeClubTerritoryImport(conn,{...options,mode:'apply',writeBackup:async()=>{throw Error('replay must not write backup')}});assert.equal(idempotent.result.applied,0);
    await query('UPDATE ms_clubs SET version=version+1 WHERE id=?',[id]);
    await assert.rejects(executeClubTerritoryImport(conn,{...options,mode:'verify'}),error=>error.code==='CLUB_SNAPSHOT_DRIFT');
    await query('UPDATE ms_clubs SET version=? WHERE id=?',[after.version,id]);
  }finally{conn.release();}
}
