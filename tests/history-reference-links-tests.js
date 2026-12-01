"use strict";

const assert = require("node:assert/strict");
const fs = require("node:fs");
const vm = require("node:vm");

const loader = fs.readFileSync("performances/public/historique-reference-loader.js","utf8");
const current = "a".repeat(64);
const former = "b".repeat(64);
const archive = {
  data:{}, "international-data":{}, internationalArchive:{}, links:[],
  identities:[{database:current,historical:"fiche-conservée"},{database:former,historical:"ancienne-fiche"}],
  identityEdits:{redirects:[{from:"ancienne-fiche",to:"fiche-conservée"}]}
};

async function open(athlete) {
  const navigations = [];
  const requests = [];
  const elements = new Map();
  const location = {
    hostname:"localhost", search:"?palmares=reference",
    hash:athlete ? "#" + new URLSearchParams({vue:"Par nageur", athlete, volet:"national"}) : "",
    replace(url) { navigations.push(url); }
  };
  const window = {};
  window.parent = window;
  const document = {
    getElementById(id) {
      if (!elements.has(id)) elements.set(id,{});
      return elements.get(id);
    },
    createElement() { return {}; },
    body:{appendChild(script) { script.onload(); }}
  };
  async function fetch(url) {
    requests.push(url);
    if (url === "/__historique") return {ok:true,json:async()=>archive};
    assert.match(url,/^public\/historique-international-cadre\.html\?/);
    return {ok:true,text:async()=>'<script type="application/json" id="archive"></script>'};
  }
  vm.runInNewContext(loader,{window,document,location,fetch,AbortSignal,URLSearchParams});
  await new Promise(resolve=>setImmediate(resolve));
  assert.equal(requests.length,2,"A legacy link uses only the existing archive and template requests.");
  assert.equal(elements.get("archive-loading").textContent,undefined);
  return {navigations,reference:window.LivePalmesHistoryReference};
}

(async()=>{
  const destination = "/performances/nageur.html?palmares=reference&athlete=" + current + "&vue=palmares&volet=national";
  for (const key of [former,"ancienne-fiche",current,"fiche-conservée"]) {
    const {navigations} = await open(key);
    assert.deepEqual(navigations,[destination],key);
  }
  const {navigations,reference} = await open();
  assert.deepEqual(navigations,[]);
  assert.equal(reference.profileHref(former,"national"),destination);
  assert.equal(reference.profileHref("inconnue"),null);
  console.log("Historique : anciens identifiants et liens vers la fiche conservée, volet inchangé.");
})().catch(error=>{console.error(error);process.exitCode=1;});
