"use strict";

const backup = require("./a2-firebase-backup");
const expected = require("./a2-backup-expected-fingerprint.json");

function checkExpectedFingerprint(current, planned) {
  if (!/^[a-f0-9]{64}$/.test(planned) || current !== planned) {
    throw new Error(
      "Empreinte A2 Firebase incompatible : " + current + ". " +
      "Preparer la requalification selon docs/NAP_SAUVEGARDES.md avant integration."
    );
  }
}

function main(mode, env) {
  checkExpectedFingerprint(backup.fingerprint(), expected.toolSha256);
  if (mode === "--protected") {
    if (env.GITHUB_REF !== "refs/heads/main" || env.GITHUB_EVENT_NAME !== "push") {
      throw new Error("Le controle de la preuve protegee est reserve a main.");
    }
    backup.gate("backup", {
      ...env,
      GITHUB_EVENT_NAME: "schedule",
      A2_BACKUP_CONFIRMATION: backup.CONFIRMATION
    });
  } else if (mode !== "--candidate") {
    throw new Error("Mode de controle A2 inconnu.");
  }
  console.log("Controle A2 Firebase compatible : " + mode + ". Aucune sauvegarde lancee.");
}

module.exports = { checkExpectedFingerprint, main };

if (require.main === module) {
  try {
    main(process.argv[2], process.env);
  } catch (error) {
    console.error(error.safeCode || error.message);
    process.exitCode = 1;
  }
}
