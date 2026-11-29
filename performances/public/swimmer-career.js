(function (global, document) {
  "use strict";

  const history = global.LivePalmesSwimmerHistory;
  const status = document.getElementById("career-status");
  if (!history.workshop) {
    status.textContent = "Aperçu disponible dans l’atelier local.";
    return;
  }
  const athlete = new URLSearchParams(global.location.search).get("athlete");
  const title = document.getElementById("career-name");
  const summary = document.getElementById("career-summary");
  const selectionPanel = document.getElementById("career-selections");
  const awardPanel = document.getElementById("career-awards");
  const more = awardPanel.querySelector("button");
  let next = null;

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
      const result = await history.readWorkshop(after ? {athlete, after} : {athlete});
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
          const link = document.createElement("a");
          link.id = "career-performances";
          link.textContent = "Voir les performances";
          link.href = "nageur.html?" + new URLSearchParams({id: data.napId, palmares: "atelier"});
          document.getElementById("career-navigation").append(link);
        }
        for (const selection of result.selections) item(selectionPanel.querySelector("ul"), [selection.year, selection.label]);
        selectionPanel.hidden = !result.selections.length;
        awardPanel.hidden = !result.awards.length;
      }
      for (const award of result.awards) {
        const row = item(awardPanel.querySelector("ul"), [award.year,
          award.circuit === "FR" ? "Championnats de France" : "Équipes de France",
          award.discipline, award.event, award.category, ["Or", "Argent", "Bronze"][award.medalRank - 1], award.chrono]);
        if (award.url?.startsWith("https://")) {
          const source = new URL(award.url);
          if (award.sourcePage && !source.hash) source.hash = `page=${award.sourcePage}`;
          const link = document.createElement("a");
          link.textContent = "Protocole";
          link.href = source.href;
          row.append(" · ", link);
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

  more.addEventListener("click", () => { if (next) load(next); });
  if (/^[a-f0-9]{64}$/.test(athlete || "")) load(null);
  else status.textContent = "Choisissez un nageur dans la recherche.";
})(window, document);
