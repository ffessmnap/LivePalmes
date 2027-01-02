import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import test from 'node:test';
import {FederalLicenseNumber,PersonCreate,FederalLicenseCheck} from '@livepalmes/contracts';
import {identityKeys,currentPeopleSeason,assessPersonCandidates,effectiveFederalStatus,createPeopleService} from '../apps/server/people.mjs';
const identity={firstName:'Élodie Anne',lastName:'Du-pont',birthDate:'2001-02-03',sex:'F',nationality:null};
const input={identity,licenseNumber:'X-12-1234567',scope:{clubId:'1',disciplineId:'2',seasonId:'3',roleCode:'swimmer'}};
const keys=identityKeys(identity);
const candidate={id:'9007199254740993',first_name:'Élodie Anne',last_name:'Du-pont',birth_date:identity.birthDate,sex_code:'F',nationality_code:null,identity_status:'identified',identity_version:'1',first_name_search:keys.first,last_name_search:keys.last,license_number_normalized:input.licenseNumber};
test('License format reuses NAP; search keys detect accents and reversal without making identity unique',()=>{
  assert.equal(FederalLicenseNumber.parse(' x-12-1234567 '),'X-12-1234567');
  assert.equal(FederalLicenseNumber.parse('x - 12 - 1'),'X-12-1');
  assert(!FederalLicenseNumber.safeParse('123456').success);
  assert(!PersonCreate.safeParse({...input,operationId:randomUUID(),allowOpen:true}).success);
  assert.equal(identityKeys({...identity,firstName:'Du pont',lastName:'Elodie Anne'}).match,keys.match);
  assert.equal(assessPersonCandidates([candidate],input).outcome,'match');
  assert.equal(assessPersonCandidates([candidate,{...candidate,id:'3'}],input).outcome,'review');
  assert.equal(assessPersonCandidates([candidate],{...input,identity:{...identity,sex:'M'}}).outcome,'review');
  assert.equal(assessPersonCandidates([candidate],{...input,licenseNumber:null}).outcome,'review');
});
test('Federated sporting season follows Paris civil time; current proof requires matching versions and number',()=>{
  assert.equal(currentPeopleSeason(new Date('2027-08-31T21:59:59Z')).startYear,2026);
  assert.equal(currentPeopleSeason(new Date('2027-08-31T22:00:00Z')).startYear,2027);
  const person={license_number_normalized:input.licenseNumber,license_version:'1',identity_version:'2',federal_validity_end_date:'2027-12-31'};
  const check={season_id:'3',expected_identity_version:'2',expected_license_version:'1',identity_concordance:'matched',validated_number:input.licenseNumber,verification_status:'verified'};
  assert.equal(effectiveFederalStatus(person,check,'3','2027-01-02'),'verified');
  assert.equal(effectiveFederalStatus(person,check,'3','2028-01-02'),'expired');
  assert.equal(effectiveFederalStatus(person,check,'4','2027-01-02'),'to_check');
  assert.equal(effectiveFederalStatus({...person,identity_version:'3'},check,'3','2027-01-02'),'to_check');
  assert.equal(effectiveFederalStatus(person,{...check,validated_number:'Z-12-1'},'3','2027-01-02'),'to_check');
  assert(!FederalLicenseCheck.safeParse({personId:'1',seasonId:'1',operationId:randomUUID(),expectedIdentityVersion:'1',expectedLicenseVersion:'1',verificationStatus:'verified',identityConcordance:'matched',source:'extension_import',checkedAt:'2027-01-02T09:00:00.000Z',validatedNumber:input.licenseNumber,validityEndDate:null,federalClubId:null,federalClubSourceRef:null,evidenceRef:'fictif'}).success);
});
test('No authority or incomplete identity coverage can trigger SQL',async()=>{
  const pool={getConnection(){throw Error('SQL called');}},actor={uid:'fixture'};
  await assert.rejects(createPeopleService(pool).lookup(input,actor),e=>e.code==='people_not_authorized');
  await assert.rejects(createPeopleService(pool,{authorize:async()=>true}).create({...input,operationId:randomUUID()},actor),e=>e.code==='people_identity_coverage_unavailable');
});
