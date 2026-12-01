"use strict";

const fs = require("node:fs");
const path = require("node:path");
const {prepare:prepareProduction} = require("./prepare-production-functions");

const name = "manageNapHistoryIdentity";

function prepare(root, destination, appCheck) {
  root = path.resolve(root);
  destination = path.resolve(destination);
  const entry = "nap-history-identity-production.js";
  if (!fs.statSync(path.join(root,"functions",entry)).isFile()) throw new Error("Source des identités absente.");
  prepareProduction(root,destination,appCheck);
  const source = path.join(destination,"functions");
  fs.unlinkSync(path.join(source,"backend-index.js"));
  fs.writeFileSync(path.join(source,"index.js"),`"use strict";\nmodule.exports = require("./${entry}");\n`);
  fs.appendFileSync(path.join(source,".env.livepalmes"),"LIVEPALMES_HISTORY_IDENTITY_WRITES=false\n");
  fs.writeFileSync(path.join(destination,"selector.txt"),`functions:${name}\n`);
  return [name];
}

if (require.main === module) console.log(prepare(process.argv[2],process.argv[3],process.argv[4]).join(","));
module.exports = {prepare};
