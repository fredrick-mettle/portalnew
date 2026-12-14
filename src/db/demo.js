// Demo school: a complete sample school stored on this device only.
// Nothing here goes through the outbox, so demo records never sync to the server
// (they are flagged by a local-only session and the sync engine skips them).
import { db } from './db.js';
import { uuid, nowISO, getDeviceId, getMeta, setMeta } from './repo.js';
import { hashPassword } from '../../shared/password.js';
import { SYNC_TABLES, LEVELS, DEFAULT_GRADE_SCALE, DEFAULT_SCORE_WEIGHTS } from '../../shared/constants.js';
import { DEFAULT_MESSAGE_TEMPLATES } from '../lib/calc/messages.js';
import { todayISO } from '../lib/calc/attendance.js';

export const DEMO_SCHOOL_NAME = 'Demo Basic School';
export const DEMO_PASSWORD = 'demo123';
const DEMO_META_KEY = 'demo_school_id';

/** Three weekday dates ending today (most recent first), as YYYY-MM-DD. */
export function recentWeekdays(count = 3, from = new Date()) {
  const out = [];
  const d = new Date(from.getFullYear(), from.getMonth(), from.getDate());
  while (out.length < count) {
    const day = d.getDay();
    if (day !== 0 && day !== 6) out.push(todayISO(d));
    d.setDate(d.getDate() - 1);
  }
  return out;
}

/** Deterministic, believable scores (out of 100) from a student's ability level. */
const ABILITY = [0.93, 0.84, 0.75, 0.66, 0.57, 0.48];
function scoresFor(studentIndex, subjectIndex) {
  const ability = ABILITY[studentIndex % ABILITY.length];
  const jitter = ((studentIndex * 13 + subjectIndex * 7) % 11) - 5; // -5..5
  const base = ability * 100 + jitter * 2;
  const clamp = (v) => Math.max(8, Math.min(98, Math.round(v)));
  return { class_score: clamp(base * 0.88), exam_score: clamp(base * 0.92) };
}

const FIRST_CLASS_STUDENTS = [
  { name: 'Kwame Osei', gender: 'male', guardian_name: 'Mr. Kofi Osei', guardian_phone: '0244 100 101', date_of_birth: '2018-03-14' },
  { name: 'Akosua Frimpong', gender: 'female', guardian_name: 'Mrs. Adjoa Frimpong', guardian_phone: '0244 100 102', date_of_birth: '2018-07-02' },
  { name: 'Yaw Darko', gender: 'male', guardian_name: 'Mr. Samuel Darko', guardian_phone: '0244 100 103', date_of_birth: '2017-11-21' },
  { name: 'Abena Nyarko', gender: 'female', guardian_name: 'Mrs. Mary Nyarko', guardian_phone: '0244 100 104', date_of_birth: '2018-01-09' },
  { name: 'Kojo Antwi', gender: 'male', guardian_name: 'Mr. Daniel Antwi', guardian_phone: '0244 100 105', date_of_birth: '2018-05-30' },
  { name: 'Efua Sarpong', gender: 'female', guardian_name: 'Mrs. Comfort Sarpong', guardian_phone: '0244 100 106', date_of_birth: '2017-09-17' },
];

const SECOND_CLASS_STUDENTS = [
  { name: 'Kwabena Asare', gender: 'male', guardian_name: 'Mr. Peter Asare', guardian_phone: '0244 200 201', date_of_birth: '2017-02-11' },
  { name: 'Adjoa Baffour', gender: 'female', guardian_name: 'Mrs. Grace Baffour', guardian_phone: '0244 200 202', date_of_birth: '2017-06-25' },
  { name: 'Fiifi Quansah', gender: 'male', guardian_name: 'Mr. Isaac Quansah', guardian_phone: '0244 200 203', date_of_birth: '2016-12-05' },
  { name: 'Esi Amankwah', gender: 'female', guardian_name: 'Mrs. Elizabeth Amankwah', guardian_phone: '0244 200 204', date_of_birth: '2017-04-18' },
  { name: 'Nii Armah', gender: 'male', guardian_name: 'Mr. Joseph Armah', guardian_phone: '0244 200 205', date_of_birth: '2017-08-09' },
  { name: 'Araba Essoun', gender: 'female', guardian_name: 'Mrs. Rebecca Essoun', guardian_phone: '0244 200 206', date_of_birth: '2017-10-30' },
];

const SUBJECTS = [
  { name: 'English Language', short_name: 'ENG' },
  { name: 'Mathematics', short_name: 'MATH' },
  { name: 'Integrated Science', short_name: 'SCI' },
  { name: 'Social Studies', short_name: 'SOC' },
  { name: 'Religious & Moral Education', short_name: 'RME' },
  { name: 'Computing (ICT)', short_name: 'ICT' },
];

const FEE_ITEMS = [
  { name: 'Tuition', amount: 35000 },       // GHS 350
  { name: 'Examination', amount: 3000 },    // GHS 30
  { name: 'PTA', amount: 2000 },            // GHS 20
];

// Payments per student (pesewas); 0 = nothing paid yet. Index matches the class list.
const PAYMENTS_FIRST = [40000, 20000, 40000, 0, 10000, 40000];
const PAYMENTS_SECOND = [40000, 25000, 0, 40000, 15000, 0];
const METHODS = ['momo_mtn', 'cash', 'momo_mtn', 'momo_telecel', 'cash', 'momo_telecel'];

/** Return the demo school + its school-admin user if one was created on this device. */
export async function findDemoSchool() {
  const schoolId = await getMeta(DEMO_META_KEY, null);
  if (!schoolId) return null;
  const school = await db.schools.get(schoolId);
  if (!school || school.deleted_at) return null;
  const users = await db.users.where('school_id').equals(schoolId).toArray();
  const admin = users.find((u) => u.role === 'school_admin' && !u.deleted_at) || null;
  if (!admin) return null;
  return { school, user: admin, users };
}

/**
 * Build the whole demo school locally (no outbox entries, so nothing syncs).
 * Idempotent: returns the existing demo school when it is already on the device.
 */
export async function createDemoSchool() {
  const existing = await findDemoSchool();
  if (existing) return existing;

  const device_id = await getDeviceId();
  const ts = nowISO();
  const schoolId = uuid();
  const base = (extra = {}) => ({
    id: uuid(), school_id: schoolId, created_at: ts, updated_at: ts, deleted_at: null, device_id, ...extra,
  });

  const school = {
    ...base(), id: schoolId, name: DEMO_SCHOOL_NAME, motto: 'Knowledge and character',
    address: 'Accra, Ghana', phone: '0244 000 000', email: '', headteacher_name: 'Grace Owusu', logo: null,
  };

  // Staff: admin (for signing in), headteacher, two class teachers, one accountant.
  const pw = await hashPassword(DEMO_PASSWORD);
  const passwordFields = { password_hash: pw.hash, password_salt: pw.salt, password_iterations: pw.iterations };
  const admin = { ...base({ ...passwordFields, name: 'Adwoa Mensah', username: 'demo_admin', role: 'school_admin', phone: '0244 111 222', active: true }) };
  const head = { ...base({ ...passwordFields, name: 'Grace Owusu', username: 'demo_head', role: 'headteacher', phone: '0244 111 223', active: true }) };
  const teacherA = { ...base({ ...passwordFields, name: 'Ama Serwaa', username: 'demo_teacher1', role: 'class_teacher', phone: '0244 111 224', active: true }) };
  const teacherB = { ...base({ ...passwordFields, name: 'Kofi Boateng', username: 'demo_teacher2', role: 'class_teacher', phone: '0244 111 225', active: true }) };
  const accountant = { ...base({ ...passwordFields, name: 'Yaw Asante', username: 'demo_accountant', role: 'accountant', phone: '0244 111 226', active: true }) };

  // Academic year 2026/2027 with three terms (Term 1 spans Sep–Dec 2026).
  const year = base({ name: '2026/2027', start_date: '2026-09-08', end_date: '2027-07-23', is_current: true });
  const termSpecs = [
    { number: 1, start_date: '2026-09-08', end_date: '2026-12-18' },
    { number: 2, start_date: '2027-01-05', end_date: '2027-04-01' },
    { number: 3, start_date: '2027-04-20', end_date: '2027-07-23' },
  ];
  const terms = termSpecs.map((t) => base({ year_id: year.id, name: `Term ${t.number}`, ...t, locked: false, locked_at: null, locked_by: null }));
  const term1 = terms[0];

  const class1 = base({ year_id: year.id, level: 'b1', name: 'Basic 1', stage: 'primary', order: 3, class_teacher_id: teacherA.id, capacity: 40 });
  const class2 = base({ year_id: year.id, level: 'b2', name: 'Basic 2', stage: 'primary', order: 4, class_teacher_id: teacherB.id, capacity: 40 });

  const subjects = SUBJECTS.map((s) => base({ ...s, is_core: true }));
  const [eng, math, sci, soc, , ict] = subjects;

  const classSubjects = [];
  for (const cls of [class1, class2]) {
    subjects.forEach((sub, i) => classSubjects.push(base({ class_id: cls.id, subject_id: sub.id, order: i + 1 })));
  }

  const teachingAssignments = [
    base({ year_id: year.id, teacher_id: teacherA.id, class_id: class1.id, subject_id: null, kind: 'class' }),
    base({ year_id: year.id, teacher_id: teacherB.id, class_id: class2.id, subject_id: null, kind: 'class' }),
    // Subject teaching (used by the subject-teacher scope rules).
    base({ year_id: year.id, teacher_id: teacherB.id, class_id: class1.id, subject_id: math.id, kind: 'subject' }),
    base({ year_id: year.id, teacher_id: teacherA.id, class_id: class2.id, subject_id: eng.id, kind: 'subject' }),
  ];

  // Students + enrollments.
  const students = [];
  const enrollments = [];
  const makeStudents = (list, cls, prefix) => list.map((s, i) => {
    const student = base({ ...s, index_number: `${prefix}-00${i + 1}`, address: 'Accra', guardian_email: '', photo: null, notes: '', status: 'active' });
    students.push(student);
    enrollments.push(base({ year_id: year.id, class_id: cls.id, student_id: student.id, status: 'active' }));
    return student;
  });
  const firstStudents = makeStudents(FIRST_CLASS_STUDENTS, class1, 'DB1');
  const secondStudents = makeStudents(SECOND_CLASS_STUDENTS, class2, 'DB2');

  // Scores for Term 1: every subject for Basic 1; English, Maths and Science for Basic 2.
  const scoreEntries = [];
  firstStudents.forEach((student, i) => {
    subjects.forEach((sub, s) => {
      scoreEntries.push(base({
        term_id: term1.id, class_id: class1.id, subject_id: sub.id, student_id: student.id,
        ...scoresFor(i, s), class_max: 100, exam_max: 100,
      }));
    });
  });
  secondStudents.forEach((student, i) => {
    subjects.slice(0, 3).forEach((sub, s) => {
      scoreEntries.push(base({
        term_id: term1.id, class_id: class2.id, subject_id: sub.id, student_id: student.id,
        ...scoresFor(i + 2, s + 1), class_max: 100, exam_max: 100,
      }));
    });
  });

  // Report-card comments for Basic 1.
  const CONDUCT = ['Excellent', 'Very Good', 'Good', 'Satisfactory'];
  const INTERESTS = ['Reading and Science', 'Mathematics and Sports', 'Creative Arts', 'Reading', 'Science and ICT', 'Sports'];
  const comments = firstStudents.map((student, i) => {
    const first = student.name.split(' ')[0];
    const grade = ['outstanding progress', 'very good progress', 'good progress', 'steady progress', 'encouraging progress', 'commendable effort'][i];
    return base({
      term_id: term1.id, student_id: student.id,
      conduct: CONDUCT[i % CONDUCT.length], attitude: CONDUCT[(i + 1) % CONDUCT.length], interest: INTERESTS[i],
      teacher_comment: `${first} has shown ${grade} this term and takes part well in class activities. Keep encouraging ${first} to read every day.`,
      headteacher_comment: i % 2 === 0 ? 'A pleasing result. Aim even higher next term.' : 'Good effort this term. Keep working hard.',
      attendance_note: '',
    });
  });

  // Attendance for the last three school days (both classes).
  const attendance = [];
  const dates = recentWeekdays(3);
  dates.forEach((date, d) => {
    [...firstStudents, ...secondStudents].forEach((student, i) => {
      const k = (i + d * 3) % 10;
      const status = k === 7 ? 'absent' : k === 9 ? 'late' : 'present';
      const cls = i < firstStudents.length ? class1 : class2;
      attendance.push(base({ term_id: term1.id, class_id: cls.id, student_id: student.id, date, status, note: '' }));
    });
  });

  // Fee structures for the term + a spread of payments.
  const feeStructures = [class1, class2].map((cls) => base({
    year_id: year.id, term_id: term1.id, class_id: cls.id, name: 'Term 1 fees',
    items: FEE_ITEMS.map((i) => ({ ...i })), total: FEE_ITEMS.reduce((a, i) => a + i.amount, 0),
  }));

  const payments = [];
  const pushPayments = (list, amounts) => list.forEach((student, i) => {
    const amount = amounts[i];
    if (!amount) return;
    payments.push(base({
      student_id: student.id, year_id: year.id, term_id: term1.id, amount,
      method: METHODS[(i + payments.length) % METHODS.length], reference: '', note: '',
      paid_on: dates[dates.length - 1], receipt_number: `RCT-${String(payments.length + 1).padStart(6, '0')}`,
      recorded_by: accountant.id, discount: null,
    }));
  });
  pushPayments(firstStudents, PAYMENTS_FIRST);
  pushPayments(secondStudents, PAYMENTS_SECOND);

  // Message templates (the standard set) and a timetable for the first class.
  const messageTemplates = DEFAULT_MESSAGE_TEMPLATES.map((tpl) => base({
    key: tpl.key, name: tpl.name, body: tpl.body, channel: 'whatsapp', active: true,
  }));

  const timetableSlots = [
    base({ year_id: year.id, class_id: class1.id, day: 1, period: 1, subject_id: eng.id, teacher_id: teacherA.id, room: '' }),
    base({ year_id: year.id, class_id: class1.id, day: 1, period: 2, subject_id: math.id, teacher_id: teacherB.id, room: '' }),
    base({ year_id: year.id, class_id: class1.id, day: 1, period: 3, subject_id: sci.id, teacher_id: teacherA.id, room: '' }),
    base({ year_id: year.id, class_id: class1.id, day: 2, period: 1, subject_id: math.id, teacher_id: teacherB.id, room: '' }),
    base({ year_id: year.id, class_id: class1.id, day: 2, period: 2, subject_id: soc.id, teacher_id: teacherA.id, room: '' }),
    base({ year_id: year.id, class_id: class2.id, day: 1, period: 1, subject_id: math.id, teacher_id: teacherB.id, room: '' }),
    base({ year_id: year.id, class_id: class2.id, day: 1, period: 2, subject_id: eng.id, teacher_id: teacherA.id, room: '' }),
    base({ year_id: year.id, class_id: class2.id, day: 1, period: 3, subject_id: ict.id, teacher_id: teacherB.id, room: '' }),
    base({ year_id: year.id, class_id: class2.id, day: 2, period: 1, subject_id: eng.id, teacher_id: teacherA.id, room: '' }),
  ];

  // School settings (weights, grade scale, setup defaults, setup complete).
  const setting = (key, value) => ({
    ...base(), id: `${schoolId}:${key}`, key, value,
  });
  const settings = [
    setting('weights', { ...DEFAULT_SCORE_WEIGHTS }),
    setting('grade_scale', DEFAULT_GRADE_SCALE.map((b) => ({ ...b }))),
    setting('setup', {
      class_levels: LEVELS.map((l) => l.id), entry_levels: ['kg1', 'b1', 'b7'],
      periods_per_day: 8, promotion_average: 40,
    }),
    setting('setup_complete', true),
  ];

  // Write everything in one transaction — directly, without outbox entries (local-only).
  const tables = [
    db.schools, db.users, db.academicYears, db.terms, db.classes, db.subjects, db.classSubjects,
    db.teachingAssignments, db.students, db.enrollments, db.scoreEntries, db.reportComments,
    db.attendance, db.feeStructures, db.payments, db.messageTemplates, db.timetableSlots, db.settings,
  ];
  await db.transaction('rw', ...tables, async () => {
    await db.schools.put(school);
    await db.users.bulkPut([admin, head, teacherA, teacherB, accountant]);
    await db.academicYears.put(year);
    await db.terms.bulkPut(terms);
    await db.classes.bulkPut([class1, class2]);
    await db.subjects.bulkPut(subjects);
    await db.classSubjects.bulkPut(classSubjects);
    await db.teachingAssignments.bulkPut(teachingAssignments);
    await db.students.bulkPut(students);
    await db.enrollments.bulkPut(enrollments);
    await db.scoreEntries.bulkPut(scoreEntries);
    await db.reportComments.bulkPut(comments);
    await db.attendance.bulkPut(attendance);
    await db.feeStructures.bulkPut(feeStructures);
    await db.payments.bulkPut(payments);
    await db.messageTemplates.bulkPut(messageTemplates);
    await db.timetableSlots.bulkPut(timetableSlots);
    await db.settings.bulkPut(settings);
  });

  await setMeta(DEMO_META_KEY, schoolId);
  await setMeta('subscription', {
    status: 'trial', paid_until: Date.now() + 14 * 24 * 60 * 60 * 1000,
    last_checked_at: Date.now(), trial: true,
  });

  return { school, user: admin, users: [admin, head, teacherA, teacherB, accountant] };
}

/** Delete every record that belongs to the demo school on this device (other schools stay). */
export async function removeDemoSchool() {
  const schoolId = await getMeta(DEMO_META_KEY, null);
  if (!schoolId) return 0;
  let removed = 0;
  for (const table of SYNC_TABLES) {
    removed += await db.table(table).where('school_id').equals(schoolId).delete();
  }
  await setMeta(DEMO_META_KEY, null);
  await setMeta('subscription', null);
  return removed;
}

/** True when the given session belongs to the local-only demo school. */
export function isDemoSession(session) {
  return Boolean(session && session.demo === true);
}
