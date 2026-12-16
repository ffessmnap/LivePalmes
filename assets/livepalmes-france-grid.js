(function (global) {
  "use strict";
  const escape = value => String(value ?? "").replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);

  function render({ rows, courses, courseLabel, counts = false, empty }) {
    if (!rows.length) return '<p class="cf-grid-note">' + escape(empty) + '</p>';
    const limits = [...new Set(rows.flatMap(row => [...row.cells.values()]
      .filter(cell => cell.time && cell.top).map(cell => cell.top)))].sort((a, b) => a - b);
    const marker = top => "*".repeat(limits.indexOf(top) + 1);
    const head = '<th scope="col">Catégorie</th>' + (counts ? '<th scope="col" title="Nageurs distincts retenus par le calcul DTN">Qualifiés DTN</th>' : "")
      + courses.map(course => '<th scope="col">' + escape(courseLabel(course)) + '</th>').join("");
    const body = rows.map(row => {
      const sex = row.sex === "F" ? "F" : "H";
      const cells = courses.map(course => {
        const cell = row.cells.get(course);
        if (!cell || (!cell.time && !cell.top)) return "<td>—</td>";
        const top = cell.top ? "Top " + cell.top : "";
        const rule = [cell.time, top].filter(Boolean).join(" ou ");
        const value = cell.time && top ? escape(cell.time) + "<sup>" + marker(cell.top) + "</sup>" : escape(rule);
        const label = [row.label, sex, courseLabel(course), rule].join(", ");
        return '<td><button type="button" ' + cell.attributes + ' aria-pressed="' + Boolean(cell.selected) + '" aria-label="' + escape(label) + '">' + value + '</button></td>';
      }).join("");
      return '<tr data-sex="' + escape(row.sex) + '"><th scope="row">' + escape(row.label) + ' · ' + sex + '</th>'
        + (counts ? '<td data-france-count>' + escape(row.count ?? "—") + '</td>' : "") + cells + '</tr>';
    }).join("");
    const notes = limits.map(top => marker(top) + " Minimum ou Top " + escape(top) + ".");
    if (rows.some(row => row.id === "C" && [...row.cells.values()].some(cell => cell.top))) notes.push("Classement cadets provisoire.");
    return '<div class="cf-grid-wrap" tabindex="0" role="region" aria-label="Grille des qualifications"><table class="cf-grid"><thead><tr>' + head + '</tr></thead><tbody>' + body + '</tbody></table></div>'
      + (notes.length ? '<p class="cf-grid-note">' + notes.join(" ") + '</p>' : "");
  }

  global.LivePalmesFranceGrid = { render };
})(window);
