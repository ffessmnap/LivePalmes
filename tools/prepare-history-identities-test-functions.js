"use strict";

const fs = require("node:fs");
const path = require("node:path");
const {execFileSync} = require("node:child_process");
const {LOTS, activeLotFunctions} = require("./firebase-test-backend-lots");

const root = path.join(__dirname,"..");
const historyIdentityTestFunctions = Object.freeze(["initializeNapHistoryIdentityTest", "manageNapHistoryIdentity"]);

function prepare() {
  const sharedNames = new Set(Object.values(LOTS).flat());
  if (process.env.TARGET_FIREBASE_PROJECT !== "livepalmes-test" ||
      historyIdentityTestFunctions.some(name=>sharedNames.has(name)))
    throw new Error("Périmètre du lot des identités TEST invalide.");

  // Keep the existing NAP builder and secret binding. The dedicated entry
  // point is the only one that exports the two TEST identities functions.
  execFileSync(process.execPath,[path.join(__dirname,"prepare-firebase-test-functions.js"),"nap"],{cwd:root});
  const file = path.join(root,".firebase-test-functions","functions","index.js");
  const source = fs.readFileSync(file,"utf8");
  const assignment = `const names = ${JSON.stringify(activeLotFunctions("nap"),null,2)};`;
  if (source.split(assignment).length !== 2) throw new Error("Point d’entrée NAP TEST inattendu.");
  fs.writeFileSync(file,source.replace(assignment,`const names = ${JSON.stringify(historyIdentityTestFunctions,null,2)};`));
  process.stdout.write(historyIdentityTestFunctions.join(",")+"\n");
}

if (require.main === module) prepare();
module.exports = {historyIdentityTestFunctions};
