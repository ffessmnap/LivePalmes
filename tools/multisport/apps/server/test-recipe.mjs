import { createHash } from 'node:crypto';
import mysql from 'mysql2/promise';

export const TEST_PROJECT = 'livepalmes-test';
const baseMigrations = ['001-r10', '002-r11-preview'];
const adminMigration = '004-r13-discipline-admin';

export function configuredProject(env = process.env) {
  const ids = [env.GCLOUD_PROJECT, env.GOOGLE_CLOUD_PROJECT].filter(Boolean);
  if (!ids.length || ids.some(id => id !== TEST_PROJECT)) throw new Error('TEST project required.');
  return TEST_PROJECT;
}

export function checkRecipeMigrations(rows, { admin = false } = {}) {
  const ids = rows.map(row => row.id);
  const valid = [baseMigrations, [...baseMigrations, adminMigration]];
  const invalidState = rows.some(row => row.state !== 'applied' && (admin || row.id !== adminMigration || row.state !== 'applying'));
  // The added journal is irrelevant to the read-only directory. During its
  // known additive migration the directory can still read the base tables.
  if (invalidState || !valid.some(known => JSON.stringify(ids) === JSON.stringify(known)) || (admin && !ids.includes(adminMigration))) {
    throw new Error('Unexpected Multisport schema.');
  }
}

export async function createQualifiedRecipePool(readRecipe, { admin = false, env = process.env, createPool = mysql.createPool } = {}) {
  const project = configuredProject(env);
  let recipe = JSON.parse(readRecipe());
  if (project !== TEST_PROJECT || recipe?.scope !== TEST_PROJECT || !['host','database','user','password'].every(k => typeof recipe[k] === 'string' && recipe[k].trim()) || typeof recipe.productionDatabase !== 'string' || !Number.isInteger(recipe.port) || recipe.port < 1 || recipe.port > 65535) throw new Error('Invalid TEST recipe.');
  const { port } = recipe;
  const host = recipe.host.trim(), database = recipe.database.trim(), user = recipe.user.trim();
  if (recipe.productionDatabase.trim() ? database.toLowerCase() === recipe.productionDatabase.trim().toLowerCase() : !/test|recette|staging/i.test(database)) throw new Error('TEST target required.');
  const expected = env.LP_MS_TEST_TARGET_DIGEST;
  if (!/^[a-f0-9]{64}$/.test(expected || '')) throw new Error('Qualified TEST identity required.');
  const pool = createPool({host,port,database,user,password:recipe.password,ssl:{rejectUnauthorized:false},connectionLimit:2,queueLimit:8,waitForConnections:true,connectTimeout:10000,dateStrings:true,supportBigNumbers:true,bigNumberStrings:true,multipleStatements:false,enableKeepAlive:true});
  recipe = null;
  let conn;
  try {
    conn = await pool.getConnection();
    const [[r]] = await conn.query('SELECT DATABASE() AS db,@@server_uuid AS uuid,VERSION() AS version');
    if (r.db !== database || !/^9\.7\./.test(r.version) || createHash('sha256').update(JSON.stringify([host,port,database,user,r.uuid])).digest('hex') !== expected) throw new Error('TEST identity mismatch.');
    const [[tls]] = await conn.query("SHOW SESSION STATUS LIKE 'Ssl_cipher'");
    if (!tls.Value) throw new Error('TLS required.');
    const [migrations] = await conn.query('SELECT id,state FROM ms_schema_migrations ORDER BY id');
    checkRecipeMigrations(migrations, { admin });
    return pool;
  } catch (error) {
    if (conn) conn.release();
    conn = null;
    await pool.end();
    throw error;
  } finally {
    if (conn) conn.release();
  }
}
