"use strict";

const fs = require("node:fs"), path = require("node:path");
const {execFileSync} = require("node:child_process");
const assert = require("node:assert/strict");
const {checkedFiles, reservedPreviewPath, MULTISPORT_CONNECTED_ROUTE: ROUTE} = require("./check-hosting-payload");
const {prepare, PROJECT, DIRECTORY} = require("./prepare-test-hosting-config");
const {projectAndCandidate, externalArtifact, regularBytes, fileRecord, copyRecord, regularFiles,
  validateEntries, validateIndex, internalRepositoryPath, exactKeys, sha256, ASSET, SHA, COMMIT} = require("./multisport-preview-hosting");
const contract = require("./multisport-deployment/contract.json");

const DIST = "tools/multisport/.local/portal-connected-dist";
const STAGE = path.join(DIRECTORY, "multisport-connected-public");
const API = "/api/multisport/**";
const HEADERS = {
  "X-Robots-Tag": "noindex, nofollow",
  "Cache-Control": "no-store, max-age=0",
  "X-Content-Type-Options": "nosniff",
  "Referrer-Policy": "no-referrer",
  "Content-Security-Policy": "default-src 'none'; script-src 'self'; style-src 'self'; img-src 'self' data:; font-src 'self'; connect-src 'self' https://identitytoolkit.googleapis.com https://securetoken.googleapis.com; frame-ancestors 'none'; form-action 'none'; base-uri 'none'; object-src 'none'",
};
const contractSha = sha256(Buffer.from(JSON.stringify(Object.fromEntries(Object.keys(contract).sort().map(k => [k, contract[k]])))));

function assertBackend(proof, candidate) {
  assert(exactKeys(proof, ["schema", "project", "service", "candidate", "backendRun", "backendCandidate", "target", "sourceSha256", "contractSha256"])
    && proof.schema === 1 && proof.project === PROJECT && proof.service === contract.service && proof.candidate === candidate
    && Number.isSafeInteger(proof.backendRun) && proof.backendRun > 0 && COMMIT.test(proof.backendCandidate)
    && SHA.test(proof.sourceSha256) && proof.contractSha256 === contractSha, "Recu backend TEST non conforme");
  const target = proof.target;
  assert(exactKeys(target, ["name", "state", "revision", "updateTime", "commit"])
    && target.name === `projects/${PROJECT}/locations/europe-west1/functions/${contract.service}`
    && target.state === "ACTIVE" && target.commit === proof.backendCandidate && target.revision && target.updateTime,
  "Revision serveur TEST non conforme");
}
function appEntries(entries) {
  validateEntries(entries, true);
  assert(entries.every(e => e.name === "index.html" || ASSET.test(e.name)), "Le build connecte ne doit inclure aucune donnee");
}
function pack(root, project, candidate, directory, proofFile, tooling = root) {
  root = projectAndCandidate(root, project, candidate);
  directory = externalArtifact(root, directory);
  assert(!fs.existsSync(directory), "Artefact deja present");
  const backend = JSON.parse(fs.readFileSync(proofFile, "utf8"));
  assertBackend(backend, candidate);
  const build = path.join(root, DIST);
  const names = regularFiles(build);
  assert(names.includes("connected.html") && names.every(name => name === "connected.html" || ASSET.test(name)), "Build connecte hors format");
  const nap = checkedFiles(root, tooling).filter(name => !internalRepositoryPath(name)).map(name => fileRecord(root, name));
  validateEntries(nap);
  fs.mkdirSync(directory);
  const appRoot = path.join(directory, ROUTE);
  fs.mkdirSync(appRoot);
  for (const name of names) {
    if (name === "connected.html") fs.writeFileSync(path.join(appRoot, "index.html"), regularBytes(build, name), {flag: "wx"});
    else copyRecord(build, appRoot, fileRecord(build, name));
  }
  const app = regularFiles(appRoot).map(name => fileRecord(appRoot, name));
  appEntries(app);
  validateIndex(appRoot, app);
  const config = regularBytes(root, "firebase.json");
  const manifest = {schema: 1, project, candidate, route: `/${ROUTE}/`, configurationSha256: sha256(config), nap, app, backend};
  const bytes = Buffer.from(JSON.stringify(manifest, null, 2) + "\n");
  fs.writeFileSync(path.join(directory, "manifest.json"), bytes, {flag: "wx"});
  const {listFiles} = require(path.resolve(tooling, "tests/firestore-rules/node_modules/firebase-tools/lib/listFiles"));
  assert.deepEqual(listFiles(directory, JSON.parse(config).hosting.ignore).filter(reservedPreviewPath).sort(),
    app.map(e => ROUTE + "/" + e.name).sort());
  return {project, candidate, manifestSha256: sha256(bytes), napFiles: nap.length, connectedFiles: app.length, backendRun: backend.backendRun};
}

function stage(root, project, candidate, directory, expectedSha) {
  root = projectAndCandidate(root, project, candidate);
  directory = externalArtifact(root, directory);
  assert(fs.realpathSync(directory) === directory && SHA.test(expectedSha), "Artefact invalide");
  const bytes = regularBytes(directory, "manifest.json");
  assert.equal(sha256(bytes), expectedSha, "Manifeste modifie");
  const m = JSON.parse(bytes);
  assert(exactKeys(m, ["schema", "project", "candidate", "route", "configurationSha256", "nap", "app", "backend"])
    && m.schema === 1 && m.project === project && m.candidate === candidate && m.route === `/${ROUTE}/`, "Manifeste hors candidat");
  assertBackend(m.backend, candidate);
  assert.equal(m.configurationSha256, sha256(regularBytes(root, "firebase.json")), "Configuration racine differente");
  validateEntries(m.nap);
  appEntries(m.app);
  assert.deepEqual(regularFiles(directory), ["manifest.json", ...m.app.map(e => `${ROUTE}/${e.name}`)].sort());
  const appRoot = path.join(directory, ROUTE);
  validateIndex(appRoot, m.app);
  const tracked = new Set(execFileSync("git", ["ls-files", "-z"], {cwd: root, encoding: "utf8", maxBuffer: 16 * 1024 * 1024}).split("\0"));
  assert(m.nap.every(e => tracked.has(e.name)), "Fichier NAP non suivi");
  const normal = prepare(root, project);
  const publicRoot = path.join(root, STAGE);
  assert(!fs.existsSync(publicRoot), "Racine connectee deja presente");
  fs.mkdirSync(publicRoot);
  for (const e of m.nap) copyRecord(root, publicRoot, e);
  for (const e of m.app) copyRecord(appRoot, path.join(publicRoot, ROUTE), e);
  assert.deepEqual(regularFiles(publicRoot), [...m.nap.map(e => e.name), ...m.app.map(e => `${ROUTE}/${e.name}`)].sort());
  const configPath = path.join(root, normal.configuration);
  const config = JSON.parse(fs.readFileSync(configPath));
  config.hosting.public = publicRoot;
  config.hosting.rewrites.push({source: API, function: {functionId: contract.service, region: contract.region}});
  for (const source of ["/" + ROUTE, "/" + ROUTE + "/**"]) {
    config.hosting.headers.push({source, headers: Object.entries(HEADERS).map(([key, value]) => ({key, value}))});
  }
  config.hosting.headers.push({source: API, headers: [{key:"Cache-Control", value:"private, no-store"}, {key:"X-Content-Type-Options", value:"nosniff"}]});
  fs.writeFileSync(configPath, JSON.stringify(config, null, 2) + "\n");
  assert.equal(sha256(regularBytes(root, "firebase.json")), m.configurationSha256);
  return {project, candidate, configuration: normal.configuration, route: m.route, manifestSha256: expectedSha,
    napFiles: m.nap.length, connectedFiles: m.app.length, backendRun: m.backend.backendRun};
}

function artifactName(candidate, attempt) {
  assert(COMMIT.test(candidate) && /^[1-9][0-9]*$/.test(String(attempt)));
  return `multisport-connected-preview-${candidate}-${attempt}`;
}
function verifyArtifact(metadata, {id, digest, candidate, attempt, run}) {
  assert(/^[1-9][0-9]*$/.test(id) && /^[1-9][0-9]*$/.test(run) && SHA.test(digest));
  assert(String(metadata.id) === id && metadata.name === artifactName(candidate, attempt) && metadata.expired === false
    && String(metadata.workflow_run?.id) === run && metadata.digest === `sha256:${digest}`, "Artefact connecte non authentifie");
}
module.exports = {pack, stage, artifactName, verifyArtifact, ROUTE, DIST, STAGE, HEADERS, API};
if (require.main === module) {
  try {
    const [mode, project, candidate, directory, extra] = process.argv.slice(2);
    const root = path.resolve(__dirname, "..");
    if (mode === "pack" && process.argv.length === 7) console.log(JSON.stringify(pack(root, project, candidate, directory, extra)));
    else if (mode === "stage" && process.argv.length === 7) console.log(JSON.stringify(stage(root, project, candidate, directory, extra)));
    else if (mode === "verify-artifact" && process.argv.length === 3) {
      const {GITHUB_REPOSITORY, GITHUB_SHA, GITHUB_RUN_ATTEMPT, GITHUB_RUN_ID, MULTISPORT_ARTIFACT_ID: id, MULTISPORT_ARTIFACT_DIGEST: digest} = process.env;
      assert(GITHUB_REPOSITORY === "ffessmnap/LivePalmes" && /^[1-9][0-9]*$/.test(id || ""));
      const metadata = JSON.parse(execFileSync("gh", ["api", `repos/${GITHUB_REPOSITORY}/actions/artifacts/${id}`], {encoding:"utf8"}));
      verifyArtifact(metadata, {id, digest, candidate:GITHUB_SHA, attempt:GITHUB_RUN_ATTEMPT, run:GITHUB_RUN_ID});
    } else throw Error("Usage: pack|stage project candidate artifact proof; verify-artifact");
  } catch (error) {console.error(error.message);process.exitCode = 1;}
}
