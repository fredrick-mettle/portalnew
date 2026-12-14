// IndexedDB-level tests for the Phase 2 data rules: saving scores, the term lock,
// and comments. Uses fake-indexeddb so the real Dexie schema is exercised.
import { describe, it, expect, beforeAll, beforeEach } from 'vitest';
import 'fake-indexeddb/auto';

let db;
let ops;

beforeAll(async () => {
  ({ db } = await import('../src/db/db.js'));
  ops = await import('../src/db/ops.js');
  await db.open();
});

const SCHOOL = 'school-1';

async function seedTerm(termId, { locked = false } = {}) {
  const ts = '2026-01-01T00:00:00.000Z';
  await db.terms.put({
    id: termId, school_id: SCHOOL, year_id: 'year-1', number: 1, name: 'Term 1',
    locked, locked_at: null, locked_by: null, created_at: ts, updated_at: ts, deleted_at: null, device_id: 'dev-test',
  });
}

beforeEach(async () => {
  await Promise.all(['scoreEntries', 'reportComments', 'terms', 'outbox'].map((t) => db.table(t).clear()));
});

describe('saveScore', () => {
  it('creates one entry per student/subject and updates it in place', async () => {
    await seedTerm('t1');
    const first = await ops.saveScore(SCHOOL, { term_id: 't1', class_id: 'c1', subject_id: 'eng', student_id: 's1', class_score: 60, exam_score: 80 });
    expect(first.class_score).toBe(60);
    expect(first.exam_score).toBe(80);
    expect(first.id).toBeTruthy();
    expect(first.created_at).toBeTruthy();
    expect(first.deleted_at).toBeNull();

    const second = await ops.saveScore(SCHOOL, { term_id: 't1', class_id: 'c1', subject_id: 'eng', student_id: 's1', class_score: 70, exam_score: 80 });
    expect(second.id).toBe(first.id);
    const all = await db.scoreEntries.where('term_id').equals('t1').toArray();
    expect(all).toHaveLength(1);
    expect(all[0].class_score).toBe(70);
  });

  it('stores zero as a real score and clears with null/empty', async () => {
    await seedTerm('t1');
    const zero = await ops.saveScore(SCHOOL, { term_id: 't1', class_id: 'c1', subject_id: 'eng', student_id: 's1', class_score: 0, exam_score: 0 });
    expect(zero.class_score).toBe(0);
    expect(zero.exam_score).toBe(0);

    const cleared = await ops.saveScore(SCHOOL, { term_id: 't1', class_id: 'c1', subject_id: 'eng', student_id: 's1', class_score: '', exam_score: null });
    expect(cleared.class_score).toBeNull();
    expect(cleared.exam_score).toBeNull();
  });

  it('never stores out-of-range scores', async () => {
    await seedTerm('t1');
    const row = await ops.saveScore(SCHOOL, { term_id: 't1', class_id: 'c1', subject_id: 'eng', student_id: 's1', class_score: 150, exam_score: -5 });
    expect(row.class_score).toBe(100);
    expect(row.exam_score).toBe(0);
  });

  it('does not create an empty record when both boxes are blank', async () => {
    await seedTerm('t1');
    const res = await ops.saveScore(SCHOOL, { term_id: 't1', class_id: 'c1', subject_id: 'eng', student_id: 's1', class_score: '', exam_score: '' });
    expect(res).toBeNull();
    expect(await db.scoreEntries.count()).toBe(0);
  });

  it('queues every saved score in the sync outbox', async () => {
    await seedTerm('t1');
    const row = await ops.saveScore(SCHOOL, { term_id: 't1', class_id: 'c1', subject_id: 'eng', student_id: 's1', class_score: 50, exam_score: 60 });
    const outbox = await db.outbox.toArray();
    expect(outbox.some((e) => e.table === 'scoreEntries' && e.record_id === row.id && e.op === 'put')).toBe(true);
  });

  it('refuses to save into a locked term', async () => {
    await seedTerm('t1', { locked: true });
    await expect(ops.saveScore(SCHOOL, { term_id: 't1', class_id: 'c1', subject_id: 'eng', student_id: 's1', class_score: 60, exam_score: 80 }))
      .rejects.toThrow(/locked/i);
    expect(await db.scoreEntries.count()).toBe(0);
  });
});

describe('comments and conduct', () => {
  it('saves a comment record per student and term, then updates it', async () => {
    await seedTerm('t1');
    const first = await ops.saveStudentComment(SCHOOL, 't1', 's1', { conduct: 'Excellent', attitude: 'Very Good', teacher_comment: 'Great work' });
    expect(first.conduct).toBe('Excellent');
    expect(first.teacher_comment).toBe('Great work');

    const second = await ops.saveStudentComment(SCHOOL, 't1', 's1', { conduct: 'Good', teacher_comment: 'Improved' });
    expect(second.id).toBe(first.id);
    const rows = await db.reportComments.where('term_id').equals('t1').toArray();
    expect(rows).toHaveLength(1);
    expect(rows[0].conduct).toBe('Good');
    expect(rows[0].teacher_comment).toBe('Improved');
    expect(rows[0].attitude).toBe('Very Good');
  });

  it('saves comments for a whole class in one call', async () => {
    await seedTerm('t1');
    await ops.saveReportComments(SCHOOL, 't1', {
      s1: { teacher_comment: 'Good progress' },
      s2: { teacher_comment: 'Needs support', conduct: 'Satisfactory' },
    });
    const rows = await db.reportComments.where('term_id').equals('t1').toArray();
    expect(rows).toHaveLength(2);
  });

  it('refuses to save comments into a locked term', async () => {
    await seedTerm('t1', { locked: true });
    await expect(ops.saveStudentComment(SCHOOL, 't1', 's1', { teacher_comment: 'x' })).rejects.toThrow(/locked/i);
    await expect(ops.saveReportComments(SCHOOL, 't1', { s1: { teacher_comment: 'x' } })).rejects.toThrow(/locked/i);
    expect(await db.reportComments.count()).toBe(0);
  });

  it('allows editing again after the term is unlocked', async () => {
    await seedTerm('t1', { locked: true });
    await expect(ops.saveScore(SCHOOL, { term_id: 't1', class_id: 'c1', subject_id: 'eng', student_id: 's1', class_score: 10, exam_score: 10 })).rejects.toThrow();
    await db.terms.update('t1', { locked: false });
    const row = await ops.saveScore(SCHOOL, { term_id: 't1', class_id: 'c1', subject_id: 'eng', student_id: 's1', class_score: 10, exam_score: 10 });
    expect(row.class_score).toBe(10);
  });
});
