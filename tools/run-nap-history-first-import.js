"use strict";

const fs = require("node:fs");
const path = require("node:path");
const {execFileSync} = require("node:child_process");
const {gunzipSync} = require("node:zlib");
const {prepare} = require("../functions/nap-history-import");
const {approvedFirstVersion, confirmation, planHash} = require("../functions/nap-history-operation");
const {approvedView, viewPlanHash} = require("../functions/nap-history-view-operation");

const project = "livepalmes-test";
const repository = "ffessmnap/LivePalmes";
const workflow = `${repository}/.github/workflows/nap-authorized-history-import.yml@refs/heads/main`;

function readTransfer() {
  const chunks = Array.from({length:31}, (_, index) => process.env["NAP_HISTORY_LOT_" + String(index + 1).padStart(2, "0")]);
  if (chunks.some(chunk => !chunk || chunk.length > 46000 || !/^[A-Za-z0-9+/=]+$/.test(chunk)))
    throw new Error("Lot privé incomplet.");
  return chunks.join("");
}

function readLot(encoded) {
  const lot = JSON.parse(gunzipSync(Buffer.from(encoded, "base64"), {maxOutputLength: 5000000}).toString("utf8"));
  if (prepare(lot).id !== approvedFirstVersion) throw new Error("Empreinte du lot différente.");
  return lot;
}

async function run() {
  const phase = process.env.NAP_HISTORY_PHASE;
  const view = process.env.NAP_HISTORY_MODE === "view";
  const expectedPlan = view ? viewPlanHash : planHash;
  if (process.env.GITHUB_REF !== "refs/heads/main" || process.env.GITHUB_REPOSITORY !== repository ||
      process.env.GITHUB_WORKFLOW_REF !== workflow || process.env.GITHUB_SHA !== process.env.EXPECTED_COMMIT ||
      process.env.GITHUB_RUN_ATTEMPT !== "1" || process.env.NAP_HISTORY_CONFIRMATION !== confirmation ||
      !["prepare", "apply", "verify", "deactivate"].includes(phase) || (view && phase === "deactivate")) throw new Error("Exécution hors périmètre.");
  const credentials = JSON.parse(fs.readFileSync(process.env.GOOGLE_APPLICATION_CREDENTIALS, "utf8"));
  if (credentials.project_id !== project || credentials.client_email !== "github-livepalmes-test-backend@livepalmes-test.iam.gserviceaccount.com")
    throw new Error("Compte d’opération inattendu.");
  const options = {encoding:"utf8", stdio:["ignore", "pipe", "pipe"]};
  const endpoint = execFileSync("gcloud", ["functions", "describe", "exportNapPublicPage", "--gen2", "--region=europe-west1", `--project=${project}`, "--format=value(serviceConfig.uri)"], options).trim();
  const url = new URL(endpoint);
  if (url.protocol !== "https:" || !url.hostname.endsWith(".run.app") || url.username || url.password || url.search)
    throw new Error("Point d’entrée incorrect.");
  const token = execFileSync("gcloud", ["auth", "print-identity-token", `--audiences=${endpoint}`], options).trim();
  const input = {phase, confirmation, version:approvedFirstVersion};
  if (view) input.digest = approvedView;
  fs.mkdirSync("outputs", {recursive:true});
  const staged = path.join(process.env.RUNNER_TEMP, "nap-history-archive.json");
  if (phase === "prepare") fs.writeFileSync(staged, readTransfer(), {mode:0o600, flag:"wx"});
  if (["prepare", "apply"].includes(phase)) {
    const archive = fs.readFileSync(staged, "utf8");
    if (view) input.payload = archive;
    else input.lot = readLot(archive);
  }
  if (phase === "apply") {
    const expected = JSON.parse(fs.readFileSync("outputs/nap-history-prepare.json", "utf8"));
    if (expected.planHash !== expectedPlan || expected.version !== approvedFirstVersion || (view && expected.digest !== approvedView))
      throw new Error("Preuve de simulation invalide.");
    input.planHash = expectedPlan;
    input.schemaHash = expected.schemaHash;
  }
  if (phase === "deactivate") {
    const expected = JSON.parse(fs.readFileSync("outputs/nap-history-verify.json", "utf8"));
    if (expected.planHash !== planHash || expected.activeVersion !== approvedFirstVersion) throw new Error("Preuve de version active invalide.");
    input.schemaHash = expected.schemaHash;
  }
  const action = view ? "approved-history-view" : "approved-history-archive";
  url.searchParams.set("action", action);
  const response = await fetch(url, {method:"POST", headers:{Authorization:`Bearer ${token}`, "Content-Type":"application/json"},
    body:JSON.stringify(input), signal:AbortSignal.timeout(170000)});
  if (!response.ok) {
    const failure = await response.json().catch(() => ({}));
    const code = /^[A-Z_]{3,40}$/.test(failure.code || "") ? ` ${failure.code}` : "";
    throw new Error(`Opération de palmarès refusée (${response.status}${code}).`);
  }
  const receipt = await response.json();
  if (receipt.mode !== action || receipt.planHash !== expectedPlan || receipt.version !== approvedFirstVersion ||
      !/^[a-f0-9]{64}$/.test(receipt.schemaHash)) throw new Error("Reçu NAP différent du plan.");
  if (phase === "verify" && view) {
    if (receipt.digest !== approvedView || receipt.parts?.map(row => row.part).join(",") !== "core,frise")
      throw new Error("Présentation NAP incomplète.");
  } else if (phase === "verify") {
    const expected = {people:1533, sources:366, clubs:227, awards:7419, selections:1748};
    if (receipt.activeVersion !== approvedFirstVersion || Object.entries(expected).some(([name, count]) => receipt.totals?.[name] !== count))
      throw new Error("Totaux NAP différents de la simulation.");
  }
  fs.writeFileSync(`outputs/nap-history-${phase}.json`, JSON.stringify(receipt, null, 2) + "\n");
  console.log(`Palmarès NAP ${phase} vérifié.`);
}

run().catch(error => {
  const code = /\((\d{3}(?: [A-Z_]{3,40})?)\)/.exec(error.message)?.[1];
  console.error(`Opération de palmarès arrêtée${code ? ` (HTTP ${code})` : ""}. Consulter les reçus techniques éventuels.`);
  process.exitCode = 1;
});
