"use strict";
const assert = require("node:assert/strict"), fs = require("node:fs"), vm = require("node:vm");
const source = fs.readFileSync(require("node:path").join(__dirname, "../assets/public/livepalmes-mobile-navigation.js"), "utf8");
class Element {
  constructor(tag) { this.tagName=tag; this.children=[]; this.attributes={}; this.events={}; this.dataset={}; this.hidden=false; this.classes=new Set(); this.classList={contains:n=>this.classes.has(n),toggle:(n,v)=>v?this.classes.add(n):this.classes.delete(n)}; }
  append(...nodes) { this.children.push(...nodes); }
  setAttribute(k,v) { this.attributes[k]=v; }
  removeAttribute(k) { delete this.attributes[k]; }
  addEventListener(k,v) { this.events[k]=v; }
  querySelectorAll() { return this.consultation || []; }
  querySelector(s) { return this.selectors?.[s] || null; }
}
function fixture({portal=false,club=true,locked=false,embedded=false}={}) {
  const body=new Element("body"), header=new Element("header"), clubMenu=new Element("div"), events={}, observers=[], storage=new Map();
  clubMenu.hidden=!club; body.dataset={adminAuth:locked?"locked":"unlocked",portalHome:club?"club":"overview"}; if(portal)body.classes.add("admin-portal-page");
  const document={body,activeElement:null,getElementById:id=>id==="publicSiteHeader"?header:null,querySelector:s=>s==="[data-engagements-club-menu]"?clubMenu:null,createElement:t=>new Element(t),createElementNS:(_ns,t)=>new Element(t),addEventListener:(n,f)=>events[n]=f};
  const mobile={matches:true,addEventListener:(n,f)=>events.media=f};
  const window={location:{origin:"https://test.invalid",pathname:portal?"/portail.html":"/",hash:portal?"#club-competitions":""},innerHeight:800,matchMedia:()=>mobile,localStorage:{getItem:k=>storage.get(k)||null,setItem:(k,v)=>storage.set(k,v),removeItem:k=>storage.delete(k)},addEventListener:(n,f)=>events[n]=f,setTimeout:f=>f(),crypto:{randomUUID:()=>"unique-portal"},visualViewport:{height:800,addEventListener:(n,f)=>events.viewport=f}};
  window.parent=embedded?{}:window;
  function run(){vm.runInNewContext(source,{document,window,MutationObserver:class{constructor(f){observers.push(f)}observe(){}}});}
  return {body,header,clubMenu,document,window,mobile,events,observers,storage,run,rail:()=>body.children[0]};
}
const p=fixture({portal:true});p.run();let rail=p.rail();assert.equal(rail.hidden,false);assert.equal(rail.children.length,3);assert.equal(rail.children[1].hidden,false);assert.equal(rail.children[1].attributes["aria-current"],"page");assert.equal(rail.children[2].href,"/");assert.equal(rail.children[2].target,"_self");assert.equal(rail.children[2].rel,"noopener");assert.equal(rail.children[2].attributes["aria-label"],"Accueil du site public");assert.equal(rail.children[0].href,"#espace-club");
assert.deepEqual(JSON.parse(p.storage.get("livepalmes:mobile-navigation-display:v1")),{club:true,home:"#espace-club"});
p.mobile.matches=false;p.events.media();assert.equal(rail.children[2].rel,"noopener");p.window.location.hash="#espace-club";p.events.hashchange();assert.equal(rail.children[0].attributes["aria-current"],"page");assert.equal(rail.children[1].attributes["aria-current"],undefined);
p.clubMenu.hidden=true;p.body.dataset.portalHome="overview";p.observers[1]();assert.equal(rail.children[1].hidden,true);assert.equal(rail.children[0].href,"#accueil");
p.body.dataset.adminAuth="locked";p.observers[0]();assert.equal(rail.hidden,true);assert.equal(p.storage.size,0);
const guest=fixture();guest.run();assert.equal(guest.rail().hidden,true);
const embedded=fixture({embedded:true});
embedded.storage.set("livepalmes:portal-session-display:v1","connected");
embedded.storage.set("livepalmes:mobile-navigation-display:v1",JSON.stringify({club:true,home:"#espace-club"}));
embedded.run();
assert.equal(embedded.rail(),undefined);
assert.equal(embedded.body.classes.has("has-mobile-portal-navigation"),false);
const connected=fixture();connected.storage.set("livepalmes:portal-session-display:v1","connected");connected.storage.set("livepalmes:mobile-navigation-display:v1",JSON.stringify({club:true,home:"#espace-club"}));connected.run();rail=connected.rail();assert.equal(rail.hidden,false);assert.equal(rail.children[2].attributes["aria-current"],"page");
// Public returns are ordinary same-tab navigation, with no opener or draft access.
assert.equal(rail.children[1].href,"/portail.html#club-competitions");assert.equal(rail.children[1].target,undefined);
assert.doesNotMatch(source,/global\.opener\.|sessionStorage/);
assert.equal(p.window.opener,null);assert.equal(p.window.name,"");
connected.storage.delete("livepalmes:portal-session-display:v1");connected.events.storage({key:"livepalmes:portal-session-display:v1"});assert.equal(rail.hidden,true);
connected.document.activeElement={matches:()=>true};connected.window.visualViewport.height=400;connected.events.viewport();assert.equal(connected.body.classes.has("mobile-portal-keyboard"),true);connected.document.activeElement=null;connected.events.focusout();assert.equal(connected.body.classes.has("mobile-portal-keyboard"),false);
const blocked=fixture({portal:true});blocked.window.localStorage={getItem:()=>{throw Error("denied")},setItem:()=>{throw Error("denied")},removeItem:()=>{throw Error("denied")}};assert.doesNotThrow(blocked.run);assert.equal(blocked.rail().hidden,false);
assert.doesNotMatch(source,/firebase|fetch\(|XMLHttpRequest|indexedDB/);console.log("Mobile navigation: club/admin visibility, disconnected public, same-tab links, presentation only, desktop noopener and keyboard verified without services.");
