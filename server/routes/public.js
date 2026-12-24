// Public, no-login endpoints that power the parent results checker.
// A school opts in from Settings → "Public results checker". Parents then pick the school,
// enter the student's index number and date of birth, and see that term's report card data.
// Only schools that opted in are listed or served, and a wrong date of birth gets a generic
// "no match" answer, so the endpoint cannot be used to fish for student names.
import { Router } from 'express';
import { listRecords } from '../db.js';
import { wrap } from '../middleware.js';
import { classBroadsheet, isValidWeights } from '../../src/lib/calc/grading.js';
import { attendanceTotals } from '../../src/lib/calc/attendance.js';
import { structureTotal } from '../../src/lib/calc/fees.js';
import { DEFAULT_SCORE_WEIGHTS, DEFAULT_GRADE_SCALE } from '../../shared/constants.js';

export const publicRouter = Router();

const live = (r) => r && !r.deleted_at;

// Small in-memory rate limit (per serverless instance): slows down index-number guessing.
const WINDOW_MS = 60_000;
const LIMIT = Math.max(1, Number(process.env.PUBLIC_RATE_LIMIT) || 30);
const hits = new Map();
function rateLimited(req) {
  const ip = String(req.headers['x-forwarded-for'] || req.socket?.remoteAddress || '?').split(',')[0].trim();
  const now = Date.now();
  if (hits.size > 5000) hits.clear();
  const entry = hits.get(ip);
  if (!entry || now - entry.start > WINDOW_MS) {
    hits.set(ip, { start: now, count: 1 });
    return false;
  }
  entry.count += 1;
  return entry.count > LIMIT;
}

const NO_MATCH = 'No student matches that index number and date of birth. Check the details and try again.';

/** School ids that switched the public results checker on. */
async function enabledSchoolIds() {
  const settings = await listRecords('settings');
  return new Set(
    settings
      .filter((s) => live(s) && s.key === 'results_checker' && s.value?.enabled === true && s.school_id)
      .map((s) => s.school_id),
  );
}

/** Grading weights + scale for a school (falls back to the Ghanaian defaults). */
async function gradingConfig(schoolId) {
  const settings = (await listRecords('settings', { schoolId })).filter(live);
  const weights = settings.find((s) => s.key === 'weights')?.value;
  const scale = settings.find((s) => s.key === 'grade_scale')?.value;
  return {
    weights: isValidWeights(weights) ? weights : { ...DEFAULT_SCORE_WEIGHTS },
    scale: Array.isArray(scale) && scale.length ? scale : DEFAULT_GRADE_SCALE,
  };
}

// Schools that let parents check results (names only — no logos or contact details here).
publicRouter.get('/schools', wrap(async (req, res) => {
  const ids = await enabledSchoolIds();
  const schools = (await listRecords('schools'))
    .filter((s) => live(s) && ids.has(s.id))
    .map((s) => ({ id: s.id, name: s.name || '', motto: s.motto || '' }))
    .sort((a, b) => a.name.localeCompare(b.name));
  res.json({ schools });
}));

// One student's published result for a term (POST so the details never sit in a URL).
publicRouter.post('/results', wrap(async (req, res) => {
  if (rateLimited(req)) return res.status(429).json({ error: 'Too many attempts. Wait a minute and try again.' });

  const schoolId = String(req.body?.school_id || '').trim();
  const indexNumber = String(req.body?.index_number || '').trim();
  const dobInput = String(req.body?.date_of_birth || '').trim().slice(0, 10);
  const termId = String(req.body?.term_id || '').trim();
  if (!schoolId || !indexNumber || !dobInput) {
    return res.status(400).json({ error: 'Choose the school and enter the index number and date of birth.' });
  }

  const ids = await enabledSchoolIds();
  if (!ids.has(schoolId)) return res.status(404).json({ error: 'Results checking is not available for this school.' });

  const school = (await listRecords('schools')).find((s) => s.id === schoolId && live(s));
  if (!school) return res.status(404).json({ error: 'Results checking is not available for this school.' });

  // Find the student: index number within the school, then the date of birth must match
  // (when the school stored one for the student).
  const students = (await listRecords('students', { schoolId })).filter(live);
  const student = students.find((s) => String(s.index_number || '').trim().toLowerCase() === indexNumber.toLowerCase());
  if (!student) return res.status(404).json({ error: NO_MATCH });
  const storedDob = String(student.date_of_birth || '').slice(0, 10);
  if (storedDob && storedDob !== dobInput) return res.status(404).json({ error: NO_MATCH });

  // Class + year through the live enrollment (current year preferred).
  const [enrollments, classes, years, termsAll] = await Promise.all([
    listRecords('enrollments', { schoolId }),
    listRecords('classes', { schoolId }),
    listRecords('academicYears', { schoolId }),
    listRecords('terms', { schoolId }),
  ]);
  const yearById = new Map(years.filter(live).map((y) => [y.id, y]));
  const classById = new Map(classes.filter(live).map((c) => [c.id, c]));
  const mine = enrollments.filter((e) => live(e) && e.student_id === student.id && classById.has(e.class_id));
  const enrollment = mine.find((e) => yearById.get(classById.get(e.class_id)?.year_id)?.is_current) || mine[mine.length - 1];
  const klass = enrollment ? classById.get(enrollment.class_id) : null;
  if (!klass) return res.status(404).json({ error: 'This student has no class enrolled yet. Contact the school.' });
  const year = yearById.get(klass.year_id) || null;

  const terms = termsAll.filter((t) => live(t) && t.year_id === klass.year_id).sort((a, b) => Number(a.number || 0) - Number(b.number || 0));
  const allScores = (await listRecords('scoreEntries', { schoolId })).filter(live);
  const classScores = allScores.filter((s) => s.class_id === klass.id);
  const studentScores = classScores.filter((s) => s.student_id === student.id);

  const termsOut = terms.map((t) => ({
    id: t.id, name: t.name || `Term ${t.number || ''}`, number: t.number || null,
    has_scores: studentScores.some((s) => s.term_id === t.id),
  }));
  const chosen = (termId && terms.find((t) => t.id === termId))
    || [...terms].reverse().find((t) => studentScores.some((s) => s.term_id === t.id))
    || terms[0]
    || null;
  if (!chosen) return res.status(404).json({ error: 'The school has not set up terms yet.' });

  // Subjects offered in this class, in order.
  const [links, subjectRecords] = await Promise.all([
    listRecords('classSubjects', { schoolId }),
    listRecords('subjects', { schoolId }),
  ]);
  const subjectById = new Map(subjectRecords.filter(live).map((s) => [s.id, s]));
  const subjects = links
    .filter((l) => live(l) && l.class_id === klass.id && subjectById.has(l.subject_id))
    .map((l) => ({ ...subjectById.get(l.subject_id), order: l.order ?? 999 }))
    .sort((a, b) => a.order - b.order);

  // Whole-class scores for the chosen term -> class broadsheet -> this student's row
  // (that is what carries positions, class size and the class average).
  const classStudentIds = new Set(enrollments.filter((e) => live(e) && e.class_id === klass.id).map((e) => e.student_id));
  classStudentIds.add(student.id);
  const classStudents = students.filter((s) => classStudentIds.has(s.id));
  const termScores = classScores.filter((s) => s.term_id === chosen.id);
  const byStudent = new Map();
  for (const entry of termScores) {
    if (!byStudent.has(entry.student_id)) byStudent.set(entry.student_id, []);
    byStudent.get(entry.student_id).push(entry);
  }
  const config = await gradingConfig(schoolId);
  const broadsheet = classBroadsheet({ students: classStudents, scoresByStudent: byStudent, subjects, weights: config.weights, scale: config.scale });
  const row = broadsheet.find((r) => r.student.id === student.id) || null;

  // Attendance, fees and remarks for the card.
  const attendanceRows = (await listRecords('attendance', { schoolId }))
    .filter((a) => live(a) && a.student_id === student.id && a.term_id === chosen.id);
  const attendance = attendanceTotals(attendanceRows);

  const [feeStructures, payments] = await Promise.all([
    listRecords('feeStructures', { schoolId }),
    listRecords('payments', { schoolId }),
  ]);
  const structure = feeStructures.find((f) => live(f) && f.class_id === klass.id && f.term_id === chosen.id) || null;
  const due = structure ? structureTotal(structure) : 0;
  const paid = payments
    .filter((p) => live(p) && p.student_id === student.id && p.term_id === chosen.id)
    .reduce((acc, p) => acc + Math.max(0, Math.round(Number(p.amount) || 0)), 0);

  const comments = (await listRecords('reportComments', { schoolId }))
    .filter((c) => live(c) && c.student_id === student.id && c.term_id === chosen.id)
    .sort((a, b) => String(b.updated_at || '').localeCompare(String(a.updated_at || '')));
  const comment = comments[0] || null;

  const settingsRows = (await listRecords('settings', { schoolId })).filter(live);
  const nextTerm = settingsRows.find((s) => s.key === 'next_term')?.value?.[chosen.id] || null;

  res.json({
    school: {
      id: school.id, name: school.name || '', motto: school.motto || '', address: school.address || '',
      phone: school.phone || '', email: school.email || '', headteacher_name: school.headteacher_name || '', logo: school.logo || null,
    },
    student: { id: student.id, name: student.name || '', index_number: student.index_number || '', gender: student.gender || '' },
    class_name: klass.name || '',
    year_name: year?.name || '',
    terms: termsOut,
    term: { id: chosen.id, name: chosen.name || `Term ${chosen.number || ''}` },
    result: row ? {
      subjects: (row.subjects || []).map((s) => ({
        subject_id: s.subject_id, name: s.name, short_name: s.short_name,
        class_score: s.class_score, exam_score: s.exam_score, total: s.total,
        grade: s.grade, remark: s.remark, position: s.position,
      })),
      total: row.total ?? null, average: row.average ?? null, grade: row.grade || '', remark: row.remark || '',
      position: row.position ?? null, class_size: row.classSize ?? classStudents.length, class_average: row.classAverage ?? null,
    } : null,
    attendance,
    fees: { due, paid, balance: Math.max(0, due - paid) },
    comment: comment ? {
      conduct: comment.conduct || '', attitude: comment.attitude || '', interest: comment.interest || '',
      teacher_comment: comment.teacher_comment || '', headteacher_comment: comment.headteacher_comment || '',
    } : null,
    next_term: nextTerm,
  });
}));
