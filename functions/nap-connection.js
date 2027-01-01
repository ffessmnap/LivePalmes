// Existing singleton, values or query bodies; no business change.
const mysql = require("mysql2/promise");
const FEDERAL_PRODUCTION_PREFIX = "LIVEPALMES_NAP_PRODUCTION_V1:";

function napPoolOptions(password) {
  if (!password) {
    throw new Error("Configuration NAP incomplete : mot de passe requis.");
  }
  return {
    // Cible MySQL confirmee par le prestataire ; independante de la redirection web NAP.
    host: "57.128.101.89", port: 3372, user: "nage-palmes", database: "nage-palmes",
    // TLS obligatoire ; verification du certificat desactivee selon le choix valide.
    password, ssl: { rejectUnauthorized: false },
    connectionLimit: 2, waitForConnections: true, queueLimit: 8,
    connectTimeout: 10000, dateStrings: true, supportBigNumbers: true,
    bigNumberStrings: true, multipleStatements: false, enableKeepAlive: true
  };
}

function federalProductionConfig(secret) {
  let configuration;
  try { configuration = JSON.parse(secret.slice(FEDERAL_PRODUCTION_PREFIX.length)); }
  catch { throw new Error("Configuration NAP production federale invalide."); }
  if (!configuration || configuration.scope !== "livepalmes" ||
      !["host", "database", "recipeDatabase", "user", "password", "legacyCryptoKey"].every(key => typeof configuration[key] === "string" && configuration[key].trim()) ||
      !Number.isInteger(configuration.port) || configuration.port < 1 || configuration.port > 65535) {
    throw new Error("Configuration NAP production federale incomplete.");
  }
  const legacy = napPoolOptions(configuration.password);
  const database = configuration.database.trim(), user = configuration.user.trim();
  if ([legacy.database, configuration.recipeDatabase.trim()].some(name => name.toLowerCase() === database.toLowerCase()) || user.toLowerCase() === legacy.user.toLowerCase()) {
    throw new Error("Cible NAP production federale non distincte de la recette ou de l'ancienne base.");
  }
  return configuration;
}

// The historical SQL credential is also the key for public identity tokens
// and encrypted reference backups. Keep this key stable at an explicit switch.
function napApplicationCryptoKey(secret, env = process.env) {
  if (typeof secret !== "string" || !secret.startsWith(FEDERAL_PRODUCTION_PREFIX)) return secret;
  if (require("./livepalmes-environment").runtimeProjectId(env) !== "livepalmes") throw new Error("Cle NAP production interdite sur TEST.");
  return federalProductionConfig(secret).legacyCryptoKey;
}

// The administrative backup and maintenance tools intentionally retain
// napPoolOptions for their individually verified legacy NAP target. Only
// application pools use the project-specific selection below.
function runtimeNapPoolOptions(secret, env = process.env) {
  const { livePalmesEnvironment } = require("./livepalmes-environment");
  const { projectId } = livePalmesEnvironment(env);
  if (projectId === "livepalmes") {
    if (typeof secret === "string" && secret.startsWith(FEDERAL_PRODUCTION_PREFIX)) {
      const config = federalProductionConfig(secret);
      return { ...napPoolOptions(config.password), host: config.host.trim(), port: config.port, database: config.database.trim(), user: config.user.trim() };
    }
    // The TEST JSON envelope must never be treated as a legacy PROD password.
    if (typeof secret === "string" && secret.trimStart().startsWith("{")) {
      let scope;
      try { scope = JSON.parse(secret).scope; } catch { /* legacy credential */ }
      if (scope === "livepalmes-test") throw new Error("Configuration NAP recette interdite en production.");
    }
    return napPoolOptions(secret);
  }

  let recipe;
  try { recipe = JSON.parse(secret); } catch { throw new Error("Configuration NAP recette requise."); }
  if (!recipe || recipe.scope !== "livepalmes-test" ||
      typeof recipe.host !== "string" || !recipe.host.trim() ||
      !Number.isInteger(recipe.port) || recipe.port < 1 || recipe.port > 65535 ||
      typeof recipe.database !== "string" || !recipe.database.trim() ||
      typeof recipe.user !== "string" || !recipe.user.trim() ||
      typeof recipe.password !== "string" || !recipe.password ||
      typeof recipe.productionDatabase !== "string") {
    throw new Error("Configuration NAP recette incomplete.");
  }
  const legacy = napPoolOptions(recipe.password);
  const database = recipe.database.trim(), user = recipe.user.trim();
  const excluded = [legacy.database, recipe.productionDatabase.trim()].filter(Boolean).map(value => value.toLowerCase());
  if (excluded.includes(database.toLowerCase()) || user.toLowerCase() === legacy.user.toLowerCase() ||
      (!recipe.productionDatabase.trim() && !/test|recette|staging/i.test(database))) {
    throw new Error("Cible NAP recette non distincte de la production.");
  }
  return { ...legacy, host: recipe.host.trim(), port: recipe.port, database, user };
}

// The indexed-write guards consume the tabular EXPLAIN output. MySQL 9
// defaults to TREE, so request the compatible format for every bare EXPLAIN.
function traditionalExplainQuery(query) {
  const sql = typeof query === "string" ? query : query?.sql;
  if (typeof sql !== "string") return query;
  const formatted = sql.replace(/^(\s*EXPLAIN\s+)(?=(?:SELECT|INSERT|UPDATE|DELETE|REPLACE|WITH)\b)/i, "$1FORMAT=TRADITIONAL ");
  if (formatted === sql) return query;
  return typeof query === "string" ? formatted : { ...query, sql: formatted };
}

function useTraditionalExplain(client) {
  for (const method of ["query", "execute"]) {
    const original = client[method].bind(client);
    client[method] = (query, ...values) => original(traditionalExplainQuery(query), ...values);
  }
  return client;
}

function createNapPool(password) {
  const pool = useTraditionalExplain(mysql.createPool(runtimeNapPoolOptions(password)));
  const getConnection = pool.getConnection.bind(pool);
  pool.getConnection = async () => useTraditionalExplain(await getConnection());
  return pool;
}

module.exports = { napPoolOptions, runtimeNapPoolOptions, createNapPool, traditionalExplainQuery, napApplicationCryptoKey, FEDERAL_PRODUCTION_PREFIX };
