// Public results checker plus guardian-only history, receipts and parent portal sessions.
// The original checker remains index-number + date-of-birth based. Older terms and payment
// details additionally require the student's explicit parent-history opt-in and matching
// guardian phone (or a short-lived server-side parent session).
import { Router } from 'express';
import { listRecords } from '../db.js';
import { wrap } from '../middleware.js';
import { classBroadsheet, isValidWeights } from '../../src/lib/calc/grading.js';
import { attendanceTotals } from '../../src/lib/calc/attendance.js';
import { structureTotal } from '../../src/lib/calc/fees.js';
import { normalizePhone } from '../../src/lib/calc/csv.js';
import { DEFAULT_SCORE_WEIGHTS, DEFAULT_GRADE_SCALE } from '../../shared/constants.js';
import { parentHistoryConsent } from '../notifications.js';
import {
  createParentSession, destroyParentSession, findParentStudent, resolveParentIdentity, samePhone,
} from '../parent.js';
import { recordAudit } from '../audit.js';

export const publicRouter = Router();

const live = (row) => row && !row.deleted_at;
const WINDOW_MS = 60_000;
const LIMIT = Math.max(1, Number(process.env.PUBLIC_RATE_LIMIT) || 30);
const hits = new Map();
const NO_MATCH = 'No student matches that index number and date of birth. Check the details and try again.';
const PARENT_NO_MATCH = 'Parent history could not be verified. Check the guardian phone and try again, or contact the school.';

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

function bearerToken(req) {
  const match = String(req.headers.authorization || '').match(/^Bearer\s+(.+)$/i);
  return match ? match[1].trim() : '';
}

async function enabledSchoolIds() {
  const settings = await listRecords('settings');
  return new Set(
    settings
      .filter((row) => live(row) && row.key === 'results_checker' && row.value?.enabled === true && row.school_id)
      .map((row) => row.school_id),
  );
}

function gradingConfig(settingsRows) {
  const settings = settingsRows.filter(live);
  const weights = settings.find((row) => row.key === 'weights')?.value;
  const scale = settings.find((row) => row.key === 'grade_scale')?.value;
  return {
    weights: isValidWeights(weights) ? weights : { ...DEFAULT_SCORE_WEIGHTS },
    scale: Array.isArray(scale) && scale.length ? scale : DEFAULT_GRADE_SCALE,
  };
}

async function loadSchoolRecords(schoolId) {
  const tables = [
    'students', 'enrollments', 'classes', 'academicYears', 'terms', 'scoreEntries',
    'classSubjects', 'subjects', 'attendance', 'feeStructures', 'payments',
    'reportComments', 'settings',
  ];
  const values = await Promise.all(tables.map((table) => listRecords(table, { schoolId })));
  return Object.fromEntries(tables.map((table, index) => [table, values[index].filter(live)]));
}

function publicSchool(school) {
  return {
    id: school.id, name: school.name || '', motto: school.motto || '', address: school.address || '',
    phone: school.phone || '', email: school.email || '', headteacher_name: school.headteacher_name || '', logo: school.logo || null,
  };
}

function publicStudent(student) {
  return {
    id: student.id, name: student.name || '', index_number: student.index_number || '',
    gender: student.gender || '',
  };
}

function parentStudent(student) {
  return { ...publicStudent(student), guardian_name: student.guardian_name || '' };
}

function termLabel(term) { return term?.name || `Term ${term?.number || ''}`; }
function yearLabel(year) { return year?.name || ''; }

function compareTermsAscending(a, b) {
  const yearOrder = String(yearLabel(a.year) || '').localeCompare(String(yearLabel(b.year) || ''));
  if (yearOrder) return yearOrder;
  return Number(a.number || 0) - Number(b.number || 0) || String(a.id).localeCompare(String(b.id));
}

function compareTermsForDefault(a, b, currentYearId) {
  const aCurrent = a.year_id === currentYearId ? 1 : 0;
  const bCurrent = b.year_id === currentYearId ? 1 : 0;
  if (aCurrent !== bCurrent) return bCurrent - aCurrent;
  const yearOrder = String(yearLabel(b.year) || '').localeCompare(String(yearLabel(a.year) || ''));
  if (yearOrder) return yearOrder;
  return Number(b.number || 0) - Number(a.number || 0) || String(b.id).localeCompare(String(a.id));
}

/** Build one student's result without ever returning another student's record. */
export async function buildPublicResult({ schoolId, indexNumber, dobInput, termId = '', guardianPhone = '' }) {
  const ids = await enabledSchoolIds();
  if (!ids.has(schoolId)) return { status: 404, error: 'Results checking is not available for this school.' };
  const school = (await listRecords('schools')).find((row) => row.id === schoolId && live(row));
  if (!school) return { status: 404, error: 'Results checking is not available for this school.' };

  const records = await loadSchoolRecords(schoolId);
  const student = records.students.find((row) => String(row.index_number || '').trim().toLowerCase() === String(indexNumber || '').trim().toLowerCase());
  if (!student) return { status: 404, error: NO_MATCH };
  const storedDob = String(student.date_of_birth || '').slice(0, 10);
  const suppliedDob = String(dobInput || '').slice(0, 10);
  // Preserve the original checker's behavior for students without a stored DOB.
  if (storedDob && storedDob !== suppliedDob) return { status: 404, error: NO_MATCH };

  const yearById = new Map(records.academicYears.map((year) => [year.id, year]));
  const classById = new Map(records.classes.map((klass) => [klass.id, klass]));
  const currentYear = records.academicYears.find((year) => year.is_current) || null;
  const mine = records.enrollments.filter((enrollment) => enrollment.student_id === student.id && classById.has(enrollment.class_id));
  const allTerms = records.terms.map((term) => ({ ...term, year: yearById.get(term.year_id) || null }));
  const studentScores = records.scoreEntries.filter((score) => score.student_id === student.id);
  const studentPaymentTermIds = new Set(records.payments.filter((payment) => payment.student_id === student.id).map((payment) => payment.term_id).filter(Boolean));
  const enrolledYearIds = new Set(mine.map((enrollment) => classById.get(enrollment.class_id)?.year_id).filter(Boolean));
  const historyTerms = allTerms.filter((term) => enrolledYearIds.has(term.year_id)
    || studentScores.some((score) => score.term_id === term.id) || studentPaymentTermIds.has(term.id));
  const historyAllowed = Boolean(
    guardianPhone && storedDob && storedDob === suppliedDob && parentHistoryConsent(student)
    && samePhone(student.guardian_phone, guardianPhone),
  );

  const currentEnrollment = [...mine].sort((a, b) => {
    const aCurrent = classById.get(a.class_id)?.year_id === currentYear?.id ? 1 : 0;
    const bCurrent = classById.get(b.class_id)?.year_id === currentYear?.id ? 1 : 0;
    return bCurrent - aCurrent || String(b.updated_at || '').localeCompare(String(a.updated_at || ''));
  })[0] || null;
  const fallbackYearId = currentEnrollment
    ? classById.get(currentEnrollment.class_id)?.year_id
    : (currentYear?.id || null);
  // Without guardian verification the original checker only exposes the current enrollment's
  // year. A verified parent can explicitly select any term belonging to this student.
  const visibleTerms = historyAllowed
    ? historyTerms
    : allTerms.filter((term) => term.year_id === fallbackYearId);
  if (termId && !visibleTerms.some((term) => term.id === termId)) return { status: 404, error: NO_MATCH };

  const termWithEnrollment = (term) => mine.some((enrollment) => classById.get(enrollment.class_id)?.year_id === term.year_id);
  const candidates = visibleTerms.filter((term) => termWithEnrollment(term) || term.year_id === currentYear?.id
    || studentScores.some((score) => score.term_id === term.id));
  const ranked = (list) => [...list].sort((a, b) => compareTermsForDefault(a, b, currentYear?.id));
  const orderedCandidates = historyAllowed ? ranked(candidates) : [...candidates].sort(compareTermsAscending);
  const scoredTerms = (historyAllowed ? ranked(candidates) : [...orderedCandidates].reverse())
    .filter((term) => studentScores.some((score) => score.term_id === term.id));
  const chosen = (termId && visibleTerms.find((term) => term.id === termId))
    || scoredTerms[0]
    || orderedCandidates[0]
    || (historyAllowed ? ranked(visibleTerms)[0] : [...visibleTerms].sort(compareTermsAscending)[0])
    || null;
  if (!chosen) return { status: 404, error: 'The school has not set up terms yet.' };

  const enrollmentForChosen = mine
    .filter((enrollment) => classById.get(enrollment.class_id)?.year_id === chosen.year_id)
    .sort((a, b) => String(b.updated_at || '').localeCompare(String(a.updated_at || '')))[0];
  const scoreClassId = studentScores.find((score) => score.term_id === chosen.id)?.class_id;
  const klass = (enrollmentForChosen && classById.get(enrollmentForChosen.class_id))
    || (scoreClassId && classById.get(scoreClassId))
    || (currentEnrollment && classById.get(currentEnrollment.class_id))
    || (mine.length ? classById.get(mine[mine.length - 1].class_id) : null);
  if (!klass) return { status: 404, error: 'This student has no class enrolled yet. Contact the school.' };
  const year = yearById.get(chosen.year_id) || yearById.get(klass.year_id) || chosen.year || null;

  const termsOut = [...visibleTerms].sort(compareTermsAscending).map((term) => {
    const enrollment = mine.find((row) => classById.get(row.class_id)?.year_id === term.year_id);
    const termClass = enrollment ? classById.get(enrollment.class_id) : null;
    return {
      id: term.id, name: termLabel(term), number: term.number || null,
      year_id: term.year_id, year_name: yearLabel(term.year) || yearLabel(yearById.get(term.year_id)),
      class_name: termClass?.name || '', has_scores: studentScores.some((score) => score.term_id === term.id),
      locked: term.locked === true,
    };
  });

  const subjectById = new Map(records.subjects.map((subject) => [subject.id, subject]));
  const subjects = records.classSubjects
    .filter((link) => link.class_id === klass.id && subjectById.has(link.subject_id))
    .map((link) => ({ ...subjectById.get(link.subject_id), order: link.order ?? 999 }))
    .sort((a, b) => a.order - b.order);

  const classStudentIds = new Set(records.enrollments.filter((enrollment) => enrollment.class_id === klass.id).map((enrollment) => enrollment.student_id));
  classStudentIds.add(student.id);
  const classStudents = records.students.filter((row) => classStudentIds.has(row.id));
  const termScores = records.scoreEntries.filter((score) => score.class_id === klass.id && score.term_id === chosen.id);
  const byStudent = new Map();
  for (const entry of termScores) {
    if (!byStudent.has(entry.student_id)) byStudent.set(entry.student_id, []);
    byStudent.get(entry.student_id).push(entry);
  }
  const config = gradingConfig(records.settings);
  const broadsheet = classBroadsheet({ students: classStudents, scoresByStudent: byStudent, subjects, weights: config.weights, scale: config.scale });
  const row = broadsheet.find((item) => item.student.id === student.id) || null;

  const attendance = attendanceTotals(records.attendance.filter((item) => item.student_id === student.id && item.term_id === chosen.id));
  const structure = records.feeStructures.find((item) => item.class_id === klass.id && item.term_id === chosen.id)
    || records.feeStructures.find((item) => !item.class_id && item.term_id === chosen.id) || null;
  const due = structure ? structureTotal(structure) : 0;
  const paid = records.payments
    .filter((payment) => payment.student_id === student.id && payment.term_id === chosen.id)
    .reduce((sum, payment) => sum + Math.max(0, Math.round(Number(payment.amount) || 0)), 0);
  const comments = records.reportComments
    .filter((comment) => comment.student_id === student.id && comment.term_id === chosen.id)
    .sort((a, b) => String(b.updated_at || '').localeCompare(String(a.updated_at || '')));
  const comment = comments[0] || null;
  const nextTerm = records.settings.find((setting) => setting.key === 'next_term')?.value?.[chosen.id] || null;

  return {
    status: 200,
    body: {
      school: publicSchool(school),
      student: publicStudent(student),
      class_name: klass.name || '', year_name: yearLabel(year),
      terms: termsOut, history_allowed: historyAllowed,
      term: { id: chosen.id, name: termLabel(chosen), number: chosen.number || null, year_id: chosen.year_id },
      result: row ? {
        subjects: (row.subjects || []).map((subject) => ({
          subject_id: subject.subject_id, name: subject.name, short_name: subject.short_name,
          class_score: subject.class_score, exam_score: subject.exam_score, total: subject.total,
          grade: subject.grade, remark: subject.remark, position: subject.position,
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
    },
  };
}

/** Group only the authenticated student's payments into printable term/year receipts. */
function receiptsForStudent(student, school, records) {
  const yearById = new Map(records.academicYears.map((year) => [year.id, year]));
  const termById = new Map(records.terms.map((term) => [term.id, term]));
  const classById = new Map(records.classes.map((klass) => [klass.id, klass]));
  const payments = records.payments
    .filter((payment) => payment.student_id === student.id)
    .sort((a, b) => String(b.paid_on || b.created_at || '').localeCompare(String(a.paid_on || a.created_at || '')));
  const groups = new Map();
  for (const payment of payments) {
    const term = termById.get(payment.term_id) || null;
    const year = yearById.get(payment.year_id) || (term ? yearById.get(term.year_id) : null);
    const key = term?.id || year?.id || 'general';
    if (!groups.has(key)) groups.set(key, { key, term, year, payments: [] });
    groups.get(key).payments.push(payment);
  }
  return [...groups.values()].map((group) => {
    const enrollment = records.enrollments
      .filter((row) => row.student_id === student.id && classById.get(row.class_id)?.year_id === group.year?.id)
      .sort((a, b) => String(b.updated_at || '').localeCompare(String(a.updated_at || '')))[0];
    const klass = enrollment ? classById.get(enrollment.class_id) : null;
    const structure = records.feeStructures.find((row) => row.term_id === group.term?.id && row.class_id === klass?.id)
      || records.feeStructures.find((row) => row.term_id === group.term?.id && !row.class_id) || null;
    const due = structure ? structureTotal(structure) : 0;
    const safePayments = group.payments.map((payment) => ({
      id: payment.id, receipt_number: payment.receipt_number || '', amount: Math.max(0, Math.round(Number(payment.amount) || 0)),
      method: payment.method || '', reference: payment.reference || '', note: payment.note || '',
      paid_on: payment.paid_on || payment.created_at?.slice(0, 10) || '', created_at: payment.created_at || '',
    }));
    const totalPaid = safePayments.reduce((sum, payment) => sum + payment.amount, 0);
    return {
      id: group.key, term_id: group.term?.id || null, term_name: group.term ? termLabel(group.term) : 'School fees',
      year_id: group.year?.id || null, year_name: yearLabel(group.year),
      total_paid: totalPaid, due, balance: Math.max(0, due - totalPaid), payments: safePayments,
      term_number: group.term?.number || null,
      school: publicSchool(school), student: parentStudent(student),
    };
  }).sort((a, b) => String(b.year_name).localeCompare(String(a.year_name)) || Number(b.term_number || 0) - Number(a.term_number || 0));
}

function historyForStudent(student, records) {
  const yearById = new Map(records.academicYears.map((year) => [year.id, year]));
  const classById = new Map(records.classes.map((klass) => [klass.id, klass]));
  const enrolledYearIds = new Set(records.enrollments
    .filter((row) => row.student_id === student.id && classById.has(row.class_id))
    .map((row) => classById.get(row.class_id).year_id));
  const scoredTermIds = new Set(records.scoreEntries.filter((row) => row.student_id === student.id).map((row) => row.term_id));
  const paidTermIds = new Set(records.payments.filter((row) => row.student_id === student.id).map((row) => row.term_id).filter(Boolean));
  return records.terms
    .filter((term) => enrolledYearIds.has(term.year_id) || scoredTermIds.has(term.id) || paidTermIds.has(term.id))
    .map((term) => ({
      term_id: term.id, id: term.id, term_name: termLabel(term), name: termLabel(term),
      year_id: term.year_id, year_name: yearLabel(yearById.get(term.year_id)), number: term.number || null,
      has_result: scoredTermIds.has(term.id), has_scores: scoredTermIds.has(term.id), locked: term.locked === true,
    }))
    .sort((a, b) => String(b.year_name).localeCompare(String(a.year_name)) || Number(b.number || 0) - Number(a.number || 0));
}

publicRouter.get('/schools', wrap(async (req, res) => {
  const ids = await enabledSchoolIds();
  const schools = (await listRecords('schools'))
    .filter((school) => live(school) && ids.has(school.id))
    .map((school) => ({ id: school.id, name: school.name || '', motto: school.motto || '' }))
    .sort((a, b) => a.name.localeCompare(b.name));
  res.json({ schools });
}));

// Original no-login checker. Supplying a valid guardian phone also unlocks historical terms.
publicRouter.post('/results', wrap(async (req, res) => {
  if (rateLimited(req)) return res.status(429).json({ error: 'Too many attempts. Wait a minute and try again.' });
  let identity = null;
  if (bearerToken(req)) {
    identity = await resolveParentIdentity(req, req.body || {}, { tokenRequired: true });
    if (identity.error) return res.status(identity.status).json({ error: identity.error });
  }
  const schoolId = identity?.school.id || String(req.body?.school_id || '').trim();
  const indexNumber = identity?.student.index_number || String(req.body?.index_number || '').trim();
  const dobInput = identity?.student.date_of_birth || String(req.body?.date_of_birth || '').trim();
  const guardianPhone = identity?.student.guardian_phone || String(req.body?.guardian_phone || '').trim();
  const termId = String(req.body?.term_id || '').trim();
  if (!schoolId || !indexNumber || !dobInput) return res.status(400).json({ error: 'Choose the school and enter the index number and date of birth.' });
  const result = await buildPublicResult({ schoolId, indexNumber, dobInput, termId, guardianPhone });
  if (result.error) return res.status(result.status).json({ error: result.error });
  res.json(result.body);
}));

// Parent portal login uses the same three registered details as the verified checker, then
// issues a short-lived, server-only bearer session. No guardian password is synced to devices.
publicRouter.post('/parent/login', wrap(async (req, res) => {
  if (rateLimited(req)) return res.status(429).json({ error: 'Too many attempts. Wait a minute and try again.' });
  const identity = await findParentStudent({
    schoolId: String(req.body?.school_id || '').trim(), indexNumber: String(req.body?.index_number || '').trim(),
    dateOfBirth: String(req.body?.date_of_birth || '').trim(), guardianPhone: String(req.body?.guardian_phone || '').trim(),
  });
  if (!identity) return res.status(404).json({ error: PARENT_NO_MATCH });
  const session = await createParentSession(identity.student);
  await recordAudit({ schoolId: identity.school.id, action: 'parent.login', details: { student_id: identity.student.id } });
  res.json({
    ...session, student: parentStudent(identity.student), school: { id: identity.school.id, name: identity.school.name || '', logo: identity.school.logo || null },
  });
}));

publicRouter.post('/parent/logout', wrap(async (req, res) => {
  await destroyParentSession(bearerToken(req));
  res.json({ ok: true });
}));

publicRouter.post('/parent/result', wrap(async (req, res) => {
  if (rateLimited(req)) return res.status(429).json({ error: 'Too many attempts. Wait a minute and try again.' });
  const identity = await resolveParentIdentity(req, req.body || {}, { tokenRequired: true });
  if (identity.error) return res.status(identity.status).json({ error: identity.error });
  const result = await buildPublicResult({
    schoolId: identity.school.id, indexNumber: identity.student.index_number,
    dobInput: identity.student.date_of_birth, guardianPhone: identity.student.guardian_phone,
    termId: String(req.body?.term_id || '').trim(),
  });
  if (result.error) return res.status(result.status).json({ error: result.error });
  res.json(result.body);
}));

publicRouter.post('/parent/history', wrap(async (req, res) => {
  if (rateLimited(req)) return res.status(429).json({ error: 'Too many attempts. Wait a minute and try again.' });
  const identity = await resolveParentIdentity(req, req.body || {});
  if (identity.error) return res.status(identity.status).json({ error: identity.error });
  const records = await loadSchoolRecords(identity.school.id);
  const history = historyForStudent(identity.student, records);
  const receipts = receiptsForStudent(identity.student, identity.school, records);
  res.json({
    student: parentStudent(identity.student), school: publicSchool(identity.school), history_allowed: true,
    history, terms: history, receipts,
  });
}));

publicRouter.post('/parent/receipts', wrap(async (req, res) => {
  if (rateLimited(req)) return res.status(429).json({ error: 'Too many attempts. Wait a minute and try again.' });
  const identity = await resolveParentIdentity(req, req.body || {});
  if (identity.error) return res.status(identity.status).json({ error: identity.error });
  const records = await loadSchoolRecords(identity.school.id);
  res.json({
    student: parentStudent(identity.student), school: publicSchool(identity.school), history_allowed: true,
    receipts: receiptsForStudent(identity.student, identity.school, records),
  });
}));
