import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'sp-security-test-'));
process.env.DATA_DIR = tmpDir;
process.env.SUPERADMIN_PASSWORD = 'super-secret-123';
process.env.PUBLIC_RATE_LIMIT = '1000';
delete process.env.DATABASE_URL;
delete process.env.NOTIFICATION_WEBHOOK_URL;
delete process.env.WHATSAPP_WEBHOOK_URL;
delete process.env.SMS_WEBHOOK_URL;

const TS = '2026-12-20T10:00:00.000Z';
const rec = (id, schoolId, extra = {}) => ({ id, school_id: schoolId, created_at: TS, updated_at: TS, deleted_at: null, device_id: 'dev-1', ...extra });
let server;
let base;
let getStore;
let store;
let adminPassword = 'admin-secret-123';

async function call(method, url, { body, token } = {}) {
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

beforeAll(async () => {
  const { createApiApp } = await import('../server/app.js');
  ({ getStore } = await import('../server/db.js'));
  const { hashPassword } = await import('../shared/password.js');
  store = await getStore();
  await store.putRecord('schools', rec('school-a', 'school-a', { name: 'Alpha School' }));
  await store.putRecord('schools', rec('school-b', 'school-b', { name: 'Beta School' }));
  await store.putRecord('settings', rec('school-a:results_checker', 'school-a', { key: 'results_checker', value: { enabled: true } }));
  await store.putRecord('settings', rec('school-a:notifications', 'school-a', { key: 'notifications', value: { result_ready: true, payment_receipts: true } }));
  await store.putRecord('academicYears', rec('year-old', 'school-a', { name: '2025/2026', is_current: false }));
  await store.putRecord('academicYears', rec('year-current', 'school-a', { name: '2026/2027', is_current: true }));
  await store.putRecord('terms', rec('term-old', 'school-a', { year_id: 'year-old', name: 'Term 1', number: 1, locked: true }));
  await store.putRecord('terms', rec('term-current', 'school-a', { year_id: 'year-current', name: 'Term 1', number: 1, locked: true }));
  await store.putRecord('classes', rec('class-old', 'school-a', { year_id: 'year-old', name: 'Basic 5' }));
  await store.putRecord('classes', rec('class-current', 'school-a', { year_id: 'year-current', name: 'Basic 6' }));
  await store.putRecord('subjects', rec('subject-math', 'school-a', { name: 'Mathematics', short_name: 'MATH' }));
  await store.putRecord('classSubjects', rec('cs-old', 'school-a', { class_id: 'class-old', subject_id: 'subject-math', order: 1 }));
  await store.putRecord('classSubjects', rec('cs-current', 'school-a', { class_id: 'class-current', subject_id: 'subject-math', order: 1 }));
  await store.putRecord('students', rec('student-1', 'school-a', {
    name: 'Kofi Mensah', index_number: 'FEC-001', date_of_birth: '2014-03-14', guardian_name: 'Mr. Mensah', guardian_phone: '0244111111',
    parent_history_opt_in: true, notification_consent: { whatsapp: true, sms: false, updated_at: TS },
  }));
  await store.putRecord('students', rec('student-2', 'school-a', {
    name: 'Ama Serwaa', index_number: 'FEC-002', date_of_birth: '2014-07-02', guardian_name: 'Mrs. Serwaa', guardian_phone: '0244222222',
    parent_history_opt_in: false, notification_consent: { whatsapp: false, sms: false },
  }));
  await store.putRecord('enrollments', rec('en-old', 'school-a', { student_id: 'student-1', class_id: 'class-old', year_id: 'year-old' }));
  await store.putRecord('enrollments', rec('en-current', 'school-a', { student_id: 'student-1', class_id: 'class-current', year_id: 'year-current' }));
  await store.putRecord('scoreEntries', rec('score-old', 'school-a', { student_id: 'student-1', class_id: 'class-old', term_id: 'term-old', subject_id: 'subject-math', class_score: 40, exam_score: 50, class_max: 100, exam_max: 100 }));
  await store.putRecord('scoreEntries', rec('score-current', 'school-a', { student_id: 'student-1', class_id: 'class-current', term_id: 'term-current', subject_id: 'subject-math', class_score: 60, exam_score: 70, class_max: 100, exam_max: 100 }));
  await store.putRecord('feeStructures', rec('fees-old', 'school-a', { class_id: 'class-old', term_id: 'term-old', items: [{ name: 'Tuition', amount: 30000 }] }));
  await store.putRecord('feeStructures', rec('fees-current', 'school-a', { class_id: 'class-current', term_id: 'term-current', items: [{ name: 'Tuition', amount: 30000 }] }));
  await store.putRecord('payments', rec('payment-old', 'school-a', { student_id: 'student-1', term_id: 'term-old', year_id: 'year-old', amount: 20000, method: 'cash', paid_on: '2026-01-10', receipt_number: 'OLD-1' }));
  await store.putRecord('payments', rec('payment-current', 'school-a', { student_id: 'student-1', term_id: 'term-current', year_id: 'year-current', amount: 10000, method: 'cash', paid_on: '2026-12-10', receipt_number: 'NEW-1' }));
  const pw = await hashPassword(adminPassword);
  await store.putRecord('users', rec('admin-1', 'school-a', {
    name: 'School Admin', username: 'admin', role: 'school_admin', active: true,
    password_hash: pw.hash, password_salt: pw.salt, password_iterations: pw.iterations,
  }));
  const app = createApiApp();
  await new Promise((resolve) => { server = app.listen(0, '127.0.0.1', resolve); });
  base = `http://127.0.0.1:${server.address().port}`;
});

afterAll(async () => {
  if (server) await new Promise((resolve) => server.close(resolve));
  if (store) await store.close();
  fs.rmSync(tmpDir, { recursive: true, force: true });
});

describe('guardian parent portal', () => {
  it('keeps previous terms out of the no-login checker but allows verified history and receipts', async () => {
    const oldWithoutPhone = await call('POST', '/api/public/results', { body: { school_id: 'school-a', index_number: 'FEC-001', date_of_birth: '2014-03-14', term_id: 'term-old' } });
    expect(oldWithoutPhone.status).toBe(404);
    const current = await call('POST', '/api/public/results', { body: { school_id: 'school-a', index_number: 'FEC-001', date_of_birth: '2014-03-14', term_id: 'term-current' } });
    expect(current.status).toBe(200);
    expect(current.data.history_allowed).toBe(false);
    expect(JSON.stringify(current.data)).not.toContain('Mr. Mensah');

    const login = await call('POST', '/api/public/parent/login', { body: { school_id: 'school-a', index_number: 'FEC-001', date_of_birth: '2014-03-14', guardian_phone: '0244111111' } });
    expect(login.status).toBe(200);
    expect(login.data.token).toBeTruthy();
    const token = login.data.token;
    const history = await call('POST', '/api/public/parent/history', { token, body: {} });
    expect(history.status).toBe(200);
    expect(history.data.history.map((item) => item.term_id).sort()).toEqual(['term-current', 'term-old']);
    expect(history.data.receipts).toHaveLength(2);
    expect(history.data.receipts.find((item) => item.term_id === 'term-old').total_paid).toBe(20000);
    const oldResult = await call('POST', '/api/public/parent/result', { token, body: { term_id: 'term-old' } });
    expect(oldResult.status).toBe(200);
    expect(oldResult.data.term.id).toBe('term-old');
    expect(oldResult.data.history_allowed).toBe(true);
  });

  it('rejects a wrong guardian phone and binds a session to its student', async () => {
    const wrong = await call('POST', '/api/public/parent/login', { body: { school_id: 'school-a', index_number: 'FEC-001', date_of_birth: '2014-03-14', guardian_phone: '0244999999' } });
    expect(wrong.status).toBe(404);
    const login = await call('POST', '/api/public/parent/login', { body: { school_id: 'school-a', index_number: 'FEC-001', date_of_birth: '2014-03-14', guardian_phone: '0244111111' } });
    const otherStudent = await call('POST', '/api/public/parent/result', { token: login.data.token, body: { term_id: 'term-old', student_id: 'student-2' } });
    expect(otherStudent.status).toBe(200);
    expect(otherStudent.data.student.id).toBe('student-1');
  });

  it('revalidates consent on every parent session request', async () => {
    const login = await call('POST', '/api/public/parent/login', { body: { school_id: 'school-a', index_number: 'FEC-001', date_of_birth: '2014-03-14', guardian_phone: '0244111111' } });
    const student = await store.getRecord('students', 'student-1');
    await store.putRecord('students', { ...student, parent_history_opt_in: false });
    const revoked = await call('POST', '/api/public/parent/history', { token: login.data.token, body: {} });
    expect(revoked.status).toBe(401);
    await store.putRecord('students', { ...student, parent_history_opt_in: true });
  });
});

describe('consent-checked notification queue', () => {
  it('queues only the consented channel and marks sent only after provider acceptance', async () => {
    const { queuePaymentNotification, deliverNotification } = await import('../server/notifications.js');
    const payment = await store.getRecord('payments', 'payment-old');
    const queued = await queuePaymentNotification('school-a', payment);
    expect(queued.queued).toBe(1);
    expect(queued.skipped).toBe(1);
    const events = await store.listServerEvents({ kind: 'notification', schoolId: 'school-a' });
    const event = events.find((item) => item.source_id === 'payment-old');
    expect(event.channel).toBe('whatsapp');
    expect(event.status).toBe('queued');
    const blocked = await deliverNotification(event.id, { fetchImpl: async () => { throw new Error('should not fetch without a provider'); } });
    expect(blocked.status).toBe('blocked');

    process.env.NOTIFICATION_WEBHOOK_URL = 'https://provider.example.test/messages';
    const accepted = await deliverNotification(event.id, { fetchImpl: async () => ({ ok: true, status: 202, json: async () => ({ status: 'accepted', id: 'provider-1' }) }) });
    expect(accepted.status).toBe('sent');
    expect((await store.getServerEvent(event.id)).provider_id).toBe('provider-1');

    const second = await store.getRecord('payments', 'payment-current');
    await queuePaymentNotification('school-a', second);
    const secondEvent = (await store.listServerEvents({ kind: 'notification', schoolId: 'school-a' })).find((item) => item.source_id === 'payment-current');
    const failed = await deliverNotification(secondEvent.id, { fetchImpl: async () => ({ ok: false, status: 503, json: async () => ({}) }) });
    expect(failed.status).toBe('failed');
    expect((await store.getServerEvent(secondEvent.id)).status).toBe('failed');
    delete process.env.NOTIFICATION_WEBHOOK_URL;
  });
});

describe('administrator MFA and audit', () => {
  it('matches RFC 6238 SHA-1 test vectors', async () => {
    const { totp, verifyTotp } = await import('../server/mfa.js');
    const secret = 'GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ';
    expect(totp(secret, 59 * 1000)).toBe('287082');
    expect(totp(secret, 1111111109 * 1000)).toBe('081804');
    expect(verifyTotp(secret, '287082', 59 * 1000)).toBe(true);
    expect(verifyTotp(secret, '000000', 59 * 1000)).toBe(false);
  });

  it('requires a TOTP after password login and protects audit routes', async () => {
    const { totp } = await import('../server/mfa.js');
    const initial = await call('POST', '/api/auth/login', { body: { username: 'admin', password: adminPassword } });
    expect(initial.status).toBe(200);
    const setup = await call('POST', '/api/auth/mfa/setup', { token: initial.data.token, body: { current_password: adminPassword } });
    expect(setup.status).toBe(200);
    const enabled = await call('POST', '/api/auth/mfa/enable', { token: initial.data.token, body: { current_password: adminPassword, code: totp(setup.data.secret) } });
    expect(enabled.status).toBe(200);
    const challenged = await call('POST', '/api/auth/login', { body: { username: 'admin', password: adminPassword } });
    expect(challenged.status).toBe(202);
    expect(challenged.data.requires_mfa).toBe(true);
    const verified = await call('POST', '/api/auth/verify-mfa', { body: { challenge: challenged.data.challenge, code: totp(setup.data.secret) } });
    expect(verified.status).toBe(200);
    expect(verified.data.token).toBeTruthy();
    const audit = await call('GET', '/api/audit', { token: verified.data.token });
    expect(audit.status).toBe(200);
    expect(audit.data.events.some((event) => event.action === 'auth.mfa_verified')).toBe(true);
    const monitoring = await call('GET', '/api/monitoring', { token: verified.data.token });
    expect(monitoring.status).toBe(200);
    expect(monitoring.data.schools.map((school) => school.id)).toEqual(['school-a']);
  });
});
