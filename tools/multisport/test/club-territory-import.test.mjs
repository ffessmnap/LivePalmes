import { test } from 'node:test';
import assert from 'node:assert/strict';
import { REGION_CODES, NEW_REGIONS, federalRegion, geographicalRegions, buildClubTerritoryQualification, planClubTerritoryImport } from '../apps/server/club-territory-import-plan.mjs';

const regions=[...new Set(Object.values(REGION_CODES))].filter(code=>!NEW_REGIONS.some(row=>row.code===code)).map((code,index)=>({id:String(index+1),code,name:code,type:'region',active:1,version:'1'}));
const exact=(id,number,countryCode=null)=>({id:String(id),version:'1',name:`Fixture ${id}`,shortName:`FX${id}`,countryCode,structureStatus:'unknown',territoryId:null,federalNumber:number,federalNumberNormalized:number});
const clubRows=[exact(1,'02330001'),exact(2,'02330002'),exact(3,'02330003'),exact(4,'10010001'),exact(5,null),exact(6,'02330006'),exact(7,'02330007','BE'),exact(8,'0701001F'),exact(9,'02330009')];
const manifest={target:'TEST_REHEARSAL_ONLY',federal_rows:clubRows.filter(row=>row.federalNumber).map(row=>({action:'new',federal_number_key:row.federalNumber,federal_number_raw:row.federalNumber,official_name:row.name}))};
const extraction={records:clubRows.filter(row=>row.federalNumber).map(row=>({category_source:'club',number_raw:row.federalNumber,structure_name:row.name,source_url:'https://example.invalid/election.pdf',source_document_date:'2026-11-19',source_page:1,source_ordinal:Number(row.id)}))};
const mapRow=(number,idx,longitude,latitude)=>({number_raw:number.slice(0,2)+'-'+number.slice(2,4)+'-'+number.slice(4),public_id:idx,longitude,latitude});
const map={zones:[{records:[mapRow('02330001','1',1,1),mapRow('02330003','3',5,5),mapRow('10010001','4',9,9),mapRow('0701001F','8',1,1),mapRow('02330009','9A',1,1),mapRow('02330009','9B',1,1)]}]};
const poly=(code,x,y)=>({properties:{code},geometry:{type:'Polygon',coordinates:[[[x,y],[x+2,y],[x+2,y+2],[x,y+2],[x,y]]]}});
const geojson={features:[poly('75',0,0),poly('76',4,4),poly('988',8,8)]};
const old=regions.find(r=>r.code==='FFESSM-R02');
const snapshot={project:'livepalmes-test',readOnly:true,productionTouched:false,checkedAtUtc:'2027-01-03T00:00:00Z',clubs:clubRows,sources:[{clubId:'6',sourceId:'456',territoryId:old.id,territoryCode:old.code}],territories:regions};
const departments=[{code:'33',codeRegion:'75'},{code:'01',codeRegion:'84'}];
const build=()=>buildClubTerritoryQualification({snapshot,importManifest:manifest,federalExtraction:extraction,directory:map,geojson,departments});

test('federal region code and NAP portal code are separate; departments corroborate only their own region',()=>{
 assert.deepEqual(federalRegion('04200002',new Map()),{prefix:'04',code:'FFESSM-R12',department:'20',departmentCheck:true});
 assert.equal(federalRegion('01010001',new Map()).code,'FFESSM-R09');
 assert.equal(federalRegion('01020001',new Map()).code,'FFESSM-R11');
 assert.equal(federalRegion('02330001',new Map([['33','84']])).departmentCheck,false);
 assert.equal(federalRegion('11010001',new Map()).code,'FFESSM-PF');
 assert.equal(federalRegion('3306001F',new Map()),null);
 assert.equal(federalRegion('17010001',new Map()),null);
 const hole={features:[{properties:{code:'75'},geometry:{type:'Polygon',coordinates:[geojson.features[0].geometry.coordinates[0],[[0.5,0.5],[1.5,0.5],[1.5,1.5],[0.5,1.5],[0.5,0.5]]]}}]};
 assert.deepEqual(geographicalRegions(1,1,hole),[]);
 assert.deepEqual(geographicalRegions(1,1,geojson),['75']);
});
test('qualification holds disagreed, suffix, duplicate, foreign and missing cases; new regions and old NAP stay separate',()=>{
 const qualified=build();const levels=Object.fromEntries(qualified.rows.map(row=>[row.clubId,row.level]));
 assert.deepEqual(levels,{1:'confirmed',2:'identifier_supported',3:'review',4:'new_region_review',5:'unresolved',6:'legacy_confirmed',7:'foreign',8:'review',9:'review'});
 assert(!JSON.stringify(qualified).includes('Fixture 1'));
 assert.equal(qualified.rows.find(row=>row.clubId==='3').reason,'federal_and_annuaire_geography_disagree');
 assert.equal(qualified.rows.find(row=>row.clubId==='9').reason,'ambiguous_annuaire_identity');
});
test('strict and extended plans use exact version and identity, replay is empty; tampering or drift fails closed',()=>{
 const qualified=build(),strict=planClubTerritoryImport(qualified,snapshot);
 assert.deepEqual(strict.additions.map(row=>row.clubId),['1']);assert.equal(strict.conflicts.length,0);
 const extended=planClubTerritoryImport(qualified,snapshot,{approvedLevels:['confirmed','identifier_supported']});
 assert.deepEqual(extended.additions.map(row=>row.clubId),['1','2']);
 assert.equal(extended.qualificationDigest,strict.qualificationDigest);
 const actual=structuredClone(snapshot);actual.clubs[0].territoryId=strict.additions[0].territoryId;actual.clubs[0].version='2';
 const replay=planClubTerritoryImport(qualified,actual);assert.equal(replay.additions.length,0);assert.deepEqual(replay.alreadyPresent,['1']);
 const drift=structuredClone(snapshot);drift.clubs[0].version='2';
 const blocked=planClubTerritoryImport(qualified,drift,{approvedLevels:['confirmed','identifier_supported']});assert.equal(blocked.status,'blocked');assert.deepEqual(blocked.additions,[]);assert(blocked.conflicts.some(row=>row.reason==='version_or_territory_drift'));
 const renamed=structuredClone(snapshot);renamed.clubs[0].name='Changed';assert.equal(planClubTerritoryImport(qualified,renamed).conflicts[0].reason,'identity_drift');
 const catalog=structuredClone(snapshot);catalog.territories[0].version='2';assert.equal(planClubTerritoryImport(qualified,catalog).conflicts[0].reason,'territory_catalogue_drift');
 const wrong=structuredClone(qualified);wrong.rows[0].evidence.departmentCheck=false;assert.throws(()=>planClubTerritoryImport(wrong,snapshot),/Invalid candidate evidence/);
 assert.throws(()=>planClubTerritoryImport(qualified,{...snapshot,productionTouched:true}),/Qualified TEST snapshot/);
});
