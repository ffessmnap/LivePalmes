import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';

export const sha256 = value => createHash('sha256').update(value).digest('hex');
export const migrations = [
  { id: '001-r10', stage: 'initial' },
  { id: '002-r11-preview', stage: 'preview' },
  { id: '003-r12-preview', stage: 'preview' },
  { id: '004-r13-discipline-admin', stage: 'preview' },
  { id: '005-r15-access-admin', stage: 'preview' },
  { id: '006-r15-access-workflows', stage: 'preview' },
  { id: '007-r16-people', stage: 'preview' },
].map(({ id, stage }) => {
  // Git checkout can use CRLF on Windows. The version hash is independent
  // of this checkout setting while any substantive SQL change is detected.
  const readSql = suffix => readFileSync(new URL(id + suffix, import.meta.url), 'utf8').replace(/\r\n/g, '\n');
  const up = readSql('.up.sql');
  const down = readSql('.down.sql');
  const statements = sql => sql.split(';').map(value => value.trim()).filter(Boolean);
  const create = statements(up);
  const tables = create.map(sql => {
    const match = /^CREATE TABLE (ms_[a-z0-9_]+) \(/.exec(sql);
    if (!match) throw new Error('DDL additive attendue');
    return match[1];
  });
  const rollback = statements(down);
  if (rollback.join(';') !== tables.toReversed().map(table => 'DROP TABLE ' + table).join(';')) {
    throw new Error('Rollback incompatible : ' + id);
  }
  return { id, stage, hash: sha256(up + '\n' + down), create, tables, rollback };
});

export const initialMigrations = migrations.filter(migration => migration.stage === 'initial');
