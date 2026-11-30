'use strict';

const { importSeasonYear } = require('./backend/server-import-service/import-season-year')
  .createImportService_importSeasonYear();

function mastersRelayCategory(members, date) {
  const season = importSeasonYear(date);
  if (!season) throw new TypeError('Vérifiez la date de la compétition.');
  if (members.length !== 4) throw new TypeError('Indiquez les quatre relayeurs dans leur ordre de passage.');
  let total = 0;
  for (const member of members) {
    const year = Number(member?.birthDate?.slice(0, 4));
    if (!Number.isInteger(year) || year < 1900) throw new TypeError('Vérifiez les dates de naissance des quatre titulaires.');
    const age = season - year;
    if (age < 30) throw new TypeError('Les Clubs Masters sont réservés aux nageurs de 30 ans et plus.');
    total += age;
  }
  const threshold = [260, 220, 180, 140].find(minimum => total >= minimum);
  if (!threshold) throw new TypeError(`Aucune catégorie de relais Masters définie pour ${total} ans cumulés.`);
  return String(threshold);
}

function manualRelayCategory(entry, relay, competition) {
  const members = relay.members || [];
  const team = entry.teamEntries?.teams?.find(team => team.relays.some(link =>
    relay.relayId && String(link.nativeRelayId) === String(relay.relayId)));
  try {
    if (!team || entry.teamConsistencyIssues?.length) throw new TypeError('Vérifiez le rattachement du relais à son équipe.');
    const roster = new Set(team.members.filter(Boolean).map(String));
    const ids = members.map(person => String(person.swimmerIndexId));
    if (ids.length !== 4 || new Set(ids).size !== 4 || roster.size !== 4 || ids.some(id => !roster.has(id))) {
      throw new TypeError('Indiquez les quatre titulaires dans leur ordre de passage.');
    }
    if (members.some((person, i) => person.sex !== ['M', 'F', 'M', 'F'][i])) {
      throw new TypeError('Vérifiez l’ordre BI homme, BI femme, SF homme, SF femme.');
    }
    return mastersRelayCategory(members, competition.date);
  } catch (error) {
    throw new TypeError(`${entry.clubCode || entry.clubName || entry.clubId} · équipe ${team?.letter || '?'} · ${relay.eventCode} — ${error.message}`);
  }
}

module.exports = { mastersRelayCategory, manualRelayCategory };
