// Academic-year rollover: the pure planning helpers and the one-click rolloverYear
// operation (new year + terms + classes, students promoted, JHS 3 graduated, old
// year left untouched). Runs against fake-indexeddb like the other data-layer tests.
import { describe, it, expect, beforeAll } from 'vitest';
import 'fake-indexeddb/auto';
import { nextYearName, defaultDestination, buildRolloverPlan } from '../src/lib/calc/rollover.js';

describe('rollover planning helpers', () => {
  it('suggests the next year name', () => {
    expect(nextYearName('2026/2027')).toBe('2027/2028');
    expect(nextYearName('2025 / 2026')).toBe('2026/2027');
    expect(nextYearName('2026')).toBe('2027');
    expect(nextYearName('2026/2028')).toBe('');
    expect(nextYearName('')).toBe('');
    expect(nextYearName('Basic School')).toBe('');
  });

  it('knows the default promotion for every level', () => {
    expect(defaultDestination('kg1')).toBe('kg2');
    expect(defaultDestination('b1')).toBe('b2');
    expect(defaultDestination('b6')).toBe('b7'); // Basic 6 -> JHS 1
    expect(defaultDestination('b9')).toBe('graduate');
    expect(defaultDestination('mystery')).toBe('mystery'); // unknown: stay put
  });

  it('builds the preview plan with counts and destination overrides', () => {
    const classes = [
      { id: 'c2', name: 'Basic 2', level: 'b2', order: 4 },
      { id: 'c1', name: 'Basic 1', level: 'b1', order: 3 },
      { id: 'c3', name: 'JHS 3', level: 'b9', order: 11 },
    ];
    const plan = buildRolloverPlan({ classes, counts: { c1: 30, c2: 25, c3: 12 } });
    expect(plan.rows.map((r) => r.classId)).toEqual(['c1', 'c2', 'c3']); // sorted by order
    expect(plan.rows[0].destination).toBe('b2');
    expect(plan.rows[2].destination).toBe('graduate');
    expect(plan.promoted).toBe(55);
    expect(plan.graduating).toBe(12);
    expect(plan.nextLevels).toEqual(['b1', 'b2', 'b3', 'b9']); // b3 appears because Basic 2 flows into it

    const held = buildRolloverPlan({ classes, counts: { c1: 30, c2: 25, c3: 12 }, destinations: { c1: 'b1' } });
    expect(held.rows.find((r) => r.classId === 'c1').destination).toBe('b1'); // override: keep them
  });
});

describe('rolloverYear (data layer)', () => {
  let db; let schoolMod; let ops; let repo;
  let schoolId; let year; let b1; let b2; let b9; let s1; let s2; let s3;
  let eng;

  beforeAll(async () => {
    ({ db } = await import('../src/db/db.js'));
    await db.open();
    for (const t of db.tables) await t.clear();
    repo = await import('../src/db/repo.js');
    schoolMod = await import('../src/db/school.js');
    ops = await import('../src/db/ops.js');

    const { school } = await ops.createSchoolLocally({ schoolName: 'Rollover Test School', adminName: 'Admin', username: 'admin', password: 'secret123' });
    schoolId = school.id;
    ({ year } = await schoolMod.createYear(schoolId, { name: '2025/2026', makeCurrent: true }));
    b1 = await schoolMod.createClass(schoolId, { yearId: year.id, level: 'b1', name: 'Basic 1' });
    b2 = await schoolMod.createClass(schoolId, { yearId: year.id, level: 'b2', name: 'Basic 2' });
    b9 = await schoolMod.createClass(schoolId, { yearId: year.id, level: 'b9', name: 'JHS 3' });
    eng = await schoolMod.createSubject(schoolId, { name: 'English Language', shortName: 'ENG' });
    await schoolMod.offerSubjects(schoolId, b1.id, [eng.id]);
    await schoolMod.offerSubjects(schoolId, b9.id, [eng.id]);
    s1 = await ops.addStudent(schoolId, { name: 'Ama One', index_number: 'RT-1' }, b1.id, year.id);
    s2 = await ops.addStudent(schoolId, { name: 'Kofi Two', index_number: 'RT-2' }, b2.id, year.id);
    s3 = await ops.addStudent(schoolId, { name: 'Esi Three', index_number: 'RT-3' }, b9.id, year.id);
  });

  it('creates the new year with terms, classes, promotions and graduates', async () => {
    const summary = await schoolMod.rolloverYear(schoolId, { fromYearId: year.id, name: '2026/2027' });
    expect(summary.year.name).toBe('2026/2027');
    expect(summary.terms).toHaveLength(3);
    expect(summary.promoted).toBe(2);
    expect(summary.graduated).toBe(1);

    // The new year is current; the old one is not, and is kept.
    const years = (await db.academicYears.toArray()).filter((y) => !y.deleted_at);
    expect(years.find((y) => y.name === '2026/2027').is_current).toBe(true);
    expect(years.find((y) => y.name === '2025/2026').is_current).toBe(false);

    // Classes: b1, b2, b3 (new — Basic 2 flows into it) and b9.
    const newClasses = (await db.classes.toArray()).filter((c) => !c.deleted_at && c.year_id === summary.year.id);
    expect(newClasses.map((c) => c.level).sort()).toEqual(['b1', 'b2', 'b3', 'b9']);

    // Subjects copied: the new Basic 1 and JHS 3 offer English, the new Basic 3 copies Basic 2's (none).
    const links = (await db.classSubjects.toArray()).filter((cs) => !cs.deleted_at);
    const newB1 = newClasses.find((c) => c.level === 'b1');
    const newB9 = newClasses.find((c) => c.level === 'b9');
    expect(links.some((cs) => cs.class_id === newB1.id && cs.subject_id === eng.id)).toBe(true);
    expect(links.some((cs) => cs.class_id === newB9.id && cs.subject_id === eng.id)).toBe(true);

    // Ama (was Basic 1) is now in the new Basic 2; Kofi (was Basic 2) in the new Basic 3.
    const enrollments = (await db.enrollments.toArray()).filter((e) => !e.deleted_at);
    const newB2 = newClasses.find((c) => c.level === 'b2');
    const newB3 = newClasses.find((c) => c.level === 'b3');
    expect(enrollments.some((e) => e.student_id === s1.id && e.year_id === summary.year.id && e.class_id === newB2.id && e.status === 'active')).toBe(true);
    expect(enrollments.some((e) => e.student_id === s2.id && e.year_id === summary.year.id && e.class_id === newB3.id && e.status === 'active')).toBe(true);

    // Esi (JHS 3) graduated: student marked completed, old enrollment completed, no new enrollment.
    const esi = await db.students.get(s3.id);
    expect(esi.status).toBe('completed');
    expect(enrollments.some((e) => e.student_id === s3.id && e.year_id === summary.year.id)).toBe(false);

    // Old enrollments show the progression and the old year is untouched otherwise.
    const old = enrollments.filter((e) => e.year_id === year.id);
    expect(old.find((e) => e.student_id === s1.id).status).toBe('promoted');
    expect(old.find((e) => e.student_id === s3.id).status).toBe('completed');
    expect((await db.classes.get(b1.id)).deleted_at).toBeNull();
  });

  it('refuses a duplicate year name and an empty name', async () => {
    await expect(schoolMod.rolloverYear(schoolId, { fromYearId: year.id, name: '2026/2027' })).rejects.toThrow(/already exists/);
    await expect(schoolMod.rolloverYear(schoolId, { fromYearId: year.id, name: '  ' })).rejects.toThrow(/name/i);
  });

  it('respects destination overrides (keeping a class back a year)', async () => {
    const years = (await db.academicYears.toArray()).filter((y) => !y.deleted_at);
    const current = years.find((y) => y.is_current);
    // Roll the NEW year forward too, but hold the new Basic 2 students back in Basic 2.
    const classes = (await db.classes.toArray()).filter((c) => !c.deleted_at && c.year_id === current.id);
    const curB2 = classes.find((c) => c.level === 'b2');
    const summary = await schoolMod.rolloverYear(schoolId, { fromYearId: current.id, name: '2027/2028', destinations: { [curB2.id]: 'b2' } });
    const newClasses = (await db.classes.toArray()).filter((c) => !c.deleted_at && c.year_id === summary.year.id);
    const held = newClasses.find((c) => c.level === 'b2');
    const enrollments = (await db.enrollments.toArray()).filter((e) => !e.deleted_at && e.year_id === summary.year.id);
    expect(enrollments.some((e) => e.student_id === s1.id && e.class_id === held.id)).toBe(true);
  });
});
