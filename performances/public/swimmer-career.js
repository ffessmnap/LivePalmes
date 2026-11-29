(function (global, document) {
  "use strict";

  const history = global.LivePalmesSwimmerHistory;
  const status = document.getElementById("career-status");
  if (!history.interactive) {
    status.textContent = "Historique disponible sur LivePalmes TEST.";
    return;
  }
  const params = new URLSearchParams(global.location.search);
  if (history.mode === "nap-test" && history.isTest) {
    global.location.replace(history.historyHref(Object.fromEntries(params)));
    return;
  }
  const athlete = params.get("athlete");
  const club = params.get("club");
  const clubMode = params.has("clubs") || params.has("club");
  const podiumMode = params.has("podiums");
  const navigation = document.getElementById("career-navigation");
  navigation.querySelector("a").href = "nageur.html?" + new URLSearchParams({palmares: history.mode});
  const title = document.getElementById("career-name");
  const summary = document.getElementById("career-summary");
  const selectionPanel = document.getElementById("career-selections");
  const awardPanel = document.getElementById("career-awards");
  const more = awardPanel.querySelector("button");
  let next = null;
  let podiumValues = null;

  function clubHref(id) {
    return history.historyHref(id ? {club: id} : {clubs: "1"});
  }

  function link(label, href) {
    const anchor = document.createElement("a");
    anchor.textContent = label;
    anchor.href = href;
    return anchor;
  }

  const clubsLink = link("Clubs", clubHref(null));
  if (clubMode) clubsLink.setAttribute("aria-current", "page");
  const podiumsLink = link("Podiums", history.historyHref({podiums:"1"}));
  if (podiumMode) podiumsLink.setAttribute("aria-current", "page");
  navigation.append(podiumsLink, clubsLink);

  function item(list, parts) {
    const row = document.createElement("li");
    row.textContent = parts.filter(Boolean).join(" · ");
    list.append(row);
    return row;
  }

  async function load(after) {
    status.textContent = "Chargement du palmarès…";
    more.disabled = true;
    try {
      const values = podiumMode ? {...podiumValues} : clubMode ? {club} : {athlete};
      if (after) values.after = after;
      const result = await history.readHistory(values);
      if (!result) {
        status.textContent = "Palmarès introuvable.";
        return;
      }
      const data = result.summary;
      if (!after && !podiumMode) {
        title.textContent = data.birthYear ? `${data.name} (${data.birthYear})` : data.name;
        summary.append(history.medalCards(data));
        summary.hidden = !data.selections && ![...data.national, ...data.international].some(Boolean);
        if (data.napId) {
          const performances = link("Voir les performances", "nageur.html?" + new URLSearchParams({id: data.napId, palmares: history.mode}));
          performances.id = "career-performances";
          navigation.append(performances);
        }
        for (const selection of result.selections || []) item(selectionPanel.querySelector("ul"), [selection.year, selection.label]);
        selectionPanel.hidden = !result.selections?.length;
        awardPanel.hidden = !result.awards.length;
      }
      for (const award of result.awards) {
        const row = item(awardPanel.querySelector("ul"), [award.year,
          award.circuit === "FR" ? "Championnats de France" : "Équipes de France",
          award.discipline, award.event, award.category, ["Or", "Argent", "Bronze"][award.medalRank - 1], award.chrono]);
        if (!clubMode && award.club) row.append(" · ", link("Palmarès du club", clubHref(award.club)));
        if (clubMode && award.kind !== "Individuel" && !award.hasRoster) row.append(" · Composition à retrouver");
        if (podiumMode) {
          if (award.clubName || award.entrant) row.append(" · ", award.clubName || award.entrant);
          for (const person of award.people) row.append(" · ", link(person.name, history.careerHref(person.id)));
          if (!award.people.length && award.kind !== "Individuel") row.append(" · Composition à retrouver");
        }
        if (award.url?.startsWith("https://")) {
          const source = new URL(award.url);
          if (award.sourcePage && !source.hash) source.hash = `page=${award.sourcePage}`;
          row.append(" · ", link("Protocole", source.href));
        }
      }
      next = result.next;
      more.hidden = !next;
      if (podiumMode) awardPanel.hidden = !awardPanel.querySelector("li");
      status.textContent = after ? "Médailles suivantes chargées." : podiumMode && !result.awards.length ? "Aucun podium disponible pour ces filtres." : "";
    } catch {
      status.textContent = "Le palmarès est momentanément indisponible.";
    } finally {
      more.disabled = false;
    }
  }

  async function loadClubs() {
    title.textContent = "Palmarès par club";
    status.textContent = "Chargement des clubs…";
    try {
      const directory = await history.readHistory({clubs: "1"});
      const picker = document.getElementById("career-club-picker");
      const select = picker.querySelector("select");
      for (const entry of directory.clubs) select.add(new Option(entry.name, entry.id, false, club === entry.id));
      select.addEventListener("change", () => global.location.assign(clubHref(select.value)));
      picker.hidden = false;
      if (club) await load(null);
      else status.textContent = "";
    } catch {
      status.textContent = "L’annuaire des clubs est momentanément indisponible.";
    }
  }

  async function loadPodiums() {
    title.textContent = "Podiums par édition";
    status.textContent = "Chargement des éditions…";
    try {
      const data = await history.readHistory({years:"1"});
      if (!data.years.length) { status.textContent = "Aucune édition disponible."; return; }
      const filters = document.getElementById("career-podium-filters");
      const year = filters.elements.year;
      for (const row of data.years) year.add(new Option(row.year + (row.partial ? " · Relevé partiel" : ""), row.year));
      for (const field of ["year", "circuit", "discipline"]) {
        const selector = filters.elements[field];
        if ([...selector.options].some(option => option.value === params.get(field))) selector.value = params.get(field);
      }
      filters.addEventListener("submit", event => {
        event.preventDefault();
        global.location.assign(history.historyHref({podiums:"1", ...Object.fromEntries(new FormData(filters))}));
      });
      filters.hidden = false;
      podiumValues = Object.fromEntries(new FormData(filters));
      await load(null);
    } catch {
      status.textContent = "Les éditions sont momentanément indisponibles.";
    }
  }

  more.addEventListener("click", () => { if (next) load(next); });
  if (podiumMode) loadPodiums();
  else if (clubMode) loadClubs();
  else if (/^[a-f0-9]{64}$/.test(athlete || "")) load(null);
  else status.textContent = "Choisissez un nageur dans la recherche.";
})(window, document);
