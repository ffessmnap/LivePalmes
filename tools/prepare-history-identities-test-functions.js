"use strict";

const fs = require("node:fs");
const path = require("node:path");
const {execFileSync} = require("node:child_process");
const {ALL_SAFE_LOTS, activeLotFunctions} = require("./firebase-test-backend-lots");

const lot = "history-identities";
const root = path.join(__dirname,"..");
const names = activeLotFunctions(lot);
if (ALL_SAFE_LOTS.includes(lot) ||
    names.join(",") !== "initializeNapHistoryIdentityTest,manageNapHistoryIdentity" ||
    process.env.TARGET_FIREBASE_PROJECT !== "livepalmes-test")
  throw new Error("Périmètre du lot des identités TEST invalide.");

// Use the existing NAP builder and its existing secret binding. Only the
// generated entry point of this dedicated lot exports the two identities functions.
execFileSync(process.execPath,[path.join(__dirname,"prepare-firebase-test-functions.js"),"nap"],{cwd:root});
const file = path.join(root,".firebase-test-functions","functions","index.js");
const source = fs.readFileSync(file,"utf8");
const assignment = `const names = ${JSON.stringify(activeLotFunctions("nap"),null,2)};`;
if (source.split(assignment).length !== 2) throw new Error("Point d’entrée NAP TEST inattendu.");
fs.writeFileSync(file,source.replace(assignment,`const names = ${JSON.stringify(names,null,2)};`));
process.stdout.write(names.join(",")+"\n");
