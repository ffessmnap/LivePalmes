"use strict";

const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const vm = require("node:vm");
const {createHash} = require("node:crypto");
const {execFileSync} = require("node:child_process");
const {prepare} = require("../tools/prepare-history-identity-production");

const root = path.join(__dirname,"..");
const modulePath = "functions/nap-history-identity-production.js";
const source = fs.readFileSync(path.join(root,modulePath),"utf8");
const account = role => ({status:"active",capabilities:{[role]:true}});

function fixture(env) {
  class HttpsError extends Error {
    constructor(code,message) { super(message); this.code = code; }
  }
  const now = Math.floor(Date.now()/1000);
  const calls = [];
  const sessionId = "a".repeat(32);
  const sessionKeys = new Map(["national","region"].map(uid=>[
    createHash("sha256").update(uid+":"+sessionId).digest("hex"),uid
  ]));
  const db = {collection(name) {
    return {doc(id) { return {get:async()=>{
      calls.push(name);
      if (name === "users") return {exists:true,data:()=>id === "national" ? account("engagements.national.manage") : account("engagements.region.manage")};
      return {exists:sessionKeys.has(id),data:()=>({uid:sessionKeys.get(id),authTime:now*1000,lastActivityAt:Date.now()})};
    }}; }};
  }};
  let verifyReservations;
  const modules = {
    "firebase-admin/app":{getApps:()=>[{}],initializeApp(){throw Error("Unexpected real SDK initialization");}},
    "firebase-admin/firestore":{getFirestore:()=>db},
    "firebase-functions/params":{defineSecret(name) {assert.equal(name,"LIVEPALMES_NAP_PASSWORD");return {value:()=>"synthetic-only"};}},
    "firebase-functions/v2/https":{HttpsError,onCall:(options,call)=>({options,call})},
    "./portal-session":require("../functions/portal-session"),
    "./current-access-profile":require("../functions/current-access-profile"),
    "./nap-history-identity-review":require("../functions/nap-history-identity-review"),
    "./nap-portal-pool":{portalPool() {calls.push("store");return {}; }},
    "./nap-history-native-links":{assertNoPendingNativeMerges(received,ids){assert.equal(received,db);calls.push("reservations");assert.deepEqual(ids,[12,13]);}},
    "./nap-history-identity-store":{createHistoryIdentityStore(pool,options){assert.equal(typeof options.assertNativeReservations,"function");verifyReservations=options.assertNativeReservations;return {search:async()=>({swimmers:[]})};}}
  };
  const exports = {};
  vm.runInNewContext(source,{exports,process:{env}, require(name) {
    assert.ok(Object.hasOwn(modules,name),name);
    return modules[name];
  }});
  const request = (uid, operation, data={})=>({auth:{uid,token:{auth_time:now}},data:{operation,...data,_portalSession:sessionId}});
  return {exports,calls,request,verifyReservations:ids=>verifyReservations(ids)};
}

async function validateGuards() {
  for (const project of ["livepalmes-test", "other", undefined])
    assert.throws(()=>fixture({GCLOUD_PROJECT:project}), /réservé au projet/);
  assert.throws(()=>fixture({GCLOUD_PROJECT:"livepalmes",LIVEPALMES_HISTORY_IDENTITY_WRITES:"yes"}), /Activation/);
  const {exports,calls,request,verifyReservations} = fixture({GCLOUD_PROJECT:"livepalmes"});
  assert.deepEqual(Object.keys(exports),["manageNapHistoryIdentity"]);
  const {call} = exports.manageNapHistoryIdentity;
  await assert.rejects(call({data:{operation:"confirm"}}),{code:"unauthenticated"});
  assert.deepEqual(calls,[]);
  await assert.rejects(call(request("region","confirm")),{code:"permission-denied"});
  const token = "c".repeat(64);
  await assert.rejects(call(request("national","confirm",{token})),{code:"failed-precondition"});
  await assert.rejects(call(request("national","undo",{token})),{code:"failed-precondition"});
  assert.ok(!calls.includes("store"));
  assert.deepEqual(await call(request("national","search",{type:"history",query:"Fictive"})),{swimmers:[]});
  assert.equal(calls.filter(item=>item === "store").length,1);
  assert.equal(calls.filter(item=>item === "users").length,4,"One authoritative profile read per valid session");
  assert.ok(!calls.includes("reservations"));verifyReservations([12,13]);assert.equal(calls.filter(item=>item==="reservations").length,1);
  const enabled = fixture({GCLOUD_PROJECT:"livepalmes",LIVEPALMES_HISTORY_IDENTITY_WRITES:"true"});
  await assert.rejects(enabled.exports.manageNapHistoryIdentity.call(enabled.request("national","confirm")),/Vérifie l’aperçu/);
  assert.ok(!enabled.calls.includes("store"));
}

function validatePackage() {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(),"livepalmes-history-production-"));
  try {
    const destination = path.join(directory,"staging");
    const tool = path.join(root,"tools","prepare-history-identity-production.js");
    assert.throws(()=>execFileSync(process.execPath,[tool,root,destination,"false"],{
      env:{...process.env,TARGET_FIREBASE_PROJECT:"livepalmes-test"},stdio:"pipe"
    }), /Cible PROD explicite/);
    execFileSync(process.execPath,[tool,root,destination,"false"],{
      env:{...process.env,TARGET_FIREBASE_PROJECT:"livepalmes"},stdio:"pipe"
    });
    const functions = path.join(destination,"functions");
    assert.equal(fs.readFileSync(path.join(destination,"selector.txt"),"utf8"),"functions:manageNapHistoryIdentity\n");
    assert.match(fs.readFileSync(path.join(functions,".env.livepalmes"),"utf8"),/^LIVEPALMES_HISTORY_IDENTITY_WRITES=false$/m);
    assert.ok(!fs.existsSync(path.join(functions,"backend-index.js")));
    const manifestFile = path.join(directory,"manifest.json");
    execFileSync(process.execPath,[path.join(root,"functions","node_modules","firebase-functions","lib","bin","firebase-functions.js")],{
      cwd:functions,env:{...process.env,FUNCTIONS_MANIFEST_OUTPUT_PATH:manifestFile,GCLOUD_PROJECT:"livepalmes",
        LIVEPALMES_HISTORY_IDENTITY_WRITES:"false",NODE_PATH:path.join(root,"functions","node_modules")},stdio:"pipe"
    });
    const manifest = JSON.parse(fs.readFileSync(manifestFile,"utf8"));
    assert.deepEqual(Object.keys(manifest.endpoints),["manageNapHistoryIdentity"]);
    const endpoint = manifest.endpoints.manageNapHistoryIdentity;
    assert.deepEqual(endpoint.secretEnvironmentVariables.map(secret=>secret.key),["LIVEPALMES_NAP_PASSWORD"]);
    assert.equal(endpoint.timeoutSeconds,90);
    assert.equal(endpoint.concurrency,2);
    assert.equal(endpoint.maxInstances,1);
  } finally {
    fs.rmSync(directory,{recursive:true,force:true});
  }
}

validateGuards().then(()=>{
  validatePackage();
  console.log("Le paquet PROD expose uniquement le service des identités, avec session nationale et écritures désactivées.");
}).catch(error=>{console.error(error);process.exitCode=1;});
