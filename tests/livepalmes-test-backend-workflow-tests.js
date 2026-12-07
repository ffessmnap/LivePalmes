const assert = require("node:assert/strict");
const childProcess = require("node:child_process");
const fs = require("node:fs");
const path = require("node:path");
const { activeLotFunctions, ALL_SAFE_LOTS, LOTS, METADATA, PUBLICATION_EFFECT_FUNCTIONS, TEST_NON_MAIL_FUNCTIONS } = require("../tools/firebase-test-backend-lots");

const rootDir = path.join(__dirname, "..");
const workflow = fs.readFileSync(path.join(rootDir, ".github", "workflows", "livepalmes-test-backend.yml"), "utf8").replace(/\r\n/g,"\n");
const qualificationAutoWorkflow = fs.readFileSync(path.join(rootDir, ".github", "workflows", "livepalmes-qualification-test-auto.yml"), "utf8").replace(/\r\n/g,"\n");
const bootstrap = fs.readFileSync(path.join(rootDir, "functions", "bootstrap-get-current-access-user.js"), "utf8");
const staging = fs.readFileSync(path.join(rootDir, "tools", "prepare-firebase-test-functions.js"), "utf8");

assert.match(workflow, /^on:\n  workflow_dispatch:/m);
assert.doesNotMatch(workflow, /^  (push|pull_request|schedule):/m);
assert.match(workflow, /^  workflow_call:/m);
assert.match(qualificationAutoWorkflow, /^  push:\n    branches:\n      - feature\/qualification-engagements/m);
assert.match(qualificationAutoWorkflow, /lot: bootstrap[\s\S]+needs: bootstrap[\s\S]+lot: engagement-core[\s\S]+needs: engagement-core[\s\S]+lot: publications/);
assert.equal((qualificationAutoWorkflow.match(/confirmation: livepalmes-test/g) || []).length, 3);
assert.equal((qualificationAutoWorkflow.match(/expected_commit: \$\{\{ github\.sha \}\}/g) || []).length, 3);
assert.equal((qualificationAutoWorkflow.match(/secrets: inherit/g) || []).length, 3);
assert.doesNotMatch(qualificationAutoWorkflow, /lot: (email|schedulers|all-safe)/);
assert.doesNotMatch(qualificationAutoWorkflow, /livepalmes-production|project: livepalmes(?:\s|$)/);
const parsedWorkflow = require('./firestore-rules/node_modules/js-yaml').load(workflow);
assert.equal(parsedWorkflow.jobs['deployer-backend-test'].if, "(!inputs.benchmark_sources) && github.ref == 'refs/heads/main'");
assert.equal(parsedWorkflow.jobs['benchmark-sources-test'].if, "inputs.benchmark_sources && github.ref == 'refs/heads/main' && github.run_attempt == 1");
assert.equal(parsedWorkflow.on.workflow_dispatch.inputs.benchmark_sources.default, false);
assert.equal(parsedWorkflow.on.workflow_call.inputs.benchmark_sources.default, false);
assert.ok(!workflow.includes("|| github.ref == 'refs/heads/feature/qualification-engagements'"));
const branchGuard = workflow.slice(workflow.indexOf('          case "$GITHUB_REF" in'), workflow.indexOf('          case "$SELECTED_LOT" in', workflow.indexOf('Branche non autorisée en TEST.')));
assert.ok(branchGuard.includes('refs/heads/main)'));
for (const [branch, lot, allowed] of [
  ['main', 'access', true],
  ['feature/qualification-engagements', 'engagement-core', false],
  ['feature/qualification-engagements', 'bootstrap', false],
  ['feature/qualification-engagements', 'publications', false],
  ['feature/qualification-engagements', 'email', false],
  ['feature/qualification-engagements', 'schedulers', false],
  ['feature/qualification-engagements', 'all-safe', false],
  ['feature/unapproved', 'engagement-core', false]
]) {
  const result = childProcess.spawnSync('bash', ['-c', branchGuard], {
    env: { ...process.env, GITHUB_REF: `refs/heads/${branch}`, SELECTED_LOT: lot }
  });
  assert.equal(result.status === 0, allowed, `${branch} / ${lot}`);
}
assert.match(workflow, /test "\$CONFIRMATION" = "livepalmes-test"/);
assert.match(workflow, /test "\$EXPECTED_COMMIT" = "\$GITHUB_SHA"/);
assert.match(workflow, /test "\$\(git rev-parse HEAD\)" = "\$EXPECTED_COMMIT"/);
assert.match(workflow, /credentials\.project_id !== "livepalmes-test"/);
assert.match(workflow, /credentials_file="\$RUNNER_TEMP\/livepalmes-test-backend\.json"/);
assert.match(workflow, /export GOOGLE_APPLICATION_CREDENTIALS="\$credentials_file"/);
assert.match(workflow, /--key-file="\$credentials_file"/);
assert.match(workflow, /LIVEPALMES_ENFORCE_APP_CHECK: 'false'/);
assert.doesNotMatch(workflow, /--project ["']?livepalmes(?:["'\s]|$)/);
assert.doesNotMatch(workflow, /FIREBASE_SERVICE_ACCOUNT_LIVEPALMES(?:[^_A-Z]|$)/);

for (const lot of ["bootstrap", ...Object.keys(LOTS), "all-safe", "history-identities"]) {
  assert.match(workflow, new RegExp(`          - ${lot.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}`));
}
assert.match(workflow, /livepalmes-test-schedulers-empty/);
assert.match(workflow, /Files TEST non vides : activation des schedulers refusée/);
assert.match(workflow, /gcloud secrets describe "\$secret" --project=livepalmes-test/);
assert.doesNotMatch(workflow, /functions:secrets:access|secrets versions access/);

const testsPosition = workflow.indexOf("Vérifier LivePalmes et la classification des Functions");
const firstDeployPosition = workflow.indexOf("Déployer les index puis règles Firestore TEST");
assert.ok(testsPosition > 0 && testsPosition < firstDeployPosition);
assert.match(workflow, /--dry-run --non-interactive/g);
assert.equal((workflow.match(/--non-interactive --force/g) || []).length, 2);
assert.match(workflow, /prepare-firebase-test-functions\.js "\$SELECTED_LOT"/);

assert.deepEqual(ALL_SAFE_LOTS, ["access", "engagement-core", "performance", "publications"]);
assert.ok(!ALL_SAFE_LOTS.includes("email"));
assert.ok(!ALL_SAFE_LOTS.includes("schedulers"));
assert.deepEqual(METADATA.access.secrets, ["LIVEPALMES_NAP_PASSWORD"]);
assert.deepEqual(METADATA["engagement-core"].secrets, []);
assert.deepEqual(METADATA.performance.secrets, []);
assert.equal(METADATA.email.secrets.length, 8);
assert.ok(METADATA.email.secrets.includes("LIVEPALMES_NAP_PASSWORD"));
for (const lot of ["access", "engagement-core", "performance"]) {
  assert.ok(!LOTS[lot].some((name) => PUBLICATION_EFFECT_FUNCTIONS.includes(name)));
}

assert.match(staging, /relative !== "index\.js"/);
assert.match(staging, /selectedSecrets/);
assert.match(staging, /deployedSecretNames\.includes\(name\) \? registerSecret\(name\) : name/);
assert.match(staging, /\.env\.livepalmes-test/);
assert.match(staging, /exports\[name\] = backend\[name\]/);
assert.match(staging, /environment\.name !== "test"/);
assert.match(staging, /environment\.projectId !==/);

assert.match(bootstrap, /exports\.getCurrentAccessUser = onCall/);
assert.match(bootstrap, /ENVIRONMENT\.name !== "test"/);
assert.match(bootstrap, /ENVIRONMENT\.projectId !== "livepalmes-test"/);
assert.doesNotMatch(bootstrap, /defineSecret|onSchedule|nodemailer|LIVEPALMES_SMTP_/);

const stagedRoot = path.join(rootDir, ".firebase-test-functions");
const manifestPath = path.join(stagedRoot, "access-manifest.json");
try {
  for (const [selectedLot,napOnly] of [["access",false], ["nap",false], ["history-identities",false], ["all-safe",false], ["email",false], ["schedulers",true]]) {
  const command = selectedLot === "history-identities" ? ["prepare-history-identities-test-functions.js"] :
    ["prepare-firebase-test-functions.js",selectedLot];
  childProcess.execFileSync(process.execPath, [path.join(rootDir, "tools", command[0]), ...command.slice(1)], {
    cwd: rootDir,
    env: { ...process.env, TARGET_FIREBASE_PROJECT: "livepalmes-test",NAP_NOTIFICATION_SCHEDULER_ONLY:String(napOnly) },
    stdio: "pipe"
  });
  assert.equal(
    fs.readFileSync(path.join(stagedRoot, "functions", ".env.livepalmes-test"), "utf8"),
    "LIVEPALMES_ENFORCE_APP_CHECK=false\n"
  );
  if (selectedLot === "email") {
    const file = path.join(stagedRoot, "functions", "index.js");
    fs.writeFileSync(file, require("../tools/prepare-test-public-access-guards").narrow(fs.readFileSync(file, "utf8")));
  }
  childProcess.execFileSync(process.execPath, [path.join(rootDir, "functions", "node_modules", "firebase-functions", "lib", "bin", "firebase-functions.js")], {
    cwd: path.join(stagedRoot, "functions"),
    env: {
      ...process.env,
      FUNCTIONS_MANIFEST_OUTPUT_PATH: manifestPath,
      GCLOUD_PROJECT: "livepalmes-test",
      GOOGLE_CLOUD_PROJECT: "livepalmes-test",
      LIVEPALMES_ENFORCE_APP_CHECK: "false",
      NODE_PATH: path.join(rootDir, "functions", "node_modules")
    },
    stdio: "pipe"
  });
  const manifest = fs.readFileSync(manifestPath, "utf8");
  const expectedNames=napOnly?["closeDueEngagementCompetitions"]:selectedLot==="email"?require("../tools/prepare-test-public-access-guards").NAMES:selectedLot==="all-safe"?ALL_SAFE_LOTS.flatMap(activeLotFunctions).concat(TEST_NON_MAIL_FUNCTIONS):selectedLot==="history-identities"?["initializeNapHistoryIdentityTest","manageNapHistoryIdentity"]:activeLotFunctions(selectedLot);
  assert.deepEqual(Object.keys(JSON.parse(manifest).endpoints).sort(), [...expectedNames].sort());
  if (selectedLot === "all-safe") assert.ok(!JSON.parse(manifest).endpoints.resolveEngagementSwimmerChangeRequest,
    "Le résolveur de corrections avec SMTP relève du seul lot mail.");
  for (const [name, endpoint] of Object.entries(JSON.parse(manifest).endpoints)) {
    if (selectedLot === "email") assert.deepEqual(endpoint.secretEnvironmentVariables.map(item => item.key).sort(),
      name === "getPublicEngagementClubDirectory" ? ["LIVEPALMES_NAP_PASSWORD"] : [...require("../tools/refresh-test-access-requests").SECRETS].sort());
    if (["submitEngagementAccessRequest", "getPublicEngagementClubDirectory"].includes(name)) {
      assert.equal(endpoint.maxInstances, 2, name + " must bound instance count");
      assert.equal(endpoint.concurrency, 4, name + " must bound per-instance concurrency");
    }
    if (name === "resolveEngagementAccessRequest") {
      assert.notEqual(endpoint.maxInstances, 2, "Administrative validation retains its capacity");
      assert.notEqual(endpoint.concurrency, 4, "No shared public capacity option leaks into administration");
    }
  }
  const declaredSecrets = JSON.parse(manifest).params.filter(param => param.type === "secret").map(param => param.name).sort();
  assert.deepEqual(declaredSecrets, napOnly?[...METADATA.email.secrets].sort():selectedLot==="all-safe"?["LIVEPALMES_NAP_PASSWORD"]:[...METADATA[selectedLot==="history-identities"?"nap":selectedLot].secrets].sort());
  if(napOnly)assert.deepEqual(JSON.parse(manifest).endpoints.closeDueEngagementCompetitions.secretEnvironmentVariables.map(item=>item.key),["LIVEPALMES_NAP_PASSWORD",...require('../tools/firebase-test-backend-lots').METADATA.email.secrets.filter(name=>name!=="LIVEPALMES_NAP_PASSWORD")]);
  if(selectedLot==="all-safe") for (const name of TEST_NON_MAIL_FUNCTIONS) assert.deepEqual(JSON.parse(manifest).endpoints[name].secretEnvironmentVariables.map(item=>item.key),["LIVEPALMES_NAP_PASSWORD"]);
  if (selectedLot === "history-identities") {
    const endpoints = JSON.parse(manifest).endpoints;
    for (const endpoint of Object.values(endpoints))
      assert.deepEqual(endpoint.secretEnvironmentVariables.map(item=>item.key),["LIVEPALMES_NAP_PASSWORD"]);
    assert.deepEqual(endpoints.initializeNapHistoryIdentityTest.httpsTrigger.invoker,
      ["github-livepalmes-test-backend@livepalmes-test.iam.gserviceaccount.com"]);
  }
  if (selectedLot === "access" || selectedLot === "all-safe") {
    const endpoints = JSON.parse(manifest).endpoints;
    const regionalNapReaders = new Set(["createOrUpdateAccessUser", "listAccessUsers", "setAccessUserStatus",
      "requestAccessUserDeletion", "rebuildAccessDirectoryIndexNextPage", "rebuildAccessDirectorySnapshotNextPage"]);
    for (const name of activeLotFunctions("access")) {
      assert.deepEqual((endpoints[name].secretEnvironmentVariables || []).map(item => item.key),
        regionalNapReaders.has(name) ? ["LIVEPALMES_NAP_PASSWORD"] : [],
        "La liaison NAP du lot acces reste limitee aux lecteurs regionaux autorises : " + name);
    }
  }
  for (const secret of METADATA.email.secrets) {
    if (napOnly || selectedLot === "email" || (["all-safe","nap","access","history-identities"].includes(selectedLot) && secret === "LIVEPALMES_NAP_PASSWORD")) continue;
    assert.doesNotMatch(manifest, new RegExp(secret), `Le manifeste ${selectedLot} expose encore ${secret}.`);
  }
  }
} finally {
  fs.rmSync(stagedRoot, { recursive: true, force: true });
}

console.log("Workflow backend Firebase TEST par lots : OK");
