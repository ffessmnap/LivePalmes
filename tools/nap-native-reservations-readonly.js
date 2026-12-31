"use strict";
const fs = require("node:fs");
const assert = require("node:assert/strict");
const PROJECTS = ["livepalmes", "livepalmes-test"];
const CONFIRMATION = "READ-ONLY-NATIVE-MERGE-RESERVATIONS";

function queryBody() {
  const equals = (fieldPath, stringValue) => ({fieldFilter:{field:{fieldPath},op:"EQUAL",value:{stringValue}}});
  return {structuredAggregationQuery:{structuredQuery:{from:[{collectionId:"auditLogs"}],
    where:{compositeFilter:{op:"AND",filters:[equals("action","nap.swimmerMerge.reservation"),equals("state","pending")]}}},
    aggregations:[{alias:"hasPending",count:{upTo:"1"}}]}};
}

async function check(api) {
  const receipts = [];
  for (const project of PROJECTS) {
    const url = `https://firestore.googleapis.com/v1/projects/${project}/databases/(default)/documents:runAggregationQuery`;
    const response = await api(url,queryBody());
    if (!Array.isArray(response) || response.length !== 1) throw Error("AGGREGATE_RESPONSE_INVALID");
    const row = response[0];
    const raw = row.result?.aggregateFields?.hasPending?.integerValue;
    if (!["0","1"].includes(raw) || !Number.isFinite(Date.parse(row.readTime))) throw Error("AGGREGATE_RESULT_INVALID");
    receipts.push({project,readTime:row.readTime,hasPending:raw==="1"});
  }
  return {schema:1,readOnly:true,aggregations:2,limitPerProject:1,projects:receipts,
    ready:receipts.every(row=>!row.hasPending)};
}

async function fixture() {
  const calls = [];
  const run = (counts) => check(async(url, body)=>{
    calls.push(url);
    assert.deepEqual(body,queryBody());
    assert.equal(body.structuredAggregationQuery.aggregations[0].count.upTo,"1");
    return [{result:{aggregateFields:{hasPending:{integerValue:counts.shift()}}},readTime:"2026-12-31T12:00:00Z"}];
  });
  assert.equal((await run(["0","0"])).ready,true);
  assert.equal((await run(["0","1"])).ready,false);
  assert.equal((await run(["1","0"])).ready,false);
  await assert.rejects(run(["2","0"]),/AGGREGATE_RESULT_INVALID/);
  await assert.rejects(check(async()=>{throw Error("NO_READ_ACCESS")}),/NO_READ_ACCESS/);
  console.log(JSON.stringify({fixture:true,ready:true,assertions:5,requests:calls.length,noNetwork:true}));
}

async function main() {
  if (process.argv[2] === "--fixture") return fixture();
  if (process.argv[2] !== CONFIRMATION || process.argv.length !== 3) throw Error("EXPLICIT_READ_ONLY_CONFIRMATION_REQUIRED");
  const core = require("./a2-backup-core.js");
  const settings = require("./a2-backup-config.json");
  const account = JSON.parse(fs.readFileSync(process.env.GOOGLE_APPLICATION_CREDENTIALS,"utf8"));
  const token = await core.tokenFromAccount(account,settings.serviceAccount);
  const receipt = await check(core.sourceClient(token,{...settings,maxResponseBytes:65536}));
  console.log(JSON.stringify(receipt,null,2));
  if (!receipt.ready) process.exitCode = 2;
}

module.exports = {queryBody,check};
if (require.main === module) main().catch(()=>{console.error("Controle des reservations non prouve. Aucune ecriture.");process.exitCode=1;});
