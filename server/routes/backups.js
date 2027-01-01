// Server-side school backups. The weekly Vercel cron (see vercel.json -> crons) calls
// GET /api/cron/backups with "Authorization: Bearer <CRON_SECRET>" and every live school
// gets a snapshot of all its records stored in school_backups. School admins can see and
// download their own school's snapshots from Sync & Backup; the super admin can manage
// every school's. Snapshots contain the school's users (needed for a full restore), so
// only admins can download them.
import crypto from 'node:crypto';
import { Router } from 'express';
import { getStore, listRecords, putRecords, tx } from '../db.js';
import { requireAuth, requireRole, wrap } from '../middleware.js';
import { SYNC_TABLES } from '../../shared/constants.js';
import { recordAudit } from '../audit.js';

export const cronRouter = Router();
export const backupsRouter = Router();

const KEEP_BACKUPS = Math.max(1, Number(process.env.BACKUP_KEEP || 8));

/** Snapshot every record that belongs to one school and store it. Returns backup meta. */
export async function createSchoolBackup(schoolId, { keep = KEEP_BACKUPS } = {}) {
  const store = await getStore();
  const tables = {};
  let recordCount = 0;
  for (const tbl of ['schools', 'users', ...SYNC_TABLES.filter((t) => t !== 'schools')]) {
    const rows = await listRecords(tbl, { schoolId });
    // listRecords also returns global (school_id NULL) rows; a school backup holds only its own.
    const own = rows.filter((r) => r.school_id === schoolId);
    if (own.length) { tables[tbl] = own; recordCount += own.length; }
  }
  const payload = {
    format: 'MPSERVERBACKUP',
    version: 1,
    school_id: schoolId,
    created_at: new Date().toISOString(),
    counts: Object.fromEntries(Object.entries(tables).map(([k, rows]) => [k, rows.length])),
    tables,
  };
  const data = JSON.stringify(payload);
  const backup = {
    id: crypto.randomUUID(),
    school_id: schoolId,
    created_at: payload.created_at,
    record_count: recordCount,
    size: Buffer.byteLength(data),
    data,
  };
  await store.insertBackup(backup);
  const pruned = await store.pruneBackups(schoolId, keep);
  return { id: backup.id, school_id: schoolId, created_at: backup.created_at, record_count: recordCount, size: backup.size, pruned };
}

/**
 * Restore a school's server data from a snapshot.
 * - Everything stored in the snapshot is written back with a fresh updated_at, so it wins
 *   over the current server copies (last-write-wins) and every device pulls it on its next
 *   sync. Records created AFTER the snapshot are left alone — this brings back what was
 *   lost without destroying newer work.
 * - Before anything is written, a snapshot of the CURRENT state is taken automatically,
 *   so a restore is itself reversible.
 */
export async function restoreSchoolBackup(backup) {
  let payload;
  try { payload = JSON.parse(backup.data); } catch { throw Object.assign(new Error('This snapshot is damaged and cannot be restored.'), { status: 400 }); }
  if (!payload || payload.format !== 'MPSERVERBACKUP' || !payload.tables || payload.school_id !== backup.school_id) {
    throw Object.assign(new Error('This snapshot is not valid for this school.'), { status: 400 });
  }
  const schoolId = backup.school_id;
  // Safety net: snapshot the current state first so the restore can be undone.
  const pre = await createSchoolBackup(schoolId);
  const ts = new Date().toISOString();
  const allowed = new Set(['schools', 'users', ...SYNC_TABLES]);
  const perTable = {};
  let restored = 0;
  await tx(async () => {
    for (const [tbl, records] of Object.entries(payload.tables)) {
      if (!allowed.has(tbl) || !Array.isArray(records)) continue;
      const clean = [];
      for (const r of records) {
        if (!r || typeof r.id !== 'string' || !r.id || r.id.length > 100) continue;
        const iso = (v) => (v && !Number.isNaN(Date.parse(v)) ? new Date(v).toISOString() : null);
        clean.push({
          ...r,
          school_id: schoolId,
          created_at: iso(r.created_at) || ts,
          updated_at: ts,
          deleted_at: r.deleted_at ? (iso(r.deleted_at) || ts) : null,
          device_id: 'server-restore',
        });
      }
      if (clean.length === 0) continue;
      await putRecords(tbl, clean);
      perTable[tbl] = clean.length;
      restored += clean.length;
    }
  });
  return { school_id: schoolId, restored, tables: perTable, pre_restore_backup_id: pre.id, restored_at: ts };
}

// ---------- Weekly cron (Vercel Cron sends Authorization: Bearer <CRON_SECRET>) ----------

cronRouter.get('/backups', wrap(async (req, res) => {
  const secret = process.env.CRON_SECRET;
  if (!secret) return res.status(503).json({ error: 'CRON_SECRET is not configured on the server.' });
  const header = req.headers.authorization || '';
  if (header !== `Bearer ${secret}`) return res.status(401).json({ error: 'Not allowed.' });
  const schools = (await listRecords('schools')).filter((s) => !s.deleted_at);
  const created = [];
  const failed = [];
  for (const school of schools) {
    try {
      const meta = await createSchoolBackup(school.id);
      created.push({ school_id: school.id, name: school.name, record_count: meta.record_count, size: meta.size });
      await recordAudit({ schoolId: school.id, action: 'backup.cron_created', details: { backup_id: meta.id } });
    } catch (err) {
      console.error('[backup cron]', school.id, err);
      failed.push({ school_id: school.id, error: String(err?.message || err) });
      await recordAudit({ schoolId: school.id, action: 'backup.cron_failed', status: 'failed', details: { error: String(err?.message || err).slice(0, 200) } });
    }
  }
  res.json({ ok: failed.length === 0, schools: schools.length, created, failed, at: new Date().toISOString() });
}));

// ---------- School admins: own school's backups ----------

const canSeeBackups = requireRole('school_admin', 'headteacher');

backupsRouter.get('/', requireAuth, canSeeBackups, wrap(async (req, res) => {
  if (!req.user.school_id) return res.status(400).json({ error: 'No school on this account.' });
  const store = await getStore();
  res.json({ backups: await store.listBackups(req.user.school_id), keep: KEEP_BACKUPS });
}));

backupsRouter.post('/create', requireAuth, canSeeBackups, wrap(async (req, res) => {
  const schoolId = req.user.school_id;
  if (!schoolId) return res.status(400).json({ error: 'No school on this account.' });
  const store = await getStore();
  const existing = await store.listBackups(schoolId);
  const newest = existing[0];
  if (newest && Date.now() - Date.parse(newest.created_at) < 10 * 60 * 1000) {
    return res.status(429).json({ error: 'A snapshot was made less than 10 minutes ago. Try again later.', backups: existing });
  }
  const meta = await createSchoolBackup(schoolId);
  await recordAudit({ user: req.user, action: 'backup.created', details: { backup_id: meta.id, record_count: meta.record_count } });
  res.json({ backup: meta, backups: await store.listBackups(schoolId) });
}));

async function sendBackup(res, backupId, schoolIdOrNull, user = null) {
  const store = await getStore();
  const backup = await store.getBackup(backupId);
  if (!backup) return res.status(404).json({ error: 'Backup not found.' });
  if (schoolIdOrNull && backup.school_id !== schoolIdOrNull) return res.status(404).json({ error: 'Backup not found.' });
  await recordAudit({ user, schoolId: backup.school_id, action: 'backup.downloaded', details: { backup_id: backup.id } });
  res.setHeader('Content-Disposition', `attachment; filename="metportal-backup-${backup.school_id.slice(0, 8)}-${backup.created_at.slice(0, 10)}.json"`);
  res.setHeader('Content-Type', 'application/json');
  return res.send(backup.data);
}

backupsRouter.get('/:id/download', requireAuth, canSeeBackups, wrap(async (req, res) => {
  return sendBackup(res, req.params.id, req.user.school_id, req.user);
}));

// School admins restore their OWN school's snapshot. Destructive, so it must be confirmed
// explicitly ({ confirm: 'RESTORE' }) and it always snapshots the current state first.
backupsRouter.post('/:id/restore', requireAuth, requireRole('school_admin'), wrap(async (req, res) => {
  if (req.body?.confirm !== 'RESTORE') return res.status(400).json({ error: 'Send { "confirm": "RESTORE" } to restore a snapshot.' });
  const store = await getStore();
  const backup = await store.getBackup(req.params.id);
  if (!backup || backup.school_id !== req.user.school_id) return res.status(404).json({ error: 'Backup not found.' });
  const result = await restoreSchoolBackup(backup);
  await recordAudit({ user: req.user, action: 'backup.restored', details: { backup_id: backup.id, restored: result.restored } });
  res.json({ ok: true, ...result, backups: await store.listBackups(req.user.school_id) });
}));

// ---------- Super admin: every school ----------

backupsRouter.get('/admin/list', requireAuth, requireRole('super_admin'), wrap(async (req, res) => {
  const store = await getStore();
  const schoolId = req.query.school_id ? String(req.query.school_id) : null;
  res.json({ backups: await store.listBackups(schoolId), keep: KEEP_BACKUPS });
}));

backupsRouter.post('/admin/:schoolId/create', requireAuth, requireRole('super_admin'), wrap(async (req, res) => {
  const meta = await createSchoolBackup(req.params.schoolId);
  await recordAudit({ user: req.user, schoolId: req.params.schoolId, action: 'backup.created', details: { backup_id: meta.id, record_count: meta.record_count } });
  res.json({ backup: meta });
}));

backupsRouter.get('/admin/:id/download', requireAuth, requireRole('super_admin'), wrap(async (req, res) => {
  return sendBackup(res, req.params.id, null, req.user);
}));

backupsRouter.post('/admin/:id/restore', requireAuth, requireRole('super_admin'), wrap(async (req, res) => {
  if (req.body?.confirm !== 'RESTORE') return res.status(400).json({ error: 'Send { "confirm": "RESTORE" } to restore a snapshot.' });
  const store = await getStore();
  const backup = await store.getBackup(req.params.id);
  if (!backup) return res.status(404).json({ error: 'Backup not found.' });
  const result = await restoreSchoolBackup(backup);
  await recordAudit({ user: req.user, schoolId: backup.school_id, action: 'backup.restored', details: { backup_id: backup.id, restored: result.restored } });
  res.json({ ok: true, ...result });
}));

backupsRouter.delete('/admin/:id', requireAuth, requireRole('super_admin'), wrap(async (req, res) => {
  const store = await getStore();
  const backup = await store.getBackup(req.params.id);
  if (!backup) return res.status(404).json({ error: 'Backup not found.' });
  await store.deleteBackup(req.params.id);
  await recordAudit({ user: req.user, schoolId: backup.school_id, action: 'backup.deleted', details: { backup_id: backup.id } });
  res.json({ ok: true });
}));
