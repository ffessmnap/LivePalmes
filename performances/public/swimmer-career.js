(function (global, document) {
  "use strict";

  const history = global.LivePalmesSwimmerHistory;
  const status = document.getElementById("career-status");
  if (!history.interactive) {
    status.textContent = "Aperçu disponible sur TEST.";
    return;
  }
  const params = new URLSearchParams(global.location.search);
  const athlete = params.get("athlete");
  const club = params.get("club");
  const clubMode = params.has("clubs") || params.has("club");
  const navigation = document.getElementById("career-navigation");
  navigation.querySelector("a").href = "nageur.html?" + new URLSearchParams({palmares: history.mode});
  history.labelDemo(document.querySelector(".topbar-title"));
  const title = document.getElementById("career-name");
  const summary = document.getElementById("career-summary");
  const selectionPanel = document.getElementById("career-selections");
  const awardPanel = document.getElementById("career-awards");
  const more = awardPanel.querySelector("button");
  let next = null;

  function link(label, href) {
    const anchor = document.createElement("a");
    anchor.textContent = label;
    anchor.href = href;
    return anchor;
  }

  const clubsLink = link("Clubs", history.clubHref(null));
  if (clubMode) clubsLink.setAttribute("aria-current", "page");
  navigation.append(clubsLink);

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
      const values = clubMode ? {club} : {athlete};
      if (after) values.after = after;
      const result = await history.readHistory(values);
      if (!result) {
        status.textContent = "Palmarès introuvable.";
        return;
      }
      const data = result.summary;
      if (!after) {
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
        if (!clubMode && award.club) row.append(" · ", link("Palmarès du club", history.clubHref(award.club)));
        if (clubMode && award.kind !== "Individuel" && !award.hasRoster) row.append(" · Composition à retrouver");
        if (award.url?.startsWith("https://")) {
          const source = new URL(award.url);
          if (award.sourcePage && !source.hash) source.hash = `page=${award.sourcePage}`;
          row.append(" · ", link("Protocole", source.href));
        }
      }
      next = result.next;
      more.hidden = !next;
      status.textContent = after ? "Médailles suivantes chargées." : "";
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
      select.addEventListener("change", () => global.location.assign(history.clubHref(select.value)));
      picker.hidden = false;
      if (club) await load(null);
      else status.textContent = "";
    } catch {
      status.textContent = "L’annuaire des clubs est momentanément indisponible.";
    }
  }

  more.addEventListener("click", () => { if (next) load(next); });
  if (clubMode) loadClubs();
  else if (/^[a-f0-9]{64}$/.test(athlete || "")) load(null);
  else status.textContent = "Choisissez un nageur dans la recherche.";
})(window, document);
