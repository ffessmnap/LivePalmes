"use strict";

const assert = require("node:assert/strict");
const id = value => require("node:crypto").createHash("sha256").update(value).digest("hex");
const { prepare } = require("../functions/nap-history-import");
const { planHistoryIdentityChange } = require("../functions/nap-history-identity-plan");
const { createHistoryIdentityReview } = require("../functions/nap-history-identity-review");
const { buildHistoryIdentityProjection } = require("../functions/nap-history-identity-projection");

const a = id("history-a");
const b = id("history-b");
const c = id("history-c");
const source = id("history-source");
const row = { year: 2007, circuit: "FR", discipline: "Eau libre", kind: "Individuel", event: "20000 m · Surface",
  category: "Senior", sex: "F", rank: 1, time: "4:00:00", club: "CLB", label: null, source, page: 9 };
const membership = { ...row, year: 2008, kind: "Relais", event: "4 × 2 km · Surface", id: id("relay"), people: [c, b] };
function fixture() {
  return {
    format: 1,
    people: [
      {id: a, name: "Camille Daudet", birthYear: 1985, napId: null, aliases: []},
      {id: b, name: "Camille Lenoir", birthYear: 1985, napId: null, aliases: ["C. Lenoir"]},
      {id: c, name: "Noé Renaud", birthYear: null, napId: 7, aliases: []}
    ],
    clubs: [{id:"CLB",name:"Club fictif"}],
    sources: [{id: source, year: 2007, title: "Protocole fictif", url: "https://example.test/2007.pdf", coverage: null}],
    awards: [
      { ...row, id: id("same-race-a"), people: [a] },
      { ...row, id: id("same-race-b"), people: [b] },
      { ...row, id: id("international"), year: 2009, circuit: "EDF", rank: 2, people: [b] },
      structuredClone(membership)
    ],
    selections: [{person: a, edition:"2009-open", year: 2009, label: "Mondiaux"}, {person: b, edition:"2009-open", year: 2009, label: "Mondiaux"}]
  };
}
const version = lot => prepare(lot).id;
const edit = (lot, data = {}) => ({kind:"former-name",version:version(lot),keep:a,remove:b,...data});

function verifyPlanner() {
  const lot = fixture();
  const baseline = structuredClone(lot);
  const former = planHistoryIdentityChange(lot, edit(lot));
  assert.deepEqual(lot, baseline);
  assert.equal(former.keep, a);
  assert.equal(former.remove, b);
  assert.equal(former.formerName, "Camille Lenoir");
  assert.deepEqual(former.medals, { FR: [2,0,0], EDF: [0,1,0] });
  assert.equal(former.selections, 1);
  assert.equal(former.duplicateSelections, 1);
  assert.deepEqual(former.duplicateAwards, [{keep:id("same-race-a"),remove:id("same-race-b")}]);
  assert.deepEqual(former.lot.people.find(person => person.id === a).formerNames, ["Camille Lenoir"]);
  assert.deepEqual(former.lot.people.find(person => person.id === a).aliases, ["C. Lenoir", "Camille Lenoir"]);
  assert.deepEqual(former.lot.awards.find(award => award.id === membership.id).people, [c, a]);
  assert.equal(former.lot.awards.find(award => award.id === membership.id).club, "CLB");
  assert.deepEqual(former.lot.sources, lot.sources);
  assert.equal(former.after, version(former.lot));
  assert.equal(planHistoryIdentityChange(lot, edit(lot)).token, former.token);
  const samePair = planHistoryIdentityChange(lot, edit(lot, {kind:"merge"}));
  assert.notEqual(samePair.after, former.after);
  assert.equal(samePair.formerName, null);

  const corrected = planHistoryIdentityChange(former.lot, edit(former.lot, {kind: "rename", name: "Camille   Daudé"}));
  assert.equal(corrected.lot.people.find(person => person.id === a).name, "Camille Daudé");
  assert.ok(corrected.lot.people.find(person => person.id === a).aliases.includes("Camille Daudet"));
  assert.deepEqual(corrected.lot.awards, former.lot.awards);
  assert.throws(() => planHistoryIdentityChange(lot, edit(lot, {kind:"rename",name:"Camille Daudet"})), /déjà appliquée/);
  const linked = planHistoryIdentityChange(lot, edit(lot, {kind:"attach-chronos",napId:14}), {id:14,birthYear:1985});
  assert.equal(linked.napId, 14);
  assert.throws(() => planHistoryIdentityChange(lot, edit(lot, {kind:"attach-chronos",napId:7}), {id:7,birthYear:1985}), /autre rattachement/);
  assert.throws(() => planHistoryIdentityChange(lot, edit(lot, {kind:"attach-chronos",napId:14}), {id:14,birthYear:1986}), /naissance diffèrent/);
  assert.throws(() => planHistoryIdentityChange(lot, edit(lot, {kind:"attach-chronos",napId:14}), null), /vérifiée introuvable/);

  const scenarios = [
    [draft => {draft.people[0].napId = 12;draft.people[1].napId = 13;}, /Chronos différentes/],
    [draft => {draft.people[1].birthYear = 1986;}, /naissance diffèrent/],
    [draft => {draft.awards[1].time = "4:00:01";}, /course se contredisent/],
    [draft => {draft.awards[3].people = [a,b];}, /même composition/],
    [draft => {draft.selections[1].label = "Europe";}, /édition se contredisent/]
  ];
  for (const [change, conflict] of scenarios) {
    const draft = fixture();
    change(draft);
    assert.throws(() => planHistoryIdentityChange(draft, edit(draft)), conflict);
  }
  const differentYear = fixture();
  differentYear.people[0].napId = 14;
  differentYear.people[1].birthYear = 1986;
  const correctYear = edit(differentYear, {birthYear:1985});
  const correction = planHistoryIdentityChange(differentYear, correctYear, {id:14,birthYear:1985});
  assert.deepEqual(correction.birthYearCorrection, {from:1986,to:1985});
  assert.deepEqual(correction.medals, former.medals);
  assert.equal(correction.movedAwards, 2);
  assert.equal(correction.napId, 14);
  assert.deepEqual(correction.lot.sources, differentYear.sources);
  assert.throws(() => planHistoryIdentityChange(differentYear, correctYear), /Chronos rattachée doit être vérifiée/);
  assert.throws(() => planHistoryIdentityChange(differentYear, {...correctYear,birthYear:1986}, {id:14,birthYear:1985}), /diffère de celle de la fiche Chronos/);
  assert.throws(() => planHistoryIdentityChange(differentYear, {...correctYear,birthYear:1980}), /l’une des deux années/);
  assert.throws(() => planHistoryIdentityChange(differentYear, {...correctYear,birthYear:"1985"}), /l’une des deux années/);
  assert.throws(() => planHistoryIdentityChange(lot, edit(lot,{birthYear:1985})), /l’une des deux années/);
  assert.throws(() => planHistoryIdentityChange(lot, edit(lot,{kind:"attach-chronos",napId:14,birthYear:1985})), /l’une des deux années/);
  const keepOtherName = planHistoryIdentityChange(differentYear, {...correctYear,keep:b,remove:a}, {id:14,birthYear:1985});
  assert.equal(keepOtherName.name, "Camille Lenoir");
  assert.equal(keepOtherName.birthYear, 1985);
  assert.equal(keepOtherName.napId, 14);
  assert.throws(() => planHistoryIdentityChange(lot, edit(lot, {version:former.after})), /palmarès a changé/);
}

class HttpsError extends Error {
  constructor(code, message) { super(message); this.code = code; }
}

function verifySuccessiveMerges() {
  const lot = fixture();
  const firstName = lot.people[0].name;
  lot.people[1].name = firstName;
  lot.people[1].birthYear = 1986;
  lot.awards = lot.awards.filter(award => award.id !== id("same-race-a"));
  const modernName = "Camille Marchand";
  const modern = id("history-modern");
  lot.people.push({id:modern,name:modernName,birthYear:1985,napId:null,aliases:[]});
  const oldKey = "F|camilledaudet|1986";
  const correctKey = "F|camilledaudet|1985";
  const modernKey = "F|camillemarchand|1985";
  const archive = {
    version:version(lot),data:{rows:[]},links:[],
    identities:[{database:a,historical:correctKey},{database:b,historical:oldKey},{database:modern,historical:modernKey}],
    "international-data":{people:{}},internationalArchive:{}
  };
  const correction = planHistoryIdentityChange(lot, edit(lot,{kind:"merge",birthYear:1985}));
  const afterCorrection = buildHistoryIdentityProjection(archive,correction.lot,correction);
  const former = planHistoryIdentityChange(correction.lot, edit(correction.lot,{keep:modern,remove:a}));
  const afterFormerName = buildHistoryIdentityProjection(afterCorrection,former.lot,former);
  assert.deepEqual(afterFormerName.identityEdits.redirects,[
    {from:oldKey,to:modernKey,formerName:firstName},
    {from:correctKey,to:modernKey,formerName:firstName}
  ]);
  assert.equal(former.lot.people.find(person => person.id === modern).birthYear,1985);
  assert.ok(former.lot.awards.every(award=>!award.people.includes(a) && !award.people.includes(b)));
}

async function verifyReview() {
  let active = fixture();
  active.people[0].napId = 14;
  active.people[1].birthYear = 1986;
  let reads = 0;
  let writes = 0;
  const receipts = new Map();
  const profiles = {
    editor:{status:"active",capabilities:{"engagements.national.manage":true}},
    second:{status:"active",capabilities:{"engagements.national.manage":true}},
    region:{status:"active",capabilities:{"engagements.region.manage":true}},
    club:{status:"active",capabilities:{"engagements.club.manage":true}},
    general:{status:"active",capabilities:{"admin.full":true}},
    disconnected:{status:"disabled",capabilities:{"engagements.national.manage":true}},
    dtn:{status:"active",capabilities:{"dtn.manage":true}}
  };
  const db = {collection: name => {
    assert.equal(name,"users");
    return {doc: uid => ({get: async () => ({exists: Boolean(profiles[uid]),data:()=>profiles[uid]})})};
  }};
  const store = {
    readActiveLot: async () => {reads++;return structuredClone(active);},
    findNativeSwimmer: async swimmerId => swimmerId === 14 ? {id:14,birthYear:1985} : null,
    activate: async ({lot,review,uid}) => {
      if (version(active) !== review.before) throw new RangeError("Version active différente.");
      receipts.set(review.token,{before:active,review,uid});
      active = lot;
      writes++;
      return {version:review.after,token:review.token};
    },
    restore: async ({token,uid}) => {
      const item = receipts.get(token);
      if (!item || version(active) !== item.review.after) throw new RangeError("Version active différente.");
      active = item.before;
      writes++;
      return {version:version(active),undoneBy:uid};
    }
  };
  const request = (uid,data) => ({auth:{uid,token:{capabilities:{"engagements.national.manage":true}}},data});
  const operations = createHistoryIdentityReview({db,HttpsError,store,writesEnabled:true});
  const original = edit(active, {birthYear:1985});
  for (const uid of ["region","club","general","disconnected","dtn","absent"]) {
    for (const method of ["preview","confirm","undo"])
      await assert.rejects(operations[method](request(uid,original)), {code:"permission-denied"});
  }
  await assert.rejects(operations.preview({data:original}), {code:"unauthenticated"});
  assert.equal(reads,0);
  assert.equal(writes,0);

  const preview = await operations.preview(request("editor",original));
  assert.equal(preview.lot,undefined);
  assert.equal(writes,0);
  const readOnly = createHistoryIdentityReview({db,HttpsError,getStore() {throw Error("No store access for a disabled write");}});
  await assert.rejects(readOnly.confirm(request("editor",{...original,token:preview.token})), {code:"failed-precondition"});
  await assert.rejects(readOnly.undo(request("editor",{token:preview.token})), {code:"failed-precondition"});
  await assert.rejects(operations.confirm(request("editor",{...original,token:id("unreviewed")})), {code:"failed-precondition"});
  assert.equal(writes,0);

  profiles.editor.capabilities["engagements.national.manage"] = false;
  await assert.rejects(operations.confirm(request("editor",{...original,token:preview.token})), {code:"permission-denied"});
  profiles.editor.capabilities["engagements.national.manage"] = true;
  const done = await operations.confirm(request("editor",{...original,token:preview.token}));
  assert.equal(done.version,preview.after);
  assert.equal(receipts.get(done.token).uid,"editor");
  await assert.rejects(operations.confirm(request("editor",{...original,token:preview.token})), /palmarès a changé/);

  const second = edit(active,{kind:"rename",name:"Camille Daudé"});
  const secondPreview = await operations.preview(request("editor",second));
  await operations.confirm(request("editor",{...second,token:secondPreview.token}));
  await assert.rejects(operations.undo(request("editor",{token:done.token})), /Version active différente/);
  const undone = await operations.undo(request("second",{token:secondPreview.token}));
  assert.deepEqual(undone,{version:preview.after,undoneBy:"second"});
  await assert.rejects(operations.undo(request("region",{token:done.token})), {code:"permission-denied"});
  assert.equal((await operations.undo(request("editor",{token:done.token}))).version,original.version);
}

verifyPlanner();
verifySuccessiveMerges();
verifyReview().then(() => console.log("Identités du palmarès : rapprochements, conflits, droits nationaux et annulation vérifiés sur lots fictifs."))
  .catch(error => { console.error(error); process.exitCode = 1; });
