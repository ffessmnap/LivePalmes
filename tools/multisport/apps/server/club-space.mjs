import {
  CentralId, OperationId, ClubSpaceList, ClubSpaceResponsiblePage, ClubSpaceInvitationPage,
} from '@livepalmes/contracts';
import { accessTransaction, evaluateAccess, workflowAccessContext } from './access-admin.mjs';
import { createClubAdminService, ClubAdminError } from './club-admin.mjs';

const pageSize = 25;
const denied = () => { throw new ClubAdminError(403, 'club_space_denied', 'Vous ne disposez pas des droits pour administrer ce club.'); };
function validate(schema, raw) {
  const result = schema.safeParse(raw);
  if (!result.success) throw new ClubAdminError(400, 'club_space_input', 'Identifiant ou pagination invalide.');
  return result.data;
}
function cursorValue(params, schema) {
  if ([...params.keys()].some(key => key !== 'cursor') || params.getAll('cursor').length > 1)
    throw new ClubAdminError(400, 'club_space_input', 'Pagination invalide.');
  return params.has('cursor') ? validate(schema, params.get('cursor')) : null;
}
function utc(value) {
  if (value instanceof Date) return value.toISOString();
  const raw = String(value).replace(' ', 'T');
  return new Date(raw.endsWith('Z') ? raw : raw + 'Z').toISOString();
}
const contextFor = (conn, uid, lock = false) => workflowAccessContext(conn, uid, {lock});
const canManage = (context, clubId) => evaluateAccess(context, 'ms.club.manage', {type:'club',clubId});

async function authorize(conn, uid, clubId, lock) {
  const context = await contextFor(conn, uid, lock);
  if (!canManage(context, clubId)) denied();
}

/** Scoped counterpart to the national club editor. It never uses legacy rights. */
export function createClubSpaceService(pool, identities, {engagementSource} = {}) {
  const clubs = createClubAdminService(pool, {authorize, engagementSource});
  const read = operation => accessTransaction(pool, true, operation);
  return {
    list(uid) {
      return read(async conn => {
        const context = await contextFor(conn, uid);
        const found = context.grants.filter(g => g.effective && g.roleCode==='club' && g.scope.type==='club' && g.capabilities.includes('ms.club.manage'));
        if (!found.length) denied();
        const values = found.map(g => ({clubId:g.scope.clubId,name:g.scopeLabel}));
        return ClubSpaceList.parse({clubs:[...new Map(values.map(g=>[g.clubId,g])).values()].sort((a,b)=>a.name.localeCompare(b.name,'fr'))});
      });
    },
    detail(clubId, uid) { return clubs.detail(clubId, uid); },
    mutate(clubId, raw, uid) { return clubs.mutate(clubId, raw, uid); },
    async responsibles(rawId, uid, query) {
      const clubId = validate(CentralId, rawId);
      const cursor = cursorValue(query, CentralId);
      return read(async conn => {
        await authorize(conn, uid, clubId, false);
        const [rows] = await conn.execute(
          "SELECT g.id,g.account_uid FROM ms_access_grants g JOIN ms_accounts a ON a.firebase_uid=g.account_uid "+
          "WHERE g.club_id=? AND g.scope_type='club' AND g.role_code='club' AND g.role_version=1 "+
          "AND g.status='active' AND g.revoked_at IS NULL AND a.status='active' AND g.effective_at<=UTC_TIMESTAMP(3) "+
          "AND (g.expires_at IS NULL OR g.expires_at>UTC_TIMESTAMP(3)) "+(cursor ? 'AND g.id>? ' : '')+
          "ORDER BY g.id LIMIT 26", cursor ? [clubId,cursor] : [clubId]);
        const page = rows.slice(0,pageSize);
        const profiles = page.length ? await identities.many(page.map(row=>row.account_uid)) : new Map();
        const members = page.map(row=>profiles.get(row.account_uid)).filter(person=>person?.usable)
          .map(({uid,name,email})=>({uid,name,email}));
        return ClubSpaceResponsiblePage.parse({members,nextCursor:rows.length>pageSize?String(page.at(-1).id):null});
      });
    },
    async invitations(rawId, uid, query) {
      const clubId = validate(CentralId, rawId);
      const cursor = cursorValue(query, OperationId);
      return read(async conn => {
        await authorize(conn, uid, clubId, false);
        const [rows] = await conn.execute(
          "SELECT id,contact_email,state,created_at,expires_at,expires_at<=UTC_TIMESTAMP(3) AS is_expired "+
          "FROM ms_access_cases WHERE club_id=? AND kind='invitation' "+(cursor?'AND id>? ':'')+
          "ORDER BY id LIMIT 26",cursor?[clubId,cursor]:[clubId]);
        const page = rows.slice(0,pageSize);
        const invitations = page.map(row=>({id:row.id,email:row.contact_email,
          state:row.state==='pending'&&Number(row.is_expired)===1?'expired':row.state,
          createdAt:utc(row.created_at),expiresAt:utc(row.expires_at)}));
        return ClubSpaceInvitationPage.parse({invitations,nextCursor:rows.length>pageSize?page.at(-1).id:null});
      });
    },
  };
}
