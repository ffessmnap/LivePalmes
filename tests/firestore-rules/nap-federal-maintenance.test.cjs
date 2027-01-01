"use strict";
// This exercise uses only the demo project and two local emulators. It keeps
// the same client objects through deny-all and restoration of fixture rules.
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const crypto = require("node:crypto");
const { initializeTestEnvironment, assertFails, assertSucceeds } = require("@firebase/rules-unit-testing");
const { doc, setDoc, getDocFromServer } = require("firebase/firestore");
const { ref, uploadBytes, getBytes } = require("firebase/storage");

const projectId = "demo-livepalmes-nap-maintenance";
const local = (value) => {
  const match = /^(127\.0\.0\.1|localhost):(\d+)$/.exec(value || "");
  assert.ok(match, "Local emulator required");
  return { host: match[1], port: Number(match[2]) };
};
const firestore = local(process.env.FIRESTORE_EMULATOR_HOST);
const storage = local(process.env.FIREBASE_STORAGE_EMULATOR_HOST);
const folder = path.resolve(__dirname, "../fixtures/nap-federal-maintenance");
const denyFirestore = fs.readFileSync(path.join(folder, "firestore.rules"), "utf8");
const denyStorage = fs.readFileSync(path.join(folder, "storage.rules"), "utf8");
const allowFirestore = "rules_version = '2'; service cloud.firestore { match /databases/{database}/documents { match /probe/{id} { allow read, write: if request.auth.uid == 'fixture'; } } }";
const allowStorage = "rules_version = '2'; service firebase.storage { match /b/{bucket}/o { match /probe/{id} { allow read, write: if request.auth.uid == 'fixture'; } } }";

async function setup(fsrules, strules) {
  return initializeTestEnvironment({ projectId, firestore: { ...firestore, rules: fsrules },
    storage: { ...storage, rules: strules } });
}

async function main() {
  const environments = [];
  try {
    const original = await setup(allowFirestore, allowStorage);
    environments.push(original);
    const client = original.authenticatedContext("fixture");
    const document = doc(client.firestore(), "probe/existing");
    const file = ref(client.storage("gs://" + projectId + ".appspot.com"), "probe/existing");
    const initialData = { value: "before" };
    const initialBytes = new Uint8Array([11, 22, 33]);
    await assertSucceeds(setDoc(document, initialData));
    await assertSucceeds(uploadBytes(file, initialBytes));

    const blocked = await setup(denyFirestore, denyStorage);
    environments.push(blocked);
    // Same open, authenticated SDK instances; no reload, no new credentials.
    await assertFails(setDoc(document, { value: "blocked" }));
    await assertFails(getDocFromServer(document));
    await assertFails(uploadBytes(file, new Uint8Array([99])));
    await assertFails(getBytes(file));
    const anonymous = blocked.unauthenticatedContext();
    await assertFails(setDoc(doc(anonymous.firestore(), "probe/anonymous"), { value: "blocked" }));
    await assertFails(uploadBytes(ref(anonymous.storage("gs://" + projectId + ".appspot.com"), "probe/anonymous"), new Uint8Array([99])));

    const restored = await setup(allowFirestore, allowStorage);
    environments.push(restored);
    assert.deepEqual((await assertSucceeds(getDocFromServer(document))).data(), initialData);
    assert.deepEqual(Array.from(new Uint8Array(await assertSucceeds(getBytes(file)))), Array.from(initialBytes));
    await assertSucceeds(setDoc(document, { value: "reopened" }));
    await assertSucceeds(uploadBytes(file, new Uint8Array([44])));
    await restored.clearFirestore();
    await restored.clearStorage();
  } finally {
    for (const environment of environments.reverse()) await environment.cleanup();
  }
  const receipt = { schema: 1, projectId, productionTouched: false, firestoreWritesBlocked: true,
    storageWritesBlocked: true, sameOpenClient: true, verifiedRestoration: true,
    firestoreRulesSha256: crypto.createHash("sha256").update(denyFirestore).digest("hex"),
    storageRulesSha256: crypto.createHash("sha256").update(denyStorage).digest("hex") };
  fs.writeFileSync(path.join(process.env.RUNNER_TEMP || folder, "nap-federal-maintenance-fixture.json"), JSON.stringify(receipt, null, 2));
  console.log("Firestore and Storage: existing client blocked, unchanged data and restoration verified in demo emulators.");
}
main().catch((error) => { console.error(error); process.exitCode = 1; });
