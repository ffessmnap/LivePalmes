import { DirectoryCatalog, DirectoryPage, CentralId, DisciplineCode } from '@livepalmes/contracts';

const pageSize = 25;
const states = new Set(['active', 'inactive', 'dormant']);
const searchKey = value => value.normalize('NFD').replace(/\p{M}/gu, '').toUpperCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim();

export class DirectoryInputError extends Error {}
function invalid(message) { throw new DirectoryInputError(message); }

export function readDirectoryQuery(params) {
  const rawSearch = params.get('search') ?? '';
  if (rawSearch.length > 200) invalid('Recherche trop longue.');
  const search = searchKey(rawSearch);
  if (rawSearch.trim() && !search) invalid('Saisissez un nom, un sigle ou un numéro.');
  const discipline = params.get('discipline');
  const status = params.get('status');
  if (Boolean(discipline) !== Boolean(status) || (discipline && (!DisciplineCode.safeParse(discipline).success || !states.has(status)))) {
    invalid('Filtre de discipline invalide.');
  }
  if ([...params.keys()].some(key => !['search','discipline','status','cursor'].includes(key))) invalid('Paramètre inconnu.');
  for (const key of ['search','discipline','status','cursor']) if (params.getAll(key).length > 1) invalid('Paramètre répété.');
  const token = params.get('cursor');
  let cursor = null;
  if (token) {
    if (token.length > 1024 || !/^[A-Za-z0-9_-]+$/.test(token)) invalid('Page invalide.');
    try {
      const value = JSON.parse(Buffer.from(token, 'base64url').toString('utf8'));
      if (!value || Object.keys(value).length !== 5 || value.search !== search || value.discipline !== discipline || value.status !== status ||
        (value.name !== null && (typeof value.name !== 'string' || value.name.length > 200)) || !CentralId.safeParse(value.id).success) invalid('Page invalide.');
      cursor = value;
    } catch (error) {
      if (error instanceof DirectoryInputError) throw error;
      invalid('Page invalide.');
    }
  }
  return { search, discipline, status, cursor };
}

export function buildDirectoryStatement(query) {
  const predicates = [];
  const values = [];
  let from = 'ms_clubs c FORCE INDEX (ms_clubs_name)';
  if (query.search) {
    const prefix = query.search + '%';
    const numberPrefix = query.search.replaceAll(' ', '') + '%';
    // All four candidate ranges use existing indexes. The outer query orders
    // identities by the shared directory index and reads at most 26 rows.
    from = "(SELECT id FROM ms_clubs FORCE INDEX (ms_clubs_name) WHERE name_search LIKE ? UNION SELECT id FROM ms_clubs FORCE INDEX (ms_clubs_short_name) WHERE short_name_search LIKE ? UNION SELECT id FROM ms_clubs FORCE INDEX (ms_clubs_city) WHERE city_search LIKE ? UNION SELECT club_id FROM ms_club_federal_registrations WHERE federation_code='FFESSM' AND number_normalized LIKE ?) candidates JOIN ms_clubs c ON c.id=candidates.id";
    values.push(prefix, prefix, prefix, numberPrefix);
  }
  if (query.discipline) {
    const condition = query.status === 'inactive'
      ? "NOT EXISTS (SELECT 1 FROM ms_club_disciplines cd JOIN ms_disciplines d ON d.id=cd.discipline_id WHERE cd.club_id=c.id AND d.code=? AND cd.operational_status<>'inactive')"
      : 'EXISTS (SELECT 1 FROM ms_club_disciplines cd JOIN ms_disciplines d ON d.id=cd.discipline_id WHERE cd.club_id=c.id AND d.code=? AND cd.operational_status=?)';
    predicates.push(condition);
    values.push(query.discipline);
    if (query.status !== 'inactive') values.push(query.status);
  }
  if (query.cursor) {
    if (query.cursor.name === null) {
      predicates.push('((c.name_search IS NULL AND c.id>?) OR c.name_search IS NOT NULL)');
      values.push(query.cursor.id);
    } else {
      predicates.push('(c.name_search>? OR (c.name_search=? AND c.id>?))');
      values.push(query.cursor.name, query.cursor.name, query.cursor.id);
    }
  }
  const sql = "SELECT c.id,c.version,c.official_name,c.short_name,c.city,c.country_code,c.name_search,fr.number_raw AS federal_number,EXISTS(SELECT 1 FROM ms_club_source_ids s WHERE s.club_id=c.id AND s.source_system='NAP' AND s.source_entity='clubs') AS nap_referenced FROM " + from +
    " LEFT JOIN ms_club_federal_registrations fr ON fr.club_id=c.id AND fr.federation_code='FFESSM'" +
    (predicates.length ? ' WHERE ' + predicates.join(' AND ') : '') + ' ORDER BY c.name_search,c.id LIMIT 26';
  return { sql, values };
}

async function safeRead(pool, operation) {
  const conn = await pool.getConnection();
  let started = false;
  try {
    await conn.query('SET TRANSACTION ISOLATION LEVEL REPEATABLE READ');
    await conn.query('START TRANSACTION WITH CONSISTENT SNAPSHOT, READ ONLY');
    started = true;
    return await operation(conn);
  } finally {
    try { if (started) await conn.rollback(); } finally { conn.release(); }
  }
}

export function createDirectoryService(pool, { catalogTtlMs = 30000 } = {}) {
  let catalogCache = null;
  let catalogPromise = null;
  async function catalog() {
    if (catalogCache && Date.now() < catalogCache.expires) return catalogCache.value;
    if (catalogPromise) return catalogPromise;
    catalogPromise = safeRead(pool, async conn => {
      const [[total]] = await conn.query('SELECT COUNT(*) AS count FROM ms_clubs');
      const [rows] = await conn.query("SELECT d.code,d.name,d.status,d.version,SUM(CASE WHEN cd.operational_status='active' THEN 1 ELSE 0 END) AS active,SUM(CASE WHEN cd.operational_status='dormant' THEN 1 ELSE 0 END) AS dormant FROM ms_disciplines d LEFT JOIN ms_club_disciplines cd ON cd.discipline_id=d.id GROUP BY d.id,d.code,d.name,d.status,d.version ORDER BY d.code LIMIT 65");
      if (rows.length > 64) throw new Error('Discipline catalog limit exceeded');
      const count = Number(total.count);
      const value = DirectoryCatalog.parse({ totalClubs: count, disciplines: rows.map(d => ({
        code:d.code,name:d.name,status:d.status,version:String(d.version),active:Number(d.active),dormant:Number(d.dormant),
        inactive:count-Number(d.active)-Number(d.dormant),
      })) });
      catalogCache = { value, expires: Date.now() + catalogTtlMs };
      return value;
    }).finally(() => { catalogPromise = null; });
    return catalogPromise;
  }
  async function directory(params) {
    const query = readDirectoryQuery(params);
    // The historic reader can reuse its short catalogue cache; the admin
    // service requires fresh values after writes, without an aggregate per page.
    if (query.discipline && catalogTtlMs > 0) {
      const discipline = (await catalog()).disciplines.find(d => d.code === query.discipline);
      if (!discipline) invalid('Discipline inconnue.');
      if (discipline[query.status] === 0) return DirectoryPage.parse({clubs:[],nextCursor:null});
    }
    const statement = buildDirectoryStatement(query);
    return safeRead(pool, async conn => {
      if (query.discipline && catalogTtlMs === 0) {
        const [[discipline]] = await conn.execute(`SELECT d.id,EXISTS(SELECT 1 FROM ms_club_disciplines cd
          WHERE cd.discipline_id=d.id AND cd.operational_status=?) AS has_status FROM ms_disciplines d WHERE d.code=?`,[query.status,query.discipline]);
        if (!discipline) invalid('Discipline inconnue.');
        if (query.status !== 'inactive' && !Number(discipline.has_status)) return DirectoryPage.parse({clubs:[],nextCursor:null});
      }
      const [rows] = await conn.execute(statement.sql, statement.values);
      const clubs = rows.slice(0,pageSize);
      const byClub = new Map(clubs.map(c => [String(c.id),[]]));
      if (clubs.length) {
        const ids = clubs.map(c => String(c.id));
        const [disciplines] = await conn.execute('SELECT cd.club_id,d.code,cd.federal_practice,cd.operational_status FROM ms_club_disciplines cd JOIN ms_disciplines d ON d.id=cd.discipline_id WHERE cd.club_id IN (' + ids.map(()=>'?').join(',') + ') ORDER BY cd.club_id,d.code',ids);
        for (const d of disciplines) byClub.get(String(d.club_id))?.push({disciplineCode:d.code,federalPractice:d.federal_practice,operationalStatus:d.operational_status});
      }
      const last = clubs.at(-1);
      const nextCursor = rows.length > pageSize && last ? Buffer.from(JSON.stringify({name:last.name_search,id:String(last.id),search:query.search,discipline:query.discipline,status:query.status})).toString('base64url') : null;
      return DirectoryPage.parse({clubs:clubs.map(c=>({
        clubId:String(c.id),version:String(c.version),officialName:c.official_name,shortName:c.short_name,city:c.city,countryCode:c.country_code,
        federalNumber:c.federal_number,napReferenced:Boolean(Number(c.nap_referenced)),disciplines:byClub.get(String(c.id)),
      })),nextCursor});
    });
  }
  return { catalog, directory };
}
