// Sync endpoint: one request pushes local changes and pulls remote changes.
// Last-write-wins on updated_at; records are soft-deleted with deleted_at.
// Pulls are paged (see PULL_LIMIT) so large first syncs (e.g. many student photos)
// stay under serverless request/response size limits: the response repeats the
// cursor to send again, and also returns the latest cursor as `head`.
import { Router } from 'express';
import { currentSeq, getRecord, getRecords, putRecord, putRecords, recordsAfter, tx } from '../db.js';
import { buildScope, canPushRecord, canSeeRecord, redactForUser } from '../scope.js';
import { canSync, tablesForUser } from '../../src/sync/scope.js';
import { sameContent } from '../../src/sync/merge.js';
import { requireAuth, wrap } from '../middleware.js';
import { refreshSubscription } from '../auth.js';
import { recordAudit } from '../audit.js';
import { queueFromSyncChanges } from '../notifications.js';

export const syncRouter = Router();

const MAX_BATCH = 2000;            // max records pushed per table per request
const PULL_ROWS = 300;             // max rows scanned per pull page
const PULL_BYTES = 3_000_000;      // soft cap on records returned per pull page (serverless limits)

function isRecordShape(r) {
  return r && typeof r === 'object'
    && typeof r.id === 'string' && r.id.length > 0 && r.id.length <= 100
    && typeof r.updated_at === 'string' && !Number.isNaN(Date.parse(r.updated_at))
    && typeof r.created_at === 'string'
    && (r.deleted_at === null || r.deleted_at === undefined || typeof r.deleted_at === 'string');
}

/** Settings record id for a device's last-sync marker (kept within the 100-char id limit). */
function syncMarkerId(schoolId, deviceId) {
  const raw = `${schoolId}:_last_sync:${deviceId}`;
  if (raw.length <= 100) return raw;
  let h = 5381;
  for (let i = 0; i < deviceId.length; i++) h = ((h * 33) ^ deviceId.charCodeAt(i)) >>> 0;
  return `${schoolId}:_last_sync:${h.toString(16)}`;
}

/**
 * Remember when this device last synced (Super Admin panel reads these markers:
 * "Synced 5m ago", active devices, schools synced in the last 24h).
 */
async function touchLastSync(schoolId, deviceId) {
  const id = syncMarkerId(schoolId, deviceId);
  const prev = await getRecord('settings', id);
  const lastMs = prev?.value?.at ? Date.parse(prev.value.at) : NaN;
  // Devices sync every 45 s; one marker write per minute is plenty for the Super Admin panel.
  if (Number.isFinite(lastMs) && Date.now() - lastMs < 60_000) return;
  const ts = new Date().toISOString();
  await putRecord('settings', {
    id, school_id: schoolId, key: '_last_sync',
    value: { at: ts, device_id: deviceId },
    created_at: prev?.created_at || ts, updated_at: ts, deleted_at: null,
    device_id: deviceId,
  });
}

export async function handleSync(user, body) {
  if (!canSync(user)) return { status: 403, body: { error: 'This account cannot sync.' } };
  const deviceId = String(body?.device_id || '').slice(0, 100);
  const since = Number.isFinite(Number(body?.since)) ? Math.max(0, Number(body.since)) : 0;
  const changes = body?.changes && typeof body.changes === 'object' ? body.changes : {};
  const allowedTables = new Set(tablesForUser(user));
  const scope = await buildScope(user);

  const applied = [];
  const rejected = [];
  const conflicts = [];
  const notificationRecords = { terms: [], scoreEntries: [], payments: [], settings: [] };

  await tx(async () => {
    for (const [tbl, records] of Object.entries(changes)) {
      if (!allowedTables.has(tbl)) {
        for (const r of Array.isArray(records) ? records : []) rejected.push({ table: tbl, id: r?.id, reason: 'not_allowed' });
        continue;
      }
      const list = Array.isArray(records) ? records.slice(0, MAX_BATCH) : [];
      // Validate and normalise the whole batch first, so the server copies can be read in one query.
      const valid = [];
      for (const incoming of list) {
        if (!isRecordShape(incoming)) { rejected.push({ table: tbl, id: incoming?.id ?? null, reason: 'bad_record' }); continue; }
        const record = { ...incoming, updated_at: new Date(incoming.updated_at).toISOString(), created_at: new Date(incoming.created_at).toISOString() };
        if (record.deleted_at) record.deleted_at = new Date(record.deleted_at).toISOString();
        if (user.role !== 'super_admin') record.school_id = record.school_id ?? user.school_id;
        if (!canPushRecord(user, scope, tbl, record)) { rejected.push({ table: tbl, id: record.id, reason: 'not_allowed' }); continue; }
        // Sync activity markers are written by the server only (see touchLastSync).
        if (tbl === 'settings' && record.key === '_last_sync') continue;
        valid.push(record);
      }
      if (valid.length === 0) continue;

      // One query reads every existing server copy, then one batched upsert stores the winners.
      // (A record per record round trip was too slow: a big outbox exceeded the client timeout,
      // so the same batch was retried again and again.)
      const existingList = await getRecords(tbl, valid.map((r) => r.id));
      const existingById = new Map((existingList || []).filter(Boolean).map((r) => [r.id, r]));

      // Dedupe by id (last one wins) so one upsert statement never touches a row twice.
      const winners = new Map();
      for (const record of valid) {
        const existing = existingById.get(record.id);
        if (existing) {
          const existingMs = Date.parse(existing.updated_at);
          const incomingMs = Date.parse(record.updated_at);
          if (existingMs > incomingMs) {
            // Server copy is newer: keep it and tell the client which version won.
            conflicts.push({ table: tbl, record_id: record.id, winner: 'remote', local: record, remote: existing });
            rejected.push({ table: tbl, id: record.id, reason: 'older', winner: existing });
            continue;
          }
          // The same version is already stored (a retry after a dropped response, say):
          // nothing to do — skipping keeps the sequence counter from climbing.
          if (existingMs === incomingMs && sameContent(existing, record)) continue;
        }
        winners.set(record.id, record);
      }
      if (winners.size === 0) continue;
      const written = await putRecords(tbl, [...winners.values()]);
      for (const w of written) {
        applied.push({ table: tbl, id: w.id, seq: w.seq });
        if (notificationRecords[tbl]) notificationRecords[tbl].push(winners.get(w.id));
      }
    }
  });

  if (user.school_id && applied.length) {
    const tables = {};
    for (const item of applied) tables[item.table] = (tables[item.table] || 0) + 1;
    await recordAudit({ user, action: 'sync.records', details: { tables } });
    try {
      await queueFromSyncChanges(user.school_id, notificationRecords);
    } catch (err) {
      // A messaging/queue problem must never undo or block school data synchronization.
      console.error('[notifications] queue after sync failed:', err?.message || err);
      await recordAudit({ user, action: 'notification.queue_failed', status: 'failed' });
    }
  }

  if (user.school_id && deviceId) {
    try { await touchLastSync(user.school_id, deviceId); } catch { /* activity stats must never break a sync */ }
  }

  // Pull everything changed since the client's last cursor (cursor 0 = first sync: pull all),
  // one page at a time. A page is capped by rows and by bytes (records carry photos), so the
  // response stays under serverless size limits. Records written by this device and records
  // just applied are skipped, but their seq still advances the cursor.
  const head = await currentSeq();
  const page = await recordsAfter(since, PULL_ROWS + 1);
  const moreRows = page.length > PULL_ROWS;
  const candidates = moreRows ? page.slice(0, PULL_ROWS) : page;

  const tables = {};
  const seenIds = new Set(applied.map((a) => `${a.table}:${a.id}`));
  let maxSeq = since;
  let bytes = 0;
  let sent = 0;
  let stoppedEarly = false;
  for (const row of candidates) {
    const record = row.data;
    const size = record ? JSON.stringify(record).length : 0;
    if (sent > 0 && bytes + size > PULL_BYTES) { stoppedEarly = true; break; }
    maxSeq = Math.max(maxSeq, row.seq);
    if (!allowedTables.has(row.tbl)) continue;
    if (!record || !record.id) continue;
    if (deviceId && record.device_id === deviceId) continue; // don't echo the client's own writes
    if (row.tbl === 'settings' && record.key === '_last_sync') continue; // server-side activity marker, nothing for devices to store
    if (seenIds.has(`${row.tbl}:${record.id}`)) continue;
    if (!canSeeRecord(user, scope, row.tbl, record)) continue;
    if (!tables[row.tbl]) tables[row.tbl] = [];
    tables[row.tbl].push(redactForUser(user, row.tbl, record));
    bytes += size;
    sent++;
  }
  const more = moreRows || stoppedEarly;

  const subscription = user.school_id ? await refreshSubscription(user.school_id) : null;
  return {
    status: 200,
    body: {
      server_time: new Date().toISOString(),
      cursor: maxSeq,
      head,
      has_more: more,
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
    return res.json({ server_time: new Date().toISOString(), cursor: await currentSeq(), head: await currentSeq(), has_more: false, applied: [], rejected: [], conflicts: [], tables: {} });
  }
  const result = await handleSync(req.user, req.body || {});
  res.status(result.status).json(result.body);
}));
