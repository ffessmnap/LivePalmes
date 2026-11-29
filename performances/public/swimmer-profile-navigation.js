(function (global, document) {
  "use strict";

  const validNapId = value => /^[1-9]\d{0,9}$/.test(String(value));
  const validAthlete = value => /^[a-f0-9]{64}$/.test(String(value));

  function create(history, {setIdentity, loadChronos}) {
    const tabs = document.getElementById("swimmerViewTabs");
    const chronos = document.getElementById("swimmerChronos");
    const palmares = document.getElementById("swimmerPalmares");
    const status = document.getElementById("swimmerPalmaresStatus");
    const buttons = [...tabs.querySelectorAll("button")];
    let current = null;
    let pane = "chronos";
    let frame = null;

    function updateUrl() {
      const url = new URL(global.location.href);
      if (current.napId) {
        url.searchParams.set("id", current.napId);
        url.searchParams.delete("athlete");
      } else {
        url.searchParams.set("athlete", current.athlete);
        url.searchParams.delete("id");
      }
      if (pane === "palmares") url.searchParams.set("vue", pane);
      else {
        url.searchParams.delete("vue");
        url.searchParams.delete("volet");
      }
      global.history.replaceState(null, "", url);
    }

    function mountPalmares() {
      if (frame || !current.athlete) return;
      const route = new URLSearchParams({palmares:history.mode, athlete:current.athlete, integration:"fiche"});
      if (current.napId) route.set("napConnu", "1");
      if (current.detail) route.set("volet", current.detail);
      frame = document.createElement("iframe");
      frame.title = "Palmarès détaillé du nageur";
      frame.height = "100";
      frame.src = "/performances/historique.html?" + route;
      palmares.append(frame);
    }

    function display(next) {
      pane = next;
      tabs.hidden = !(current?.napId && current?.athlete);
      buttons.forEach((button, index) => button.setAttribute("aria-pressed", String(index === Number(pane === "palmares"))));
      chronos.hidden = pane === "palmares";
      palmares.hidden = !chronos.hidden;
      if (chronos.hidden) mountPalmares();
    }

    function reset() {
      current = null;
      frame?.remove();
      frame = null;
      status.textContent = "";
      display("chronos");
    }

    function selectArchive(athlete, detail) {
      if (!validAthlete(athlete)) return false;
      reset();
      current = {athlete, detail, napId:null, nativeLoaded:false};
      status.textContent = "Chargement du palmarès…";
      display("palmares");
      updateUrl();
      return true;
    }

    function selectNative(swimmer, detail, openPalmares) {
      reset();
      const profile = {napId:String(swimmer.id), athlete:null, detail, nativeLoaded:true};
      current = profile;
      if (openPalmares) status.textContent = "Chargement du palmarès…";
      display(openPalmares ? "palmares" : "chronos");
      updateUrl();
      history.findAthlete(swimmer).then(athlete => {
        if (current !== profile) return;
        if (validAthlete(athlete)) {
          profile.athlete = athlete;
          display(pane);
        } else if (pane === "palmares") {
          display("chronos");
          updateUrl();
        }
      }).catch(() => {
        if (current === profile && pane === "palmares") {
          display("chronos");
          updateUrl();
        }
      });
    }

    buttons[0].addEventListener("click", () => {
      if (!current || pane === "chronos") return;
      const profile = current;
      display("chronos");
      updateUrl();
      if (!profile.nativeLoaded && !profile.loading) {
        profile.loading = loadChronos(profile.napId, () => current === profile)
          .then(loaded => { profile.nativeLoaded = loaded; })
          .finally(() => { profile.loading = null; });
      }
    });
    buttons[1].addEventListener("click", () => {
      if (!current?.athlete || pane === "palmares") return;
      if (!frame) status.textContent = "Chargement du palmarès…";
      display("palmares");
      updateUrl();
    });

    global.addEventListener("message", event => {
      if (!current || !frame || event.origin !== global.location.origin || event.source !== frame.contentWindow) return;
      const message = event.data;
      if (message?.livepalmesProfile !== "palmares") return;
      if (message.type === "height" && Number.isFinite(message.height) && message.height > 0) {
        frame.height = String(Math.min(120000, Math.ceil(message.height)));
      } else if (message.type === "identity" && typeof message.name === "string") {
        status.textContent = "";
        if (!current.nativeLoaded && !current.loading) setIdentity(message);
        if (!current.napId && validNapId(message.napId)) {
          current.napId = String(message.napId);
          display(pane);
          updateUrl();
        }
      } else if (message.type === "error") {
        frame.height = "0";
        status.textContent = message.missing ? "Aucun palmarès ne correspond à cette fiche." : "Le palmarès est momentanément indisponible.";
      }
    });

    return {selectArchive, selectNative, reset};
  }

  global.LivePalmesSwimmerProfileNavigation = {create};
})(window, document);
