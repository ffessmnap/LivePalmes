"use strict";

const fs = require("node:fs");
const path = require("node:path");
const {execFileSync} = require("node:child_process");
const {LOTS, activeLotFunctions} = require("./firebase-test-backend-lots");
const historyIdentityTestSource = require("./history-identities-test-entry");

const root = path.join(__dirname,"..");
const historyIdentityTestFunctions = Object.freeze(["initializeNapHistoryIdentityTest", "manageNapHistoryIdentity"]);

function historyIdentityBackend(source) {
  const marker = "exports.listEngagementNationalClubs = ";
  if (source.split(marker).length !== 2 || historyIdentityTestFunctions.some(name=>source.includes(`exports.${name}`)))
    throw new Error("Source commune inattendue pour le lot des identités TEST.");
  const fragment = source.includes("\r\n") ? historyIdentityTestSource.replaceAll("\n","\r\n") : historyIdentityTestSource;
  return source.replace(marker,()=>fragment+marker);
}

function prepare() {
  const sharedNames = new Set(Object.values(LOTS).flat());
  if (process.env.TARGET_FIREBASE_PROJECT !== "livepalmes-test" ||
      historyIdentityTestFunctions.some(name=>sharedNames.has(name)))
    throw new Error("Périmètre du lot des identités TEST invalide.");

  // Keep the existing NAP builder and secret binding. The dedicated entry
  // point is the only one that exports the two TEST identities functions.
  execFileSync(process.execPath,[path.join(__dirname,"prepare-firebase-test-functions.js"),"nap"],{cwd:root});
  const directory = path.join(root,".firebase-test-functions","functions");
  const file = path.join(directory,"index.js");
  const source = fs.readFileSync(file,"utf8");
  const assignment = `const names = ${JSON.stringify(activeLotFunctions("nap"),null,2)};`;
  if (source.split(assignment).length !== 2) throw new Error("Point d’entrée NAP TEST inattendu.");
  const backend = path.join(directory,"backend-index.js");
  fs.writeFileSync(backend,historyIdentityBackend(fs.readFileSync(backend,"utf8")));
  fs.writeFileSync(file,source.replace(assignment,`const names = ${JSON.stringify(historyIdentityTestFunctions,null,2)};`));
  process.stdout.write(historyIdentityTestFunctions.join(",")+"\n");
}

if (require.main === module) prepare();
module.exports = {historyIdentityTestFunctions, historyIdentityTestSource, historyIdentityBackend};
