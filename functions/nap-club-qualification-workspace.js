"use strict";

const repo = require("./nap-dtn-season-repository");
const { COURSES } = require("./dtn-season-engine");
const { notMerged } = require("./nap-swimmer-merge-state");
const { projectClubQualifications } = require("./nap-club-qualifications");

// Match the club roster, reading only stable NAP IDs.
async function clubSwimmerIds(executor, clubId, HttpsError) {
  const rows = await repo.query(executor,
    `SELECT n.id FROM nageurs n FORCE INDEX (livepalmes_club_id)
     WHERE n.club=? AND ${notMerged("n")} ORDER BY n.id LIMIT 801`, [clubId]);
  if (rows.length > 800) throw new HttpsError("resource-exhausted", "L’effectif dépasse la limite de 800 nageurs.");
  return rows.map(({ id }) => ({ id: String(id), swimmerId: String(id), clubId }));
}

async function readClubQualificationWorkspace(pool, authorizedClubId, input, HttpsError) {
  const mode = input.qualificationView;
  const category = input.profileId, sex = input.sex, course = input.course;
  if (!["summary", "club", "course"].includes(mode) || (mode === "course" &&
      (!["C", "J", "S"].includes(category) || !["F", "M"].includes(sex) || !COURSES.includes(course)))) {
    throw new HttpsError("invalid-argument", "Vue ou épreuve de qualification inconnue.");
  }
  const clubId = String(authorizedClubId);
  if (!/^[1-9]\d{0,15}$/.test(clubId) || !Number.isSafeInteger(Number(clubId))) {
    throw new HttpsError("failed-precondition", "Le club actif doit avoir un identifiant NAP.");
  }
  const connection = await pool.getConnection();
  let reading = false;
  let destroyed = false;
  try {
    // Keep the catalog, validated result, roster and sporting evidence in one read-only snapshot.
    await connection.query("START TRANSACTION READ ONLY");
    reading = true;
    const catalog = await repo.readCatalog(connection);
    const seasonId = catalog.current;
    if (input.seasonId !== undefined && input.seasonId !== seasonId) {
      throw new HttpsError("failed-precondition", "La saison de qualification a changé. Rechargez la page.");
    }
    const [season] = await repo.readSeasons(connection, [seasonId]);
    const [record] = await repo.readViews(connection, [seasonId], { device: "france" });
    const view = record?.value;
    if (!view || view.revision !== season.revision || view.fingerprint !== repo.fingerprint(season, view.sourceVersion)) {
      throw new HttpsError("failed-precondition", "Le calcul France de cette saison est en attente de mise à jour par la DTN.");
    }
    const clubSwimmers = await clubSwimmerIds(connection, clubId, HttpsError);
    const projection = await projectClubQualifications(connection, { clubId, clubSwimmers, season, view, mode, category, sex, course });
    const result = { ok: true, source: "nap", clubId, seasonId, available: projection.available === true };
    if (mode !== "summary" && result.available) {
      result.generatedAt = view.generatedAt;
      result.rows = projection.rows;
      if (mode === "club") result.grid = projection.grid;
    }
    await connection.commit();
    reading = false;
    return result;
  } catch (error) {
    if (reading) {
      try { await connection.rollback(); }
      catch { connection.destroy(); destroyed = true; }
    }
    throw error;
  } finally {
    if (!destroyed) connection.release();
  }
}

module.exports = { readClubQualificationWorkspace };
