const assert = require("node:assert/strict");
const { napPoolOptions, performanceRequest, readSwimmerPerformances } = require("../functions/nap-mysql");

async function main() {
  assert.throws(() => napPoolOptions(""));
  const options = napPoolOptions("dummy");
  assert.equal(options.host, "57.128.101.89");
  assert.equal(options.port, 3372);
  assert.deepEqual(options.ssl, { rejectUnauthorized: false });
  assert.equal(options.password, "dummy");
  assert.equal(options.multipleStatements, false);
  const { runtimeNapPoolOptions, traditionalExplainQuery, napApplicationCryptoKey, FEDERAL_PRODUCTION_PREFIX } = require("../functions/nap-connection");
  assert.equal(traditionalExplainQuery("EXPLAIN SELECT 1"), "EXPLAIN FORMAT=TRADITIONAL SELECT 1");
  const explain = { sql: "EXPLAIN UPDATE clubs SET actif_club=? WHERE num_club=?", timeout: 10000 };
  assert.deepEqual(traditionalExplainQuery(explain), { ...explain, sql: "EXPLAIN FORMAT=TRADITIONAL UPDATE clubs SET actif_club=? WHERE num_club=?" });
  assert.match(explain.sql, /^EXPLAIN UPDATE/);
  for (const untouched of ["SELECT 1", "EXPLAIN FORMAT=JSON SELECT 1", "EXPLAIN ANALYZE SELECT 1", "SELECT 'EXPLAIN SELECT 1'"]) {
    assert.equal(traditionalExplainQuery(untouched), untouched);
  }
  const test = { GCLOUD_PROJECT: "livepalmes-test" };
  const production = { GCLOUD_PROJECT: "livepalmes" };
  const recipe = { scope: "livepalmes-test", host: "recipe.example.invalid", port: 3306,
    database: "multisport_recette", user: "recipe_rw", password: "synthetic-password", productionDatabase: "multisport_prod" };
  assert.deepEqual(runtimeNapPoolOptions("dummy", production), options);
  assert.throws(() => runtimeNapPoolOptions("legacy-secret", test), /recette requise/);
  assert.throws(() => runtimeNapPoolOptions(JSON.stringify({ ...recipe, database: recipe.productionDatabase }), test), /production/);
  assert.throws(() => runtimeNapPoolOptions(JSON.stringify({ ...recipe, database: options.database }), test), /production/);
  assert.throws(() => runtimeNapPoolOptions(JSON.stringify({ ...recipe, user: options.user }), test), /production/);
  assert.throws(() => runtimeNapPoolOptions(JSON.stringify({ ...recipe, scope: "livepalmes" }), test), /incomplete/);
  const testOptions = runtimeNapPoolOptions(JSON.stringify(recipe), test);
  assert.equal(testOptions.host, recipe.host);
  assert.equal(testOptions.port, recipe.port);
  assert.equal(testOptions.database, recipe.database);
  assert.equal(testOptions.user, recipe.user);
  assert.equal(testOptions.password, recipe.password);
  assert.equal(testOptions.multipleStatements, false);
  assert.deepEqual(testOptions.ssl, options.ssl);
  const federal = {scope:"livepalmes",host:"federal.example.invalid",port:3306,database:"multisport_prod",recipeDatabase:"multisport_recette",user:"prod_rw",password:"new-synthetic-password",legacyCryptoKey:"dummy"};
  const prodEnvelope = FEDERAL_PRODUCTION_PREFIX + JSON.stringify(federal);
  const prodOptions = runtimeNapPoolOptions(prodEnvelope, production);
  assert.equal(prodOptions.database, federal.database);assert.equal(prodOptions.host,federal.host);assert.equal(prodOptions.password,federal.password);
  assert.equal(napApplicationCryptoKey(prodEnvelope,production),"dummy");
  assert.throws(()=>runtimeNapPoolOptions(prodEnvelope,test),/recette requise/);
  assert.throws(()=>runtimeNapPoolOptions(JSON.stringify(recipe),production),/recette interdite/);
  assert.throws(()=>runtimeNapPoolOptions(FEDERAL_PRODUCTION_PREFIX+JSON.stringify({...federal,database:federal.recipeDatabase}),production),/non distincte/);
  assert.throws(()=>runtimeNapPoolOptions(FEDERAL_PRODUCTION_PREFIX+JSON.stringify({...federal,database:options.database}),production),/non distincte/);
  assert.throws(()=>runtimeNapPoolOptions(FEDERAL_PRODUCTION_PREFIX+JSON.stringify({...federal,legacyCryptoKey:""}),production),/incomplete/);
  assert.throws(()=>napApplicationCryptoKey(prodEnvelope,test),/interdite/);
  const projection={swimmer:{identityKey:"identity:fixture",birthDate:"2000-01-01"}};
  const {publicSportingPayload}=require("../functions/nap-public-privacy");
  const {seal,open}=require("../functions/nap-open-water-reference-backup");
  assert.deepEqual(publicSportingPayload(projection,prodEnvelope),publicSportingPayload(projection,"dummy"));
  const payload=Buffer.from("fixture");assert.deepEqual(open(seal(payload,prodEnvelope),"dummy"),payload);assert.deepEqual(open(seal(payload,"dummy"),prodEnvelope),payload);
  for (const input of [{}, { swimmerId: "1 OR 1=1" }, { swimmerId: -1 }, { swimmerId: 1, afterId: -1 }, { swimmerId: 1, afterId: "0" }]) {
    assert.throws(() => performanceRequest(input));
  }
  let calls = 0;
  const pool = { execute: async (query, values) => {
    calls++;
    assert.match(query.sql, /AND nageur = \? AND id > \? ORDER BY id LIMIT 51$/);
    assert.match(query.sql, /lpv\.performance_id=perfs\.id AND lpv\.hidden=1/);
    assert.match(query.sql, /FORCE INDEX \(PRIMARY\)/);
    assert.doesNotMatch(query.sql, /INSERT|UPDATE|DELETE/);
    assert.deepEqual(values, [12, 100]);
    return [Array.from({ length: 51 }, (_, i) => ({ id: 101 + i, tps: "001234" }))];
  } };
  const result = await readSwimmerPerformances(pool, { swimmerId: 12, afterId: 100 });
  assert.equal(calls, 1);
  assert.equal(result.items.length, 50);
  assert.equal(result.nextAfterId, 150);
  assert.equal(result.hasMore, true);
  assert.equal(result.items[0].tps, "001234");
  const empty = await readSwimmerPerformances({ execute: async () => [[]] }, { swimmerId: 12 });
  assert.equal(empty.nextAfterId, null);
  assert.equal(empty.hasMore, false);
  const firstPage = await readSwimmerPerformances({ execute: async (query, values) => {
    assert.deepEqual(values, [12, -1]);
    return [[{ id: 0, tps: "004686" }]];
  } }, { swimmerId: 12, afterId: null });
  assert.equal(firstPage.items[0].id, 0, "La performance NAP d'identifiant zero doit etre conservee.");
  await readSwimmerPerformances({ execute: async (query, values) => {
    assert.deepEqual(values, [12, 0]);
    return [[]];
  } }, { swimmerId: 12, afterId: 0 });
  console.log("NAP : validation, chiffrement obligatoire, lecture bornee et pagination verifies sans connexion reseau.");
}
main().catch((error) => { console.error(error); process.exitCode = 1; });
