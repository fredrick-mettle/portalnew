// Domain write operations. Everything is saved locally first (through repo.js)
// and queued for sync. Pages call these instead of touching Dexie directly.
import { db } from './db.js';
import { create, update, softDelete, nowISO, uuid, getDeviceId, enqueue, newRecord } from './repo.js';
import { nextReceiptNumber } from '../lib/calc/fees.js';

// ---------- Students ----------

function studentFields(input) {
  return {
    name: String(input.name || '').trim().replace(/\s+/g, ' '),
    index_number: String(input.index_number || '').trim(),
    gender: input.gender || '',
    date_of_birth: input.date_of_birth || '',
    guardian_name: String(input.guardian_name || '').trim(),
    guardian_phone: String(input.guardian_phone || '').trim(),
    guardian_email: String(input.guardian_email || '').trim(),
    parent_history_opt_in: input.parent_history_opt_in === true,
    notification_consent: {
      whatsapp: input.notification_consent?.whatsapp === true,
      sms: input.notification_consent?.sms === true,
      updated_at: input.notification_consent?.updated_at || null,
    },
    address: String(input.address || '').trim(),
    photo: input.photo ?? null,
    notes: input.notes || '',
    status: input.status || 'active',
  };
}

export async function addStudent(schoolId, input, classId = null, yearId = null) {
  if (!String(input.name || '').trim()) throw new Error('Student name is required.');
  const student = await create('students', schoolId, studentFields(input));
  if (classId) {
    await create('enrollments', schoolId, { year_id: yearId, class_id: classId, student_id: student.id, status: 'active' });
  }
  return student;
}

export async function updateStudent(id, patch) {
  const clean = { ...patch };
  if (clean.name !== undefined) {
    clean.name = String(clean.name).trim().replace(/\s+/g, ' ');
    if (!clean.name) throw new Error('Student name is required.');
  }
  return update('students', id, clean);
}

export async function deleteStudent(id) {
  // Soft delete student and their enrollments.
  const enrollments = (await db.enrollments.where('student_id').equals(id).toArray()).filter((e) => !e.deleted_at);
  for (const e of enrollments) await softDelete('enrollments', e.id);
  return softDelete('students', id);
}

/** Move a student to a class in a year (replaces any existing active enrollment for that year). */
export async function enrollStudent(schoolId, studentId, classId, yearId) {
  const existing = (await db.enrollments.toArray()).filter((e) => !e.deleted_at && e.student_id === studentId && e.year_id === yearId);
  const match = existing.find((e) => e.class_id === classId);
  if (match) return match;
  for (const e of existing) await softDelete('enrollments', e.id);
  return create('enrollments', schoolId, { class_id: classId, year_id: yearId, student_id: studentId, status: 'active' });
}

export async function unenrollStudent(enrollmentId) {
  return softDelete('enrollments', enrollmentId);
}

/** Bulk import mapped students. Returns { created, skipped, errors }. */
export async function importStudents(schoolId, rows, { classId, yearId }) {
  const existing = (await db.students.toArray()).filter((s) => !s.deleted_at && s.school_id === schoolId);
  const seenNames = new Set(existing.map((s) => s.name.toLowerCase()));
  const seenIndex = new Set(existing.map((s) => (s.index_number || '').toLowerCase()).filter(Boolean));
  let created = 0; let skipped = 0;
  for (const row of rows) {
    const idx = String(row.index_number || '').toLowerCase();
    if ((idx && seenIndex.has(idx)) || seenNames.has(row.name.toLowerCase())) { skipped += 1; continue; }
    const student = await addStudent(schoolId, row, classId, yearId);
    created += 1;
    seenNames.add(row.name.toLowerCase());
    if (idx) seenIndex.add(idx);
  }
  return { created, skipped };
}

// ---------- Results ----------

/** Throws if the term is locked. Enforced here so no screen or queued autosave can write into a locked term. */
async function assertTermOpen(termId) {
  if (!termId) return;
  const term = await db.terms.get(termId);
  if (term?.locked) throw new Error(`${term.name || 'This term'} is locked. Ask an admin to unlock it before making changes.`);
}

/** Find the live score entry for a student/subject in a term, if any. */
export async function findScoreEntry({ term_id, class_id, subject_id, student_id }) {
  const rows = (await db.scoreEntries.where('term_id').equals(term_id).toArray())
    .filter((r) => !r.deleted_at && r.class_id === class_id && r.subject_id === subject_id && r.student_id === student_id);
  const live = rows.sort((a, b) => String(b.updated_at).localeCompare(String(a.updated_at)));
  return live[0] || null;
}

/** Save one score cell: creates or updates the entry. Empty values clear the score. */
export async function saveScore(schoolId, { term_id, class_id, subject_id, student_id, class_score, exam_score, class_max = 100, exam_max = 100 }) {
  await assertTermOpen(term_id);
  // Defense in depth: the entry grid validates input, but never store a score outside 0..max.
  const norm = (v, max) => {
    if (v === '' || v === null || v === undefined) return null;
    const n = Number(v);
    if (!Number.isFinite(n)) return null;
    return Math.max(0, Math.min(max, n));
  };
  const patch = { class_score: norm(class_score, class_max), exam_score: norm(exam_score, exam_max), class_max, exam_max };
  const rows = (await db.scoreEntries.where('term_id').equals(term_id).toArray())
    .filter((r) => !r.deleted_at && r.class_id === class_id && r.subject_id === subject_id && r.student_id === student_id);
  if (rows.length > 0) {
    const primary = rows.sort((a, b) => String(a.created_at).localeCompare(String(b.created_at)))[0];
    return update('scoreEntries', primary.id, patch);
  }
  if (patch.class_score === null && patch.exam_score === null) return null;
  return create('scoreEntries', schoolId, { term_id, class_id, subject_id, student_id, ...patch });
}

/** Live score entries for a class + subject in a term. */
export async function loadScoreSheet({ term_id, class_id, subject_id }) {
  const rows = await db.scoreEntries.where('term_id').equals(term_id).toArray();
  return rows.filter((r) => !r.deleted_at && r.class_id === class_id && r.subject_id === subject_id);
}

/** All live entries for a class in a term (every subject). Used for the broadsheet. */
export async function loadClassScores({ term_id, class_id }) {
  const rows = await db.scoreEntries.where('term_id').equals(term_id).toArray();
  return rows.filter((r) => !r.deleted_at && r.class_id === class_id);
}

/**
 * Save generated comments (one record per student per term, updated in place).
 * comments: { [student_id]: { teacher_comment, headteacher_comment, conduct, attitude, interest, attendance_note } }
 */
export async function saveReportComments(schoolId, termId, commentsByStudent) {
  await assertTermOpen(termId);
  const existing = (await db.reportComments.where('term_id').equals(termId).toArray()).filter((r) => !r.deleted_at);
  const out = [];
  for (const [studentId, comment] of Object.entries(commentsByStudent)) {
    const prev = existing.find((r) => r.student_id === studentId);
    if (prev) out.push(await update('reportComments', prev.id, comment));
    else out.push(await create('reportComments', schoolId, { term_id: termId, student_id: studentId, ...comment }));
  }
  return out;
}

export async function saveStudentComment(schoolId, termId, studentId, patch) {
  await assertTermOpen(termId);
  const existing = (await db.reportComments.where('term_id').equals(termId).toArray()).filter((r) => !r.deleted_at && r.student_id === studentId);
  const prev = existing[0];
  if (prev) return update('reportComments', prev.id, patch);
  return create('reportComments', schoolId, { term_id: termId, student_id: studentId, ...patch });
}

// ---------- Attendance ----------

/** Load the register for a class on a date. */
export async function loadRegister({ class_id, date }) {
  const rows = await db.attendance.where('date').equals(date).toArray();
  return rows.filter((r) => !r.deleted_at && r.class_id === class_id);
}

/** Set one student's attendance status for a date (create or update). */
export async function markAttendance(schoolId, { term_id, class_id, student_id, date, status, note = '' }) {
  const existing = (await db.attendance.where('date').equals(date).toArray())
    .filter((r) => !r.deleted_at && r.class_id === class_id && r.student_id === student_id);
  if (existing[0]) return update('attendance', existing[0].id, { status, note, term_id });
  return create('attendance', schoolId, { term_id, class_id, student_id, date, status, note });
}

/** Mark the whole class with one status (bulk, fast). */
export async function markClassAttendance(schoolId, { term_id, class_id, studentIds, date, status }) {
  const existing = (await db.attendance.where('date').equals(date).toArray()).filter((r) => !r.deleted_at && r.class_id === class_id);
  const byStudent = new Map(existing.map((r) => [r.student_id, r]));
  const ts = nowISO();
  const device_id = await getDeviceId();
  const toPut = [];
  for (const student_id of studentIds) {
    const prev = byStudent.get(student_id);
    if (prev) toPut.push({ ...prev, status, updated_at: ts, device_id, term_id });
    else toPut.push({ id: uuid(), school_id: schoolId, term_id, class_id, student_id, date, status, note: '', created_at: ts, updated_at: ts, deleted_at: null, device_id });
  }
  await db.attendance.bulkPut(toPut);
  for (const r of toPut) await enqueue('attendance', r.id, 'put');
  return toPut.length;
}

/** Live attendance records for a class in a term. */
export async function loadTermAttendance({ term_id, class_id }) {
  const rows = await db.attendance.where('term_id').equals(term_id).toArray();
  return rows.filter((r) => !r.deleted_at && r.class_id === class_id);
}

// ---------- Fees ----------

/** Create or replace the fee structure for a class in a term. */
export async function saveFeeStructure(schoolId, { year_id, term_id, class_id, name = 'Term fees', items = [] }) {
  const clean = items
    .map((i) => ({ name: String(i.name || '').trim(), amount: Math.max(0, Math.round(Number(i.amount) || 0)) }))
    .filter((i) => i.name && i.amount > 0);
  const existing = (await db.feeStructures.toArray()).filter((f) => !f.deleted_at && f.term_id === term_id && f.class_id === class_id);
  const total = clean.reduce((a, i) => a + i.amount, 0);
  if (existing[0]) return update('feeStructures', existing[0].id, { year_id, name, items: clean, total });
  return create('feeStructures', schoolId, { year_id, term_id, class_id, name, items: clean, total });
}

export async function deleteFeeStructure(id) {
  return softDelete('feeStructures', id);
}

/** Record a payment and return it with its receipt number. */
export async function recordPayment(schoolId, { student_id, year_id, term_id, amount, method = 'cash', reference = '', note = '', paid_on = '', recorded_by = null, discount = null }) {
  const pesewas = Math.round(Number(amount) || 0);
  if (pesewas <= 0) throw new Error('Enter an amount greater than zero.');
  const all = await db.payments.toArray();
  const receipt_number = nextReceiptNumber(all.map((p) => p.receipt_number), 'RCT');
  const payment = await create('payments', schoolId, {
    student_id, year_id, term_id, amount: pesewas, method, reference: String(reference || ''), note: String(note || ''),
    paid_on: paid_on || nowISO().slice(0, 10), receipt_number, recorded_by,
    discount: discount === null || discount === undefined || discount === '' ? null : Math.max(0, Math.round(Number(discount) || 0)),
  });
  return payment;
}

export async function deletePayment(id) {
  return softDelete('payments', id);
}

// ---------- Messages ----------

export async function saveTemplate(schoolId, { id, key, name, body, channel = 'whatsapp' }) {
  if (id) return update('messageTemplates', id, { name, body, channel });
  return create('messageTemplates', schoolId, { key: key || `custom_${Date.now()}`, name, body, channel, active: true });
}

export async function deleteTemplate(id) {
  return softDelete('messageTemplates', id);
}

export async function logMessage(schoolId, { student_id, template_key, channel, phone, message, status = 'opened' }) {
  return create('messageLogs', schoolId, { student_id, template_key, channel, phone, message, status, sent_at: nowISO() });
}

async function logMessagesBulk(schoolId, entries) {
  const ts = nowISO();
  const device_id = await getDeviceId();
  const records = entries.map((e) => ({
    id: uuid(), school_id: schoolId, created_at: ts, updated_at: ts, deleted_at: null, device_id,
    student_id: e.student_id, template_key: e.template_key, channel: e.channel, phone: e.phone || '',
    message: e.message || '', status: e.status || 'queued', sent_at: ts,
  }));
  await db.messageLogs.bulkPut(records);
  for (const r of records) await enqueue('messageLogs', r.id, 'put');
  return records;
}

export async function queueMessages(schoolId, entries) {
  return logMessagesBulk(schoolId, entries.map((e) => ({ ...e, status: 'queued' })));
}

export async function markMessageSent(id) {
  return update('messageLogs', id, { status: 'sent', sent_at: nowISO() });
}

export async function clearSentMessages(ids) {
  for (const id of ids) await softDelete('messageLogs', id);
}

// ---------- Timetable ----------

export async function saveTimetableSlot(schoolId, { id, year_id, class_id, day, period, subject_id, teacher_id = null, room = '' }) {
  const fields = { year_id, class_id, day: Number(day), period: Number(period), subject_id, teacher_id: teacher_id || null, room };
  if (id) return update('timetableSlots', id, fields);
  return create('timetableSlots', schoolId, fields);
}

export async function deleteTimetableSlot(id) {
  return softDelete('timetableSlots', id);
}

// ---------- Misc ----------

/** Create a brand-new school locally (offline-first registration). */
export async function createSchoolLocally({ schoolName, adminName, username, password }) {
  const { hashPassword } = await import('../../shared/password.js');
  const pw = await hashPassword(password);
  const ts = nowISO();
  const device_id = await getDeviceId();
  const schoolId = uuid();
  const userId = uuid();
  const school = {
    id: schoolId, school_id: schoolId, name: schoolName, phone: '', email: '', address: '', logo: null,
    motto: '', headteacher_name: adminName || '', created_at: ts, updated_at: ts, deleted_at: null, device_id,
  };
  const user = {
    id: userId, school_id: schoolId, name: adminName || 'School Admin', username: String(username).toLowerCase(),
    role: 'school_admin', phone: '', active: true, password_hash: pw.hash, password_salt: pw.salt, password_iterations: pw.iterations,
    created_at: ts, updated_at: ts, deleted_at: null, device_id,
  };
  await db.schools.put(school);
  await db.users.put(user);
  await enqueue('schools', school.id, 'put');
  await enqueue('users', user.id, 'put');
  return { school, user };
}
