"use strict";

const fs = require("node:fs");
const path = require("node:path");
const {createHash} = require("node:crypto");
const {prepare} = require("../functions/nap-history-import");

const sha256 = value => createHash("sha256").update(value).digest("hex");
const databaseId = historical => sha256(JSON.stringify(["person", historical]));
const keyname = name => name.toLowerCase().normalize("NFD").replace(/[^a-z0-9]/g, "");

function historicalKey(person, year, club) {
  return [person.s, keyname(person.canonical || person.n), person.b || `${year}-${club}`].join("|");
}

function readJSON(folder, name) {
  return JSON.parse(fs.readFileSync(path.join(folder, name), "utf8"));
}

function validatePublic(value) {
  const birthKeys = new Set(["b", "birth", "birthdate", "birthyear", "dateofbirth", "dob", "naissance", "anneenaissance", "datedenaissance"]);
  const privateKeys = new Set(["identitykey", "swimmeridentitykey", "email", "phone", "licence", "licensenumber"]);
  function visit(item, field = "") {
    if (birthKeys.has(field) && item && item !== "?" && !(Array.isArray(item) ? item : [item]).every(year => /^(?:18|19|20)\d\d$/.test(String(year))))
      throw new Error("L’archive doit contenir uniquement des années de naissance.");
    if (typeof item === "string" && /file:\/\/|[a-z]:[/\\](?:Users|Documents)[/\\]/i.test(item))
      throw new Error("Un chemin local figure dans l’archive.");
    if (Array.isArray(item)) for (const row of item) visit(row);
    else if (item && typeof item === "object") for (const [key, fieldValue] of Object.entries(item)) {
      const normalized = key.toLowerCase().normalize("NFD").replace(/[^a-z]/g, "");
      if (privateKeys.has(normalized)) throw new Error("Un champ privé figure dans l’archive.");
      visit(fieldValue, normalized);
    }
  }
  visit(value);
}

function packageReference(folder) {
  const archive = readJSON(folder, "historique.json");
  const lot = prepare(readJSON(folder, "lot-nap.json"));
  const document = archive["international-document"];
  const match = /<script type="application\/json" id="archive">([\s\S]*?)<\/script>/.exec(document);
  const confirmations = /^const careerCategoryConfirmations = (\{[^\r\n]+\});$/m.exec(document);
  if (!match || !confirmations) throw new Error("Export Web de la frise incomplet.");
  const national = archive.data;
  const international = archive["international-data"];
  const internationalArchive = JSON.parse(match[1]);
  internationalArchive.careerCategoryConfirmations = JSON.parse(confirmations[1]);
  const keys = new Set([
    ...national.rows.map(row => historicalKey(row, row.y, row.cl)),
    ...national.teams.flatMap(team => team.members.map(member => historicalKey(member, team.y, team.cl))),
    ...Object.entries(international.people).map(([id, row]) => row.national || id)
  ]);
  const identities = [...keys].sort().map(historical => ({historical, database:databaseId(historical)}));
  const registered = new Map(lot.people.map(row => [row.id, row]));
  if (identities.length !== registered.size || identities.some(row => !registered.has(row.database)))
    throw new Error("Les identités de la vue ne correspondent pas au lot NAP.");
  const linked = new Map(identities.filter(row => registered.get(row.database).napId).map(row => [row.historical, row]));
  const links = fs.readdirSync(path.join(folder, "bilans")).filter(name => /^\d{1,10}\.json$/.test(name)).map(file => {
    const {athlete, selections} = readJSON(folder, path.join("bilans", file));
    const entry = linked.get(athlete);
    if (!entry || String(registered.get(entry.database).napId) !== file.slice(0, -5)) throw new Error("Rapprochement de la vue différent du lot NAP.");
    return {napId:file.slice(0, -5), historical:athlete, selections};
  });
  if (links.length !== linked.size) throw new Error("Rapprochements de la vue incomplets.");
  const view = {version:lot.id, data:national, "international-data":international, internationalArchive, identities, links};
  validatePublic(view);
  return view;
}

if (require.main === module) {
  try {
    const [folder, output] = process.argv.slice(2);
    if (!folder || !output || process.argv.length !== 4) throw new Error("Indiquez le dossier Web source et un fichier de sortie privé.");
    const parent = fs.realpathSync(path.dirname(path.resolve(output)));
    const root = fs.realpathSync(path.join(__dirname, ".."));
    const relative = path.relative(root, parent);
    if (relative !== ".." && !relative.startsWith(`..${path.sep}`) && !path.isAbsolute(relative))
      throw new Error("Placez le fichier de données hors du dépôt public.");
    const view = packageReference(folder);
    const content = JSON.stringify(view);
    fs.writeFileSync(output, content, {flag:"wx"});
    console.log(JSON.stringify({version:view.version, digest:sha256(content), identities:view.identities.length,
      editions:view.internationalArchive.editions.length}));
  } catch (error) {
    console.error(error.message);
    process.exitCode = 1;
  }
}

module.exports = {packageReference};
