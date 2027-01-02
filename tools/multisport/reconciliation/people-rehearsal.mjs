import { createHash } from 'node:crypto';
import { createRequire } from 'node:module';
import { CentralId, CivilDate, FederalLicenseNumber, PersonIdentity } from '@livepalmes/contracts';
import { identityKeys, currentPeopleSeason } from '../apps/server/people.mjs';
const extension=createRequire(import.meta.url)('../../ffessm-license-control-extension/core.js');

// Local rehearsal only. No client, database, file, network or writer is opened here.
const sha=value=>createHash('sha256').update(JSON.stringify(value)).digest('hex');
const nativeEntities=new Set(['nageurs','officiels']);
const id=value=>CentralId.parse(value);
const clean=value=>typeof value==='string'?value.trim():'';
const supplied=value=>value!==null&&value!==undefined&&String(value).trim()!=='';
const order=(a,b)=>a<b?-1:a>b?1:0;
const normalizedLicense=value=>FederalLicenseNumber.safeParse(value??'');
const civil=value=>CivilDate.safeParse(value??'');
const nativeKey=(entity,value)=>`NAP/${entity}/${id(value)}`;
function makeIdentity(firstName,lastName,birthDate,sex,nationality){
  const date=civil(birthDate);
  const identity={firstName:clean(firstName),lastName:clean(lastName),birthDate:date.success?date.data:null,sex:['F','M'].includes(sex)?sex:null,nationality:nationality??null};
  const complete=PersonIdentity.safeParse(identity).success;
  let keys=null;
  try { keys=identityKeys(identity); } catch { /* Missing or unusable names require review. */ }
  return {identity,complete,namesKey:keys?.namesMatch??null,identityKey:date.success?keys?.match??null:null};
}
function nativeRow(row){
  if(!nativeEntities.has(row.entity))throw new Error('Unsupported native entity');
  const key=nativeKey(row.entity,row.id),license=normalizedLicense(row.number);
  const witnessHash=sha([key,row.prenom,row.nom,row.date,row.sexe,row.number,row.club,row.actif,row.sourceVersion]);
  return {key,witnessHash,entity:row.entity,native:true,active:row.actif===1||row.actif===true||row.actif==='1',license:license.success?license.data:null,invalidLicense:supplied(row.number)&&!license.success,...makeIdentity(row.prenom,row.nom,row.date,row.sexe,null)};
}
function centralRow(row){
  const key=`MS/people/${id(row.id)}`,license=normalizedLicense(row.licenseNumber);
  const sources=(row.sources??[]).map(source=>nativeKey(source.entity,source.id));
  const witnessHash=sha([key,row.firstName,row.lastName,row.birthDate,row.sex,row.nationality,row.licenseNumber,row.identityVersion,row.licenseVersion,[...sources].sort()]);
  return {key,witnessHash,personId:id(row.id),native:false,sources,license:license.success?license.data:null,invalidLicense:supplied(row.licenseNumber)&&!license.success,...makeIdentity(row.firstName,row.lastName,row.birthDate,row.sex,row.nationality)};
}
function indexRows(rows){
  const map=new Map();
  for(const row of rows){if(map.has(row.key))throw new Error('Duplicated exact source reference');map.set(row.key,row);}
  return map;
}
function identityConcordance(group){
  if(group.some(row=>!row.complete))return false;
  // Use exactly the name normalization shared by creation. Direction is retained here; the sorted lookup key alone would accept reversed names.
  const normalized=row=>{const values=identityKeys(row.identity);return JSON.stringify([values.first,values.last,row.identity.birthDate,row.identity.sex]);};
  return new Set(group.map(normalized)).size===1;
}
function reservations(group){
  const keys=new Set();
  for(const row of group){
    if(row.license)keys.add(`license:${sha(row.license)}`);
    if(row.namesKey)keys.add(`names:${row.namesKey}`);
    if(row.identityKey)keys.add(`identity:${row.identityKey}`);
  }
  return [...keys].sort();
}
function grouped(rows){
  const parent=new Map(rows.map(row=>[row.key,row.key]));
  function root(key){let current=key;while(parent.get(current)!==current)current=parent.get(current);while(parent.get(key)!==key){const previous=parent.get(key);parent.set(key,current);key=previous;}return current;}
  function union(a,b){const x=root(a),y=root(b);if(x!==y)parent.set(x<y?y:x,x<y?x:y);}
  const licenses=new Map(),identities=new Map(),names=new Map();
  function index(map,key,row){if(key===null)return;const list=map.get(key)??[];list.push(row);map.set(key,list);}
  for(const row of rows){index(licenses,row.license,row);index(identities,row.identityKey,row);index(names,row.namesKey,row);}
  for(const map of [licenses,identities])for(const list of map.values())for(const row of list.slice(1))union(list[0].key,row.key);
  // Missing date or licence makes a same-name witness plausible, even when the remaining dates differ.
  for(const list of names.values())if(list.some(row=>!row.license||!row.identityKey))for(const row of list.slice(1))union(list[0].key,row.key);
  const knownSources=new Map();
  for(const row of rows.filter(row=>!row.native))for(const source of row.sources){
    if(knownSources.has(source))union(row.key,knownSources.get(source));else knownSources.set(source,row.key);
    if(parent.has(source))union(row.key,source);
  }
  const groups=new Map();
  for(const row of rows){const key=root(row.key),group=groups.get(key)??[];group.push(row);groups.set(key,group);}
  return [...groups.values()];
}
function propose(group){
  const native=group.filter(row=>row.native),central=group.filter(row=>!row.native);
  if(!native.length)return null;
  const sourceRefs=native.map(row=>row.key).sort(),centralRefs=central.map(row=>row.personId).sort();
  const witnessHash=sha(group.map(row=>[row.key,row.witnessHash]).sort((a,b)=>order(a[0],b[0])));
  const result={groupId:sha(sourceRefs),witnessHash,sourceRefs,centralRefs,action:'review',reason:'ambiguous',reservationKeys:[]};
  const consistent=identityConcordance(group),license=group[0].license;
  if(group.some(row=>row.invalidLicense))result.reason='invalid-license';
  else if(central.length>1)result.reason='multiple-central-people';
  else if(group.length>1&&(!license||group.some(row=>row.license!==license)))result.reason='missing-or-conflicting-license';
  else if(group.length>1&&!consistent)result.reason='identity-disagreement';
  else if(new Set(native.map(row=>row.entity)).size!==native.length)result.reason='duplicate-native-entity';
  else if(group.length===1&&!license){
    result.reason=group[0].active?'active-without-license':'historical-without-license';
    result.action=group[0].namesKey?'preserve-incomplete':'isolate-unidentifiable';
  }else if(group.length===1&&!consistent)result.reason='incomplete-licensed-identity';
  else if(central.length===1){result.action='link-existing';result.reason='concordant-license-identity';}
  else {result.action='propose-person';result.reason='concordant-license-identity';}
  if(['review','preserve-incomplete','isolate-unidentifiable'].includes(result.action))result.reservationKeys=reservations(group);
  return result;
}
function resolveRedirect(start,redirectMap,sourceMap){
  const visited=new Set();let current=start;
  while(redirectMap.has(current)){
    if(visited.has(current))return {status:'review',reason:'redirect-cycle'};
    if(sourceMap.has(current))return {status:'review',reason:'redirect-source-still-present'};
    visited.add(current);current=redirectMap.get(current);
  }
  const proposed=sourceMap.get(current);
  if(!proposed)return {status:'review',reason:'redirect-target-missing'};
  if(!['link-existing','propose-person'].includes(proposed.action))return {status:'review',reason:'redirect-target-in-review',targetGroup:proposed.groupId};
  return {status:'link-proposed',targetGroup:proposed.groupId};
}
export function simulatePeopleReconciliation({native=[],central=[],redirects=[],history=[]}){
  const nativeRows=native.map(nativeRow),centralRows=central.map(centralRow);
  indexRows([...nativeRows,...centralRows]);
  const cases=grouped([...nativeRows,...centralRows]).map(propose).filter(Boolean).sort((a,b)=>order(a.sourceRefs[0],b.sourceRefs[0]));
  const sourceMap=new Map(cases.flatMap(item=>item.sourceRefs.map(source=>[source,item]))),redirectMap=new Map();
  for(const redirect of redirects){
    const source=nativeKey('nageurs',redirect.sourceId),target=nativeKey('nageurs',redirect.targetId);
    if(redirectMap.has(source))throw new Error('Duplicated exact redirect reference');
    redirectMap.set(source,target);
  }
  const centralSourceOwners=new Map();
  for(const row of centralRows)for(const source of row.sources){const owners=centralSourceOwners.get(source)??[];owners.push(row.personId);centralSourceOwners.set(source,owners);}
  const groupsById=new Map(cases.map(item=>[item.groupId,item]));
  const resolveSource=source=>{
    const result=resolveRedirect(source,redirectMap,sourceMap),owners=centralSourceOwners.get(source)??[];
    const target=result.targetGroup?groupsById.get(result.targetGroup):null;
    if(owners.length>1||(owners.length===1&&target&&!target.centralRefs.includes(owners[0])))return {status:'review',reason:'redirect-central-conflict',...(target?{targetGroup:target.groupId}:{})};
    return result;
  };
  const aliases=[...redirectMap.keys()].sort().map(source=>({source,directTarget:redirectMap.get(source),...resolveSource(source)}));
  const referenceAnomalies=[...centralSourceOwners.entries()].filter(([source,owners])=>owners.length>1||(!sourceMap.has(source)&&!redirectMap.has(source))).map(([source,owners])=>({source,centralRefs:[...owners].sort(),reason:owners.length>1?'multiple-central-owners':'central-source-missing'})).sort((a,b)=>order(a.source,b.source));
  const historyIds=new Set();
  const historyLinks=history.map(item=>{
    if(typeof item.version!=='string'||!item.version||typeof item.sourceId!=='string'||!item.sourceId)throw new Error('Historical source reference incomplete');
    const source=JSON.stringify(['NAP','history_people',item.version,item.sourceId]);
    if(historyIds.has(source))throw new Error('Duplicated exact historical reference');historyIds.add(source);
    const aliasKeys=[];
    for(const alias of item.nameAliases??[]){
      try{const values=identityKeys({firstName:alias,lastName:'historical',birthDate:''});aliasKeys.push('historical-alias:'+sha(values.first));}catch{/* Unusable historical names remain independently conserved. */}
    }
    const reservationKeys=[...new Set(aliasKeys)].sort();
    const witnessHash=sha([source,item.napId,[...(item.nameAliases??[])].sort(),item.birthYear,item.sourceVersion]);
    if(item.napId===null)return {source,witnessHash,status:'retain-historical',reason:'no-confirmed-native-link',reservationKeys};
    const resolved=resolveSource(nativeKey('nageurs',item.napId));
    return {source,witnessHash,...resolved,...(resolved.status==='review'?{reservationKeys}:{})};
  }).sort((a,b)=>order(a.source,b.source));
  const counts={native:nativeRows.length,classifiedNative:sourceMap.size,redirects:aliases.length,history:historyLinks.length,reviewCases:cases.filter(item=>item.action==='review').length,reviewAliases:aliases.filter(item=>item.status==='review').length,reviewHistoryLinks:historyLinks.filter(item=>item.status==='review').length,referenceAnomalies:referenceAnomalies.length};
  const snapshotHash=sha([...nativeRows,...centralRows].map(row=>[row.key,row.witnessHash]).sort((a,b)=>order(a[0],b[0])));
  return {cases,aliases,historyLinks,referenceAnomalies,counts,snapshotHash,planHash:sha([snapshotHash,cases,aliases,historyLinks,referenceAnomalies,counts])};
}

// These are evidence requirements for a qualified server-side gate, not booleans accepted from a browser or a successful rehearsal.
export function assessIdentityCoverage(proof={}){
  const required=['sourceManifestVerified','allReferencesClassified','approvedReplayVerified','reviewReservationsInstalled','reviewQueriesFailClosed','activeExposureProtected','redirectResolutionProtected','nativeDeltaReconciled','sharedWriterFence','legacyContinuityVerified','authorityQualified'];
  const missing=required.filter(key=>proof[key]!==true);
  if(proof.environment!=='TEST')missing.push('qualifiedTestEnvironment');
  if(!/^[a-f0-9]{64}$/.test(proof.planHash??'')||proof.planHash!==proof.approvedPlanHash)missing.push('approvedPlanHash');
  const actual=proof.actualCounts,expected=proof.expectedCounts;
  if(!actual||!expected||!['native','redirects','history'].every(key=>Number.isSafeInteger(expected[key])&&expected[key]>=0&&actual[key]===expected[key])||actual.classifiedNative!==actual.native)missing.push('sourceCountReconciliation');
  return {identityCoverage:missing.length===0,missing};
}

function operationUuid(value){
  const bytes=createHash('sha256').update(JSON.stringify(value)).digest().subarray(0,16);
  bytes[6]=(bytes[6]&0x0f)|0x80;bytes[8]=(bytes[8]&0x3f)|0x80;
  const hex=bytes.toString('hex');return `${hex.slice(0,8)}-${hex.slice(8,12)}-${hex.slice(12,16)}-${hex.slice(16,20)}-${hex.slice(20)}`;
}
const commonReview=reason=>({action:'review',reason});
// A normalized fixture for the existing CSV. The eventual parser must verify its batch manifest, source reference, source fingerprint and current person versions server-side.
export function planExtensionReply({exported,returned,current,periodToday}){
  if(!civil(periodToday).success||!/^\d{4}-\d{4}$/.test(exported.season??''))return commonReview('invalid-period');
  const start=Number(exported.season.slice(0,4)),end=Number(exported.season.slice(5));
  if(end!==start+1||exported.expectedRequiredDate!==`${end}-12-31`)return commonReview('invalid-period');
  if(periodToday<`${start}-09-01`||periodToday>`${end}-08-31`)return commonReview('season-bilan-only');
  if(returned.batchId!==exported.batchId||returned.season!==exported.season||returned.sourceKey!==exported.sourceKey||current.personId!==exported.personId||current.sourceFingerprint!==exported.sourceFingerprint)return commonReview('source-or-batch-changed');
  if(current.identityVersion!==exported.identityVersion||current.licenseVersion!==exported.licenseVersion)return commonReview('versions-changed');
  if(!/^[a-f0-9]{64}$/.test(exported.exportEchoFingerprint??'')||returned.exportEchoFingerprint!==exported.exportEchoFingerprint)return commonReview('returned-export-fields-changed');
  if(extension.isoDate(returned.requiredDate)!==exported.expectedRequiredDate)return commonReview('required-date-changed');
  const expected=normalizedLicense(exported.licenseNumber),echoed=normalizedLicense(returned.exportedLicenseNumber),actual=normalizedLicense(returned.federalLicenseNumber),stored=normalizedLicense(current.licenseNumber),validity=civil(extension.isoDate(returned.validityEndDate));
  if(!expected.success||!echoed.success||!stored.success||expected.data!==echoed.data||expected.data!==stored.data)return commonReview('license-not-established');
  if(typeof returned.checkedAt!=='string'||!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{3})?Z$/.test(returned.checkedAt)||!Number.isFinite(Date.parse(returned.checkedAt)))return commonReview('invalid-observation-time');
  if(currentPeopleSeason(new Date(returned.checkedAt)).startYear!==start)return commonReview('observation-outside-season');
  const operationId=operationUuid(['extension',exported.batchId,exported.sourceKey]);
  const output={action:'current-check-proposal',operationId,personId:exported.personId,checkedAt:new Date(returned.checkedAt).toISOString(),expectedIdentityVersion:exported.identityVersion,expectedLicenseVersion:exported.licenseVersion,verificationStatus:'inconclusive',identityConcordance:'unknown',validatedNumber:null,validityEndDate:null,napDecision:'review'};
  const firstName=extension.normalizeText(exported.firstName),lastName=extension.normalizeText(exported.lastName),federalName=extension.normalizeText(returned.federalIdentity);
  const exactName=Boolean(firstName&&lastName&&[`${firstName} ${lastName}`,`${lastName} ${firstName}`].includes(federalName));
  const expectedBirth=extension.isoDate(exported.birthDate),federalBirth=extension.isoDate(returned.federalBirthDate);
  const exactIdentity=returned.nameMatches===true&&returned.birthDateMatches===true&&exactName&&Boolean(expectedBirth&&expectedBirth===federalBirth);
  const exactLicense=returned.licenseMatches===true&&actual.success&&actual.data===expected.data;
  if(['validable','licence_expiree'].includes(returned.status)){
    if(!exactIdentity||!exactLicense||!validity.success)return commonReview('proof-incomplete');
    const enough=validity.data>=exported.expectedRequiredDate;
    if((returned.status==='validable')!==enough)return commonReview('nap-threshold-inconsistent');
    Object.assign(output,{identityConcordance:'matched',validatedNumber:actual.data,validityEndDate:validity.data,verificationStatus:validity.data<periodToday?'expired':'verified',napDecision:enough?'propose-validation':'insufficient-for-nap'});
  }else if(returned.status==='anomalie_licence'){
    if(!exactIdentity||returned.licenseMatches!==false||!actual.success||actual.data===expected.data)return commonReview('conflicting-license-proof');
    Object.assign(output,{identityConcordance:'matched',validatedNumber:actual.data,verificationStatus:'mismatch'});
  }else if(returned.status==='anomalie_identite')output.verificationStatus='mismatch';
  else if(returned.status==='ambigu')output.verificationStatus='ambiguous';
  else if(returned.status==='introuvable'&&returned.searchComplete===true)output.verificationStatus='not_found';
  return output;
}
