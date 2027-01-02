"use strict";

const fs = require("node:fs");
const path = require("node:path");
const crypto = require("node:crypto");
const { execFileSync } = require("node:child_process");
const {
  checkedFiles, reservedPreviewPath, assertOrdinaryPreviewAbsent, MULTISPORT_PREVIEW_ROUTE,
} = require("./check-hosting-payload");
const { prepare, PROJECT, DIRECTORY } = require("./prepare-test-hosting-config");

const ROUTE = MULTISPORT_PREVIEW_ROUTE;
const DIST = "tools/multisport/apps/portal/dist";
const STAGE = path.join(DIRECTORY, "multisport-public");
const SHA = /^[a-f0-9]{64}$/;
const COMMIT = /^[a-f0-9]{40}$/;
const ASSET = /^assets\/[A-Za-z0-9_-][A-Za-z0-9._-]*-[A-Za-z0-9_-]{6,}\.(?:js|css|png|jpe?g|webp|svg|ico|avif|woff2?)$/;
const FIXTURES = /^assets\/demo-data\.generated-[A-Za-z0-9_-]{6,}\.json$/;
const DEMO_HEADERS = {
  "X-Robots-Tag": "noindex, nofollow",
  "Cache-Control": "no-store, max-age=0",
  "X-Content-Type-Options": "nosniff",
  "Content-Security-Policy": "default-src 'none'; script-src 'self'; style-src 'self'; img-src 'self' data:; font-src 'self'; connect-src 'self'; frame-ancestors 'none'; form-action 'none'; base-uri 'none'; object-src 'none'",
};

function requireThat(condition, message) {
  if (!condition) throw new Error(message);
}
function sha256(bytes) {
  return crypto.createHash("sha256").update(bytes).digest("hex");
}
function exactKeys(value, keys) {
  return value !== null && typeof value === "object" && !Array.isArray(value)
    && Object.keys(value).sort().join(",") === [...keys].sort().join(",");
}
function safeFileName(name) {
  return typeof name === "string" && name.length > 0 && !/[\\:\x00-\x1f]/.test(name)
    && !name.startsWith("/") && name.split("/").every(part => part && part !== "." && part !== "..");
}
function internalRepositoryPath(name) {
  return name.split("/")[0].toLowerCase() === ".github";
}
function projectAndCandidate(root, project, candidate) {
  requireThat(project === PROJECT, "Apercu Multisport reserve au seul projet livepalmes-test");
  requireThat(COMMIT.test(candidate), "Commit exact de l'apercu requis");
  root = fs.realpathSync(path.resolve(root));
  const head = execFileSync("git", ["rev-parse", "HEAD"], { cwd: root, encoding: "utf8" }).trim();
  requireThat(head === candidate, "Checkout different du candidat CI");
  const changed = execFileSync("git", ["diff", "--name-only", "HEAD", "--"], { cwd: root, encoding: "utf8" });
  requireThat(!changed.trim(), "Fichiers suivis modifies depuis le candidat CI");
  assertOrdinaryPreviewAbsent(root);
  return root;
}
function externalArtifact(root, directory) {
  const absolute = path.resolve(directory);
  requireThat(absolute.toLowerCase() !== root.toLowerCase() && !absolute.toLowerCase().startsWith(root.toLowerCase() + path.sep)
    && fs.realpathSync(path.dirname(absolute)) === path.dirname(absolute),
    "Artefact de demonstration a conserver hors de la racine du depot");
  return absolute;
}
function regularBytes(directory, name) {
  requireThat(safeFileName(name), "Chemin de fichier invalide");
  const file = path.resolve(directory, name);
  requireThat(file.startsWith(directory + path.sep) && fs.lstatSync(file).isFile()
    && fs.realpathSync(file) === file, "Fichier ou chemin redirige : " + name);
  return fs.readFileSync(file);
}
function fileRecord(directory, name) {
  const bytes = regularBytes(directory, name);
  return { name, bytes: bytes.length, sha256: sha256(bytes) };
}
function copyRecord(source, destination, entry) {
  const bytes = regularBytes(source, entry.name);
  requireThat(bytes.length === entry.bytes && sha256(bytes) === entry.sha256,
    "Empreinte fichier differente : " + entry.name);
  const target = path.join(destination, entry.name);
  fs.mkdirSync(path.dirname(target), { recursive: true });
  fs.writeFileSync(target, bytes, { flag: "wx" });
}
function regularFiles(directory, relative = "") {
  const full = path.join(directory, relative);
  requireThat(fs.realpathSync(full) === full && fs.lstatSync(full).isDirectory(), "Dossier redirige");
  const names = fs.readdirSync(full).sort();
  requireThat(names.length > 0, "Dossier vide inattendu dans le paquet");
  const files = [];
  for (const name of names) {
    const child = relative ? relative + "/" + name : name;
    requireThat(safeFileName(child), "Chemin de fichier invalide");
    const stat = fs.lstatSync(path.join(directory, child));
    requireThat(!stat.isSymbolicLink(), "Lien interdit dans le paquet : " + child);
    if (stat.isDirectory()) files.push(...regularFiles(directory, child));
    else {
      requireThat(stat.isFile(), "Fichier non regulier : " + child);
      files.push(child);
    }
  }
  return files.sort();
}
function validateEntries(entries, demo = false) {
  requireThat(Array.isArray(entries) && entries.length > 0, "Inventaire vide");
  const names = entries.map(entry => {
    requireThat(exactKeys(entry, ["name", "bytes", "sha256"]) && safeFileName(entry.name)
      && Number.isSafeInteger(entry.bytes) && entry.bytes >= 0 && SHA.test(entry.sha256),
    "Entree de manifeste invalide");
    if (demo) {
      requireThat(entry.bytes > 0 && (entry.name === "index.html" || ASSET.test(entry.name) || FIXTURES.test(entry.name)),
        "Fichier de demonstration hors format Vite");
    } else {
      requireThat(!reservedPreviewPath(entry.name) && !internalRepositoryPath(entry.name),
        "Fichier interne ou collision avec la route de demonstration");
    }
    return entry.name;
  });
  requireThat(new Set(names.map(name => name.toLowerCase())).size === names.length
    && names.join("\n") === [...names].sort().join("\n"), "Chemins doubles ou non tries");
  if (demo) {
    requireThat(names.includes("index.html") && names.some(name => name.endsWith(".js")),
      "Paquet Vite incomplet");
    requireThat(names.filter(name => FIXTURES.test(name)).length <= 1, "Plusieurs fichiers de fixtures");
  }
  return names;
}
function validateFixtures(demoRoot, entries) {
  const fixture = entries.find(entry => FIXTURES.test(entry.name));
  if (!fixture) return;
  const snapshot = JSON.parse(regularBytes(demoRoot, fixture.name));
  requireThat(exactKeys(snapshot, ["clubs", "blockedClubId", "pspOnlyClubId"])
    && Array.isArray(snapshot.clubs) && snapshot.clubs.length > 0, "Structure de fixtures R03 inattendue");
  const ids = new Set();
  for (const club of snapshot.clubs) {
    requireThat(exactKeys(club, ["schema", "clubId", "version", "identity", "contacts", "visibility", "structureStatus",
      "affiliationStatus", "registrations", "sourceReferences", "disciplines"])
      && club.schema === "club/v1" && typeof club.clubId === "string" && /^\d+$/.test(club.clubId)
      && BigInt(club.clubId) > BigInt(Number.MAX_SAFE_INTEGER) && !ids.has(club.clubId)
      && exactKeys(club.identity, ["officialName", "shortName", "countryCode", "territoryId", "city", "logoRef"])
      && /^Club (?:simulé|fictif)(?: |$)/u.test(club.identity.officialName) && club.identity.city === "Ville fictive"
      && club.identity.logoRef === null
      && exactKeys(club.contacts, ["streetAddress", "postalCode", "generalEmail", "phone", "website"])
      && club.contacts.streetAddress === null && club.contacts.website === null
      && [null, "01230"].includes(club.contacts.postalCode)
      && [null, "club@example.invalid"].includes(club.contacts.generalEmail)
      && [null, "0000000000"].includes(club.contacts.phone)
      && Array.isArray(club.registrations) && club.registrations.length > 0
      && club.registrations.every(registration => registration.sourceSystem === "R03-fixtures" && registration.evidenceRef === null),
    "Identite ou contact hors fixtures R03");
    ids.add(club.clubId);
  }
  requireThat(ids.has(snapshot.blockedClubId) && ids.has(snapshot.pspOnlyClubId), "Scenarios R03 absents");
}
function validateIndex(demoRoot, entries) {
  const index = regularBytes(demoRoot, "index.html").toString("utf8");
  const names = new Set(entries.map(entry => entry.name));
  const attributes = [...index.matchAll(/\b(?:src|href)\s*=\s*(["'])(.*?)\1/gi)];
  requireThat(attributes.length > 0 && attributes.length === [...index.matchAll(/\b(?:src|href)\s*=/gi)].length
    && !/<base\b/i.test(index), "References HTML de demonstration inattendues");
  for (const attr of attributes) {
    const ref = attr[2].replace(/^\.\//, "");
    requireThat(ASSET.test(ref) && names.has(ref), "Reference HTML en dehors du paquet statique : " + attr[2]);
  }
  const scripts = [...index.matchAll(/<script\b([^>]*)>([\s\S]*?)<\/script\s*>/gi)];
  requireThat(scripts.length > 0 && scripts.every(script =>
    /\btype\s*=\s*["']module["']/i.test(script[1])
    && /\bsrc\s*=/i.test(script[1]) && !script[2].trim()), "Scripts HTML non conformes au build Vite");
}
function pack(root, project, candidate, directory, tooling = root) {
  root = projectAndCandidate(root, project, candidate);
  directory = externalArtifact(root, directory);
  requireThat(!fs.existsSync(directory), "Artefact de demonstration deja present");
  const source = path.join(root, DIST);
  const demo = regularFiles(source).map(name => fileRecord(source, name));
  validateEntries(demo, true);
  validateIndex(source, demo);
  validateFixtures(source, demo);
  // The Firebase ignore glob **/.* lists descendants of .github on the current CLI.
  // The isolated demonstration has no reason to carry repository-internal tooling.
  const nap = checkedFiles(root, tooling).filter(name => !internalRepositoryPath(name)).map(name => fileRecord(root, name));
  validateEntries(nap);
  const configRaw = regularBytes(root, "firebase.json");
  const config = JSON.parse(configRaw);
  requireThat(config.hosting && !Array.isArray(config.hosting) && config.hosting.target === "app"
    && config.hosting.public === "." && config.hosting.ignore.includes("tmp/**")
    && config.hosting.ignore.includes("tools/**"), "Configuration Hosting ordinaire inattendue");
  fs.mkdirSync(directory);
  const output = path.join(directory, ROUTE);
  fs.mkdirSync(output);
  for (const entry of demo) copyRecord(source, output, entry);
  const manifest = { schema: 1, project, route: "/" + ROUTE + "/", candidate,
    configurationSha256: sha256(configRaw), nap, demo };
  const manifestBytes = Buffer.from(JSON.stringify(manifest, null, 2) + "\n");
  fs.writeFileSync(path.join(directory, "manifest.json"), manifestBytes, { flag: "wx" });
  // Verify that the real Firebase ignore rules include the whole generated route.
  const { listFiles } = require(path.resolve(tooling, "tests/firestore-rules/node_modules/firebase-tools/lib/listFiles"));
  const included = listFiles(directory, config.hosting.ignore).filter(reservedPreviewPath).sort();
  const expected = demo.map(entry => ROUTE + "/" + entry.name).sort();
  requireThat(included.join("\n") === expected.join("\n"), "Route de demonstration masquee par les exclusions Hosting");
  return { project, candidate, manifestSha256: sha256(manifestBytes), napFiles: nap.length, demoFiles: demo.length };
}
function loadManifest(root, project, candidate, directory, expectedManifestSha) {
  directory = externalArtifact(root, directory);
  requireThat(fs.realpathSync(directory) === directory && SHA.test(expectedManifestSha), "Artefact ou empreinte CI invalide");
  const raw = regularBytes(directory, "manifest.json");
  requireThat(sha256(raw) === expectedManifestSha, "Empreinte manifeste CI differente");
  const manifest = JSON.parse(raw);
  requireThat(exactKeys(manifest, ["schema", "project", "route", "candidate", "configurationSha256", "nap", "demo"])
    && manifest.schema === 1 && manifest.project === project && manifest.route === "/" + ROUTE + "/"
    && manifest.candidate === candidate && SHA.test(manifest.configurationSha256),
  "Manifeste hors candidat, projet ou route");
  requireThat(manifest.configurationSha256 === sha256(regularBytes(root, "firebase.json")), "Configuration Hosting modifiee");
  validateEntries(manifest.nap);
  validateEntries(manifest.demo, true);
  const files = ["manifest.json", ...manifest.demo.map(entry => ROUTE + "/" + entry.name)].sort();
  requireThat(regularFiles(directory).join("\n") === files.join("\n"), "Contenu artefact different du manifeste");
  const demoRoot = path.join(directory, ROUTE);
  for (const entry of manifest.demo) {
    const record = fileRecord(demoRoot, entry.name);
    requireThat(record.bytes === entry.bytes && record.sha256 === entry.sha256, "Empreinte demo differente : " + entry.name);
  }
  validateIndex(demoRoot, manifest.demo);
  validateFixtures(demoRoot, manifest.demo);
  return manifest;
}
function stage(root, project, candidate, directory, expectedManifestSha) {
  root = projectAndCandidate(root, project, candidate);
  directory = externalArtifact(root, directory);
  const manifest = loadManifest(root, project, candidate, directory, expectedManifestSha);
  const tracked = new Set(execFileSync("git", ["ls-files", "-z"], {
    cwd: root, encoding: "utf8", maxBuffer: 16 * 1024 * 1024,
  }).split("\0").filter(Boolean));
  requireThat(manifest.nap.every(entry => tracked.has(entry.name)), "Manifest NAP contient un fichier non suivi");
  const temp = path.join(root, "tmp");
  const configDirectory = path.join(root, DIRECTORY);
  for (const folder of [temp, configDirectory]) {
    if (fs.existsSync(folder)) {
      requireThat(fs.realpathSync(folder) === folder && fs.lstatSync(folder).isDirectory(), "Dossier Hosting temporaire redirige");
    } else fs.mkdirSync(folder);
  }
  const publicRoot = path.join(root, STAGE);
  requireThat(!fs.existsSync(publicRoot), "Racine de demonstration deja presente");
  fs.mkdirSync(publicRoot);
  for (const entry of manifest.nap) copyRecord(root, publicRoot, entry);
  const demoRoot = path.join(publicRoot, ROUTE);
  fs.mkdirSync(demoRoot);
  for (const entry of manifest.demo) copyRecord(path.join(directory, ROUTE), demoRoot, entry);
  const expected = [...manifest.nap.map(entry => entry.name), ...manifest.demo.map(entry => ROUTE + "/" + entry.name)].sort();
  requireThat(regularFiles(publicRoot).join("\n") === expected.join("\n"), "Paquet Hosting different du manifeste");

  const ordinary = prepare(root, project);
  const configPath = path.join(root, ordinary.configuration);
  const generated = JSON.parse(fs.readFileSync(configPath, "utf8"));
  generated.hosting.public = publicRoot;
  for (const source of ["/" + ROUTE, "/" + ROUTE + "/**"]) {
    generated.hosting.headers.push({ source, headers: Object.entries(DEMO_HEADERS).map(([key, value]) => ({ key, value })) });
  }
  fs.writeFileSync(configPath, JSON.stringify(generated, null, 2) + "\n");
  requireThat(manifest.configurationSha256 === sha256(regularBytes(root, "firebase.json")),
    "Configuration source modifiee");
  return { project, candidate, configuration: ordinary.configuration, route: manifest.route,
    manifestSha256: expectedManifestSha, napFiles: manifest.nap.length, demoFiles: manifest.demo.length };
}
function artifactName(candidate, attempt) {
  requireThat(COMMIT.test(candidate) && /^[1-9][0-9]*$/.test(String(attempt)), "Identite de build CI invalide");
  return "multisport-preview-" + candidate + "-" + attempt;
}
function verifyArtifactMetadata(metadata, { id, digest, candidate, attempt, run }) {
  const expectedName = artifactName(candidate, attempt);
  requireThat(/^[1-9][0-9]*$/.test(String(id)) && /^[1-9][0-9]*$/.test(String(run))
    && SHA.test(String(digest).replace(/^sha256:/, "")), "Metadonnees d'artefact CI invalides");
  requireThat(String(metadata.id) === String(id) && metadata.name === expectedName
    && metadata.expired === false && String(metadata.workflow_run?.id) === String(run)
    && metadata.digest === "sha256:" + String(digest).replace(/^sha256:/, ""),
  "Artefact hors run, candidat ou empreinte");
  return expectedName;
}

module.exports = { pack, stage, verifyArtifactMetadata, artifactName, validateFixtures, ROUTE, DIST, STAGE, DEMO_HEADERS,
  projectAndCandidate, externalArtifact, regularBytes, fileRecord, copyRecord, regularFiles, validateEntries,
  validateIndex, internalRepositoryPath, exactKeys, sha256, ASSET, SHA, COMMIT };

if (require.main === module) {
  try {
    const [mode, project, candidate, directory, expected] = process.argv.slice(2);
    const root = path.resolve(__dirname, "..");
    let result;
    if (mode === "pack" && process.argv.length === 6) result = pack(root, project, candidate, directory);
    else if (mode === "stage" && process.argv.length === 7) result = stage(root, project, candidate, directory, expected);
    else if (mode === "verify-artifact" && process.argv.length === 2 + 1) {
      const repository = process.env.GITHUB_REPOSITORY;
      const id = process.env.MULTISPORT_ARTIFACT_ID;
      requireThat(repository === "ffessmnap/LivePalmes" && /^[1-9][0-9]*$/.test(id || ""), "Artefact hors depot");
      const metadata = JSON.parse(execFileSync("gh", ["api", "repos/" + repository + "/actions/artifacts/" + id], { encoding: "utf8" }));
      result = { name: verifyArtifactMetadata(metadata, { id, digest: process.env.MULTISPORT_ARTIFACT_DIGEST,
        candidate: process.env.GITHUB_SHA, attempt: process.env.GITHUB_RUN_ATTEMPT, run: process.env.GITHUB_RUN_ID }) };
    } else throw new Error("Usage: pack|stage project candidate artifact [manifest-sha256]; verify-artifact");
    console.log(JSON.stringify(result));
  } catch (error) {
    console.error(error.message);
    process.exitCode = 1;
  }
}
