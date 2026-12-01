"use strict";

const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const {chromium} = require('playwright');
const {startStaticServer} = require('../tools/capture-portal-design');
const {createHistoryIdentityReview} = require('../functions/nap-history-identity-review');
const {openHistoryIdentityFixture} = require('./helpers/nap-history-identity-fixture');

async function verifyHistoryActions(page, width) {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(),'livepalmes-nageurs-fixture-'));
  const file = path.join(directory,'archive.json');
  const primary = {id:'a'.repeat(64),name:'Léa Dargent',birthYear:1987,napId:null,aliases:[]};
  const alternate = {id:'b'.repeat(64),name:'Léa Rivière',birthYear:width === 320 ? 1987 : 1984,napId:null,aliases:[]};
  const protocol = {id:'c'.repeat(64),year:2006,title:'Protocole fictif',url:'https://example.test/2006.pdf',coverage:null};
  const awards = ['50 m','100 m','200 m'].map((distance,index)=>({
    id:String(index + 1).repeat(64),year:2006,circuit:'FR',discipline:'Piscine',kind:'Individuel',
    event:distance+' · Surface',category:'Senior',sex:'F',rank:index+1,time:null,club:null,label:null,
    source:protocol.id,page:index+1,people:[alternate.id]
  }));
  const lot = {format:1,people:[primary,alternate],sources:[protocol],clubs:[],awards,
    selections:[{person:alternate.id,edition:'fixture-2006',year:2006,label:'Édition fictive'}]};
  const native = {id:534,name:'Léa Dargent',birthYear:1987,club:'Club fictif'};
  class HttpsError extends Error {
    constructor(code,message) { super(message); this.code = code; }
  }
  const db = {collection:()=>({doc:()=>({get:async()=>({exists:true,data:()=>({
    status:'active',capabilities:{'engagements.national.manage':true}
  })})})})};
  const calls = [];
  let loseConfirmation = width === 390;
  try {
    const store = await openHistoryIdentityFixture(file,lot,[native]);
    const service = createHistoryIdentityReview({db,HttpsError,store,writesEnabled:true});
    await page.exposeFunction('historyFixtureCall',async (name,data)=>{
      assert.equal(name,'manageNapHistoryIdentity');
      calls.push(data.operation);
      const result = await service.handle({data,auth:{uid:'national-fixture'}});
      if (data.operation === 'confirm' && loseConfirmation) {
        loseConfirmation = false;
        throw new Error('Réponse de confirmation perdue.');
      }
      return result;
    });
    await page.addScriptTag({path:path.resolve('assets/portal/history-identities.js')});
    const root = page.locator('#adminHistoryIdentityView');
    const control = key => root.locator(`[data-history-identity-${key}]`);
    const connect = canWrite => page.evaluate(canWrite=>{
      window.historyFixtureModule ||= window.LivePalmesHistoryIdentities.create();
      window.historyFixtureModule.setHistoryIdentityActive(document.querySelector('#adminHistoryIdentityView'),
        canWrite === null ? null : {uid:'national-fixture',callFunction:window.historyFixtureCall,canWrite});
    },canWrite);
    const pick = async (index,person) => {
      const form = control('search').nth(index);
      await form.locator('input').fill(person.name);
      await form.getByRole('button',{name:'Rechercher',exact:true}).click();
      await form.getByRole('button',{name:new RegExp(person.name+' · '+person.birthYear)}).click();
    };
    const prepare = async (kind) => {
      await control('action').selectOption(kind);
      await pick(0,primary);
      if (kind === 'rename') await control('name').fill('Léa Dargent-Rivière');
      else await pick(1,kind === 'attach-chronos' ? native : alternate);
      const needsYear = alternate.birthYear !== primary.birthYear && ['merge','former-name'].includes(kind);
      assert.equal(await control('birth-choice').isVisible(),needsYear);
      if (needsYear) {
        assert.equal(await control('review').isEnabled(),false);
        assert.deepEqual(await control('birth-year').locator('option').allTextContents(),['Choisir une année','1987','1984']);
        await control('birth-year').selectOption('1987');
      }
      await control('review').click();
      await control('preview').locator('strong').waitFor({state:'visible'});
    };

    await connect(false);
    assert.equal(await control('mode').isVisible(),true);
    await prepare('merge');
    assert.equal(await control('confirm').isVisible(),false);
    await control('confirm').evaluate(button=>button.click());
    assert.ok(!calls.includes('confirm'),'Even a dispatched click cannot write in preview mode');
    await connect(true);
    assert.equal(await control('mode').isVisible(),false);
    assert.equal(await control('preview').locator('strong').count(),0,'A permission change clears a previous preview');

    const kind = width === 1440 ? 'merge' : width === 390 ? 'former-name' : 'attach-chronos';
    await prepare(kind);
    assert.equal(await control('preview').locator('strong').innerText(),primary.name);
    if (kind !== 'attach-chronos') {
      assert.match(await control('preview').innerText(),/Année de naissance · 1984 → 1987/);
      assert.match(await control('preview').innerText(),/3 podiums transférés/);
      await control('birth-year').selectOption('1984');
      assert.equal(await control('confirm').isVisible(),false);
      await control('birth-year').selectOption('1987');
      await control('review').click();
      await control('preview').locator('strong').waitFor({state:'visible'});
    }
    if (kind === 'former-name') assert.match(await control('preview').innerText(),/Nom porté en compétition · Léa Rivière/);
    if (kind === 'attach-chronos') assert.match(await control('preview').innerText(),/Fiche Chronos rattachée/);
    await control('confirm').click();
    const outcome = width === 390 ? 'Réponse de confirmation perdue.' : 'Modification enregistrée.';
    await control('status').getByText(outcome,{exact:true}).waitFor();
    assert.equal(calls.filter(operation=>operation === 'confirm').length,1);
    const merged = await store.readActiveLot();
    assert.equal(merged.people.length,kind === 'attach-chronos' ? 2 : 1);
    assert.equal(merged.selections.length,1);
    if (kind === 'attach-chronos') assert.equal(merged.people.find(row=>row.id === primary.id).napId,native.id);
    else {
      assert.equal(merged.people[0].birthYear,1987);
      assert.equal(merged.selections[0].person,primary.id);
      assert.deepEqual(merged.awards,awards.map(row=>({...row,people:[primary.id]})));
    }

    await connect(null);
    await connect(true);
    assert.equal(await control('undo').isVisible(),false);
    await control('history').click();
    await control('undo').click();
    await control('status').getByText('Modification annulée.',{exact:true}).waitFor();
    assert.deepEqual(await store.readActiveLot(),lot);
    assert.equal(calls.filter(operation=>operation === 'undo').length,1);
    if (width === 1440) {
      await prepare('rename');
      await control('confirm').click();
      await control('status').getByText('Modification enregistrée.',{exact:true}).waitFor();
      assert.equal((await store.readActiveLot()).people.find(row=>row.id === primary.id).name,'Léa Dargent-Rivière');
    }
    await connect(null);
  } finally {
    if (fs.existsSync(file)) fs.unlinkSync(file);
    fs.rmdirSync(directory);
  }
}

(async () => {
  const {server,baseUrl} = await startStaticServer();
  const browser = await chromium.launch({headless:true,
    ...(process.env.LIVEPALMES_BROWSER_EXECUTABLE ? {executablePath:process.env.LIVEPALMES_BROWSER_EXECUTABLE} : {})});
  try {
    const url = baseUrl + '/portail.html';
    const html = fs.readFileSync('portail.html','utf8').replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi,'');
    for (const width of [1440,390,320]) {
      const page = await browser.newPage({viewport:{width,height:950}});
      page.setDefaultTimeout(7000);
      const errors = [];
      page.on('pageerror',error=>errors.push(error.message));
      await page.route('**/*',route=>route.request().url().startsWith(baseUrl) ? route.continue() : route.abort());
      await page.route(url,route=>route.fulfill({contentType:'text/html; charset=utf-8',body:html}));
      await page.goto(url);
      await page.evaluate(()=>{
        document.body.dataset.adminAuth='unlocked';
        document.querySelector('#adminPortalDashboard').hidden=false;
        document.querySelector('#adminPortalLoginPanel').hidden=true;
        document.querySelector('#adminHistoryIdentityView').hidden=false;
      });
      await verifyHistoryActions(page,width);
      assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth),false,`Débordement à ${width} px`);
      assert.deepEqual(errors,[]);
      await page.close();
    }
    console.log('Identités du palmarès dans Chrome : aperçu, confirmation, journal après reconnexion et annulation sur ordinateur et mobile.');
  } finally {
    await browser.close();
    await new Promise(resolve=>server.close(resolve));
  }
})().catch(error=>{console.error(error);process.exitCode=1;});
