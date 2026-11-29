"use strict";

const fs = require("node:fs");
const importer = require("../functions/nap-history-import");
const { preview } = importer;
module.exports = importer;

if (require.main === module) {
  try {
    const args = process.argv.slice(2);
    const details = args.includes("--details");
    const [file, previous, ...extra] = args.filter(arg => arg !== "--details");
    if (!file || extra.length) throw new Error("Utilisation : node tools/nap-history-import.js lot.json [lot-précédent.json] [--details]");
    const read = path => JSON.parse(fs.readFileSync(path, "utf8"));
    const report = preview(read(file), previous ? read(previous) : null);
    if (!details) for (const counts of Object.values(report.changes)) {
      counts.added = counts.added.length;
      counts.updated = counts.updated.length;
      counts.removed = counts.removed.length;
    }
    process.stdout.write(JSON.stringify(report, null, 2) + "\n");
  } catch (error) {
    console.error(error.message);
    process.exitCode = 1;
  }
}
