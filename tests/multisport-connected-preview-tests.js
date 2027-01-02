"use strict";
const assert = require("node:assert/strict"), fs = require("node:fs"), os = require("node:os"), path = require("node:path");
const {execFileSync} = require("node:child_process");
const {checkedFiles, assertOrdinaryPreviewAbsent} = require("../tools/check-hosting-payload");
const connected = require("../tools/multisport-connected-preview");
const {sha256} = require("../tools/multisport-preview-hosting");
const contract = require("../tools/multisport-deployment/contract.json");
const {listFiles} = require("./firestore-rules/node_modules/firebase-tools/lib/listFiles");
const tooling = path.resolve(__dirname,".."), original = fs.readFileSync(path.join(tooling,"firebase.json"));
const temp = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(),"connected-preview-"))), root=path.join(temp,"repo"), artifact=path.join(temp,"artifact");
function write(dir,name,bytes) { const file=path.join(dir,name); fs.mkdirSync(path.dirname(file),{recursive:true});fs.writeFileSync(file,bytes); }
function git(...args){return execFileSync("git",args,{cwd:root,encoding:"utf8"}).trim();}
try {
  fs.mkdirSync(root); git("init","--quiet"); write(root,"firebase.json",original); write(root,"direct.html","direct");
  git("add",".");git("-c","user.name=Fixture","-c","user.email=fixture@example.invalid","commit","-qm","fixture");
  const candidate=git("rev-parse","HEAD"), build=path.join(root,connected.DIST), js="assets/index-Abcd1234.js", css="assets/index-Abcd1234.css";
  write(build,"connected.html",`<script type="module" src="./${js}"></script><link rel="stylesheet" href="./${css}">`);
  write(build,js,"console.log('fixture');");write(build,css,"body{color:black}");
  const proof={schema:1,project:"livepalmes-test",service:contract.service,candidate,backendRun:42,backendCandidate:"a".repeat(40),
    target:{name:"projects/livepalmes-test/locations/europe-west1/functions/multisportReadTest",state:"ACTIVE",revision:"rev",updateTime:"now",commit:"a".repeat(40)},
    sourceSha256:"b".repeat(64),contractSha256:sha256(Buffer.from(JSON.stringify(Object.fromEntries(Object.keys(contract).sort().map(k=>[k,contract[k]])))))};
  const proofFile=path.join(temp,"proof.json");fs.writeFileSync(proofFile,JSON.stringify(proof));
  assert.throws(()=>connected.pack(root,"livepalmes",candidate,artifact,proofFile,tooling));
  write(root,"multisport-test/index.html","unexpected");assert.throws(()=>assertOrdinaryPreviewAbsent(root));
  fs.rmSync(path.join(root,"multisport-test"),{recursive:true});write(root,"api/multisport/directory","unexpected");assert.throws(()=>checkedFiles(root,tooling));
  fs.rmSync(path.join(root,"api"),{recursive:true});
  const changed=JSON.parse(original);changed.hosting.rewrites.push({source:"/api/multisport/**",function:{functionId:contract.service,region:contract.region}});
  write(root,"firebase.json",JSON.stringify(changed));assert.throws(()=>assertOrdinaryPreviewAbsent(root));write(root,"firebase.json",original);
  write(build,"assets/secret-data-Abcd1234.json","{}");assert.throws(()=>connected.pack(root,"livepalmes-test",candidate,artifact,proofFile,tooling),/hors format/);
  fs.unlinkSync(path.join(build,"assets/secret-data-Abcd1234.json"));
  fs.writeFileSync(proofFile,JSON.stringify({...proof,project:"livepalmes"}));assert.throws(()=>connected.pack(root,"livepalmes-test",candidate,artifact,proofFile,tooling));
  fs.writeFileSync(proofFile,JSON.stringify(proof));
  const receipt=connected.pack(root,"livepalmes-test",candidate,artifact,proofFile,tooling);
  assert.equal(receipt.connectedFiles,3);assert.equal(receipt.backendRun,42);
  assert.throws(()=>connected.stage(root,"livepalmes-test",candidate,artifact,"0".repeat(64)));
  const staged=connected.stage(root,"livepalmes-test",candidate,artifact,receipt.manifestSha256);
  const config=JSON.parse(fs.readFileSync(path.join(root,staged.configuration)));
  assert.deepEqual(config.hosting.rewrites.pop(),{source:"/api/multisport/**",function:{functionId:"multisportReadTest",region:"europe-west1"}});
  assert.deepEqual(config.hosting.rewrites,JSON.parse(original).hosting.rewrites);
  assert.equal(config.hosting.site,"livepalmes-test");assert.equal(config.functions,undefined);
  assert.deepEqual(listFiles(config.hosting.public,config.hosting.ignore).sort(),["direct.html",`multisport-test/${css}`,`multisport-test/${js}`,"multisport-test/index.html"].sort());
  assert(fs.readFileSync(path.join(root,"firebase.json")).equals(original));
  assert.deepEqual(checkedFiles(root,tooling),["direct.html"]);
  const workflow=require("./firestore-rules/node_modules/yaml").parse(fs.readFileSync(path.join(tooling,".github/workflows/livepalmes-verification-preview.yml"),"utf8"));
  const backend=require("./firestore-rules/node_modules/yaml").parse(fs.readFileSync(path.join(tooling,".github/workflows/livepalmes-multisport-test-service.yml"),"utf8"));
  assert(workflow.jobs.multisport_preview_build.if.includes("!= contains"));
  const deploy=workflow.jobs.apercu.steps.find(step=>step.name==="Publier le canal connecte TEST sans modifier Auth");
  assert(deploy.run.includes("--no-authorized-domains") && deploy.run.includes("multisport-pr-$PR_NUMBER"));
  assert.equal(workflow.jobs.apercu.environment,"firebase-preview");
  assert.equal(backend.jobs.protected_test.environment,"firebase-test");
  assert(!backend.jobs.package.environment && !JSON.stringify(backend.jobs.package).includes("secrets."));
  assert(backend.jobs.package.if.includes("refs/heads/main"));
  console.log("Connected TEST: native payload kept, isolated route and server receipt, no Auth update or PROD selection.");
} finally {assert.equal(fs.realpathSync(temp),temp);fs.rmSync(temp,{recursive:true,force:true});}
