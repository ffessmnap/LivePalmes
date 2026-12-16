(function (global) {
  "use strict";
  const categories = { C: "Cadets", J: "Juniors", S: "Seniors" };
  const statuses = { qualified: "Qualifié", minimum: "Minimum atteint", top: "Top provisoire", pending: "Critères en cours" };
  const seasonRoute = "#club-qualifications";
  const courseRoute = "#club-qualifications-epreuves";
  const cacheMs = 120000;
  const pageSize = 40;
  const html = value => String(value ?? "").replace(/[&<>"']/g, char => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[char]));
  const category = id => categories[id] || id;
  const sex = id => id === "M" ? "H" : id;
  const course = code => String(code || "").replace(/^(\d+)([A-Z]+)$/, "$1 $2");
  const fold = value => String(value ?? "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").trim().toLowerCase();
  function time(value) {
    if (!Number.isInteger(value) || value <= 0) return "—";
    const seconds = Math.floor(value / 100);
    const minutes = Math.floor(seconds / 60);
    return (minutes ? minutes + ":" + String(seconds % 60).padStart(2, "0") : seconds) + "." + String(value % 100).padStart(2, "0");
  }
  function dateLabel(value) {
    if (!value) return "";
    const date = new Date(value);
    return Number.isNaN(date.getTime()) ? "" : date.toLocaleDateString("fr-FR", {timeZone: "Europe/Paris"});
  }
  function statusLabel(row) {
    if (row.status === "top" && row.topLimit > 0) return "Top " + row.topLimit + " provisoire";
    return statuses[row.status] || statuses.pending;
  }
  function badge(row) {
    return '<span class="cf-badge" data-status="' + html(row.status) + '">' + html(statusLabel(row)) + '</span>';
  }
  function criteria(row) {
    const meeting = {met: "Participation enregistrée", missing: "Participation en attente", exempt: "Dispense", unknown: "En attente de confirmation"};
    const parts = [
      ["Performance", [time(row.timeValue), row.competition, dateLabel(row.date)].filter(Boolean).join(" · ")],
      ["Minimum", row.threshold ? time(row.threshold) + (row.minimum ? " · atteint" : " · non atteint") : ""],
      ["Rang national", row.rank ? String(row.rank) + (row.top && row.topLimit ? " · Top " + row.topLimit + " atteint" : "") + (row.top && row.category === "C" ? " · provisoire" : "") : ""],
      [row.category === "C" ? "Participation régionale ou départementale" : "Participation régionale", row.local === "met" ? "Participation enregistrée" : "En attente de confirmation"],
      ["Meeting national", meeting[row.meeting] || ""]
    ];
    return '<dl class="cf-criteria">' + parts.filter(pair => pair[1]).map(([label, value]) => '<div><dt>' + html(label) + '</dt><dd>' + html(value) + '</dd></div>').join("") + '</dl>';
  }
  function matchesGroup(row, filters) {
    return (!filters.sex || filters.sex === row.sex) && (!filters.category || filters.category === row.category);
  }
  function showMore(kind, count, limit) {
    if (count <= limit) return "";
    return '<button class="ghost-button" type="button" data-cf-more="' + kind + '">Afficher la suite (' + limit + ' sur ' + count + ')</button>';
  }
  function athletes(rows, filters, limit) {
    const swimmers = new Map();
    const query = fold(filters.name);
    for (const row of rows) {
      if (!matchesGroup(row, filters) || (filters.status && filters.status !== row.status) || !fold(row.name).includes(query)) continue;
      if (!swimmers.has(row.swimmerId)) swimmers.set(row.swimmerId, []);
      swimmers.get(row.swimmerId).push(row);
    }
    const groups = [...swimmers.values()].sort((a, b) => a[0].name.localeCompare(b[0].name, "fr"));
    const list = groups.slice(0, limit).map(entries => {
      const first = entries[0];
      const byStatus = new Map(entries.map(row => [row.status, row]));
      const courses = entries.map(row => course(row.course) + (byStatus.size > 1 ? " · " + statusLabel(row) : "")).join(" / ");
      const details = entries.map(row => '<section><strong>' + html(course(row.course)) + ' · ' + time(row.timeValue) + '</strong>' + criteria(row) + '</section>').join("");
      return '<details class="cf-athlete"><summary><span><b>' + html(first.name) + '</b> <small>' + html(category(first.category)) + ' · ' + html(sex(first.sex)) + (first.guest ? ' · Invité' : '') + '</small></span><span class="cf-events">' + html(courses) + '</span><span>' + [...byStatus.values()].map(badge).join(" ") + '</span></summary><div class="cf-proofs">' + details + '</div></details>';
    }).join("");
    return (list || '<p class="cf-note">Aucun nageur pour ces filtres.</p>') + showMore("club", groups.length, limit);
  }
  function options(values, selected) {
    return Object.entries(values).map(([key, label]) => '<option value="' + html(key) + '"' + (selected === key ? " selected" : "") + '>' + html(label) + '</option>').join("");
  }
  function toolbar(state, isCourse) {
    const f = state.filters;
    const tabs = [[seasonRoute, "Mon club"], [courseRoute, "Par épreuve"]].map(([href, label]) => '<a href="' + href + '"' + (state.route === href ? ' aria-current="page"' : '') + '>' + label + '</a>').join("");
    const sexes = [["", "Tous", "Tous"], ["F", "Femmes", "F"], ["M", "Hommes", "H"]].map(([value, label, short]) => '<button type="button" data-cf-sex="' + value + '" aria-label="' + label + '" aria-pressed="' + (f.sex === value) + '"><span>' + label + '</span><i aria-hidden="true">' + short + '</i></button>').join("");
    const availableStatuses = Object.fromEntries(Object.entries(statuses).filter(([id]) => state.club.rows.some(row => row.status === id)));
    return '<div class="cf-toolbar"><nav aria-label="Consultation des qualifications">' + tabs + '</nav><div class="cf-filters' + (isCourse ? ' cf-grid-filters' : '') + '"><div class="cf-sex" role="group" aria-label="Sexe">' + sexes + '</div><select data-cf-filter="category" aria-label="Catégorie">' + options({"": "Catégorie", ...categories}, f.category) + '</select>' + (isCourse ? "" : '<select data-cf-filter="status" aria-label="Statut">' + options({"": "Statut", ...availableStatuses}, f.status) + '</select><input data-cf-filter="name" type="search" aria-label="Rechercher un nageur" placeholder="Nom" value="' + html(f.name) + '">') + '</div></div>';
  }
  function matrix(state) {
    const grid = state.club.grid;
    const groups = new Map();
    const courses = [...new Set(grid.map(cell => cell.course))];
    grid.forEach((cell, index) => {
      if (!matchesGroup(cell, state.filters)) return;
      const key = cell.category + "/" + cell.sex;
      if (!groups.has(key)) groups.set(key, new Map());
      groups.get(key).set(cell.course, index);
    });
    const body = [...groups.values()].map(group => {
      const first = grid[group.values().next().value];
      const cells = courses.map(code => {
        const index = group.get(code);
        if (index == null) return "<td>—</td>";
        const cell = grid[index];
        const top = cell.topLimit ? "Top " + cell.topLimit : "";
        if (!cell.threshold && !top) return "<td>—</td>";
        const label = cell.threshold ? time(cell.threshold) + (top ? " ou " + top : "") : top;
        const value = cell.threshold ? time(cell.threshold) + (top ? "<sup>*</sup>" : "") : html(top);
        return '<td><button type="button" data-cf-cell="' + index + '" aria-pressed="' + (index === state.selected) + '" aria-label="' + html([category(cell.category), sex(cell.sex), course(code), label].join(", ")) + '">' + value + '</button></td>';
      }).join("");
      return '<tr data-sex="' + html(first.sex) + '"><th scope="row">' + html(category(first.category)) + ' · ' + html(sex(first.sex)) + '</th>' + cells + '</tr>';
    }).join("");
    if (!body) return '<p class="cf-note">Aucune épreuve pour ces filtres.</p>';
    const limits = [...new Set(grid.filter(cell => cell.topLimit && cell.threshold && matchesGroup(cell, state.filters)).map(cell => cell.topLimit))];
    const legend = limits.length ? '<p class="cf-note">* Minimum ou ' + (limits.length === 1 ? 'Top ' + html(limits[0]) : 'rang national prévu pour cette épreuve') + ' dans la catégorie et le sexe concernés. Le Top des cadets reste provisoire.</p>' : '';
    return '<div class="cf-scroll" tabindex="0" role="region" aria-label="Grille des qualifications"><table class="cf-grid"><thead><tr><th>Catégorie</th>' + courses.map(code => '<th scope="col">' + html(course(code)) + '</th>').join("") + '</tr></thead><tbody>' + body + '</tbody></table></div>' + legend;
  }
  function courseDetail(state) {
    const cell = state.club.grid[state.selected];
    if (!cell) return "";
    const label = [course(cell.course), cell.sex === "F" ? "Femmes" : "Hommes", category(cell.category)].join(" · ");
    const head = '<div class="cf-course-head"><strong>' + html(label) + '</strong><button class="ghost-button" type="button" data-cf-close>Fermer</button></div>';
    if (state.courseError) return head + retry();
    if (!state.courseData) return head + note("Chargement des résultats de l’épreuve…");
    const rows = state.courseData.rows.slice(0, state.courseLimit).map(row => '<tr><td>' + html(row.rank || "—") + '</td><td>' + html(row.name) + (row.guest ? ' · Invité' : '') + '</td><td>' + html(row.club) + '</td><td>' + time(row.timeValue) + '</td><td>' + badge(row) + '</td><td>' + html(row.competition) + '</td></tr>').join("");
    return head + (rows ? '<div class="cf-scroll" role="region" aria-label="Résultats nationaux" tabindex="0"><table><thead><tr><th>Rang</th><th>Nageur</th><th>Club</th><th>Temps</th><th>Situation</th><th>Compétition</th></tr></thead><tbody>' + rows + '</tbody></table></div>' + showMore("course",state.courseData.rows.length,state.courseLimit) : note("Aucun résultat pour cette épreuve."));
  }
  function note(message) { return '<p class="cf-note" role="status">' + html(message) + '</p>'; }
  function retry() { return note("Les qualifications sont momentanément indisponibles.") + '<button class="ghost-button" type="button" data-cf-retry>Réessayer</button>'; }

  function create({callFunction, onVisibility}) {
    const view = document.getElementById("clubFranceView");
    const panel = view?.querySelector("[data-france-content]");
    if (!panel) return {reset() {}, sync() {}};
    const season = view.querySelector("[data-france-season]");
    const homeError = document.querySelector("[data-club-france-error]");
    let active = null;
    function showLinks(visible) {
      document.querySelectorAll("[data-club-france-link]").forEach(link => { link.hidden = !visible; });
      onVisibility();
    }
    function reset() {
      if (active) global.clearTimeout(active.menuTimer);
      active = null;
      panel.replaceChildren();
      season.textContent = "";
      if (homeError) homeError.hidden = true;
      showLinks(false);
    }
    function render() {
      const state = active;
      if (!state || !state.route) return;
      const data = state.club;
      const computed = dateLabel(data?.generatedAt);
      season.textContent = data?.seasonId === "2026-2027" ? "France Élite · Forbach, 6–9 mai 2027" : data?.seasonId || "";
      season.title = computed ? "Saison " + data.seasonId + " · Calcul du " + computed : "";
      if (state.error) { panel.innerHTML = retry(); return; }
      if (!data) { panel.innerHTML = note("Chargement des qualifications…"); return; }
      if (!data.available) { panel.innerHTML = note("Aucun nageur qualifié ou en cours de qualification pour ce club."); return; }
      const isCourse = state.route === courseRoute;
      let content;
      if (isCourse) content = matrix(state) + '<div data-cf-detail aria-live="polite">' + courseDetail(state) + '</div>';
      else {
        content = '<div data-cf-list>' + athletes(data.rows, state.filters, state.clubLimit) + '</div>';
        if (data.rows.some(row => row.status === "minimum")) content += '<p class="cf-note">Minimum atteint · Participation au meeting national en attente.</p>';
      }
      panel.innerHTML = toolbar(state, isCourse) + content;
    }
    async function read(state, mode, cell) {
      const payload = {qualificationView: mode, activeClubId: state.clubId};
      if (cell) Object.assign(payload, {profileId: cell.category, sex: cell.sex, course: cell.course, seasonId: state.club.seasonId});
      const result = await callFunction("listEngagementClubSwimmers", payload);
      if (!result?.ok || result.source !== "nap" || result.clubId !== state.clubId || typeof result.available !== "boolean") throw new Error("Qualifications indisponibles");
      if (result.available && ((mode !== "summary" && !Array.isArray(result.rows)) || (mode === "club" && !Array.isArray(result.grid)))) throw new Error("Qualifications incomplètes");
      return result;
    }
    function refresh(state, mode) {
      if (state.pending.has(mode)) return;
      state.pending.add(mode);
      state.error = false;
      if (homeError) homeError.hidden = true;
      const version = ++state.version;
      read(state, mode).then(data => {
        if (active !== state || version !== state.version) return;
        state.checked = Date.now();
        if (mode === "club") { state.club = data; clearCourse(state); }
        else state.club = null;
        state.available = data.available;
        showLinks(data.available);
      }).catch(() => {
        if (active !== state || version !== state.version) return;
        state.checked = Date.now();
        state.error = true;
        if (homeError) homeError.hidden = false;
      }).finally(() => {
        state.pending.delete(mode);
        if (active === state && version === state.version) render();
      });
    }
    function clearCourse(state) {
      state.selected = null;
      state.courseData = null;
      state.courseLimit = pageSize;
      state.courseError = false;
      state.courseVersion++;
    }
    function chooseCourse(index) {
      const state = active;
      clearCourse(state);
      const cell = state.club.grid[index];
      if (!cell) { render(); return; }
      state.selected = index;
      const version = state.courseVersion;
      render();
      read(state, "course", cell).then(data => {
        if (active !== state || state.courseVersion !== version) return;
        if (data.seasonId !== state.club.seasonId || !data.available) {
          state.club = null;
          clearCourse(state);
          refresh(state, "club");
        } else state.courseData = data;
      }).catch(() => {
        if (active === state && state.courseVersion === version) state.courseError = true;
      }).finally(() => {
        if (active === state && state.courseVersion === version) {
          const detail = panel.querySelector("[data-cf-detail]");
          if (detail) detail.innerHTML = courseDetail(state);
        }
      });
    }
    function scheduleMenuRead(state, onHome) {
      if (!onHome || state.route || state.pending.size || Date.now() - state.checked <= cacheMs) {
        global.clearTimeout(state.menuTimer);
        state.menuTimer = null;
        return;
      }
      if (state.menuTimer != null) return;
      // Yield to the authenticated home. Leaving it or switching club cancels
      // this optional menu check; opening Qualifications directly reads the view.
      state.menuTimer = global.setTimeout(() => {
        state.menuTimer = null;
        global.requestAnimationFrame(() => global.requestAnimationFrame(() => {
          const homeVisible = ["", "#accueil", "#espace-club"].includes(global.location.hash) && !document.hidden;
          if (active === state && state.onHome && homeVisible && !state.pending.size &&
              document.body.dataset.portalSession !== "locked" && Date.now() - state.checked > cacheMs) refresh(state, "summary");
        }));
      }, 500);
    }
    function sync(uid, clubId, route, onHome) {
      if (!uid || !clubId) { if (active) reset(); return; }
      if (!active || active.uid !== uid || active.clubId !== clubId) {
        reset();
        active = {uid, clubId, route: "", filters: {sex: "", category: "", name: "", status: ""}, clubLimit: pageSize, pending: new Set(), version: 0, courseVersion: 0, checked: 0};
      }
      const state = active;
      state.onHome = onHome;
      const moved = state.route !== route;
      if (moved) { clearCourse(state); state.route = route; }
      if (route && (!state.club || Date.now() - state.checked > cacheMs) && (!state.error || moved)) refresh(state, "club");
      scheduleMenuRead(state, onHome);
      if (moved || (route && !panel.firstChild)) render();
    }
    function setFilter(key, value) {
      if (!active?.club) return;
      active.filters[key] = value;
      active.clubLimit = pageSize;
      const selectedCell = active.club.grid?.[active.selected];
      if (selectedCell && !matchesGroup(selectedCell, active.filters)) clearCourse(active);
      if (key === "name" || key === "status") {
        panel.querySelector("[data-cf-list]").innerHTML = athletes(active.club.rows, active.filters, active.clubLimit);
      } else {
        render();
        panel.querySelector(key === "sex" ? '[data-cf-sex="' + value + '"]' : '[data-cf-filter="category"]')?.focus();
      }
    }
    homeError?.querySelector("button")?.addEventListener("click", () => { if (active) refresh(active, "summary"); });
    document.addEventListener("visibilitychange", () => { if (!document.hidden && active) scheduleMenuRead(active, active.onHome); });
    panel.addEventListener("input", event => {
      if (event.target.dataset.cfFilter === "name") setFilter("name", event.target.value);
    });
    panel.addEventListener("change", event => {
      const key = event.target.dataset.cfFilter;
      if (key === "category" || key === "status") setFilter(key, event.target.value);
    });
    panel.addEventListener("click", event => {
      const button = event.target.closest("button");
      if (!active || !button) return;
      if (button.dataset.cfMore === "club") {
        active.clubLimit += pageSize;
        panel.querySelector("[data-cf-list]").innerHTML = athletes(active.club.rows, active.filters, active.clubLimit);
      }
      if (button.dataset.cfMore === "course") {
        active.courseLimit += pageSize;
        panel.querySelector("[data-cf-detail]").innerHTML = courseDetail(active);
      }
      if (button.hasAttribute("data-cf-sex")) setFilter("sex", button.dataset.cfSex);
      if (button.hasAttribute("data-cf-cell")) { chooseCourse(Number(button.dataset.cfCell)); panel.querySelector('[data-cf-cell="' + active.selected + '"]')?.focus(); }
      if (button.hasAttribute("data-cf-close")) {
        const index = active.selected;
        clearCourse(active);
        render();
        panel.querySelector('[data-cf-cell="' + index + '"]')?.focus();
      }
      if (button.hasAttribute("data-cf-retry")) {
        if (active.courseError) chooseCourse(active.selected);
        else { refresh(active, "club"); render(); }
      }
    });
    return {reset, sync};
  }
  global.LivePalmesClubFrance = {create};
})(window);
