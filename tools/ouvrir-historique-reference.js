"use strict";

const fs = require("node:fs");
const path = require("node:path");
const { startStaticServer } = require("./capture-portal-design");
const {packageReference} = require("./preparer-historique-reference");

const configPath = "/assets/livepalmes-environment.js";
const reader = "https://europe-west1-livepalmes-test.cloudfunctions.net/readNapPublicSwimmer";
const entry = "/performances/historique.html?palmares=reference";

async function main() {
  if (process.argv.length !== 3) throw new Error("Indiquez un dossier d’aperçu Web vérifié.");
  const view = packageReference(path.resolve(process.argv[2]));
  const archive = JSON.stringify(view);
  const {internationalArchive,...core} = view;
  const parts = {core:JSON.stringify(core), frise:JSON.stringify({version:view.version, internationalArchive})};
  const environment = fs.readFileSync(path.join(__dirname, "../assets/livepalmes-environment.js"), "utf8")
    .replace(reader, "/__nap");
  let base;
  function send(response, status, text, mime = "application/json; charset=utf-8") {
    response.writeHead(status, {"Content-Type":mime, "Cache-Control":"no-store"});
    response.end(text);
  }
  const server = await startStaticServer(new Map(), {handleRequest(url, response) {
    if (url.pathname === "/") {
      response.writeHead(302, {Location:entry});
      response.end();
    } else if (url.pathname === configPath) {
      send(response, 200, 'window.LIVEPALMES_ENVIRONMENT="test";\n' + environment.replace('napReaderUrl: "/__nap"', `napReaderUrl: "${base}/__nap"`), "application/javascript; charset=utf-8");
    } else if (url.pathname === "/__historique") send(response, 200, archive);
    else if (url.pathname === "/__nap") {
      const part = url.searchParams.get("action") === "palmares" && url.searchParams.get("archive");
      if (Object.hasOwn(parts, part)) {
        send(response, 200, parts[part]);
        return true;
      }
      if (!["swimmer", "search", "records", "category-benchmarks", "palmares"].includes(url.searchParams.get("action")) || url.search.length > 640) {
        send(response, 400, '{"error":"Consultation non disponible."}');
        return true;
      }
      fetch(reader + url.search, {signal:AbortSignal.timeout(15000)})
        .then(async remote => send(response, remote.status, await remote.text()))
        .catch(() => send(response, 502, '{"error":"Lecteur TEST indisponible."}'));
    } else return false;
    return true;
  }});
  base = server.baseUrl;
  console.log(base + entry);
}

main().catch(error => { console.error(error.message); process.exitCode = 1; });
