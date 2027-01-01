// Guardian-only portal sessions. These credentials/sessions are server metadata, never
// synced student records or school backups. A session still requires the student's current
// parent-history opt-in and registered guardian phone on every request.
import crypto from 'node:crypto';
import { getRecord, getMeta, setMeta, listRecords } from './db.js';
import { normalizePhone } from '../src/lib/calc/csv.js';
import { parentHistoryConsent } from './notifications.js';

const SESSION_MS = 12 * 60 * 60 * 1000;
export const PARENT_NO_MATCH = 'Parent history could not be verified. Check the guardian phone and try again, or contact the school.';
const live = (row) => row && !row.deleted_at;

function hashToken(token) {
  return crypto.createHash('sha256').update(String(token || '')).digest('hex');
}
function keyFor(token) { return `parent_session:${hashToken(token)}`; }
function samePhone(a, b) {
  const left = normalizePhone(a);
  const right = normalizePhone(b);
  return Boolean(left && right && left === right);
}

export async function findParentStudent({ schoolId, indexNumber, dateOfBirth, guardianPhone }) {
  if (!schoolId || !indexNumber || !dateOfBirth || !guardianPhone) return null;
  const [students, school] = await Promise.all([
    // Index numbers are only unique within a school; never search across schools.
    listRecords('students', { schoolId }),
    getRecord('schools', schoolId),
  ]);
  if (!live(school)) return null;
  const student = students.find((row) => live(row) && row.school_id === schoolId
    && String(row.index_number || '').trim().toLowerCase() === String(indexNumber || '').trim().toLowerCase()
    && String(row.date_of_birth || '').slice(0, 10) === String(dateOfBirth || '').slice(0, 10));
  if (!student || !parentHistoryConsent(student) || !samePhone(student.guardian_phone, guardianPhone)) return null;
  return { student, school };
}

export async function createParentSession(student) {
  const token = crypto.randomBytes(32).toString('base64url');
  const expiresAt = new Date(Date.now() + SESSION_MS).toISOString();
  await setMeta(keyFor(token), {
    student_id: student.id,
    school_id: student.school_id,
    guardian_phone: normalizePhone(student.guardian_phone),
    expires_at: expiresAt,
    created_at: new Date().toISOString(),
  });
  return { token, expires_at: expiresAt };
}

export async function getParentSession(token) {
  if (!token) return null;
  const key = keyFor(token);
  const session = await getMeta(key, null);
  if (!session?.expires_at || Date.parse(session.expires_at) <= Date.now()) {
    if (session) await setMeta(key, null);
    return null;
  }
  const [student, school] = await Promise.all([
    getRecord('students', session.student_id),
    getRecord('schools', session.school_id),
  ]);
  if (!live(student) || !live(school) || student.school_id !== session.school_id
    || !parentHistoryConsent(student) || !samePhone(student.guardian_phone, session.guardian_phone)) {
    await setMeta(key, null);
    return null;
  }
  return { session, student, school };
}

export async function destroyParentSession(token) {
  if (token) await setMeta(keyFor(token), null);
}

function bearerToken(req) {
  const match = String(req.headers.authorization || '').match(/^Bearer\s+(.+)$/i);
  return match ? match[1].trim() : '';
}

/**
 * Resolve a parent request from either a bearer portal session or the original verified
 * checker fields. Supplying an invalid bearer token never falls back to body credentials.
 */
export async function resolveParentIdentity(req, body = {}, { tokenRequired = false } = {}) {
  const token = bearerToken(req);
  if (token) {
    const identity = await getParentSession(token);
    if (!identity) return { error: 'Your parent session has expired or is no longer valid. Sign in again.', status: 401 };
    return identity;
  }
  if (tokenRequired) return { error: 'Sign in to the parent portal first.', status: 401 };
  const identity = await findParentStudent({
    schoolId: String(body?.school_id || '').trim(),
    indexNumber: String(body?.index_number || '').trim(),
    dateOfBirth: String(body?.date_of_birth || '').trim(),
    guardianPhone: String(body?.guardian_phone || '').trim(),
  });
  if (!identity) return { error: PARENT_NO_MATCH, status: 404 };
  return identity;
}

export { samePhone };
