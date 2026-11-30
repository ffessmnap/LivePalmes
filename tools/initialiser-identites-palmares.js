"use strict";

const {createNapPool} = require("../functions/nap-connection");
const {withStructureLock, verifyTable} = require("../functions/nap-history-operation");
const {journalDdl} = require("../functions/nap-history-identity-publication");
const {lotDdl, seedActiveIdentityLot} = require("../functions/nap-history-identity-store");

const tables = [
  {name:"livepalmes_history_identity_changes",sql:journalDdl},
  {name:"livepalmes_history_identity_lots",sql:lotDdl}
];

async function query(connection, sql, values = []) {
  return (await connection.execute({sql,timeout:10000},values))[0];
}

async function initialiseHistoryIdentity(pool, version) {
  if (!/^[a-f0-9]{64}$/.test(version || "")) throw new TypeError("Version active attendue invalide.");
  return withStructureLock(pool, async connection => {
    const [active] = await query(connection,"SELECT version_id FROM livepalmes_history_current WHERE singleton=1");
    const parts = await query(connection,`SELECT part,digest FROM livepalmes_history_view
      WHERE version_id=? ORDER BY part LIMIT 3`,[version]);
    if (active?.version_id !== version || parts.map(row=>row.part).join(",") !== "core,frise" || parts[0].digest !== parts[1].digest)
      throw new RangeError("Le lot actif ou les vues publiques ont changé. Initialisation interrompue.");
    const created = [];
    for (const {name,sql} of tables) {
      const [old] = await query(connection,`SELECT ENGINE,TABLE_COLLATION FROM information_schema.TABLES
        WHERE TABLE_SCHEMA=DATABASE() AND TABLE_NAME=? LIMIT 1`,[name]);
      if (!old) {
        await query(connection,sql);
        created.push(name);
      } else if (old.ENGINE !== "InnoDB" || old.TABLE_COLLATION !== "utf8mb4_unicode_ci") {
        throw new Error("Une table de gestion de l’Historique a une définition différente.");
      }
    }
    await verifyTable(connection,tables[1]);
    const snapshot = await seedActiveIdentityLot(pool,version);
    return {...snapshot,created};
  });
}

async function main() {
  if (process.env.GCLOUD_PROJECT !== "livepalmes-test" || process.argv[2] !== "initialiser-la-version-active" || process.argv.length !== 4)
    throw new Error("Action réservée au lot TEST de gestion des identités du palmarès.");
  const pool = createNapPool(process.env.LIVEPALMES_NAP_PASSWORD);
  try { console.log(JSON.stringify(await initialiseHistoryIdentity(pool,process.argv[3]))); }
  finally { await pool.end(); }
}

if (require.main === module) main().catch(error=>{
  console.error("Initialisation de l’Historique interrompue.",error.code || error.name);
  process.exitCode = 1;
});

module.exports = {initialiseHistoryIdentity};
