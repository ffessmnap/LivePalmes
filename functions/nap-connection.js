// Existing singleton, values or query bodies; no business change.
const mysql = require("mysql2/promise");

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

// The administrative backup and maintenance tools intentionally retain
// napPoolOptions for their individually verified legacy NAP target. Only
// application pools use the project-specific selection below.
function runtimeNapPoolOptions(secret, env = process.env) {
  const { livePalmesEnvironment } = require("./livepalmes-environment");
  const { projectId } = livePalmesEnvironment(env);
  if (projectId !== "livepalmes-test") return napPoolOptions(secret);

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

function createNapPool(password) {
  return mysql.createPool(runtimeNapPoolOptions(password));
}

module.exports = { napPoolOptions, runtimeNapPoolOptions, createNapPool };
