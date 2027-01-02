import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { existsSync, mkdirSync, readFileSync } from 'node:fs';
import { resolve, extname, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright-core';

const dist = fileURLToPath(new URL('../apps/portal/dist/', import.meta.url));
const output = fileURLToPath(new URL('../.local/', import.meta.url));
mkdirSync(output, { recursive: true });
assert(existsSync(resolve(dist, 'index.html')), 'Construire le portail avant le test navigateur.');
const rootRoute = '/test/multisport/';
const mime = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.json': 'application/json; charset=utf-8' };
const server = createServer((request, response) => {
  const { pathname } = new URL(request.url, 'http://127.0.0.1');
  if (!pathname.startsWith(rootRoute)) {
    response.writeHead(404).end();
    return;
  }
  const file = resolve(dist, pathname.slice(rootRoute.length) || 'index.html');
  if (!file.startsWith(resolve(dist) + sep) || !existsSync(file) || !mime[extname(file)]) {
    response.writeHead(404).end();
    return;
  }
  response.writeHead(200, {
    'Content-Type': mime[extname(file)],
    'Content-Security-Policy': "default-src 'self'; connect-src 'self'; script-src 'self'; style-src 'self'; object-src 'none'; base-uri 'self'",
    'Cache-Control': 'no-store',
  }).end(readFileSync(file));
});
await new Promise((resolve, reject) => {
  server.once('error', reject);
  server.listen(0, '127.0.0.1', resolve);
});
const origin = 'http://127.0.0.1:' + server.address().port;
const url = origin + rootRoute;
const executablePath = [
  process.env.LIVEPALMES_DEMO_BROWSER,
  'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
  'C:/Program Files/Microsoft/Edge/Application/msedge.exe',
  'C:/Program Files/Google/Chrome/Application/chrome.exe',
].find(path => path && existsSync(path));
let browser;
try {
  assert(executablePath, 'Navigateur Chromium local introuvable (LIVEPALMES_DEMO_BROWSER).');
  browser = await chromium.launch({ executablePath, headless: true, args: ['--disable-background-networking'] });
  for (const viewport of [{ width: 1440, height: 900 }, { width: 390, height: 844 }, { width: 320, height: 740 }]) {
    const mobile = viewport.width < 600;
    const context = await browser.newContext({ viewport, isMobile: mobile, hasTouch: mobile, deviceScaleFactor: 1 });
    const blockedRequests = [];
    await context.route('**/*', route => {
      if (route.request().url().startsWith(url)) return route.continue();
      blockedRequests.push(route.request().url());
      return route.abort();
    });
    const page = await context.newPage();
    const errors = [];
    page.on('pageerror', error => errors.push(error.message));
    const press = locator => mobile ? locator.tap() : locator.click();
    const noOverflow = async () => assert(await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth),
      'Débordement horizontal ' + viewport.width);
    await page.goto(url);
    await page.locator('.club-row').first().waitFor();
    assert.match(await page.locator('.test-tag').innerText(), /TEST — données fictives/);
    assert.equal(await page.locator('.club-row').count(), 25);
    assert.match(await page.locator('.directory-heading').innerText(), /3\s?507/);
    assert(await page.getByRole('button', { name: '← Précédent' }).isDisabled());
    const first = await page.locator('.club-row').first().getAttribute('data-club-id');
    await noOverflow();
    await press(page.getByRole('button', { name: 'Suivant →' }));
    assert.equal(await page.locator('.club-row').count(), 25);
    assert.notEqual(await page.locator('.club-row').first().getAttribute('data-club-id'), first);
    assert.match(await page.locator('.pagination').innerText(), /Page 2/);
    await press(page.getByRole('button', { name: '← Précédent' }));
    assert.equal(await page.locator('.club-row').first().getAttribute('data-club-id'), first);
    const firstClub = page.locator('.club-row').first();
    assert.equal(await firstClub.locator('.nap .state').innerText(), 'Inactive');
    await press(firstClub.locator('.nap button'));
    assert.equal(await firstClub.locator('.nap .state').innerText(), 'Active');
    assert.equal(await firstClub.locator('.psp .state').innerText(), 'Inactive');
    await press(firstClub.locator('.nap button'));
    assert.equal(await firstClub.locator('.nap .state').innerText(), 'En sommeil');
    assert.equal(await firstClub.locator('.psp .state').innerText(), 'Inactive');
    await page.getByLabel('Rechercher un club').fill('00012345');
    assert.equal(await page.locator('.club-row').count(), 1);
    assert.match(await page.locator('.club-row').innerText(), /00012345/);
    assert(await page.getByRole('button', { name: 'Suivant →' }).isDisabled());
    await page.getByLabel('Rechercher un club').fill('club simule corse');
    assert.equal(await page.locator('.club-row').count(), 1);
    await page.getByLabel('Rechercher un club').fill('???');
    assert.match(await page.locator('.empty').innerText(), /Saisissez/);
    await press(page.getByRole('button', { name: 'Effacer les filtres' }));
    await page.getByLabel('Activité disciplinaire').selectOption('PSP:active');
    assert.equal(await page.locator('.club-row').count(), 2);
    await press(page.locator('.club-row').first().locator('.psp button'));
    assert.equal(await page.locator('.club-row').count(), 1);
    assert.match(await page.locator('.directory > .feedback').innerText(), /PSP mise en sommeil/);
    await press(page.getByRole('button', { name: 'Réinitialiser la démo' }));

    await press(page.getByRole('button', { name: 'Club avec engagement NAP' }));
    const row = page.locator('.club-row');
    assert.equal(await row.count(), 1);
    assert.equal(await row.locator('.nap .state').innerText(), 'Active');
    assert.equal(await row.locator('.psp .state').innerText(), 'Active');
    await press(row.locator('.nap button'));
    assert.match(await row.locator('.feedback').innerText(), /Mise en sommeil refusée/);
    assert.equal(await row.locator('.nap .state').innerText(), 'Active');
    await noOverflow();
    if (viewport.width !== 320) await page.screenshot({ path: resolve(output, `demo-${viewport.width}-blocage.png`) });
    await press(row.locator('.psp button'));
    assert.equal(await row.locator('.psp .state').innerText(), 'En sommeil');
    assert.equal(await row.locator('.nap .state').innerText(), 'Active');
    await press(row.locator('.psp button'));
    assert.equal(await row.locator('.psp .state').innerText(), 'Active');
    await press(page.getByRole('button', { name: 'Club PSP seul' }));
    assert.match(await row.innerText(), /Aucune référence NAP/);
    assert.equal(await row.locator('.nap .state').innerText(), 'Inactive');
    await press(row.locator('.psp button'));
    assert.equal(await row.locator('.psp .state').innerText(), 'En sommeil');
    assert.equal(await row.locator('.nap .state').innerText(), 'Inactive');
    await noOverflow();
    await page.reload();
    await press(page.getByRole('button', { name: 'Club PSP seul' }));
    assert.equal(await row.locator('.psp .state').innerText(), 'Active');
    assert.equal(await page.evaluate(() => localStorage.length + sessionStorage.length), 0);
    await press(page.getByRole('button', { name: 'Réinitialiser la démo' }));
    assert.equal(await row.count(), 25);
    await noOverflow();
    assert.deepEqual(errors, []);
    assert.deepEqual(blockedRequests, []);
    await context.close();
    console.log(`Navigateur ${viewport.width} × ${viewport.height} : annuaire, recherche, pagination, états et blocage validés.`);
  }
  console.log('URL autonome sous-répertoire, CSP restrictive et aucune requête hors de la démo.');
} finally {
  await browser?.close();
  await new Promise(resolve => server.close(resolve));
}
