"use strict";

// Keep the sealed legacy engine intact. Its common hash includes the TEST-only
// export list, which the reviewed production preparer never reads.
const crypto = require("node:crypto");
const { execFileSync } = require("node:child_process");
const legacy = require("./release-function-fingerprints");
const { snapshot } = require("./release-test-function-fingerprints");

const registryPath = "tools/firebase-test-backend-lots.js";
const priorBlob = "5c9357a0c2d2cbc31d42805316c3648bb798b33d";
const reviewedBlob = "499cc562e1a18f6309e00091a8fa0966f7dfbb6d";
const preparer = "1f06e059d7b9379915d12f9a84f8f3d418232a35";
const hash = text => crypto.createHash("sha256").update(text).digest("hex");
const blobId = text => crypto.createHash("sha1").update("blob " + Buffer.byteLength(text) + "\0").update(text).digest("hex");

function compare(input, priorRegistry) {
  if (input.productionPreparer !== preparer || !input.registry.known ||
      blobId(input.registrySource) !== reviewedBlob || blobId(priorRegistry) !== priorBlob)
    throw new Error("Transition du registre TEST non qualifiée pour PROD");
  function calculate(registry) {
    const tree = [...input.common, registryPath + ":" + hash(legacy.retirementRegistrySignature(registry))].sort();
    return legacy.fingerprints(input.source, tree, input.files).functions;
  }
  return { raw: calculate(input.registrySource), qualified: calculate(priorRegistry) };
}

if (require.main === module) {
  const [root, sha] = process.argv.slice(2);
  const priorRegistry = execFileSync("git", ["cat-file", "blob", priorBlob], { cwd: root, encoding: "utf8" });
  console.log(JSON.stringify(compare(snapshot(root, sha, { production: true }), priorRegistry)));
}
module.exports = { compare };
