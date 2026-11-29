"use strict";

const fs = require("node:fs");
const { startStaticServer, launchBrowser, evaluate, waitFor } = require("./capture-portal-design");

async function main() {
  const { archive, names } = JSON.parse(fs.readFileSync(0, "utf8"));
  const route = "/extraction-selections.html";
  const { server, baseUrl } = await startStaticServer(new Map([[route, archive]]));
  let browser;
  try {
    browser = await launchBrowser();
    const client = browser.client;
    await client.send("Network.enable");
    await client.send("Network.setBlockedURLs", { urls: ["https://*"] });
    await client.send("Page.navigate", { url: baseUrl + route });
    if (!await waitFor(client, "typeof careerEntries === 'function' && typeof swimmerIndex === 'function'"))
      throw new Error("L’archive ne fournit pas son décompte des sélections.");
    const editions = await evaluate(client, `
      const index = swimmerIndex();
      return Object.fromEntries(${JSON.stringify(names)}.map(name => {
        const athlete = index.get(nameKey(displaySwimmer(name)));
        return [name, athlete ? careerEntries(athlete, "").map(({edition}) => String(edition.id)) : []];
      }));
    `);
    process.stdout.write(JSON.stringify(editions));
  } finally {
    browser?.cleanup();
    server.close();
  }
}

main().catch(error => { console.error(error.message); process.exitCode = 1; });
