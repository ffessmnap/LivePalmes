"use strict";

const crypto = require("node:crypto");

function text(value) {
  return String(value || "").trim().replace(/[;\r\n]+/g, " ").replace(/\s+/g, " ");
}

function line(fields = []) {
  return `${fields.map((value) => text(value)).join(";")};`;
}

function registeredSwimmerLine(swimmer, clubCode) {
  // IntraNAP uses REL with a zero time to register a swimmer without a race.
  const field = value => String(value ?? "").trim().replace(/[;\r\n]+/g, " ");
  return ["NAG", swimmer.lastName, swimmer.firstName, formatDate(swimmer.birthDate), swimmer.sex,
    clubCode, "", "REL", "000000", "", swimmerWinPalmeId(swimmer), "", ""].map(field).join(";");
}

function formatDate(value) {
  const match = String(value || "").match(/^(\d{4})-(\d{2})-(\d{2})/);
  return match ? `${match[3]}/${match[2]}/${match[1]}` : "";
}

function formatOfficialDate(person) {
  // OFF alone preserves the stored components, including zero/impossible dates.
  // Other present source shapes pass through the existing TXT field escaping.
  if (!Object.hasOwn(person, "txtBirthDate")) return formatDate(person.birthDate);
  const value = String(person.txtBirthDate ?? "").trim();
  const match = value.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  return match ? `${match[3]}/${match[2]}/${match[1]}` : value;
}

function formatGeneratedAt(value) {
  const date = value instanceof Date ? value : new Date(value || Date.now());
  const parts = new Intl.DateTimeFormat("fr-FR", {
    timeZone: "Europe/Paris",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23"
  }).formatToParts(date).reduce((result, part) => {
    result[part.type] = part.value;
    return result;
  }, {});
  return `${parts.day}-${parts.month}-${parts.year} ${parts.hour}:${parts.minute}`;
}

function formatTime(value) {
  const raw = text(value).replace(",", ".");
  if (!raw || raw === "59:59.99" || raw === "595999") return "595999";
  if (/^\d{6}$/.test(raw)) return raw;
  const match = raw.match(/^(?:(\d+):)?(\d{1,2})(?:[.:](\d{1,2}))$/);
  if (!match) return "595999";
  const minutes = Number(match[1] || 0);
  const seconds = Number(match[2] || 0);
  const hundredths = Number(String(match[3] || "0").padEnd(2, "0").slice(0, 2));
  if (seconds >= 60) return "595999";
  return String(minutes * 10000 + seconds * 100 + hundredths).padStart(6, "0").slice(-6);
}

function categoryCode(category, sex) {
  const prefix = String(sex || "").toUpperCase() === "F" ? "F" : "H";
  const suffix = {
    P: "PO",
    B: "BE",
    M: "MI",
    C: "CA",
    J: "JU",
    S: "SE",
    "M30+": "30+",
    "M40+": "40+",
    "M50+": "50+",
    "M60+": "60+",
    "M70+": "70+",
    "M80+": "80+"
  }[text(category).toUpperCase()];
  return suffix ? `${prefix}${suffix}` : "";
}

function relayCategoryCode(category, genderMode) {
  const gender = genderMode === "mixed" ? "X" : genderMode === "female" ? "F" : "H";
  const code = text(category).toUpperCase();
  const suffix = { P: "PO", B: "BE", M: "MI", C: "CA", J: "JU", S: "SE" }[code] || code.replace(/^R(\d+)$/, "$1");
  return `${gender}${suffix}`;
}

function regionCode(club = {}) {
  if (club.winPalmeRegionCode) return text(club.winPalmeRegionCode).toUpperCase();
  return {
    "1": "EST",
    "2": "CSNA",
    "3": "IDF",
    "4": "CNNP",
    "5": "CMAS",
    "6": "BPL",
    "8": "CENT",
    "9": "GUAD",
    "10": "OPM",
    "11": "MAR",
    "12": "CORS",
    "13": "HDF",
    "15": "NORM",
    "16": "PACA",
    "17": "AURA",
    "18": "REUN",
    "22": "BFC"
  }[text(club.regionId)] || text(club.regionId).toUpperCase().slice(0, 8);
}

function stableMeetingId(competition = {}) {
  if (competition.winPalmeId) return text(competition.winPalmeId).toUpperCase();
  const date = text(competition.date).replace(/\D/g, "").slice(0, 8);
  const suffix = parseInt(crypto.createHash("sha256").update(text(competition.id || competition.name)).digest("hex").slice(0, 6), 16) % 10000;
  return `CNNP${date}${String(suffix).padStart(4, "0")}`;
}

function compareWinPalmeText(left, right) {
  return text(left).localeCompare(text(right), "fr", { sensitivity: "base", numeric: true });
}

function sortedSwimmers(swimmers = []) {
  return [...swimmers].sort((left, right) =>
    compareWinPalmeText(left.lastName, right.lastName)
    || compareWinPalmeText(left.firstName, right.firstName)
    || compareWinPalmeText(left.birthDate, right.birthDate)
    || compareWinPalmeText(swimmerWinPalmeId(left), swimmerWinPalmeId(right))
  );
}

function sortedIndividualEntries(entries = []) {
  return [...entries].sort((left, right) =>
    compareWinPalmeText(left.eventCode, right.eventCode)
    || compareWinPalmeText(left.entryTime || left.manualEntryTime, right.entryTime || right.manualEntryTime)
  );
}

function relayMemberIds(relay = {}) {
  const count=relay.relayLegs===6?6:4;
  const ids = (relay.members || []).slice(0, count).map(swimmerWinPalmeId);
  while (ids.length < count) ids.push("");
  return ids;
}

function swimmerWinPalmeId(swimmer = {}) {
  const source = text(swimmer.swimmerIndexId || swimmer.swimmerId || swimmer.licenseNumber);
  if (/^\d+$/.test(source)) return source;
  const suffix = parseInt(crypto.createHash("sha256").update(source).digest("hex").slice(0, 10), 16) % 1000000000;
  return String(suffix).padStart(9, "0");
}

// Only mappings evidenced by the supplied e-NAP open-water exports.
const OPEN_WATER_CODES = Object.freeze({
  "1000": "LD1000", "1000BI": "LD1000BI", "3000": "LD03KM",
  "3000BI": "LD03KMBI", "5000": "LD05KM", "150BIEL": "LD150BIE",
  "150SFEL": "LD150SFE", "4X1000SB MIXTE": "LD4X1KMMM"
});
function openWaterExportProgram(competition) {
  const events = competition.events || [];
  if (!events.length) throw new Error("Programme eau libre absent : export impossible.");
  const byCode = new Map();
  const definitions = events.map(event => {
    const rows = event.nativeCourses || [];
    const first = rows[0];
    const nativeCode = text(first?.course).toUpperCase();
    const code = OPEN_WATER_CODES[nativeCode];
    if (!code || rows.some(row => text(row.course).toUpperCase() !== nativeCode)
        || byCode.has(event.code) || [...byCode.values()].some(item => item.code === code)) {
      throw new Error(`Course eau libre sans correspondance WinPalme validee : ${event.label || event.code}.`);
    }
    const relay = nativeCode === "4X1000SB MIXTE";
    if ((event.type === "relay") !== relay || rows.some(row => Boolean(Number(row.relais)) !== relay)) {
      throw new Error(`Type de course eau libre incoherent : ${event.code}.`);
    }
    const elimination = nativeCode === "150BIEL" || nativeCode === "150SFEL";
    const distance = relay ? 4000 : elimination ? 150 : Number(nativeCode.replace("BI", ""));
    if (!relay && !elimination && !/^\d+$/.test(String(first.id_course || ""))) {
      throw new Error(`Reference native eau libre absente : ${event.code}.`);
    }
    const item = { code, fields: ["DIS", code, first.course, distance, "SF", relay ? 2 : 1,
      relay ? 4 : 1, relay || elimination ? "" : first.id_course, relay ? 1 : 0] };
    byCode.set(event.code, item);
    return item;
  });
  return { byCode, definitions };
}

function buildWinPalmeCompetitionTxt(competition = {}, entries = [], clubsById = new Map(), options = {}) {
  if(entries.some(entry=>entry.teamConsistencyIssues?.length))throw new Error('Un dossier par équipes doit être vérifié avant export.');
  const openWater = competition.competitionType === "openWater";
  const waterProgram = openWater ? openWaterExportProgram(competition) : null;
  const exportCode = code => {
    if (!openWater) return code;
    const item = waterProgram.byCode.get(code);
    if (!item) throw new Error(`Engagement eau libre hors programme : ${code}.`);
    return item.code;
  };
  const generatedAt = options.generatedAt ? new Date(options.generatedAt) : new Date();
  const lines = [
    `XXX;GENERER PAR LIVEPALMES le ${formatGeneratedAt(generatedAt)}`,
    "",
    line(["XXX", "RENCONTRE", competition.location || competition.name, formatDate(competition.date), openWater ? "Longue distance" : "Piscine"]),
    "",
    line(["WID", stableMeetingId(competition)])
  ];
  if (waterProgram) waterProgram.definitions.forEach(item => lines.push(item.fields.map(value => text(String(value))).join(";")));
  const warnings = [];
  const clubs = entries.map(entry => {
    const club = clubsById.get(text(entry.clubId)) || {};
    return { entry, club, clubCode: entry.clubCode || club.clubCode };
  }).sort((left, right) => compareWinPalmeText(left.clubCode, right.clubCode)
    || compareWinPalmeText(left.entry.clubId, right.entry.clubId));
  clubs.forEach(({ entry, club, clubCode }) => {
    const federalNumber = text(club.federalNumber || entry.federalNumber);
    if (!federalNumber) warnings.push(`Numero federal manquant pour ${entry.clubCode || entry.clubName || entry.clubId}.`);
    lines.push(
      "XXX;XXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXX",
      line(["CLU", clubCode, entry.clubName || club.clubName, federalNumber, regionCode(club), ""]),
      ""
    );
    sortedSwimmers(entry.swimmers || []).forEach((swimmer) => {
      sortedIndividualEntries(swimmer.individualEntries || []).forEach((individual) => {
        lines.push(line([
          "NAG",
          swimmer.lastName,
          swimmer.firstName,
          formatDate(swimmer.birthDate),
          swimmer.sex,
          clubCode,
          "",
          exportCode(individual.eventCode),
          openWater ? "000001" : formatTime(individual.entryTime || individual.manualEntryTime),
          categoryCode(swimmer.category, swimmer.sex),
          swimmerWinPalmeId(swimmer),
          ""
        ]));
      });
    });
    if (options.includeRegisteredOnly) {
      for (const swimmer of entry.swimmers || []) {
        if (!(swimmer.individualEntries || []).length) {
          lines.push(registeredSwimmerLine(swimmer, clubCode));
        }
      }
    }
    (entry.relays || []).forEach((relay) => {
      lines.push(line([
        "REL",
        clubCode,
        relayCategoryCode(relay.category, relay.genderMode),
        exportCode(relay.eventCode),
        openWater ? "595999" : formatTime(relay.entryTime || relay.manualEntryTime),
        ...relayMemberIds(relay)
      ]));
    });
    // E-NAP OFF has six fields, including its trailing empty field. Preserve
    // declared roles and native order, independently of NAG and CEQ records.
    (entry.officials || []).forEach((person) => {
      if (!text(person.lastName) || !text(person.firstName)) throw new Error("Identite d'un officiel incomplete : verification requise.");
      const field = value => String(value ?? "").trim().replace(/[;\r\n]+/g, " ");
      lines.push(["OFF", person.lastName, person.firstName, clubCode, formatOfficialDate(person), ""].map(field).join(";"));
    });
    const leader = entry.teamLeader || {};
    if (leader.mode === "person") {
      lines.push(line(["CEQ", leader.lastName, leader.firstName, clubCode, formatDate(leader.birthDate), ""]));
    }
    lines.push("XXX;XXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXx", "");
  });
  if (warnings.length) {
    const error = new Error(warnings.join(" "));
    error.code = "missing-club-federal-number";
    error.warnings = warnings;
    throw error;
  }
  return {
    buffer: Buffer.from(`${lines.join("\r\n")}\r\n`, "utf8"),
    generatedAt: generatedAt.toISOString(),
    meetingId: stableMeetingId(competition)
  };
}

module.exports = {
  buildWinPalmeCompetitionTxt,
  categoryCode,
  formatDate,
  formatTime,
  regionCode,
  relayCategoryCode,
  relayMemberIds,
  stableMeetingId,
  swimmerWinPalmeId
};
