"use strict";

// Keep the sealed engines intact. This service is prepared outside the common
// Functions index and has no ordinary publication eligibility.
const crypto = require("node:crypto");
const { execFileSync } = require("node:child_process");
const { moduleGraph } = require("./release-function-fingerprints");
const { snapshot } = require("./release-test-function-fingerprints");

const entry = "functions/nap-history-identity-production.js";
const prepare = "tools/prepare-history-identity-production.js";
const name = "manageNapHistoryIdentity";

function fromGit(root, sha) {
  const { files, common } = snapshot(root, sha, { production: true });
  const packages = common.filter(row => /\tfunctions\/package(?:-lock)?\.json$/.test(row));
  if (!files[entry] || packages.length !== 2) throw new Error("Source autonome des identités incomplète");
  const preparation = execFileSync("git", ["rev-parse", sha + ":" + prepare], { cwd: root, encoding: "utf8" }).trim();
  const inputs = ["history-identity-standalone-v1", moduleGraph(files).signature([entry]), packages, preparation];
  return { [name]: crypto.createHash("sha256").update(JSON.stringify(inputs)).digest("hex") };
}

if (require.main === module) console.log(JSON.stringify(fromGit(process.argv[2], process.argv[3])));
module.exports = { fromGit };
