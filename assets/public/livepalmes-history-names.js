(function (global) {
  "use strict";

  function key(name, year) {
    if (typeof name !== "string" || !/^(?:18|19|20)\d{2}$/.test(String(year))) return null;
    const words = name.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase()
      .replaceAll("œ", "oe").replaceAll("æ", "ae").match(/[a-z0-9]+/g) || [];
    if (words.filter(word => /[a-z]/.test(word)).length < 2) return null;
    const orders = words.map((_, split) => [...words.slice(split), ...words.slice(0, split)].join(" "));
    return JSON.stringify([String(year), orders.sort()[0]]);
  }

  function linkRows(result) {
    const rows = result?.swimmers || [];
    if (result?.hasMore !== false) return rows;
    const byName = new Map();
    for (const row of rows) {
      const identity = key(row.name, row.birthYear);
      if (!identity) continue;
      if (!byName.has(identity)) byName.set(identity, []);
      byName.get(identity).push(row);
    }
    const pairs = new Map(), used = new Set();
    for (const group of byName.values()) {
      if (group.length !== 2) continue;
      const native = group.find(row => row.napId && !row.historyId);
      const history = group.find(row => row.historyId && !row.napId);
      if (!native || !history) continue;
      pairs.set(native, {...native, historyId:history.historyId});
      used.add(history);
    }
    return rows.filter(row => !used.has(row)).map(row => pairs.get(row) || row);
  }

  const names = {key, linkRows};
  if (typeof module !== "undefined" && module.exports) module.exports = names;
  else global.LivePalmesHistoryNames = names;
})(globalThis);
