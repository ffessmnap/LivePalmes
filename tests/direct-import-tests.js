"use strict";
const assert=require('node:assert/strict');global.window=global;
for(const name of ['livepalmes-time','livepalmes-pdf-import','livepalmes-series-import-utils','livepalmes-series-import','livepalmes-result-parser','direct/import'])require('../assets/'+name+'.js');
const adapter=global.LivePalmesDirectImport,fallback={eventCode:'100sf',sex:'F',phase:'series',date:'2026-11-07',sessionKey:'1'};
const series=adapter.parseSeries(['100 m Surface - Femmes','série : 1 / 1 Horaire indicatif : 09:00','4 EXEMPLE Alice 08 FJU CLUB 59:59.99'],'fixture.pdf',fallback);
assert.equal(series.length,1);assert.equal(series[0].rows[0].entryTime,'59:59.99');assert.equal(series[0].rows[0].birthYear,'2008');assert.equal(series[0].rows[0].lane,4);
assert.equal(series[0].event.scheduledAt,'09:00');
assert.deepEqual(series[0].event.heatSchedule,[{number:1,scheduledAt:'09:00'}]);
const twoHeats=adapter.parseSeries(['100 m Surface - Femmes','série : 1 / 2 Horaire indicatif : 09:00','4 EXEMPLE Alice 08 FJU CLUB 01:10.00','série : 2 / 2 Horaire indicatif : 09:03','4 ESSAI Béa 07 FJU CLUB 01:08.00'],'horaires.pdf',fallback);
assert.deepEqual(twoHeats[0].event.heatSchedule,[{number:1,scheduledAt:'09:00'},{number:2,scheduledAt:'09:03'}]);
const results=adapter.parseResults(['100 m Surface - Femmes','1 EXEMPLE Alice 08 JU * CLUB 01:10.12','100 m Surface - Hommes','1 EXEMPLE Bob 07 SEN * CLUB 01:02.00'],'fixture.pdf',fallback);
assert.equal(results.length,2);assert.equal(results[0].rows[0].resultTime,'01:10.12');assert.equal(results[1].event.sex,'M');
assert.equal(adapter.parseResults(['Document illisible'],'fixture.pdf',fallback).length,0);
const relay=adapter.parseSeries(['4 x 100 m Surface - Mixte','série : 1 / 1 Horaire indicatif : 09:00','4 EQUIPE PARIS XSE CNP 04:10.00'],'relais.pdf',fallback);
assert.equal(relay[0].rows[0].relay,true);
assert.equal(relay[0].rows[0].birthYear,'');
assert.equal(relay[0].rows[0].sourceEntryId,undefined,'Une équipe unique conserve son identité historique pour rejoindre les résultats PDF');
assert.ok(adapter.parseSeries(['4 x 100 m Surface - Mixte','série : 2 / 3 Horaire indicatif : 09:00','2 EQUIPE CLUB CLUB 04:10.00'],'partiel.pdf',fallback)[0].rows[0].sourceEntryId,'Un PDF partiel conserve la position, sans supposer l’équipe unique dans les autres séries');
const model=require('../functions/nap-direct-model');
const sprint = adapter.parseSeries([
  '25m Apnée - Femmes',
  'série: 1 / 2 Horaire indicatif : 14:30',
  '3 EXEMPLE Alice 12 FCA CLUB 17.07',
  'série: 2 / 2 Horaire indicatif : 14:33',
  '4 EXEMPLE Léa 14 FMI CLUB 15.10',
  '25m Apnée - Hommes',
  'série: 1 / 1 Horaire indicatif : 14:51',
  '5 EXEMPLE Hugo 12 HCA CLUB 16.79',
  '50m Apnée - Femmes',
  'série: 1 / 1 Horaire indicatif : 16:15',
  '4 EXEMPLE Léa 14 FMI CLUB 32.10'
], 'sprint-fictif.pdf', fallback);
assert.deepEqual(sprint.map(({event, rows}) => [
  event.eventCode, event.sex, event.expectedSeries, rows.map(row => [row.series, row.lane])
]), [
  ['25ap', 'F', 2, [[1, 3], [2, 4]]],
  ['25ap', 'M', 1, [[1, 5]]],
  ['50ap', 'F', 1, [[1, 4]]]
]);
assert.doesNotThrow(()=>model.prepare(relay[0],{id:'legacy-nap-900001',date:'2026-11-07'}),'Une équipe de relais est publiable sans année de naissance');
for(const heading of ['Masters 40+ Mixte','Master Groupe A Mixed','MIXED - Masters Toutes catégories']){
  const mixed=adapter.parseSeries([
    '50m Surface - Seniors Femmes','série: 1 / 1 Horaire indicatif : 09:18 (3)','4 EXEMPLE Zoé 08 FJU CNP 28.00',
    '50m Surface - '+heading,'série: 1 / 1 Horaire indicatif : 09:23 (4)','4 EXEMPLE Rémi 79 H40+ CNP 32.00',
    '50m Surface - Seniors Hommes','série: 1 / 1 Horaire indicatif : 09:28 (5)','4 EXEMPLE Hugo 08 HJU CNP 27.00'
  ],'Dijon.pdf',fallback);
  assert.deepEqual(mixed.map(g=>[g.event.sex,g.event.order,g.event.scheduledAt,g.rows.length]),[['F',1,'09:18',1],['X',2,'09:23',1],['M',3,'09:28',1]]);
  assert.match(mixed[1].event.eventLabel,/ - Masters Mixte$/);
  assert.doesNotMatch(mixed[0].event.eventLabel,/Masters/);
  assert.equal(mixed[1].rows[0].category,'H40+');
}

const multiRelay=adapter.parseSeries([
  '4x100m Multi - Mixte',
  'série: 1 / 2 Horaire indicatif : non disponible',
  '3 EQUIPE DEMO XMI CLUB 5:30.00',
  '4 EQUIPE DEMO XSE CLUB 5:00.00',
  '5 EQUIPE ESSAI XCA TEST 5:00.00',
  '6 EQUIPE DEMO XBE CLUB 7:30.00',
  'série: 2 / 2 Horaire indicatif : non disponible',
  '2 EQUIPE EXEMPLE XJU DEMO 4:20.00',
  '3 EQUIPE DEMO X30+ CLUB 4:00.00',
  '4 EQUIPE ESSAI XSE TEST 4:00.00',
  '5 EQUIPE FICTIVE X30+ FICT 4:00.00',
  '6 EQUIPE EXEMPLE XSE DEMO 4:10.00',
  '7 EQUIPE DEMO XCA CLUB 4:50.00'
],'multi-fictif.pdf',fallback);
assert.equal(multiRelay.length,1,'Le titre Multi du PDF désigne une épreuve de relais SB');
assert.equal(multiRelay[0].event.eventCode,'4x100sb');
assert.equal(multiRelay[0].event.sex,'X');
assert.equal(multiRelay[0].event.expectedSeries,2);
assert.deepEqual(multiRelay[0].event.heatSchedule,[{number:1,scheduledAt:''},{number:2,scheduledAt:''}]);
assert.equal(multiRelay[0].rows.length,10,'Les dix équipes des deux séries sont conservées');
assert.deepEqual(multiRelay[0].rows.map(row=>[row.series,row.lane,row.category]),[[1,3,'XMI'],[1,4,'XSE'],[1,5,'XCA'],[1,6,'XBE'],[2,2,'XJU'],[2,3,'X30+'],[2,4,'XSE'],[2,5,'X30+'],[2,6,'XSE'],[2,7,'XCA']]);
assert.ok(multiRelay[0].rows.every(row=>row.relay&&row.birthYear===''&&!row.reviewRequired));
assert.equal(new Set(model.prepare(multiRelay[0],{id:'legacy-nap-900001',date:'2026-11-07'}).rows.map(row=>row.key)).size,10,'Les équipes homonymes restent distinctes');
assert.equal(LivePalmesPdfImport.importedEventId('4 x 100 m Multi'),'4x100sb');
assert.equal(LivePalmesPdfImport.importedEventId('4x100m SB'),'4x100sb');
assert.equal(LivePalmesPdfImport.importedEventId('4x200m Multi'),'','La correspondance autorisée reste limitée au 4x100m');
assert.equal(adapter.isRelay('4X100SF'),true);
assert.equal(adapter.isRelay('100bix'),false,'Le suffixe bipalmes bix ne désigne pas un relais');
assert.equal(adapter.isRelay('100sf',{swimmerId:'relay|source'}),true);
const sixLegRelays=adapter.parseSeries([
  '6x100m SBI - Seniors Femmes',
  'série: 1 / 1 Horaire indicatif : 09:00 (1)',
  '3 Équipe exemple FSE DEMO_2 6:30.00',
  '6x100m SBI - Seniors Hommes',
  'série: 1 / 1 Horaire indicatif : 09:16 (2)',
  '4 Équipe exemple HSE DEMO_1 6:19.00',
  '6x50m SF - Seniors Hommes',
  'série: 1 / 1 Horaire indicatif : 17:01 (3)',
  '5 Autre club HSE ESSAI_1 2:44.00',
  '6x50m SBA - Seniors Femmes',
  'série: 1 / 1 Horaire indicatif : 17:09 (4)',
  '6 Autre club FSE ESSAI_2 3:15.00'
],'dijon-relais-fictifs.pdf',fallback);
assert.deepEqual(sixLegRelays.map(({event,rows:[row]})=>[event.eventCode,event.sex,row.lane,row.club,row.category]),[
  ['6x100sbi','F',3,'DEMO_2','FSE'],
  ['6x100sbi','M',4,'DEMO_1','HSE'],
  ['6x50sf','M',5,'ESSAI_1','HSE'],
  ['6x50sba','F',6,'ESSAI_2','FSE']
]);
assert.ok(sixLegRelays.every(group=>group.rows.every(row=>row.relay&&!row.reviewRequired)));
for(const group of sixLegRelays)model.prepare(group,{id:'legacy-nap-900001',date:'2026-11-07'});
const multipleTeams=adapter.parseSeries(['4 x 100 m Surface - Mixte','série : 1 / 2 Horaire indicatif : 09:00','2 EQUIPE CLUB XSE CLUB 04:10.00','3 EQUIPE CLUB XSE CLUB 04:20.00','série : 2 / 2 Horaire indicatif : 09:05','2 EQUIPE CLUB XSE CLUB 04:00.00'],'équipes.pdf',fallback);
assert.equal(multipleTeams[0].rows.length,3);
const preparedTeams=model.prepare(multipleTeams[0],{id:'legacy-nap-900001',date:'2026-11-07'});
assert.equal(new Set(preparedTeams.rows.map(row=>row.key)).size,3,'Trois équipes homonymes du même club restent distinctes');
assert.equal(adapter.parseSeries(['4 x 100 m Surface - Mixte','série : 1 / 1 Horaire indicatif : 09:00','2 EQUIPE CLUB CLUB 04:10.00'],'sans-catégorie.pdf',fallback)[0].rows[0].category,'','Aucune catégorie sportive déduite pour une équipe sans catégorie source');
assert.deepEqual(multipleTeams[0].rows.map(row=>row.sourceEntryId),adapter.parseSeries(['4 x 100 m Surface - Mixte','série : 1 / 2 Horaire indicatif : 09:00','2 EQUIPE CLUB XSE CLUB 04:10.00','3 EQUIPE CLUB XSE CLUB 04:20.00','série : 2 / 2 Horaire indicatif : 09:05','2 EQUIPE CLUB XSE CLUB 04:00.00'],'équipes.pdf',fallback)[0].rows.map(row=>row.sourceEntryId),'Réimporter conserve les identifiants');
const split=adapter.parseSeries(['Listes de départ - Session 1','1500m Surface - Seniors Femmes Meilleure série décalée','série: 1 / 2 Horaire indicatif : 10:40 (25)','2 EXEMPLE Alice 08 FJU CLUB 16:00.00','Listes de départ - Session 2','1500m Surface - Seniors Femmes Meilleure série','série: 2 / 2 Horaire indicatif : 18:40 (31)','1 ESSAI Béa 07 FJU CLUB 15:00.00'],'sessions.pdf',fallback);
assert.equal(split.length,2);assert.ok(split.every(group=>group.event.phase==='meilleure-serie'),'Le PDF des meilleures séries ne porte pas la phase qualifications');
const splitEvents=split.map((group,index)=>({...group.event,id:String(index+1).repeat(64),publication:{series:true,results:false}}));assert.equal(require('../functions/nap-direct-public-courses').sourceEvents(splitEvents,splitEvents[0]).length,2,'Les deux créneaux reconnus restent stockés séparément et peuvent partager la lecture publique');
console.log('Imports Direct : réutilisation des parseurs séries/résultats WinPalme, plusieurs épreuves, absence de référence, meilleures séries décalées et document non reconnu.');
'use strict';
require('../assets/direct/import-review');
const review=LivePalmesDirectImportReview;
const group=adapter.parseSeries(['50m Apnée - Seniors Hommes','série: 1 / 6 Horaire indicatif : 09:11 (6)','3 BORICAUD Charly 96 HSE CSAKB 59:59.99','4 VELLEYEN\u0097DEKERF Théo 07 HSE TNAP 59:59.99','5 ligne endommagée à reprendre','6 VECCHIO Florent 08 HSE RPA 59:59.99'],'limoges-extrait.pdf',fallback)[0];
group.rows.forEach(row=>row.selected=true);
assert.equal(group.rows.length,4,'Aucune ligne numérotée perdue, même si le parseur ne reconnaît pas son contenu');
assert.deepEqual(group.rows.map(row=>row.lane),[3,4,5,6]);
assert.match(review.rowIssue(group.rows[1],group.event),/Caractère PDF/);assert.match(review.rowIssue(group.rows[2],group.event),/non reconnue/);
assert.equal(review.groupIssues(group).length,2);assert.throws(()=>review.payload(group),/Toutes les participations/);
group.rows[1].lastName='VELLEYEN-DEKERF';Object.assign(group.rows[2],{lastName:'EXEMPLE',firstName:'Ilyes',birthYear:2009,club:'ASG',category:'HJU',entryTime:'59:59.99',reviewRequired:false});
assert.equal(review.groupIssues(group).length,0);assert.equal(review.payload(group).rows.length,4);
assert.ok(!review.payload(group).rows.some(row=>'rawSource' in row||'reviewRequired' in row),'Diagnostics locaux exclus de la publication');
group.rows[0].selected=false;assert.throws(()=>review.payload(group),/Toutes les participations/,'Une participation ne peut pas être écartée pour contourner le contrôle');group.rows[0].selected=true;
const brokenOnly=adapter.parseSeries(['100 m Surface - Femmes','série: 2 / 3 Horaire indicatif : 10:00','4 ligne non reconnue'],'incomplet.pdf',fallback)[0];assert.equal(brokenOnly.rows.length,1);assert.equal(brokenOnly.event.expectedSeries,3);assert.equal(brokenOnly.seriesNumber,2);assert.equal(brokenOnly.event.heatSchedule[0].scheduledAt,'10:00');
const legacy=LivePalmesSeriesImport.parseImportedSeriesLines(['100 m Surface - Femmes','série: 1 / 1 Horaire indicatif : 10:00','4 ligne non reconnue'],'ancien.pdf',{...LivePalmesPdfImport,data:{events:[],entrants:[],series:[],program:[]}});assert.equal(legacy.unparsedRows,undefined,'Diagnostic activé uniquement par l’adaptateur Direct');
console.log('Complétude des séries : caractère PDF illisible, ligne non reconnue, correction explicite, aucune exclusion et compatibilité historique vérifiés.');
