"use strict";
const assert = require("node:assert/strict");
const fs = require("node:fs");
const { chromium } = require("playwright");
const { startStaticServer } = require("../tools/capture-portal-design");

const portal = fs.readFileSync("portail.html", "utf8");
const formStart = portal.indexOf('<form id="adminEngagementsEventsForm"');
const form = portal.slice(formStart, portal.indexOf("</form>", formStart) + 7);
const panels = portal.slice(portal.indexOf('<div id="adminEngagementsDetailStatisticsPanel"'), portal.indexOf('<p id="adminEngagementsDetailStatus"'));
const detailHead = portal.slice(portal.indexOf('<div class="admin-engagements-detail-head">'), portal.indexOf('<p id="adminEngagementsCancellationAlert"'));
const stepStart = portal.indexOf('<div class="admin-engagements-detail-step-bar"');
const steps = portal.slice(stepStart, portal.indexOf("</div>", stepStart) + 6);
const fixture = `<!doctype html><html lang="fr"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta http-equiv="Content-Security-Policy" content="style-src 'self'; img-src 'self' data:"><link rel="stylesheet" href="/styles.css"><link rel="stylesheet" href="/assets/livepalmes-admin-portal.css"><link rel="stylesheet" href="/assets/livepalmes-portal-appearance.css"></head><body class="admin-portal-page"><main id="adminEngagementsView" data-engagements-mode="admin" data-engagements-tab="calendar"><section id="adminEngagementsDetail" class="admin-engagements-detail"><header>${detailHead}${steps}</header><div id="program">${form}</div>${panels}</section></main></body></html>`;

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
        document.querySelector("#adminEngagementsDetailTitle").textContent = "Meeting national fictif";
        document.querySelector("#adminEngagementsDetailSubtitle").textContent = "23/01/2027 au 24/01/2027 · Piscine fictive";
        for (const [id, label] of [["adminEngagementsDetailLevel", "National"], ["adminEngagementsDetailEntryStatus", "Engagements ouverts"], ["adminEngagementsDetailDeadline", "Limite 15/01/2027 23:59"]]) {
          const element = document.getElementById(id);
          element.textContent = label;
          element.hidden = false;
        }
        window.LivePalmesPortalDeferred = { register: (_name, factory) => { window.createCompetitionDocuments = factory; } };
      });
      await page.addScriptTag({ path: "assets/portal/deferred/documents-and-program.js" });
      await page.addScriptTag({ path: "assets/livepalmes-import-source.js" });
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
        const competition = { id: "fixture", napSource: true, competitionType: "pool", events: [{ code: "50AP", type: "individual" }], clubDocuments: [{
          id: "pdf", fileName: "circulaire.pdf", title: "Circulaire du meeting fictif", category: "circular", size: 1782579, url: "#", updatedAt: "29/12/2026 15:25", uploadedBy: { name: "Admin fictif" }
        }, { id: "zip", fileName: "documents.zip", title: "Dossier fictif", category: "information", size: 2048, url: "#" }] };
        const state = {
          selectedEngagementCompetition: competition, selectedEngagementCompetitionId: "fixture", engagementDetailEditing: true,
          engagementCompetitionStatistics: {
            source: "nap",
            counts: { swimmerCount: 2, femaleCount: 1, maleCount: 1, clubCount: 1, individualEntryCount: 3, unknownTimeOriginCount: 3, incompleteClubCount: 1 },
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
          isRegionalPastEngagementReadOnly: () => false,
          callFunction: () => { throw Error("Accès réseau inattendu depuis la présentation des documents"); },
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
          ENGAGEMENT_COMPETITION_DOCUMENT_MAX_COUNT: 20,
          ENGAGEMENT_RELAY_CATEGORY_DEFINITIONS: [["J", "Juniors"]],
          ENGAGEMENT_EVENT_FORBIDDEN_CATEGORIES: { "50AP": new Set(["P", "B", "M"]) }
        };
        const moduleActions = {};
        Object.assign(moduleActions, window.createCompetitionDocuments({ elements, state, actions, config }, moduleActions));
        window.fixtureActions = moduleActions;
        window.fixtureState = state;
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
        moduleActions.renderEngagementSharedDocuments(competition);
        document.querySelector("#adminOrganizerFeesCard").hidden = false;
        document.querySelector("#adminEngagementsGenerateClubRecapsButton").hidden = false;
        elements.engagementsClubPdfSelect.append(new Option("CLUB — Club fictif", "club"));
        elements.engagementsClubRecapFiles.textContent = "2 nageurs · 3 courses · 0 relais";
        moduleActions.renderEngagementMailJobs();
      });
      await page.evaluate(() => window.showPanel("program"));
      const stepButtons = page.locator(".admin-engagements-detail-step-bar > button:visible");
      assert.equal(await stepButtons.count(), 4);
      const stepIcons = await stepButtons.evaluateAll(buttons => buttons.map(button => {
        const icon = getComputedStyle(button, "::before");
        return icon.display !== "none" && icon.maskImage !== "none";
      }));
      assert.ok(stepIcons.every(visible => visible === (width > 700)), "Pictogrammes des quatre onglets, avec libellés lisibles sur mobile");
      const headerPositions = await page.evaluate(() => ({
        subtitleBottom: document.querySelector("#adminEngagementsDetailSubtitle").getBoundingClientRect().bottom,
        badgesTop: document.querySelector(".admin-engagements-detail-state-row").getBoundingClientRect().top
      }));
      assert.ok(headerPositions.badgesTop >= headerPositions.subtitleBottom - 1, "Les statuts suivent les informations du meeting");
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
      const alerts = page.locator("#adminEngagementsStatisticsAlerts");
      assert.equal(await alerts.isVisible(), true);
      assert.match(await alerts.innerText(), /1 dossier à vérifier/);
      assert.doesNotMatch(await alerts.innerText(), /origine non connue/);
      await page.evaluate(() => {
        window.fixtureState.engagementCompetitionStatistics.counts.incompleteClubCount = 0;
        window.fixtureActions.renderEngagementCompetitionStatistics();
      });
      assert.equal(await alerts.isVisible(), false, "Aucun bloc d'alerte NAP en l'absence de point concret");
      assert.equal(await alerts.textContent(), "");
      await page.evaluate(() => {
        window.fixtureState.engagementCompetitionStatistics.counts.incompleteClubCount = 1;
        window.fixtureActions.renderEngagementCompetitionStatistics();
      });
      assert.equal(await alerts.isVisible(), true, "Le bloc réapparaît lorsqu'une alerte est détectée");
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
      assert.deepEqual(await clubTable.locator('[data-label="Dernière modification"]').allTextContents(), ["Non renseignée", "Non renseignée"]);
      await page.evaluate(() => {
        delete window.fixtureState.engagementCompetitionStatistics.source;
        window.fixtureState.engagementCompetitionStatistics.clubs[1].updatedAt = "2026-12-29T15:00:00Z";
        window.fixtureActions.renderEngagementCompetitionStatistics();
      });
      assert.match(await alerts.innerText(), /3 temps : origine non connue/);
      assert.deepEqual(await clubTable.locator('[data-label="Dernière modification"]').allTextContents(), ["2026-12-29T15:00:00Z", "Non renseignée"]);
      if (width > 700) {
        const clubRatios = await clubTable.locator(".admin-engagements-statistics-distribution-track").evaluateAll(tracks => tracks.map(track => track.firstElementChild.getBoundingClientRect().width / track.getBoundingClientRect().width));
        assert.ok(Math.abs(clubRatios[0] - 1) < .02 && Math.abs(clubRatios[1] - 1 / 3) < .02, `Barres de clubs proportionnelles : ${clubRatios}`);
      } else {
        assert.equal(await clubTable.evaluate(table => table.scrollWidth > table.clientWidth + 1), false, "Liste des clubs adaptée au mobile");
      }
      await page.evaluate(() => window.showPanel("adminEngagementsDetailDocumentsPanel"));
      const fileBadges = page.locator("#adminEngagementsDetailDocumentsPanel .admin-engagements-file-badge");
      assert.deepEqual(await fileBadges.allTextContents(), ["PDF", "ZIP", "PDF", "PDF", "TXT", "TXT"]);
      const visibleBadges = await fileBadges.evaluateAll(badges => badges.map(badge => {
        const rect = badge.getBoundingClientRect();
        const icon = getComputedStyle(badge, "::before");
        return rect.width >= 38 && rect.height >= 44 && icon.maskImage !== "none" && icon.width === "19px";
      }));
      assert.ok(visibleBadges.every(Boolean), "Les pictogrammes de fichiers sont présents et lisibles à chaque largeur");
      const pdfMasks = await fileBadges.filter({ hasText: /^PDF$/ }).evaluateAll(badges => badges.map(badge => getComputedStyle(badge, "::before").maskImage));
      assert.equal(pdfMasks.length, 3);
      assert.equal(new Set(pdfMasks).size, 1, "Chaque fichier PDF utilise le même pictogramme");
      if (width > 700) {
        const documentTabMask = await page.locator('[data-engagement-step-button="documents"]').evaluate(button => getComputedStyle(button, "::before").maskImage);
        assert.equal(documentTabMask, pdfMasks[0], "L’onglet Documents utilise le même pictogramme de document");
      }
      assert.equal(await page.locator("#adminEngagementsImportSource .admin-engagements-file-badge").getAttribute("data-engagement-icon"), "file-lock");
      assert.equal(await page.locator("#adminEngagementsImportSource .admin-engagements-document-private").innerText(), "Privé");
      assert.equal(await page.getByText("Mis en ligne par Admin fictif", { exact: true }).count(), 1);
      assert.equal(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth + 1), false, "Documents sans débordement horizontal");
      await page.evaluate(() => window.showPanel("adminEngagementsDetailDeliveryPanel"));
      const groups = page.locator(".admin-engagements-mail-group");
      assert.equal(await groups.count(), 2);
      assert.equal(await page.locator(".admin-engagements-mail-symbol").count(), 2);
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
