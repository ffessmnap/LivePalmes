import { createHash } from 'node:crypto';
import { CentralId, ClubAdminDetail, ClubAdminMutation, ClubAdminReceipt, ClubAdminEngagementCoverage } from '@livepalmes/contracts';

const adminSourceRef = 'multisport-admin/v1';
const journalSchema = 'club-admin-change/v1';
const maxRevision = 18446744073709551615n;
const fieldColumns = {
  city: 'city', streetAddress: 'street_address', postalCode: 'postal_code',
  generalEmail: 'general_email', phone: 'phone', website: 'website',
  publicAddress: 'public_address', publicPostalCode: 'public_postal_code', publicEmail: 'public_email',
  publicPhone: 'public_phone', publicWebsite: 'public_website',
};
const booleanFields = new Set(['publicAddress', 'publicPostalCode', 'publicEmail', 'publicPhone', 'publicWebsite']);
const clubColumns = `c.id,c.version,c.official_name,c.short_name,c.country_code,c.city,c.structure_status,c.archived_at,
  c.street_address,c.postal_code,c.general_email,c.phone,c.website,c.public_address,c.public_postal_code,c.public_email,c.public_phone,c.public_website`;
const archivedReason = 'Ce club est archivé et son historique est conservé.';
const napReason = 'Les engagements et le rattachement NAP restent gérés par LivePalmes NAP pendant la transition.';
const coverageReason = 'Le contrôle des engagements de cette discipline n’est pas encore disponible.';

export class ClubAdminError extends Error {
  constructor(status, code, message, blockers = undefined) {
    super(message);
    this.name = 'ClubAdminError';
    this.status = status;
    this.code = code;
    if (blockers !== undefined) this.blockers = blockers;
  }
}
const reject = (status, code, message, blockers) => { throw new ClubAdminError(status, code, message, blockers); };
const idValue = value => {
  const parsed = CentralId.safeParse(value);
  if (!parsed.success) reject(400, 'invalid_club_id', 'Identifiant de club invalide.');
  return parsed.data;
};
const isArchived = row => row.structure_status === 'archived' || row.archived_at !== null;
const booleanValue = value => Number(value) === 1;
const normalizeSearch = value => value === null ? null : [...value.normalize('NFD').replace(/\p{M}/gu, '').toUpperCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim()].slice(0,120).join('') || null;
const canonical = value => Array.isArray(value) ? value.map(canonical) : value !== null && typeof value === 'object'
  ? Object.fromEntries(Object.keys(value).sort().filter(key => value[key] !== undefined).map(key => [key, canonical(value[key])])) : value;
const hashRequest = (clubId, input) => createHash('sha256').update(JSON.stringify(canonical({clubId, input}))).digest('hex');
const jsonValue = value => typeof value === 'string' ? JSON.parse(value) : value;
const disciplineVersion = row => row.link_version === null ? null : String(row.link_version);
const operationalStatus = row => row.operational_status ?? 'inactive';
const federalPractice = row => row.federal_practice ?? 'unknown';

async function transaction(pool, readOnly, operation) {
  const conn = await pool.getConnection();
  let started = false;
  let destroyed = false;
  try {
    if (readOnly) {
      await conn.query('SET TRANSACTION ISOLATION LEVEL REPEATABLE READ');
      await conn.query('START TRANSACTION WITH CONSISTENT SNAPSHOT, READ ONLY');
    } else {
      await conn.query('SET TRANSACTION ISOLATION LEVEL READ COMMITTED');
      await conn.query('START TRANSACTION READ WRITE');
    }
    started = true;
    const result = await operation(conn);
    if (readOnly) await conn.rollback(); else await conn.commit();
    started = false;
    return result;
  } catch (error) {
    if (started) {
      try { await conn.rollback(); } catch { destroyed = true; conn.destroy(); throw error; }
    }
    throw error;
  } finally { if (!destroyed) conn.release(); }
}

const linkColumns = 'd.id,d.code,d.name,d.status,cd.version AS link_version,cd.federal_practice,cd.operational_status';
const detailClubs = `SELECT ${clubColumns},fr.number_raw AS federal_number,
  EXISTS(SELECT 1 FROM ms_club_source_ids s WHERE s.club_id=c.id AND s.source_system='NAP' AND s.source_entity='clubs') AS nap_referenced
  FROM ms_clubs c LEFT JOIN ms_club_federal_registrations fr ON fr.club_id=c.id AND fr.federation_code='FFESSM' WHERE c.id=?`;
const detailDisciplines = `SELECT ${linkColumns} FROM ms_disciplines d LEFT JOIN ms_club_disciplines cd
  ON cd.discipline_id=d.id AND cd.club_id=? ORDER BY d.code LIMIT 65`;

function mapFields(row) {
  return Object.fromEntries(Object.entries(fieldColumns).map(([field, column]) => [field, booleanFields.has(field) ? booleanValue(row[column]) : row[column]]));
}
function coverageAvailable(source, code) {
  if (source?.transactional !== true || typeof source.supports !== 'function' || typeof source.check !== 'function') return false;
  try { return source.supports(code) === true; } catch { return false; }
}
function activationReason(row, archived) {
  if (archived) return archivedReason;
  if (row.code === 'NAP') return napReason;
  if (row.status !== 'pilote' && row.status !== 'ouverte') return 'Cette discipline n’est pas encore ouverte à l’activation.';
  return null;
}
function deactivationReason(row, archived, source) {
  if (archived) return archivedReason;
  if (row.code === 'NAP') return napReason;
  if (operationalStatus(row) !== 'active') return 'Cette discipline n’est pas active pour ce club.';
  return coverageAvailable(source, row.code) ? null : coverageReason;
}
function mapDiscipline(row, archived, source) {
  const activate = activationReason(row, archived), deactivate = deactivationReason(row, archived, source);
  return { code: row.code, name: row.name, status: row.status, federalPractice: federalPractice(row), operationalStatus: operationalStatus(row),
    version: disciplineVersion(row), activationAllowed: activate === null, activationReason: activate,
    deactivationAllowed: deactivate === null, deactivationReason: deactivate };
}
function nextVersion(current) {
  const value = BigInt(current);
  if (value >= maxRevision) reject(409, 'version_exhausted', 'Version maximale atteinte.');
  return String(value + 1n);
}
function receipt(input, clubId, version, changed, replayed = false) {
  return ClubAdminReceipt.parse({ operationId: input.operationId, clubId, version, action: input.action, changed, replayed });
}
async function existingReceipt(conn, clubId, input, actor, requestHash, sourceRef) {
  const [[existing]] = await conn.execute('SELECT club_id,operation_id,resulting_version,action,actor_uid,source_ref,after_values FROM ms_club_changes WHERE operation_id=?', [input.operationId]);
  if (!existing) return null;
  let after;
  try { after = jsonValue(existing.after_values); } catch { after = null; }
  if (String(existing.club_id) !== clubId || existing.actor_uid !== actor || existing.source_ref !== sourceRef || existing.action !== 'admin-' + input.action
      || after?.schema !== journalSchema || after.requestHash !== requestHash || typeof after.changed !== 'boolean') {
    reject(409, 'operation_conflict', 'Cet identifiant d’opération est déjà utilisé.');
  }
  return receipt(input, clubId, String(existing.resulting_version), after.changed, true);
}
async function writeJournal(conn, clubId, actor, input, requestHash, version, before, after, changed, sourceRef) {
  const previous = {schema: journalSchema, values: before, expectedVersion: input.expectedVersion};
  const result = {schema: journalSchema, requestHash, changed, values: after};
  await conn.execute(`INSERT INTO ms_club_changes (club_id,operation_id,resulting_version,action,actor_uid,source_ref,before_values,after_values,changed_at)
    VALUES (?,?,?,?,?,?,?,?,UTC_TIMESTAMP(3))`, [clubId,input.operationId,version,'admin-' + input.action,actor,sourceRef,JSON.stringify(previous),JSON.stringify(result)]);
}
async function advanceClub(conn, clubId, expected, version, fields) {
  const updates = [];
  const values = [];
  for (const [field, value] of Object.entries(fields)) {
    updates.push(fieldColumns[field] + '=?');
    values.push(value);
    if (field === 'city') { updates.push('city_search=?'); values.push(normalizeSearch(value)); }
  }
  updates.push('version=?', 'updated_at=UTC_TIMESTAMP(3)');
  values.push(version, clubId, expected);
  const [result] = await conn.execute(`UPDATE ms_clubs SET ${updates.join(',')} WHERE id=? AND version=?`, values);
  if (result.affectedRows !== 1) reject(409, 'stale_version', 'La fiche du club a changé. Actualisez-la avant de continuer.');
}
async function updateContacts(conn, row, clubId, input, actor, version, provenance) {
  const current = mapFields(row);
  const before = {}, after = {}, changedFields = {};
  for (const [field, value] of Object.entries(input.fields)) {
    if (value === undefined) continue;
    before[field] = current[field];
    after[field] = value;
    if (current[field] !== value) changedFields[field] = value;
  }
  await advanceClub(conn, clubId, input.expectedVersion, version, changedFields);
  const names = Object.keys(changedFields);
  if (names.length) {
    const values = names.flatMap(field => [clubId, fieldColumns[field], provenance, input.operationId, actor, version]);
    await conn.execute(`INSERT INTO ms_club_field_provenance (club_id,field_code,source_type,source_ref,approved_by_uid,confirmed_at,club_version)
      VALUES ${names.map(() => '(?,?,?,?,?,UTC_TIMESTAMP(3),?)').join(',')} AS incoming
      ON DUPLICATE KEY UPDATE source_type=incoming.source_type,source_ref=incoming.source_ref,approved_by_uid=incoming.approved_by_uid,
      confirmed_at=incoming.confirmed_at,club_version=incoming.club_version`, values);
  }
  return { before, after, changed: names.length > 0 };
}
async function checkEngagements(conn, source, clubId, discipline) {
  if (!coverageAvailable(source, discipline.code)) reject(409, 'engagement_coverage_unavailable', coverageReason);
  let response;
  try { response = ClubAdminEngagementCoverage.parse(await source.check(conn, {clubId,disciplineId:String(discipline.id),disciplineCode:discipline.code})); }
  catch { reject(503, 'engagement_coverage_unavailable', coverageReason); }
  if (response.blockingCompetitions.length) reject(409, 'active_engagements', 'Des engagements actifs empêchent la mise en sommeil.', response.blockingCompetitions);
  if (!response.complete) reject(409, 'engagement_coverage_unavailable', coverageReason);
}
async function updateDiscipline(conn, source, clubId, input, version) {
  // Club row is already locked. Every future engagement writer must take that
  // same lock before validating the discipline or creating an engagement.
  const [[definition]] = await conn.execute('SELECT id,code,name,status FROM ms_disciplines WHERE code=? FOR SHARE', [input.disciplineCode]);
  if (!definition) reject(404, 'discipline_not_found', 'Discipline introuvable.');
  if (definition.code === 'NAP') reject(409, 'nap_transition_pending', napReason);
  const [[link]] = await conn.execute(`SELECT version AS link_version,federal_practice,operational_status FROM ms_club_disciplines
    WHERE club_id=? AND discipline_id=? FOR UPDATE`, [clubId, definition.id]);
  const discipline = {...definition, ...(link ?? {link_version:null})};
  const status = operationalStatus(discipline);
  const previous = {disciplineCode:discipline.code, operationalStatus:status, federalPractice:federalPractice(discipline), version:disciplineVersion(discipline)};
  const changed = status !== input.target;
  if (changed) {
    if (input.target === 'active') {
      const denied = activationReason(discipline, false);
      if (denied) reject(409, 'discipline_not_open', denied);
    } else {
      if (status !== 'active') reject(409, 'discipline_not_active', 'Cette discipline n’est pas active pour ce club.');
      await checkEngagements(conn, source, clubId, discipline);
    }
    const linkRevision = link ? nextVersion(String(link.link_version)) : '1';
    if (link) {
      const [result] = await conn.execute(`UPDATE ms_club_disciplines SET operational_status=?,version=?,updated_at=UTC_TIMESTAMP(3),
        ${input.target === 'active' ? 'activated_at=UTC_TIMESTAMP(3)' : 'dormant_at=UTC_TIMESTAMP(3)'}
        WHERE club_id=? AND discipline_id=? AND version=?`, [input.target,linkRevision,clubId,definition.id,String(link.link_version)]);
      if (result.affectedRows !== 1) reject(409, 'stale_version', 'Le rattachement de la discipline a changé. Actualisez la fiche.');
    } else {
      await conn.execute(`INSERT INTO ms_club_disciplines (club_id,discipline_id,operational_status,activated_at,version)
        VALUES (?,?,'active',UTC_TIMESTAMP(3),?)`, [clubId,definition.id,linkRevision]);
    }
    await advanceClub(conn, clubId, input.expectedVersion, version, {});
    return { before: previous, after: {...previous, operationalStatus:input.target, version:linkRevision}, changed:true };
  }
  await advanceClub(conn, clubId, input.expectedVersion, version, {});
  return { before: previous, after: previous, changed:false };
}

/**
 * The future engagement adapter opts in with `transactional: true`,
 * `supports(code)`, and `check(conn, {clubId, disciplineId, disciplineCode})`.
 * It must use this transaction and the same club-row lock as all engagement
 * writers. Until that is demonstrated there is no deactivation capability.
 */
export function createClubAdminService(pool, { engagementSource, authorize } = {}) {
  const sourceRef = authorize ? 'multisport-club/v1' : adminSourceRef;
  const provenance = authorize ? 'club' : 'national';
  return {
    async detail(rawId, actor) {
      const clubId = idValue(rawId);
      return transaction(pool, true, async conn => {
        if (authorize) await authorize(conn, actor, clubId, false);
        const [[club]] = await conn.execute(detailClubs, [clubId]);
        if (!club) reject(404, 'club_not_found', 'Club introuvable.');
        const [rows] = await conn.execute(detailDisciplines, [clubId]);
        const archived = isArchived(club);
        const fields = mapFields(club);
        return ClubAdminDetail.parse({clubId,version:String(club.version),officialName:club.official_name,shortName:club.short_name,federalNumber:club.federal_number,
          countryCode:club.country_code,city:club.city,napReferenced:booleanValue(club.nap_referenced),coordinatesEditable:!archived,coordinatesReason:archived ? archivedReason : null,
          contacts:{streetAddress:fields.streetAddress,postalCode:fields.postalCode,generalEmail:fields.generalEmail,phone:fields.phone,website:fields.website},
          visibility:{publicAddress:fields.publicAddress,publicPostalCode:fields.publicPostalCode,publicEmail:fields.publicEmail,publicPhone:fields.publicPhone,publicWebsite:fields.publicWebsite},
          disciplines:rows.map(row => mapDiscipline(row, archived, engagementSource))});
      });
    },
    async mutate(rawId, rawInput, actor) {
      const clubId = idValue(rawId);
      const parsed = ClubAdminMutation.safeParse(rawInput);
      if (!parsed.success) reject(400, 'invalid_club_change', 'Modification de club invalide.');
      if (typeof actor !== 'string' || actor.length < 1 || actor.length > 128) reject(403, 'invalid_actor', 'Administrateur non identifié.');
      const input = parsed.data;
      const requestHash = hashRequest(clubId,input);
      try {
        return await transaction(pool, false, async conn => {
          // Authorize in the same transaction, before the club lock, using the existing access lock order.
          if (authorize) await authorize(conn, actor, clubId, true);
          const [[club]] = await conn.execute(`SELECT ${clubColumns} FROM ms_clubs c WHERE c.id=? FOR UPDATE`, [clubId]);
          if (!club) reject(404, 'club_not_found', 'Club introuvable.');
          const replay = await existingReceipt(conn, clubId, input, actor, requestHash, sourceRef);
          if (replay) return replay;
          if (String(club.version) !== input.expectedVersion) reject(409, 'stale_version', 'La fiche du club a changé. Actualisez-la avant de continuer.');
          if (isArchived(club)) reject(409, 'club_archived', archivedReason);
          // Even an accepted no-op consumes one revision: the journal's unique
          // (club, resulting_version) and operation UUID give an immutable receipt.
          const version = nextVersion(input.expectedVersion);
          const result = input.action === 'update' ? await updateContacts(conn, club, clubId, input, actor, version, provenance)
            : await updateDiscipline(conn, engagementSource, clubId, input, version);
          await writeJournal(conn, clubId, actor, input, requestHash, version, result.before, result.after, result.changed, sourceRef);
          return receipt(input, clubId, version, result.changed);
        });
      } catch (error) {
        // A concurrent reuse on another club may collide at the global UUID
        // index after both transactions have locked their different club rows.
        if (error?.code === 'ER_DUP_ENTRY') reject(409, 'operation_conflict', 'Cette opération entre en conflit avec une modification existante.');
        throw error;
      }
    },
  };
}
