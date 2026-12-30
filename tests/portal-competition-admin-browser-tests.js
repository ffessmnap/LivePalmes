"use strict";
const assert = require("node:assert/strict");
const fs = require("node:fs");
const { chromium } = require("playwright");
const { startStaticServer } = require("../tools/capture-portal-design");

const portal = fs.readFileSync("portail.html", "utf8");
const formStart = portal.indexOf('<form id="adminEngagementsEventsForm"');
const form = portal.slice(formStart, portal.indexOf("</form>", formStart) + 7);
const panels = portal.slice(portal.indexOf('<div id="adminEngagementsDetailStatisticsPanel"'), portal.indexOf('<p id="adminEngagementsDetailStatus"'));
const fixture = `<!doctype html><html lang="fr"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta http-equiv="Content-Security-Policy" content="style-src 'self'"><link rel="stylesheet" href="/styles.css"><link rel="stylesheet" href="/assets/livepalmes-admin-portal.css"><link rel="stylesheet" href="/assets/livepalmes-portal-appearance.css"></head><body class="admin-portal-page"><main id="adminEngagementsView" data-engagements-mode="admin"><section id="adminEngagementsDetail"><div id="program">${form}</div>${panels}</section></main></body></html>`;

async function main() {
  const { server, baseUrl } = await startStaticServer(new Map([["/competition-fixture.html", fixture]]));
  const browser = await chromium.launch({ headless: true, ...(process.env.LIVEPALMES_BROWSER_EXECUTABLE ? { executablePath: process.env.LIVEPALMES_BROWSER_EXECUTABLE } : {}) });
  try {
    for (const width of [1440, 390, 320]) {
      const page = await browser.newPage({ viewport: { width, height: 1000 } });
      const errors = [];
      page.on("pageerror", error => errors.push(error.message));
      await page.route("**/*", route => route.request().url().startsWith(baseUrl + "/") ? route.continue() : route.abort());
      await page.goto(baseUrl + "/competition-fixture.html");
      await page.evaluate(() => {
        window.LivePalmesPortalDeferred = { register: (_name, factory) => { window.createCompetitionDocuments = factory; } };
      });
      await page.addScriptTag({ path: "assets/portal/deferred/documents-and-program.js" });
      await page.evaluate(() => {
        const elements = {};
        for (const element of document.querySelectorAll("[id^=adminEngagements]")) {
          const name = element.id.slice(5);
          elements[name[0].toLowerCase() + name.slice(1)] = element;
        }
        const eventDefinitions = [
          { code: "25SF", type: "individual", shortLabel: "25 SF", label: "25 m Surface" },
          { code: "50AP", type: "individual", shortLabel: "50 AP", label: "50 m Apnée" },
          { code: "4X50SF", type: "relay", shortLabel: "4 x 50 SF", label: "4 x 50 m Surface" }
        ];
        const categoryDefinitions = [["P", "Poussins"], ["B", "Benjamins"], ["M", "Minimes"], ["C", "Cadets"], ["J", "Juniors"], ["S", "Seniors"], ["M30+", "Masters"]];
        const competition = { id: "fixture", napSource: true, competitionType: "pool", events: [{ code: "50AP", type: "individual" }] };
        const state = {
          selectedEngagementCompetition: competition, selectedEngagementCompetitionId: "fixture", engagementDetailEditing: true,
          engagementCompetitionStatistics: {
            counts: { swimmerCount: 2, femaleCount: 1, maleCount: 1, clubCount: 1, individualEntryCount: 3, unknownTimeOriginCount: 3 },
            events: [
              { eventCode: "50SF", label: "50 SF", type: "individual", entryCount: 2, rows: [
                { firstName: "A", lastName: "Simulation", clubCode: "CLUB", sex: "F", category: "J", entryTime: "599999", entryTimeMode: "native" },
                { firstName: "B", lastName: "Simulation", clubCode: "CLUB", sex: "M", category: "S", entryTime: "21.52", entryTimeMode: "known" }
              ] },
              { eventCode: "100SF", label: "100 SF", type: "individual", entryCount: 1, rows: [{ firstName: "C", lastName: "Simulation", sex: "F", category: "S", entryTime: "39.10" }] }
            ],
            clubs: [
              { clubCode: "AUTRE", clubName: "Autre club fictif", swimmerCount: 1, femaleCount: 1, individualCount: 1 },
              { clubCode: "CLUB", clubName: "Club fictif", swimmerCount: 2, femaleCount: 1, maleCount: 1, individualCount: 3 }
            ]
          },
          engagementMailJobsCompetitionId: "fixture", engagementMailJobsTotalCount: 3,
          engagementMailJobs: [
            { type: "competition_documents", subject: "Documents fictifs", deliveryMode: "bcc-v1", recipientCount: 48, sentCount: 48, status: "sent", updatedAt: "2026-12-29T15:00:00Z" },
            { type: "competition_documents", subject: "Documents fictifs", deliveryMode: "bcc-v1", recipientCount: 25, sentCount: 25, status: "sent", updatedAt: "2026-12-29T15:00:00Z" },
            { type: "opening_notification", subject: "Ouverture fictive", toEmail: "fixture@example.test", status: "failed" }
          ]
        };
        const actions = {
          isEngagementAdminMode: () => true,
          canEditEngagementCompetition: () => true,
          engagementCompetitionType: () => "pool",
          engagementEventDefinition: code => eventDefinitions.find(event => event.code === code),
          engagementEventDefinitionsForCompetition: () => eventDefinitions,
          escapeHtml: text => String(text ?? "").replace(/[&<>"']/g, char => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[char])),
          clubDisplayCode: row => row.clubCode || "-",
          clubDisplayLabel: row => row.clubName || "-",
          formatDeadline: text => text
        };
        const config = {
          ENGAGEMENT_INDIVIDUAL_CATEGORY_DEFINITIONS: categoryDefinitions,
          ENGAGEMENT_RELAY_CATEGORY_DEFINITIONS: [["J", "Juniors"]],
          ENGAGEMENT_EVENT_FORBIDDEN_CATEGORIES: { "50AP": new Set(["P", "B", "M"]) }
        };
        const moduleActions = {};
        Object.assign(moduleActions, window.createCompetitionDocuments({ elements, state, actions, config }, moduleActions));
        window.fixtureActions = moduleActions;
        window.showPanel = id => {
          for (const panel of document.querySelectorAll("#adminEngagementsDetail > div")) panel.hidden = panel.id !== id;
        };
        // The programme session editor is covered independently. Use the actual course-editing renderer here.
        moduleActions.setEngagementEventsSectionOpen = (section, open) => { section.open = open; };
        moduleActions.updateEngagementEventsSectionToggleLabels = () => {};
        moduleActions.renderEngagementProgramSessions = () => {};
        moduleActions.normalizedEngagementProgramSessions = () => [];
        moduleActions.renderEngagementEvents(competition);
        elements.engagementsEventsForm.addEventListener("input", event => {
          if (event.target.matches("[data-engagement-selected-only]")) moduleActions.updateEngagementEventsSummaryFromForm(event);
        });
        moduleActions.renderEngagementCompetitionStatistics();
        moduleActions.renderEngagementMailJobs();
      });
      await page.evaluate(() => window.showPanel("program"));
      const apnea = page.locator('[data-engagement-event-item]').filter({ has: page.locator('input[data-engagement-event-code="50AP"]') });
      assert.equal(await apnea.locator(".admin-engagements-category-blocked").count(), 3);
      assert.equal(await apnea.locator('input[data-engagement-category-code="C"]').isChecked(), true);
      await apnea.locator('input[data-engagement-category-code="C"]').uncheck();
      assert.equal(await apnea.locator('input[data-engagement-category-code="C"]').isChecked(), false);
      const selectedOnly = page.getByLabel("Épreuves sélectionnées uniquement");
      const filterBox = await selectedOnly.boundingBox();
      assert.ok(filterBox && filterBox.width <= 20 && filterBox.height <= 20, "La case du filtre conserve une taille compacte");
      const unselectedIndividual = page.locator('[data-engagement-event-item]').filter({ has: page.locator('input[data-engagement-event-code="25SF"]') });
      await selectedOnly.check();
      assert.equal(await unselectedIndividual.isVisible(), false);
      await page.getByRole("button", { name: "Relais", exact: true }).click();
      assert.equal(await apnea.isVisible(), false);
      await page.getByText("Aucune épreuve sélectionnée dans cette rubrique.", { exact: true }).filter({ visible: true }).waitFor();
      await selectedOnly.uncheck();
      assert.equal(await page.locator('input[data-engagement-event-code="4X50SF"]').isVisible(), true);
      await page.getByRole("button", { name: "Individuelles", exact: true }).click();
      assert.equal(await apnea.isVisible(), true);
      assert.equal(await apnea.locator('input[data-engagement-category-code="C"]').isChecked(), false, "Les changements de catégorie sont conservés entre les sous-onglets");
      assert.equal(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth + 1), false, "Grille adaptée à la largeur");
      await page.evaluate(() => window.showPanel("adminEngagementsDetailStatisticsPanel"));
      await page.getByRole("button", { name: "Par course", exact: true }).click();
      const ratios = await page.locator("#adminEngagementsStatisticsEventDistribution .admin-engagements-statistics-distribution-track").evaluateAll(tracks => tracks.map(track => track.firstElementChild.getBoundingClientRect().width / track.getBoundingClientRect().width));
      assert.ok(Math.abs(ratios[0] - 1) < .02 && Math.abs(ratios[1] - .5) < .02, `Barres proportionnelles sous CSP : ${ratios}`);
      await page.getByText("Sans temps connu", { exact: true }).waitFor();
      await page.locator('[data-statistics-event-code="100SF"]').click();
      assert.equal(await page.locator("#adminEngagementsStatisticsEventSelect").inputValue(), "100SF");
      await page.getByRole("button", { name: "Par club", exact: true }).click();
      await page.getByText("Club fictif", { exact: true }).waitFor();
      const clubTable = page.locator("#adminEngagementsStatisticsClubRows");
      assert.equal(await clubTable.locator("[data-label=Club] strong").first().innerText(), "CLUB");
      if (width > 700) {
        const clubRatios = await clubTable.locator(".admin-engagements-statistics-distribution-track").evaluateAll(tracks => tracks.map(track => track.firstElementChild.getBoundingClientRect().width / track.getBoundingClientRect().width));
        assert.ok(Math.abs(clubRatios[0] - 1) < .02 && Math.abs(clubRatios[1] - 1 / 3) < .02, `Barres de clubs proportionnelles : ${clubRatios}`);
      } else {
        assert.equal(await clubTable.evaluate(table => table.scrollWidth > table.clientWidth + 1), false, "Liste des clubs adaptée au mobile");
      }
      await page.evaluate(() => window.showPanel("adminEngagementsDetailDeliveryPanel"));
      const groups = page.locator(".admin-engagements-mail-group");
      assert.equal(await groups.count(), 2);
      const documents = groups.filter({ hasText: "Documents fictifs" });
      await documents.locator("summary").click();
      assert.equal(await documents.locator(".admin-engagements-mail-jobs-row:not(.admin-engagements-mail-jobs-row-head)").count(), 2);
      await page.locator("[data-mail-filter-status]").selectOption("attention");
      assert.equal(await groups.count(), 1);
      await page.getByText("Ouverture fictive", { exact: true }).first().waitFor();
      assert.equal(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth + 1), false, "Pas de débordement horizontal");
      assert.deepEqual(errors, []);
      await page.close();
    }
    console.log("Fiche admin : 50 AP, sélection des catégories, statistiques par course et club, temps par défaut et regroupement/filtrage CCI vérifiés sur 1440/390/320 px hors réseau.");
  } finally {
    await browser.close();
    await new Promise(resolve => server.close(resolve));
  }
}
main().catch(error => { console.error(error); process.exitCode = 1; });
