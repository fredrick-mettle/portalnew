// Public results checker API tests: school list only shows opted-in schools, the DOB must
// match, and a full result payload (subjects, positions, attendance, fees, remarks) comes
// back for the right student. Boots the real Express app on a temp SQLite store.
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'sp-public-test-'));
process.env.DATA_DIR = tmpDir;
process.env.SUPERADMIN_PASSWORD = 'super-secret-123';
process.env.PUBLIC_RATE_LIMIT = '1000';
delete process.env.DATABASE_URL;

let server;
let base;
let getStore;

async function call(method, url, { body } = {}) {
  const res = await fetch(base + url, {
    method,
    headers: body !== undefined ? { 'Content-Type': 'application/json' } : {},
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });
  const text = await res.text();
  let data = null;
  try { data = text ? JSON.parse(text) : null; } catch { data = { raw: text }; }
  return { status: res.status, data };
}

const TS = '2026-12-20T10:00:00.000Z';
const rec = (id, schoolId, extra = {}) => ({ id, school_id: schoolId, created_at: TS, updated_at: TS, deleted_at: null, device_id: 'dev-1', ...extra });

beforeAll(async () => {
  const { createApiApp } = await import('../server/app.js');
  ({ getStore } = await import('../server/db.js'));
  const { ensureSuperAdmin } = await import('../server/auth.js');
  await ensureSuperAdmin();
  const store = await getStore();

  // School A: checker ON, fully seeded. School B: checker OFF. School C: checker ON but deleted.
  await store.putRecord('schools', rec('school-a', 'school-a', { name: 'Alpha Basic School', motto: 'Wisdom', address: 'Accra', phone: '0244000001', email: '', headteacher_name: 'Mrs. Head', logo: null }));
  await store.putRecord('schools', rec('school-b', 'school-b', { name: 'Beta Academy', motto: '', address: '', phone: '', email: '', headteacher_name: '', logo: null }));
  await store.putRecord('schools', rec('school-c', 'school-c', { name: 'Gone School', motto: '', address: '', phone: '', email: '', headteacher_name: '', logo: null, deleted_at: TS }));
  await store.putRecord('settings', rec('school-a:results_checker', 'school-a', { key: 'results_checker', value: { enabled: true } }));
  await store.putRecord('settings', rec('school-c:results_checker', 'school-c', { key: 'results_checker', value: { enabled: true } }));

  await store.putRecord('academicYears', rec('year-a', 'school-a', { name: '2026/2027', is_current: true }));
  await store.putRecord('terms', rec('term-a1', 'school-a', { year_id: 'year-a', name: 'Term 1', number: 1, locked: false }));
  await store.putRecord('terms', rec('term-a2', 'school-a', { year_id: 'year-a', name: 'Term 2', number: 2, locked: false }));
  await store.putRecord('classes', rec('class-a', 'school-a', { year_id: 'year-a', name: 'Basic 1', level: 'b1', stage: 'primary', order: 3 }));
  await store.putRecord('subjects', rec('sub-eng', 'school-a', { name: 'English Language', short_name: 'ENG', is_core: true }));
  await store.putRecord('subjects', rec('sub-math', 'school-a', { name: 'Mathematics', short_name: 'MATH', is_core: true }));
  await store.putRecord('classSubjects', rec('cs-1', 'school-a', { class_id: 'class-a', subject_id: 'sub-eng', order: 1 }));
  await store.putRecord('classSubjects', rec('cs-2', 'school-a', { class_id: 'class-a', subject_id: 'sub-math', order: 2 }));
  await store.putRecord('students', rec('st-1', 'school-a', { name: 'Kofi Mensah', index_number: 'FEC-001', gender: 'M', date_of_birth: '2018-03-14', guardian_name: 'Mr. Mensah', guardian_phone: '0244111111', status: 'active' }));
  await store.putRecord('students', rec('st-2', 'school-a', { name: 'Ama Serwaa', index_number: 'FEC-002', gender: 'F', date_of_birth: '2018-07-02', guardian_name: 'Mrs. Serwaa', guardian_phone: '0244222222', status: 'active' }));
  await store.putRecord('enrollments', rec('en-1', 'school-a', { year_id: 'year-a', class_id: 'class-a', student_id: 'st-1', status: 'active' }));
  await store.putRecord('enrollments', rec('en-2', 'school-a', { year_id: 'year-a', class_id: 'class-a', student_id: 'st-2', status: 'active' }));

  // Term 1 scores (weights default 50/50): Kofi ENG 42.5, MATH 52.5 -> average 47.5 (1st);
  // Ama ENG 32.5, MATH 37.5 -> average 35.0 (2nd). Term 2: Kofi ENG only.
  const score = (id, term, subject, student, cs, es) => store.putRecord('scoreEntries', rec(id, 'school-a', {
    term_id: term, class_id: 'class-a', subject_id: subject, student_id: student, class_score: cs, exam_score: es, class_max: 100, exam_max: 100,
  }));
  await score('sc-1', 'term-a1', 'sub-eng', 'st-1', 40, 45);
  await score('sc-2', 'term-a1', 'sub-math', 'st-1', 50, 55);
  await score('sc-3', 'term-a1', 'sub-eng', 'st-2', 30, 35);
  await score('sc-4', 'term-a1', 'sub-math', 'st-2', 35, 40);
  await score('sc-5', 'term-a2', 'sub-eng', 'st-1', 60, 65);

  await store.putRecord('reportComments', rec('rc-1', 'school-a', { term_id: 'term-a1', student_id: 'st-1', conduct: 'Excellent', attitude: 'Very Good', interest: 'Reading', teacher_comment: 'Well done Kofi.', headteacher_comment: 'Keep it up.', attendance_note: '' }));
  await store.putRecord('attendance', rec('at-1', 'school-a', { term_id: 'term-a1', class_id: 'class-a', student_id: 'st-1', date: '2026-12-01', status: 'present', note: '' }));
  await store.putRecord('attendance', rec('at-2', 'school-a', { term_id: 'term-a1', class_id: 'class-a', student_id: 'st-1', date: '2026-12-02', status: 'present', note: '' }));
  await store.putRecord('attendance', rec('at-3', 'school-a', { term_id: 'term-a1', class_id: 'class-a', student_id: 'st-1', date: '2026-12-03', status: 'absent', note: '' }));
  await store.putRecord('feeStructures', rec('fs-1', 'school-a', { year_id: 'year-a', term_id: 'term-a1', class_id: 'class-a', name: 'Term fees', items: [{ name: 'Tuition', amount: 30000 }], total: 30000 }));
  await store.putRecord('payments', rec('pay-1', 'school-a', { student_id: 'st-1', year_id: 'year-a', term_id: 'term-a1', amount: 20000, method: 'cash', reference: '', note: '', paid_on: '2026-12-10', receipt_number: 'RCT-000001', recorded_by: null, discount: null }));

  const app = createApiApp();
  await new Promise((resolve) => { server = app.listen(0, '127.0.0.1', resolve); });
  base = `http://127.0.0.1:${server.address().port}`;
});

afterAll(async () => {
  await new Promise((resolve) => server.close(resolve));
  const store = await getStore();
  await store.close();
});

describe('GET /api/public/schools', () => {
  it('lists only live schools that opted in, with names only', async () => {
    const res = await call('GET', '/api/public/schools');
    expect(res.status).toBe(200);
    expect(res.data.schools).toEqual([{ id: 'school-a', name: 'Alpha Basic School', motto: 'Wisdom' }]);
  });
});

describe('POST /api/public/results', () => {
  it('rejects a wrong date of birth with a generic no-match answer', async () => {
    const res = await call('POST', '/api/public/results', { body: { school_id: 'school-a', index_number: 'FEC-001', date_of_birth: '1999-01-01' } });
    expect(res.status).toBe(404);
    expect(res.data.error).toMatch(/No student matches/);
  });

  it('rejects an unknown index number the same way', async () => {
    const res = await call('POST', '/api/public/results', { body: { school_id: 'school-a', index_number: 'NOPE-9', date_of_birth: '2018-03-14' } });
    expect(res.status).toBe(404);
    expect(res.data.error).toMatch(/No student matches/);
  });

  it('refuses schools that did not switch the checker on', async () => {
    const res = await call('POST', '/api/public/results', { body: { school_id: 'school-b', index_number: 'FEC-001', date_of_birth: '2018-03-14' } });
    expect(res.status).toBe(404);
    expect(res.data.error).toMatch(/not available/);
  });

  it('rejects missing fields', async () => {
    const res = await call('POST', '/api/public/results', { body: { school_id: 'school-a' } });
    expect(res.status).toBe(400);
  });

  it('returns the full Term 1 result for the right student (index is case-insensitive)', async () => {
    const res = await call('POST', '/api/public/results', { body: { school_id: 'school-a', index_number: 'fec-001', date_of_birth: '2018-03-14', term_id: 'term-a1' } });
    expect(res.status).toBe(200);
    const d = res.data;
    expect(d.school.name).toBe('Alpha Basic School');
    expect(d.student).toMatchObject({ name: 'Kofi Mensah', index_number: 'FEC-001' });
    expect(d.class_name).toBe('Basic 1');
    expect(d.year_name).toBe('2026/2027');
    expect(d.terms.map((t) => t.has_scores)).toEqual([true, true]);
    expect(d.term).toMatchObject({ id: 'term-a1', name: 'Term 1' });

    const r = d.result;
    expect(r.subjects).toHaveLength(2);
    const eng = r.subjects.find((s) => s.name === 'English Language');
    expect(eng).toMatchObject({ class_score: 40, exam_score: 45, total: 42.5, grade: '5', remark: 'Pass' });
    expect(r.subjects.find((s) => s.name === 'Mathematics')).toMatchObject({ total: 52.5, grade: '4' });
    expect(r.average).toBe(47.5);
    expect(r.position).toBe(1);
    expect(r.class_size).toBe(2);
    expect(r.class_average).toBe(41.25);
    expect(r.grade).toBe('5');

    expect(d.attendance).toMatchObject({ present: 2, absent: 1, total: 3, presentRate: 66.7 });
    expect(d.fees).toEqual({ due: 30000, paid: 20000, balance: 10000 });
    expect(d.comment).toMatchObject({ conduct: 'Excellent', teacher_comment: 'Well done Kofi.', headteacher_comment: 'Keep it up.' });
  });

  it('defaults to the latest term that has scores when no term is given', async () => {
    const res = await call('POST', '/api/public/results', { body: { school_id: 'school-a', index_number: 'FEC-001', date_of_birth: '2018-03-14' } });
    expect(res.status).toBe(200);
    expect(res.data.term.id).toBe('term-a2');
    expect(res.data.result.subjects).toHaveLength(1);
    expect(res.data.result.subjects[0]).toMatchObject({ name: 'English Language', total: 62.5 });
  });

  it('never returns other students in the class list', async () => {
    const res = await call('POST', '/api/public/results', { body: { school_id: 'school-a', index_number: 'FEC-001', date_of_birth: '2018-03-14', term_id: 'term-a1' } });
    const text = JSON.stringify(res.data);
    expect(text).not.toMatch(/Ama Serwaa/);
    expect(text).not.toMatch(/FEC-002/);
  });
});
