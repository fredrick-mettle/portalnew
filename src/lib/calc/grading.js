// Pure grading calculations: weights, totals, grades, remarks, positions.
// Record fields are snake_case (same as the database), options are camelCase.
import { DEFAULT_GRADE_SCALE, DEFAULT_SCORE_WEIGHTS } from '../../../shared/constants.js';

export function round2(n) {
  if (!Number.isFinite(n)) return 0;
  return Math.round((n + Number.EPSILON) * 100) / 100;
}

export function isValidWeights(weights = DEFAULT_SCORE_WEIGHTS) {
  const c = Number(weights?.class);
  const e = Number(weights?.exam);
  if (weights?.class === null || weights?.class === '' || weights?.exam === null || weights?.exam === '') return false;
  return Number.isFinite(c) && Number.isFinite(e) && c >= 0 && e >= 0 && Math.abs(c + e - 100) < 0.001;
}

export function normalizeWeights(weights) {
  if (isValidWeights(weights)) return { class: Number(weights.class), exam: Number(weights.exam) };
  return { ...DEFAULT_SCORE_WEIGHTS };
}

export function clampScore(value, max) {
  if (!Number.isFinite(value)) return 0;
  if (value < 0) return 0;
  if (value > max) return max;
  return value;
}

/** True when a raw score has actually been keyed in (0 counts as entered). */
export function isEntered(value) {
  return value !== null && value !== undefined && value !== '' && Number.isFinite(Number(value));
}

/**
 * Validate what a teacher typed into a score box.
 * Returns { value, error }: value is a number, or null when the box is empty;
 * error is a short message when the text is not a valid score (the caller should not save it).
 * Accepts "50.5", " 40 ", "0"; rejects "abc", -5, 101 and values above the max.
 */
export function parseScoreInput(raw, max = 100) {
  if (raw === null || raw === undefined) return { value: null, error: '' };
  const text = String(raw).trim();
  if (text === '') return { value: null, error: '' };
  if (!/^-?\d+(\.\d+)?$/.test(text)) return { value: null, error: 'Enter a number' };
  const n = Number(text);
  if (!Number.isFinite(n)) return { value: null, error: 'Enter a number' };
  if (n < 0) return { value: null, error: 'Cannot be negative' };
  if (n > max) return { value: null, error: `Maximum is ${max}` };
  return { value: round2(n), error: '' };
}

/**
 * Compute a student's weighted total for one subject (out of 100).
 * Raw class score is out of class_max (default 100), raw exam out of exam_max (default 100).
 * Each is scaled to its weight; class + exam weights always add up to 100.
 */
export function weightedTotal({ class_score, exam_score, class_max = 100, exam_max = 100, weights = DEFAULT_SCORE_WEIGHTS }) {
  const w = normalizeWeights(weights);
  const cMax = Number(class_max) > 0 ? Number(class_max) : 100;
  const eMax = Number(exam_max) > 0 ? Number(exam_max) : 100;
  const c = clampScore(Number(class_score) || 0, cMax);
  const e = clampScore(Number(exam_score) || 0, eMax);
  return round2((c / cMax) * w.class + (e / eMax) * w.exam);
}

/** Sort a grading scale from highest band to lowest. */
export function sortScale(scale = DEFAULT_GRADE_SCALE) {
  return [...(scale || [])].sort((a, b) => Number(b.min) - Number(a.min));
}

/**
 * Find the grade band for a total. Bands are matched by `min` (lower bound),
 * highest first, so the result is stable even if `max` values overlap.
 */
export function gradeFor(total, scale = DEFAULT_GRADE_SCALE) {
  const t = round2(Number(total) || 0);
  const sorted = sortScale(scale);
  for (const band of sorted) {
    if (t >= Number(band.min)) return { grade: band.grade, remark: band.remark || '' };
  }
  const last = sorted[sorted.length - 1];
  return { grade: last ? last.grade : '', remark: last ? last.remark || '' : '' };
}

export function validateScale(scale) {
  const errors = [];
  if (!Array.isArray(scale) || scale.length === 0) return ['Add at least one grade band.'];
  for (const [i, band] of scale.entries()) {
    const min = Number(band.min);
    const max = Number(band.max);
    if (!Number.isFinite(min) || !Number.isFinite(max)) errors.push(`Band ${i + 1}: min and max must be numbers.`);
    else if (min > max) errors.push(`Band ${i + 1}: min cannot be greater than max.`);
    else if (min < 0 || max > 100) errors.push(`Band ${i + 1}: scores must be between 0 and 100.`);
    if (!String(band.grade ?? '').trim()) errors.push(`Band ${i + 1}: grade label is required.`);
  }
  return errors;
}

/**
 * Standard competition ranking ("1224"): equal totals share a rank and the next rank skips.
 * rows: [{ id, total }] -> returns a Map id -> position.
 * Rows without a finite total are unranked (not in the map).
 */
export function competitionRanks(rows) {
  const scored = (rows || [])
    .filter((r) => r && r.total !== null && r.total !== undefined && Number.isFinite(Number(r.total)))
    .map((r) => ({ id: r.id, total: round2(Number(r.total)) }))
    .sort((a, b) => b.total - a.total);
  const ranks = new Map();
  let lastTotal = null;
  let lastRank = 0;
  scored.forEach((row, index) => {
    const rank = lastTotal !== null && row.total === lastTotal ? lastRank : index + 1;
    ranks.set(row.id, rank);
    lastTotal = row.total;
    lastRank = rank;
  });
  return ranks;
}

/** Position text: "1st", "2nd", "3rd", "4th" ... with 11th/12th/13th handled. */
export function ordinal(n) {
  const v = Number(n);
  if (!Number.isFinite(v) || v <= 0) return '-';
  const mod100 = v % 100;
  if (mod100 >= 11 && mod100 <= 13) return `${v}th`;
  switch (v % 10) {
    case 1: return `${v}st`;
    case 2: return `${v}nd`;
    case 3: return `${v}rd`;
    default: return `${v}th`;
  }
}

export function average(numbers) {
  const valid = (numbers || [])
    .filter((n) => n !== null && n !== undefined && n !== '')
    .map(Number)
    .filter((n) => Number.isFinite(n));
  if (valid.length === 0) return null;
  return round2(valid.reduce((a, b) => a + b, 0) / valid.length);
}

/**
 * Build one student's report row from their score entries for a term.
 * entries: [{ subject_id, class_score, exam_score, class_max, exam_max }]
 * subjects: [{ id, name, short_name }] offered in that class
 * Returns { subjects: [...rows], total, average, grade, remark }
 */
export function studentReport({ entries, subjects, weights, scale, classTotal }) {
  const bySubject = new Map();
  for (const e of entries || []) {
    if (!e || e.deleted_at) continue;
    bySubject.set(e.subject_id, e);
  }
  const rows = [];
  for (const subject of subjects || []) {
    const e = bySubject.get(subject.id);
    if (!e) continue;
    if (!isEntered(e.class_score) && !isEntered(e.exam_score)) continue;
    const class_score = Number(e.class_score) || 0;
    const exam_score = Number(e.exam_score) || 0;
    const total = weightedTotal({ class_score, exam_score, class_max: e.class_max, exam_max: e.exam_max, weights });
    const { grade, remark } = gradeFor(total, scale);
    rows.push({ subject_id: subject.id, name: subject.name, short_name: subject.short_name || subject.name, class_score, exam_score, total, grade, remark });
  }
  const computedTotal = round2(rows.reduce((a, r) => a + r.total, 0));
  const total = typeof classTotal === 'number' ? round2(classTotal) : computedTotal;
  const avg = average(rows.map((r) => r.total));
  const overall = gradeFor(avg ?? 0, scale);
  return {
    subjects: rows,
    total,
    average: avg,
    grade: rows.length ? overall.grade : '',
    remark: rows.length ? overall.remark : '',
  };
}

/**
 * Per-subject positions for a set of class rows (same competition ranking as class positions:
 * equal totals share a position and the next position is skipped, e.g. 1, 2, 2, 4).
 * rows: [{ student: { id }, subjects: [{ subject_id, total }] }]
 * Returns Map subject_id -> Map student_id -> position. Students with no total in a subject
 * are not in that subject's map.
 */
export function subjectPositions(rows) {
  const list = rows || [];
  const subjectIds = new Set();
  for (const r of list) for (const s of r.subjects || []) subjectIds.add(s.subject_id);
  const out = new Map();
  for (const subjectId of subjectIds) {
    const entries = list.map((r) => {
      const cell = (r.subjects || []).find((s) => s.subject_id === subjectId);
      return { id: r.student?.id, total: cell ? cell.total : null };
    });
    out.set(subjectId, competitionRanks(entries));
  }
  return out;
}

/**
 * Rank a class.
 * students: [{ id, name, ... }]
 * scoresByStudent: Map or object student_id -> score entries
 * subjects: [{ id, name, short_name }]
 * Returns rows sorted by class position, each with student, subjects (each carrying its own
 * subject `position`), total, average, grade, remark, position (class), classAverage, classSize.
 */
export function classBroadsheet({ students, scoresByStudent, subjects, weights, scale }) {
  const getEntries = (id) => (scoresByStudent instanceof Map ? scoresByStudent.get(id) : scoresByStudent?.[id]) || [];
  const base = (students || []).map((student) => {
    const report = studentReport({ entries: getEntries(student.id), subjects, weights, scale });
    return { student, ...report };
  });
  const subjRanks = subjectPositions(base);
  const withSubjectPositions = base.map((r) => ({
    ...r,
    subjects: (r.subjects || []).map((s) => ({
      ...s,
      position: subjRanks.get(s.subject_id)?.get(r.student.id) ?? null,
    })),
  }));
  const ranks = competitionRanks(withSubjectPositions.map((r) => ({ id: r.student.id, total: r.average })));
  const allAverages = withSubjectPositions.map((r) => r.average).filter((n) => n !== null);
  const classAverage = average(allAverages);
  const classPositionTotal = withSubjectPositions.length;
  return withSubjectPositions
    .map((r) => ({ ...r, position: ranks.get(r.student.id) ?? null, classAverage, classSize: classPositionTotal }))
    .sort((a, b) => {
      if (a.position === null && b.position === null) return String(a.student.name || '').localeCompare(String(b.student.name || ''));
      if (a.position === null) return 1;
      if (b.position === null) return -1;
      return a.position - b.position || String(a.student.name || '').localeCompare(String(b.student.name || ''));
    });
}

/**
 * End-of-year report: combine term reports (any that exist).
 * termReports: [{ term_id, average, subjects: [{ subject_id, name, short_name, total }] }]
 * Returns { average, perSubject, promoted, promotionAverage }
 */
export function endOfYearReport(termReports, { promotionAverage = 40 } = {}) {
  const validTerms = (termReports || []).filter((t) => t && t.average !== null && t.average !== undefined);
  const avg = validTerms.length ? round2(validTerms.reduce((a, t) => a + Number(t.average), 0) / validTerms.length) : null;
  const subjectMap = new Map();
  for (const term of validTerms) {
    for (const s of term.subjects || []) {
      if (!subjectMap.has(s.subject_id)) subjectMap.set(s.subject_id, { subject_id: s.subject_id, name: s.name, short_name: s.short_name, terms: [] });
      subjectMap.get(s.subject_id).terms.push({ term_id: term.term_id, total: s.total });
    }
  }
  const perSubject = [...subjectMap.values()].map((s) => ({ ...s, average: average(s.terms.map((t) => t.total)) }));
  return {
    average: avg,
    perSubject,
    promoted: avg !== null ? avg >= promotionAverage : null,
    promotionAverage,
  };
}

/** Map of subject averages for a class, for analytics. */
export function subjectAverages(rows) {
  const map = new Map();
  for (const row of rows || []) {
    for (const s of row.subjects || []) {
      if (!map.has(s.subject_id)) map.set(s.subject_id, { subject_id: s.subject_id, name: s.name, totals: [] });
      map.get(s.subject_id).totals.push(s.total);
    }
  }
  return [...map.values()].map((s) => ({ subject_id: s.subject_id, name: s.name, average: average(s.totals), count: s.totals.length }));
}
