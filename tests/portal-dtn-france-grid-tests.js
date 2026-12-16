"use strict";
const fs = require("node:fs");
const assert = require("node:assert/strict");
const {startStaticServer, launchBrowser, evaluate, waitFor} = require("../tools/capture-portal-design");

function fixture(hit) {
  const profile = (id, label, grid) => ({
    id, label, grid, enabled:true, pools:["50"], startDate:"2026-09-01", endDate:"2027-04-18",
    minAge:14, maxAge:39, competitionMode:"all", competitions:[]
  });
  const season = {id:"2026-2027",label:"2026–2027",year:2027,revision:1,edf:[],listing:[],france:[
    profile("C","Cadets",{"F|50SF":{time:2500,top:8},"F|100SF":{time:5100,top:null},
      "M|50SF":{time:2450,top:16},"M|100SF":{time:null,top:8}}),
    profile("J","Juniors",{"F|50SF":{time:2400,top:null},"M|50SF":{time:2300,top:null}})
  ]};
  const swim = (id, swimmer, sex, course, timeValue) => ({swimmerId:id,swimmer,sex,course,timeValue,
    club:"Club test",competition:"Piscine test",date:"2026-12-01",minimum:true,top:false,rank:1});
  const ana50 = swim("1","Ana Démo","F","50SF",2300), ana100 = {...ana50,course:"100SF",timeValue:4990};
  const lea = swim("2","Léa Démo","F","50SF",2475);
  const max = swim("3","Max Démo","M","50SF",2300);
  const eli = swim("4","Eli Démo","M","50SF",2250);
  const cell = (sex,course,qualifiers) => ({sex,course,qualifiers,nearMinimum:[]});
  const view = {hit, generatedAt:"2026-12-02T09:30:00Z",profiles:[
    {id:"C",label:"Cadets",courses:[cell("F","50SF",[ana50,lea]),cell("F","100SF",[ana100]),
      cell("M","50SF",[max]),cell("M","100SF",[])], athletes:[
      {...ana50,qualifications:[ana50,ana100]}, {...ana100,qualifications:[ana100]}, {...max,qualifications:[max]}]},
    {id:"J",label:"Juniors",courses:[cell("F","50SF",[]),cell("M","50SF",[eli])],
      athletes:[{...eli,qualifications:[eli]}]}
  ]};
  // Keep the previous view in the response even on a miss to check that stale
  // data cannot create either a zero count or a false positive.
  return {catalog:{current:season.id},seasons:[season],canManage:false,
    initialOverview:{id:season.id,device:"france",view}};
}

function startPage(response) {
  document.body.dataset.adminAuth = "unlocked";
  document.getElementById("adminPortalDashboard").hidden = false;
  document.getElementById("adminPortalLoginPanel").hidden = true;
  const panel = document.getElementById("adminDtnView");
  panel.hidden = false;
  document.querySelectorAll("[data-admin-view]").forEach(node => { if (node !== panel) node.hidden = true; });
  window.calls = [];
  window.LivePalmesEnvironment = {sportingDataSource:"nap"};
  const services = {httpsCallable: name => async input => {
    calls.push({name,input});
    if (name !== "getDtnSeasons" || input.rebuild) throw new Error("Appel DTN inattendu");
    return {data:response};
  }};
  window.firebase = {auth:()=>({currentUser:{uid:"coach-fictif"}}),app:()=>({functions:()=>services})};
  window.LivePalmesDtnQualifications.init();
}

async function main() {
  const fragment = fs.readFileSync("assets/portal/views/dtn.html","utf8");
  const html = fs.readFileSync("portail.html","utf8").replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi,"")
    .replace(/(<section id="adminDtnView"[^>]*>)/, "$1"+fragment)
    .replace(/data-portal-style-src="(assets\/(?:portal\/styles\/08-dtn|livepalmes-club-france|livepalmes-france-grid)\.css)/g, 'href="$1')
    .replace("</body>", '<script src="/assets/livepalmes-france-grid.js"></script><script src="/assets/livepalmes-dtn-seasons.js"></script></body>');
  const {baseUrl,server} = await startStaticServer(new Map([["/portail.html",html]]));
  let browser;
  try {
    browser = await launchBrowser();
    const {client} = browser;
    const js = code => evaluate(client,code);
    const until = async expression => assert.ok(await waitFor(client,expression),expression);
    const open = async (hit,width) => {
      await client.send("Emulation.setDeviceMetricsOverride",{width,height:800,deviceScaleFactor:1,mobile:width<700});
      await client.send("Page.navigate",{url:baseUrl+"/portail.html?hit="+hit+"&width="+width+"#espace-dtn-france"});
      await until("window.LivePalmesDtnQualifications && document.querySelector('#adminDtnSeason')");
      await js("("+startPage+")("+JSON.stringify(fixture(hit))+")");
      await until("document.querySelector('.cf-grid tbody [data-france-count]')");
    };
    const filter = value => js(`document.querySelector('[data-action="result-sex"][data-value="${value}"]').click()`);
    const counts = () => js(`return [...document.querySelectorAll('.cf-grid tbody tr')].map(tr => {
      const b=tr.querySelector('[data-action="show-course"]'); return [b.dataset.profile,b.dataset.sex,tr.querySelector('[data-france-count]').textContent.trim()]
    }).sort()`);
    const criteria = (sex,course) => js(`const b=document.querySelector('[data-action="show-course"][data-sex="${sex}"][data-profile="C"][data-course="${course}"]'); return [b.textContent.trim(),b.getAttribute("aria-label")]`);
    const legend = () => js('return document.querySelector("[data-results] .cf-grid-note").textContent');
    for (const width of [1440,390]) {
      await open(true,width);
      assert.deepEqual(await js('return [...document.querySelectorAll(\'[data-action="result-sex"]\')].map(b=>b.textContent.trim())'),["Tous","Femmes","Hommes"]);
      assert.match(await js('return document.querySelector(".cf-grid thead").textContent'),/Qualifiés DTN/i);
      assert.deepEqual(await counts(),[["C","F","1"],["C","M","1"],["J","F","0"],["J","M","1"]]);
      const [combined,description] = await criteria("F","50SF");
      assert.match(combined,/25[.,]00\s*\*/);
      assert.doesNotMatch(combined,/Top/i);
      assert.match(description,/Top\s*8/i);
      assert.match((await criteria("M","100SF"))[0],/^Top\s*8$/i);
      assert.doesNotMatch((await criteria("F","100SF"))[0],/Top|\*/i);
      assert.match(await legend(),/Top\s*8/i);
      assert.match(await legend(),/(?:Top\s*)?16\b/i);
      assert.match((await criteria("M","50SF"))[0],/\*\*$/);
      const initialCalls = await js("return calls");
      assert.equal(initialCalls.length,1);
      assert.equal(initialCalls[0].name,"getDtnSeasons");
      await filter("F");
      assert.deepEqual(await counts(),[["C","F","1"],["J","F","0"]]);
      assert.doesNotMatch(await legend(),/\b16\b/);
      await js('document.querySelector(\'[data-action="show-course"][data-profile="C"][data-sex="F"][data-course="50SF"]\').click()');
      await until("document.querySelector('.admin-dtn-season-detail')?.textContent.includes('Ana Démo')");
      assert.match(await js('return document.querySelector(".admin-dtn-season-detail").textContent'),/Léa Démo/);
      await filter("M");
      assert.deepEqual(await counts(),[["C","M","1"],["J","M","1"]]);
      assert.equal(await js('return Boolean(document.querySelector(".admin-dtn-season-detail"))'),false);
      assert.match(await legend(),/Top\s*16/i);
      await filter("");
      assert.equal((await counts()).length,4);
      assert.deepEqual(await js("return calls"),initialCalls);
      const geometry = await js(`const b=document.querySelector('.cf-grid').getBoundingClientRect();
        const wrap=document.querySelector('.cf-grid-wrap');
        const controls=[...document.querySelectorAll('[data-action="result-sex"]')].map(el=>el.getBoundingClientRect());
        return {width:b.width,filters:controls.map(r=>[r.left,r.right,r.top,r.width]),right:wrap.getBoundingClientRect().right,
          scroll:wrap.scrollWidth>wrap.clientWidth && ["auto","scroll"].includes(getComputedStyle(wrap).overflowX)};`);
      assert.ok(geometry.width>0, "La grille DTN est visible");
      assert.ok(geometry.filters.every(([left,right,top,w])=>w>0 && left>=0 && right<=width+1 && top===geometry.filters[0][2]),
        "Filtres sur une ligne à "+width+" px "+JSON.stringify(geometry));
      if (width < 700) assert.ok(geometry.scroll && geometry.right<=width+1, "Défilement limité au tableau sur mobile "+JSON.stringify(geometry));
      await open(false,width);
      assert.ok((await counts()).every(([, , count])=>count==="—"));
      assert.equal(await js('return document.querySelectorAll(\'[data-action="show-course"]:not(:disabled)\').length'),0);
      await filter("M");
      assert.ok((await counts()).every(([, , count])=>count==="—"));
      assert.equal(await js("return calls.length"),1,"Un filtre doit rester local même sans calcul");
    }
    console.log("Grille France DTN : comptages distincts, filtres locaux, légendes, détail et absence de calcul vérifiés sur ordinateur et mobile.");
  } finally {
    browser?.cleanup();
    await new Promise(resolve=>server.close(resolve));
  }
}
main().catch(error=>{console.error(error);process.exitCode=1;});
