(() => {
  "use strict";

  const status = document.getElementById("archive-loading");
  const local = ["localhost", "127.0.0.1", "[::1]"].includes(location.hostname);
  const direct = new URLSearchParams(location.search);
  const napMode = window.LivePalmesEnvironment?.napHistoryMode;
  const mode = direct.get("palmares") ?? napMode;
  const localPreview = local && mode === "reference";
  const liveArchive = Boolean(napMode && mode === napMode);
  const embedded = window.parent !== window && direct.get("integration") === "fiche";
  const report = (type, value={}) => {
    if (embedded) window.parent.postMessage({livepalmesProfile:"palmares", type, ...value}, location.origin);
  };
  if (!localPreview && !liveArchive) {
    status.textContent = "L’historique est momentanément indisponible.";
    return;
  }
  const directAthlete = direct.get("athlete");
  function swimmerProfileUrl(database, pane) {
    const route = new URLSearchParams({palmares:mode, athlete:database, vue:"palmares"});
    if (["international","national"].includes(pane)) route.set("volet", pane);
    return "/performances/nageur.html?" + route;
  }
  if (!embedded && /^[a-f0-9]{64}$/.test(directAthlete || "")) {
    location.replace(swimmerProfileUrl(directAthlete, direct.get("volet")));
    return;
  }
  if (embedded) {
    document.body.dataset.historyPresentation = "fiche";
    const content = document.getElementById("palmares-content");
    const resize = () => report("height", {height:content.getBoundingClientRect().height});
    if (window.ResizeObserver) new ResizeObserver(resize).observe(content);
    else window.addEventListener("resize", resize);
  }

  function query(values) {
    const url = new URL(window.LivePalmesEnvironment.napReaderUrl);
    url.search = new URLSearchParams({action:"palmares", ...values});
    return json(url);
  }

  async function readArchive() {
    if (localPreview) return json("/__historique");
    for (let attempt = 0; attempt < 2; attempt++) {
      const [core, frise] = await Promise.all([query({archive:"core"}),query({archive:"frise"})]);
      if (core.version && core.version === frise.version) return {...core, internationalArchive:frise.internationalArchive};
    }
    throw new Error("Version d’archive différente.");
  }

  async function json(url) {
    const response = await fetch(url, {signal: AbortSignal.timeout(15000)});
    if (!response.ok) throw new Error("Archive indisponible.");
    return response.json();
  }

  async function load() {
    const [archive, template] = await Promise.all([
      readArchive(),
      fetch("public/historique-international-cadre.html?v=identites-palmares-1").then(response => {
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
    const edits = archive.identityEdits || {};
    const profiles = new Map((edits.profiles || []).map(row=>[row.historical,row]));
    const redirects = new Map((edits.redirects || []).map(row=>[row.from,row]));
    const resolveHistorical = historical => redirects.get(historical)?.to || historical;
    const byHistorical = new Map(archive.links.map(link => [link.historical, link]));
    const byDatabase = new Map((archive.identities || archive.links).map(link => [link.database, {
      ...link, historical:resolveHistorical(link.historical)
    }]));
    const historicalKeys = new Map((archive.identities || []).map(link => [link.historical, link.database]));
    const resolveArchiveKey = key => resolveHistorical(byDatabase.get(key)?.historical || key);
    const previous = new URLSearchParams(location.hash.slice(1));
    const legacy = historicalKeys.get(resolveArchiveKey(previous.get("athlete")));
    if (!embedded && legacy) {
      location.replace(swimmerProfileUrl(legacy, previous.get("volet")));
      return;
    }
    const database = byDatabase.get(direct.get("athlete"));
    if (embedded && !database) {
      status.textContent = "";
      report("error",{missing:true});
      return;
    }
    const historical = database && resolveHistorical(archive["international-data"].people[database.historical]?.national || database.historical);
    const careerSelections = embedded && historical && !byHistorical.has(historical)
      ? await query({athlete:historicalKeys.get(historical) || directAthlete})
        .then(result => result.summary?.selections)
        .catch(() => undefined)
      : undefined;
    const searches = new Map();
    window.LivePalmesHistoryReference = {
      embedded,
      knownNap:embedded && direct.get("napConnu") === "1",
      report,
      byHistorical,
      byDatabase,
      careerSelections,
      resolveHistorical,
      profileIdentity(historical) { return profiles.get(resolveHistorical(historical)); },
      formerName(historical) { return redirects.get(historical)?.formerName; },
      profileHref(historical, pane) {
        const database = historicalKeys.get(resolveArchiveKey(historical));
        return database ? swimmerProfileUrl(database,pane) : null;
      },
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
      }
    };
    let hash;
    if (database) {
      hash = new URLSearchParams({vue:"Par nageur", discipline:"Piscine et eau libre", athlete:historical});
      if (["international","national"].includes(direct.get("volet"))) hash.set("volet",direct.get("volet"));
    } else if (direct.has("club") || direct.has("clubs")) {
      hash = new URLSearchParams({vue:"Par club", discipline:direct.get("discipline") || "Piscine et eau libre"});
      if (direct.has("club")) hash.set("club", direct.get("club"));
    } else if (direct.has("podiums")) {
      const international = direct.get("circuit") === "EDF";
      hash = new URLSearchParams({vue:international ? "Frise" : "Podiums", discipline:direct.get("discipline") || "Piscine"});
      if (direct.has("year")) hash.set("annee", direct.get("year"));
    }
    if (hash && !location.hash) history.replaceState(history.state, "", location.pathname + location.search + "#" + hash);
    const script = document.createElement("script");
    script.src = "public/historique-reference.js?v=identites-palmares-1";
    script.onload = () => { status.hidden = true; };
    script.onerror = unavailable;
    document.body.appendChild(script);
  }

  function unavailable() {
    status.textContent = "L’historique est momentanément indisponible.";
    report("error");
  }
  load().catch(unavailable);
})();
