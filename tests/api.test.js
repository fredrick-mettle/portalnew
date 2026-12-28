// API tests: boots the Express app on a temp SQLite file and walks through the real flows
// (register -> sync -> paging -> subscription -> super admin). Also tests URL rebuilding
// used by the Vercel function rewrite.
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { hashPassword } from '../shared/password.js';

const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'sp-api-test-'));
process.env.DATA_DIR = tmpDir;
process.env.SUPERADMIN_PASSWORD = 'super-secret-123';
delete process.env.DATABASE_URL;

let server;
let base;
let ensureSuperAdmin;
let getStore;
let setStore;
let normalizeUrl;

async function call(method, url, { token, body } = {}) {
  const res = await fetch(base + url, {
    method,
    headers: {
      ...(body !== undefined ? { 'Content-Type': 'application/json' } : {}),
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
    },
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });
  const text = await res.text();
  let data = null;
  try { data = text ? JSON.parse(text) : null; } catch { data = { raw: text }; }
  return { status: res.status, data };
}

function rec(id, schoolId, extra = {}) {
  const ts = new Date().toISOString();
  return { id, school_id: schoolId, created_at: ts, updated_at: ts, deleted_at: null, device_id: 'dev-1', ...extra };
}

let schoolId;
let adminToken;
let superToken;

beforeAll(async () => {
  const { createApiApp } = await import('../server/app.js');
  ({ ensureSuperAdmin } = await import('../server/auth.js'));
  ({ getStore, setStore } = await import('../server/db.js'));
  ({ normalizeUrl } = await import('../api/index.js'));
  await ensureSuperAdmin();
  const app = createApiApp();
  await new Promise((resolve) => { server = app.listen(0, '127.0.0.1', resolve); });
  base = `http://127.0.0.1:${server.address().port}`;
});

afterAll(async () => {
  await new Promise((resolve) => server.close(resolve));
  const store = await getStore();
  await store.close();
  setStore(null);
  fs.rmSync(tmpDir, { recursive: true, force: true });
});

describe('health and auth', () => {
  it('GET /api/health says ok', async () => {
    const r = await call('GET', '/api/health');
    expect(r.status).toBe(200);
    expect(r.data.ok).toBe(true);
  });

  it('register-school creates a school, a school admin and a 14-day trial', async () => {
    const r = await call('POST', '/api/auth/register-school', {
      body: { school_name: 'St. Mary Basic', admin_name: 'Grace Mensah', username: 'Grace', password: 'secret1', phone: '0244000000' },
    });
    expect(r.status).toBe(200);
    expect(r.data.token).toBeTruthy();
    expect(r.data.user.role).toBe('school_admin');
    expect(r.data.user.username).toBe('grace');
    expect(r.data.user.password_hash).toBeUndefined();
    expect(r.data.school.name).toBe('St. Mary Basic');
    expect(r.data.subscription.status).toBe('trial');
    expect(r.data.subscription.paid_until).toBeGreaterThan(Date.now() + 13 * 86400000);
    schoolId = r.data.school.id;
    adminToken = r.data.token;
  });

  it('rejects a duplicate username and short passwords', async () => {
    const dup = await call('POST', '/api/auth/register-school', { body: { school_name: 'X', username: 'grace', password: 'secret1' } });
    expect(dup.status).toBe(409);
    const short = await call('POST', '/api/auth/register-school', { body: { school_name: 'X', username: 'newuser', password: '123' } });
    expect(short.status).toBe(400);
  });

  it('login works, wrong password is 401, /me returns the profile', async () => {
    const bad = await call('POST', '/api/auth/login', { body: { username: 'grace', password: 'wrong' } });
    expect(bad.status).toBe(401);
    const ok = await call('POST', '/api/auth/login', { body: { username: 'GRACE', password: 'secret1' } });
    expect(ok.status).toBe(200);
    expect(ok.data.school.id).toBe(schoolId);
    expect(ok.data.subscription.status).toBe('trial');
    const me = await call('GET', '/api/auth/me', { token: ok.data.token });
    expect(me.status).toBe(200);
    expect(me.data.user.username).toBe('grace');
    expect(me.data.school.id).toBe(schoolId);
    const anon = await call('GET', '/api/auth/me');
    expect(anon.status).toBe(401);
  });

  it('super admin is created once and can sign in', async () => {
    const again = await ensureSuperAdmin();
    expect(again.created).toBe(false);
    const r = await call('POST', '/api/auth/login', { body: { username: 'superadmin', password: 'super-secret-123' } });
    expect(r.status).toBe(200);
    expect(r.data.user.role).toBe('super_admin');
    superToken = r.data.token;
  });

  it('changing the password requires the current one', async () => {
    const wrong = await call('POST', '/api/auth/change-password', { token: adminToken, body: { current_password: 'nope', new_password: 'newpass1' } });
    expect(wrong.status).toBe(400);
    const ok = await call('POST', '/api/auth/change-password', { token: adminToken, body: { current_password: 'secret1', new_password: 'newpass1' } });
    expect(ok.status).toBe(200);
    const login = await call('POST', '/api/auth/login', { body: { username: 'grace', password: 'newpass1' } });
    expect(login.status).toBe(200);
  });
});

describe('sync', () => {
  it('push stores records and reports them applied', async () => {
    const school = rec(schoolId, schoolId, { name: 'St. Mary Basic', headteacher_name: 'Grace' });
    const student = rec('stu-1', schoolId, { name: 'Ama Boateng' });
    const r = await call('POST', '/api/sync', {
      token: adminToken,
      body: { device_id: 'dev-1', since: 0, changes: { schools: [school], students: [student] } },
    });
    expect(r.status).toBe(200);
    expect(r.data.applied_count).toBe(2);
    expect(r.data.rejected).toHaveLength(0);
    expect(r.data.has_more).toBe(false);
    // The device's own writes are not echoed back.
    expect(r.data.tables.students || []).toHaveLength(0);
    expect(r.data.cursor).toBeGreaterThan(0);
  });

  it('another device pulls them from cursor 0', async () => {
    const r = await call('POST', '/api/sync', { token: adminToken, body: { device_id: 'dev-2', since: 0, changes: {} } });
    expect(r.status).toBe(200);
    expect(r.data.tables.students.map((s) => s.id)).toContain('stu-1');
    expect(r.data.tables.schools.map((s) => s.id)).toContain(schoolId);
  });

  it('last-write-wins: an older push is rejected with the newer server copy', async () => {
    const older = rec('stu-1', schoolId, { name: 'Old Name' });
    older.updated_at = new Date(Date.now() - 60000).toISOString();
    older.created_at = older.updated_at;
    const r = await call('POST', '/api/sync', { token: adminToken, body: { device_id: 'dev-2', since: 0, changes: { students: [older] } } });
    expect(r.data.rejected).toHaveLength(1);
    expect(r.data.rejected[0].reason).toBe('older');
    expect(r.data.rejected[0].winner.name).toBe('Ama Boateng');
    expect(r.data.conflicts).toHaveLength(1);
    expect(r.data.applied_count).toBe(0);
  });

  it('a newer push wins and other devices see it', async () => {
    const newer = rec('stu-1', schoolId, { name: 'Ama Boateng-Mensah', device_id: 'dev-3' });
    newer.updated_at = new Date(Date.now() + 5000).toISOString();
    const r = await call('POST', '/api/sync', { token: adminToken, body: { device_id: 'dev-3', since: 0, changes: { students: [newer] } } });
    expect(r.data.applied_count).toBe(1);
    const pull = await call('POST', '/api/sync', { token: adminToken, body: { device_id: 'dev-1', since: 0, changes: {} } });
    expect(pull.data.tables.students.find((s) => s.id === 'stu-1').name).toBe('Ama Boateng-Mensah');
  });

  it('rejects disallowed tables and malformed records', async () => {
    const bad = await call('POST', '/api/sync', {
      token: adminToken,
      body: { device_id: 'dev-1', since: 0, changes: { subscriptions: [rec('x', schoolId)], students: [{ id: 'no-dates' }] } },
    });
    expect(bad.data.rejected.map((r) => r.reason)).toContain('not_allowed');
    expect(bad.data.rejected.map((r) => r.reason)).toContain('bad_record');
  });

  it('records are only visible inside their school', async () => {
    const other = await call('POST', '/api/auth/register-school', { body: { school_name: 'Other School', username: 'other', password: 'secret2' } });
    const r = await call('POST', '/api/sync', { token: other.data.token, body: { device_id: 'dev-9', since: 0, changes: {} } });
    expect(r.data.tables.students || []).toHaveLength(0);
    expect(r.data.tables.schools.map((s) => s.id)).toEqual([other.data.school.id]);
  });

  it('tables a role cannot read are not pulled and pushes are refused for another school', async () => {
    // Super admin can only sync the platform tables, not student data.
    const r = await call('POST', '/api/sync', { token: superToken, body: { device_id: 'dev-s', since: 0, changes: {} } });
    expect(r.status).toBe(200);
    expect(r.data.tables).toEqual({});
    // Pushing a student into another school is refused for a school admin.
    const otherSchool = (await call('POST', '/api/auth/register-school', { body: { school_name: 'Third', username: 'third', password: 'secret3' } })).data;
    const evil = rec('stu-evil', otherSchool.school.id, { name: 'Injected' });
    const push = await call('POST', '/api/sync', { token: adminToken, body: { device_id: 'dev-1', since: 0, changes: { students: [evil] } } });
    expect(push.data.rejected[0].reason).toBe('not_allowed');
  });

  it('pulls are paged when there are many records, and every record arrives', async () => {
    const many = [];
    for (let i = 0; i < 350; i++) many.push(rec(`bulk-${i}`, schoolId, { name: `Student ${i}` }));
    const push = await call('POST', '/api/sync', { token: adminToken, body: { device_id: 'dev-bulk', since: 0, changes: { students: many } } });
    expect(push.data.applied_count).toBe(350);

    let cursor = 0;
    const got = [];
    let pages = 0;
    for (;;) {
      const r = await call('POST', '/api/sync', { token: adminToken, body: { device_id: 'dev-reader', since: cursor, changes: {} } });
      expect(r.status).toBe(200);
      got.push(...(r.data.tables.students || []).map((s) => s.id));
      pages++;
      cursor = r.data.cursor;
      if (!r.data.has_more) break;
      if (pages > 50) throw new Error('too many pages');
    }
    expect(pages).toBeGreaterThan(1);
    const unique = new Set(got);
    for (const id of ['bulk-0', 'bulk-349', 'stu-1']) expect(unique.has(id)).toBe(true);
    expect(new Set(got.filter((id) => id.startsWith('bulk-'))).size).toBe(350);
  });
});

describe('sync is idempotent, batched, and records device activity', () => {
  it('re-pushing the exact same records changes nothing and does not move the sequence', async () => {
    const store = await getStore();
    const batch = [rec('idem-1', schoolId, { name: 'Idem One' }), rec('idem-2', schoolId, { name: 'Idem Two' })];
    const first = await call('POST', '/api/sync', { token: adminToken, body: { device_id: 'dev-idem', since: 0, changes: { students: batch } } });
    expect(first.data.applied_count).toBe(2);
    const seqAfterFirst = await store.currentSeq();
    // Same records again (a retry after a dropped response): nothing applied, no seq used.
    const second = await call('POST', '/api/sync', { token: adminToken, body: { device_id: 'dev-idem', since: 0, changes: { students: batch } } });
    expect(second.status).toBe(200);
    expect(second.data.applied_count).toBe(0);
    expect(second.data.rejected).toHaveLength(0);
    expect(second.data.conflicts).toHaveLength(0);
    expect(await store.currentSeq()).toBe(seqAfterFirst);
  });

  it('a genuine edit with a newer updated_at is applied and moves the sequence', async () => {
    const store = await getStore();
    const before = await store.currentSeq();
    const edited = rec('idem-1', schoolId, { name: 'Idem One edited' });
    edited.updated_at = new Date(Date.now() + 5000).toISOString();
    const r = await call('POST', '/api/sync', { token: adminToken, body: { device_id: 'dev-idem', since: 0, changes: { students: [edited] } } });
    expect(r.data.applied_count).toBe(1);
    expect(await store.currentSeq()).toBeGreaterThan(before);
    // Another device pulling from just before the edit sees it.
    const pull = await call('POST', '/api/sync', { token: adminToken, body: { device_id: 'dev-other', since: before, changes: {} } });
    expect(pull.data.tables.students.find((s) => s.id === 'idem-1').name).toBe('Idem One edited');
  });

  it('dedupes repeated ids in one push and handles batches larger than one write chunk', async () => {
    const same = rec('idem-dup', schoolId, { name: 'First' });
    const sameNewer = { ...same, name: 'Second', updated_at: new Date(Date.now() + 1000).toISOString() };
    const dup = await call('POST', '/api/sync', { token: adminToken, body: { device_id: 'dev-idem', since: 0, changes: { students: [same, sameNewer] } } });
    expect(dup.data.applied_count).toBe(1);

    const many = [];
    for (let i = 0; i < 450; i++) many.push(rec(`chunk-${i}`, schoolId, { name: `Chunk ${i}` }));
    const r = await call('POST', '/api/sync', { token: adminToken, body: { device_id: 'dev-chunk', since: 0, changes: { students: many } } });
    expect(r.data.applied_count).toBe(450);
    const seqs = new Set(r.data.applied.map((a) => a.seq));
    expect(seqs.size).toBe(450);
  });

  it('records a _last_sync marker for the device and shows it in the super admin panel', async () => {
    const r = await call('POST', '/api/sync', { token: adminToken, body: { device_id: 'dev-marker', since: 0, changes: {} } });
    expect(r.status).toBe(200);
    const schools = await call('GET', '/api/admin/schools', { token: superToken });
    const school = schools.data.schools.find((s) => s.id === schoolId);
    expect(typeof school.last_sync).toBe('string');
    expect(Date.parse(school.last_sync)).toBeGreaterThan(Date.now() - 60000);
    const stats = await call('GET', '/api/admin/stats', { token: superToken });
    expect(stats.data.devices).toBeGreaterThanOrEqual(1);
    expect(stats.data.synced_last_24h.some((s) => s.school_id === schoolId)).toBe(true);
  });

  it('does not echo _last_sync markers to devices and ignores markers pushed by clients', async () => {
    const fake = rec(`${schoolId}:_last_sync:evil`, schoolId, { key: '_last_sync', value: { at: '2020-01-01T00:00:00.000Z', device_id: 'evil' } });
    const pull = await call('POST', '/api/sync', {
      token: adminToken, body: { device_id: 'dev-evil', since: 0, changes: { settings: [fake] } },
    });
    expect(pull.data.applied_count).toBe(0);
    expect((pull.data.tables.settings || []).some((s) => s.key === '_last_sync')).toBe(false);
  });
});


describe('adopting an offline-created school', () => {
  async function localSchool(username) {
    const pw = await hashPassword('offlinepass');
    const schoolId = 's-' + crypto.randomUUID();
    const userId = 'u-' + crypto.randomUUID();
    const ts = new Date().toISOString();
    return {
      school: { id: schoolId, school_id: schoolId, name: 'Offline Academy', phone: '0201', email: '', address: 'Accra', motto: 'Learn', logo: null, headteacher_name: 'Kwame', created_at: ts, updated_at: ts, deleted_at: null, device_id: 'dev-offline' },
      user: { id: userId, school_id: schoolId, name: 'Kwame', username, role: 'school_admin', phone: '', active: true, password_hash: pw.hash, password_salt: pw.salt, password_iterations: pw.iterations, created_at: ts, updated_at: ts, deleted_at: null, device_id: 'dev-offline' },
    };
  }

  it('creates the school, admin and trial server-side with the same ids, then sync works', async () => {
    const { school, user } = await localSchool('offlineadmin');
    const r = await call('POST', '/api/auth/adopt-school', { body: { school, user } });
    expect(r.status).toBe(200);
    expect(r.data.user.id).toBe(user.id);
    expect(r.data.school.id).toBe(school.id);
    expect(r.data.subscription.status).toBe('trial');
    expect(r.data.token).toBeTruthy();
    // the admin can sign in with the offline password
    const login = await call('POST', '/api/auth/login', { body: { username: 'offlineadmin', password: 'offlinepass' } });
    expect(login.status).toBe(200);
    expect(login.data.school.name).toBe('Offline Academy');
    // and the school's queued records sync up with a valid token
    const stu = rec('offline-stu-1', school.id, { name: 'Kofi' });
    const sync = await call('POST', '/api/sync', { token: r.data.token, body: { device_id: 'dev-offline', since: 0, changes: { students: [stu] } } });
    expect(sync.data.applied_count).toBe(1);
  });

  it('refuses to adopt the same school or username twice', async () => {
    const { school, user } = await localSchool('offlineadmin2');
    const first = await call('POST', '/api/auth/adopt-school', { body: { school, user } });
    expect(first.status).toBe(200);
    const again = await call('POST', '/api/auth/adopt-school', { body: { school, user } });
    expect(again.status).toBe(409);
  });

  it('refuses bad ids, missing hashes, non-admin roles and taken usernames', async () => {
    const { school, user } = await localSchool('adopt-x');
    const badId = await call('POST', '/api/auth/adopt-school', { body: { school: { ...school, id: 'x' }, user } });
    expect(badId.status).toBe(400);
    const noHash = await call('POST', '/api/auth/adopt-school', { body: { school, user: { ...user, password_hash: 'nope' } } });
    expect(noHash.status).toBe(400);
    const wrongRole = await call('POST', '/api/auth/adopt-school', { body: { school, user: { ...user, role: 'super_admin' } } });
    expect(wrongRole.status).toBe(400);
    const taken = await call('POST', '/api/auth/adopt-school', { body: { school, user: { ...user, username: 'grace' } } });
    expect(taken.status).toBe(409);
    const reserved = await call('POST', '/api/auth/adopt-school', { body: { school, user: { ...user, username: 'superadmin' } } });
    expect(reserved.status).toBe(400);
  });
});

describe('subscription and super admin', () => {
  it('/api/subscription/mine returns the school subscription', async () => {
    const r = await call('GET', '/api/subscription/mine', { token: adminToken });
    expect(r.status).toBe(200);
    expect(r.data.subscription.status).toBe('trial');
    expect(r.data.pay_to).toEqual({ momo_number: '', momo_name: '', fee: 10000 });
  });

  it('/api/subscription/mine includes the configured MoMo payment number', async () => {
    process.env.MOMO_NUMBER = '0244 000 111';
    process.env.MOMO_NAME = 'METPORTAL Ltd';
    try {
      const r = await call('GET', '/api/subscription/mine', { token: adminToken });
      expect(r.data.pay_to.momo_number).toBe('0244 000 111');
      expect(r.data.pay_to.momo_name).toBe('METPORTAL Ltd');
    } finally {
      delete process.env.MOMO_NUMBER;
      delete process.env.MOMO_NAME;
    }
  });

  it('non super admins cannot use the admin API', async () => {
    const r = await call('GET', '/api/admin/schools', { token: adminToken });
    expect(r.status).toBe(403);
    const anon = await call('GET', '/api/admin/schools');
    expect(anon.status).toBe(401);
  });

  it('super admin lists schools with totals', async () => {
    const r = await call('GET', '/api/admin/schools', { token: superToken });
    expect(r.status).toBe(200);
    expect(r.data.schools.length).toBeGreaterThanOrEqual(3);
    expect(r.data.totals.trialing).toBeGreaterThanOrEqual(3);
    expect(r.data.fee).toBe(10000);
  });

  it('recording a payment extends the paid period and stores the payment', async () => {
    const r = await call('POST', `/api/admin/schools/${schoolId}/payment`, {
      token: superToken, body: { amount: 10000, months: 2, method: 'momo_mtn', reference: 'MP240614.1234' },
    });
    expect(r.status).toBe(200);
    expect(r.data.subscription.status).toBe('active');
    expect(r.data.payment.months).toBe(2);
    expect(r.data.payment.recorded_by).toBeTruthy();
    const until = r.data.subscription.paid_until;
    expect(until).toBeGreaterThan(Date.now() + 55 * 86400000);
    // The school's next sync carries the updated subscription.
    const sync = await call('POST', '/api/sync', { token: adminToken, body: { device_id: 'dev-1', since: 0, changes: {} } });
    expect(sync.data.subscription.status).toBe('active');
    expect(sync.data.subscription.paid_until).toBe(until);
  });

  it('status can be set to unpaid and back to trial', async () => {
    const unpaid = await call('POST', `/api/admin/schools/${schoolId}/status`, { token: superToken, body: { status: 'unpaid' } });
    expect(unpaid.data.subscription.status).toBe('unpaid');
    const trial = await call('POST', `/api/admin/schools/${schoolId}/status`, { token: superToken, body: { status: 'trial', trial_days: 14 } });
    expect(trial.data.subscription.status).toBe('trial');
    expect(trial.data.subscription.paid_until).toBeGreaterThan(Date.now() + 13 * 86400000);
  });

  it('reset-admin gives a working temporary password', async () => {
    const r = await call('POST', `/api/admin/schools/${schoolId}/reset-admin`, { token: superToken });
    expect(r.status).toBe(200);
    expect(r.data.username).toBe('grace');
    expect(r.data.temp_password).toMatch(/^[0-9a-f]{8}$/);
    const login = await call('POST', '/api/auth/login', { body: { username: 'grace', password: r.data.temp_password } });
    expect(login.status).toBe(200);
  });

  it('deactivating a school is a soft delete', async () => {
    const r = await call('DELETE', `/api/admin/schools/${schoolId}`, { token: superToken });
    expect(r.status).toBe(200);
    const list = await call('GET', '/api/admin/schools', { token: superToken });
    const school = list.data.schools.find((s) => s.id === schoolId);
    expect(school.deleted_at).toBeTruthy();
  });

  it('logout invalidates the token', async () => {
    const login = await call('POST', '/api/auth/login', { body: { username: 'grace', password: 'newpass1' } });
    // password was reset above, so use the temp one from reset-admin is gone; login may fail -> grab a fresh session
    if (login.status !== 200) {
      // reset again to get a fresh token
      const reset = await call('POST', `/api/admin/schools/${schoolId}/reset-admin`, { token: superToken });
      const relog = await call('POST', '/api/auth/login', { body: { username: 'grace', password: reset.data.temp_password } });
      expect(relog.status).toBe(200);
      const out = await call('POST', '/api/auth/logout', { token: relog.data.token });
      expect(out.status).toBe(200);
      const me = await call('GET', '/api/auth/me', { token: relog.data.token });
      expect(me.status).toBe(401);
    } else {
      const out = await call('POST', '/api/auth/logout', { token: login.data.token });
      expect(out.data.ok).toBe(true);
      const me = await call('GET', '/api/auth/me', { token: login.data.token });
      expect(me.status).toBe(401);
    }
  });

  it('unknown API routes return JSON 404', async () => {
    const r = await call('GET', '/api/nothing-here');
    expect(r.status).toBe(404);
    expect(r.data.error).toBeTruthy();
  });
});

describe('Super Admin self-service password change', () => {
  it('requires the current password and a new password of at least six characters', async () => {
    const short = await call('POST', '/api/auth/change-password', {
      token: superToken, body: { current_password: 'super-secret-123', new_password: '123' },
    });
    expect(short.status).toBe(400);

    const wrong = await call('POST', '/api/auth/change-password', {
      token: superToken, body: { current_password: 'wrong-test-password', new_password: 'new-super-test-456' },
    });
    expect(wrong.status).toBe(400);

    const changed = await call('POST', '/api/auth/change-password', {
      token: superToken, body: { current_password: 'super-secret-123', new_password: 'new-super-test-456' },
    });
    expect(changed.status).toBe(200);
    expect(changed.data.user.role).toBe('super_admin');
    expect(changed.data.user.password_hash).toBeUndefined();

    const oldLogin = await call('POST', '/api/auth/login', { body: { username: 'superadmin', password: 'super-secret-123' } });
    expect(oldLogin.status).toBe(401);
    const newLogin = await call('POST', '/api/auth/login', { body: { username: 'superadmin', password: 'new-super-test-456' } });
    expect(newLogin.status).toBe(200);
    expect(newLogin.data.user.role).toBe('super_admin');
  });
});

describe('Vercel URL rebuilding', () => {
  it('rebuilds the original path from the __path helper param', () => {
    const req = { url: '/api?__path=admin/schools' };
    normalizeUrl(req);
    expect(req.url).toBe('/api/admin/schools');
  });

  it('keeps the path when Vercel passes it through and strips __path', () => {
    const req = { url: '/api/auth/login?__path=auth/login' };
    normalizeUrl(req);
    expect(req.url).toBe('/api/auth/login');
  });

  it('preserves extra query params', () => {
    const req = { url: '/api?__path=sync&x=1' };
    normalizeUrl(req);
    expect(req.url).toBe('/api/sync?x=1');
  });

  it('rejects traversal attempts in __path', () => {
    const req = { url: '/api?__path=../admin' };
    normalizeUrl(req);
    expect(req.url).toBe('/api/__bad_path__');
  });

  it('leaves /api/health untouched when no __path is present', () => {
    const req = { url: '/api/health' };
    normalizeUrl(req);
    expect(req.url).toBe('/api/health');
  });
});
