"use strict";

const {createHash} = require("node:crypto");

const hash = (...parts) => createHash("sha256").update(JSON.stringify(parts)).digest("hex");
const normalizedName = name => String(name || "").normalize("NFD").toLowerCase().replace(/\p{M}/gu, "");
const nameKey = name => normalizedName(name).replaceAll("œ","oe").replaceAll("æ","ae").split(/[^a-z0-9]+/).filter(Boolean).sort().join(" ");

function nationalKey(row) {
  return [row.s, normalizedName(row.canonical || row.n).replace(/[^a-z0-9]/g, ""), row.b || `${row.y}-${row.cl}`].join("|");
}

function buildHistoryIdentityProjection(archive, lot, review) {
  if (archive?.version !== review.before) throw new RangeError("La présentation a changé depuis l’aperçu.");
  const keys = new Map(archive.identities.map(row=>[row.database,row.historical]));
  const keep = keys.get(review.keep);
  const remove = review.remove ? keys.get(review.remove) : null;
  if (!keep || (review.remove && !remove)) throw new RangeError("Une fiche est absente de la présentation du palmarès.");

  const edits = archive.identityEdits || {};
  const profiles = new Map((edits.profiles || []).map(row=>[row.historical,row]));
  const redirects = new Map((edits.redirects || []).map(row=>[row.from,row]));
  const canonical = key => redirects.get(key)?.to || key;
  if (canonical(keep) !== keep || (remove && canonical(remove) !== remove))
    throw new RangeError("Une fiche est déjà redirigée. Recharge les fiches.");
  const person = lot.people.find(row=>row.id === review.keep);
  profiles.set(keep,{historical:keep,name:person.name,birthYear:person.birthYear});
  if (remove) {
    profiles.delete(remove);
    for (const [key, row] of redirects) {
      if (row.to === remove)
        redirects.set(key,{...row,to:keep,formerName:row.formerName || review.formerName});
    }
    redirects.set(remove,{from:remove,to:keep,formerName:review.formerName});
  }
  const removedAwards = new Set(review.duplicateAwards.map(row=>row.remove));
  const baseId = new Map(archive.identities.map(row=>[row.historical,row.database]));
  const rows = removedAwards.size ? archive.data.rows.filter(row=>{
    const personId = baseId.get(nationalKey(row));
    const awardId = hash("award","FR",row.id,row.y,row.d,row.f,row.e,row.division || row.c,row.s,personId);
    return !removedAwards.delete(awardId);
  }) : archive.data.rows;
  if (removedAwards.size) throw new RangeError("Un résultat identique est introuvable dans la présentation.");

  const links = archive.links.filter(link=>canonical(link.historical) !== keep);
  if (person.napId) links.push({napId:String(person.napId),historical:keep,selections:review.selections});

  const condensedProfiles = new Map();
  for (const [id, row] of Object.entries(archive["international-data"].people)) {
    const raw = row.national || id;
    const key = canonical(raw);
    const profile = profiles.get(key);
    const record = profile ? {key,name:profile.name} : {key,name:row.name};
    const original = nameKey(row.name);
    const prior = condensedProfiles.get(original);
    if (prior && prior.key !== key) {
      if (profile || profiles.has(prior.key)) throw new RangeError("Deux nageurs portent le même nom dans la frise. Vérifie leurs identités.");
      continue;
    }
    condensedProfiles.set(original,record);
  }
  const timelineIdentities = [...condensedProfiles].filter(([,row])=>profiles.has(row.key))
    .map(([original,row])=>({original,historical:row.key,name:row.name}));
  return {
    ...archive, version:review.after, data:{...archive.data,rows}, links,
    identityEdits:{profiles:[...profiles.values()],redirects:[...redirects.values()]},
    internationalArchive:{...archive.internationalArchive,historyIdentityProfiles:timelineIdentities}
  };
}

module.exports = {buildHistoryIdentityProjection};
