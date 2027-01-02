import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { gunzipSync } from 'node:zlib';
import { resolve, dirname, relative, isAbsolute, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildClubTerritoryQualification, planClubTerritoryImport } from './apps/server/club-territory-import-plan.mjs';

// Explicit external directory; the result includes internal club IDs and remains outside Git.
const preparation=process.argv[2];
if(!preparation)throw new Error('Dossier local de préparation requis');
const base=resolve(preparation), sibling=name=>resolve(dirname(base),name);
const worktree=fileURLToPath(new URL('../..',import.meta.url));
const relativePreparation=relative(worktree,base);
if(!isAbsolute(relativePreparation)&&relativePreparation!=='..'&&!relativePreparation.startsWith('..'+sep))throw new Error('Dossier local hors dépôt requis');
const files={
 snapshot:resolve(base,'test-identity-snapshot.json'),
 importManifest:sibling('rapprochement-clubs-2026/import-test-manifest.json'),
 federalExtraction:sibling('source-clubs-ffessm-2026/structures-ffessm-ag-2026.json'),
 directory:resolve(base,'annuaire-territoire.json'),
 geojson:resolve(base,'regions-100m-2026.geojson.gz'),
 departments:resolve(base,'departements-officiels.json'),
 nativeClubs:sibling('rapprochement-clubs-2026/clubs-nap-test.json'),
 affiliationPdf:resolve(base,'affiliations-2026.pdf'),
};
const hashes={}, inputs={};
for(const [key,file] of Object.entries(files)){
 const raw=readFileSync(file);
 hashes[key]=createHash('sha256').update(raw).digest('hex');
 if(key==='affiliationPdf')continue;
 const content=key==='geojson'?gunzipSync(raw):raw;
 inputs[key]=JSON.parse(content.toString('utf8').replace(/^\uFEFF/,''));
}
if(hashes.affiliationPdf!=='20c8ab2a0037f6c8fdcba0feb1ba63237dd438943a2bbd2e07da7a9edb7db82a')throw new Error('Official affiliation code PDF differs');
inputs.nativeClubs=inputs.nativeClubs.clubs;
const qualification=buildClubTerritoryQualification({...inputs,sourceHashes:hashes});
const strict=planClubTerritoryImport(qualification,inputs.snapshot);
const extended=planClubTerritoryImport(qualification,inputs.snapshot,{approvedLevels:['confirmed','identifier_supported']});
function rehearse(plan,approvedLevels){
 const fixture=structuredClone(inputs.snapshot),entries=new Map(plan.additions.map(row=>[row.clubId,row]));
 for(const club of fixture.clubs){const row=entries.get(club.id);if(row){club.territoryId=row.territoryId;club.version=String(BigInt(club.version)+1n);}}
 const replay=planClubTerritoryImport(qualification,fixture,{approvedLevels});
 const changed=structuredClone(inputs.snapshot);
 if(plan.additions.length){const club=changed.clubs.find(row=>row.id===plan.additions[0].clubId);club.version=String(BigInt(club.version)+1n);}
 const drift=planClubTerritoryImport(qualification,changed,{approvedLevels});
 if(replay.additions.length!==0||replay.alreadyPresent.length!==plan.additions.length||replay.conflicts.length!==0||plan.additions.length&&drift.status!=='blocked')throw new Error('Rehearsal failed');
 return {replayAdditions:replay.additions.length,replayAlreadyPresent:replay.alreadyPresent.length,driftBlocked:drift.status==='blocked'};
}
mkdirSync(base,{recursive:true});
function write(name,value){writeFileSync(resolve(base,name),JSON.stringify(value,null,2)+'\n');}
write('territory-qualification-v6.json',qualification);
write('territory-plan-strict-v6.json',strict);
write('territory-plan-extended-v6.json',extended);
const aggregate={summary:qualification.summary,strict:{status:strict.status,additions:strict.additions.length,alreadyPresent:strict.alreadyPresent.length,conflicts:strict.conflicts.length,qualificationDigest:strict.qualificationDigest,...rehearse(strict,['confirmed'])},extended:{status:extended.status,additions:extended.additions.length,alreadyPresent:extended.alreadyPresent.length,conflicts:extended.conflicts.length,qualificationDigest:extended.qualificationDigest,...rehearse(extended,['confirmed','identifier_supported'])},sourceHashes:hashes};
write('territory-aggregate-v6.json',aggregate);
console.log(JSON.stringify(aggregate,null,2));
