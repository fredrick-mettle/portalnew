// Server-side backups: the weekly cron endpoint (CRON_SECRET protected), school admins
// seeing/downloading only their own school's snapshots, super admin managing all of them,
// and retention pruning. Boots the real Express app on a temp SQLite store.
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'sp-backups-test-'));
process.env.DATA_DIR = tmpDir;
process.env.SUPERADMIN_PASSWORD = 'super-secret-123';
process.env.CRON_SECRET = 'cron-secret-xyz';
process.env.BACKUP_KEEP = '3';
delete process.env.DATABASE_URL;

let server; let base; let getStore;
let tokenA; let tokenB; let superToken; let schoolAId; let schoolBId;

async function call(method, url, { token, body, headers = {} } = {}) {
  const res = await fetch(base + url, {
    method,
    headers: {
      ...(body !== undefined ? { 'Content-Type': 'application/json' } : {}),
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
      ...headers,
    },
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });
  const text = await res.text();
  let data = null;
  try { data = text ? JSON.parse(text) : null; } catch { data = { raw: text }; }
  return { status: res.status, data };
}

beforeAll(async () => {
  const { createApiApp } = await import('../server/app.js');
  ({ getStore } = await import('../server/db.js'));
  const { ensureSuperAdmin } = await import('../server/auth.js');
  await ensureSuperAdmin();
  const app = createApiApp();
  await new Promise((resolve) => { server = app.listen(0, '127.0.0.1', resolve); });
  base = `http://127.0.0.1:${server.address().port}`;

  const a = await call('POST', '/api/auth/register-school', { body: { school_name: 'Alpha Backup School', admin_name: 'A', username: 'alpha', password: 'secret1' } });
  tokenA = a.data.token; schoolAId = a.data.school?.id || a.data.user.school_id;
  const b = await call('POST', '/api/auth/register-school', { body: { school_name: 'Beta Backup School', admin_name: 'B', username: 'beta', password: 'secret1' } });
  tokenB = b.data.token; schoolBId = b.data.school?.id || b.data.user.school_id;
  const s = await call('POST', '/api/auth/login', { body: { username: 'superadmin', password: 'super-secret-123' } });
  superToken = s.data.token;

  // Give school A a couple of records so the snapshot has content.
  const store = await getStore();
  const ts = new Date().toISOString();
  await store.putRecord('students', { id: 'stu-a1', school_id: schoolAId, name: 'Kofi', index_number: 'A-1', created_at: ts, updated_at: ts, deleted_at: null, device_id: 'test' });
  await store.putRecord('students', { id: 'stu-a2', school_id: schoolAId, name: 'Ama', index_number: 'A-2', created_at: ts, updated_at: ts, deleted_at: null, device_id: 'test' });
});

afterAll(async () => {
  await new Promise((resolve) => server.close(resolve));
  const store = await getStore();
  await store.close();
});

describe('GET /api/cron/backups', () => {
  it('rejects missing or wrong credentials and works with the CRON_SECRET bearer', async () => {
    expect((await call('GET', '/api/cron/backups')).status).toBe(401);
    expect((await call('GET', '/api/cron/backups', { headers: { Authorization: 'Bearer nope' } })).status).toBe(401);
    const ok = await call('GET', '/api/cron/backups', { headers: { Authorization: 'Bearer cron-secret-xyz' } });
    expect(ok.status).toBe(200);
    expect(ok.data.schools).toBe(2);
    expect(ok.data.created).toHaveLength(2);
    expect(ok.data.ok).toBe(true);
  });
});

describe('school admin access', () => {
  it('lists only their own school backups and can download them', async () => {
    const mine = await call('GET', '/api/backups', { token: tokenA });
    expect(mine.status).toBe(200);
    expect(mine.data.backups.length).toBe(1);
    expect(mine.data.backups[0].school_id).toBe(schoolAId);
    expect(mine.data.backups[0].record_count).toBeGreaterThanOrEqual(3); // school + admin user + 2 students

    const dl = await call('GET', `/api/backups/${mine.data.backups[0].id}/download`, { token: tokenA });
    expect(dl.status).toBe(200);
    const payload = dl.data.raw ? JSON.parse(dl.data.raw) : dl.data;
    expect(payload.format).toBe('MPSERVERBACKUP');
    expect(payload.school_id).toBe(schoolAId);
    expect(payload.tables.students).toHaveLength(2);
  });

  it('cannot see or download another school\u2019s backups', async () => {
    const theirs = await call('GET', '/api/backups', { token: tokenB });
    expect(theirs.data.backups.every((b) => b.school_id === schoolBId)).toBe(true);
    const aId = (await call('GET', '/api/backups', { token: tokenA })).data.backups[0].id;
    const steal = await call('GET', `/api/backups/${aId}/download`, { token: tokenB });
    expect(steal.status).toBe(404);
  });

  it('creates a snapshot on demand, with a 10-minute cooldown', async () => {
    const before = (await call('GET', '/api/backups', { token: tokenA })).data.backups.length;
    // The cron ran moments ago, so the cooldown applies.
    const rapid = await call('POST', '/api/backups/create', { token: tokenA });
    expect(rapid.status).toBe(429);
    expect(before).toBeGreaterThanOrEqual(1);
  });
});

describe('super admin + retention', () => {
  it('sees every backup, can create for any school, and pruning keeps only the newest few', async () => {
    const all = await call('GET', '/api/backups/admin/list', { token: superToken });
    expect(all.status).toBe(200);
    expect(all.data.backups.length).toBeGreaterThanOrEqual(2);

    // Create several more for school B; BACKUP_KEEP=3 so old ones are pruned.
    for (let i = 0; i < 4; i += 1) {
      const r = await call('POST', `/api/backups/admin/${schoolBId}/create`, { token: superToken });
      expect(r.status).toBe(200);
    }
    const bList = await call('GET', `/api/backups/admin/list?school_id=${schoolBId}`, { token: superToken });
    expect(bList.data.backups.length).toBe(3); // pruned to BACKUP_KEEP

    const dl = await call('GET', `/api/backups/admin/${bList.data.backups[0].id}/download`, { token: superToken });
    expect(dl.status).toBe(200);
    expect((dl.data.raw ? JSON.parse(dl.data.raw) : dl.data).school_id).toBe(schoolBId);
  });

  it('a school admin cannot use the super admin endpoints', async () => {
    expect((await call('GET', '/api/backups/admin/list', { token: tokenA })).status).toBe(403);
    expect((await call('POST', `/api/backups/admin/${schoolAId}/create`, { token: tokenA })).status).toBe(403);
  });
});

describe('restore from a server snapshot', () => {
  it('brings back deleted/changed records, keeps newer ones, and snapshots the current state first', async () => {
    const store = await getStore();
    // Use the cron snapshot of school A taken earlier in this file (2 students: Kofi, Ama).
    const list = await call('GET', '/api/backups', { token: tokenA });
    const snapId = list.data.backups[0].id;
    expect(snapId).toBeTruthy();

    // Disaster after the snapshot: stu-a1 deleted, stu-a2 renamed, stu-a3 created.
    const t2 = new Date(Date.now() + 1000).toISOString();
    await store.putRecord('students', { id: 'stu-a1', school_id: schoolAId, name: 'Kofi', index_number: 'A-1', created_at: t2, updated_at: t2, deleted_at: t2, device_id: 'test' });
    await store.putRecord('students', { id: 'stu-a2', school_id: schoolAId, name: 'Ama CHANGED', index_number: 'A-2', created_at: t2, updated_at: t2, deleted_at: null, device_id: 'test' });
    await store.putRecord('students', { id: 'stu-a3', school_id: schoolAId, name: 'New Kid', index_number: 'A-3', created_at: t2, updated_at: t2, deleted_at: null, device_id: 'test' });

    // Guard rails: typed confirmation, auth, and own-school only.
    expect((await call('POST', `/api/backups/${snapId}/restore`, { token: tokenA, body: {} })).status).toBe(400);
    expect((await call('POST', `/api/backups/${snapId}/restore`, { token: tokenA, body: { confirm: 'nope' } })).status).toBe(400);
    expect((await call('POST', `/api/backups/${snapId}/restore`, { token: tokenB, body: { confirm: 'RESTORE' } })).status).toBe(404);
    expect((await call('POST', `/api/backups/${snapId}/restore`, { body: { confirm: 'RESTORE' } })).status).toBe(401);

    const res = await call('POST', `/api/backups/${snapId}/restore`, { token: tokenA, body: { confirm: 'RESTORE' } });
    expect(res.status).toBe(200);
    expect(res.data.ok).toBe(true);
    expect(res.data.tables.students).toBe(2);
    expect(res.data.pre_restore_backup_id).toBeTruthy();
    expect(res.data.backups.length).toBe(list.data.backups.length + 1); // pre-restore snapshot added

    const rows = await store.listRecords('students', { schoolId: schoolAId, includeDeleted: true });
    const byId = Object.fromEntries(rows.map((r) => [r.id, r]));
    expect(byId['stu-a1'].deleted_at).toBe(null); // deleted student is back
    expect(byId['stu-a1'].device_id).toBe('server-restore');
    expect(byId['stu-a1'].updated_at).toBe(res.data.restored_at); // fresh timestamp → devices pull it
    expect(byId['stu-a2'].name).toBe('Ama'); // rename undone
    expect(byId['stu-a3'].name).toBe('New Kid'); // created after the snapshot → kept

    // Restoring also reverted the admin user row to the snapshot copy — still usable.
    const login = await call('POST', '/api/auth/login', { body: { username: 'alpha', password: 'secret1' } });
    expect(login.status).toBe(200);

    // School B untouched.
    const bRows = await store.listRecords('students', { schoolId: schoolBId, includeDeleted: true });
    expect(bRows.length).toBe(0);
  });

  it('super admin can restore any school’s snapshot; school admins cannot use the admin restore route', async () => {
    const store = await getStore();
    // Give school B a student, snapshot it, delete the student, then super-admin restore.
    const t = new Date().toISOString();
    await store.putRecord('students', { id: 'stu-b1', school_id: schoolBId, name: 'Efua', index_number: 'B-1', created_at: t, updated_at: t, deleted_at: null, device_id: 'test' });
    const created = await call('POST', `/api/backups/admin/${schoolBId}/create`, { token: superToken });
    expect(created.status).toBe(200);
    const snapId = created.data.backup.id;

    const t2 = new Date(Date.now() + 1000).toISOString();
    await store.putRecord('students', { id: 'stu-b1', school_id: schoolBId, name: 'Efua', index_number: 'B-1', created_at: t, updated_at: t2, deleted_at: t2, device_id: 'test' });

    expect((await call('POST', `/api/backups/admin/${snapId}/restore`, { token: tokenB, body: { confirm: 'RESTORE' } })).status).toBe(403);
    expect((await call('POST', `/api/backups/admin/${snapId}/restore`, { token: superToken, body: {} })).status).toBe(400);
    expect((await call('POST', `/api/backups/admin/does-not-exist/restore`, { token: superToken, body: { confirm: 'RESTORE' } })).status).toBe(404);

    const res = await call('POST', `/api/backups/admin/${snapId}/restore`, { token: superToken, body: { confirm: 'RESTORE' } });
    expect(res.status).toBe(200);
    expect(res.data.school_id).toBe(schoolBId);
    expect(res.data.tables.students).toBe(1);

    const rows = await store.listRecords('students', { schoolId: schoolBId, includeDeleted: true });
    expect(rows.find((r) => r.id === 'stu-b1').deleted_at).toBe(null);
  });

  it('a damaged snapshot is rejected without touching the school', async () => {
    const store = await getStore();
    const ts = new Date().toISOString();
    await store.insertBackup({ id: 'damaged-1', school_id: schoolAId, created_at: ts, record_count: 0, size: 2, data: '{}' });
    const res = await call('POST', '/api/backups/damaged-1/restore', { token: tokenA, body: { confirm: 'RESTORE' } });
    expect(res.status).toBe(400);
    expect((await call('GET', '/api/backups', { token: tokenA })).status).toBe(200); // school still fine
  });
});
