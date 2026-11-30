"use strict";

const fs = require("node:fs/promises");
const { randomUUID } = require("node:crypto");
const { prepare } = require("../../functions/nap-history-import");

const normalize = value => String(value).normalize("NFD").replace(/\p{M}/gu, "").toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();

async function openHistoryIdentityFixture(file, lot, nativePeople) {
  try {
    const version = prepare(lot).id;
    await fs.writeFile(file, JSON.stringify({ active:version, lots:{[version]:lot}, journal:[] }), {flag:"wx"});
  } catch (error) {
    if (error.code !== "EEXIST") throw error;
  }
  const load = async () => JSON.parse(await fs.readFile(file,"utf8"));
  let queue = Promise.resolve();
  function write(operation) {
    const change = queue.then(async () => {
      const current = await load();
      const result = operation(current);
      const temporary = file + "." + randomUUID();
      try {
        await fs.writeFile(temporary,JSON.stringify(current),{flag:"wx"});
        await fs.rename(temporary,file);
      } catch (error) {
        try { await fs.unlink(temporary); } catch { /* The original fixture remains active. */ }
        throw error;
      }
      return result;
    });
    queue = change.catch(() => {});
    return change;
  }
  return {
    async readActiveLot() {
      const value = await load();
      return value.lots[value.active];
    },
    findNativeSwimmer(id) {
      return nativePeople.find(person => person.id === id) || null;
    },
    async search({type,query,limit}) {
      const state = await load();
      const known = type === "history" ? state.lots[state.active].people : nativePeople;
      const terms = normalize(query).split(" ").filter(Boolean);
      const swimmers = known.filter(person => terms.length && [person.name,...(person.aliases || [])].some(name => {
        const words = normalize(name).split(" ");
        return terms.every(term => words.some(word => word.startsWith(term)));
      })).slice(0,limit).map(person => ({
        name:person.name, birthYear:person.birthYear, club:person.club,
        version:state.active, historyId:type === "history" ? person.id : null,
        napId:type === "history" ? person.napId : person.id
      }));
      return {swimmers};
    },
    async lastOperation() {
      const state = await load();
      const latest = state.journal.at(-1);
      const reversible = state.journal.findLast(row => row.action === "confirm" && !row.undone && row.after === state.active);
      const item = reversible || latest;
      return {operation:item ? {name:item.name,at:item.at,token:item.token,canUndo:Boolean(reversible)} : null};
    },
    activate({lot,review,uid}) {
      return write(state => {
        if (state.active !== review.before) throw new RangeError("Le palmarès a changé. Recharge les fiches.");
        if (prepare(lot).id !== review.after) throw new TypeError("Le lot relu ne correspond pas à l’aperçu.");
        state.lots[review.after] = lot;
        state.active = review.after;
        state.journal.push({ action:"confirm", at:new Date().toISOString(), uid, ...review });
        return {token:review.token,version:review.after};
      });
    },
    restore({token,uid}) {
      return write(state => {
        const entry = state.journal.findLast(row => row.action === "confirm" && !row.undone && row.token === token);
        if (!entry || entry.after !== state.active || !state.lots[entry.before])
          throw new RangeError("Une autre correction est active. Recharge le journal.");
        entry.undone = true;
        state.active = entry.before;
        state.journal.push({ action:"undo", at:new Date().toISOString(), uid, token, name:entry.name, before:entry.after, after:entry.before });
        return {version:entry.before};
      });
    }
  };
}

module.exports = { openHistoryIdentityFixture };
