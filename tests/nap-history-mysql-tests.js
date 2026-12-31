"use strict";

const assert = require("node:assert/strict");
const { createHash } = require("node:crypto");
const { gzipSync, gunzipSync } = require("node:zlib");
const mysql = require("../functions/node_modules/mysql2/promise");
const { career, clubCareer, clubs, search, summaryByNapId, readPublic, readArchive } = require("../functions/nap-history-reader");
const { approvedHistoryOperation, confirmation } = require("../functions/nap-history-operation");
const { approvedHistoryViewOperation } = require("../functions/nap-history-view-operation");
const { planHistoryIdentityChange } = require("../functions/nap-history-identity-plan");
const { createHistoryIdentityPublication, journalDdl } = require("../functions/nap-history-identity-publication");
const {createHistoryIdentityReview} = require("../functions/nap-history-identity-review");
const {createHistoryIdentityStore} = require("../functions/nap-history-identity-store");
const {initialiseHistoryIdentity} = require("../functions/nap-history-identity-setup");
const { applyLot, preview, restoreVersion } = require("../tools/nap-history-import");
const { startStaticServer, launchBrowser, evaluate, waitFor } = require("../tools/capture-portal-design");

const id = label => createHash("sha256").update(label).digest("hex");
const people = [
  {id: id("one"), name: "Andrée RENARD", birthYear: 1980, napId: 1, aliases: ["Andrée LE BAIL"]},
  {id: id("two"), name: "Denise MARTIN", birthYear: 1963, napId: null, aliases: []},
  {id: id("three"), name: "Anne PINOT", birthYear: 1998, napId: 3, aliases: []},
  {id: id("four"), name: "Denise CLAIR", birthYear: 1965, napId: null, aliases: []}
];
const source = {id: id("source"), year: 1988, title: "Protocole de vérification", url: "https://example.test/results.pdf", coverage: "Relevé partiel"};
const relay = {id: id("relay"), circuit: "FR", year: 1988, discipline: "Piscine", kind: "Relais", event: "4 × 100 m · Surface",
  category: "Senior", sex: "F", rank: 1, time: "2:34.12", club: "CNX", label: "Club fictif", source: source.id, page: 4,
  people: people.slice(0, 2).map(person => person.id)};
const emptyRelay = {...relay, id: id("empty-relay"), rank: 2, time: "2:38.20", people: []};
const committeeRelay = {...relay, id: id("committee-relay"), rank: 3, club: null, label: "Comité fictif", people: []};
const lot = {format: 1, people, sources: [source], clubs: [{id: "CNX", name: "Club fictif"}],
  awards: [relay, emptyRelay, committeeRelay, ...Array.from({length: 27}, (_, index) => ({...relay,
  id: id(`award-${index}`), year: 1989 + index, circuit: "EDF", kind: "Individuel", rank: 2, club: null,
  people: [people[0].id]}))], selections: [{person: people[2].id, edition: "2015-a", year: 2015, label: "Jeux fictifs"}]};

function fixtureHandler(pool) {
  return (url, response) => {
    if (url.pathname !== "/__palmares") return false;
    const params = url.searchParams;
    const read = readPublic(pool, Object.fromEntries(params));
    read.then(payload => {
      response.writeHead(payload ? 200 : 404, {"Content-Type": "application/json; charset=utf-8"});
      response.end(JSON.stringify(payload));
    }).catch(() => { response.writeHead(500); response.end(); });
    return true;
  };
}

async function browserProof(pool) {
  const { server, baseUrl } = await startStaticServer(new Map(), { handleRequest: fixtureHandler(pool) });
  let browser;
  try {
    browser = await launchBrowser();
    const client = browser.client;
    await client.send("Network.enable");
    await client.send("Network.setBlockedURLs", {urls: ["https://*"]});
    await client.send("Emulation.setDeviceMetricsOverride", {width: 390, height: 915, deviceScaleFactor: 1, mobile: true});
    await client.send("Page.addScriptToEvaluateOnNewDocument", {source: `
      window.LIVEPALMES_ENVIRONMENT='test';
      const native=window.fetch.bind(window);
      window.fetch=(request, options)=>{
        const url=new URL(request, location.href);
        if(url.origin===location.origin) return native(request, options);
        const id=url.searchParams.get('id');
        return Promise.resolve(new Response(JSON.stringify({source:'nap', swimmer:{id,
          name:id==='3'?'Anne PINOT':id==='4'?'Pierre COURTOIS':'Andrée RENARD', birthYear:1998,
          rows:[], performanceCount:0}, data:{records:[],franceRecords:[]}}),{headers:{'Content-Type':'application/json'}}));
      };`});
    async function find(query, hint) {
      await client.send("Page.navigate", {url: baseUrl + "/performances/nageur.html?palmares=atelier"});
      assert.ok(await waitFor(client, "typeof LivePalmesSwimmerHistory !== 'undefined' && LivePalmesSwimmerHistory.workshop"));
      await evaluate(client, `const input=document.querySelector('#swimmerSearchInput');input.value=${JSON.stringify(query)};
        input.dispatchEvent(new Event('input'));return true;`);
      assert.ok(await waitFor(client, `document.querySelector('[data-swimmer-id]')?.innerText.includes(${JSON.stringify(hint)})`), query);
      assert.equal(await evaluate(client, "return document.querySelectorAll('[data-swimmer-id]').length"), 1);
      await evaluate(client, "document.querySelector('[data-swimmer-id]').click();return true;");
    }
    await find("Denise Martin", "Palmarès");
    assert.ok(await waitFor(client, "document.querySelector('#career-name')?.innerText.includes('Denise MARTIN')"));
    assert.equal(await evaluate(client, "return document.querySelector('#career-performances') === null"), true);
    await find("Andree Le Bail", "Performances · Palmarès");
    assert.ok(await waitFor(client, "document.querySelector('.swimmer-palmares-link')?.textContent==='Voir le palmarès'"));
    await evaluate(client, "document.querySelector('.swimmer-palmares-link').click();return true;");
    assert.ok(await waitFor(client, "document.querySelector('#career-name')?.innerText.normalize().includes('Andrée RENARD')"));
    assert.ok(await waitFor(client, "document.querySelectorAll('#career-awards li').length===25"));
    await evaluate(client, "document.querySelector('#career-awards button').click();return true;");
    assert.ok(await waitFor(client, "document.querySelectorAll('#career-awards li').length===28"));
    assert.equal(await evaluate(client, "return document.documentElement.scrollWidth <= innerWidth"), true);
    await evaluate(client, `const club=[...document.querySelectorAll('#career-awards a')].find(link=>link.textContent==='Palmarès du club');
      club.click();return true;`);
    assert.ok(await waitFor(client, "document.querySelector('#career-name')?.textContent==='Club fictif'"));
    assert.ok(await waitFor(client, "document.querySelector('#career-summary')?.innerText.includes('2 médailles')"));
    assert.equal(await evaluate(client, "return document.querySelectorAll('#career-awards li').length"), 2);
    assert.equal(await evaluate(client, "return [...document.querySelectorAll('#career-awards li')].filter(li=>li.textContent.includes('Composition à retrouver')).length"), 1);
    await client.send("Page.navigate", {url: baseUrl + "/performances/palmares-nageur.html?palmares=atelier&podiums=1&year=1988"});
    assert.ok(await waitFor(client, "document.querySelectorAll('#career-awards li').length===3"));
    assert.equal(await evaluate(client, "return getComputedStyle(document.querySelector('#career-awards button')).display"), "none");
    assert.equal(await evaluate(client, "return document.querySelector('#career-podium-filters select').selectedOptions[0].textContent"), "1988 · Relevé partiel");
    await find("Anne Pinot", "Performances · Palmarès");
    assert.ok(await waitFor(client, "document.querySelector('.swimmer-selection-count')?.textContent==='1 sélection'"));
    assert.equal(await evaluate(client, "return /médaille/i.test(document.querySelector('.swimmer-medal-international').innerText)"), false);
    await find("Pierre Courtois", "Performances");
    assert.ok(await waitFor(client, "document.querySelector('#swimmerTitle')?.textContent.includes('Pierre COURTOIS')"));
    assert.equal(await evaluate(client, "return document.querySelectorAll('.swimmer-palmares-link').length"), 0);
  } finally {
    browser?.cleanup();
    server.close();
  }
}

async function main() {
  assert.equal(process.env.NAP_TEAM_FIXTURE_ALLOWED, "isolated-ci");
  assert.ok(process.env.NAP_TEAM_FIXTURE_PASSWORD);
  const database = `lp_history_fixture_${Date.now()}_${process.pid}`;
  const settings = { host: "127.0.0.1", port: 33317, user: "root", password: process.env.NAP_TEAM_FIXTURE_PASSWORD,
    dateStrings: true, supportBigNumbers: true, bigNumberStrings: true, connectionLimit: 5, multipleStatements: false };
  const admin = await mysql.createConnection(settings);
  let pool, created = false;
  try {
    const [[runtime]] = await admin.query("SELECT VERSION() AS version");
    assert.match(runtime.version, /^5\.7\./);
    await admin.query(`CREATE DATABASE ${database} CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci`);
    created = true;
    pool = mysql.createPool({...settings, database});
    await pool.query("CREATE TABLE nageurs (id INT PRIMARY KEY, nom VARCHAR(80), prenom VARCHAR(80), date DATE, sexe CHAR(1), club VARCHAR(16), INDEX nageurs_clef(nom,prenom,date), INDEX livepalmes_prenom_nom(prenom,nom,date,id))");
    await pool.query("CREATE TABLE perfs (id INT PRIMARY KEY, nageur INT)");
    await pool.query("CREATE TABLE clubs (num_club INT PRIMARY KEY, abre_club VARCHAR(40), nom_club VARCHAR(160))");
    await pool.query("CREATE TABLE livepalmes_swimmer_merges (swimmer_id INT PRIMARY KEY, target_id INT)");
    await pool.query("INSERT INTO nageurs VALUES (1,'RENARD','Andrée','1980-02-03','F',NULL),(3,'PINOT','Anne','1998-04-05','F',NULL),(4,'COURTOIS','Pierre','1987-05-06','M',NULL),(52,'JOLY','Denise','1963-05-06','F',NULL)");
    await pool.query("INSERT INTO perfs VALUES (11,1),(12,3),(13,4)");
    const nativeSnapshot = async () => Promise.all([pool.query("SHOW CREATE TABLE nageurs"), pool.query("SHOW CREATE TABLE perfs"),
      pool.query("SELECT * FROM nageurs ORDER BY id"), pool.query("SELECT * FROM perfs ORDER BY id")]).then(values => values.map(value => value[0]));
    const nativeBefore = await nativeSnapshot();
    const first = preview(lot);
    const operation = (phase, extras = {}) => approvedHistoryOperation(pool, {phase, confirmation, version: first.version, ...extras}, first.version);
    const planned = await operation("prepare", {lot});
    assert.deepEqual(planned.existing, []);
    await assert.rejects(operation("apply", {lot, ...planned, phase:"apply", schemaHash:"incorrect"}), /simulation/);
    const installed = await operation("apply", {lot, planHash:planned.planHash, schemaHash:planned.schemaHash});
    assert.equal(installed.created.length, 9);
    assert.deepEqual((await operation("verify")).totals, planned.totals);
    assert.equal((await search(pool, "Courtois")).swimmers[0].historyId, null);
    assert.equal(first.changes.awards.added.length, 30);
    assert.equal(first.checks.clubMedalsWithoutRoster, 1);
    const results = await Promise.all([applyLot(pool, lot, first), applyLot(pool, lot, first)]);
    assert.equal(results.filter(result => result.changed).length, 0);
    assert.deepEqual(await summaryByNapId(pool, "3"), {athlete: people[2].id, name: "Anne PINOT", birthYear: 1998, napId: 3,
      national: [0, 0, 0], international: [0, 0, 0], selections: 1});
    assert.deepEqual((await career(pool, people[1].id)).summary.national, [1, 0, 0]);
    assert.deepEqual(await clubs(pool), {clubs: [{id: "CNX", name: "Club fictif"}]});
    const club = await clubCareer(pool, "CNX");
    assert.deepEqual(club.summary.national, [1, 1, 0]);
    assert.equal(club.awards.length, 2);
    assert.equal(club.awards.find(row => row.id === emptyRelay.id).hasRoster, false);
    const podium = await readPublic(pool, {year:"1988", discipline:"Piscine"});
    assert.equal(podium.awards.length, 3);
    assert.equal(podium.awards.find(row => row.id === emptyRelay.id).people.length, 0);
    assert.equal(podium.awards.find(row => row.id === relay.id).people.length, 2);
    assert.deepEqual(await readPublic(pool, {years:"1"}), {years:[{year:1988,partial:true}]});
    for (const name of ["Andree Renard", "Le Bail Andree"]) {
      const matches = (await search(pool, name)).swimmers;
      assert.equal(matches.length, 1);
      assert.equal(matches[0].napId, "1");
      assert.equal(matches[0].historyId, people[0].id);
      assert.equal(matches[0].birthYear, "1980");
      assert.ok(!JSON.stringify(matches).includes("1980-02-03"));
    }
    const page = await career(pool, people[0].id);
    const last = await career(pool, people[0].id, page.next);
    assert.equal(new Set([...page.awards, ...last.awards].map(award => award.id)).size, 28);
    const corrected = structuredClone(lot);
    corrected.awards[0].time = "2:34.00";
    corrected.awards[1].people = [people[0].id];
    const correction = preview(corrected, lot);
    assert.deepEqual(new Set(correction.changes.awards.updated), new Set([relay.id, emptyRelay.id]));
    assert.deepEqual(correction.changes.awards.added, []);
    assert.deepEqual(correction.changes.awards.removed, []);
    await assert.rejects(applyLot(pool, corrected, {...correction, previous: null}), /active a changé/);
    const interrupted = {getConnection: async () => {
      const connection = await pool.getConnection();
      return {beginTransaction: () => connection.beginTransaction(), rollback: () => connection.rollback(),
        commit: () => connection.commit(), destroy: () => connection.destroy(), release: () => connection.release(),
        execute(spec, values) {
          if (spec.sql.startsWith("INSERT INTO livepalmes_history_awards")) throw new Error("Échec simulé");
          return connection.execute(spec, values);
        }};
    }};
    await assert.rejects(applyLot(interrupted, corrected, correction), /Échec simulé/);
    const [[stored]] = await pool.execute("SELECT COUNT(*) AS total FROM livepalmes_history_versions WHERE id=?", [correction.version]);
    assert.equal(Number(stored.total), 0);
    await applyLot(pool, corrected, correction);
    assert.equal((await career(pool, people[1].id)).awards[0].chrono, "2:34.00");
    assert.deepEqual((await clubCareer(pool, "CNX")).summary.national, [1, 1, 0]);
    assert.deepEqual((await summaryByNapId(pool, "1")).national, [1, 1, 0]);
    await assert.rejects(career(pool, people[0].id, page.next), /mis à jour/);
    await restoreVersion(pool, correction.version, first.version);
    assert.equal((await career(pool, people[1].id)).awards[0].chrono, "2:34.12");
    const former = {n:"Denise CLAIR",s:"F",b:1965,y:1988,cl:"CNX"};
    const view = {version:first.version, data:{rows:[former]}, "international-data":{editions:[],people:{
      "edf-clair":{national:"F|deniseclair|1965",name:"Denise CLAIR",aliases:[]},
      "edf-martin":{national:"F|denisemartin|1963",name:"Denise MARTIN",aliases:[]}
    }}, identities:[
      {historical:"F|denisemartin|1963",database:people[1].id},
      {historical:"F|deniseclair|1965",database:people[3].id},
      {historical:"F|andreerenard|1980",database:people[0].id},
      {historical:"F|annepinot|1998",database:people[2].id}
    ], links:[{napId:"1",historical:"F|andreerenard|1980",selections:0},{napId:"3",historical:"F|annepinot|1998",selections:1}], internationalArchive:{editions:[{id:"2015-a"}]}};
    const original = JSON.stringify(view);
    const expected = {version:first.version, digest:id(original)};
    const payload = gzipSync(original).toString("base64");
    const viewOperation = (phase, extra = {}) => approvedHistoryViewOperation(pool, {phase, confirmation, ...expected, ...extra}, expected);
    await assert.rejects(viewOperation("prepare", {payload:gzipSync("{}").toString("base64")}), /Empreinte/);
    const viewBefore = await viewOperation("prepare", {payload});
    assert.equal(viewBefore.exists,false);
    await assert.rejects(viewOperation("apply", {payload, planHash:viewBefore.planHash}), /simulation/);
    const installedView = await viewOperation("apply", {payload, planHash:viewBefore.planHash, schemaHash:viewBefore.schemaHash});
    assert.equal(installedView.created,true);
    assert.equal((await viewOperation("verify")).parts.length,2);
    for (const [part, key] of [["core","data"],["frise","internationalArchive"]]) {
      const publicView = JSON.parse(gunzipSync(await readArchive(pool,part)).toString("utf8"));
      assert.equal(publicView.version,first.version);
      assert.deepEqual(publicView[key],view[key]);
    }
    const retryView = await viewOperation("prepare", {payload});
    assert.equal((await viewOperation("apply", {payload, planHash:retryView.planHash, schemaHash:retryView.schemaHash})).parts.length,2);
    await identityServiceProof(pool, view);
    await identityPublicationProof(pool, view);
    assert.deepEqual(await nativeSnapshot(), nativeBefore);
    await browserProof(pool);
    const verified = await operation("verify");
    await operation("deactivate", {schemaHash:verified.schemaHash});
    assert.equal(await summaryByNapId(pool, "1"), null);
    console.log("MySQL isolé et navigateur : import atomique, reprise, retour arrière, trois parcours nageurs, alias, relais et confidentialité.");
  } finally {
    if (pool) await pool.end();
    if (created) await admin.query(`DROP DATABASE ${database}`);
    await admin.end();
  }
}

async function identityServiceProof(pool, originalView) {
  await assert.rejects(initialiseHistoryIdentity(pool,id("version inconnue")),/lot actif/);
  const setup = await initialiseHistoryIdentity(pool, originalView.version);
  assert.equal(setup.awards,lot.awards.length);
  assert.equal(setup.created.length,2);
  assert.deepEqual((await initialiseHistoryIdentity(pool,originalView.version)).created,[]);
  const db = {collection:()=>({doc:uid=>({get:async()=>({exists:true,data:()=>({
    status:"active",capabilities:uid === "national" ? {"engagements.national.manage":true} : {"admin.full":true}
  })})})})};
  class HttpsError extends Error {
    constructor(code,message) { super(message); this.code = code; }
  }
  let storeOpens = 0;
  const service = createHistoryIdentityReview({db,HttpsError,writesEnabled:true,getStore() {
    storeOpens++;
    return createHistoryIdentityStore(pool);
  }});
  const call = (operation,args={},uid="national") => service.handle({data:{...args,operation},auth:{uid}});
  await assert.rejects(call("search",{type:"history",query:"Denise"},"general"),{code:"permission-denied"});
  assert.equal(storeOpens,0);
  const {swimmers} = await call("search",{type:"history",query:"Denise"});
  assert.equal(swimmers.length,2);
  const change = {kind:"former-name",version:originalView.version,keep:people[1].id,remove:people[3].id};
  await assert.rejects(call("preview",change),/naissance diffèrent/);
  const correction = {...change,birthYear:1963};
  const reviewed = await call("preview",correction);
  assert.deepEqual(reviewed.birthYearCorrection,{from:1965,to:1963});
  await assert.rejects(call("confirm",{...correction,birthYear:1965,token:reviewed.token}),/aperçu a changé/);
  const applied = await call("confirm",{...correction,token:reviewed.token});
  const core = JSON.parse(gunzipSync(await readArchive(pool,"core")));
  const frise = JSON.parse(gunzipSync(await readArchive(pool,"frise")));
  assert.equal(core.version,applied.version);
  assert.equal(frise.version,core.version);
  assert.deepEqual(core.data.rows,originalView.data.rows);
  assert.deepEqual(core.identityEdits.redirects,[{from:"F|deniseclair|1965",to:"F|denisemartin|1963",formerName:"Denise CLAIR"}]);
  assert.deepEqual(frise.internationalArchive.historyIdentityProfiles.map(row=>row.historical),[
    "F|denisemartin|1963","F|denisemartin|1963"
  ]);
  assert.equal((await call("search",{type:"history",query:"Clair"})).swimmers[0].historyId,people[1].id);
  const {swimmers:[chronos]} = await call("search",{type:"chronos",query:"Joly"});
  assert.equal(chronos.birthYear,1963);
  assert.ok(!JSON.stringify(chronos).includes("1963-05-06"));
  const link = {kind:"attach-chronos",version:core.version,keep:people[1].id,napId:chronos.napId};
  const linked = await call("preview",link);
  await call("confirm",{...link,token:linked.token});
  assert.equal((await summaryByNapId(pool,52)).athlete,people[1].id);
  assert.deepEqual(JSON.parse(gunzipSync(await readArchive(pool,"core"))).links,[...originalView.links,{
    napId:"52",historical:"F|denisemartin|1963",selections:0
  }]);
  assert.equal((await call("history")).operation.token,linked.token);
  await call("undo",{token:linked.token});
  await call("undo",{token:reviewed.token});
  assert.equal((await call("history")).operation.canUndo,false);
  assert.equal(JSON.parse(gunzipSync(await readArchive(pool,"core"))).version,originalView.version);

  const merge = {...correction,kind:"merge",keep:change.remove,remove:change.keep};
  const mergeReview = await call("preview",merge);
  assert.deepEqual(mergeReview.medals.FR,[1,0,0]);
  await call("confirm",{...merge,token:mergeReview.token});
  const merged = (await call("search",{type:"history",query:"Martin"})).swimmers;
  assert.deepEqual(merged.map(row=>[row.historyId,row.name,row.birthYear]),[[change.remove,"Denise CLAIR",1963]]);
  assert.deepEqual((await career(pool,change.remove)).summary.national,[1,0,0]);
  assert.deepEqual((await clubCareer(pool,"CNX")).summary.national,[1,1,0]);
  await call("undo",{token:mergeReview.token});
  assert.equal((await call("search",{type:"history",query:"Clair"})).swimmers[0].birthYear,1965);

  const rename = {kind:"rename",version:originalView.version,keep:change.keep,name:"Denise MARTIN-CLAIR"};
  const renameReview = await call("preview",rename);
  await call("confirm",{...rename,token:renameReview.token});
  assert.equal((await career(pool,change.keep)).summary.name,rename.name);
  assert.equal((await call("search",{type:"history",query:"Martin"})).swimmers[0].historyId,change.keep);
  await call("undo",{token:renameReview.token});
  assert.equal(JSON.parse(gunzipSync(await readArchive(pool,"core"))).version,originalView.version);
  console.log("MySQL isolé : recherche nationale, fusion, ancien nom, correction du nom, Chronos et annulation via le service du portail.");
}

async function identityPublicationProof(pool, originalView) {
  const {lot:next, ...review} = planHistoryIdentityChange(lot, {
    kind:"rename", version:originalView.version, keep:people[1].id, name:"Denise RIVIÈRE"
  });
  const view = {...originalView, version:review.after,
    data:{rows:[{n:people[1].name, canonical:review.name, b:people[1].birthYear}]}};
  const publication = createHistoryIdentityPublication(pool);
  const input = {lot:next, review, view, uid:"fixture-national"};
  const active = async part => JSON.parse(gunzipSync(await readArchive(pool,part)));
  const interrupted = createHistoryIdentityPublication({getConnection:async () => {
    const connection = await pool.getConnection();
    return {
      beginTransaction:() => connection.beginTransaction(), commit:() => connection.commit(),
      rollback:() => connection.rollback(), release:() => connection.release(), destroy:() => connection.destroy(),
      execute(spec, values) {
        if (spec.sql.startsWith("INSERT INTO livepalmes_history_identity_changes")) throw new Error("Échec du journal simulé");
        return connection.execute(spec, values);
      }
    };
  }});
  await assert.rejects(publication.publish({...input, view:{...view, data:{rows:[{birthYear:"1963-01-03"}]}}}), /années de naissance/);
  await assert.rejects(interrupted.publish(input), /Échec du journal simulé/);
  assert.equal((await active("core")).version, originalView.version);
  assert.equal((await publication.lastOperation()).operation.canUndo, false);
  const [[saved]] = await pool.execute(`SELECT
    (SELECT COUNT(*) FROM livepalmes_history_versions WHERE id=?) AS versions,
    (SELECT COUNT(*) FROM livepalmes_history_view WHERE version_id=?) AS parts`, [review.after, review.after]);
  assert.equal(Number(saved.versions), 0);
  assert.equal(Number(saved.parts), 0);

  const attempts = await Promise.all([publication.publish(input), publication.publish(input)]);
  assert.equal(attempts.filter(result => result.changed).length, 1);
  assert.deepEqual((await active("core")).data.rows, view.data.rows);
  assert.equal((await active("frise")).version, review.after);
  assert.equal((await search(pool, "Denise Martin")).swimmers[0].name, review.name);
  assert.equal((await publication.lastOperation()).operation.canUndo, true);
  await assert.rejects(publication.publish({...input, view:{...view, data:{rows:[]}}}), /ne correspond pas/);

  const second = planHistoryIdentityChange(next, {
    kind:"rename", version:review.after, keep:people[1].id, name:"Denise LE GALL"
  });
  const {lot:secondLot, ...secondReview} = second;
  const secondView = {...view, version:second.after,
    data:{rows:[{...view.data.rows[0], canonical:second.name}]}};
  await publication.publish({lot:secondLot, review:secondReview, view:secondView, uid:"fixture-national"});
  await assert.rejects(publication.restore({token:review.token, uid:"fixture-national"}), /active a changé/);
  await publication.restore({token:second.token, uid:"fixture-reviewer"});
  const undo = {token:review.token, uid:"fixture-reviewer"};
  assert.equal((await publication.restore(undo)).changed, true);
  assert.equal((await publication.restore(undo)).changed, false);
  assert.equal((await active("core")).version, originalView.version);
  assert.equal((await active("frise")).version, originalView.version);
  assert.equal((await career(pool, people[1].id)).summary.name, people[1].name);
  assert.equal((await publication.lastOperation()).operation.canUndo, false);
  const [journal] = await pool.query("SELECT actor_uid,undo_uid FROM livepalmes_history_identity_changes ORDER BY sequence_id DESC LIMIT 2");
  assert.deepEqual(journal.map(row=>[row.actor_uid,row.undo_uid]), [
    ["fixture-national","fixture-reviewer"],["fixture-national","fixture-reviewer"]
  ]);
  console.log("MySQL isolé : activation atomique des deux vues, journal, échec sans effet, concurrence et restauration vérifiés.");
}

main().catch(error => { console.error(error); process.exitCode = 1; });
