import assert from 'node:assert/strict';
import test from 'node:test';
import { simulatePeopleReconciliation, assessIdentityCoverage, planExtensionReply } from '../reconciliation/people-rehearsal.mjs';

const native=(entity,id,prenom,nom,date,sexe,number,actif=0)=>({entity,id,prenom,nom,date,sexe,number,actif});
const central=(id,firstName,lastName,birthDate,sex,licenseNumber,sources=[])=>({id,firstName,lastName,birthDate,sex,licenseNumber,sources});
const source=(entity,id)=>({entity,id});
const key=(entity,id)=>`NAP/${entity}/${id}`;
const inputs={native:[
  native('nageurs','1','Élodie','Fictive-Dupont','2001-02-01','F','X-99-101',1),
  native('officiels','1','Elodie','Fictive Dupont','2001-02-01','F',' x - 99 - 101 '),
  native('nageurs','2','Cécile','Fictive','2002-02-01','F','X-99-102'),
  native('officiels','2','Camille','Fictive','2002-02-01','F','X-99-102'),
  native('nageurs','3','Alex','Homonyme','2000-01-01','M','X-99-103'),
  native('officiels','3','Alex','Homonyme','2000-01-01','M','X-99-104'),
  native('nageurs','4','Pierre','Historique','0000-00-00','M',null,1),
  native('officiels','4','Pierre','Historique','1980-03-01','M','X-99-105'),
  native('nageurs','5','Sans','Numéro','1970-01-01','F',null,1),
  native('officiels','5','','',null,null,null),
  native('nageurs','6','Sarah','Autre','2000-01-01','F','X-99-106'),
  native('nageurs','7','Sarah','Autre','2000-01-01','F','X-99-106'),
  native('nageurs','8','Clara','Reconnue','1999-02-01','F','X-99-108'),
  native('nageurs','9','Marie','Inversée','2003-01-01','F','X-99-109'),
  native('officiels','9','Inversée','Marie','2003-01-01','F','X-99-109'),
  native('nageurs','10','Lou','Rare','2004-01-01','F','X-99-110'),
  native('officiels','10','Lou','Rare','1989-01-01','F','X-99-111'),
  native('officiels','11','Numéro','Incorrect','2000-01-01','M','INVALID'),
],central:[central('91','Clara','Reconnue','1999-02-01','F','X-99-108',[source('nageurs','8')]),central('92','Autre','Alias','1982-03-01','M','X-99-112',[source('nageurs','102')]),central('93','Sans','Source','1982-03-01','M','X-99-113',[source('officiels','99')])],redirects:[{sourceId:'100',targetId:'1'},{sourceId:'101',targetId:'100'},{sourceId:'102',targetId:'1'},{sourceId:'103',targetId:'2'},{sourceId:'104',targetId:'105'},{sourceId:'105',targetId:'104'},{sourceId:'106',targetId:'999'}],history:[{version:'fixture-v1',sourceId:'a',napId:'101'},{version:'fixture-v1',sourceId:'b',napId:null,nameAliases:['Nom Ancien']},{version:'fixture-v1',sourceId:'c',napId:'102',nameAliases:['Autre Alias']}]};

test('Native swimmer/official pairing stays conservative and accounts for every exact reference',()=>{
  const plan=simulatePeopleReconciliation(inputs),find=(entity,id)=>plan.cases.find(item=>item.sourceRefs.includes(key(entity,id)));
  assert.equal(plan.counts.native,inputs.native.length);assert.equal(plan.counts.classifiedNative,inputs.native.length);
  const pair=find('nageurs','1');assert.equal(pair.action,'propose-person');assert.deepEqual(pair.sourceRefs,[key('nageurs','1'),key('officiels','1')]);
  assert.equal(find('nageurs','2').reason,'identity-disagreement');assert.equal(find('nageurs','3').reason,'missing-or-conflicting-license');
  assert.equal(find('nageurs','4').action,'review');assert.equal(find('nageurs','5').reason,'active-without-license');
  assert.equal(find('officiels','5').action,'isolate-unidentifiable');assert.equal(find('nageurs','6').reason,'duplicate-native-entity');
  assert.equal(find('nageurs','8').action,'link-existing');assert.deepEqual(find('nageurs','8').centralRefs,['91']);
  assert.equal(find('nageurs','9').reason,'identity-disagreement');assert.equal(find('nageurs','10').action,'propose-person');assert.equal(find('officiels','10').action,'propose-person');assert.equal(find('officiels','11').reason,'invalid-license');
  assert(find('nageurs','2').reservationKeys.some(value=>value.startsWith('license:')));assert(find('nageurs','4').reservationKeys.some(value=>value.startsWith('names:')));
  assert(!JSON.stringify(plan).includes('Fictive-Dupont'));assert(!JSON.stringify(plan).includes('X-99-102'));
  assert.deepEqual(simulatePeopleReconciliation({native:[...inputs.native].reverse(),central:[...inputs.central].reverse(),redirects:[...inputs.redirects].reverse(),history:[...inputs.history].reverse()}),plan);
  const changed=simulatePeopleReconciliation({...inputs,native:inputs.native.map(row=>row.entity==='nageurs'&&row.id==='10'?{...row,prenom:'LOU'}:row)});
  assert.notEqual(changed.planHash,plan.planHash);
  const redirectChanged=simulatePeopleReconciliation({...inputs,redirects:inputs.redirects.map(row=>row.sourceId==='101'?{...row,targetId:'1'}:row)});assert.notEqual(redirectChanged.planHash,plan.planHash);
  assert.throws(()=>simulatePeopleReconciliation({...inputs,native:[...inputs.native,inputs.native[0]]}),/Duplicated exact source/);
});
test('Redirect chains, aliases and dangling central links remain explicit; history is never guessed',()=>{
  const plan=simulatePeopleReconciliation(inputs),link=id=>plan.aliases.find(item=>item.source===key('nageurs',id));
  assert.equal(link('100').status,'link-proposed');assert.equal(link('101').targetGroup,link('100').targetGroup);
  assert.equal(link('102').reason,'redirect-central-conflict');assert.equal(link('103').reason,'redirect-target-in-review');
  assert.equal(link('104').reason,'redirect-cycle');assert.equal(link('105').reason,'redirect-cycle');assert.equal(link('106').reason,'redirect-target-missing');
  assert.deepEqual(plan.referenceAnomalies,[{source:key('officiels','99'),centralRefs:['93'],reason:'central-source-missing'}]);
  const retained=plan.historyLinks.find(item=>item.reason==='no-confirmed-native-link');assert.equal(retained.status,'retain-historical');assert.equal(retained.reservationKeys.length,1);
  assert.equal(plan.historyLinks.find(item=>item.reason==='redirect-central-conflict').status,'review');
});
test('PSP opening requires matched inventory, reservations, shared writer fence and an approved exact proposal',()=>{
  const plan=simulatePeopleReconciliation(inputs);
  const evidence={environment:'TEST',planHash:plan.planHash,approvedPlanHash:plan.planHash,expectedCounts:{native:inputs.native.length,redirects:inputs.redirects.length,history:inputs.history.length},actualCounts:plan.counts,sourceManifestVerified:true,allReferencesClassified:true,approvedReplayVerified:true,reviewReservationsInstalled:true,reviewQueriesFailClosed:true,activeExposureProtected:true,redirectResolutionProtected:true,nativeDeltaReconciled:true,sharedWriterFence:true,legacyContinuityVerified:true,authorityQualified:true};
  assert.deepEqual(assessIdentityCoverage(evidence),{identityCoverage:true,missing:[]});
  for(const key of ['reviewReservationsInstalled','reviewQueriesFailClosed','sharedWriterFence','nativeDeltaReconciled','activeExposureProtected','redirectResolutionProtected','legacyContinuityVerified','authorityQualified'])assert.equal(assessIdentityCoverage({...evidence,[key]:false}).identityCoverage,false);
  assert(assessIdentityCoverage({...evidence,actualCounts:{...plan.counts,classifiedNative:plan.counts.native-1}}).missing.includes('sourceCountReconciliation'));
  assert(assessIdentityCoverage({...evidence,approvedPlanHash:'a'.repeat(64)}).missing.includes('approvedPlanHash'));
  assert(assessIdentityCoverage({...evidence,environment:'PROD'}).missing.includes('qualifiedTestEnvironment'));
});

const exported={batchId:'fixture-batch',season:'2026-2027',sourceKey:'NAP/nageurs/1',personId:'9007199254740993',sourceFingerprint:'fingerprint-fixture',exportEchoFingerprint:'e'.repeat(64),identityVersion:'2',licenseVersion:'1',licenseNumber:'X-99-101',firstName:'Élodie',lastName:'Fictive-Dupont',birthDate:'2001-02-01',expectedRequiredDate:'2027-12-31'};
const current={personId:exported.personId,sourceFingerprint:exported.sourceFingerprint,identityVersion:'2',licenseVersion:'1',licenseNumber:'X-99-101'};
const returned={batchId:exported.batchId,season:exported.season,sourceKey:exported.sourceKey,exportEchoFingerprint:exported.exportEchoFingerprint,requiredDate:'2027-12-31',exportedLicenseNumber:'X-99-101',federalLicenseNumber:'X-99-101',federalIdentity:'Fictive Dupont Elodie',federalBirthDate:'01/02/2001',checkedAt:'2027-01-02T09:00:00.000Z',status:'validable',validityEndDate:'2027-12-31',nameMatches:true,birthDateMatches:true,licenseMatches:true,searchComplete:true};
const reply=(patch={},identity=current,today='2027-01-02')=>planExtensionReply({exported,returned:{...returned,...patch},current:identity,periodToday:today});

test('Existing extension is one factual check; NAP insufficiency is separate from federal expiry at the current date',()=>{
  const valid=reply();assert.equal(valid.verificationStatus,'verified');assert.equal(valid.napDecision,'propose-validation');
  const insufficient=reply({status:'licence_expiree',validityEndDate:'2027-06-30'});assert.equal(insufficient.verificationStatus,'verified');assert.equal(insufficient.napDecision,'insufficient-for-nap');
  const expired=reply({status:'licence_expiree',validityEndDate:'2026-12-31'});assert.equal(expired.verificationStatus,'expired');assert.equal(expired.napDecision,'insufficient-for-nap');
  assert.equal(reply({status:'licence_expiree',validityEndDate:null}).action,'review');
  assert.equal(reply({validityEndDate:'30/06/2027'}).reason,'nap-threshold-inconsistent');
  assert.equal(reply({federalIdentity:'Fictive Dupont Anne-Elodie'}).reason,'proof-incomplete');
  assert.equal(reply({federalBirthDate:'02/02/2001'}).reason,'proof-incomplete');
  assert.equal(valid.operationId,reply().operationId);assert.equal(valid.operationId,insufficient.operationId);assert.match(valid.operationId,/^[a-f0-9]{8}-[a-f0-9]{4}-8[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/);
});
test('Extension mismatches, ambiguities, missing proof and historical-season results fail closed',()=>{
  const mismatch=reply({status:'anomalie_licence',federalLicenseNumber:'X-99-999',licenseMatches:false});assert.equal(mismatch.verificationStatus,'mismatch');assert.equal(mismatch.validityEndDate,null);
  assert.equal(reply({status:'anomalie_identite'}).verificationStatus,'mismatch');assert.equal(reply({status:'ambigu'}).verificationStatus,'ambiguous');
  assert.equal(reply({status:'introuvable'}).verificationStatus,'not_found');assert.equal(reply({status:'introuvable',searchComplete:false}).verificationStatus,'inconclusive');
  assert.equal(reply({exportEchoFingerprint:'0'.repeat(64)}).reason,'returned-export-fields-changed');
  assert.equal(reply({}, {...current,identityVersion:'3'}).reason,'versions-changed');
  assert.equal(reply({}, {...current,sourceFingerprint:'other'}).reason,'source-or-batch-changed');
  assert.equal(reply({},current,'2027-09-01').reason,'season-bilan-only');
  assert.equal(planExtensionReply({exported:{...exported,licenseNumber:null,licenseVersion:null},returned,current:{...current,licenseNumber:null,licenseVersion:null},periodToday:'2027-01-02'}).reason,'license-not-established');
});
