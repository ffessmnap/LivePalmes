"use strict";
// No SQL, Drive or Google credentials: inspect bounded GitHub evidence and send a fixed-recipient alert.
const fs = require("node:fs"), path = require("node:path");
const { slot: backupSlot } = require("./nap-backup-schedule");
const { reasonFor, diagnosticFromLogs, stepLabel } = require("./nap-backup-alert-diagnostics");
const REPO = "ffessmnap/LivePalmes", RECIPIENT = "antoine.fauveau@nap-ffessm.fr";
const BACKUP = "nap-backup-drive.yml", WATCH = "nap-backup-alert.yml";
const SOURCES = {
  nap: { key: "nap", workflow: BACKUP, label: "NAP", prefix: "nap-backup", title: /^NAP (backup|trial)$/, enabledVariable: "NAP_BACKUP_SCHEDULE_ENABLED", job: "prepare", artifacts: id => ["nap-backup-report", "nap-backup-encrypted-" + id] },
  firebase: { key: "firebase", workflow: "a2-firebase-backup.yml", label: "Firebase", prefix: "a2-firebase-backup", title: /^A2 Firebase (backup|trial)$/, enabledVariable: "A2_BACKUP_SCHEDULE_ENABLED", job: "backup", artifacts: id => ["a2-firebase-report", "a2-firebase-encrypted-" + id] }
};
const START = Date.parse("2026-11-17T01:00:00Z");
const parisDate = new Intl.DateTimeFormat("fr-FR", { timeZone: "Europe/Paris", dateStyle: "short", timeStyle: "short" });
function fail(code) { throw Object.assign(new Error(code), { safeCode: code }); }
function slot(now, source = SOURCES.nap) { return backupSlot(now, source.key); }
function sourceRun(run, source = SOURCES.nap) {
  return run && /^\d+$/.test(String(run.id)) && run.head_branch === "main" && run.head_repository?.full_name === REPO && run.path === ".github/workflows/" + source.workflow && ["schedule", "workflow_dispatch"].includes(run.event) &&
    (run.event === "schedule" || source.title.test(run.display_title));
}
function apiClient(token, request = fetch) {
  if (!token) fail("GITHUB_TOKEN_REQUIRED");
  return async (endpoint, logSource) => {
    if (!endpoint.startsWith("/actions/")) fail("GITHUB_READ_SCOPE_REQUIRED");
    if (logSource && (!Object.hasOwn(SOURCES, logSource) || !/^\/actions\/jobs\/\d+\/logs$/.test(endpoint))) fail("GITHUB_READ_SCOPE_REQUIRED");
    let response, raw;
    try { response = await request("https://api.github.com/repos/" + REPO + endpoint, { headers: { Authorization: "Bearer " + token, Accept: "application/vnd.github+json", "X-GitHub-Api-Version": "2022-11-28" }, signal: AbortSignal.timeout(15000) });
      if (logSource) {
        if (!response.ok || !response.body) fail("MONITOR_LOG_UNAVAILABLE");
        const reader = response.body.getReader(), decoder = new TextDecoder();
        let total = 0, log = "";
        try {
          while (true) {
            const { done, value } = await reader.read();
            if (done) break;
            total += value.byteLength;
            if (total > 4 * 1024 * 1024) fail("MONITOR_LOG_BUDGET_EXCEEDED");
            log += decoder.decode(value, { stream: true });
          }
          return diagnosticFromLogs(log + decoder.decode(), logSource);
        } finally { await reader.cancel(); }
      }
      raw = await response.text();
    }
    catch { fail("MONITOR_READ_FAILED"); }
    if (!response.ok || raw.length > 4 * 1024 * 1024) fail("MONITOR_READ_FAILED");
    try { return JSON.parse(raw); } catch { fail("MONITOR_READ_FAILED"); }
  };
}
function timestamp(value) {
  const parsed = Date.parse(value);
  return Number.isFinite(parsed) ? new Date(parsed).toISOString() : undefined;
}
function runTimes(run) {
  return { createdAt: timestamp(run.created_at), startedAt: timestamp(run.run_started_at), completedAt: run.status === "completed" ? timestamp(run.updated_at) : undefined };
}
async function archiveState(api, run, source) {
  const artifacts = await api("/actions/runs/" + run.id + "/artifacts?per_page=20");
  if (!Array.isArray(artifacts.artifacts) || artifacts.total_count > 20) fail("MONITOR_ARTIFACT_BUDGET_EXCEEDED");
  function state(name) {
    const matches = artifacts.artifacts.filter(artifact => artifact.name === name);
    const available = matches.filter(artifact => !artifact.expired && artifact.size_in_bytes > 0);
    if (available.length === 1) return "present";
    if (!matches.length) return "missing";
    if (matches.every(artifact => artifact.expired)) return "expired";
    return "invalid";
  }
  const [report, encrypted] = source.artifacts(run.id);
  const reportStatus = state(report), encryptedStatus = state(encrypted);
  return { report: reportStatus === "present", encrypted: encryptedStatus === "present", reportStatus, encryptedStatus };
}
async function inspect(api, now, failureId, source = SOURCES.nap) {
  const expected = slot(now, source), key = source.prefix + "-alert-" + expected.date;
  if (expected.at < START) return { kind: "not-due", expected };
  const query = new URLSearchParams({ branch: "main", per_page: "100", created: ">=" + new Date(expected.at).toISOString() });
  const result = await api("/actions/workflows/" + source.workflow + "/runs?" + query);
  if (!Array.isArray(result.workflow_runs) || result.total_count > 100) fail("MONITOR_RUN_BUDGET_EXCEEDED");
  const runs = result.workflow_runs.filter(run => sourceRun(run, source) && Date.parse(run.created_at) >= expected.at && Date.parse(run.created_at) <= now.getTime());
  const successful = runs.filter(run => run.status === "completed" && run.conclusion === "success");
  let firstArchiveState;
  for (const run of successful.slice(0, 3)) {
    const state = await archiveState(api, run, source);
    firstArchiveState ||= state;
    if (state.report && state.encrypted) return { kind: "healthy", expected, runId: run.id };
  }
  const failures = runs.filter(run => run.status === "completed" && run.conclusion !== "success" && (run.event === "schedule" || String(run.id) === failureId));
  const failed = failures.find(run => String(run.id) === failureId) || failures[0];
  if (failed) {
    const attempt = Number.isSafeInteger(failed.run_attempt) && failed.run_attempt > 0 ? failed.run_attempt : 1;
    return { kind: "failed", key: key + "-failed-" + failed.id + "-" + attempt, expected, runId: failed.id, ...runTimes(failed), conclusion: failed.conclusion };
  }
  if (now.getTime() < expected.at + 3600000) return { kind: "grace", expected };
  if (successful.length) return { kind: "receipt-missing", key, expected, runId: successful[0].id, ...runTimes(successful[0]), archiveState: firstArchiveState };
  if (runs.length) return { kind: "late", key, expected, runId: runs[0].id, ...runTimes(runs[0]), status: runs[0].status };
  return { kind: "missing", key, expected };
}

async function enrichIncident(api, incident, source) {
  if (incident.kind === "failed") {
    try {
      const result = await api("/actions/runs/" + incident.runId + "/jobs?per_page=20");
      if (!Array.isArray(result.jobs) || result.total_count > 20) fail("MONITOR_JOB_BUDGET_EXCEEDED");
      const job = result.jobs.find(item => item.name === source.job && /^\d+$/.test(String(item.id)));
      if (job) {
        const step = job.steps?.find(item => ["failure", "timed_out", "cancelled"].includes(item.conclusion));
        incident.phase = stepLabel(step?.name, source.key);
        const code = await api("/actions/jobs/" + job.id + "/logs", source.key);
        if (reasonFor(code)) incident.code = code;
      }
    } catch { incident.diagnosticUnavailable = true; }
    try { incident.archiveState = await archiveState(api, { id: incident.runId }, source); } catch { incident.archiveStateUnavailable = true; }
  }
  try {
    // Retrieve only the previous 30 successful runs; do not download receipts or archives.
    const query = new URLSearchParams({ branch: "main", per_page: "30", status: "success", created: "<" + new Date(incident.expected.at).toISOString() });
    const result = await api("/actions/workflows/" + source.workflow + "/runs?" + query);
    if (!Array.isArray(result.workflow_runs) || result.workflow_runs.length > 30) fail("MONITOR_HISTORY_BUDGET_EXCEEDED");
    const previous = result.workflow_runs.find(run => sourceRun(run, source) && run.status === "completed" && run.conclusion === "success" && Date.parse(run.created_at) < incident.expected.at);
    if (previous) {
      incident.lastSuccess = { runId: previous.id, ...runTimes(previous) };
      try { incident.lastSuccess.archiveState = await archiveState(api, previous, source); } catch { /* History date still useful. */ }
    }
  } catch { incident.historyUnavailable = true; }
  return incident;
}
async function alreadySent(api, key) {
  const result = await api("/actions/artifacts?" + new URLSearchParams({ name: key, per_page: "20" }));
  if (!Array.isArray(result.artifacts) || result.total_count > 20) fail("MONITOR_ALERT_BUDGET_EXCEEDED");
  for (const artifact of result.artifacts) {
    if (artifact.name !== key || artifact.expired || artifact.workflow_run?.head_branch !== "main") continue;
    const run = await api("/actions/runs/" + artifact.workflow_run.id);
    if (run.path === ".github/workflows/" + WATCH && run.head_branch === "main" && run.head_repository?.full_name === REPO && run.status === "completed" && run.conclusion === "success") return true;
  }
  return false;
}
function message(incident) {
  const source = SOURCES[incident.source || "nap"]; if (!source) fail("ALERT_SOURCE_INVALID");
  const labels = { test: "Test de l’alerte sauvegarde NAP", failed: "Échec de la sauvegarde NAP", missing: "Sauvegarde NAP non lancée", late: "Sauvegarde NAP toujours en attente", "receipt-missing": "Sauvegarde NAP sans reçu vérifiable", "monitor-unavailable": "Contrôle de la sauvegarde NAP impossible" };
  const title = labels[incident.kind]?.replaceAll("NAP", source.label); if (!title) fail("ALERT_KIND_INVALID");
  const date = value => value ? parisDate.format(new Date(value)) : "heure indisponible";
  const copyLabels = { present: "présente", missing: "absente", expired: "expirée", invalid: "non vérifiable" };
  const receiptLabels = { present: "présent", missing: "absent", expired: "expiré", invalid: "non vérifiable" };
  const describeArchives = state => "copie chiffrée " + (copyLabels[state.encryptedStatus] || "non vérifiable") + ", reçu technique " + (receiptLabels[state.reportStatus] || "non vérifiable") + ".";
  const explanations = {
    missing: "Aucun lancement de sauvegarde valable n’a été retrouvé après l’échéance et son délai de grâce. Le déclenchement GitHub peut être retardé ou manquant.",
    late: "Un lancement est encore en cours ou en attente après le délai de grâce. Son résultat n’est pas encore confirmé.",
    "receipt-missing": "GitHub indique une réussite mais le reçu technique ou la copie chiffrée attendue est absent ou expiré.",
    "monitor-unavailable": "Le contrôle n’a pas pu obtenir les informations GitHub nécessaires.",
    failed: {
      timed_out: "GitHub a interrompu le traitement à l’expiration de son délai.",
      cancelled: "Le lancement GitHub a été annulé.",
      skipped: "Le lancement GitHub a été ignoré par une condition du workflow."
    }[incident.conclusion] || "GitHub indique un échec. Aucun code détaillé connu n’a été retrouvé dans le journal technique."
  };
  const lines = incident.kind === "test" ? ["Ceci est le test demandé de l’alerte par mail. Aucune sauvegarde n’a été déclenchée et aucun échec réel n’est simulé sur NAP."] : [
    "La sauvegarde " + source.label + " prévue le " + incident.expected.date + " à " + incident.expected.time + " (heure de Paris) demande une vérification.",
    "", "Motif : " + (reasonFor(incident.code) || explanations[incident.kind])
  ];
  if (incident.kind !== "test") {
    if (reasonFor(incident.code)) lines.push("Code technique : " + incident.code);
    if (incident.phase) lines.push("Étape : " + incident.phase);
    if (incident.diagnosticUnavailable) lines.push("Le détail du journal GitHub n’a pas pu être lu.");
    if (incident.createdAt) lines.push("Lancement enregistré par GitHub : " + date(incident.createdAt) + " (Paris).");
    if (incident.createdAt && Date.parse(incident.createdAt) >= incident.expected.at) {
      const delay = Math.floor((Date.parse(incident.createdAt) - incident.expected.at) / 60000);
      lines.push("Écart depuis l’heure prévue : " + Math.floor(delay / 60) + " h " + String(delay % 60).padStart(2, "0") + " min.");
    }
    if (incident.startedAt && incident.startedAt !== incident.createdAt) lines.push("Début du traitement : " + date(incident.startedAt) + " (Paris).");
    if (incident.completedAt) lines.push("Fin : " + date(incident.completedAt) + " (Paris).");
    if (incident.archiveState) {
      lines.push("Artefacts GitHub de ce lancement : " + describeArchives(incident.archiveState));
      if (incident.kind === "failed" && incident.archiveState.encrypted) lines.push("La présence de l’artefact chiffré ne confirme pas à elle seule une sauvegarde complète sur Drive.");
    } else if (incident.archiveStateUnavailable) lines.push("État des artefacts de ce lancement indisponible.");
    lines.push("");
    if (incident.lastSuccess) {
      lines.push("Dernière sauvegarde réussie avant cette échéance : " + date(incident.lastSuccess.completedAt || incident.lastSuccess.createdAt) + " (Paris).");
      const state = incident.lastSuccess.archiveState;
      lines.push(state ? "Artefacts GitHub de cette sauvegarde : " + describeArchives(state) : "Succès déclaré par GitHub ; état des artefacts indisponible.");
      lines.push("https://github.com/" + REPO + "/actions/runs/" + incident.lastSuccess.runId);
    } else {
      lines.push(incident.historyUnavailable ? "Historique des sauvegardes réussies indisponible." : "Aucune sauvegarde réussie antérieure retrouvée dans l’historique consulté.");
    }
    lines.push("", "Cette alerte ne relance pas la copie et ne modifie pas la base.");
  }
  const link = incident.runId ? "https://github.com/" + REPO + "/actions/runs/" + incident.runId : "https://github.com/" + REPO + "/actions/workflows/" + source.workflow;
  const subject = "[LivePalmes] " + title + (reasonFor(incident.code) ? " (" + incident.code + ")" : "");
  return { to: RECIPIENT, subject, text: lines.join("\n") + "\n\nConsulter : " + link + "\nDossier : https://drive.google.com/drive/folders/1EmLc7dmUWwf5jK3pYYQ7j4XPmfSrlIW3\n\nAucune donnée de la base ni pièce jointe dans ce message." };
}
async function sendMail(incident, secret, createTransport) {
  let config; try { config = JSON.parse(secret || ""); } catch { fail("ALERT_SMTP_REQUIRED"); }
  if (!config || !config.host || !config.user || !config.pass || !config.from || /[\r\n]/.test(config.from) || !Number.isInteger(config.port) || ![465, 587].includes(config.port) || typeof config.secure !== "boolean") fail("ALERT_SMTP_REQUIRED");
  const factory = createTransport || require("../functions/node_modules/nodemailer").createTransport;
  const transport = factory({ host: config.host, port: config.port, secure: config.secure, requireTLS: !config.secure, auth: { user: config.user, pass: config.pass }, connectionTimeout: 15000, greetingTimeout: 15000, socketTimeout: 30000, logger: false, debug: false });
  try { const result = await transport.sendMail({ from: config.from, ...message(incident), disableFileAccess: true, disableUrlAccess: true }); if (!result.accepted?.some(address => address.toLowerCase() === RECIPIENT)) fail("ALERT_MAIL_NOT_ACCEPTED"); }
  catch { fail("ALERT_MAIL_NOT_ACCEPTED"); }
  finally { transport.close(); }
}
async function main(env = process.env) {
  if (env.GITHUB_REF !== "refs/heads/main" || env.GITHUB_REPOSITORY !== REPO) fail("ALERT_MAIN_REQUIRED");
  const mode = env.ALERT_MODE || "check", now = new Date();
  const sourceName = env.ALERT_SOURCE || "nap", source = SOURCES[sourceName]; if (!source) fail("ALERT_SOURCE_INVALID");
  const expected = slot(now, source);
  if (!["check", "monitor", "test"].includes(mode)) fail("ALERT_MODE_INVALID");
  if ((source.enabledVariable && env[source.enabledVariable] !== "true" && !(sourceName === "nap" && mode === "test")) || (sourceName !== "nap" && mode === "test")) { console.log(JSON.stringify({ source: sourceName, kind: "inactive", sent: false })); return; }
  let incident, api;
  if (mode === "test") {
    if (env.GITHUB_EVENT_NAME !== "workflow_dispatch" || env.ALERT_CONFIRMATION !== "NAP-ALERTE-TEST-AUTORISEE" || !/^\d+$/.test(env.GITHUB_RUN_ID || "")) fail("ALERT_TEST_NOT_AUTHORIZED");
    incident = { kind: "test", key: "nap-backup-alert-test-" + env.GITHUB_RUN_ID, expected };
  } else {
    api = apiClient(env.GITHUB_TOKEN);
    let failureId;
    if (env.GITHUB_EVENT_NAME === "workflow_run") {
      const payload = JSON.parse(fs.readFileSync(env.GITHUB_EVENT_PATH, "utf8"));
      if (!sourceRun(payload.workflow_run, source) || payload.workflow_run.conclusion === "success") { console.log("Surveillance : evenement hors echec de copie, ignore."); return; }
      failureId = String(payload.workflow_run.id);
    }
    try { incident = await inspect(api, now, failureId, source); }
    catch (error) { incident = { kind: "monitor-unavailable", key: source.prefix + "-alert-monitor-" + expected.date, expected, code: reasonFor(error.safeCode) ? error.safeCode : undefined }; }
  }
  incident.source = sourceName;
  if (["healthy", "not-due", "grace"].includes(incident.kind)) { console.log(JSON.stringify({ kind: incident.kind, expected: incident.expected.date, sent: false })); return; }
  if (mode === "check") { await enrichIncident(api, incident, source); console.log(JSON.stringify({ ...incident, sent: false })); return; }
  if (env.NAP_BACKUP_ALERTS_ENABLED !== "true" && mode !== "test") fail("ALERT_DISABLED");
  let duplicate = false;
  if (api) { try { duplicate = await alreadySent(api, incident.key); } catch { console.log("Journal des alertes indisponible : priorite a l envoi, repetition possible."); } }
  if (duplicate) { console.log("Surveillance : alerte deja envoyee pour cet incident."); return; }
  if (api) await enrichIncident(api, incident, source);
  await sendMail(incident, env.NAP_BACKUP_ALERT_SMTP_JSON);
  const directory = path.resolve("outputs/nap-backup-alert"); fs.mkdirSync(directory, { recursive: true });
  fs.writeFileSync(path.join(directory, "report.json"), JSON.stringify({ schema: 1, sentAt: new Date().toISOString(), recipient: RECIPIENT, ...incident }, null, 2) + "\n", { flag: "wx", mode: 0o600 });
  fs.appendFileSync(env.GITHUB_OUTPUT, "sent=true\nkey=" + incident.key + "\n");
  console.log("Alerte acceptee par le serveur mail pour le destinataire autorise.");
}
module.exports = { slot, sourceRun, apiClient, inspect, enrichIncident, alreadySent, message, sendMail, main, RECIPIENT, SOURCES };
if (require.main === module) main().catch(error => { console.error("Surveillance NAP arretee : " + (error.safeCode || "ALERT_FAILED") + ". Aucun secret ni contenu SQL journalise."); process.exitCode = 1; });
