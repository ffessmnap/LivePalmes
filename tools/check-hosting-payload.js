"use strict";
const fs = require("node:fs");
const path = require("node:path");
const { execFileSync } = require("node:child_process");
const MULTISPORT_PREVIEW_ROUTE = "multisport-demo";
function reservedPreviewPath(file) {
  return file.replaceAll("\\", "/").split("/")[0].toLowerCase() === MULTISPORT_PREVIEW_ROUTE;
}
function assertOrdinaryPreviewAbsent(root) {
  if (fs.readdirSync(root).some(reservedPreviewPath)) {
    throw new Error("Route reservee a l'apercu Multisport : publication ordinaire bloquee");
  }
}
function checkedFiles(root, tooling = root) {
  root = fs.realpathSync(path.resolve(root));
  assertOrdinaryPreviewAbsent(root);
  const { listFiles } = require(path.resolve(tooling, "tests/firestore-rules/node_modules/firebase-tools/lib/listFiles"));
  const config = JSON.parse(fs.readFileSync(path.join(root, "firebase.json"), "utf8"));
  const hosting = Array.isArray(config.hosting) ? config.hosting : [config.hosting];
  const tracked = new Set(execFileSync("git", ["ls-files", "-z"], {cwd:root,encoding:"utf8",maxBuffer:16 * 1024 * 1024}).split("\0").filter(Boolean));
  const allowed = new Set();
  if ([...tracked].some(reservedPreviewPath)) {
    throw new Error("Route reservee a l'apercu Multisport : publication ordinaire bloquee");
  }
  for (const item of hosting) {
    const publicDir = path.resolve(root, item.public);
    if (publicDir !== root) throw new Error("Racine Hosting inattendue : revue requise");
    for (const file of listFiles(publicDir, item.ignore)) {
      const actual = fs.realpathSync(path.join(publicDir, file));
      if (!tracked.has(file) || /(^|\/)gha-creds-|credentials|service.account.*\.json$/i.test(file) || !actual.startsWith(root + path.sep)) {
        throw new Error("Fichier temporaire, sensible ou non suivi dans Hosting : publication bloquee");
      }
      allowed.add(file);
    }
  }
  return [...allowed].sort();
}
function check(root, tooling = root) {
  checkedFiles(root, tooling);
  console.log("Hosting : seuls les fichiers suivis et autorises seront publies.");
}
module.exports = { check, checkedFiles, reservedPreviewPath, assertOrdinaryPreviewAbsent, MULTISPORT_PREVIEW_ROUTE };
if (require.main === module) check(process.argv[2] || ".", process.argv[3]);
