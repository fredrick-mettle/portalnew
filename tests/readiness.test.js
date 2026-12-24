// "Results are ready" coverage maths: how much of a term's score grid is filled in and
// which term the nudge should talk about.
import { describe, it, expect } from 'vitest';
import { termResultsCoverage, readyTerm } from '../src/lib/calc/readiness.js';

const classes = [{ id: 'c1' }, { id: 'c2' }];
const enrollments = [
  { class_id: 'c1', student_id: 's1', status: 'active' },
  { class_id: 'c1', student_id: 's2', status: 'active' },
  { class_id: 'c2', student_id: 's3', status: 'active' },
  { class_id: 'c2', student_id: 's4', status: 'left' }, // does not count
];
const classSubjects = [
  { class_id: 'c1', subject_id: 'eng' }, { class_id: 'c1', subject_id: 'math' },
  { class_id: 'c2', subject_id: 'eng' },
];
// expected = c1: 2 students x 2 subjects = 4, c2: 1 student x 1 subject = 1 -> 5

describe('termResultsCoverage', () => {
  it('computes coverage against the expected grid', () => {
    const entries = new Array(4).fill({}); // 4 of 5 -> 80% -> ready
    const out = termResultsCoverage({ classes, enrollments, classSubjects, scoreEntries: entries });
    expect(out.expected).toBe(5);
    expect(out.actual).toBe(4);
    expect(out.pct).toBeCloseTo(0.8);
    expect(out.ready).toBe(true);
  });

  it('is not ready below 80% or with nothing entered', () => {
    expect(termResultsCoverage({ classes, enrollments, classSubjects, scoreEntries: new Array(3).fill({}) }).ready).toBe(false);
    expect(termResultsCoverage({ classes, enrollments, classSubjects, scoreEntries: [] }).ready).toBe(false);
    expect(termResultsCoverage({ classes: [], enrollments: [], classSubjects: [], scoreEntries: [] }).ready).toBe(false);
  });

  it('caps at 100% when more entries exist than expected', () => {
    const out = termResultsCoverage({ classes, enrollments, classSubjects, scoreEntries: new Array(9).fill({}) });
    expect(out.pct).toBe(1);
    expect(out.ready).toBe(true);
  });
});

describe('readyTerm', () => {
  it('picks the latest term that is ready', () => {
    const terms = [{ id: 't1', number: 1, name: 'Term 1' }, { id: 't2', number: 2, name: 'Term 2' }, { id: 't3', number: 3, name: 'Term 3' }];
    const coverageByTerm = { t1: { ready: true }, t2: { ready: true }, t3: { ready: false } };
    const out = readyTerm({ terms, coverageByTerm });
    expect(out.term.id).toBe('t2');
  });
  it('returns null when nothing is ready', () => {
    expect(readyTerm({ terms: [{ id: 't1', number: 1 }], coverageByTerm: { t1: { ready: false } } })).toBeNull();
  });
});
