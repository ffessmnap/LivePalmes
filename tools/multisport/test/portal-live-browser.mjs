import assert from 'node:assert/strict';
import { chromium } from 'playwright-core';
import { writeFile } from 'node:fs/promises';
const base='http://127.0.0.1:'+Number(process.env.LP_MS_PORT||8765);
const catalog=await (await fetch(base+'/api/multisport/disciplines')).json();
assert.equal(catalog.totalClubs,1965);
assert.deepEqual(catalog.disciplines.map(d=>[d.code,d.active,d.dormant,d.inactive]),[['NAP',138,503,1324],['PSP',0,0,1965]]);
const ids=new Set();
let cursor=null,pages=0;
do{
 const params=new URLSearchParams();if(cursor)params.set('cursor',cursor);
 const r=await fetch(base+'/api/multisport/directory?'+params);assert.equal(r.status,200);
 const data=await r.json();assert(data.clubs.length<=25);
 for(const club of data.clubs){assert(!ids.has(club.clubId));ids.add(club.clubId);}
 cursor=data.nextCursor;pages++;
 assert(pages<=80);
}while(cursor);
assert.equal(ids.size,catalog.totalClubs);
assert.equal((await fetch(base+'/api/multisport/disciplines',{method:'POST'})).status,405);
assert.equal((await fetch(base+'/api/multisport/directory?discipline=invalid&status=active')).status,400);
const browser=await chromium.launch({executablePath:'C:/Program Files/Google/Chrome/Application/chrome.exe',headless:true});
const results=[];
try{
 for(const viewport of [{width:1280,height:850},{width:390,height:844}]){
  const context=await browser.newContext({viewport,serviceWorkers:'block'});
  const external=[];
  await context.route('**/*',route=>{
   if(new URL(route.request().url()).origin!==base){external.push(new URL(route.request().url()).origin);return route.abort();}
   return route.continue();
  });
  const page=await context.newPage();const errors=[];page.on('pageerror',error=>errors.push(error.name));
  await page.goto(base,{waitUntil:'domcontentloaded'});
  await page.locator('.club-row').first().waitFor();
  assert.equal(await page.locator('.club-row').count(),25);
  const first=await page.locator('.club-row h3').first().textContent();
  await Promise.all([page.waitForResponse(r=>r.url().includes('/api/multisport/directory?cursor=')),page.getByRole('button',{name:'Suivant →'}).click()]);
  await page.waitForFunction(value=>document.querySelector('.club-row h3')?.textContent!==value,first);
  await page.getByLabel('Rechercher un club').fill('Uckange');
  await page.locator('.club-row h3').filter({hasText:'UCKANGE EVOLUTION PALMES'}).first().waitFor();
  await page.getByLabel('Activité disciplinaire').selectOption('NAP:active');
  await page.waitForFunction(()=>document.querySelectorAll('.club-row').length===1);
  const club=page.locator('.club-row').first();assert((await club.textContent()).includes('UEP'));
  await club.getByRole('button',{name:'Préparer un changement NAP pour UCKANGE EVOLUTION PALMES'}).click();
  await page.getByRole('heading',{name:'Brouillons de modifications (1)'}).waitFor();
  const actual=await fetch(base+'/api/multisport/directory?search=Uckange&discipline=NAP&status=active');
  assert.equal((await actual.json()).clubs[0].disciplines.find(d=>d.disciplineCode==='NAP').operationalStatus,'active');
  await page.getByRole('button',{name:'Gestion des disciplines'}).click();
  await page.getByRole('heading',{name:'Disciplines du référentiel'}).waitFor();
  assert.equal(await page.locator('.catalog-row').count(),2);
  await page.getByLabel('Code',{exact:true}).fill('TESTH');
  await page.getByLabel('Nom de la discipline').fill('Discipline fictive de recette');
  await page.getByRole('button',{name:'Enregistrer le brouillon'}).click();
  await page.getByRole('heading',{name:'Brouillons de modifications (2)'}).waitFor();
  assert((await page.locator('.drafts').textContent()).includes('TESTH'));
  const dimensions=await page.evaluate(()=>({document:document.documentElement.scrollWidth,viewport:window.innerWidth}));
  assert(dimensions.document<=dimensions.viewport+1,JSON.stringify(dimensions));
  await page.reload();await page.locator('.club-row').first().waitFor();
  assert.equal(await page.locator('.drafts').count(),0);
  assert.deepEqual(errors,[]);assert.deepEqual(external,[]);
  results.push({width:viewport.width,passed:true,noOverflow:true,noExternalRequests:true,draftsNotPersisted:true});
  await context.close();
 }
}finally{await browser.close();}
const after=await (await fetch(base+'/api/multisport/disciplines')).json();assert.deepEqual(after,catalog);
const proof={localUrl:base,passed:true,clubs:ids.size,pages,catalog,results,readOnly:true,checkedAtUtc:new Date().toISOString()};
if(process.env.LP_MS_PROOF_PATH)await writeFile(process.env.LP_MS_PROOF_PATH,JSON.stringify(proof,null,2));
console.log(JSON.stringify({passed:true,clubs:ids.size,pages,results}));
