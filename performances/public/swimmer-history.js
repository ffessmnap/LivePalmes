(function (global, document) {
  "use strict";

  const archivePath = "/docs/historique-nap-test/";
  const careerPath = "/performances/palmares-nageur.html";
  const params = new URLSearchParams(global.location.search);
  const local = ["localhost", "127.0.0.1", "[::1]"].includes(global.location.hostname);
  const isTest = Boolean(global.LivePalmesEnvironment?.isTest);
  const napMode = global.LivePalmesEnvironment?.napHistoryMode;
  const mode = params.get("palmares") ?? napMode;
  const workshop = local && mode === "atelier";
  const reference = local && mode === "reference";
  const unified = reference || Boolean(napMode && mode === napMode);
  const interactive = workshop || unified;
  const cache = new Map();
  const historyFromSearch = new Map();
  const athleteLookups = new Map();
  const metals = ["Or", "Argent", "Bronze"];
  const demo = {selections: 3, international: [2, 1, 1], national: [5, 3, 2]};

  async function readHistory(values) {
    const url = workshop ? new URL("/__palmares", global.location.origin) : new URL(global.LivePalmesEnvironment.napReaderUrl);
    url.search = new URLSearchParams(workshop ? values : {action: "palmares", ...values});
    const response = await fetch(url, {cache: "no-store", signal: AbortSignal.timeout(12000)});
    if (response.status === 404) return null;
    if (!response.ok) throw new Error("Consultation du palmarès indisponible.");
    return response.json();
  }

  function historyHref(values) {
    const selected = values.palmares || mode || napMode;
    const target = (selected === "reference" && local) || (napMode && selected === napMode) ? "/performances/historique.html" : careerPath;
    return target + "?" + new URLSearchParams({palmares: selected, ...values});
  }

  function careerHref(id) {
    if (unified) return "/performances/nageur.html?" + new URLSearchParams({palmares:mode, athlete:id, vue:"palmares"});
    return historyHref({athlete: id});
  }

  async function search(query) {
    const rows = global.LivePalmesHistoryNames.linkRows(await readHistory({q:query}));
    for (const row of rows) {
      if (!row.napId || !row.historyId) continue;
      if (!historyFromSearch.has(row.napId) && historyFromSearch.size >= 24)
        historyFromSearch.delete(historyFromSearch.keys().next().value);
      historyFromSearch.set(row.napId,row.historyId);
    }
    return rows;
  }

  function findAthleteSummary(swimmer) {
    const id = String(swimmer.id);
    if (!athleteLookups.has(id)) {
      if (athleteLookups.size >= 16) athleteLookups.delete(athleteLookups.keys().next().value);
      const pending = (async () => {
        const direct = await readHistory({nap:id});
        if (direct?.athlete) return direct;
        let athlete = historyFromSearch.get(id);
        const name = swimmer.name;
        const identity = global.LivePalmesHistoryNames.key(name,swimmer.birthYear);
        if (!athlete && identity && name.length <= 80) {
          const candidates = await search(name);
          athlete = candidates.find(row => row.napId === id && row.historyId &&
            global.LivePalmesHistoryNames.key(row.name,row.birthYear) === identity)?.historyId;
        }
        return athlete ? (await readHistory({athlete}))?.summary || null : null;
      })().catch(error => {
        if (athleteLookups.get(id) === pending) athleteLookups.delete(id);
        throw error;
      });
      athleteLookups.set(id, pending);
    }
    return athleteLookups.get(id);
  }

  function readSummary(id) {
    if (!cache.has(id)) {
      const request = (interactive ? readHistory({nap:id}) : fetch(archivePath + "bilans/" + id + ".json")
        .then(response => {
          if (response.status === 404) return null;
          if (!response.ok) throw new Error("Bilan indisponible");
          return response.json();
        }))
        .catch(error => {
          cache.delete(id);
          throw error;
        });
      if (cache.size >= 16) cache.delete(cache.keys().next().value);
      cache.set(id, request);
    }
    return cache.get(id);
  }

  function medalCard(label, counts, kind, selections = 0) {
    const card = document.createElement("section");
    card.className = "swimmer-medal-card " + kind;
    const title = document.createElement("h3");
    title.textContent = label;
    card.append(title);
    if (selections > 0) {
      const selection = document.createElement("p");
      selection.className = "swimmer-selection-count";
      selection.textContent = selections + (selections === 1 ? " sélection" : " sélections");
      card.append(selection);
    }
    const sum = counts.reduce((value, count) => value + count, 0);
    if (!sum) return card;
    const total = document.createElement("p");
    total.textContent = sum + (sum === 1 ? " médaille" : " médailles");
    card.append(total);
    const breakdown = document.createElement("div");
    breakdown.className = "swimmer-medal-breakdown";
    counts.forEach((count, index) => {
      const item = document.createElement("span");
      item.className = "swimmer-medal-" + index;
      item.textContent = metals[index] + " " + count;
      breakdown.append(item);
    });
    card.append(breakdown);
    return card;
  }

  function validCounts(values) {
    return Array.isArray(values) && values.length === 3 &&
      values.every(value => Number.isSafeInteger(value) && value >= 0);
  }

  function medalCards(summary) {
    const cards = document.createElement("div");
    cards.className = "swimmer-medal-cards";
    const selections = Number.isSafeInteger(summary.selections) ? summary.selections : 0;
    if (selections > 0 || summary.international.some(Boolean))
      cards.append(medalCard("Équipes de France", summary.international, "swimmer-medal-international", selections));
    if (summary.national.some(Boolean))
      cards.append(medalCard("Championnats de France", summary.national, "swimmer-medal-national"));
    return cards;
  }

  async function render(slot, swimmer) {
    const id = String(swimmer?.id || "");
    if (!slot || (!interactive && !isTest) || !/^\d{1,10}$/.test(id)) return;
    const isDemo = mode === "demo";
    if (!interactive && !isDemo && (mode !== "local" || !local)) return;
    const link = document.createElement("a");
    link.className = "swimmer-palmares-link";
    link.href = isDemo ? "/performances/historique-apercu.html#nageur" : archivePath + "historique.html";
    link.textContent = isDemo ? "Voir le palmarès de démonstration" : "Chercher dans l’historique";
    if (!interactive) {
      slot.append(link);
      slot.hidden = false;
    }
    try {
      const summary = isDemo ? demo : await readSummary(id);
      if (!slot.isConnected || !summary || !validCounts(summary.international) ||
          !validCounts(summary.national)) return;
      if (isDemo) {
        const notice = document.createElement("p");
        notice.className = "swimmer-demo-notice";
        notice.textContent = "Démonstration · Sélections et médailles fictives";
        slot.prepend(notice);
      } else {
        if (typeof summary.athlete !== "string" || typeof summary.name !== "string") return;
        const query = new URLSearchParams({
          vue: "Par nageur", discipline: "Piscine et eau libre", nageur: summary.name, athlete: summary.athlete
        });
        link.href = interactive ? careerHref(summary.athlete) : link.href + "#" + query;
        link.textContent = "Voir le palmarès";
      }
      if (interactive) {
        slot.append(link);
        slot.hidden = false;
      }
      const cards = medalCards(summary);
      if (cards.childElementCount) slot.insertBefore(cards, link);
    } catch {
      // La recherche historique reste accessible si le bilan individuel manque.
    }
  }

  global.LivePalmesSwimmerHistory = { render, mode, isTest, workshop, interactive, unified, search, findAthleteSummary, readHistory, historyHref, careerHref, medalCards };
})(window, document);
