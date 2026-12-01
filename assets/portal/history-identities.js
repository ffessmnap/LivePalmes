(function (global) {
  "use strict";

  const actionLabels = {
    rename: "Enregistrer le nom",
    merge: "Fusionner les fiches",
    "former-name": "Rattacher l’ancien nom",
    "attach-chronos": "Rattacher aux chronos"
  };

  function bind(root) {
    const find = id => root.querySelector("[data-history-identity-" + id + "]");
    const forms = [...root.querySelectorAll("[data-history-identity-search]")];
    const panels = forms.map(form => ({
      form,
      input: form.querySelector("input"),
      hits: form.querySelector("[data-history-hits]"),
      selected: form.querySelector("[data-history-selected]")
    }));
    const preview = find("preview");
    const action = find("action");
    const name = find("name");
    const status = find("status");
    const mode = find("mode");
    const review = find("review");
    const confirm = find("confirm");
    const undo = find("undo");
    const identityToKeep = find("keep");
    const birthChoice = find("birth-choice");
    const birthYear = find("birth-year");
    let active = null;
    let generation = 0;
    let searching = [0, 0];
    let picked = [null, null];
    let plan = null;
    let receipt = null;
    let busy = false;

    function list(texts) {
      const result = root.ownerDocument.createElement("ul");
      for (const text of texts) {
        const item = root.ownerDocument.createElement("li");
        item.textContent = text;
        result.append(item);
      }
      return result;
    }

    function label(person) {
      return [person.name, person.birthYear, person.club].filter(Boolean).join(" · ");
    }

    function say(text) {
      status.textContent = text;
    }

    const isCurrent = serial => Boolean(active && serial === generation);
    const call = (operation, data) => active.callFunction("manageNapHistoryIdentity", { operation, ...data });

    function canReview() {
      if (busy || !picked[0]) return false;
      if (action.value === "rename") return Boolean(name.value.trim());
      return Boolean(picked[1] && (birthChoice.hidden || birthYear.value));
    }

    function clearReview() {
      plan = null;
      preview.replaceChildren();
      confirm.hidden = true;
      review.disabled = !canReview();
    }

    function showPicked(index) {
      const {selected,hits} = panels[index];
      selected.replaceChildren();
      hits.replaceChildren();
      const person = picked[index];
      identityToKeep.options[index].textContent = person ? label(person) : index === 0 ? "Première fiche" : "Deuxième fiche";
      find("choice").hidden = !picked[0] || !picked[1] || !["merge", "former-name"].includes(action.value);
      const years = picked.map(entry => entry?.birthYear);
      birthChoice.hidden = find("choice").hidden || !years.every(Boolean) || years[0] === years[1];
      birthYear.value = "";
      years.forEach((year, position) => {
        const option = birthYear.options[position + 1];
        option.value = option.textContent = year || "";
      });
      if (!person) return;
      const title = root.ownerDocument.createElement("strong");
      title.textContent = label(person);
      const note = root.ownerDocument.createElement("small");
      note.textContent = !person.historyId ? "Fiche Chronos" : person.napId ? "Chronos rattachés" : "Palmarès seul";
      selected.append(title, note);
    }

    function updateMode() {
      panels[1].form.hidden = action.value === "rename";
      find("rename").hidden = action.value !== "rename";
      find("second-label").textContent = action.value === "attach-chronos" ? "Fiche Chronos" : "Deuxième fiche";
      identityToKeep.value = "first";
      picked[1] = null;
      panels[1].input.value = "";
      searching[1]++;
      showPicked(1);
      confirm.textContent = actionLabels[action.value];
      clearReview();
    }

    function reset() {
      generation++;
      searching = [0, 0];
      busy = false;
      plan = null;
      receipt = null;
      picked = [null, null];
      mode.hidden = active?.canWrite === true;
      undo.hidden = true;
      action.value = "merge";
      name.value = "";
      panels[0].input.value = "";
      showPicked(0);
      updateMode();
      say("");
    }

    async function search(index) {
      if (!active || busy) return;
      const {input,hits} = panels[index];
      const query = input.value.trim();
      if (query.length < 2) { say("Saisis au moins deux caractères."); return; }
      const serial = generation;
      const ticket = ++searching[index];
      const accepts = () => isCurrent(serial) && searching[index] === ticket;
      const type = index === 1 && action.value === "attach-chronos" ? "chronos" : "history";
      hits.replaceChildren();
      say("Recherche…");
      try {
        const found = await call("search", { type, query });
        if (!accepts()) return;
        const buttons = [];
        for (const person of (found.swimmers || []).slice(0,20)) {
          if (type === "history" && (!person.historyId || person.historyId === picked[1-index]?.historyId)) continue;
          if (type === "chronos" && !person.napId) continue;
          const button = root.ownerDocument.createElement("button");
          button.type = "button";
          button.className = "ghost-button";
          button.textContent = label(person);
          button.addEventListener("click", () => {
            if (!accepts() || busy) return;
            generation++;
            panels.forEach(panel => panel.hits.replaceChildren());
            picked[index] = person;
            input.value = person.name;
            showPicked(index);
            if (index === 0 && action.value === "rename") name.value = person.name;
            clearReview();
            say("");
          });
          buttons.push(button);
        }
        hits.replaceChildren(...buttons);
        say(buttons.length ? "" : "Aucune fiche correspondante.");
      } catch (error) {
        if (accepts()) say(error.message || "Recherche indisponible.");
      }
    }

    function setBusy(value) {
      busy = value;
      for (const control of root.querySelectorAll("button,input,select")) control.disabled = value;
      if (!value) {
        confirm.hidden = !plan || active?.canWrite !== true;
        review.disabled = !canReview();
      }
    }

    async function prepare() {
      if (!active || !canReview()) return;
      const serial = ++generation;
      const selection = {
        kind: action.value,
        keep: picked[0].historyId,
        version: picked[0].version
      };
      if (action.value === "rename") selection.name = name.value.trim();
      else if (action.value === "attach-chronos") selection.napId = Number(picked[1]?.napId);
      else {
        const keepSecond = identityToKeep.value === "second";
        selection.keep = picked[keepSecond ? 1 : 0]?.historyId;
        selection.remove = picked[keepSecond ? 0 : 1]?.historyId;
        if (!birthChoice.hidden) selection.birthYear = Number(birthYear.value);
      }
      clearReview();
      setBusy(true);
      say("Préparation de l’aperçu…");
      try {
        const result = await call("preview", selection);
        if (!isCurrent(serial)) return;
        plan = { ...selection, token: result.token };
        const items = Object.entries(result.medals || {}).map(([circuit, totals]) => {
          const label = circuit === "FR" ? "France" : "International";
          return label + " · Or " + totals[0] + " · Argent " + totals[1] + " · Bronze " + totals[2];
        });
        if (result.selections) items.push(result.selections + (result.selections === 1 ? " sélection" : " sélections") + " en équipe de France");
        if (result.birthYearCorrection) {
          items.push("Année de naissance · " + result.birthYearCorrection.from + " → " + result.birthYearCorrection.to);
        }
        if (result.formerName) items.push("Nom porté en compétition · " + result.formerName);
        if (result.napId) items.push("Fiche Chronos rattachée" + (selection.napId ? " · " + label(picked[1]) : ""));
        if (result.movedAwards) {
          const count = result.movedAwards;
          items.push(count + (count === 1 ? " podium transféré" : " podiums transférés"));
        }
        if (result.duplicateAwards?.length) {
          const count = result.duplicateAwards.length;
          items.push(count + (count === 1 ? " résultat identique regroupé" : " résultats identiques regroupés"));
        }
        const title = root.ownerDocument.createElement("strong");
        title.textContent = result.name;
        preview.replaceChildren(title,list(items));
        say("");
      } catch (error) {
        if (isCurrent(serial)) say(error.message || "Aperçu indisponible.");
      } finally {
        if (isCurrent(serial)) setBusy(false);
      }
    }

    async function apply(operation) {
      if (active?.canWrite !== true || busy || (operation === "confirm" ? !plan : !receipt)) return;
      const session = active;
      const serial = ++generation;
      const payload = operation === "confirm" ? plan : {token:receipt};
      setBusy(true);
      say(operation === "confirm" ? "Enregistrement…" : "Annulation…");
      try {
        const result = await call(operation,payload);
        if (!isCurrent(serial)) return;
        const token = operation === "confirm" ? result.token : null;
        reset();
        receipt = token;
        undo.hidden = !receipt;
        say(operation === "confirm" ? "Modification enregistrée." : "Modification annulée.");
      } catch (error) {
        if (isCurrent(serial)) say(error.message || "Action indisponible.");
      } finally {
        if (active === session && (isCurrent(serial) || generation === serial + 1)) setBusy(false);
      }
    }

    async function loadHistory() {
      if (!active || busy) return;
      const serial = ++generation;
      setBusy(true);
      say("Chargement de la dernière modification…");
      try {
        const { operation } = await call("history", {});
        if (!isCurrent(serial)) return;
        receipt = operation?.canUndo ? operation.token : null;
        undo.hidden = !receipt || active.canWrite !== true;
        say(operation ? "Dernière modification · " + operation.name + " · " + new Date(operation.at).toLocaleDateString("fr-FR") : "Aucune modification enregistrée.");
      } catch (error) {
        if (isCurrent(serial)) say(error.message || "Journal indisponible.");
      } finally {
        if (isCurrent(serial)) setBusy(false);
      }
    }

    panels.forEach(({form,input}, index) => {
      form.addEventListener("submit", event => {event.preventDefault();void search(index);});
      input.addEventListener("input", () => {
        searching[index]++;
        generation++;
        picked[index] = null;
        showPicked(index);
        clearReview();
      });
    });
    action.addEventListener("change", () => {generation++;updateMode();});
    name.addEventListener("input", () => {generation++;clearReview();});
    identityToKeep.addEventListener("change", () => {generation++;clearReview();});
    birthYear.addEventListener("change", () => {generation++;clearReview();});
    review.addEventListener("click", () => void prepare());
    confirm.addEventListener("click", () => void apply("confirm"));
    find("history").addEventListener("click", () => void loadHistory());
    undo.addEventListener("click", () => void apply("undo"));
    return {
      setActive(next) {
        if (next?.uid === active?.uid && next?.canWrite === active?.canWrite) return;
        active = next;
        reset();
        if (active) setBusy(false);
      }
    };
  }

  function create() {
    let bound = null;
    function setHistoryIdentityActive(root, context) {
      if (!root || (!bound && !context)) return;
      if (!bound) bound = bind(root);
      bound.setActive(context);
    }
    return { setHistoryIdentityActive };
  }

  global.LivePalmesHistoryIdentities = { create };
})(window);
