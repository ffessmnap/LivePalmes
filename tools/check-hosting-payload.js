"use strict";
const fs = require("node:fs");
const path = require("node:path");
const { execFileSync } = require("node:child_process");
const MULTISPORT_PREVIEW_ROUTE = "multisport-demo";
const MULTISPORT_CONNECTED_ROUTE = "multisport-test";
function reservedPreviewPath(file) {
  const [first, second] = file.replaceAll("\\", "/").toLowerCase().split("/");
  return first === MULTISPORT_PREVIEW_ROUTE || first === MULTISPORT_CONNECTED_ROUTE
    || (first === "api" && second === "multisport");
}
function assertOrdinaryPreviewAbsent(root) {
  const names = fs.readdirSync(root);
  const api = names.find(name => name.toLowerCase() === "api");
  const nested = api && fs.statSync(path.join(root, api)).isDirectory()
    && fs.readdirSync(path.join(root, api)).some(name => reservedPreviewPath(api + "/" + name));
  if (names.some(reservedPreviewPath) || nested) {
    throw new Error("Route reservee a l'apercu Multisport : publication ordinaire bloquee");
  }
  const config = JSON.parse(fs.readFileSync(path.join(root, "firebase.json"), "utf8"));
  for (const hosting of Array.isArray(config.hosting) ? config.hosting : [config.hosting]) {
    if ([...(hosting.rewrites || []), ...(hosting.redirects || [])].some(rule =>
      (typeof rule.source === "string" && reservedPreviewPath(rule.source.replace(/^\/+/, "")))
      || rule.function?.functionId === "multisportReadTest")) {
      throw new Error("Route serveur Multisport reservee au canal TEST");
    }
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
module.exports = { check, checkedFiles, reservedPreviewPath, assertOrdinaryPreviewAbsent, MULTISPORT_PREVIEW_ROUTE, MULTISPORT_CONNECTED_ROUTE };
if (require.main === module) check(process.argv[2] || ".", process.argv[3]);
