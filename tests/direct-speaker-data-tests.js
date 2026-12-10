'use strict';
const assert=require('node:assert/strict');
const speaker=require('../assets/direct/speaker-data');

const rf={recordType:'RF',course:'100SF',category:'S',sex:'F',value:4500,bassin:50,swimmer:'Zoé D’Ârc',birthYear:2004,swimmerId:'9'};
const rfj={recordType:'RFJ',course:'100SF',category:'J',sex:'M',value:4000,bassin:50};
const mpf={course:'100SF',category:'M30+',sex:'F',value:4900};
const mix={eventCode:'100sf',sex:'X'};
const zoe={key:'z',lastName:"D'Arc",firstName:'Zoe',birthYear:2004,swimmerId:9,category:'F30+',seed:{status:'known',cs:4501}};
const other={key:'a',lastName:'Un Autre',firstName:'Paul',birthYear:2010,category:'HJU',seed:{status:'known',cs:4050}};
const data={franceRecords:[rf,rfj],records:[mpf]};
const both=[zoe,other];
const pool=(poolLength,timingType)=>({poolLength,timingType});
assert.deepEqual(speaker.references(pool(50,'electronic'),both,mix,data),[rf,rfj,mpf]);
for(const unavailable of [pool(25,'electronic'),pool(50,'manual'),pool(50,'')])assert.deepEqual(speaker.references(unavailable,both,mix,data),[mpf]);
assert.deepEqual(speaker.references(pool(50,'electronic'),[{...zoe,category:'M30+'}],mix,data),[]);
assert.equal(speaker.rowSex(zoe,mix),'F');
assert.equal(speaker.rowSex(other,mix),'M');
assert(speaker.holds(zoe,mix,rf));
assert(!speaker.holds({...zoe,birthYear:2003},mix,rf));
assert(!speaker.holds({...zoe,swimmerId:11},mix,rf));
assert(!speaker.holds({...zoe,firstName:''},mix,rf));
assert.equal(speaker.gap(zoe,mix,[rf,rfj]).delta,1);
assert.equal(speaker.gap(other,mix,[rf,rfj]).delta,50);
assert.equal(speaker.gap({...other,seed:{status:'known',cs:4051}},mix,[rf,rfj]),null);
assert.equal(speaker.gap({...other,seed:{status:'known',cs:4000}},mix,[rfj]),null);
assert.equal(speaker.gap({...other,category:'HSE'},mix,[rfj]),null);
assert.equal(speaker.gap({...zoe,seed:{status:'known',cs:4930}},mix,[mpf]).delta,30);
assert.equal(speaker.protocolCourse('100 m · Bipalmes'),'100bi');
assert.equal(speaker.protocolCourse('4 × 100 m · Surface–bipalmes'),'4x100sbi');

const national={n:'D’ÂRC Zoé',b:2004,s:'F',d:'Piscine',f:'Championnat',e:'100 m · Surface',r:1,y:2026,division:'Senior'};
const identifier='F|darczoe|2004';
const core={version:'v',data:{rows:[national,{...national,d:'Eau libre'}, {...national,y:2025}]},links:[{historical:identifier,napId:9}],
  'international-data':{people:{a:{national:identifier,name:'Zoé D’Ârc',birth:2004,aliases:[]}},editions:[
    {id:1,results:[{athletes:['a']}],medals:[{id:'m',rank:1,athletes:['a']}],proofs:[]},
    {id:2,results:[{athletes:['a']}],medals:[],proofs:[]}
  ]}};
const frise={version:'v',internationalArchive:{editions:[{id:1,annee:2026,famille:'Mondiaux',titre:'Championnats du monde Seniors',lieu:'Ville'},
  {id:2,annee:2026,famille:'Universitaires',titre:'Championnat du monde universitaire Juniors'}],
  medailles:[{id:'m',annee:2026,categorie:'Senior',milieu:'Piscine',epreuve:'100 m SF',temps:'45.00'}]}};
assert.throws(()=>speaker.history(core,{...frise,version:'other'}),/changé/);
const history=speaker.history(core,frise),profile=speaker.achievement(history,zoe);
assert.deepEqual([...profile.teams],['Senior']);
assert.equal(profile.medals.length,1);
assert.equal(profile.awards.length,1);
assert.deepEqual(speaker.title(zoe,mix,profile),['Senior']);
assert.deepEqual(speaker.title(zoe,{...mix,eventCode:'200sf'},profile),[]);
assert.equal(speaker.achievement(history,{...zoe,birthYear:2005}),null);
history.index.get(speaker.identity('D’Ârc Zoé','2004')).add('ambigu');
assert.equal(speaker.achievement(history,zoe),null);

const clubs=speaker.clubDirectory({clubs:[{clubId:'1',clubCode:'X',clubName:'Club complet'},{clubId:'2',clubCode:'Y',clubName:'Autre Club'}]});
assert.equal(speaker.clubName(clubs,{clubId:'1',club:'X'}),'Club complet');
assert.equal(speaker.clubName(clubs,{club:'Y'}),'Autre Club');
assert.equal(speaker.clubName(clubs,{club:'Y 2',kind:'relay'}),'Autre Club 2');
assert.equal(speaker.clubName(clubs,{club:'Inconnu'}),'Inconnu');
const teams=speaker.clubDirectory({clubs:[
  {clubId:'1',clubCode:'CNP',clubName:'Club des palmes'},
  {clubId:'2',clubCode:'ABC',clubName:'Club A'},
  {clubId:'3',clubCode:'ABC',clubName:'Club B'},
  {clubId:'4',clubCode:'CNP_9',clubName:'Club au code exact'}
]});
assert.equal(speaker.clubName(teams,{club:'CNP_1',kind:'individual'}),'Club des palmes · équipe 1');
assert.equal(speaker.clubName(teams,{club:'cnp_12',kind:'relay'}),'Club des palmes · équipe 12');
assert.equal(speaker.clubName(teams,{club:'ABC_2',clubId:'3'}),'Club B · équipe 2');
assert.equal(speaker.clubName(teams,{club:'ABC_2'}),'ABC_2');
assert.equal(speaker.clubName(teams,{club:'Inconnu_1'}),'Inconnu_1');
assert.equal(speaker.clubName(teams,{club:'CNP_9'}),'Club au code exact');
assert.equal(speaker.clubName(null,{club:'CNP_1'}),'CNP_1');
console.log('Speaker : millésime et discipline, accents et homonymie, titres, sélections, médailles, clubs, séries mixtes et centièmes.');
