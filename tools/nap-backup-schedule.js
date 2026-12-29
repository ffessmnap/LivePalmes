"use strict";

const paris = new Intl.DateTimeFormat("en-CA", {
  timeZone: "Europe/Paris", year: "numeric", month: "2-digit", day: "2-digit",
  hour: "2-digit", minute: "2-digit", second: "2-digit", hourCycle: "h23"
});
const NAP_CHANGE_DATE = "2027-01-05";
const NAP_MINUTE = 13;
const NAP_LATEST_START_MINUTE = 4 * 60 + 30;

function parts(date) {
  return Object.fromEntries(paris.formatToParts(date)
    .filter(part => part.type !== "literal").map(part => [part.type, Number(part.value)]));
}

function slot(now, source = "nap") {
  const p = parts(now), day = new Date(Date.UTC(p.year, p.month - 1, p.day));
  day.setUTCDate(day.getUTCDate() - (day.getUTCDay() + 5) % 7);
  const date = day.toISOString().slice(0, 10);
  const minute = source === "nap" && date >= NAP_CHANGE_DATE ? NAP_MINUTE : 0;
  const target = Date.UTC(day.getUTCFullYear(), day.getUTCMonth(), day.getUTCDate(), 2, minute);
  let guess = target;
  for (let i = 0; i < 3; i++) {
    const q = parts(new Date(guess));
    guess += target - Date.UTC(q.year, q.month - 1, q.day, q.hour, q.minute, q.second);
  }
  if (guess > now.getTime()) return slot(new Date(now.getTime() - 86400000), source);
  return { at: guess, date, time: minute ? "2 h " + minute : "2 h" };
}

function checkScheduledWindow(now, event) {
  if (event !== "schedule") return;
  const p = parts(now);
  const weekday = new Date(Date.UTC(p.year, p.month - 1, p.day)).getUTCDay();
  const minute = p.hour * 60 + p.minute;
  if (weekday !== 2 || minute < 2 * 60 + NAP_MINUTE || minute >= NAP_LATEST_START_MINUTE) {
    throw Object.assign(new Error("NAP_BACKUP_OUTSIDE_NIGHT_WINDOW"), { safeCode: "NAP_BACKUP_OUTSIDE_NIGHT_WINDOW" });
  }
}

module.exports = { slot, checkScheduledWindow, NAP_CHANGE_DATE, NAP_MINUTE, NAP_LATEST_START_MINUTE };
if (require.main === module) {
  try {
    checkScheduledWindow(new Date(), process.env.GITHUB_EVENT_NAME);
    console.log("Creneau de sauvegarde NAP autorise.");
  } catch (error) {
    console.error("Sauvegarde NAP arretee : " + error.safeCode + ". Aucun acces SQL ni verrou demande.");
    process.exitCode = 1;
  }
}
