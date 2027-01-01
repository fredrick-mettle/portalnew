// Postgres storage for the API (Supabase), used by the Vercel function in api/index.js.
// Same interface as storeSqlite.js. It talks to Supabase's transaction pooler, so it keeps
// a tiny pool (1 connection per instance) and binds one client to each transaction.
import pg from 'pg';
import { AsyncLocalStorage } from 'node:async_hooks';

const { Pool } = pg;

// pg_advisory_xact_lock serializes schema creation when several cold starts race;
// all statements in one simple query run as a single implicit transaction.
const SCHEMA = `
SELECT pg_advisory_xact_lock(987654321);
CREATE TABLE IF NOT EXISTS records (
  tbl TEXT NOT NULL,
  id TEXT NOT NULL,
  school_id TEXT,
  updated_at TEXT NOT NULL,
  deleted_at TEXT,
  last_seq BIGINT NOT NULL DEFAULT 0,
  data JSONB NOT NULL,
  PRIMARY KEY (tbl, id)
);
CREATE INDEX IF NOT EXISTS idx_records_seq ON records(last_seq);
CREATE INDEX IF NOT EXISTS idx_records_tbl_school ON records(tbl, school_id);
CREATE TABLE IF NOT EXISTS server_meta (
  key TEXT PRIMARY KEY,
  value JSONB,
  seq BIGINT NOT NULL DEFAULT 0
);
CREATE TABLE IF NOT EXISTS sessions (
  token_hash TEXT PRIMARY KEY,
  user_id TEXT NOT NULL,
  school_id TEXT,
  created_at TIMESTAMPTZ NOT NULL,
  expires_at TIMESTAMPTZ NOT NULL
);
CREATE TABLE IF NOT EXISTS subscriptions (
  school_id TEXT PRIMARY KEY,
  status TEXT NOT NULL DEFAULT 'trial',
  paid_until BIGINT,
  updated_at TIMESTAMPTZ NOT NULL
);
CREATE TABLE IF NOT EXISTS subscription_payments (
  id TEXT PRIMARY KEY,
  school_id TEXT NOT NULL,
  amount INTEGER NOT NULL,
  method TEXT,
  reference TEXT,
  months INTEGER NOT NULL DEFAULT 1,
  recorded_by TEXT,
  created_at TIMESTAMPTZ NOT NULL
);
CREATE TABLE IF NOT EXISTS school_backups (
  id TEXT PRIMARY KEY,
  school_id TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL,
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
  data JSONB NOT NULL,
  created_at TIMESTAMPTZ NOT NULL,
  updated_at TIMESTAMPTZ NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_server_events_query ON server_events(kind, school_id, created_at);
ALTER TABLE records ENABLE ROW LEVEL SECURITY;
ALTER TABLE server_meta ENABLE ROW LEVEL SECURITY;
ALTER TABLE sessions ENABLE ROW LEVEL SECURITY;
ALTER TABLE subscriptions ENABLE ROW LEVEL SECURITY;
ALTER TABLE subscription_payments ENABLE ROW LEVEL SECURITY;
ALTER TABLE school_backups ENABLE ROW LEVEL SECURITY;
ALTER TABLE server_events ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON records, server_meta, sessions, subscriptions, subscription_payments, school_backups, server_events FROM anon, authenticated;
INSERT INTO server_meta (key, value) VALUES ('seq', '0'::jsonb) ON CONFLICT (key) DO NOTHING;
`;

function toISO(value) {
  if (value == null) return null;
  return value instanceof Date ? value.toISOString() : String(value);
}

function eventData(event) {
  const { id, kind, school_id, status, created_at, updated_at, ...data } = event;
  return data;
}

function eventFromRow(row) {
  if (!row) return null;
  return {
    ...(typeof row.data === 'string' ? JSON.parse(row.data) : row.data),
    id: row.id,
    kind: row.kind,
    school_id: row.school_id,
    status: row.status,
    created_at: toISO(row.created_at),
    updated_at: toISO(row.updated_at),
  };
}

export function createPgStore({ connectionString }) {
  if (!connectionString) throw new Error('DATABASE_URL is not set.');
  // The ssl option below decides TLS; drop sslmode from the URL so pg does not warn about it.
  let cleaned = connectionString;
  try {
    const u = new URL(connectionString);
    u.searchParams.delete('sslmode');
    cleaned = u.toString();
  } catch { /* keep as given */ }
  const pool = new Pool({
    connectionString: cleaned,
    ssl: { rejectUnauthorized: false },
    max: 1,
    idleTimeoutMillis: 10000,
    connectionTimeoutMillis: 15000,
    allowExitOnIdle: true,
  });
  // Queries inside store.tx() run on the transaction's client; everything else uses the pool.
  const txClient = new AsyncLocalStorage();
  const q = () => txClient.getStore() || pool;

  const store = {
    /** Create tables if missing. Call once before serving. */
    async init() {
      const client = await pool.connect();
      try {
        await client.query(SCHEMA);
      } finally {
        client.release();
      }
    },

    // ---- meta + sequence ----
    async getMeta(key, fallback = null) {
      const res = await q().query('SELECT value FROM server_meta WHERE key = $1', [key]);
      return res.rows.length ? res.rows[0].value : fallback;
    },
    async setMeta(key, value) {
      await q().query(
        'INSERT INTO server_meta (key, value) VALUES ($1, $2::jsonb) ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value',
        [key, JSON.stringify(value ?? null)],
      );
    },
    async currentSeq() {
      const res = await q().query("SELECT seq FROM server_meta WHERE key = 'seq'");
      return res.rows.length ? Number(res.rows[0].seq) : 0;
    },
    async nextSeq() { return store.allocSeq(1); },
    /** Reserve `count` consecutive sequence numbers in one query; returns the last one used. */
    async allocSeq(count) {
      const n = Math.max(0, Number(count) || 0);
      if (n === 0) return store.currentSeq();
      const res = await q().query('UPDATE server_meta SET seq = seq + $1 WHERE key = \'seq\' RETURNING seq', [n]);
      if (res.rows.length) return Number(res.rows[0].seq);
      const ins = await q().query(
        "INSERT INTO server_meta (key, value, seq) VALUES ('seq', '0'::jsonb, $1) ON CONFLICT (key) DO UPDATE SET seq = server_meta.seq + $1 RETURNING seq",
        [n],
      );
      return Number(ins.rows[0].seq);
    },

    // ---- records ----
    async getRecord(tbl, id) {
      const res = await q().query('SELECT data FROM records WHERE tbl = $1 AND id = $2', [tbl, id]);
      return res.rows.length ? res.rows[0].data : null;
    },
    async putRecord(tbl, record) {
      const seq = await store.nextSeq();
      await q().query(`
        INSERT INTO records (tbl, id, school_id, updated_at, deleted_at, last_seq, data)
        VALUES ($1, $2, $3, $4, $5, $6, $7::jsonb)
        ON CONFLICT (tbl, id) DO UPDATE SET
          school_id = EXCLUDED.school_id, updated_at = EXCLUDED.updated_at,
          deleted_at = EXCLUDED.deleted_at, last_seq = EXCLUDED.last_seq, data = EXCLUDED.data
      `, [tbl, record.id, record.school_id ?? null, record.updated_at, record.deleted_at ?? null, seq, JSON.stringify(record)]);
      return seq;
    },
    /** Read several records of one table in a single query (missing ids are simply absent). */
    async getRecords(tbl, ids) {
      if (!ids || ids.length === 0) return [];
      const res = await q().query('SELECT data FROM records WHERE tbl = $1 AND id = ANY($2::text[])', [tbl, ids]);
      return res.rows.map((r) => r.data);
    },
    /**
     * Store many records of one table in a few queries: reserve a block of sequence numbers
     * once, then upsert in chunks (each chunk is one round trip). Returns [{ id, seq }].
     */
    async putRecords(tbl, records) {
      if (!records || records.length === 0) return [];
      const out = [];
      const CHUNK = 400; // 400 rows x 7 params = 2800 bind params per statement (Postgres max is 65535)
      for (let offset = 0; offset < records.length; offset += CHUNK) {
        const chunk = records.slice(offset, offset + CHUNK);
        const endSeq = await store.allocSeq(chunk.length);
        const firstSeq = endSeq - chunk.length + 1;
        const params = [];
        const tuples = chunk.map((record, i) => {
          const base = params.length;
          params.push(tbl, record.id, record.school_id ?? null, record.updated_at, record.deleted_at ?? null, firstSeq + i, JSON.stringify(record));
          return `($${base + 1}, $${base + 2}, $${base + 3}, $${base + 4}, $${base + 5}, $${base + 6}, $${base + 7}::jsonb)`;
        });
        await q().query(`
          INSERT INTO records (tbl, id, school_id, updated_at, deleted_at, last_seq, data)
          VALUES ${tuples.join(', ')}
          ON CONFLICT (tbl, id) DO UPDATE SET
            school_id = EXCLUDED.school_id, updated_at = EXCLUDED.updated_at,
            deleted_at = EXCLUDED.deleted_at, last_seq = EXCLUDED.last_seq, data = EXCLUDED.data
        `, params);
        chunk.forEach((record, i) => out.push({ id: record.id, seq: firstSeq + i }));
      }
      return out;
    },
    async listRecords(tbl, { schoolId } = {}) {
      const res = schoolId
        ? await q().query('SELECT data FROM records WHERE tbl = $1 AND (school_id = $2 OR school_id IS NULL)', [tbl, schoolId])
        : await q().query('SELECT data FROM records WHERE tbl = $1', [tbl]);
      return res.rows.map((r) => r.data);
    },
    async recordsAfter(seq, limit = 400) {
      const res = await q().query(
        'SELECT tbl, id, data, last_seq FROM records WHERE last_seq > $1 ORDER BY last_seq ASC LIMIT $2',
        [seq, limit],
      );
      return res.rows.map((r) => ({ tbl: r.tbl, id: r.id, data: r.data, seq: Number(r.last_seq) }));
    },
    async deleteRecord(tbl, id) {
      await q().query('DELETE FROM records WHERE tbl = $1 AND id = $2', [tbl, id]);
    },

    // ---- sessions ----
    async insertSession({ tokenHash, userId, schoolId, createdAt, expiresAt }) {
      await q().query(
        'INSERT INTO sessions (token_hash, user_id, school_id, created_at, expires_at) VALUES ($1, $2, $3, $4, $5)',
        [tokenHash, userId, schoolId ?? null, createdAt, expiresAt],
      );
    },
    async getSessionRow(tokenHash) {
      const res = await q().query('SELECT user_id, expires_at FROM sessions WHERE token_hash = $1', [tokenHash]);
      return res.rows.length ? { user_id: res.rows[0].user_id, expires_at: toISO(res.rows[0].expires_at) } : null;
    },
    async deleteSessionRow(tokenHash) {
      await q().query('DELETE FROM sessions WHERE token_hash = $1', [tokenHash]);
    },

    // ---- subscriptions ----
    async getSubscriptionRow(schoolId) {
      const res = await q().query('SELECT school_id, status, paid_until, updated_at FROM subscriptions WHERE school_id = $1', [schoolId]);
      if (!res.rows.length) return null;
      const row = res.rows[0];
      return { school_id: row.school_id, status: row.status, paid_until: row.paid_until == null ? null : Number(row.paid_until), updated_at: toISO(row.updated_at) };
    },
    async upsertSubscription({ schoolId, status, paidUntil, updatedAt }) {
      await q().query(`INSERT INTO subscriptions (school_id, status, paid_until, updated_at) VALUES ($1, $2, $3, $4)
                       ON CONFLICT (school_id) DO UPDATE SET status = EXCLUDED.status, paid_until = EXCLUDED.paid_until, updated_at = EXCLUDED.updated_at`,
        [schoolId, status, paidUntil ?? null, updatedAt]);
    },
    async allSubscriptions() {
      const res = await q().query('SELECT school_id, status, paid_until, updated_at FROM subscriptions');
      return res.rows.map((row) => ({ school_id: row.school_id, status: row.status, paid_until: row.paid_until == null ? null : Number(row.paid_until), updated_at: toISO(row.updated_at) }));
    },
    async insertPayment(p) {
      await q().query(
        'INSERT INTO subscription_payments (id, school_id, amount, method, reference, months, recorded_by, created_at) VALUES ($1, $2, $3, $4, $5, $6, $7, $8)',
        [p.id, p.school_id, p.amount, p.method, p.reference, p.months, p.recorded_by, p.created_at],
      );
    },
    async listPayments(limit = 200) {
      const res = await q().query('SELECT * FROM subscription_payments ORDER BY created_at DESC LIMIT $1', [limit]);
      return res.rows.map((row) => ({ ...row, amount: Number(row.amount), months: Number(row.months), created_at: toISO(row.created_at) }));
    },

    // ---- school backups (server-side snapshots, created by the weekly cron) ----
    async insertBackup(b) {
      await q().query(
        'INSERT INTO school_backups (id, school_id, created_at, record_count, size, data) VALUES ($1, $2, $3, $4, $5, $6)',
        [b.id, b.school_id, b.created_at, b.record_count, b.size, b.data],
      );
    },
    async listBackups(schoolId = null) {
      const res = schoolId
        ? await q().query('SELECT id, school_id, created_at, record_count, size FROM school_backups WHERE school_id = $1 ORDER BY created_at DESC', [schoolId])
        : await q().query('SELECT id, school_id, created_at, record_count, size FROM school_backups ORDER BY created_at DESC');
      return res.rows.map((row) => ({ ...row, record_count: Number(row.record_count), size: Number(row.size), created_at: toISO(row.created_at) }));
    },
    async getBackup(id) {
      const res = await q().query('SELECT id, school_id, created_at, record_count, size, data FROM school_backups WHERE id = $1', [id]);
      if (!res.rows.length) return null;
      const row = res.rows[0];
      return { ...row, record_count: Number(row.record_count), size: Number(row.size), created_at: toISO(row.created_at) };
    },
    async deleteBackup(id) {
      await q().query('DELETE FROM school_backups WHERE id = $1', [id]);
    },
    async pruneBackups(schoolId, keep = 8) {
      const res = await q().query('SELECT id FROM school_backups WHERE school_id = $1 ORDER BY created_at DESC', [schoolId]);
      const extra = res.rows.slice(Math.max(0, keep));
      for (const r of extra) await q().query('DELETE FROM school_backups WHERE id = $1', [r.id]);
      return extra.length;
    },

    // ---- server-only audit + notification events (never synced or included in backups) ----
    async insertServerEvent(event) {
      const ts = event.created_at || new Date().toISOString();
      const res = await q().query(`
        INSERT INTO server_events (id, kind, school_id, status, data, created_at, updated_at)
        VALUES ($1, $2, $3, $4, $5::jsonb, $6, $7)
        ON CONFLICT(id) DO NOTHING
      `, [event.id, event.kind, event.school_id ?? null, event.status ?? null, JSON.stringify(eventData(event)), ts, event.updated_at || ts]);
      return res.rowCount > 0;
    },
    async getServerEvent(id) {
      const res = await q().query('SELECT * FROM server_events WHERE id = $1', [id]);
      return eventFromRow(res.rows[0]);
    },
    async listServerEvents({ kind = null, schoolId = null, status = null, limit = 100 } = {}) {
      const where = [];
      const params = [];
      if (kind) { params.push(kind); where.push(`kind = $${params.length}`); }
      if (schoolId) { params.push(schoolId); where.push(`school_id = $${params.length}`); }
      if (status) { params.push(status); where.push(`status = $${params.length}`); }
      params.push(Math.max(1, Math.min(500, Number(limit) || 100)));
      const res = await q().query(`
        SELECT * FROM server_events${where.length ? ` WHERE ${where.join(' AND ')}` : ''}
        ORDER BY created_at DESC LIMIT $${params.length}
      `, params);
      return res.rows.map(eventFromRow);
    },
    async updateServerEvent(id, patch) {
      const current = await store.getServerEvent(id);
      if (!current) return null;
      const updated = { ...current, ...patch, id, kind: current.kind, school_id: current.school_id, updated_at: new Date().toISOString() };
      await q().query('UPDATE server_events SET status = $2, data = $3::jsonb, updated_at = $4 WHERE id = $1', [id, updated.status ?? null, JSON.stringify(eventData(updated)), updated.updated_at]);
      return store.getServerEvent(id);
    },

    // ---- transactions ----
    async tx(fn) {
      if (txClient.getStore()) return fn(); // nested call joins the outer transaction
      const client = await pool.connect();
      try {
        await client.query('BEGIN');
        const out = await txClient.run(client, fn);
        await client.query('COMMIT');
        return out;
      } catch (err) {
        try { await client.query('ROLLBACK'); } catch { /* connection already gone */ }
        throw err;
      } finally {
        client.release();
      }
    },

    async close() { await pool.end(); },
  };

  return store;
}
