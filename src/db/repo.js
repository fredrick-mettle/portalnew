// Repository helpers: every write goes to IndexedDB first, then is queued in the outbox.
import { db } from './db.js';

export const TABLES = [
  'schools', 'users', 'academicYears', 'terms', 'classes', 'subjects', 'classSubjects',
  'teachingAssignments', 'students', 'enrollments', 'scoreEntries', 'reportComments',
  'attendance', 'feeStructures', 'payments', 'messageTemplates', 'messageLogs',
  'timetableSlots', 'settings',
];

export function uuid() {
  if (globalThis.crypto?.randomUUID) return globalThis.crypto.randomUUID();
  // Fallback UUID v4 (very old browsers)
  return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, (c) => {
    const r = (Math.random() * 16) | 0;
    const v = c === 'x' ? r : (r & 0x3) | 0x8;
    return v.toString(16);
  });
}

export function nowISO() {
  return new Date().toISOString();
}

export async function getMeta(key, fallback = null) {
  const row = await db.meta.get(key);
  return row ? row.value : fallback;
}

export async function setMeta(key, value) {
  await db.meta.put({ key, value });
  return value;
}

let cachedDeviceId = null;
/** Test helper: forget the cached device id (used when a test simulates another device). */
export function resetDeviceIdCache() {
  cachedDeviceId = null;
}

export async function getDeviceId() {
  if (cachedDeviceId) return cachedDeviceId;
  let id = await getMeta('device_id');
  if (!id) {
    id = `dev_${uuid()}`;
    await setMeta('device_id', id);
  }
  cachedDeviceId = id;
  return id;
}

/** Build a fresh record with all base fields. */
export async function newRecord(schoolId, fields = {}) {
  const ts = nowISO();
  const device_id = await getDeviceId();
  return {
    id: uuid(),
    school_id: schoolId ?? null,
    created_at: ts,
    updated_at: ts,
    deleted_at: null,
    device_id,
    ...fields,
  };
}

/** Queue a record to be pushed on the next sync. */
export async function enqueue(table, recordId, op = 'put') {
  // The demo school is sample data kept on this device only: never queue it for the server.
  const demoId = await getMeta('demo_school_id', null);
  if (demoId) {
    const rec = await db.table(table).get(recordId);
    if (rec && rec.school_id === demoId) return;
  }
  await db.outbox.add({ table, record_id: recordId, op, created_at: nowISO() });
}

/** Create a new record, save it locally and queue it for sync. */
export async function create(table, schoolId, fields = {}) {
  const record = await newRecord(schoolId, fields);
  await db.table(table).put(record);
  await enqueue(table, record.id, 'put');
  return record;
}

/** Update an existing record (by id) and queue it for sync. */
export async function update(table, id, patch = {}) {
  const existing = await db.table(table).get(id);
  if (!existing) throw new Error(`${table} record not found: ${id}`);
  const updated = { ...existing, ...patch, id, updated_at: nowISO(), device_id: await getDeviceId() };
  await db.table(table).put(updated);
  await enqueue(table, id, 'put');
  return updated;
}

/** Put a full record (e.g. imported) and queue it. */
export async function put(table, record) {
  await db.table(table).put(record);
  await enqueue(table, record.id, 'put');
  return record;
}

/** Soft delete: sets deleted_at, never removes rows, so deletions sync. */
export async function softDelete(table, id) {
  const existing = await db.table(table).get(id);
  if (!existing) return null;
  const ts = nowISO();
  const deleted = { ...existing, deleted_at: ts, updated_at: ts, device_id: await getDeviceId() };
  await db.table(table).put(deleted);
  await enqueue(table, id, 'delete');
  return deleted;
}

/** Restore a soft-deleted record. */
export async function restore(table, id) {
  return update(table, id, { deleted_at: null });
}

/** Live (not deleted) rows for a table, optionally filtered. */
export async function liveRows(table, filter = {}) {
  const rows = await db.table(table).toArray();
  return rows.filter((r) => {
    if (r.deleted_at) return false;
    for (const [k, v] of Object.entries(filter)) {
      if (r[k] !== v) return false;
    }
    return true;
  });
}

export async function getSetting(schoolId, key, fallback = null) {
  const id = `${schoolId}:${key}`;
  const row = await db.settings.get(id);
  if (!row || row.deleted_at) return fallback;
  return row.value ?? fallback;
}

export async function saveSetting(schoolId, key, value) {
  const id = `${schoolId}:${key}`;
  const existing = await db.settings.get(id);
  const device_id = await getDeviceId();
  const ts = nowISO();
  const record = existing
    ? { ...existing, value, updated_at: ts, deleted_at: null, device_id }
    : { id, school_id: schoolId, key, value, created_at: ts, updated_at: ts, deleted_at: null, device_id };
  await db.settings.put(record);
  await enqueue('settings', id, 'put');
  return record;
}

/**
 * Factory-reset this device: erase every local record, the outbox, the conflict log and all
 * cached logins/meta. The server and other devices are NOT touched — afterwards the device
 * gets a fresh device id and signs in again to pull the school's data back down. Used when a
 * device holds old data that should never be pushed to the database.
 */
export async function resetLocalDevice() {
  await db.transaction('rw', db.tables, async () => {
    for (const table of db.tables) await table.clear();
  });
  cachedDeviceId = null;
}
