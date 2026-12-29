"use strict";
const assert = require("node:assert/strict"), fs = require("node:fs"), path = require("node:path");
const a = require("../tools/nap-backup-alert");
const schedule = require("../tools/nap-backup-schedule"), diagnostics = require("../tools/nap-backup-alert-diagnostics");
const run = (changes = {}) => ({ id: 123, head_branch: "main", head_repository: { full_name: "ffessmnap/LivePalmes" }, path: ".github/workflows/nap-backup-drive.yml", event: "schedule", display_title: "NAP backup", created_at: "2026-11-17T01:01:00Z", status: "completed", conclusion: "success", ...changes });
const now = new Date("2026-11-17T02:17:00Z");
function api(runs, artifacts = [{ name: "nap-backup-report", size_in_bytes: 700 }, { name: "nap-backup-encrypted-123", size_in_bytes: 16000000 }]) {
  return async endpoint => {
    if (endpoint.includes("/runs?")) { assert(endpoint.includes("per_page=100")); return { total_count: runs.length, workflow_runs: runs }; }
    assert.equal(endpoint, "/actions/runs/123/artifacts?per_page=20"); return { total_count: artifacts.length, artifacts };
  };
}
async function main() {
  for (const [date, expected] of [["2026-11-17T00:59:59Z", "2026-11-10T01:00:00.000Z"], ["2026-11-17T01:00:00Z", "2026-11-17T01:00:00.000Z"], ["2027-01-05T01:12:59Z", "2026-12-29T01:00:00.000Z"], ["2027-01-05T01:13:00Z", "2027-01-05T01:13:00.000Z"], ["2027-07-06T01:17:00Z", "2027-07-06T00:13:00.000Z"], ["2027-03-30T02:00:00Z", "2027-03-30T00:13:00.000Z"], ["2027-10-26T03:00:00Z", "2027-10-26T00:13:00.000Z"], ["2027-11-02T03:00:00Z", "2027-11-02T01:13:00.000Z"]]) assert.equal(new Date(a.slot(new Date(date)).at).toISOString(), expected);
  assert.equal(new Date(a.slot(new Date("2027-07-06T01:17:00Z"),a.SOURCES.firebase).at).toISOString(),"2027-07-06T00:00:00.000Z");
  for (const date of ["2027-01-05T01:13:00Z","2027-01-05T03:29:59Z","2027-07-06T00:13:00Z","2027-07-06T02:29:59Z"]) schedule.checkScheduledWindow(new Date(date),"schedule");
  for (const date of ["2027-01-05T01:12:59Z","2027-01-05T03:30:00Z","2027-01-05T12:00:00Z","2027-01-06T01:30:00Z","2027-07-06T02:30:00Z"]) assert.throws(()=>schedule.checkScheduledWindow(new Date(date),"schedule"),/NAP_BACKUP_OUTSIDE_NIGHT_WINDOW/);
  schedule.checkScheduledWindow(new Date("2027-01-05T12:00:00Z"),"workflow_dispatch");
  assert.equal((await a.inspect(() => { throw Error("not called"); }, new Date("2026-11-16T12:00:00Z"))).kind, "not-due");
  assert.equal((await a.inspect(api([]), new Date("2026-11-17T01:40:00Z"))).kind, "grace");
  const missing = await a.inspect(api([]), now); assert.equal(missing.kind, "missing"); assert.equal(missing.key, "nap-backup-alert-2026-11-17");
  assert.equal((await a.inspect(api([run()]), now)).kind, "healthy");
  assert.equal((await a.inspect(api([run()], []), now)).kind, "receipt-missing");
  assert.equal((await a.inspect(api([run()], [{ name: "nap-backup-report", size_in_bytes: 1 }, { name: "nap-backup-encrypted-123", size_in_bytes: 1, expired: true }]), now)).kind, "receipt-missing");
  assert.equal((await a.inspect(api([run({ status: "queued", conclusion: null })]), now)).kind, "late");
  const failed = await a.inspect(api([run({ conclusion: "failure", run_attempt: 2 })]), new Date("2026-11-17T01:05:00Z"), "123");
  assert.equal(failed.kind, "failed"); assert.equal(failed.key,"nap-backup-alert-2026-11-17-failed-123-2"); assert.notEqual(failed.key,missing.key);
  assert.equal((await a.inspect(api([run({ id: 124, conclusion: "failure" }), run()]), now)).kind, "healthy");
  for (const changed of [{ head_branch: "untrusted" }, { head_repository: { full_name: "fork/LivePalmes" } }, { path: ".github/workflows/other.yml" }, { event: "workflow_dispatch", display_title: "NAP check" }, { created_at: "2026-11-16T23:00:00Z" }]) assert.equal((await a.inspect(api([run(changed)]), now)).kind, "missing");
  await assert.rejects(a.inspect(async () => ({ total_count: 101, workflow_runs: [] }), now), /MONITOR_RUN_BUDGET/);
  assert.equal(a.sourceRun(run({ event: "workflow_dispatch", display_title: "NAP trial" })), true);
  const firebase = a.SOURCES.firebase;
  const firebaseRun = changes => run({ path: ".github/workflows/a2-firebase-backup.yml", display_title: "A2 Firebase backup", ...changes });
  const firebaseArtifacts = [{name:"a2-firebase-report",size_in_bytes:700},{name:"a2-firebase-encrypted-123",size_in_bytes:1000}];
  assert.equal((await a.inspect(api([firebaseRun()],firebaseArtifacts),now,undefined,firebase)).kind,"healthy");
  assert.equal((await a.inspect(api([run()],firebaseArtifacts),now,undefined,firebase)).kind,"missing");
  assert.equal((await a.inspect(api([firebaseRun()],[]),now,undefined,firebase)).kind,"receipt-missing");
  const missingFirebase=await a.inspect(api([]),now,undefined,firebase);
  assert.notEqual(missingFirebase.key,missing.key);
  assert.equal((await a.inspect(api([firebaseRun({conclusion:"failure"})]),new Date("2026-11-17T01:05:00Z"),"123",firebase)).kind,"failed");
  for(const title of ["A2 Firebase check","A2 Firebase fixture","NAP backup"])assert.equal(a.sourceRun(firebaseRun({event:"workflow_dispatch",display_title:title}),firebase),false);
  const firebaseMail=a.message({...missingFirebase,source:"firebase"});assert(firebaseMail.subject.includes("Firebase"));assert(firebaseMail.text.includes("a2-firebase-backup.yml"));assert.equal(firebaseMail.to,a.RECIPIENT);
  const lockLog="2026-12-01T16:56:27.6166450Z Sauvegarde NAP arretee : LOCK_TIME_BUDGET_EXCEEDED. Aucune relance automatique ; examiner le resultat avant reprise.\nprivate diagnostic";
  assert.equal(diagnostics.diagnosticFromLogs(lockLog,"nap"),"LOCK_TIME_BUDGET_EXCEEDED");
  assert.equal(diagnostics.diagnosticFromLogs("2026-12-29T07:54:15Z Sauvegarde A2 arretee : A2_RESTORE_PROOF_REQUIRED. Pas de relance automatique.","firebase"),"A2_RESTORE_PROOF_REQUIRED");
  assert.equal(diagnostics.diagnosticFromLogs("2026-12-29T07:54:15Z Error: RESTORE_PROOF_REQUIRED\nstack","nap"),"RESTORE_PROOF_REQUIRED");
  assert.equal(diagnostics.diagnosticFromLogs("Sauvegarde NAP arretee : PRIVATE_TOKEN_ABCD. secret","nap"),undefined);
  assert.equal(diagnostics.diagnosticFromLogs("Sauvegarde A2 arretee : RESTORE_FIRESTORE_COMMIT_HTTP_500.","firebase"),"RESTORE_FIRESTORE_COMMIT_HTTP_500");
  assert.match(diagnostics.reasonFor("RESTORE_FIRESTORE_COMMIT_HTTP_500"),/Firestore.*HTTP 500/);
  const logApi=a.apiClient("fixture",async(url)=>{assert(url.endsWith("/actions/jobs/99/logs"));return new Response(lockLog);});
  assert.equal(await logApi("/actions/jobs/99/logs","nap"),"LOCK_TIME_BUDGET_EXCEEDED");
  await assert.rejects(logApi("/actions/runs/99","nap"),/GITHUB_READ_SCOPE_REQUIRED/);
  const oversizedLog=a.apiClient("fixture",async()=>new Response(new Uint8Array(4*1024*1024+1)));
  await assert.rejects(oversizedLog("/actions/jobs/99/logs","nap"),/MONITOR_READ_FAILED/);
  const historicalRun=run({id:222,created_at:"2026-11-10T01:02:00Z",updated_at:"2026-11-10T01:05:00Z"});
  const details=await a.enrichIncident(async(endpoint,logSource)=>{
    if(endpoint==="/actions/runs/123/jobs?per_page=20")return {total_count:1,jobs:[{id:99,name:"prepare",steps:[{name:"Verifier sauvegarder ou essayer la recuperation isolee",conclusion:"failure"}]}]};
    if(endpoint==="/actions/jobs/99/logs"){assert.equal(logSource,"nap");return diagnostics.diagnosticFromLogs(lockLog,logSource);}
    if(endpoint==="/actions/runs/123/artifacts?per_page=20")return {total_count:0,artifacts:[]};
    if(endpoint.includes("/runs?")&&endpoint.includes("per_page=30"))return {workflow_runs:[historicalRun]};
    if(endpoint==="/actions/runs/222/artifacts?per_page=20")return {total_count:2,artifacts:[{name:"nap-backup-report",size_in_bytes:100},{name:"nap-backup-encrypted-222",size_in_bytes:1000}]};
    assert.fail(endpoint);
  },{...failed,source:"nap"},a.SOURCES.nap);
  const detailedMail=a.message(details);assert.match(detailedMail.subject,/LOCK_TIME_BUDGET_EXCEEDED/);assert.match(detailedMail.text,/LOCK_TIME_BUDGET_EXCEEDED/);assert.match(detailedMail.text,/10 minutes/);assert.match(detailedMail.text,/Export NAP/);assert.match(detailedMail.text,/Dernière sauvegarde réussie.*10\/11\/2026/);assert.match(detailedMail.text,/copie chiffrée absente/);assert(!detailedMail.text.includes("private diagnostic"));
  const windowMail=a.message({...failed,expected:a.slot(new Date("2027-01-05T09:00:00Z")),code:"NAP_BACKUP_OUTSIDE_NIGHT_WINDOW"});assert.match(windowMail.text,/à 2 h 13/);assert.match(windowMail.text,/4 h 30/);
  const unavailable=await a.enrichIncident(async()=>{throw Error("private raw log");},{...failed},a.SOURCES.nap);assert.equal(unavailable.diagnosticUnavailable,true);assert.equal(unavailable.historyUnavailable,true);assert(!a.message(unavailable).text.includes("private raw log"));
  await a.main({GITHUB_REF:"refs/heads/main",GITHUB_REPOSITORY:"ffessmnap/LivePalmes",ALERT_SOURCE:"firebase",ALERT_MODE:"monitor",A2_BACKUP_SCHEDULE_ENABLED:"false"});
  await a.main({GITHUB_REF:"refs/heads/main",GITHUB_REPOSITORY:"ffessmnap/LivePalmes",ALERT_SOURCE:"firebase",ALERT_MODE:"test",A2_BACKUP_SCHEDULE_ENABLED:"true"});
  await assert.rejects(a.main({GITHUB_REF:"refs/heads/main",GITHUB_REPOSITORY:"ffessmnap/LivePalmes",ALERT_SOURCE:"unknown"}),/ALERT_SOURCE_INVALID/);
  let calls = 0; const sentApi = async endpoint => { calls++; return endpoint.includes("artifacts?") ? { total_count: 1, artifacts: [{ name: missing.key, workflow_run: { id: 456, head_branch: "main" } }] } : run({ id: 456, path: ".github/workflows/nap-backup-alert.yml" }); };
  assert.equal(await a.alreadySent(sentApi, missing.key), true); assert.equal(calls, 2);
  assert.equal(await a.alreadySent(async endpoint => endpoint.includes("artifacts?") ? { artifacts: [{ name: missing.key, expired: true, workflow_run: { id: 456, head_branch: "main" } }] } : assert.fail("expired receipt"), missing.key), false);
  assert.equal(await a.alreadySent(async endpoint => endpoint.includes("artifacts?") ? { artifacts: [{ name: missing.key, workflow_run: { id: 456, head_branch: "main" } }] } : run({ path: ".github/workflows/unrelated.yml" }), missing.key), false);
  const mail = a.message(missing); assert.equal(mail.to, "antoine.fauveau@nap-ffessm.fr"); assert(mail.text.includes("2026-11-17 à 2 h")); assert.equal(mail.attachments, undefined);
  const secret = JSON.stringify({ host: "smtp.invalid", port: 587, secure: false, user: "fixture", pass: "fixture", from: "livepalmes@nap-ffessm.fr" });
  let closed = 0, delivered;
  await a.sendMail(missing, secret, options => { assert.equal(options.requireTLS, true); assert.equal(options.debug, false); return { async sendMail(message) { delivered = message; return { accepted: [a.RECIPIENT] }; }, close() { closed++; } }; });
  assert.equal(delivered.to, a.RECIPIENT); assert.equal(delivered.disableFileAccess, true); assert.equal(delivered.disableUrlAccess, true); assert.equal(closed, 1);
  await assert.rejects(a.sendMail(missing, secret, () => ({ async sendMail() { throw Error("sensitive SMTP diagnostic"); }, close() { closed++; } })), error => error.safeCode === "ALERT_MAIL_NOT_ACCEPTED" && !error.message.includes("sensitive")); assert.equal(closed, 2);
  await assert.rejects(a.sendMail(missing, "{}", () => assert.fail("no credentials")), /ALERT_SMTP_REQUIRED/);
  await assert.rejects(a.main({ GITHUB_REF: "refs/heads/other", GITHUB_REPOSITORY: "ffessmnap/LivePalmes" }), /ALERT_MAIN_REQUIRED/);
  await assert.rejects(a.main({ GITHUB_REF: "refs/heads/main", GITHUB_REPOSITORY: "ffessmnap/LivePalmes", ALERT_MODE: "test", GITHUB_EVENT_NAME: "schedule" }), /ALERT_TEST_NOT_AUTHORIZED/);
  await assert.rejects(a.apiClient("fixture", async () => ({ ok: false, async text() { return "private diagnostic"; } }))("/actions/runs"), /MONITOR_READ_FAILED/);
  const workflow = fs.readFileSync(path.join(__dirname, "../.github/workflows/nap-backup-alert.yml"), "utf8");
  assert(workflow.includes("workflow_run:") && workflow.includes("cron: '17 3 * * *'") && workflow.includes("timezone: Europe/Paris"));
  assert(workflow.includes("actions: read") && !workflow.includes("actions: write") && !workflow.includes("NAP_BACKUP_SERVICE_ACCOUNT_JSON") && !workflow.includes("NAP_BACKUP_ENCRYPTION_KEY"));
  console.log("NAP alerts: winter/summer dates, missing/failed/late runs, receipts, duplicates, fixed recipient, TLS, mail errors and main-only gates verified offline.");
}
main().catch(error => { console.error(error); process.exitCode = 1; });
