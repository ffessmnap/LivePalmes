import { createHash } from 'node:crypto';

// Federal affiliation codes from the official 31 August 2026 report. They are
// a distinct namespace from the NAP portal codes embedded in central IDs.
export const REGION_CODES = Object.freeze({
  '02':'FFESSM-R02','03':'FFESSM-R06','27':'FFESSM-R08','04':'FFESSM-R12','06':'FFESSM-R01','07':'FFESSM-R03',
  '08':'FFESSM-R10','09':'FFESSM-R13','22':'FFESSM-R15','33':'FFESSM-R16','25':'FFESSM-R22','14':'FFESSM-R17',
  '0101':'FFESSM-R09','0102':'FFESSM-R11','13':'FFESSM-R18','10':'FFESSM-NC','11':'FFESSM-PF',
});
export const GEO_REGION_CODES = Object.freeze({
  '75':'FFESSM-R02','52':'FFESSM-R06','53':'FFESSM-R06','24':'FFESSM-R08','94':'FFESSM-R12','44':'FFESSM-R01','11':'FFESSM-R03','76':'FFESSM-R10','32':'FFESSM-R13','28':'FFESSM-R15','93':'FFESSM-R16','27':'FFESSM-R22','84':'FFESSM-R17',
  '01':'FFESSM-R09','977':'FFESSM-R09','978':'FFESSM-R09','02':'FFESSM-R11','03':'FFESSM-R11','04':'FFESSM-R18','988':'FFESSM-NC','987':'FFESSM-PF',
});
export const NEW_REGIONS = Object.freeze([
  {code:'FFESSM-NC',name:'Nouvelle-Calédonie',federalCode:'10',geoCode:'988',legacyNativeClubCode:'12',legacyPortalExtraCode:'nap-12'},
  {code:'FFESSM-PF',name:'Polynésie française',federalCode:'11',geoCode:'987',legacyNativeClubCode:'14',legacyPortalExtraCode:'nap-14'},
]);
export const PUBLIC_SOURCES = Object.freeze({
  affiliations:'https://ffessm.fr/uploads/media/docs/0001/16/853a8fde9a394facb79df922ae8d696ee1a0cfa3.pdf',
  numbering:'https://codep93.fr/uploads/file_manager/qcdQxxi9IOOZWpRbr35QglbMXg70oyBtDvkxL6Qj9WQ/Support_GPN4/2023%20%20-%202024%20_%20R%C3%A8glementation%20GP-N4.pdf#page=57',
  section:'https://ffessm.fr/adherer-a-la-ffessm/rattacher-une-section-au-club-france-national',
  geography:'https://ffessm.fr/la-ffessm/carte-comites-regionaux',
  contours:'https://contours-administratifs-files.data.gouv.fr/2026/geojson/regions-100m.geojson.gz',
  departments:'https://geo.api.gouv.fr/departements?fields=nom,code,codeRegion',
  codep62:'https://www.codep62-ffessm.fr/wp-content/uploads/2021/01/20201017-pv-agcodep62.pdf#page=1',
});
const expectedRegions = new Set(Object.values(REGION_CODES).filter(code=>!NEW_REGIONS.some(r=>r.code===code)));
const newRegionCodes = new Set(NEW_REGIONS.map(r=>r.code));
const canonical = value => Array.isArray(value)?value.map(canonical):value&&typeof value==='object'?Object.fromEntries(Object.keys(value).sort().map(key=>[key,canonical(value[key])])):value;
const sha = value => createHash('sha256').update(JSON.stringify(canonical(value))).digest('hex');
const validId = value => typeof value==='string' && /^[1-9]\d{0,19}$/.test(value) && BigInt(value)<=18446744073709551615n;
const normalized = value => typeof value==='string' && /^[0-9A-Za-z]+$/.test(value) ? value.toUpperCase() : null;
const mapNumber = value => typeof value==='string' && /^\d{2}-\d{2}-[0-9A-Za-z]+$/.test(value) ? normalized(value.replaceAll('-','')) : null;
const snapshotIsTest = snapshot => snapshot?.project==='livepalmes-test'&&snapshot.readOnly===true&&snapshot.productionTouched===false;
const count = (rows, key) => Object.fromEntries([...rows.reduce((m,r)=>m.set(key(r),(m.get(key(r))||0)+1),new Map())].sort(([a],[b])=>a.localeCompare(b)));
const idKey = row => row.id;
const groupBy = (rows,key) => {
  const result=new Map();
  for(const row of rows){const k=key(row);if(k!==null&&k!==undefined){const list=result.get(k)||[];list.push(row);result.set(k,list);}}
  return result;
};
function unique(rows,key,label) {
  const groups=groupBy(rows,key);
  if([...groups.values()].some(list=>list.length!==1))throw new Error(`Duplicate ${label}`);
  return new Map([...groups].map(([k,list])=>[k,list[0]]));
}
function snapshotIndex(snapshot) {
  if(!snapshotIsTest(snapshot)||!Array.isArray(snapshot.clubs)||!Array.isArray(snapshot.sources)||!Array.isArray(snapshot.territories))throw new Error('Qualified TEST snapshot required');
  const clubs=unique(snapshot.clubs,idKey,'club ID');
  const territories=unique(snapshot.territories,row=>row.code,'territory code');
  const territoryIds=unique(snapshot.territories,idKey,'territory ID');
  const nap=unique(snapshot.sources,row=>row.clubId,'NAP club source');
  for(const row of clubs.values())if(!validId(row.id)||!validId(row.version)||!(row.territoryId===null||territoryIds.has(row.territoryId)))throw new Error('Invalid TEST club identity');
  for(const row of nap.values())if(!clubs.has(row.clubId)||!validId(row.sourceId)||((row.territoryId===null)!==(row.territoryCode===null))||(row.territoryId!==null&&territoryIds.get(row.territoryId)?.code!==row.territoryCode))throw new Error('Invalid NAP source');
  for(const code of expectedRegions){const row=territories.get(code);if(!row||!validId(row.id)||row.type!=='region'||(row.active!==true&&row.active!==1))throw new Error('Missing active baseline territory');}
  return {clubs,territories,nap};
}
function inRing(x,y,ring){
  let inside=false;
  for(let i=0,j=ring.length-1;i<ring.length;j=i++){
    const [ax,ay]=ring[i],[bx,by]=ring[j];
    if((ay>y)!==(by>y)&&x<(bx-ax)*(y-ay)/(by-ay)+ax)inside=!inside;
  }
  return inside;
}
function insidePolygon(x,y,polygon){return inRing(x,y,polygon[0])&&!polygon.slice(1).some(ring=>inRing(x,y,ring));}
export function geographicalRegions(longitude,latitude,geojson){
  if(!Number.isFinite(longitude)||!Number.isFinite(latitude)||Math.abs(longitude)>180||Math.abs(latitude)>90)return [];
  return geojson.features.filter(feature=>{
    const geometry=feature.geometry;
    if(!['Polygon','MultiPolygon'].includes(geometry.type))throw new Error('Unexpected region geometry');
    const polygons=geometry.type==='Polygon'?[geometry.coordinates]:geometry.coordinates;
    return polygons.some(polygon=>insidePolygon(longitude,latitude,polygon));
  }).map(feature=>feature.properties.code).sort();
}
export function federalRegion(number,departmentRegions){
  if(typeof number!=='string'||!/^\d{8}$/.test(number))return null;
  const prefix=number.startsWith('01')?number.slice(0,4):number.slice(0,2);
  const code=REGION_CODES[prefix];
  if(!code)return null;
  const department=number.slice(2,4);
  const departmentCheck=prefix==='0101'||prefix==='0102'||(['10','11','13'].includes(prefix)&&department==='01')||
    (prefix==='04'&&department==='20')||GEO_REGION_CODES[departmentRegions.get(department)]===code;
  return {prefix,code,department,departmentCheck};
}
function identityHash(club,nap){
  return sha([club.id,club.federalNumber,club.federalNumberNormalized,club.name,club.shortName,club.countryCode,club.structureStatus,nap?.sourceId??null,nap?.territoryCode??null]);
}
function operationUuid(value){const h=sha(value);return `${h.slice(0,8)}-${h.slice(8,12)}-5${h.slice(13,16)}-a${h.slice(17,20)}-${h.slice(20,32)}`;}
function publicEvidence(source,geo,prefix){
  return {publication:{sourceUrl:source.source_url,sourceDate:source.source_document_date,page:source.source_page,ordinal:source.source_ordinal},
    federalCode:prefix?.prefix??null,departmentCode:prefix?.department??null,departmentCheck:prefix?.departmentCheck??false,
    affiliationRef:PUBLIC_SOURCES.affiliations,geographyRef:PUBLIC_SOURCES.geography,
    mapRecords:geo.map(item=>({publicId:item.public_id,sourceUrl:`https://rechercheclub.ffessm.fr/clubs-de-plongee/${encodeURIComponent(item.public_id)}/json`,officialRegionCodes:item.geoCodes}))};
}
/** Local-only qualification; no network, writes, contact data or implicit source identity. */
export function buildClubTerritoryQualification({snapshot,importManifest,federalExtraction,directory,geojson,departments,nativeClubs=[],sourceHashes={}}){
  const {clubs,territories,nap}=snapshotIndex(snapshot);
  if(importManifest?.target!=='TEST_REHEARSAL_ONLY'||!Array.isArray(federalExtraction?.records)||!Array.isArray(directory?.zones)||!Array.isArray(geojson?.features)||!Array.isArray(departments))throw new Error('Qualified local source files required');
  const official=unique(federalExtraction.records.filter(item=>item.category_source==='club'),row=>normalized(row.number_raw),'electoral association');
  const imported=unique(importManifest.federal_rows.filter(row=>row.action==='new'||row.action==='link'),row=>row.federal_number_key,'imported federation ID');
  const nativeById=unique(nativeClubs,row=>row.nativeId,'native fixture ID');
  const dep=new Map(departments.map(row=>[row.code,row.codeRegion]));
  const currentMap=groupBy(directory.zones.flatMap(zone=>zone.records),row=>mapNumber(row.number_raw));
  const rows=[];
  for(const club of clubs.values()){
    const source=nap.get(club.id);
    const base={clubId:club.id,expectedVersion:club.version,expectedTerritoryId:club.territoryId,identityHash:identityHash(club,source)};
    function record(level,reason,code=null,evidence=null){
      const target=territories.get(code);
      rows.push({...base,level,reason,territoryCode:code,territoryId:target?.id??null,evidence,
        operationId:operationUuid(['club-territory-qualification/v1',club.id,base.identityHash,club.version,code,level])});
    }
    if(club.territoryId!==null){record('already_central','central_territory_exists',snapshot.territories.find(row=>row.id===club.territoryId).code);continue;}
    if(source?.territoryCode){record('legacy_confirmed','verified_NAP_native_reference',source.territoryCode,{nativeClubId:source.sourceId,namespace:'NAP_NATIVE'});continue;}
    if(club.countryCode!==null&&club.countryCode!=='FR'){record('foreign','foreign_country_no_french_route');continue;}
    const raw=club.federalNumberNormalized;
    if(!raw){
      const legacy=nativeById.get(source?.sourceId);
      if(legacy?.regionId==='nap-12'||legacy?.regionId==='nap-14')record('new_region_review','legacy_NAP_extra_committee',legacy.regionId==='nap-12'?'FFESSM-NC':'FFESSM-PF',{nativeClubId:source.sourceId,legacyPortalExtraCode:legacy.regionId});
      else if(legacy?.regionId==='nap-21')record('review','legacy_department_requires_validation','FFESSM-R13',{nativeClubId:source.sourceId,legacyPortalExtraCode:'nap-21',evidenceRef:PUBLIC_SOURCES.codep62});
      else record('unresolved','no_confirmed_federal_number');
      continue;
    }
    const actual=official.get(raw), saved=imported.get(raw);
    if(!actual||!saved||actual.number_raw!==club.federalNumber||saved.federal_number_raw!==club.federalNumber||saved.official_name!==club.name||actual.structure_name!==club.name){record('review','federal_identity_not_fully_corroborated');continue;}
    const matches=currentMap.get(raw)||[];
    const ids=groupBy(matches,item=>item.public_id);
    // Duplicate observations of one map record are allowed only if coordinates agree.
    if(ids.size>1||[...ids.values()].some(group=>group.some(item=>item.latitude!==group[0].latitude||item.longitude!==group[0].longitude))){record('review','ambiguous_annuaire_identity');continue;}
    const geo=[...ids.values()].map(group=>({...group[0],geoCodes:geographicalRegions(group[0].longitude,group[0].latitude,geojson)}));
    const prefix=federalRegion(raw,dep), evidence=publicEvidence(actual,geo,prefix);
    if(!/^\d{8}$/.test(raw)){
      record('review',raw.endsWith('F')?'section_or_special_federal_number':'special_federal_number',null,evidence);continue;
    }
    if(!prefix){record('review','no_published_region_for_federal_code',null,evidence);continue;}
    if(!prefix.departmentCheck){record('review','department_code_not_corroborated',prefix.code,evidence);continue;}
    const codes=[...new Set(geo.flatMap(entry=>entry.geoCodes))];
    const geographicallyConfirmed=codes.length>0&&codes.every(code=>GEO_REGION_CODES[code]===prefix.code);
    if(codes.length&&!geographicallyConfirmed){record('review','federal_and_annuaire_geography_disagree',prefix.code,evidence);continue;}
    if(newRegionCodes.has(prefix.code)){
      record('new_region_review',geographicallyConfirmed?'new_federation_region_geo_corroborated':'new_federation_region_identifier_only',prefix.code,evidence);continue;
    }
    if(club.structureStatus==='archived'){record('review','archived_club_requires_review',prefix.code,evidence);continue;}
    record(geographicallyConfirmed?'confirmed':'identifier_supported',geographicallyConfirmed?'federal_number_and_public_geography_concordant':'federal_number_department_verified_map_missing',prefix.code,evidence);
  }
  const summary={total:rows.length,levels:count(rows,row=>row.level),reasons:count(rows,row=>row.reason),baselineRegions:count(rows.filter(row=>row.level==='legacy_confirmed'),row=>row.territoryCode),confirmedRegions:count(rows.filter(row=>row.level==='confirmed'),row=>row.territoryCode),identifierRegions:count(rows.filter(row=>row.level==='identifier_supported'),row=>row.territoryCode),newRegions:count(rows.filter(row=>row.level==='new_region_review'),row=>row.territoryCode)};
  return {schema:'club-territories-qualification/v1',environment:'TEST',status:'proposal-only',snapshotAt:snapshot.checkedAtUtc,sourceHashes,territories:snapshot.territories.filter(row=>expectedRegions.has(row.code)),summary,rows};
}
/** Produce strict additions only for reviewed levels, comparing fresh TEST data with the frozen qualification. */
export function planClubTerritoryImport(qualification,snapshot,{approvedLevels=['confirmed']}={}){
  if(qualification?.schema!=='club-territories-qualification/v1'||qualification.environment!=='TEST'||qualification.status!=='proposal-only'||!Array.isArray(qualification.rows)||!Array.isArray(qualification.territories))throw new Error('Invalid qualification');
  if(!Array.isArray(approvedLevels)||!approvedLevels.length||approvedLevels.some(level=>!['confirmed','identifier_supported'].includes(level))||new Set(approvedLevels).size!==approvedLevels.length)throw new Error('Invalid approved evidence levels');
  const {clubs,territories,nap}=snapshotIndex(snapshot);
  const original=unique(qualification.rows,row=>row.clubId,'qualification club');
  const plannedCatalogue=unique(qualification.territories,row=>row.code,'qualification territory');
  const additions=[],alreadyPresent=[],conflicts=[];
  for(const code of expectedRegions){const planned=plannedCatalogue.get(code),current=territories.get(code);if(!planned||!current||sha(planned)!==sha(current))conflicts.push({code,reason:'territory_catalogue_drift'});}
  for(const row of original.values()){
    if(!approvedLevels.includes(row.level))continue;
    const club=clubs.get(row.clubId),target=territories.get(row.territoryCode);
    if(!validId(row.expectedVersion)||row.expectedTerritoryId!==null||!target||!expectedRegions.has(target.code)||target.id!==row.territoryId||row.operationId!==operationUuid(['club-territory-qualification/v1',row.clubId,row.identityHash,row.expectedVersion,row.territoryCode,row.level]))throw new Error('Invalid candidate');
    const proof=row.evidence,geoCodes=proof?.mapRecords?.flatMap(item=>item.officialRegionCodes);
    const validProof=proof?.departmentCheck===true&&REGION_CODES[proof.federalCode]===row.territoryCode&&proof.publication?.sourceUrl&&Array.isArray(geoCodes)&&(row.level==='confirmed'?geoCodes.length>0&&geoCodes.every(code=>GEO_REGION_CODES[code]===row.territoryCode):geoCodes.length===0);
    if(!validProof)throw new Error('Invalid candidate evidence');
    if(!club||identityHash(club,nap.get(row.clubId))!==row.identityHash){conflicts.push({clubId:row.clubId,reason:'identity_drift'});continue;}
    if(club.territoryId===target.id){alreadyPresent.push(row.clubId);continue;}
    if(club.territoryId!==null||club.version!==row.expectedVersion){conflicts.push({clubId:row.clubId,reason:'version_or_territory_drift'});continue;}
    additions.push({clubId:row.clubId,expectedVersion:row.expectedVersion,expectedTerritoryId:null,territoryId:target.id,territoryCode:target.code,evidenceLevel:row.level,operationId:row.operationId,sourceRef:`club-territory-qualification:${row.operationId}`,evidenceHash:sha(row.evidence??null)});
  }
  const qualificationDigest=sha(qualification);
  if(conflicts.length)return {status:'blocked',qualificationDigest,additions:[],alreadyPresent,conflicts};
  return {status:'ready',qualificationDigest,additions,alreadyPresent,conflicts};
}
