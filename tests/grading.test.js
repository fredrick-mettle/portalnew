import { describe, it, expect } from 'vitest';
import {
  round2, isValidWeights, normalizeWeights, clampScore, weightedTotal, gradeFor,
  validateScale, competitionRanks, ordinal, average, studentReport, classBroadsheet, endOfYearReport,
  subjectAverages, subjectPositions, parseScoreInput,
} from '../src/lib/calc/grading.js';
import { DEFAULT_GRADE_SCALE, DEFAULT_SCORE_WEIGHTS } from '../shared/constants.js';

describe('score weights', () => {
  it('accepts weights that add up to 100', () => {
    expect(isValidWeights({ class: 50, exam: 50 })).toBe(true);
    expect(isValidWeights({ class: 40, exam: 60 })).toBe(true);
    expect(isValidWeights({ class: 0, exam: 100 })).toBe(true);
    expect(isValidWeights(DEFAULT_SCORE_WEIGHTS)).toBe(true);
  });

  it('rejects weights that do not add up to 100 or are invalid', () => {
    expect(isValidWeights({ class: 60, exam: 60 })).toBe(false);
    expect(isValidWeights({ class: 70, exam: 20 })).toBe(false);
    expect(isValidWeights({ class: -10, exam: 110 })).toBe(false);
    expect(isValidWeights(null)).toBe(false);
    expect(isValidWeights({ class: '', exam: 50 })).toBe(false);
  });

  it('falls back to the 50/50 default when weights are invalid', () => {
    expect(normalizeWeights({ class: 30, exam: 30 })).toEqual({ class: 50, exam: 50 });
    expect(normalizeWeights({ class: 40, exam: 60 })).toEqual({ class: 40, exam: 60 });
  });
});

describe('weightedTotal', () => {
  it('applies the default 50/50 weighting', () => {
    expect(weightedTotal({ class_score: 60, exam_score: 80 })).toBe(70);
    expect(weightedTotal({ class_score: 100, exam_score: 100 })).toBe(100);
    expect(weightedTotal({ class_score: 0, exam_score: 0 })).toBe(0);
  });

  it('applies custom weights', () => {
    expect(weightedTotal({ class_score: 60, exam_score: 80, weights: { class: 40, exam: 60 } })).toBe(72);
    expect(weightedTotal({ class_score: 100, exam_score: 50, weights: { class: 30, exam: 70 } })).toBe(65);
  });

  it('scales raw scores when maxima are not 100', () => {
    // class out of 40 (full marks), exam out of 100 (half) -> 50 + 25
    expect(weightedTotal({ class_score: 40, exam_score: 50, class_max: 40, exam_max: 100 })).toBe(75);
    expect(weightedTotal({ class_score: 20, exam_score: 100, class_max: 40, exam_max: 100 })).toBe(75);
    // both out of 20 -> full marks gives 100
    expect(weightedTotal({ class_score: 20, exam_score: 20, class_max: 20, exam_max: 20 })).toBe(100);
  });

  it('clamps scores outside the allowed range', () => {
    expect(weightedTotal({ class_score: 150, exam_score: 80 })).toBe(90);
    expect(weightedTotal({ class_score: -20, exam_score: 80 })).toBe(40);
    expect(clampScore(120, 100)).toBe(100);
    expect(clampScore('abc', 100)).toBe(0);
  });

  it('returns 0 for missing scores', () => {
    expect(weightedTotal({ class_score: null, exam_score: null })).toBe(0);
    expect(weightedTotal({})).toBe(0);
  });

  it('rounds to 2 decimal places', () => {
    expect(weightedTotal({ class_score: 33, exam_score: 33 })).toBe(33);
    expect(weightedTotal({ class_score: 1, exam_score: 0, weights: { class: 33, exam: 67 } })).toBe(0.33);
    expect(round2(2.345)).toBe(2.35);
  });
});

describe('gradeFor', () => {
  it('maps totals to the default Ghana-style scale', () => {
    expect(gradeFor(95)).toEqual({ grade: '1', remark: 'Excellent' });
    expect(gradeFor(80)).toEqual({ grade: '1', remark: 'Excellent' });
    expect(gradeFor(79.99)).toEqual({ grade: '2', remark: 'Very Good' });
    expect(gradeFor(70)).toEqual({ grade: '2', remark: 'Very Good' });
    expect(gradeFor(65)).toEqual({ grade: '3', remark: 'Good' });
    expect(gradeFor(50)).toEqual({ grade: '4', remark: 'Credit' });
    expect(gradeFor(49.5)).toEqual({ grade: '5', remark: 'Pass' });
    expect(gradeFor(40)).toEqual({ grade: '5', remark: 'Pass' });
    expect(gradeFor(39.99)).toEqual({ grade: '9', remark: 'Fail' });
    expect(gradeFor(0)).toEqual({ grade: '9', remark: 'Fail' });
  });

  it('works with an editable scale regardless of band order', () => {
    const scale = [
      { min: 0, max: 49, grade: 'F', remark: 'Fail' },
      { min: 50, max: 100, grade: 'A', remark: 'Pass' },
    ];
    expect(gradeFor(49.99, scale).grade).toBe('F');
    expect(gradeFor(50, scale).grade).toBe('A');
    expect(gradeFor(100, scale).grade).toBe('A');
  });

  it('handles a scale that only defines a top band', () => {
    expect(gradeFor(99, [{ min: 90, max: 100, grade: 'A', remark: 'Top' }])).toEqual({ grade: 'A', remark: 'Top' });
    expect(gradeFor(10, [{ min: 90, max: 100, grade: 'A', remark: 'Top' }])).toEqual({ grade: 'A', remark: 'Top' });
  });
});

describe('parseScoreInput (score box validation)', () => {
  it('accepts whole numbers and decimals in range', () => {
    expect(parseScoreInput('60')).toEqual({ value: 60, error: '' });
    expect(parseScoreInput(' 42.5 ')).toEqual({ value: 42.5, error: '' });
    expect(parseScoreInput('0')).toEqual({ value: 0, error: '' });
    expect(parseScoreInput('100')).toEqual({ value: 100, error: '' });
  });

  it('treats an empty box as a cleared score, not an error', () => {
    expect(parseScoreInput('')).toEqual({ value: null, error: '' });
    expect(parseScoreInput('   ')).toEqual({ value: null, error: '' });
    expect(parseScoreInput(null)).toEqual({ value: null, error: '' });
  });

  it('rejects negative, out-of-range and non-numeric input', () => {
    expect(parseScoreInput('-1').error).toBe('Cannot be negative');
    expect(parseScoreInput('101').error).toBe('Maximum is 100');
    expect(parseScoreInput('abc').error).toBe('Enter a number');
    expect(parseScoreInput('12abc').error).toBe('Enter a number');
    expect(parseScoreInput('150', 40).error).toBe('Maximum is 40');
    expect(parseScoreInput('40', 40)).toEqual({ value: 40, error: '' });
  });

  it('rounds to 2 decimal places', () => {
    expect(parseScoreInput('33.333').value).toBe(33.33);
  });
});

describe('validateScale', () => {
  it('accepts the default scale', () => {
    expect(validateScale(DEFAULT_GRADE_SCALE)).toEqual([]);
  });
  it('rejects empty scales and bad bands', () => {
    expect(validateScale([]).length).toBeGreaterThan(0);
    expect(validateScale([{ min: 60, max: 50, grade: 'A' }]).length).toBeGreaterThan(0);
    expect(validateScale([{ min: 0, max: 120, grade: 'A' }]).length).toBeGreaterThan(0);
    expect(validateScale([{ min: 0, max: 100, grade: '' }]).length).toBeGreaterThan(0);
  });
});

describe('competitionRanks (positions)', () => {
  it('ranks scores from highest to lowest', () => {
    const ranks = competitionRanks([
      { id: 'a', total: 70 },
      { id: 'b', total: 90 },
      { id: 'c', total: 80 },
    ]);
    expect(ranks.get('b')).toBe(1);
    expect(ranks.get('c')).toBe(2);
    expect(ranks.get('a')).toBe(3);
  });

  it('gives tied totals the same position and skips the next (1, 2, 2, 4)', () => {
    const ranks = competitionRanks([
      { id: 'a', total: 70 },
      { id: 'b', total: 90 },
      { id: 'c', total: 70 },
      { id: 'd', total: 80 },
    ]);
    expect(ranks.get('b')).toBe(1);
    expect(ranks.get('d')).toBe(2);
    expect(ranks.get('a')).toBe(3);
    expect(ranks.get('c')).toBe(3);
  });

  it('treats values that round to the same 2dp as tied', () => {
    const ranks = competitionRanks([
      { id: 'a', total: 70.001 },
      { id: 'b', total: 70.004 },
      { id: 'c', total: 60 },
    ]);
    expect(ranks.get('a')).toBe(1);
    expect(ranks.get('b')).toBe(1);
    expect(ranks.get('c')).toBe(3);
  });

  it('leaves students without scores unranked', () => {
    const ranks = competitionRanks([
      { id: 'a', total: 70 },
      { id: 'b', total: null },
      { id: 'c', total: undefined },
      { id: 'd', total: 80 },
    ]);
    expect(ranks.has('b')).toBe(false);
    expect(ranks.has('c')).toBe(false);
    expect(ranks.get('d')).toBe(1);
    expect(ranks.get('a')).toBe(2);
  });

  it('handles an empty list', () => {
    expect(competitionRanks([]).size).toBe(0);
  });
});

describe('ordinal', () => {
  it('formats positions correctly', () => {
    expect(ordinal(1)).toBe('1st');
    expect(ordinal(2)).toBe('2nd');
    expect(ordinal(3)).toBe('3rd');
    expect(ordinal(4)).toBe('4th');
    expect(ordinal(11)).toBe('11th');
    expect(ordinal(12)).toBe('12th');
    expect(ordinal(13)).toBe('13th');
    expect(ordinal(21)).toBe('21st');
    expect(ordinal(22)).toBe('22nd');
    expect(ordinal(23)).toBe('23rd');
    expect(ordinal(101)).toBe('101st');
    expect(ordinal(111)).toBe('111th');
    expect(ordinal(0)).toBe('-');
    expect(ordinal(null)).toBe('-');
  });
});

describe('average', () => {
  it('averages numbers and rounds to 2dp', () => {
    expect(average([10, 20, 30])).toBe(20);
    expect(average([1, 2])).toBe(1.5);
    expect(average([1, 2, 2])).toBe(1.67);
    expect(average([])).toBeNull();
    expect(average([null, undefined, 10])).toBe(10);
  });
});

describe('studentReport', () => {
  const subjects = [
    { id: 's1', name: 'English', short_name: 'ENG' },
    { id: 's2', name: 'Maths', short_name: 'MATH' },
    { id: 's3', name: 'Science', short_name: 'SCI' },
  ];

  it('builds subject rows with totals, grades and remarks', () => {
    const entries = [
      { subject_id: 's1', class_score: 60, exam_score: 80 }, // 70
      { subject_id: 's2', class_score: 40, exam_score: 40 }, // 40
    ];
    const report = studentReport({ entries, subjects });
    expect(report.subjects).toHaveLength(2);
    expect(report.subjects[0]).toMatchObject({ subject_id: 's1', total: 70, grade: '2', remark: 'Very Good' });
    expect(report.subjects[1]).toMatchObject({ subject_id: 's2', total: 40, grade: '5', remark: 'Pass' });
    expect(report.total).toBe(110);
    expect(report.average).toBe(55);
    expect(report.grade).toBe('4');
    expect(report.remark).toBe('Credit');
  });

  it('ignores entries with no scores and deleted entries', () => {
    const entries = [
      { subject_id: 's1', class_score: 60, exam_score: 80 },
      { subject_id: 's2', class_score: null, exam_score: '' },
      { subject_id: 's3', class_score: 90, exam_score: 90, deleted_at: '2026-01-01' },
    ];
    const report = studentReport({ entries, subjects });
    expect(report.subjects).toHaveLength(1);
    expect(report.average).toBe(70);
  });

  it('counts a score of 0 as entered', () => {
    const report = studentReport({ entries: [{ subject_id: 's1', class_score: 0, exam_score: 0 }], subjects });
    expect(report.subjects).toHaveLength(1);
    expect(report.subjects[0].total).toBe(0);
    expect(report.average).toBe(0);
  });

  it('returns an empty report when there are no entries', () => {
    const report = studentReport({ entries: [], subjects });
    expect(report.subjects).toEqual([]);
    expect(report.average).toBeNull();
    expect(report.total).toBe(0);
    expect(report.grade).toBe('');
  });

  it('respects custom weights and scale', () => {
    const report = studentReport({
      entries: [{ subject_id: 's1', class_score: 100, exam_score: 50 }],
      subjects,
      weights: { class: 40, exam: 60 },
      scale: [{ min: 70, max: 100, grade: 'A', remark: 'Great' }, { min: 0, max: 69.99, grade: 'B', remark: 'OK' }],
    });
    expect(report.subjects[0].total).toBe(70);
    expect(report.subjects[0].grade).toBe('A');
    expect(report.grade).toBe('A');
  });
});

describe('classBroadsheet', () => {
  const subjects = [
    { id: 'eng', name: 'English', short_name: 'ENG' },
    { id: 'math', name: 'Maths', short_name: 'MATH' },
  ];
  const students = [
    { id: 'kofi', name: 'Kofi Mensah' },
    { id: 'ama', name: 'Ama Owusu' },
    { id: 'yaw', name: 'Yaw Boateng' },
    { id: 'efua', name: 'Efua Asante' },
  ];
  const scoresByStudent = {
    kofi: [{ subject_id: 'eng', class_score: 70, exam_score: 70 }, { subject_id: 'math', class_score: 80, exam_score: 80 }], // 70, 80 -> avg 75
    ama: [{ subject_id: 'eng', class_score: 90, exam_score: 90 }, { subject_id: 'math', class_score: 90, exam_score: 90 }],  // 90, 90 -> avg 90
    yaw: [{ subject_id: 'eng', class_score: 50, exam_score: 50 }, { subject_id: 'math', class_score: 50, exam_score: 50 }],  // 50, 50 -> avg 50
    efua: [{ subject_id: 'eng', class_score: 70, exam_score: 70 }, { subject_id: 'math', class_score: 80, exam_score: 80 }], // avg 75 (tied with Kofi)
  };

  it('ranks the class and sorts by position', () => {
    const rows = classBroadsheet({ students, scoresByStudent, subjects });
    expect(rows.map((r) => r.student.name)).toEqual(['Ama Owusu', 'Efua Asante', 'Kofi Mensah', 'Yaw Boateng']);
    expect(rows.map((r) => r.position)).toEqual([1, 2, 2, 4]);
  });

  it('computes per-student totals, averages and class average', () => {
    const rows = classBroadsheet({ students, scoresByStudent, subjects });
    const ama = rows.find((r) => r.student.id === 'ama');
    expect(ama.total).toBe(180);
    expect(ama.average).toBe(90);
    expect(ama.grade).toBe('1');
    expect(ama.classAverage).toBe(72.5); // (75 + 90 + 50 + 75) / 4
    expect(ama.classSize).toBe(4);
  });

  it('puts students with no scores at the end with no position', () => {
    const rows = classBroadsheet({
      students: [...students, { id: 'kojo', name: 'Kojo NoScores' }],
      scoresByStudent,
      subjects,
    });
    const kojo = rows.find((r) => r.student.id === 'kojo');
    expect(kojo.position).toBeNull();
    expect(kojo.average).toBeNull();
    expect(rows[rows.length - 1].student.id).toBe('kojo');
  });

  it('works with a Map of scores', () => {
    const map = new Map(Object.entries(scoresByStudent));
    const rows = classBroadsheet({ students, scoresByStudent: map, subjects });
    expect(rows[0].student.id).toBe('ama');
  });

  it('gives every subject row its own position (competition ranking)', () => {
    const rows = classBroadsheet({ students, scoresByStudent, subjects });
    const byId = new Map(rows.map((r) => [r.student.id, r]));
    const pos = (studentId, subjectId) => byId.get(studentId).subjects.find((s) => s.subject_id === subjectId).position;
    // English totals: ama 90, kofi 70, efua 70 (tie), yaw 50 -> 1, 2, 2, 4
    expect(pos('ama', 'eng')).toBe(1);
    expect(pos('kofi', 'eng')).toBe(2);
    expect(pos('efua', 'eng')).toBe(2);
    expect(pos('yaw', 'eng')).toBe(4);
    // Maths totals: ama 90, kofi 80, efua 80 (tie), yaw 50 -> 1, 2, 2, 4
    expect(pos('ama', 'math')).toBe(1);
    expect(pos('kofi', 'math')).toBe(2);
    expect(pos('efua', 'math')).toBe(2);
    expect(pos('yaw', 'math')).toBe(4);
  });

  it('leaves a subject unranked for a student who did not sit it', () => {
    const partial = {
      ...scoresByStudent,
      yaw: [{ subject_id: 'eng', class_score: 50, exam_score: 50 }], // no maths
    };
    const rows = classBroadsheet({ students, scoresByStudent: partial, subjects });
    const yawRow = rows.find((r) => r.student.id === 'yaw');
    expect(yawRow.subjects.find((s) => s.subject_id === 'eng').position).toBe(4);
    expect(yawRow.subjects.find((s) => s.subject_id === 'math')).toBeUndefined();
    const maths = rows.map((r) => r.subjects.find((s) => s.subject_id === 'math')?.position ?? null);
    expect(maths.filter((p) => p !== null).sort((a, b) => a - b)).toEqual([1, 2, 2]);
  });
});

describe('subjectPositions', () => {
  it('ranks each subject independently with ties (1, 2, 2, 4)', () => {
    const rows = [
      { student: { id: 'a' }, subjects: [{ subject_id: 'eng', total: 70 }, { subject_id: 'math', total: 90 }] },
      { student: { id: 'b' }, subjects: [{ subject_id: 'eng', total: 90 }, { subject_id: 'math', total: 90 }] },
      { student: { id: 'c' }, subjects: [{ subject_id: 'eng', total: 70 }, { subject_id: 'math', total: 50 }] },
      { student: { id: 'd' }, subjects: [{ subject_id: 'eng', total: 80 }, { subject_id: 'math', total: 60 }] },
    ];
    const map = subjectPositions(rows);
    expect(map.get('eng').get('b')).toBe(1);
    expect(map.get('eng').get('d')).toBe(2);
    expect(map.get('eng').get('a')).toBe(3);
    expect(map.get('eng').get('c')).toBe(3);
    expect(map.get('math').get('a')).toBe(1);
    expect(map.get('math').get('b')).toBe(1);
    expect(map.get('math').get('d')).toBe(3);
    expect(map.get('math').get('c')).toBe(4);
  });

  it('handles an empty class', () => {
    expect(subjectPositions([]).size).toBe(0);
  });
});

describe('endOfYearReport', () => {
  it('averages the three terms and averages each subject across terms', () => {
    const terms = [
      { term_id: 't1', average: 70, subjects: [{ subject_id: 'eng', name: 'English', short_name: 'ENG', total: 70 }, { subject_id: 'math', name: 'Maths', short_name: 'MATH', total: 70 }] },
      { term_id: 't2', average: 80, subjects: [{ subject_id: 'eng', name: 'English', short_name: 'ENG', total: 80 }, { subject_id: 'math', name: 'Maths', short_name: 'MATH', total: 80 }] },
      { term_id: 't3', average: 90, subjects: [{ subject_id: 'eng', name: 'English', short_name: 'ENG', total: 100 }, { subject_id: 'math', name: 'Maths', short_name: 'MATH', total: 80 }] },
    ];
    const report = endOfYearReport(terms);
    expect(report.average).toBe(80);
    expect(report.promoted).toBe(true);
    const eng = report.perSubject.find((s) => s.subject_id === 'eng');
    expect(eng.average).toBe(83.33);
    expect(eng.terms).toHaveLength(3);
    const math = report.perSubject.find((s) => s.subject_id === 'math');
    expect(math.average).toBe(76.67);
  });

  it('uses only the terms that have data', () => {
    const report = endOfYearReport([
      { term_id: 't1', average: 60, subjects: [] },
      { term_id: 't2', average: null, subjects: [] },
      { term_id: 't3', average: 80, subjects: [] },
    ]);
    expect(report.average).toBe(70);
  });

  it('marks students below the promotion average as not promoted', () => {
    const report = endOfYearReport([{ term_id: 't1', average: 35, subjects: [] }]);
    expect(report.promoted).toBe(false);
    const custom = endOfYearReport([{ term_id: 't1', average: 45, subjects: [] }], { promotionAverage: 50 });
    expect(custom.promoted).toBe(false);
  });

  it('returns null when there is no data', () => {
    const report = endOfYearReport([]);
    expect(report.average).toBeNull();
    expect(report.promoted).toBeNull();
  });
});

describe('subjectAverages', () => {
  it('averages each subject across a class', () => {
    const rows = [
      { subjects: [{ subject_id: 'eng', name: 'English', total: 60 }, { subject_id: 'math', name: 'Maths', total: 90 }] },
      { subjects: [{ subject_id: 'eng', name: 'English', total: 80 }, { subject_id: 'math', name: 'Maths', total: 70 }] },
    ];
    const avgs = subjectAverages(rows);
    expect(avgs.find((s) => s.subject_id === 'eng')).toMatchObject({ average: 70, count: 2 });
    expect(avgs.find((s) => s.subject_id === 'math')).toMatchObject({ average: 80, count: 2 });
  });
});
