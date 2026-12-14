// End-to-end "teacher journey" test. Drives the REAL app data layer — Dexie, src/db/ops.js,
// src/db/school.js, the sync engine and the API client — against a REAL running API server.
//
// Device A (school admin) registers, runs setup, adds students, enters scores, attendance and
// fees, then syncs. Then the device switches identity to Device B (a second IndexedDB database
// in the same process, i.e. a separate phone) and signs in as the class teacher: it must
// receive only her class, edit a score, push it back, and be blocked from other classes.
// Finally Device A signs back in, pulls the teacher's edit, and a conflict + term lock are tested.
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import 'fake-indexeddb/auto';
import Dexie from 'dexie';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'sp-journey-'));
process.env.DATA_DIR = tmpDir;
process.env.SUPERADMIN_PASSWORD = 'super-secret-123';
delete process.env.DATABASE_URL;

const realFetch = globalThis.fetch;
let base; let server;

let db; let ops; let school; let engine; let apiMod; let grading; let fees; let attendance; let repo;
let schemaStores;
let originalDeviceName;

/** Simulate a brand-new device: reopen the app's Dexie database under a different name
 *  (a separate IndexedDB database = a separate phone). `db` is still the same object, so
 *  every app module that imported it talks to the new device's data. */
async function switchDevice(deviceName) {
  db.close();
  db.name = deviceName;
  const fresh = new Dexie(deviceName);
  fresh.version(1).stores({ ...schemaStores });
  await fresh.open();
  // Point the app's db object at the freshly opened database (some Dexie fields are
  // getter-only, so copy what we can and rebind the methods to the new instance).
  for (const key of Object.keys(fresh)) {
    try { db[key] = fresh[key]; } catch { /* getter-only field, skip */ }
  }
  db._dbSchema = fresh._dbSchema;
  db._stores = fresh._stores;
  db._state = fresh._state;
  db.backendDB = fresh.backendDB;
  db._transaction = fresh._transaction.bind(fresh);
  db._whenReady = fresh._whenReady.bind(fresh);
  db.close = fresh.close.bind(fresh);
  db.isOpen = fresh.isOpen.bind(fresh);
  db.table = fresh.table.bind(fresh);
  db.transaction = fresh.transaction.bind(fresh);
  db.open = fresh.open.bind(fresh);
  for (const t of fresh.tables) {
    if (!db._allTables || !db._allTables[t.name]) continue;
    db._allTables[t.name] = t;
  }
  repo.resetDeviceIdCache();
  await repo.getDeviceId();
}

beforeAll(async () => {
  const { createApiApp } = await import('../server/app.js');
  const { ensureSuperAdmin } = await import('../server/auth.js');
  await ensureSuperAdmin();
  const app = createApiApp();
  await new Promise((resolve) => { server = app.listen(0, '127.0.0.1', resolve); });
  base = `http://127.0.0.1:${server.address().port}`;

  // The app calls fetch('/api/...'); route those to the test server.
  globalThis.fetch = (url, init) => realFetch(typeof url === 'string' && url.startsWith('/') ? base + url : url, init);
  // Node 22 has a read-only global navigator; the sync engine checks navigator.onLine.
  Object.defineProperty(globalThis, 'navigator', { value: { onLine: true }, configurable: true, writable: true });

  const dbModule = await import('../src/db/db.js');
  db = dbModule.db;
  await db.open();
  originalDeviceName = db.name;
  // Capture the store schema so we can recreate identical databases for other devices.
  schemaStores = {};
  for (const t of db.tables) schemaStores[t.name] = t.schema.primKey.src + t.schema.indexes.map((i) => `, ${i.src}`).join('');
  for (const [name, src] of Object.entries(db._allStores || {})) schemaStores[name] = src;

  ops = await import('../src/db/ops.js');
  school = await import('../src/db/school.js');
  engine = await import('../src/sync/engine.js');
  apiMod = await import('../src/sync/api.js');
  repo = await import('../src/db/repo.js');
  grading = await import('../src/lib/calc/grading.js');
  fees = await import('../src/lib/calc/fees.js');
  attendance = await import('../src/lib/calc/attendance.js');
});

afterAll(async () => {
  globalThis.fetch = realFetch;
  await new Promise((resolve) => server.close(resolve));
  const { getStore } = await import('../server/db.js');
  const store = await getStore();
  await store.close();
  fs.rmSync(tmpDir, { recursive: true, force: true });
});

let adminId; let adminToken; let schoolId;
let yearId; let termId;
let classB1; let classB2; let eng; let math;
let s1; let s2; let s3; let s4;
let teacherId;

describe('Device A — school admin sets up the school', () => {
  it('registers online and starts a session', async () => {
    const res = await apiMod.api('/auth/register-school', {
      method: 'POST',
      body: { school_name: 'Bright Future Basic', admin_name: 'Grace Owusu', username: 'grace', password: 'secret123', phone: '0244000000' },
    });
    adminToken = res.token; schoolId = res.school.id; adminId = res.user.id;
    await db.schools.put(res.school);
    await db.users.put(res.user);
    await engine.setSession({ token: res.token, user: res.user, school: res.school });
    await repo.setMeta('active_user_id', adminId);
    expect(adminToken).toBeTruthy();
  });

  it('creates the year (3 terms), classes, subjects, teachers and grading settings', async () => {
    const { year, terms } = await school.createYear(schoolId, { name: '2025/2026', makeCurrent: true });
    yearId = year.id; termId = terms[0].id;
    expect(terms.map((t) => t.number)).toEqual([1, 2, 3]);
    classB1 = await school.createClass(schoolId, { yearId, level: 'b1', name: 'Basic 1', order: 3 });
    classB2 = await school.createClass(schoolId, { yearId, level: 'b2', name: 'Basic 2', order: 4 });
    eng = await school.createSubject(schoolId, { name: 'English Language', shortName: 'ENG' });
    math = await school.createSubject(schoolId, { name: 'Mathematics', shortName: 'MATH' });
    await school.offerSubjects(schoolId, classB1.id, [eng.id, math.id]);
    await school.offerSubjects(schoolId, classB2.id, [eng.id, math.id]);
    await school.saveWeights(schoolId, { class: 50, exam: 50 });
    await school.seedMessageTemplates(schoolId);
    const t = await school.createStaff(schoolId, { name: 'Ama Tetteh', username: 'amat', password: 'teach123', role: 'class_teacher' });
    teacherId = t.id;
    await repo.update('classes', classB1.id, { class_teacher_id: teacherId });
    await school.assignTeacher(schoolId, { yearId, teacherId, classId: classB1.id, kind: 'class' });
  });

  it('adds students (one with a photo) and enrolls them', async () => {
    s1 = await ops.addStudent(schoolId, { name: 'Kofi Mensah', gender: 'male', guardian_name: 'Yaw Mensah', guardian_phone: '0244111111' }, classB1.id, yearId);
    s2 = await ops.addStudent(schoolId, { name: 'Ama Serwaa', gender: 'female', guardian_phone: '0244222222' }, classB1.id, yearId);
    s3 = await ops.addStudent(schoolId, { name: 'Yaw Boateng', gender: 'male', guardian_phone: '0244333333', photo: 'data:image/png;base64,iVBORw0KGgo=' }, classB1.id, yearId);
    s4 = await ops.addStudent(schoolId, { name: 'Abena Asante', gender: 'female' }, classB2.id, yearId);
    const inB1 = (await db.enrollments.where('class_id').equals(classB1.id).toArray()).filter((e) => !e.deleted_at);
    expect(inB1).toHaveLength(3);
  });

  it('enters scores and gets the right totals, grades and positions', async () => {
    const marks = { [s1.id]: [42, 38], [s2.id]: [35, 31], [s3.id]: [20, 15] }; // class, exam (each max 100)
    for (const [sid, [c, e]] of Object.entries(marks)) {
      await ops.saveScore(schoolId, { term_id: termId, class_id: classB1.id, subject_id: eng.id, student_id: sid, class_score: c, exam_score: e });
    }
    await ops.saveScore(schoolId, { term_id: termId, class_id: classB1.id, subject_id: math.id, student_id: s1.id, class_score: 48, exam_score: 46 });
    await ops.saveScore(schoolId, { term_id: termId, class_id: classB1.id, subject_id: math.id, student_id: s2.id, class_score: 30, exam_score: 25 });
    const entries = await ops.loadClassScores({ term_id: termId, class_id: classB1.id });
    expect(entries).toHaveLength(5);

    // Kofi English: 42×50% + 38×50% = 40.0; Math: 48×50% + 46×50% = 47.0 → average 43.5 → grade 5 "Pass"
    const kofiEng = grading.weightedTotal({ class_score: 42, exam_score: 38 });
    expect(kofiEng).toBe(40);
    const sheet = grading.classBroadsheet({
      students: [s1, s2, s3].map((s) => ({ id: s.id, name: s.name })),
      scoresByStudent: new Map([
        [s1.id, entries.filter((e) => e.student_id === s1.id)],
        [s2.id, entries.filter((e) => e.student_id === s2.id)],
        [s3.id, entries.filter((e) => e.student_id === s3.id)],
      ]),
      subjects: [{ id: eng.id, name: eng.name, short_name: 'ENG' }, { id: math.id, name: math.name, short_name: 'MATH' }],
      weights: { class: 50, exam: 50 },
      scale: (await import('../shared/constants.js')).DEFAULT_GRADE_SCALE,
    });
    expect(sheet[0].student.id).toBe(s1.id);
    expect(sheet[0].position).toBe(1);
    expect(sheet[0].average).toBe(43.5); // (40+47)/2
    expect(sheet[0].subjects.find((x) => x.subject_id === eng.id).total).toBe(40);
    expect(sheet[0].subjects.find((x) => x.subject_id === math.id).total).toBe(47);
    expect(sheet[1].student.id).toBe(s2.id); // (33 + 27.5)/2 = 30.25
    expect(sheet[1].average).toBe(30.25);
    expect(sheet[2].student.id).toBe(s3.id); // only English entered: 20×50% + 15×50% = 17.5
    expect(sheet[2].average).toBe(17.5);
    expect(sheet[2].subjects.find((x) => x.subject_id === math.id)).toBeUndefined(); // no maths entry for Yaw
  });

  it('marks attendance for the class', async () => {
    const date = '2026-03-02';
    await ops.markClassAttendance(schoolId, { term_id: termId, class_id: classB1.id, studentIds: [s1.id, s2.id, s3.id], date, status: 'present' });
    await new Promise((r) => setTimeout(r, 2));
    await ops.markAttendance(schoolId, { term_id: termId, class_id: classB1.id, student_id: s3.id, date, status: 'absent', note: 'sick' });
    const reg = await ops.loadRegister({ class_id: classB1.id, date });
    expect(reg).toHaveLength(3);
    expect(reg.find((r) => r.student_id === s3.id).status).toBe('absent');
    const totals = attendance.attendanceTotals(await ops.loadTermAttendance({ term_id: termId, class_id: classB1.id }));
    expect(totals.present).toBe(2);
    expect(totals.absent).toBe(1);
  });

  it('sets up fees, records a MoMo payment and computes the balance', async () => {
    await ops.saveFeeStructure(schoolId, { year_id: yearId, term_id: termId, class_id: classB1.id, name: 'Term 1 fees', items: [{ name: 'Tuition', amount: 30000 }, { name: 'PTA', amount: 5000 }] });
    const pay = await ops.recordPayment(schoolId, { student_id: s1.id, year_id: yearId, term_id: termId, amount: 20000, method: 'momo_mtn', reference: 'MP2403.1234', paid_on: '2026-03-01' });
    expect(pay.receipt_number).toBe('RCT-000001');
    const structures = (await db.feeStructures.toArray()).filter((f) => !f.deleted_at);
    const payments = (await db.payments.toArray()).filter((p) => !p.deleted_at);
    expect(fees.structureTotal(structures[0])).toBe(35000);
    const arr = fees.arrearsFor({ structure: structures[0], payments, termId });
    expect(arr).toEqual({ due: 35000, paid: 20000, balance: 15000 });
  });

  it('syncs to the server and empties the outbox', async () => {
    const res = await engine.syncNow({ force: true });
    expect(res.ok).toBe(true);
    expect(res.pushed).toBeGreaterThan(20);
    expect(await db.outbox.count()).toBe(0);
  });

  it('re-pushing the same outbox records (a retry after a dropped response) does not inflate the sequence', async () => {
    const { getStore } = await import('../server/db.js');
    const store = await getStore();
    const before = await store.currentSeq();
    // Simulate the client retrying a push it never saw acknowledged: queue every record again.
    for (const table of ['students', 'classes', 'terms', 'scoreEntries', 'payments']) {
      for (const row of await db.table(table).toArray()) {
        await db.outbox.add({ table, record_id: row.id, op: 'put', created_at: row.updated_at });
      }
    }
    expect(await db.outbox.count()).toBeGreaterThan(0);
    const res = await engine.syncNow({ force: true });
    expect(res.ok).toBe(true);
    expect(res.pushed).toBeGreaterThan(0);
    expect(await db.outbox.count()).toBe(0);
    // Nothing changed on the server, so no sequence numbers were used and nothing was rejected.
    expect(await store.currentSeq()).toBe(before);
    expect(res.rejected).toBe(0);
  });
});

describe('Device B — class teacher signs in on a fresh phone', () => {
  beforeAll(async () => {
    await switchDevice('schoolportal-device-b');
  });

  it('signs in and pulls only her class and students', async () => {
    await engine.clearSession();
    const res = await apiMod.api('/auth/login', { method: 'POST', body: { username: 'amat', password: 'teach123' } });
    expect(res.school.name).toBe('Bright Future Basic');
    await db.users.put(res.user);
    await db.schools.put(res.school);
    await engine.setSession({ token: res.token, user: res.user, school: res.school });

    const sync = await engine.syncNow({ force: true });
    expect(sync.ok).toBe(true);
    expect(sync.applied).toBeGreaterThan(8);

    const classes = (await db.classes.toArray()).filter((c) => !c.deleted_at);
    expect(classes.map((c) => c.id)).toEqual([classB1.id]);
    const students = (await db.students.toArray()).filter((s) => !s.deleted_at);
    expect(students.map((s) => s.id).sort()).toEqual([s1.id, s2.id, s3.id].sort());
    expect((await db.scoreEntries.toArray()).filter((e) => !e.deleted_at)).toHaveLength(5);
    expect((await db.terms.toArray()).filter((t) => !t.deleted_at)).toHaveLength(3);
    // Password hashes of other staff are not sent to a teacher.
    const adminRow = (await db.users.toArray()).find((u) => u.id === adminId);
    if (adminRow) expect(adminRow.password_hash).toBeUndefined();
  });

  it('edits a score, syncs it back, and is blocked from writing another class', async () => {
    await ops.saveScore(schoolId, { term_id: termId, class_id: classB1.id, subject_id: eng.id, student_id: s3.id, class_score: 20, exam_score: 25 });
    const sync = await engine.syncNow({ force: true });
    expect(sync.ok).toBe(true);
    expect(sync.pushed).toBe(1);

    // Try to write a Basic 2 score — outside her scope; the server must reject it.
    await repo.create('scoreEntries', schoolId, { term_id: termId, class_id: classB2.id, subject_id: eng.id, student_id: s4.id, class_score: 10, exam_score: 10, class_max: 100, exam_max: 100 });
    const res = await engine.syncNow({ force: true });
    expect(res.ok).toBe(true);
    expect(res.rejected).toBe(1);
    const logged = await db.conflicts.toArray();
    expect(logged.some((c) => c.table === 'scoreEntries' && /not allowed/i.test(c.note))).toBe(true);
    const adminCheck = await apiMod.api('/sync', { method: 'POST', token: adminToken, body: { device_id: 'check', since: 0, changes: {} } });
    const all = adminCheck.tables.scoreEntries || [];
    expect(all.some((r) => r.class_id === classB2.id)).toBe(false);
  });

  it('does not let the teacher see the other class after re-syncing', async () => {
    const sync = await engine.syncNow({ force: true });
    expect(sync.ok).toBe(true);
    const classes = (await db.classes.toArray()).filter((c) => !c.deleted_at);
    expect(classes.map((c) => c.id)).toEqual([classB1.id]);
  });
});

describe('Device A again — admin sees the teacher\'s edit; conflict + lock', () => {
  beforeAll(async () => {
    await switchDevice(originalDeviceName);
  });

  it('pulls the teacher\'s score correction', async () => {
    const res = await engine.syncNow({ force: true });
    expect(res.ok).toBe(true);
    const yawEng = await ops.findScoreEntry({ term_id: termId, class_id: classB1.id, subject_id: eng.id, student_id: s3.id });
    expect(yawEng.exam_score).toBe(25);
  });

  it('keeps the newer version when a stale device pushes an older edit', async () => {
    const entry = await ops.findScoreEntry({ term_id: termId, class_id: classB1.id, subject_id: eng.id, student_id: s1.id });
    await repo.update('scoreEntries', entry.id, { class_score: 45 }); // newer → wins
    await engine.syncNow({ force: true });
    const stale = { ...entry, class_score: 10, updated_at: '2020-01-01T00:00:00.000Z', device_id: 'stale-device' };
    const res = await apiMod.api('/sync', { method: 'POST', token: adminToken, body: { device_id: 'stale-device', since: 0, changes: { scoreEntries: [stale] } } });
    expect(res.conflicts).toHaveLength(1);
    expect(res.conflicts[0].winner).toBe('remote');
    expect(res.rejected[0].reason).toBe('older');
    const after = await ops.findScoreEntry({ term_id: termId, class_id: classB1.id, subject_id: eng.id, student_id: s1.id });
    expect(after.class_score).toBe(45);
  });

  it('locks the term and blocks further score edits in the data layer', async () => {
    await school.lockTerm(termId, { id: adminId });
    await expect(ops.saveScore(schoolId, { term_id: termId, class_id: classB1.id, subject_id: eng.id, student_id: s1.id, class_score: 99, exam_score: 99 }))
      .rejects.toThrow(/locked/i);
    await school.unlockTerm(termId);
    const ok = await ops.saveScore(schoolId, { term_id: termId, class_id: classB1.id, subject_id: eng.id, student_id: s1.id, class_score: 45, exam_score: 38 });
    expect(ok.class_score).toBe(45);
  });

  it('promotes Basic 1 students to Basic 2 in a new year', async () => {
    const { year: nextYear } = await school.createYear(schoolId, { name: '2026/2027', makeCurrent: true });
    const res = await school.promoteClass({ schoolId, fromClass: classB1, toYearId: nextYear.id, repeatIds: [s3.id] });
    expect(res.promoted).toBe(2);
    expect(res.repeated).toBe(1);
    expect(res.targetClass.level).toBe('b2');
    const next = (await db.enrollments.toArray()).filter((e) => !e.deleted_at && e.year_id === nextYear.id);
    const promoted = next.filter((e) => e.class_id === res.targetClass.id).map((e) => e.student_id).sort();
    expect(promoted).toEqual([s1.id, s2.id].sort());
    const repeated = next.filter((e) => e.class_id === res.repeatClass.id).map((e) => e.student_id);
    expect(repeated).toEqual([s3.id]);
  });
});
