(() => {
  "use strict";

  const status = document.getElementById("archive-loading");
  const local = ["localhost", "127.0.0.1", "[::1]"].includes(location.hostname);
  const direct = new URLSearchParams(location.search);
  const mode = direct.get("palmares") ?? (window.LivePalmesEnvironment?.isTest ? "nap-test" : null);
  const localPreview = local && mode === "reference";
  const test = window.LivePalmesEnvironment?.isTest && mode === "nap-test";
  if (!localPreview && !test) {
    status.textContent = "L’historique est disponible sur LivePalmes TEST.";
    return;
  }

  function query(values) {
    const url = new URL(window.LivePalmesEnvironment.napReaderUrl);
    url.search = new URLSearchParams({action:"palmares", ...values});
    return json(url);
  }

  async function readArchive() {
    if (localPreview) return json("/__historique");
    const [core, frise] = await Promise.all([query({archive:"core"}),query({archive:"frise"})]);
    if (!core.version || core.version !== frise.version) throw new Error("Version d’archive différente.");
    return {...core, internationalArchive:frise.internationalArchive};
  }

  async function json(url) {
    const response = await fetch(url, {signal: AbortSignal.timeout(15000)});
    if (!response.ok) throw new Error("Archive indisponible.");
    return response.json();
  }

  async function load() {
    const [archive, template] = await Promise.all([
      readArchive(),
      fetch("public/historique-international-cadre.html?v=1").then(response => {
        if (!response.ok) throw new Error("Frise indisponible.");
        return response.text();
      })
    ]);
    for (const key of ["data", "international-data", "internationalArchive", "links"]) {
      if (!archive[key]) throw new Error("Archive incomplète.");
    }
    const placeholder = '<script type="application/json" id="archive"></script>';
    if (template.split(placeholder).length !== 2) throw new Error("Modèle de la frise invalide.");
    const frameData = JSON.stringify(archive.internationalArchive).replaceAll("<", "\\u003c");
    const frame = template.replace(placeholder, () => placeholder.replace("</script>", () => frameData + "</script>"));
    for (const [id, value] of Object.entries({data:archive.data, "international-data":archive["international-data"], "international-document":frame})) {
      document.getElementById(id).textContent = JSON.stringify(value);
    }
    const byHistorical = new Map(archive.links.map(link => [link.historical, link]));
    const byDatabase = new Map((archive.identities || archive.links).map(link => [link.database, link]));
    const searches = new Map();
    window.LivePalmesHistoryReference = {
      byHistorical,
      byDatabase,
      search(value) {
        if (!searches.has(value)) {
          if (searches.size >= 16) searches.delete(searches.keys().next().value);
          const result = query({q:value}).catch(error => {
            if (searches.get(value) === result) searches.delete(value);
            throw error;
          });
          searches.set(value, result);
        }
        return searches.get(value);
      },
      swimmerHref: id => "/performances/nageur.html?" + new URLSearchParams({palmares:mode, id})
    };
    const database = byDatabase.get(direct.get("athlete"));
    let hash;
    if (database) {
      hash = new URLSearchParams({vue:"Par nageur", discipline:"Piscine et eau libre", athlete:database.historical});
    } else if (direct.has("club") || direct.has("clubs")) {
      hash = new URLSearchParams({vue:"Par club", discipline:direct.get("discipline") || "Piscine et eau libre"});
      if (direct.has("club")) hash.set("club", direct.get("club"));
    } else if (direct.has("podiums")) {
      const international = direct.get("circuit") === "EDF";
      hash = new URLSearchParams({vue:international ? "Frise" : "Podiums", discipline:direct.get("discipline") || "Piscine"});
      if (direct.has("year")) hash.set("annee", direct.get("year"));
    }
    if (hash && !location.hash) history.replaceState(null, "", location.pathname + location.search + "#" + hash);
    const script = document.createElement("script");
    script.src = "public/historique-reference.js?v=4";
    script.onload = () => { status.hidden = true; };
    script.onerror = unavailable;
    document.body.appendChild(script);
  }

  function unavailable() {
    status.textContent = "L’historique est momentanément indisponible.";
  }
  load().catch(unavailable);
})();
