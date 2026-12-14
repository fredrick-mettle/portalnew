// SQLite storage for the sync server. Uses Node's built-in node:sqlite (Node 22.5+).
// Records are stored as JSON documents in one generic table so new tables need no migration.
import { DatabaseSync } from 'node:sqlite';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
export const dataDir = process.env.DATA_DIR || path.join(here, 'data');
export const dbFile = process.env.DB_FILE || path.join(dataDir, 'schoolportal.db');
fs.mkdirSync(path.dirname(dbFile), { recursive: true });

export const db = new DatabaseSync(dbFile);
db.exec('PRAGMA journal_mode = WAL;');
db.exec(`
CREATE TABLE IF NOT EXISTS records (
  tbl TEXT NOT NULL,
  id TEXT NOT NULL,
  school_id TEXT,
  updated_at TEXT NOT NULL,
  deleted_at TEXT,
  last_seq INTEGER NOT NULL DEFAULT 0,
  data TEXT NOT NULL,
  PRIMARY KEY (tbl, id)
);
CREATE INDEX IF NOT EXISTS idx_records_seq ON records(tbl, school_id, last_seq);
CREATE TABLE IF NOT EXISTS server_meta (key TEXT PRIMARY KEY, value TEXT);
CREATE TABLE IF NOT EXISTS sessions (
  token_hash TEXT PRIMARY KEY,
  user_id TEXT NOT NULL,
  school_id TEXT,
  created_at TEXT NOT NULL,
  expires_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS subscriptions (
  school_id TEXT PRIMARY KEY,
  status TEXT NOT NULL DEFAULT 'trial',
  paid_until INTEGER,
  updated_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS subscription_payments (
  id TEXT PRIMARY KEY,
  school_id TEXT NOT NULL,
  amount INTEGER NOT NULL,
  method TEXT,
  reference TEXT,
  months INTEGER NOT NULL DEFAULT 1,
  recorded_by TEXT,
  created_at TEXT NOT NULL
);
`);

export function getMeta(key, fallback = null) {
  const row = db.prepare('SELECT value FROM server_meta WHERE key = ?').get(key);
  return row ? JSON.parse(row.value) : fallback;
}

export function setMeta(key, value) {
  db.prepare('INSERT INTO server_meta (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value')
    .run(key, JSON.stringify(value));
}

let cachedSeq = null;
export function currentSeq() {
  if (cachedSeq === null) cachedSeq = getMeta('seq', 0);
  return cachedSeq;
}

export function nextSeq() {
  cachedSeq = currentSeq() + 1;
  setMeta('seq', cachedSeq);
  return cachedSeq;
}

export function getRecord(tbl, id) {
  const row = db.prepare('SELECT data FROM records WHERE tbl = ? AND id = ?').get(tbl, id);
  return row ? JSON.parse(row.data) : null;
}

export function putRecord(tbl, record) {
  const seq = nextSeq();
  db.prepare(`
    INSERT INTO records (tbl, id, school_id, updated_at, deleted_at, last_seq, data)
    VALUES (?, ?, ?, ?, ?, ?, ?)
    ON CONFLICT(tbl, id) DO UPDATE SET
      school_id = excluded.school_id, updated_at = excluded.updated_at,
      deleted_at = excluded.deleted_at, last_seq = excluded.last_seq, data = excluded.data
  `).run(tbl, record.id, record.school_id ?? null, record.updated_at, record.deleted_at ?? null, seq, JSON.stringify(record));
  return seq;
}

export function deleteRecord(tbl, id) {
  db.prepare('DELETE FROM records WHERE tbl = ? AND id = ?').run(tbl, id);
}

/** All records of one table, optionally filtered by school. */
export function listRecords(tbl, { schoolId } = {}) {
  const rows = schoolId
    ? db.prepare('SELECT data FROM records WHERE tbl = ? AND (school_id = ? OR school_id IS NULL)').all(tbl, schoolId)
    : db.prepare('SELECT data FROM records WHERE tbl = ?').all(tbl);
  return rows.map((r) => JSON.parse(r.data));
}

/** Records of one table changed after a cursor, excluding echoes from the same device. */
export function changedSince(tbl, seq, { schoolId, deviceId, includeGlobal = false } = {}) {
  const rows = includeGlobal
    ? db.prepare('SELECT data FROM records WHERE tbl = ? AND last_seq > ?').all(tbl, seq)
    : db.prepare('SELECT data FROM records WHERE tbl = ? AND last_seq > ? AND (school_id = ? OR school_id IS NULL)').all(tbl, seq, schoolId);
  return rows
    .map((r) => JSON.parse(r.data))
    .filter((r) => !deviceId || r.device_id !== deviceId);
}

export function tx(fn) {
  db.exec('BEGIN');
  try {
    const result = fn();
    db.exec('COMMIT');
    return result;
  } catch (err) {
    db.exec('ROLLBACK');
    throw err;
  }
}
