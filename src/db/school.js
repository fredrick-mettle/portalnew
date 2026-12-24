// School setup actions: defaults for years, terms, classes, subjects, grading,
// message templates and staff. Every action writes locally first (see repo.js).
import { db } from './db.js';
import { create, update, saveSetting, getSetting, nowISO, uuid, getDeviceId, enqueue } from './repo.js';
import {
  DEFAULT_GRADE_SCALE, DEFAULT_SCORE_WEIGHTS, LEVELS, DEFAULT_SUBJECTS, DAYS,
} from '../../shared/constants.js';
import { DEFAULT_MESSAGE_TEMPLATES } from '../lib/calc/messages.js';
import { buildRolloverPlan, levelName } from '../lib/calc/rollover.js';
import { hashPassword } from '../../shared/password.js';

export const DEFAULT_SETUP = {
  class_levels: LEVELS.map((l) => l.id),
  entry_levels: ['kg1', 'b1', 'b7'],
  periods_per_day: 8,
  promotion_average: 40,
};

export async function loadSetupDefaults(schoolId) {
  const stored = (await getSetting(schoolId, 'setup', null)) || {};
  const weights = await getSetting(schoolId, 'weights', null);
  const scale = await getSetting(schoolId, 'grade_scale', null);
  return {
    ...DEFAULT_SETUP,
    ...stored,
    weights: weights || stored.weights || { ...DEFAULT_SCORE_WEIGHTS },
    grade_scale: scale || stored.grade_scale || DEFAULT_GRADE_SCALE,
  };
}

export async function saveWeights(schoolId, weights) {
  await saveSetting(schoolId, 'weights', { class: Number(weights.class), exam: Number(weights.exam) });
}

export async function saveGradeScale(schoolId, scale) {
  await saveSetting(schoolId, 'grade_scale', scale);
}

export async function saveSetupDefaults(schoolId, patch) {
  const current = await loadSetupDefaults(schoolId);
  const next = { ...current, ...patch };
  await saveSetting(schoolId, 'setup', {
    class_levels: next.class_levels, entry_levels: next.entry_levels,
    periods_per_day: Number(next.periods_per_day) || 8,
    promotion_average: Number(next.promotion_average) || 40,
  });
  if (patch.weights) await saveWeights(schoolId, next.weights);
  if (patch.grade_scale) await saveGradeScale(schoolId, next.grade_scale);
  return next;
}

/** Create an academic year with its 3 terms. Returns { year, terms }. */
export async function createYear(schoolId, { name, startDate = '', endDate = '', makeCurrent = true }) {
  if (makeCurrent) {
    const years = (await db.academicYears.toArray()).filter((y) => !y.deleted_at && y.school_id === schoolId && y.is_current);
    for (const y of years) await update('academicYears', y.id, { is_current: false });
  }
  const year = await create('academicYears', schoolId, {
    name: String(name), start_date: startDate, end_date: endDate, is_current: Boolean(makeCurrent),
  });
  const terms = [];
  for (const number of [1, 2, 3]) {
    terms.push(await create('terms', schoolId, {
      year_id: year.id, number, name: `Term ${number}`, start_date: '', end_date: '', locked: false, locked_at: null, locked_by: null,
    }));
  }
  return { year, terms };
}

export async function setCurrentYear(schoolId, yearId) {
  const years = (await db.academicYears.toArray()).filter((y) => !y.deleted_at && y.school_id === schoolId);
  for (const y of years) {
    if (Boolean(y.is_current) !== (y.id === yearId)) await update('academicYears', y.id, { is_current: y.id === yearId });
  }
}

export async function createClass(schoolId, { yearId, level, name, order, classTeacherId = null, capacity = 40 }) {
  const levelInfo = LEVELS.find((l) => l.id === level);
  return create('classes', schoolId, {
    year_id: yearId, level, name: name || levelInfo?.name || level,
    stage: levelInfo?.stage || 'primary', order: order ?? levelInfo?.order ?? 99,
    class_teacher_id: classTeacherId, capacity,
  });
}

export async function createSubject(schoolId, { name, shortName = '', isCore = true }) {
  return create('subjects', schoolId, { name, short_name: shortName || name.slice(0, 4).toUpperCase(), is_core: isCore });
}

/** Seed the default Ghanaian subject list for a school. */
export async function seedSubjects(schoolId) {
  const existing = (await db.subjects.toArray()).filter((s) => !s.deleted_at && s.school_id === schoolId);
  const out = [];
  for (const s of DEFAULT_SUBJECTS) {
    if (existing.some((e) => e.name.toLowerCase() === s.name.toLowerCase())) continue;
    out.push(await createSubject(schoolId, s));
  }
  return out;
}

/** Offer a subject in a class (idempotent). */
export async function offerSubjectToClass(schoolId, classId, subjectId) {
  const existing = (await db.classSubjects.toArray()).filter((cs) => !cs.deleted_at && cs.class_id === classId);
  if (existing.some((cs) => cs.subject_id === subjectId)) return existing.find((cs) => cs.subject_id === subjectId);
  return create('classSubjects', schoolId, { class_id: classId, subject_id: subjectId, order: existing.length + 1 });
}

export async function offerSubjects(schoolId, classId, subjectIds) {
  const added = [];
  for (const subjectId of subjectIds) {
    added.push(await offerSubjectToClass(schoolId, classId, subjectId));
  }
  return added;
}

export async function seedMessageTemplates(schoolId) {
  const existing = (await db.messageTemplates.toArray()).filter((t) => !t.deleted_at && t.school_id === schoolId);
  const out = [];
  for (const tpl of DEFAULT_MESSAGE_TEMPLATES) {
    if (existing.some((e) => e.key === tpl.key)) continue;
    out.push(await create('messageTemplates', schoolId, { key: tpl.key, name: tpl.name, body: tpl.body, channel: 'whatsapp', active: true }));
  }
  return out;
}

/** Create a staff user. Password is hashed locally so they can sign in offline too. */
export async function createStaff(schoolId, { name, username, password, role, phone = '' }) {
  const clean = String(username || '').trim().toLowerCase();
  if (!clean) throw new Error('Username is required.');
  if (!password || String(password).length < 6) throw new Error('Password must be at least 6 characters.');
  const all = await db.users.toArray();
  if (all.some((u) => !u.deleted_at && String(u.username || '').toLowerCase() === clean)) {
    throw new Error('That username is already taken.');
  }
  const pw = await hashPassword(password);
  const id = uuid();
  const ts = nowISO();
  const device_id = await getDeviceId();
  const record = {
    id, school_id: schoolId, name: String(name || clean), username: clean, role, phone,
    active: true,
    password_hash: pw.hash, password_salt: pw.salt, password_iterations: pw.iterations,
    created_at: ts, updated_at: ts, deleted_at: null, device_id,
  };
  await db.users.put(record);
  await enqueue('users', id, 'put');
  return record;
}

export async function updateStaff(id, patch) {
  return update('users', id, patch);
}

export async function setStaffPassword(id, newPassword) {
  if (!newPassword || String(newPassword).length < 6) throw new Error('Password must be at least 6 characters.');
  const pw = await hashPassword(newPassword);
  return update('users', id, { password_hash: pw.hash, password_salt: pw.salt, password_iterations: pw.iterations });
}

export async function deactivateStaff(id) {
  return update('users', id, { active: false });
}

export async function reactivateStaff(id) {
  return update('users', id, { active: true });
}

// ---------- School profile ----------

export async function updateSchoolProfile(school, patch) {
  return update('schools', school.id, patch);
}

// ---------- Teacher assignments ----------

/**
 * Assign a teacher to teach a subject in a class for a year.
 * kind: 'subject' for subject teachers, 'class' for the class teacher.
 */
export async function assignTeacher(schoolId, { yearId, teacherId, classId, subjectId = null, kind = 'subject' }) {
  const existing = (await db.teachingAssignments.toArray())
    .find((a) => !a.deleted_at && a.year_id === yearId && a.teacher_id === teacherId && a.class_id === classId && (a.subject_id || null) === (subjectId || null));
  if (existing) return existing;
  return create('teachingAssignments', schoolId, { year_id: yearId, teacher_id: teacherId, class_id: classId, subject_id: subjectId, kind });
}

export async function removeAssignment(assignmentId) {
  return update('teachingAssignments', assignmentId, { deleted_at: nowISO() });
}

// ---------- Term lock ----------

export async function lockTerm(termId, user) {
  return update('terms', termId, { locked: true, locked_at: nowISO(), locked_by: user?.id || null });
}

export async function unlockTerm(termId) {
  return update('terms', termId, { locked: false, locked_at: null, locked_by: null });
}

export const TIMETABLE_DAYS = DAYS;

/** Next class level for promotion (kg1->kg2, ..., b9->null meaning completed). */
export function nextLevel(level) {
  const idx = LEVELS.findIndex((l) => l.id === level);
  if (idx === -1 || idx === LEVELS.length - 1) return null;
  return LEVELS[idx + 1];
}

/**
 * Promote a class to the next level in a target year.
 * - Most students move to the next class.
 * - Student ids listed in repeatIds stay in the same level (a new class is created if needed).
 * - Students in the final class (JHS 3) are marked 'completed' unless they repeat.
 * Returns { targetClass, repeatClass, promoted, repeated, completed, nextLevel }.
 */
export async function promoteClass({ schoolId, fromClass, toYearId, studentIds, repeatIds = [] }) {
  const next = nextLevel(fromClass.level);
  const repeatSet = new Set(repeatIds || []);
  const fromYearId = fromClass.year_id;
  const classEnrollments = (await db.enrollments.toArray())
    .filter((e) => !e.deleted_at && e.class_id === fromClass.id && e.year_id === fromYearId);
  const source = (studentIds && studentIds.length)
    ? studentIds
    : [...new Set(classEnrollments.map((e) => e.student_id))];

  const yearClasses = (await db.classes.toArray()).filter((c) => !c.deleted_at && c.year_id === toYearId);
  let targetClass = next ? yearClasses.find((c) => c.level === next.id) : null;
  if (next && !targetClass) {
    targetClass = await createClass(schoolId, { yearId: toYearId, level: next.id, name: next.name, order: next.order, classTeacherId: fromClass.class_teacher_id || null });
  }
  let repeatClass = yearClasses.find((c) => c.level === fromClass.level) || null;
  const needsRepeat = source.some((id) => repeatSet.has(id));
  if (needsRepeat && !repeatClass) {
    repeatClass = await createClass(schoolId, { yearId: toYearId, level: fromClass.level, name: fromClass.name, order: fromClass.order });
  }

  const existingNext = (await db.enrollments.toArray()).filter((e) => !e.deleted_at && e.year_id === toYearId);
  const have = new Set(existingNext.map((e) => `${e.class_id}|${e.student_id}`));
  const ensure = async (studentId, classId) => {
    const key = `${classId}|${studentId}`;
    if (have.has(key)) return false;
    have.add(key);
    await create('enrollments', schoolId, { year_id: toYearId, class_id: classId, student_id: studentId, status: 'active', promoted_from_class_id: fromClass.id });
    return true;
  };

  let promoted = 0; let repeated = 0; let completed = 0;
  for (const studentId of source) {
    if (repeatSet.has(studentId)) {
      if (await ensure(studentId, repeatClass.id)) repeated += 1;
    } else if (next) {
      if (await ensure(studentId, targetClass.id)) promoted += 1;
    } else {
      await update('students', studentId, { status: 'completed' });
      completed += 1;
    }
  }

  // Mark the old enrollments so reports show the progression.
  for (const e of classEnrollments) {
    if (source.includes(e.student_id)) {
      const isRepeat = repeatSet.has(e.student_id);
      await update('enrollments', e.id, {
        status: isRepeat ? 'repeated' : next ? 'promoted' : 'completed',
        promoted_to_class_id: !isRepeat && next ? targetClass.id : null,
      });
    } else if (e.status === 'active') {
      await update('enrollments', e.id, { status: 'left' });
    }
  }
  return { targetClass, repeatClass, promoted, repeated, completed, nextLevel: next };
}

// ---------- Academic-year rollover (one click: "Start 2027/2028") ----------

/**
 * Start a new academic year and promote everybody in one go.
 * - Creates the year with Term 1-3 and makes it current (the old year is kept untouched,
 *   so last year's results and report cards stay exactly as they are).
 * - Creates one class per level for the new year (same names/teachers where possible) and
 *   copies the subjects offered, so teachers can start entering scores immediately.
 * - Promotes students class by class. destinations maps fromClassId -> next level id or
 *   'graduate'; missing entries use the default progression (kg1 -> kg2 -> ... -> b9,
 *   JHS 3 graduates). Graduating students are marked 'completed'.
 * Returns a summary of everything that happened.
 */
export async function rolloverYear(schoolId, { fromYearId, name, destinations = {} }) {
  const cleanName = String(name || '').trim();
  if (!cleanName) throw new Error('Give the new year a name, e.g. 2027/2028.');
  const years = (await db.academicYears.toArray()).filter((y) => !y.deleted_at && y.school_id === schoolId);
  if (years.some((y) => y.name.toLowerCase() === cleanName.toLowerCase())) {
    throw new Error(`${cleanName} already exists. Pick another name or open that year instead.`);
  }
  const fromYear = years.find((y) => y.id === fromYearId);
  if (!fromYear) throw new Error('Current year not found.');

  const fromClasses = (await db.classes.toArray()).filter((c) => !c.deleted_at && c.school_id === schoolId && c.year_id === fromYearId)
    .sort((a, b) => (a.order ?? 99) - (b.order ?? 99));
  if (fromClasses.length === 0) throw new Error(`${fromYear.name} has no classes to promote from.`);
  const plan = buildRolloverPlan({ classes: fromClasses, destinations });

  // 1. New year + 3 terms (also flips is_current on the old year).
  const { year, terms } = await createYear(schoolId, { name: cleanName, makeCurrent: true });

  // 2. One new class per level. Reuse the name/teacher of the matching old class when there
  //    is exactly one class at that level; otherwise fall back to the standard level name.
  const oldClassSubjects = (await db.classSubjects.toArray()).filter((cs) => !cs.deleted_at);
  const newClassByLevel = new Map();
  const classesCreated = [];
  for (const levelId of plan.nextLevels) {
    const levelInfo = LEVELS.find((l) => l.id === levelId);
    const sameLevel = fromClasses.filter((c) => c.level === levelId);
    const donor = sameLevel[0]
      || fromClasses.find((c) => (plan.rows.find((r) => r.classId === c.id)?.destination) === levelId)
      || null;
    const created = await createClass(schoolId, {
      yearId: year.id,
      level: levelId,
      name: sameLevel.length === 1 ? sameLevel[0].name : (levelInfo?.name || levelId),
      order: levelInfo?.order ?? 99,
      classTeacherId: sameLevel.length === 1 ? (sameLevel[0].class_teacher_id || null) : null,
    });
    newClassByLevel.set(levelId, created);
    classesCreated.push(created);
    // Copy the subjects offered, so score entry works on day one.
    if (donor) {
      const subjectIds = oldClassSubjects.filter((cs) => cs.class_id === donor.id).map((cs) => cs.subject_id);
      if (subjectIds.length) await offerSubjects(schoolId, created.id, subjectIds);
    }
  }

  // 3. Promote students class by class.
  const enrollments = (await db.enrollments.toArray()).filter((e) => !e.deleted_at && e.year_id === fromYearId);
  const studentsById = new Map((await db.students.toArray()).map((s) => [s.id, s]));
  const existingNew = (await db.enrollments.toArray()).filter((e) => !e.deleted_at && e.year_id === year.id);
  const have = new Set(existingNew.map((e) => `${e.class_id}|${e.student_id}`));
  const perClass = [];
  let promoted = 0; let graduated = 0;
  for (const row of plan.rows) {
    const classEnrollments = enrollments.filter((e) => e.class_id === row.classId && e.status !== 'left');
    let classPromoted = 0; let classGraduated = 0;
    for (const enrollment of classEnrollments) {
      const student = studentsById.get(enrollment.student_id);
      if (!student || student.deleted_at) continue;
      if (row.destination === 'graduate') {
        await update('students', student.id, { status: 'completed' });
        await update('enrollments', enrollment.id, { status: 'completed', promoted_to_class_id: null });
        classGraduated += 1; graduated += 1;
      } else {
        const target = newClassByLevel.get(row.destination);
        const key = `${target.id}|${student.id}`;
        if (!have.has(key)) {
          have.add(key);
          await create('enrollments', schoolId, {
            year_id: year.id, class_id: target.id, student_id: student.id,
            status: 'active', promoted_from_class_id: row.classId,
          });
        }
        await update('enrollments', enrollment.id, { status: 'promoted', promoted_to_class_id: target.id });
        classPromoted += 1; promoted += 1;
      }
    }
    perClass.push({ name: row.name, promoted: classPromoted, graduated: classGraduated, to: levelName(row.destination) });
  }

  return { year, terms, classesCreated: classesCreated.length, promoted, graduated, perClass };
}
