// SQLite storage for the API (local `npm run server` and tests), using Node's built-in node:sqlite.
// Records are stored as JSON documents in one generic table so new tables need no migration.
// Same interface as storePg.js, so the API code is shared between both hosts.
import { DatabaseSync } from 'node:sqlite';
import fs from 'node:fs';
import path from 'node:path';

const SCHEMA = `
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
CREATE TABLE IF NOT EXISTS school_backups (
  id TEXT PRIMARY KEY,
  school_id TEXT NOT NULL,
  created_at TEXT NOT NULL,
  record_count INTEGER NOT NULL DEFAULT 0,
  size INTEGER NOT NULL DEFAULT 0,
  data TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_backups_school ON school_backups(school_id, created_at);
CREATE TABLE IF NOT EXISTS server_events (
  id TEXT PRIMARY KEY,
  kind TEXT NOT NULL,
  school_id TEXT,
  status TEXT,
  data TEXT NOT NULL,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_server_events_query ON server_events(kind, school_id, created_at);
`;

function eventData(event) {
  const { id, kind, school_id, status, created_at, updated_at, ...data } = event;
  return data;
}

function eventFromRow(row) {
  if (!row) return null;
  return {
    ...JSON.parse(row.data),
    id: row.id,
    kind: row.kind,
    school_id: row.school_id,
    status: row.status,
    created_at: row.created_at,
    updated_at: row.updated_at,
  };
}

export function createSqliteStore({ file }) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const db = new DatabaseSync(file);
  db.exec('PRAGMA journal_mode = WAL;');
  db.exec(SCHEMA);

  // node:sqlite is one synchronous connection and route handlers are async, so every
  // store call goes through a queue. Calls made inside tx() run immediately on the
  // open transaction (depth > 0); everything else waits its turn.
  let chain = Promise.resolve();
  let depth = 0;
  function run(fn) {
    if (depth > 0) return Promise.resolve().then(fn);
    const next = chain.then(fn, fn);
    chain = next.catch(() => {});
    return next;
  }

  function readMeta(key, fallback = null) {
    const row = db.prepare('SELECT value FROM server_meta WHERE key = ?').get(key);
    return row ? JSON.parse(row.value) : fallback;
  }
  function writeMeta(key, value) {
    db.prepare('INSERT INTO server_meta (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value')
      .run(key, JSON.stringify(value ?? null));
  }
  let cachedSeq = null;
  function currentSeqSync() {
    if (cachedSeq === null) cachedSeq = Number(readMeta('seq', 0)) || 0;
    return cachedSeq;
  }
  function nextSeqSync() {
    cachedSeq = currentSeqSync() + 1;
    writeMeta('seq', cachedSeq);
    return cachedSeq;
  }
  /** Reserve `count` sequence numbers at once; returns the last one. */
  function allocSeqSync(count) {
    cachedSeq = currentSeqSync() + Math.max(0, Number(count) || 0);
    writeMeta('seq', cachedSeq);
    return cachedSeq;
  }
  function putRecordSync(tbl, record) {
    const seq = nextSeqSync();
    db.prepare(`
      INSERT INTO records (tbl, id, school_id, updated_at, deleted_at, last_seq, data)
      VALUES (?, ?, ?, ?, ?, ?, ?)
      ON CONFLICT(tbl, id) DO UPDATE SET
        school_id = excluded.school_id, updated_at = excluded.updated_at,
        deleted_at = excluded.deleted_at, last_seq = excluded.last_seq, data = excluded.data
    `).run(tbl, record.id, record.school_id ?? null, record.updated_at, record.deleted_at ?? null, seq, JSON.stringify(record));
    return seq;
  }

  const store = {
    // ---- meta + sequence ----
    getMeta(key, fallback = null) { return run(() => readMeta(key, fallback)); },
    setMeta(key, value) { return run(() => writeMeta(key, value)); },
    currentSeq() { return run(() => currentSeqSync()); },
    nextSeq() { return run(() => nextSeqSync()); },

    // ---- records ----
    getRecord(tbl, id) {
      return run(() => {
        const row = db.prepare('SELECT data FROM records WHERE tbl = ? AND id = ?').get(tbl, id);
        return row ? JSON.parse(row.data) : null;
      });
    },
    putRecord(tbl, record) { return run(() => putRecordSync(tbl, record)); },
    allocSeq(count) { return run(() => allocSeqSync(count)); },
    getRecords(tbl, ids) {
      return run(() => {
        if (!ids || ids.length === 0) return [];
        const out = [];
        for (let i = 0; i < ids.length; i += 400) { // keep the SQL small; SQLite caps bound params
          const chunk = ids.slice(i, i + 400);
          const marks = chunk.map(() => '?').join(', ');
          const rows = db.prepare(`SELECT data FROM records WHERE tbl = ? AND id IN (${marks})`).all(tbl, ...chunk);
          for (const r of rows) out.push(JSON.parse(r.data));
        }
        return out;
      });
    },
    putRecords(tbl, records) {
      return run(() => {
        if (!records || records.length === 0) return [];
        const stmt = db.prepare(`
          INSERT INTO records (tbl, id, school_id, updated_at, deleted_at, last_seq, data)
          VALUES (?, ?, ?, ?, ?, ?, ?)
          ON CONFLICT(tbl, id) DO UPDATE SET
            school_id = excluded.school_id, updated_at = excluded.updated_at,
            deleted_at = excluded.deleted_at, last_seq = excluded.last_seq, data = excluded.data
        `);
        const endSeq = allocSeqSync(records.length);
        const firstSeq = endSeq - records.length + 1;
        const out = [];
        records.forEach((record, i) => {
          const seq = firstSeq + i;
          stmt.run(tbl, record.id, record.school_id ?? null, record.updated_at, record.deleted_at ?? null, seq, JSON.stringify(record));
          out.push({ id: record.id, seq });
        });
        return out;
      });
    },
    listRecords(tbl, { schoolId } = {}) {
      return run(() => {
        const rows = schoolId
          ? db.prepare('SELECT data FROM records WHERE tbl = ? AND (school_id = ? OR school_id IS NULL)').all(tbl, schoolId)
          : db.prepare('SELECT data FROM records WHERE tbl = ?').all(tbl);
        return rows.map((r) => JSON.parse(r.data));
      });
    },
    recordsAfter(seq, limit = 400) {
      return run(() => db.prepare('SELECT tbl, id, data, last_seq FROM records WHERE last_seq > ? ORDER BY last_seq ASC LIMIT ?')
        .all(seq, limit)
        .map((r) => ({ tbl: r.tbl, id: r.id, data: JSON.parse(r.data), seq: Number(r.last_seq) })));
    },
    deleteRecord(tbl, id) {
      return run(() => { db.prepare('DELETE FROM records WHERE tbl = ? AND id = ?').run(tbl, id); });
    },

    // ---- sessions ----
    insertSession({ tokenHash, userId, schoolId, createdAt, expiresAt }) {
      return run(() => {
        db.prepare('INSERT INTO sessions (token_hash, user_id, school_id, created_at, expires_at) VALUES (?, ?, ?, ?, ?)')
          .run(tokenHash, userId, schoolId ?? null, createdAt, expiresAt);
      });
    },
    getSessionRow(tokenHash) {
      return run(() => {
        const row = db.prepare('SELECT user_id, expires_at FROM sessions WHERE token_hash = ?').get(tokenHash);
        return row ? { user_id: row.user_id, expires_at: row.expires_at } : null;
      });
    },
    deleteSessionRow(tokenHash) {
      return run(() => { db.prepare('DELETE FROM sessions WHERE token_hash = ?').run(tokenHash); });
    },

    // ---- subscriptions ----
    getSubscriptionRow(schoolId) {
      return run(() => {
        const row = db.prepare('SELECT school_id, status, paid_until, updated_at FROM subscriptions WHERE school_id = ?').get(schoolId);
        return row ? { ...row, paid_until: row.paid_until == null ? null : Number(row.paid_until) } : null;
      });
    },
    upsertSubscription({ schoolId, status, paidUntil, updatedAt }) {
      return run(() => {
        db.prepare(`INSERT INTO subscriptions (school_id, status, paid_until, updated_at) VALUES (?, ?, ?, ?)
                    ON CONFLICT(school_id) DO UPDATE SET status = excluded.status, paid_until = excluded.paid_until, updated_at = excluded.updated_at`)
          .run(schoolId, status, paidUntil ?? null, updatedAt);
      });
    },
    allSubscriptions() {
      return run(() => db.prepare('SELECT school_id, status, paid_until, updated_at FROM subscriptions').all()
        .map((row) => ({ ...row, paid_until: row.paid_until == null ? null : Number(row.paid_until) })));
    },
    insertPayment(p) {
      return run(() => {
        db.prepare('INSERT INTO subscription_payments (id, school_id, amount, method, reference, months, recorded_by, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)')
          .run(p.id, p.school_id, p.amount, p.method, p.reference, p.months, p.recorded_by, p.created_at);
      });
    },
    listPayments(limit = 200) {
      return run(() => db.prepare('SELECT * FROM subscription_payments ORDER BY created_at DESC LIMIT ?').all(limit));
    },

    // ---- school backups (server-side snapshots, created by the weekly cron) ----
    insertBackup(b) {
      return run(() => {
        db.prepare('INSERT INTO school_backups (id, school_id, created_at, record_count, size, data) VALUES (?, ?, ?, ?, ?, ?)')
          .run(b.id, b.school_id, b.created_at, b.record_count, b.size, b.data);
      });
    },
    listBackups(schoolId = null) {
      return run(() => (schoolId
        ? db.prepare('SELECT id, school_id, created_at, record_count, size FROM school_backups WHERE school_id = ? ORDER BY created_at DESC').all(schoolId)
        : db.prepare('SELECT id, school_id, created_at, record_count, size FROM school_backups ORDER BY created_at DESC').all()));
    },
    getBackup(id) {
      return run(() => {
        const row = db.prepare('SELECT id, school_id, created_at, record_count, size, data FROM school_backups WHERE id = ?').get(id);
        return row || null;
      });
    },
    deleteBackup(id) {
      return run(() => { db.prepare('DELETE FROM school_backups WHERE id = ?').run(id); });
    },
    /** Keep only the newest `keep` backups of a school; returns how many were removed. */
    pruneBackups(schoolId, keep = 8) {
      return run(() => {
        const rows = db.prepare('SELECT id FROM school_backups WHERE school_id = ? ORDER BY created_at DESC').all(schoolId);
        const extra = rows.slice(Math.max(0, keep));
        for (const r of extra) db.prepare('DELETE FROM school_backups WHERE id = ?').run(r.id);
        return extra.length;
      });
    },

    // ---- server-only audit + notification events (never synced or included in backups) ----
    /** Insert once. Returns false for a duplicate id, which makes event dedupe safe across workers. */
    insertServerEvent(event) {
      return run(() => {
        const ts = event.created_at || new Date().toISOString();
        const result = db.prepare(`
          INSERT INTO server_events (id, kind, school_id, status, data, created_at, updated_at)
          VALUES (?, ?, ?, ?, ?, ?, ?)
          ON CONFLICT(id) DO NOTHING
        `).run(
          event.id, event.kind, event.school_id ?? null, event.status ?? null,
          JSON.stringify(eventData(event)), ts, event.updated_at || ts,
        );
        return result.changes > 0;
      });
    },
    getServerEvent(id) {
      return run(() => eventFromRow(db.prepare('SELECT * FROM server_events WHERE id = ?').get(id)));
    },
    listServerEvents({ kind = null, schoolId = null, status = null, limit = 100 } = {}) {
      return run(() => {
        const where = [];
        const params = [];
        if (kind) { where.push('kind = ?'); params.push(kind); }
        if (schoolId) { where.push('school_id = ?'); params.push(schoolId); }
        if (status) { where.push('status = ?'); params.push(status); }
        const sql = `SELECT * FROM server_events${where.length ? ` WHERE ${where.join(' AND ')}` : ''} ORDER BY created_at DESC LIMIT ?`;
        params.push(Math.max(1, Math.min(500, Number(limit) || 100)));
        return db.prepare(sql).all(...params).map(eventFromRow);
      });
    },
    updateServerEvent(id, patch) {
      return run(() => {
        const row = db.prepare('SELECT * FROM server_events WHERE id = ?').get(id);
        if (!row) return null;
        const current = eventFromRow(row);
        const updated = { ...current, ...patch, id, kind: current.kind, school_id: current.school_id, updated_at: new Date().toISOString() };
        db.prepare(`UPDATE server_events SET status = ?, data = ?, updated_at = ? WHERE id = ?`)
          .run(updated.status ?? null, JSON.stringify(eventData(updated)), updated.updated_at, id);
        return eventFromRow(db.prepare('SELECT * FROM server_events WHERE id = ?').get(id));
      });
    },

    // ---- transactions ----
    tx(fn) {
      return run(async () => {
        db.exec('BEGIN');
        depth++;
        try {
          const out = await fn();
          db.exec('COMMIT');
          return out;
        } catch (err) {
          db.exec('ROLLBACK');
          throw err;
        } finally {
          depth--;
        }
      });
    },

    close() { return run(() => { db.close(); }); },
  };

  return store;
}
