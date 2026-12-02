"use strict";

const { swimmerWinPalmeId } = require("./winpalme-export");

// Use the validated manual water serializer; never infer a new sporting format.
// Water adds two bounded primary-key reads per export, not per participant.
async function build(competition, entries, clubsById, services) {
  const normalized = [...entries].sort((a,b)=>String(a.clubId).localeCompare(String(b.clubId))).map(entry => ({ ...entry, swimmers: (entry.swimmers || []).map(person => ({
    ...person, individualEntries: (person.individualEntries || []).map(course => course.nativeTime === "599999"
      ? { ...course, entryTime: "", manualEntryTime: "", entryTimeValue: 0, entryTimeMode: "default595999" }
      : course)
  })) }));
  if (competition.competitionType === "pool") {
    const poolEntries = normalized.map(entry => ({ ...entry,
      relays: (entry.relays || []).map(relay => projectPoolRelay(competition, entry, relay))
    }));
    const result = await services.poolTxt(competition, poolEntries, clubsById);
    return competition.entryFormat === "clubs" && Buffer.isBuffer(result.buffer)
      ? { ...result, buffer: markClubsHorsConcours(result.buffer, poolEntries) }
      : result;
  }
  if (competition.competitionType !== "openWater") throw new TypeError("Type de competition incompatible avec le TXT engagements.");
  const water = require("./winpalme-open-water-manual");
  const event = await water.readManualOpenWaterCompetition(services.pool, competition);
  const projected = water.prepareManualOpenWaterEntries(normalized).map(entry => ({ ...entry,
    swimmers: entry.swimmers.map(person => ({ ...person, category: services.category(person, event) }))
  }));
  return { ...water.buildNativeManualOpenWaterTxt(event, projected, clubsById), fileName: services.fileName(event) };
}

function projectPoolRelay(competition, entry, relay) {
  if (competition.entryFormat === "clubs_masters") {
    try {
      return { ...relay, genderMode: "mixed",
        category: require("./nap-clubs-masters-relay").manualRelayCategory(entry, relay, competition) };
    } catch (error) {
      throw Object.assign(error, { code: "winpalme-relay-precondition" });
    }
  }
  return relay.genderMode === "mixed"
    ? { ...relay, category: String(relay.category || "").trim().replace(/^R(\d+)$/i, "$1") }
    : relay;
}

function markClubsHorsConcours(buffer, entries) {
  const marked = new Set();
  for (const entry of entries) {
    for (const swimmer of entry.swimmers) {
      for (const course of swimmer.individualEntries) {
        if (course.horsConcours === true) marked.add(`${swimmerWinPalmeId(swimmer)};${course.eventCode}`);
      }
    }
  }
  if (!marked.size) return buffer;
  const lines = buffer.toString("utf8").split("\r\n").map(line => {
    if (!line.startsWith("NAG;")) return line;
    const fields = line.split(";");
    if (!marked.has(`${fields[10]};${fields[7]}`)) return line;
    fields[6] = "HC"; // WinPalme: seventh NAG field, between club and event.
    return fields.join(";");
  });
  return Buffer.from(lines.join("\r\n"), "utf8");
}

module.exports = { build };
