"use strict";
// Native IntraNAP contract verified read-only on competition 5193 / club 106.
// A missing declaration is never a waiver. No extra SQL or parallel flag.
function isWaiver(row) {
  return Boolean(row && row.nom === "-1" && row.prenom === "-1" && row.date === "0000-00-00" && String(row.club) === String(row.pourclub));
}
function declarationComplete(leaders) {
  if (!Array.isArray(leaders) || leaders.length !== 1) return false;
  const row = leaders[0];
  return isWaiver(row) || Boolean(String(row.nom || "").trim() && String(row.prenom || "").trim() && row.nom !== "-1" && row.prenom !== "-1");
}

// The historical declaration explicitly stores a full zero date for a waiver.
// New MySQL servers use NO_ZERO_DATE with strict mode. Relax only that flag
// for this one guarded write, then restore the session before returning it.
async function withWaiverDate(connection, row, write) {
  if (!isWaiver(row)) return write();
  const [[mode]] = await connection.execute({sql:"SELECT @@SESSION.sql_mode AS mode",timeout:10000});
  if (typeof mode?.mode !== "string") throw new Error("Mode SQL de la déclaration indisponible.");
  const compatible = mode.mode.split(",").filter(value=>value!=="NO_ZERO_DATE").join(",");
  if (compatible === mode.mode) return write();
  try { await connection.execute({sql:"SET SESSION sql_mode=?",timeout:10000},[compatible]); }
  catch(error) { connection.destroy(); throw error; }
  try { return await write(); }
  finally {
    try { await connection.execute({sql:"SET SESSION sql_mode=?",timeout:10000},[mode.mode]); }
    catch(error) { connection.destroy(); throw error; }
  }
}
module.exports = { isWaiver, declarationComplete, withWaiverDate };
