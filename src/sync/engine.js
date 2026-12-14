// Sync engine: pushes outbox changes, pulls remote changes, merges with last-write-wins,
// and logs conflicts. Runs in the browser against IndexedDB.
import { db } from '../db/db.js';
import { getDeviceId, getMeta, setMeta, nowISO } from '../db/repo.js';
import { api } from './api.js';
import { sameContent } from './merge.js';
import { SYNC_TABLES } from '../../shared/constants.js';

let running = null;
const listeners = new Set();

export function onSyncEvent(fn) {
  listeners.add(fn);
  return () => listeners.delete(fn);
}

function emit(event) {
  for (const fn of listeners) {
    try { fn(event); } catch { /* listener errors must not break sync */ }
  }
}

export function isSyncing() {
  return running !== null;
}

export async function getSession() {
  return getMeta('session', null);
}

export async function setSession(session) {
  await setMeta('session', session);
}

export async function clearSession() {
  await setMeta('session', null);
  await setMeta('active_user_id', null);
}

/** Records currently waiting in the outbox, with their pending table names. */
export async function outboxSummary() {
  const rows = await db.outbox.toArray();
  const counts = {};
  for (const r of rows) counts[r.table] = (counts[r.table] || 0) + 1;
  return { total: rows.length, counts };
}

async function buildChanges() {
  const entries = await db.outbox.toArray();
  const byTable = {};
  for (const entry of entries) {
    if (!SYNC_TABLES.includes(entry.table)) { await db.outbox.delete(entry.seq); continue; }
    if (!byTable[entry.table]) byTable[entry.table] = new Set();
    byTable[entry.table].add(entry.record_id);
  }
  const changes = {};
  for (const [table, ids] of Object.entries(byTable)) {
    const records = [];
    for (const id of ids) {
      const rec = await db.table(table).get(id);
      if (rec) records.push(rec);
    }
    changes[table] = records;
  }
  return { changes, lastSeq: entries.length ? Math.max(...entries.map((e) => e.seq)) : 0 };
}

async function applyRemote(tables, pendingByTable) {
  const stats = { applied: 0, keptLocal: 0, conflicts: 0 };
  for (const [table, records] of Object.entries(tables || {})) {
    if (!SYNC_TABLES.includes(table) || !Array.isArray(records)) continue;
    for (const remote of records) {
      if (!remote || !remote.id) continue;
      const local = await db.table(table).get(remote.id);
      if (!local) {
        await db.table(table).put(remote);
        stats.applied++;
        continue;
      }
      if (sameContent(local, remote)) continue;

      const localMs = Date.parse(local.updated_at) || 0;
      const remoteMs = Date.parse(remote.updated_at) || 0;
      const localPending = pendingByTable[table]?.has(local.id);

      if (remoteMs > localMs) {
        if (localPending) {
          // Both sides changed the same record: log the conflict, remote wins (newer).
          await db.conflicts.add({
            table, record_id: remote.id, winner: 'remote',
            local, remote, resolved_at: nowISO(),
            note: 'Both this device and another device changed this record. The newer version was kept.',
          });
          stats.conflicts++;
        }
        await db.table(table).put(remote);
        stats.applied++;
      } else if (localMs > remoteMs) {
        // Local is newer: keep it and make sure it gets pushed next time.
        if (!localPending) {
          await db.outbox.add({ table, record_id: local.id, op: local.deleted_at ? 'delete' : 'put', created_at: nowISO() });
        }
        stats.keptLocal++;
      }
      // Equal timestamps with different content: keep local, no conflict noise.
    }
  }
  return stats;
}

/**
 * Run one full sync cycle. Safe to call often: concurrent calls share the same promise.
 * Returns { ok, pushed, pulled, applied, conflicts, cursor, error? }.
 */
export async function syncNow({ force = false } = {}) {
  if (running) return running;
  running = (async () => {
    try {
      const session = await getSession();
      if (!session?.token || !session?.user) return { ok: false, skipped: true, error: 'Not signed in.' };
      if (!force && navigator.onLine === false) return { ok: false, offline: true, error: 'Offline.' };

      emit({ type: 'start' });
      const device_id = await getDeviceId();
      const cursor = Number(await getMeta('sync_cursor', 0)) || 0;
      const { changes, lastSeq } = await buildChanges();

      const pendingByTable = {};
      for (const [table, records] of Object.entries(changes)) {
        pendingByTable[table] = new Set(records.map((r) => r.id));
      }

      const res = await api('/sync', {
        method: 'POST',
        token: session.token,
        body: { device_id, since: cursor, changes },
      });

      const stats = await applyRemote(res.tables, pendingByTable);

      // Log server-side rejections where the server copy won.
      for (const c of res.conflicts || []) {
        await db.conflicts.add({
          table: c.table, record_id: c.record_id, winner: 'remote',
          local: c.local, remote: c.remote, resolved_at: nowISO(),
          note: 'The server had a newer version of this record. The newer version was kept.',
        });
        stats.conflicts++;
      }

      // Clear pushed outbox entries (only those that existed when we started).
      const entries = await db.outbox.toArray();
      await db.outbox.bulkDelete(entries.filter((e) => e.seq <= lastSeq).map((e) => e.seq));

      await setMeta('sync_cursor', res.cursor ?? cursor);
      await setMeta('last_sync_at', nowISO());

      if (res.subscription) {
        const prev = (await getMeta('subscription', null)) || {};
        await setMeta('subscription', {
          status: res.subscription.status,
          paid_until: res.subscription.paid_until,
          last_checked_at: Date.now(),
          trial: res.subscription.status === 'trial',
          previous_status: prev.status ?? null,
        });
      }

      const result = {
        ok: true,
        pushed: Object.values(changes).reduce((a, list) => a + list.length, 0),
        applied: stats.applied,
        keptLocal: stats.keptLocal,
        conflicts: stats.conflicts,
        cursor: res.cursor,
        serverTime: res.server_time,
      };
      emit({ type: 'done', result });
      return result;
    } catch (err) {
      if (err.status === 401) {
        // Token expired: mark session as needing online sign-in but keep local data.
        const session = await getSession();
        if (session) await setSession({ ...session, token: null, expired: true });
      }
      const result = { ok: false, error: err.message || 'Sync failed.', status: err.status };
      emit({ type: 'error', result });
      return result;
    } finally {
      running = null;
    }
  })();
  return running;
}

/** Push a single record immediately if online (used after critical edits). */
export function requestSync() {
  if (typeof navigator !== 'undefined' && navigator.onLine === false) return Promise.resolve({ ok: false, offline: true });
  return syncNow();
}
