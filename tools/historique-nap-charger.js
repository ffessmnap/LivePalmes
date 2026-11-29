(() => {
  "use strict";
  const status = document.querySelector("#archive-loading");
  const dataIds = ["data", "international-data", "international-document"];

  async function display() {
    const response = await fetch("historique.json", {cache: "no-cache"});
    if (!response.ok) throw new Error("Archive inaccessible");
    const archive = await response.json();
    for (const id of dataIds) {
      if (!Object.hasOwn(archive, id)) throw new Error("Archive incomplète");
      document.getElementById(id).textContent = JSON.stringify(archive[id]);
    }
    const script = document.createElement("script");
    script.src = "interface.js";
    script.addEventListener("load", () => { status.hidden = true; }, {once: true});
    script.addEventListener("error", unavailable, {once: true});
    document.body.append(script);
  }

  function unavailable() {
    status.textContent = "L’historique est momentanément indisponible. Réessayez dans quelques instants.";
  }

  display().catch(unavailable);
})();
