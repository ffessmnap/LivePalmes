"use strict";

const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { execFileSync } = require("node:child_process");
const { listFiles } = require("./firestore-rules/node_modules/firebase-tools/lib/listFiles");
const { Config } = require("./firestore-rules/node_modules/firebase-tools/lib/config");
const { checkedFiles } = require("../tools/check-hosting-payload");
const { prepare, configuration } = require("../tools/prepare-test-hosting-config");
const { pack, stage, verifyArtifactMetadata, artifactName, ROUTE, DIST, STAGE, DEMO_HEADERS } = require("../tools/multisport-preview-hosting");

const tooling = path.resolve(__dirname, "..");
const original = fs.readFileSync(path.join(tooling, "firebase.json"));
const temp = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "multisport-preview-")));
const root = path.join(temp, "repo");
const artifact = path.join(temp, "artifact");
const fixture = "assets/demo-data.generated-Abcd1234.json";
const project = "livepalmes-test";
function write(directory, relative, contents) {
  const file = path.join(directory, relative);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, contents);
}
function git(...args) {
  return execFileSync("git", args, { cwd: root, encoding: "utf8" }).trim();
}
function sample(id) {
  return { schema: "club/v1", clubId: id, version: "1", identity: { officialName: "Club simulé test",
    shortName: "F1", countryCode: "FR", territoryId: "101", city: "Ville fictive", logoRef: null },
  contacts: { streetAddress: null, postalCode: null, generalEmail: null, phone: null, website: null },
  visibility: {}, structureStatus: "active", affiliationStatus: "active",
  registrations: [{ sourceSystem: "R03-fixtures", evidenceRef: null }], sourceReferences: [], disciplines: [] };
}

try {
  fs.mkdirSync(root);
  git("init", "--quiet");
  write(root, "firebase.json", original);
  write(root, "index.html", "Server rewrite");
  write(root, "direct.html", "Ordinary Direct\n");
  write(root, "assets/empty.css", "");
  write(root, ".github/workflows/synthetic.yml", "name: Internal workflow fixture");
  git("add", ".");
  git("-c", "user.name=Fixture", "-c", "user.email=fixture@example.invalid", "commit", "-qm", "test");
  const candidate = git("rev-parse", "HEAD");
  const source = path.join(root, DIST);
  const js = "assets/index-Abcd1234.js";
  const css = "assets/index-Abcd1234.css";
  write(source, "index.html", `<script type="module" src="./${js}"></script><link rel="stylesheet" href="./${css}">`);
  write(source, js, "console.log('fiction');");
  write(source, css, "body{color:black}");
  const snapshot = { clubs: [sample("9007199254740993"), sample("9007199254740994")],
    blockedClubId: "9007199254740993", pspOnlyClubId: "9007199254740994" };
  write(source, fixture, JSON.stringify(snapshot));

  const ordinary = checkedFiles(root, tooling);
  const publicNap = ["assets/empty.css", "direct.html"];
  assert.deepEqual(ordinary, [".github/workflows/synthetic.yml", ...publicNap]);
  assert.throws(() => pack(root, "livepalmes", candidate, artifact, tooling), /seul projet/);
  assert.throws(() => pack(root, project, "0".repeat(40), artifact, tooling), /Checkout/);
  write(root, "direct.html", "Changed after checkout");
  assert.throws(() => pack(root, project, candidate, artifact, tooling), /modifies depuis/);
  git("checkout", "--", "direct.html");
  assert.throws(() => pack(root, project, candidate, path.join(root, "artifact"), tooling), /hors de la racine/);
  write(root, `${ROUTE}/index.html`, "Accidental preview");
  assert.throws(() => checkedFiles(root, tooling), /Route reservee/);
  assert.throws(() => prepare(root, project), /Route reservee/);
  fs.rmSync(path.join(root, ROUTE), { recursive: true });
  write(source, "assets/private.json", "{}");
  assert.throws(() => pack(root, project, candidate, artifact, tooling), /hors format Vite/);
  fs.unlinkSync(path.join(source, "assets/private.json"));
  snapshot.clubs[0].contacts.generalEmail = "real-looking@example.com";
  write(source, fixture, JSON.stringify(snapshot));
  assert.throws(() => pack(root, project, candidate, artifact, tooling), /hors fixtures/);
  snapshot.clubs[0].contacts.generalEmail = null;
  write(source, fixture, JSON.stringify(snapshot));
  const receipt = pack(root, project, candidate, artifact, tooling);
  assert.equal(receipt.demoFiles, 4);
  assert.equal(receipt.napFiles, publicNap.length);
  assert.throws(() => stage(root, "livepalmes", candidate, artifact, receipt.manifestSha256), /seul projet/);
  assert.throws(() => stage(root, project, candidate, artifact, "0".repeat(64)), /Empreinte manifeste/);
  const artifactJs = path.join(artifact, ROUTE, js);
  fs.appendFileSync(artifactJs, "// modified");
  assert.throws(() => stage(root, project, candidate, artifact, receipt.manifestSha256), /Empreinte demo/);
  fs.copyFileSync(path.join(source, js), artifactJs);
  write(artifact, "extra.json", "{}");
  assert.throws(() => stage(root, project, candidate, artifact, receipt.manifestSha256), /different du manifeste/);
  fs.unlinkSync(path.join(artifact, "extra.json"));
  const staged = stage(root, project, candidate, artifact, receipt.manifestSha256);
  const configPath = path.join(root, staged.configuration);
  const config = Config.load({ cwd: root, configPath });
  const publicRoot = path.join(root, STAGE);
  assert.equal(config.get("hosting.site"), project);
  assert.equal(config.get("hosting.public"), publicRoot);
  const hosted = listFiles(publicRoot, config.get("hosting.ignore")).sort();
  assert.deepEqual(hosted, [...publicNap, ...["index.html", js, css, fixture].map(name => `${ROUTE}/${name}`)].sort());
  for (const name of publicNap) assert(fs.readFileSync(path.join(root, name)).equals(fs.readFileSync(path.join(publicRoot, name))));
  assert(!fs.existsSync(path.join(publicRoot, ".github")));
  const generated = JSON.parse(fs.readFileSync(configPath));
  const headers = generated.hosting.headers.splice(-2);
  assert.deepEqual(headers.map(header => header.source), [`/${ROUTE}`, `/${ROUTE}/**`]);
  for (const header of headers) assert.deepEqual(Object.fromEntries(header.headers.map(({ key, value }) => [key, value])), DEMO_HEADERS);
  generated.hosting.public = root;
  assert.deepEqual(generated, configuration(JSON.parse(original), project, root));
  assert(fs.readFileSync(path.join(root, "firebase.json")).equals(original));
  assert.deepEqual(checkedFiles(root, tooling), ordinary);
  assert.throws(() => stage(root, project, candidate, artifact, receipt.manifestSha256), /deja presente/);

  const identity = { id: "123", digest: "a".repeat(64), candidate, attempt: "1", run: "456" };
  const metadata = { id: 123, digest: "sha256:" + identity.digest, name: artifactName(candidate, 1), expired: false, workflow_run: { id: 456 } };
  assert.equal(verifyArtifactMetadata(metadata, identity), metadata.name);
  for (const difference of [{ name: "other" }, { expired: true }, { digest: "sha256:" + "b".repeat(64) }, { workflow_run: { id: 789 } }])
    assert.throws(() => verifyArtifactMetadata({ ...metadata, ...difference }, identity), /hors run/);

  const workflow = require("./firestore-rules/node_modules/yaml").parse(fs.readFileSync(path.join(tooling, ".github/workflows/livepalmes-verification-preview.yml"), "utf8"));
  const build = workflow.jobs.multisport_preview_build, preview = workflow.jobs.apercu;
  assert(!build.environment && !JSON.stringify(build).includes("secrets."));
  for (const label of ["apercu-test", "apercu-multisport"]) assert(build.if.includes(label));
  assert(build.if.includes("always() && !cancelled() && needs.verification.result == 'success'"));
  assert(build.if.includes("github.event.pull_request.head.repo.full_name == github.repository"));
  assert(preview.if.includes("needs.multisport_preview_build.result == 'success'"));
  const stageStep = preview.steps.findIndex(step => step.name?.startsWith("Reconstituer"));
  const credsStep = preview.steps.findIndex(step => step.id === "firebase-test");
  assert(stageStep > 0 && stageStep < credsStep);
  const deploy = preview.steps.find(step => step.uses?.startsWith("FirebaseExtended/action-hosting-deploy"));
  assert.equal(deploy.with.projectId, project);
  assert.equal(deploy.with.channelId, "pr-${{ github.event.pull_request.number }}");
  assert.equal(deploy.with.expires, "3d");
  assert.equal(preview.environment, "firebase-preview");
  console.log("Multisport preview: exact candidate, synthetic fixtures, ordinary NAP bytes, isolated TEST configuration and artifact refusal verified.");
} finally {
  assert.equal(fs.realpathSync(temp), temp);
  fs.rmSync(temp, { recursive: true, force: true });
}
