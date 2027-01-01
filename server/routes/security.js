// Authenticated security, audit, notification and platform monitoring endpoints.
import { Router } from 'express';
import { getStore, getRecord, listRecords } from '../db.js';
import { requireAuth, requireRole, wrap } from '../middleware.js';
import { listAudit, recordAudit } from '../audit.js';
import {
  processNotificationQueue, providerConfigured, queueResultNotifications, retryNotification,
} from '../notifications.js';

export const securityRouter = Router();
export const notificationCronRouter = Router();

const NOTIFICATION_ROLES = ['school_admin', 'headteacher', 'accountant'];
const ADMIN_ROLES = ['school_admin', 'headteacher'];

securityRouter.get('/audit', requireAuth, requireRole(...ADMIN_ROLES), wrap(async (req, res) => {
  if (!req.user.school_id) return res.status(400).json({ error: 'No school on this account.' });
  const events = await listAudit({ schoolId: req.user.school_id, limit: Math.min(200, Number(req.query.limit) || 100) });
  res.json({ events });
}));

securityRouter.get('/admin/audit', requireAuth, requireRole('super_admin'), wrap(async (req, res) => {
  const schoolId = req.query.school_id ? String(req.query.school_id) : null;
  const events = await listAudit({ schoolId, limit: Math.min(200, Number(req.query.limit) || 100) });
  res.json({ events });
}));

securityRouter.get('/notifications', requireAuth, requireRole(...NOTIFICATION_ROLES), wrap(async (req, res) => {
  if (!req.user.school_id) return res.status(400).json({ error: 'No school on this account.' });
  const store = await getStore();
  const events = await store.listServerEvents({ kind: 'notification', schoolId: req.user.school_id, limit: Math.min(200, Number(req.query.limit) || 100) });
  res.json({
    events,
    provider: { whatsapp: providerConfigured('whatsapp'), sms: providerConfigured('sms') },
    server_time: new Date().toISOString(),
  });
}));

securityRouter.post('/notifications/process', requireAuth, requireRole(...NOTIFICATION_ROLES), wrap(async (req, res) => {
  if (!req.user.school_id) return res.status(400).json({ error: 'No school on this account.' });
  const result = await processNotificationQueue(req.user.school_id, { limit: 12 });
  await recordAudit({ user: req.user, action: 'notification.queue_processed', details: result });
  res.json(result);
}));

securityRouter.post('/notifications/retry', requireAuth, requireRole(...ADMIN_ROLES), wrap(async (req, res) => {
  const store = await getStore();
  const event = await store.getServerEvent(String(req.body?.id || ''));
  if (!event || event.school_id !== req.user.school_id) return res.status(404).json({ error: 'Notification not found.' });
  const result = await retryNotification(event.id);
  if (result.error) return res.status(result.status).json({ error: result.error });
  await recordAudit({ user: req.user, action: 'notification.retried', details: { event_type: event.event_type, channel: event.channel } });
  res.json({ status: result.status, event: result.event });
}));

// Explicitly publish a term's result alerts. Consent and school settings are still checked.
securityRouter.post('/notifications/publish', requireAuth, requireRole(...ADMIN_ROLES), wrap(async (req, res) => {
  if (!req.user.school_id) return res.status(400).json({ error: 'No school on this account.' });
  if (req.body?.confirm !== 'PUBLISH') return res.status(400).json({ error: 'Send { "confirm": "PUBLISH" } to queue result alerts.' });
  const termId = String(req.body?.term_id || '');
  if (!termId) return res.status(400).json({ error: 'Choose a term.' });
  const term = await getRecord('terms', termId);
  if (!term || term.school_id !== req.user.school_id || term.deleted_at) return res.status(404).json({ error: 'Term not found.' });
  const queued = await queueResultNotifications(req.user.school_id, termId, { force: true });
  const delivery = await processNotificationQueue(req.user.school_id, { limit: 12 });
  await recordAudit({ user: req.user, action: 'notification.results_published', details: { term_id: termId, ...queued } });
  res.json({ queued, delivery });
}));

async function monitoringPayload(schoolId = null) {
  const store = await getStore();
  const [schools, settings, backups] = await Promise.all([
    listRecords('schools'), listRecords('settings'), store.listBackups(),
  ]);
  const now = Date.now();
  const latestBackup = new Map();
  const backupCounts = new Map();
  for (const backup of backups) {
    backupCounts.set(backup.school_id, (backupCounts.get(backup.school_id) || 0) + 1);
    const previous = latestBackup.get(backup.school_id);
    if (!previous || String(backup.created_at) > String(previous.created_at)) latestBackup.set(backup.school_id, backup);
  }
  const lastSync = new Map();
  for (const row of settings) {
    if (row.deleted_at || row.key !== '_last_sync' || !row.value?.at) continue;
    const previous = lastSync.get(row.school_id);
    if (!previous || String(row.value.at) > String(previous)) lastSync.set(row.school_id, row.value.at);
  }
  const rows = schools.filter((school) => !school.deleted_at && (!schoolId || school.id === schoolId)).map((school) => {
    const syncAt = lastSync.get(school.id) || null;
    const backup = latestBackup.get(school.id) || null;
    const syncAge = syncAt ? now - Date.parse(syncAt) : null;
    const backupAge = backup ? now - Date.parse(backup.created_at) : null;
    return {
      id: school.id, name: school.name || '', last_sync: syncAt,
      sync_status: !syncAt ? 'never' : syncAge < 24 * 60 * 60 * 1000 ? 'active' : 'stale',
      latest_backup: backup ? { id: backup.id, created_at: backup.created_at, record_count: backup.record_count, size: backup.size } : null,
      backup_status: !backup ? 'never' : backupAge < 8 * 24 * 60 * 60 * 1000 ? 'recent' : 'due',
      backup_count: backupCounts.get(school.id) || 0,
    };
  }).sort((a, b) => a.name.localeCompare(b.name));
  return { schools: rows, generated_at: new Date().toISOString() };
}

// School-level status for school staff; platform-wide status remains super-admin only.
securityRouter.get('/monitoring', requireAuth, requireRole(...ADMIN_ROLES), wrap(async (req, res) => {
  if (!req.user.school_id) return res.status(400).json({ error: 'No school on this account.' });
  res.json(await monitoringPayload(req.user.school_id));
}));

securityRouter.get('/admin/monitoring', requireAuth, requireRole('super_admin'), wrap(async (req, res) => {
  res.json(await monitoringPayload(req.query.school_id ? String(req.query.school_id) : null));
}));

function cronAllowed(req) {
  const secret = process.env.CRON_SECRET;
  if (!secret) return { status: 503, error: 'CRON_SECRET is not configured on the server.' };
  if ((req.headers.authorization || '') !== `Bearer ${secret}`) return { status: 401, error: 'Not allowed.' };
  return null;
}

async function runNotificationCron(req, res) {
  const denied = cronAllowed(req);
  if (denied) return res.status(denied.status).json({ error: denied.error });
  const result = await processNotificationQueue(null, { limit: 8 });
  res.json({ ok: true, ...result, at: new Date().toISOString() });
}
notificationCronRouter.get('/notifications', wrap(runNotificationCron));
notificationCronRouter.post('/notifications', wrap(runNotificationCron));
