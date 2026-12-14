// Sync endpoint: one request pushes local changes and pulls remote changes.
// Last-write-wins on updated_at; records are soft-deleted with deleted_at.
import { Router } from 'express';
import { db, currentSeq, getRecord, putRecord, tx } from '../db.js';
import { buildScope, canPushRecord, canSeeRecord, redactForUser } from '../scope.js';
import { canSync, tablesForUser } from '../../src/sync/scope.js';
import { requireAuth, wrap } from '../middleware.js';
import { refreshSubscription } from '../auth.js';

export const syncRouter = Router();

const MAX_BATCH = 2000;

function isRecordShape(r) {
  return r && typeof r === 'object'
    && typeof r.id === 'string' && r.id.length > 0 && r.id.length <= 100
    && typeof r.updated_at === 'string' && !Number.isNaN(Date.parse(r.updated_at))
    && typeof r.created_at === 'string'
    && (r.deleted_at === null || r.deleted_at === undefined || typeof r.deleted_at === 'string');
}

export function handleSync(user, body) {
  if (!canSync(user)) return { status: 403, body: { error: 'This account cannot sync.' } };
  const deviceId = String(body?.device_id || '').slice(0, 100);
  const since = Number.isFinite(Number(body?.since)) ? Math.max(0, Number(body.since)) : 0;
  const changes = body?.changes && typeof body.changes === 'object' ? body.changes : {};
  const allowedTables = new Set(tablesForUser(user));
  const scope = buildScope(user);

  const applied = [];
  const rejected = [];
  const conflicts = [];

  tx(() => {
    for (const [tbl, records] of Object.entries(changes)) {
      if (!allowedTables.has(tbl)) {
        for (const r of Array.isArray(records) ? records : []) rejected.push({ table: tbl, id: r?.id, reason: 'not_allowed' });
        continue;
      }
      const list = Array.isArray(records) ? records.slice(0, MAX_BATCH) : [];
      for (const incoming of list) {
        if (!isRecordShape(incoming)) { rejected.push({ table: tbl, id: incoming?.id ?? null, reason: 'bad_record' }); continue; }
        const record = { ...incoming, updated_at: new Date(incoming.updated_at).toISOString(), created_at: new Date(incoming.created_at).toISOString() };
        if (record.deleted_at) record.deleted_at = new Date(record.deleted_at).toISOString();
        if (user.role !== 'super_admin') record.school_id = record.school_id ?? user.school_id;
        if (!canPushRecord(user, scope, tbl, record)) { rejected.push({ table: tbl, id: record.id, reason: 'not_allowed' }); continue; }

        const existing = getRecord(tbl, record.id);
        if (existing) {
          const existingMs = Date.parse(existing.updated_at);
          const incomingMs = Date.parse(record.updated_at);
          if (existingMs > incomingMs) {
            // Server copy is newer: keep it and tell the client which version won.
            conflicts.push({ table: tbl, record_id: record.id, winner: 'remote', local: record, remote: existing });
            rejected.push({ table: tbl, id: record.id, reason: 'older', winner: existing });
            continue;
          }
        }
        putRecord(tbl, record);
        applied.push({ table: tbl, id: record.id, seq: currentSeq() });
      }
    }
  });

  // Pull everything changed since the client's last cursor (cursor 0 = first sync: pull all).
  // Records written by this device and records just applied are skipped below.
  const cursor = currentSeq();
  const rows = db.prepare('SELECT tbl, data FROM records WHERE last_seq > ? ORDER BY last_seq ASC').all(since);

  const tables = {};
  const seenIds = new Set(applied.map((a) => `${a.table}:${a.id}`));
  for (const row of rows) {
    if (!allowedTables.has(row.tbl)) continue;
    const record = JSON.parse(row.data);
    if (deviceId && record.device_id === deviceId) continue; // don't echo the client's own writes
    if (seenIds.has(`${row.tbl}:${record.id}`)) continue;
    if (!canSeeRecord(user, scope, row.tbl, record)) continue;
    if (!tables[row.tbl]) tables[row.tbl] = [];
    tables[row.tbl].push(redactForUser(user, row.tbl, record));
  }

  const subscription = user.school_id ? refreshSubscription(user.school_id) : null;
  return {
    status: 200,
    body: {
      server_time: new Date().toISOString(),
      cursor,
      applied_count: applied.length,
      applied,
      rejected,
      conflicts,
      tables,
      subscription,
    },
  };
}

syncRouter.post('/', requireAuth, wrap(async (req, res) => {
  if (req.user.role === 'super_admin') {
    return res.json({ server_time: new Date().toISOString(), cursor: currentSeq(), applied: [], rejected: [], conflicts: [], tables: {} });
  }
  const result = handleSync(req.user, req.body || {});
  res.status(result.status).json(result.body);
}));
