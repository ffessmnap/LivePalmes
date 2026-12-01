"use strict";

const assert = require("node:assert/strict");
const fs = require("node:fs/promises");
const os = require("node:os");
const path = require("node:path");
const {createHash} = require("node:crypto");
const {planHistoryIdentityChange} = require("../functions/nap-history-identity-plan");
const {createHistoryIdentityReview} = require("../functions/nap-history-identity-review");
const {openHistoryIdentityFixture} = require("./helpers/nap-history-identity-fixture");

class HttpsError extends Error {
  constructor(code,message) { super(message); this.code = code; }
}

const id = value => createHash("sha256").update(value).digest("hex");
const a = id("history-portal-a");
const b = id("history-portal-b");
const fixture = {
  format:1,
  people:[
    {id:a,name:"Léa Dargent",birthYear:1987,napId:null,aliases:[]},
    {id:b,name:"Léa Rivière",birthYear:1987,napId:null,aliases:["L. Rivière"]}
  ],
  sources:[], awards:[], selections:[{person:b,edition:"2001-elite",year:2001,label:"Édition fictive"}],clubs:[]
};
const native = [{id:534,name:"Léa Dargent",birthYear:1987,club:"Club fictif"}];
const db = {collection: () => ({doc: uid => ({get: async () => ({exists:true,data: () => ({
  status:"active",capabilities:uid === "national" ? {"engagements.national.manage":true} : {"engagements.region.manage":true}
})})})})};
const request=(data,uid="national")=>({data,auth:{uid}});

(async()=>{
  const directory = await fs.mkdtemp(path.join(os.tmpdir(),"livepalmes-identites-"));
  const file = path.join(directory,"etat.json");
  const open = async () => createHistoryIdentityReview({db,HttpsError,writesEnabled:true,store:await openHistoryIdentityFixture(file,fixture,native)});
  let review = await open();
  await assert.rejects(review.handle(request({operation:"search",query:"Léa",type:"history"},"region")), {code:"permission-denied"});
  await assert.rejects(review.handle(request({operation:"history"},"region")), {code:"permission-denied"});
  await assert.rejects(async () => review.handle(request({operation:"constructor"})), {code:"invalid-argument"});

  const search = await review.handle(request({operation:"search",query:"lea riviere",type:"history"}));
  assert.equal(search.swimmers[0].historyId,b);
  const former = {kind:"former-name",keep:a,remove:b,version:search.swimmers[0].version};
  const preview = await review.handle(request({operation:"preview",...former}));
  assert.equal(preview.selections,1);
  assert.equal(preview.formerName,"Léa Rivière");
  const local = planHistoryIdentityChange(fixture,former);
  assert.equal(preview.after,local.after);
  const confirmation = {...former,operation:"confirm",token:preview.token};
  const simultaneous = await Promise.allSettled([review.handle(request(confirmation)),review.handle(request(confirmation))]);
  assert.equal(simultaneous.filter(row => row.status==="fulfilled").length,1);
  assert.equal(simultaneous.filter(row => row.status==="rejected").length,1);

  review = await open();
  const after = await review.handle(request({operation:"search",query:"rivière",type:"history"}));
  assert.deepEqual(after.swimmers.map(person => [person.name,person.historyId]),[["Léa Dargent",a]]);
  const journal = await review.handle(request({operation:"history"}));
  assert.equal(journal.operation.canUndo,true);
  assert.equal(journal.operation.token,preview.token);

  const pick = await review.handle(request({operation:"search",query:"dargent",type:"chronos"}));
  const link = {kind:"attach-chronos",keep:a,version:pick.swimmers[0].version,napId:pick.swimmers[0].napId};
  const linkReview = await review.handle(request({operation:"preview",...link}));
  await review.handle(request({operation:"confirm",token:linkReview.token,...link}));
  review = await open();
  const linked = await review.handle(request({operation:"search",query:"rivière",type:"history"}));
  assert.equal(linked.swimmers[0].napId,534);
  await assert.rejects(review.handle(request({operation:"undo",token:preview.token})),/autre correction est active/);
  await assert.rejects(review.handle(request({operation:"undo",token:linkReview.token},"region")), {code:"permission-denied"});
  assert.equal((await review.handle(request({operation:"undo",token:linkReview.token}))).version,preview.after);
  assert.equal((await review.handle(request({operation:"undo",token:preview.token}))).version,former.version);
  const contents = JSON.parse(await fs.readFile(file,"utf8"));
  assert.deepEqual(contents.journal.map(row=>[row.action,row.uid]),[
    ["confirm","national"],["confirm","national"],["undo","national"],["undo","national"]
  ]);
  assert.equal(contents.lots[contents.active].people.length,2);
  assert.equal((await review.handle(request({operation:"history"}))).operation.canUndo,false);
  await fs.unlink(file);
  await fs.rmdir(directory);
  console.log("Identités du palmarès : journal persistant, rattachement, refus régional, concurrence et annulation vérifiés sur un stockage isolé.");
})().catch(error => { console.error(error);process.exitCode=1; });
