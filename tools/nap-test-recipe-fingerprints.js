"use strict";

const fs = require("node:fs");
const { execFileSync } = require("node:child_process");
const engine = require("./release-test-function-fingerprints");
const history = require("./prepare-history-identities-test-functions");

const candidate = process.argv[2];
const inventory = JSON.parse(fs.readFileSync(0, "utf8"));
const current = engine.snapshot(process.cwd(), candidate);
const recipeBaseline = "8a4fcdf9e446abdb423fa5b92c214e801b7a2032";
const modulePath = "functions/nap-connection.js";
const compatibilityPaths = ["functions/nap-competition-create.js", "functions/nap-course-addition.js", "functions/nap-open-water-reference-addition.js",
  "functions/nap-direct-store.js", "functions/nap-team-leader-state.js", "functions/nap-team-leader-create.js", "functions/nap-team-leader-change.js",
  "functions/nap-dtn-source-stamp.js", "functions/nap-import-write.js", "functions/nap-competition-documents.js",
  "functions/nap-competition-document-delete.js", "functions/nap-featured-documents.js", "functions/nap-import-deletion.js",
  "functions/nap-import-status-results.js", "functions/nap-dtn-season-service.js", "functions/nap-dtn-service-proof.js",
  "functions/nap-public-privacy.js", "functions/nap-open-water-reference-backup.js", "functions/nap-dtn-source.js",
  "functions/nap-club-qualification-evidence.js"];
const dedicated = new Set(history.historyIdentityTestFunctions);
const historySourcePaths = ["tools/history-identities-test-entry.js", "tools/prepare-history-identities-test-functions.js"];
const git = args => execFileSync("git", args, { encoding: "utf8" }).trim();
const analyse = (snapshot, isDedicated) => engine.analyse(isDedicated ? { ...snapshot, source: history.historyIdentityBackend(snapshot.source) } : snapshot);
const desired = [analyse(current, false), analyse(current, true)];
const origins = new Map();
const result = {};

for (const item of inventory) {
  if (!/^[a-f0-9]{40}$/.test(item.commit)) throw new Error("Origine TEST non attestee : " + item.name);
  const isDedicated = dedicated.has(item.name);
  const key = `${item.commit}/${isDedicated}`;
  if (!origins.has(key)) {
    const old = engine.snapshot(process.cwd(), item.commit);
    if (isDedicated && historySourcePaths.some(file => git(["rev-parse", `${item.commit}:${file}`]) !== git(["rev-parse", `${candidate}:${file}`]))) {
      throw new Error("Generateur Historique TEST different de la recette : " + item.name);
    }
    const connectionPatched = { ...old, files: { ...old.files, [modulePath]: current.files[modulePath] } };
    const analyses = [analyse(old, isDedicated), analyse(connectionPatched, isDedicated)];
    let patched = connectionPatched;
    for (const file of compatibilityPaths) {
      // Older retained archives can predate unrelated modules imported by the
      // candidate. Probe the actual dependency of every deployed function in
      // this origin using the old source and a changed digest before patching.
      if (item.commit !== recipeBaseline && item.commit !== candidate) {
        const previous = patched.files[file];
        if (!previous) { analyses.push(analyses.at(-1)); continue; }
        const probe = { ...patched, files: { ...patched.files, [file]: { ...previous, sha: "recipe-dependency-probe:" + previous.sha } } };
        const probeAnalysis = analyse(probe, isDedicated);
        const group = inventory.filter(row => row.commit === item.commit && dedicated.has(row.name) === isDedicated);
        if (!group.some(row => probeAnalysis.functions[row.name] !== analyses.at(-1).functions[row.name])) {
          analyses.push(analyses.at(-1)); continue;
        }
      }
      patched = { ...patched, files: { ...patched.files, [file]: current.files[file] } };
      analyses.push(analyse(patched, isDedicated));
    }
    origins.set(key, analyses);
  }
  const analyses = origins.get(key), [before, connectionOnly] = analyses, after = analyses.at(-1);
  const target = desired[isDedicated ? 1 : 0];
  if (!before.functions[item.name] || !after.functions[item.name] || !target.functions[item.name]) throw new Error("Fonction TEST inconnue : " + item.name);
  const depends = before.functions[item.name] !== connectionOnly.functions[item.name];
  const compatibilityChanged = compatibilityPaths.filter((file, i) => analyses[i + 1].functions[item.name] !== analyses[i + 2].functions[item.name]);
  result[item.name] = { changedByConnectionModule: depends, compatibilityModules: compatibilityChanged.map(file => file.slice("functions/".length)), candidateEquivalent: after.functions[item.name] === target.functions[item.name], originFingerprint: before.functions[item.name], patchedFingerprint: after.functions[item.name] };
}
process.stdout.write(JSON.stringify(result));
