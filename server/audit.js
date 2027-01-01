// Server-only audit trail. Audit events deliberately live in server_events, not in the
// syncable records tables: they must not be pulled into a device or included in a school backup.
import crypto from 'node:crypto';
import { getStore } from './db.js';

/**
 * Record an action without putting sensitive record contents in the log.
 * Audit failures are logged but never prevent the underlying security operation.
 */
export async function recordAudit({ user = null, schoolId = null, action, status = 'success', details = {} } = {}) {
  const ts = new Date().toISOString();
  const event = {
    id: crypto.randomUUID(),
    kind: 'audit',
    school_id: schoolId ?? user?.school_id ?? null,
    status,
    action: String(action || 'unknown'),
    actor_id: user?.id || null,
    actor_role: user?.role || null,
    actor_name: user?.name || null,
    details: details && typeof details === 'object' ? details : {},
    created_at: ts,
    updated_at: ts,
  };
  try {
    await (await getStore()).insertServerEvent(event);
  } catch (err) {
    console.error('[audit] could not write event:', err?.message || err);
  }
  return event;
}

export async function listAudit({ schoolId = null, limit = 100 } = {}) {
  return (await getStore()).listServerEvents({ kind: 'audit', schoolId, limit });
}
