// Demo school: sample data created on the device only. It must never enter the outbox,
// never sync, be safe to create twice, and be removable without touching real schools.
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import 'fake-indexeddb/auto';

let db; let demo; let repo; let engine; let repo2;
const realNav = globalThis.navigator;

beforeAll(async () => {
  Object.defineProperty(globalThis, 'navigator', { value: { onLine: true }, configurable: true, writable: true });
  ({ db } = await import('../src/db/db.js'));
  await db.open();
  demo = await import('../src/db/demo.js');
  repo = await import('../src/db/repo.js');
  engine = await import('../src/sync/engine.js');
});

afterAll(() => {
  Object.defineProperty(globalThis, 'navigator', { value: realNav, configurable: true, writable: true });
});

describe('demo school', () => {
  it('creates a complete sample school with staff, classes, students, scores, attendance, fees and settings', async () => {
    const { school, user, users } = await demo.createDemoSchool();
    expect(school.name).toBe('Demo Basic School');
    expect(user.role).toBe('school_admin');
    expect(users.map((u) => u.role).sort()).toEqual(['accountant', 'class_teacher', 'class_teacher', 'headteacher', 'school_admin']);

    const sid = school.id;
    const rows = async (table) => (await db.table(table).toArray()).filter((r) => r.school_id === sid && !r.deleted_at);
    expect((await rows('academicYears')).length).toBe(1);
    expect((await rows('terms')).length).toBe(3);
    expect((await rows('classes')).map((c) => c.name).sort()).toEqual(['Basic 1', 'Basic 2']);
    expect((await rows('subjects')).length).toBe(6);
    expect((await rows('students')).length).toBe(12);
    expect((await rows('enrollments')).length).toBe(12);
    // Basic 1: 6 students x 6 subjects = 36; Basic 2: 6 students x first 3 subjects = 18
    expect((await rows('scoreEntries')).length).toBe(54);
    expect((await rows('reportComments')).length).toBe(6);
    expect((await rows('attendance')).length).toBe(12 * 3);
    expect((await rows('feeStructures')).length).toBe(2);
    expect((await rows('payments')).length).toBeGreaterThan(5);
    expect((await rows('messageTemplates')).length).toBeGreaterThan(3);
    expect((await rows('timetableSlots')).length).toBe(9);
    expect(await repo.getSetting(sid, 'setup_complete', false)).toBe(true);

    // Every score is inside 0..100 and has both parts.
    for (const s of await rows('scoreEntries')) {
      expect(s.class_score).toBeGreaterThanOrEqual(0);
      expect(s.class_score).toBeLessThanOrEqual(100);
      expect(s.exam_score).toBeGreaterThanOrEqual(0);
      expect(s.exam_score).toBeLessThanOrEqual(100);
    }

    // Nothing was queued for sync: the demo is local-only.
    expect(await db.outbox.count()).toBe(0);
    // The demo admin can sign in with the documented demo password.
    const { verifyPassword } = await import('../shared/password.js');
    expect(await verifyPassword(demo.DEMO_PASSWORD, user)).toBe(true);
  });

  it('is idempotent — creating it again returns the same school without duplicating rows', async () => {
    const before = await db.students.count();
    const again = await demo.createDemoSchool();
    expect(again.school.name).toBe('Demo Basic School');
    expect(await db.students.count()).toBe(before);
    expect(await db.outbox.count()).toBe(0);
  });

  it('never queues demo records for sync, but still queues real-school records', async () => {
    const { school } = await demo.findDemoSchool();
    await repo.create('students', school.id, { name: 'Demo Extra Child' });
    expect(await db.outbox.count()).toBe(0); // demo record: skipped
    const real = await repo.create('students', 'real-school-id', { name: 'Real Child' });
    expect(await db.outbox.count()).toBe(1); // real record: queued
    await db.outbox.clear();
    await db.students.delete(real.id);
  });

  it('a demo session never syncs against the server', async () => {
    const { user, school } = await demo.findDemoSchool();
    await engine.setSession({ token: null, user, school, demo: true });
    const res = await engine.syncNow({ force: true });
    expect(res.ok).toBe(false);
    expect(res.demo).toBe(true);
    expect(res.skipped).toBe(true);
    const session = await engine.getSession();
    expect(demo.isDemoSession(session)).toBe(true);
    await engine.clearSession();
  });

  it('removes the demo school without touching other schools', async () => {
    const { school } = await demo.findDemoSchool();
    const other = await repo.create('students', 'other-school', { name: 'Keep Me' });
    const removed = await demo.removeDemoSchool();
    expect(removed).toBeGreaterThan(50);
    expect(await db.schools.get(school.id)).toBeUndefined();
    expect((await db.students.toArray()).filter((s) => s.school_id === school.id)).toHaveLength(0);
    expect(await db.students.get(other.id)).toBeTruthy();
    expect(await demo.findDemoSchool()).toBeNull();
    await db.students.delete(other.id);
  });

  it('recentWeekdays returns the requested number of weekday dates ending today', () => {
    const dates = demo.recentWeekdays(3, new Date(2026, 11, 14)); // Mon 14 Dec 2026
    expect(dates).toEqual(['2026-12-14', '2026-12-11', '2026-12-10']);
    expect(demo.recentWeekdays(5, new Date(2026, 11, 13))).not.toContain('2026-12-12'); // Saturday skipped
  });
});
