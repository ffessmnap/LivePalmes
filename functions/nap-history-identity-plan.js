"use strict";

const { createHash } = require("node:crypto");
const { prepare } = require("./nap-history-import");

const kinds = new Set(["rename", "merge", "former-name", "attach-chronos"]);
const idPattern = /^[a-f0-9]{64}$/;
const maxSwimmerId = 2147483647;

function historicalId(value) {
  if (typeof value !== "string" || !idPattern.test(value)) throw new TypeError("Identifiant historique invalide.");
  return value;
}

function displayName(value) {
  const name = typeof value === "string" ? value.trim().replace(/\s+/gu, " ").normalize("NFC") : "";
  if ([...name].length < 2 || [...name].length > 190 || /\p{C}/u.test(name))
    throw new TypeError("Nom à afficher invalide.");
  return name;
}

function verifyYear(left, right) {
  if (left && right && left !== right) throw new RangeError("Les années de naissance diffèrent.");
}

function resultKey(row) {
  if (row.kind !== "Individuel" || !row.source || !row.page) return null;
  return JSON.stringify([row.source, row.page, row.year, row.circuit, row.discipline, row.event, row.category, row.sex]);
}

function resultDetails(row) {
  return JSON.stringify([row.rank, row.time, row.club, row.label]);
}

function changeAwards(lot, keep, remove) {
  const existing = new Map();
  for (const award of lot.awards) {
    const key = resultKey(award);
    if (!key || !award.people.includes(keep)) continue;
    if (!existing.has(key)) existing.set(key, []);
    existing.get(key).push(award);
  }
  const combined = [];
  const duplicates = [];
  let movedCount = 0;
  for (const award of lot.awards) {
    if (!award.people.includes(remove)) {
      combined.push(award);
      continue;
    }
    if (award.people.includes(keep))
      throw new RangeError("Les deux identités figurent dans la même composition. Vérifie le protocole.");
    const key = resultKey(award);
    const matches = key ? existing.get(key) : undefined;
    if (matches?.length) {
      if (matches.length > 1)
        throw new RangeError("Plusieurs résultats correspondent à la même course du protocole.");
      const [match] = matches;
      if (resultDetails(match) !== resultDetails(award))
        throw new RangeError("Deux résultats de la même course se contredisent. Vérifie le protocole.");
      duplicates.push({ keep: match.id, remove: award.id });
      continue;
    }
    const moved = { ...award, people: award.people.map(id => id === remove ? keep : id) };
    if (key) existing.set(key, [moved]);
    combined.push(moved);
    movedCount++;
  }
  return { awards: combined, duplicates, movedCount };
}

function changeSelections(selections, keep, remove) {
  const existing = new Map(selections.filter(row => row.person === keep).map(row => [row.edition, row]));
  const combined = selections.filter(row => row.person !== remove);
  let duplicates = 0;
  for (const row of selections) {
    if (row.person !== remove) continue;
    const match = existing.get(row.edition);
    if (!match) {
      combined.push({ ...row, person: keep });
      continue;
    }
    if (match.year !== row.year || match.label !== row.label)
      throw new RangeError("Deux sélections de la même édition se contredisent.");
    duplicates++;
  }
  return { selections: combined, duplicates };
}

function summary(lot, personId) {
  const medals = { FR: [0, 0, 0], EDF: [0, 0, 0] };
  for (const award of lot.awards) {
    if (award.people.includes(personId)) medals[award.circuit][award.rank - 1]++;
  }
  return { medals, selections: lot.selections.filter(row => row.person === personId).length };
}

function planHistoryIdentityChange(lot, request, nativeSwimmer = null, {version} = {}) {
  const before = prepare(lot);
  const activeVersion = version || before.id;
  if (!kinds.has(request?.kind)) throw new TypeError("Action sur le palmarès inconnue.");
  if (historicalId(request.version) !== activeVersion) throw new RangeError("Le palmarès a changé. Recharge les fiches.");

  const keepId = historicalId(request.keep);
  const keep = before.people.find(row => row.id === keepId);
  if (!keep) throw new RangeError("Fiche historique à conserver introuvable.");
  const merge = request.kind === "merge" || request.kind === "former-name";
  const removeId = merge ? historicalId(request.remove) : null;
  const remove = merge && before.people.find(row => row.id === removeId);
  if (merge && (!remove || keepId === removeId)) throw new RangeError("Choisis deux fiches historiques différentes.");
  const chosenYear = request.birthYear;
  const linkedNapId = keep.napId || remove?.napId;
  if (chosenYear !== undefined && (!remove || !keep.birthYear || !remove.birthYear ||
      keep.birthYear === remove.birthYear || ![keep.birthYear, remove.birthYear].includes(chosenYear)))
    throw new RangeError("Choisis l’une des deux années de naissance affichées.");
  if (remove) {
    if (chosenYear === undefined) verifyYear(keep.birthYear, remove.birthYear);
    if (keep.napId && remove.napId && keep.napId !== remove.napId)
      throw new RangeError("Deux fiches Chronos différentes sont déjà rattachées.");
    if (chosenYear !== undefined && linkedNapId) {
      if (nativeSwimmer?.id !== linkedNapId)
        throw new RangeError("La fiche Chronos rattachée doit être vérifiée.");
      if (nativeSwimmer.birthYear && nativeSwimmer.birthYear !== chosenYear)
        throw new RangeError("L’année choisie diffère de celle de la fiche Chronos rattachée.");
    }
  }

  const person = { ...keep, aliases: [...keep.aliases] };
  let aliases = [];
  if (request.kind === "rename") {
    person.name = displayName(request.name);
    if (person.name === keep.name) throw new RangeError("Cette modification est déjà appliquée.");
    aliases = [keep.name];
  } else if (remove) {
    person.napId ||= remove.napId;
    person.birthYear = chosenYear ?? keep.birthYear ?? remove.birthYear;
    aliases = [remove.name, ...remove.aliases];
  } else {
    const id = request.napId;
    if (!Number.isInteger(id) || id < 1 || id > maxSwimmerId || nativeSwimmer?.id !== id)
      throw new RangeError("Fiche Chronos vérifiée introuvable.");
    verifyYear(keep.birthYear, nativeSwimmer.birthYear);
    if ((keep.napId && keep.napId !== id) || before.people.some(row => row.id !== keepId && row.napId === id))
      throw new RangeError("Un autre rattachement Chronos doit être vérifié.");
    if (keep.napId === id && (keep.birthYear || !nativeSwimmer.birthYear))
      throw new RangeError("Ces chronos sont déjà rattachés.");
    person.napId = id;
    person.birthYear ||= nativeSwimmer.birthYear || null;
  }
  person.aliases = [...new Set([...person.aliases, ...aliases])].filter(name => name !== person.name).sort();
  const formerNames = [...(keep.formerNames || []), ...(remove?.formerNames || [])];
  if (request.kind === "former-name") formerNames.push(remove.name);
  if (formerNames.length) {
    person.formerNames = [...new Set(formerNames)].filter(name => name !== person.name).sort();
    if (!person.formerNames.length) delete person.formerNames;
  }
  const awards = remove ? changeAwards(before, keepId, removeId) : { awards: before.awards, duplicates: [] };
  const selections = remove ? changeSelections(before.selections, keepId, removeId) : { selections: before.selections, duplicates: 0 };
  const updated = {
    format: 1,
    people: before.people.filter(row => row.id !== removeId).map(row => row.id === keepId ? person : row),
    clubs: before.clubs,
    sources: before.sources,
    awards: awards.awards,
    selections: selections.selections
  };
  const after = prepare(updated);
  if (after.id === before.id) throw new RangeError("Cette modification est déjà appliquée.");
  const review = {
    kind: request.kind, before: activeVersion, after: after.id,
    keep: keepId, remove: removeId, name: person.name, birthYear: person.birthYear, napId: person.napId,
    formerName: request.kind === "former-name" ? remove.name : null,
    duplicateAwards: awards.duplicates, duplicateSelections: selections.duplicates, ...summary(after, keepId)
  };
  if (remove) review.movedAwards = awards.movedCount;
  if (chosenYear !== undefined) review.birthYearCorrection = {
    from: keep.birthYear === chosenYear ? remove.birthYear : keep.birthYear,
    to: chosenYear
  };
  return {
    ...review,
    token: fingerprintReview(review),
    lot: updated
  };
}

function fingerprintReview({after, ...facts}) {
  return createHash("sha256").update(JSON.stringify(facts)).digest("hex");
}

module.exports = { planHistoryIdentityChange };
