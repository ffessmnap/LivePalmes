"use strict";
const fs = require("node:fs");
const assert = require("node:assert/strict");
const {startStaticServer, launchBrowser, evaluate, waitFor} = require("../tools/capture-portal-design");

// Keep the portal layout and navigation, substitute the Firebase service before
// startup, and block every external request in the browser fixture.
function setup() {
  document.body.dataset.adminAuth = "unlocked";
  document.getElementById("adminPortalDashboard").hidden = false;
  document.getElementById("adminPortalLoginPanel").hidden = true;
  window.calls = [];
  window.restrict = false;
  const row = {swimmerId:"1",name:"Zoé Démo",sex:"F",category:"J",course:"100SF",club:"Test",rank:1,timeValue:4801,threshold:5000,competition:"Meeting de test",minimum:true,meeting:"met",local:"met",status:"qualified"};
  const grid = [{sex:"F",category:"J",course:"100SF",threshold:5000,topLimit:8},{sex:"M",category:"S",course:"100SF",threshold:4500,topLimit:null}];
  const rows = [row, {...row,course:"50SF"},
    {...row,swimmerId:"2",name:"Jean Exemple",category:"S",sex:"M",meeting:"missing",status:"minimum"},
    ...Array.from({length:39}, (_, i) => ({...row,swimmerId:String(i+3),name:"Nageur Test " + i,sex:"M"}))];
  const service = {httpsCallable: name => async input => {
    if (name !== "listEngagementClubSwimmers") throw Error("Unexpected callable " + name);
    calls.push(input);
    if (window.fail) throw new Error("Indisponible");
    const data = {ok:true, source:"nap", clubId:input.activeClubId, seasonId:"2026-2027", available:input.activeClubId === "1"};
    if (data.available && input.qualificationView === "club") Object.assign(data,{rows, grid});
    if (data.available && input.qualificationView === "course") {
      if (window.hold) await new Promise(resolve => { window.release = resolve; });
      data.rows = [row];
    }
    return {data};
  }};
  window.LivePalmesAppConfig = {firebaseConfig:{}};
  window.firebase = {apps:[{}],initializeApp(){},app:()=>({functions:()=>service}),functions:()=>service};
  window.fixtureState = {adminAuth:{hasCapability:cap=>cap === "engagements.club.manage" && !restrict},activeAuthUid:"u",currentAccessProfile:{clubId:"1"},activeEngagementsNavEntry:"club",activeEngagementNationalTab:"deletions"};
  const context = {state:fixtureState,config:{portalCallSamples:new Map(),PORTAL_FRENCH_ERROR_REPLACEMENTS:[],ENGAGEMENT_ROUTE_BY_HASH:{}},actions:{},elements:{}};
  window.navigation = LivePalmesPortalNavigation.create(context);
  window.go = hash => { history.replaceState(null,"",hash); navigation.updateNavigationView(); };
  addEventListener("hashchange",navigation.updateNavigationView);
  go("#espace-club");
}

async function main() {
  const html = fs.readFileSync("portail.html","utf8").replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi,"")
    .replace("data-portal-style-src=\"assets/livepalmes-club-france.css", "href=\"assets/livepalmes-club-france.css")
    .replace("</body>", '<script src="/assets/livepalmes-france-grid.js"></script><script src="/assets/livepalmes-club-france.js"></script><script src="/assets/portal/navigation.js"></script></body>');
  const {baseUrl,server} = await startStaticServer(new Map([["/portail.html",html]]));
  let browser;
  try {
    browser = await launchBrowser();
    const {client} = browser;
    const js = code => evaluate(client,code);
    const until = async expression => assert.ok(await waitFor(client,expression),expression);
    for (const width of [1440,390,320]) {
      await client.send("Emulation.setDeviceMetricsOverride",{width,height:900,deviceScaleFactor:1,mobile:width<700});
      await client.send("Page.navigate",{url:baseUrl+"/portail.html"});
      await until("window.LivePalmesClubFrance && window.LivePalmesPortalNavigation");
      await js("(" + setup + ")()");
      await until("!document.querySelector('[data-club-france-link]').hidden");
      assert.deepEqual(await js("return calls.map(c=>c.qualificationView)"),["summary"]);
      await js("document.querySelector('[data-club-france-link]').click()");
      await until("!document.querySelector('#clubFranceView').hidden && document.querySelectorAll('.cf-athlete').length === 40");
      assert.equal(await js("return document.querySelector('[data-admin-view-link=clubFrance]').getAttribute('aria-current')"),"page");
      const count = () => js("return document.querySelector('[data-cf-count]').textContent");
      const select = (filter, value) => js("const el=document.querySelector('[data-cf-filter=" + filter + "]');el.value=" + JSON.stringify(value) + ";el.dispatchEvent(new Event('change',{bubbles:true}))");
      assert.equal(await count(), "40 sur 41 nageurs", "Two courses for one swimmer count once");
      await js("document.querySelector('[data-cf-more=club]').click()");
      assert.equal(await count(), "41 nageurs");
      assert.equal(await js("return document.querySelectorAll('.cf-athlete').length"), 41);
      await select("category", "J");
      assert.equal(await count(), "40 nageurs");
      await select("status", "minimum");
      assert.equal(await count(), "0 nageur");
      await select("category", "");
      assert.equal(await count(), "1 nageur");
      await select("status", "");
      assert.equal(await count(), "40 sur 41 nageurs");
      const bounds = await js("return [...document.querySelector('.cf-filters').children].map(el=>{const b=el.getBoundingClientRect();return [b.top,b.left,b.right]})");
      assert.ok(bounds.every(([top,left,right])=>top===bounds[0][0] && left>=0 && right<=width+1),"Filters stay on one row within the viewport at "+width+" "+JSON.stringify(bounds));
      await js("const field=document.querySelector('[data-cf-filter=name]');field.value='zoe';field.dispatchEvent(new Event('input',{bubbles:true}))");
      assert.equal(await count(), "1 nageur");
      await js("document.querySelector('[data-cf-sex=M]').click()");
      assert.equal(await count(), "0 nageur");
      await js("document.querySelector('[data-cf-sex=F]').click()");
      assert.equal(await count(), "1 nageur");
      assert.equal(await js("return document.querySelectorAll('.cf-athlete').length"),1);
      assert.deepEqual(await js("return calls.map(c=>c.qualificationView)"),["summary","club"]);
      await js("document.querySelector('[href=\"#club-qualifications-epreuves\"]').click()");
      await until("document.querySelector('.cf-grid')");
      assert.equal(await js("return document.querySelector('[data-cf-count]')"), null);
      assert.equal(await js("return document.querySelectorAll('.cf-grid tbody tr').length"),1);
      assert.match(await js("return document.querySelector('[data-cf-cell]').getAttribute('aria-label')"),/50\.00 ou Top 8/);
      await js("document.querySelector('[data-cf-cell]').click()");
      await until("document.querySelector('[data-cf-detail] table')");
      assert.deepEqual(await js("return calls.at(-1)"),{qualificationView:"course",activeClubId:"1",profileId:"J",sex:"F",course:"100SF",seasonId:"2026-2027"});
      await js("window.hold=true;document.querySelector('[data-cf-cell]').click()");
      await until("window.release");
      await js("fixtureState.currentAccessProfile={clubId:'2'};navigation.updateNavigationView();release()");
      await until("document.querySelector('[data-france-content]').textContent.includes('Aucun nageur qualifié')");
      assert.ok(await js("return [...document.querySelectorAll('[data-club-france-link]')].every(el=>el.hidden) && !document.querySelector('#clubFranceView').textContent.includes('Zoé')"));
      await js("window.fail=true;fixtureState.currentAccessProfile={clubId:'1'};go('#espace-club')");
      await until("!document.querySelector('[data-club-france-error]').hidden");
      await js("window.fail=false;document.querySelector('[data-club-france-retry]').click()");
      await until("!document.querySelector('[data-club-france-link]').hidden");
      await js("window.restrict=true;go('#club-qualifications')");
      assert.ok(await js("return document.querySelector('#clubFranceView').hidden && document.querySelector('[data-club-france-link]').hidden && !document.querySelector('[data-france-content]').textContent"));
    }
    console.log("Club France: routes, single-row filters, scoped reads, stale replies, failure/retry and capability changes verified on desktop and mobile.");
  } finally {
    browser?.cleanup();
    await new Promise(resolve=>server.close(resolve));
  }
}
main().catch(error=>{console.error(error);process.exitCode=1;});
