// Server-side record visibility rules. Mirrors the client's role rules so a teacher's
// device only receives their own classes and subjects.
import { listRecords, deleteRecord } from './db.js';
import { tablesForUser } from '../src/sync/scope.js';

const ADMIN_LIKE = ['super_admin', 'school_admin', 'headteacher'];

/** Work out a teacher's scope from the records already on the server. */
export function buildScope(user) {
  const scope = {
    role: user.role,
    schoolId: user.school_id,
    classIds: new Set(),
    pairs: new Set(), // "classId|subjectId"
    studentIds: new Set(),
    unrestricted: false,
  };
  if (!user || !user.role) return scope;
  if (user.role === 'super_admin') { scope.unrestricted = true; return scope; }
  if (!user.school_id) return scope;
  if (ADMIN_LIKE.includes(user.role) || user.role === 'accountant') {
    scope.unrestricted = true;
    // Accountant only gets the tables listed in tablesForUser; no class filtering.
    if (ADMIN_LIKE.includes(user.role)) return scope;
  }
  const classes = listRecords('classes', { schoolId: user.school_id }).filter((c) => !c.deleted_at);
  const assignments = listRecords('teachingAssignments', { schoolId: user.school_id }).filter((a) => !a.deleted_at && a.teacher_id === user.id);
  const classSubjects = listRecords('classSubjects', { schoolId: user.school_id }).filter((cs) => !cs.deleted_at);
  const classTeachers = classes.filter((c) => c.class_teacher_id === user.id);

  if (user.role === 'class_teacher' || user.role === 'headteacher') {
    for (const c of classTeachers) {
      scope.classIds.add(c.id);
      for (const cs of classSubjects) {
        if (cs.class_id === c.id) scope.pairs.add(`${c.id}|${cs.subject_id}`);
      }
    }
  }
  if (user.role === 'subject_teacher') {
    for (const a of assignments) {
      scope.pairs.add(`${a.class_id}|${a.subject_id}`);
      scope.classIds.add(a.class_id);
    }
  }
  if (scope.classIds.size > 0) {
    const enrollments = listRecords('enrollments', { schoolId: user.school_id });
    for (const e of enrollments) {
      if (!e.deleted_at && scope.classIds.has(e.class_id)) scope.studentIds.add(e.student_id);
    }
  }
  return scope;
}

/** Can this user push this record? */
export function canPushRecord(user, scope, tbl, record) {
  if (!user || !record || typeof record !== 'object') return false;
  if (!tablesForUser(user).includes(tbl)) return false;
  if (user.role === 'super_admin') return true;
  if (!user.school_id) return false;
  const sameSchool = record.school_id === user.school_id;
  const ownUser = tbl === 'users' && record.id === user.id;
  if (!sameSchool && !ownUser) return false;
  if (ownUser && record.role === 'super_admin') return false;
  if (tbl === 'users' && record.role === 'super_admin') return false;
  if (scope.unrestricted) return true;

  // Teachers: limited writes
  if (tbl === 'scoreEntries') return scope.pairs.has(`${record.class_id}|${record.subject_id}`);
  if (tbl === 'attendance') return user.role === 'class_teacher' && scope.classIds.has(record.class_id);
  if (tbl === 'reportComments') return user.role === 'class_teacher' && scope.studentIds.has(record.student_id);
  if (ownUser) return true; // own profile changes (e.g. password)
  return false;
}

/** Can this user see (pull) this record? */
export function canSeeRecord(user, scope, tbl, record) {
  if (!user || !record) return false;
  if (user.role === 'super_admin') return true;
  if (!user.school_id || record.school_id !== user.school_id) return false;
  if (tbl === 'users') {
    // School members can see each other's names (needed for teacher lists, timetables).
    // Password hashes are redacted below, except for the user themselves and school admins.
    return record.role !== 'super_admin';
  }
  if (tbl === 'schools') return record.id === user.school_id;
  if (scope.unrestricted) return true;

  switch (tbl) {
    case 'academicYears': case 'terms': case 'subjects': case 'settings': case 'messageTemplates': case 'messageLogs':
      return true;
    case 'classes': return scope.classIds.has(record.id);
    case 'classSubjects': return scope.classIds.has(record.class_id);
    case 'teachingAssignments': return scope.classIds.has(record.class_id) || record.teacher_id === user.id;
    case 'students': return scope.studentIds.has(record.id);
    case 'enrollments': return scope.classIds.has(record.class_id);
    case 'scoreEntries': return scope.pairs.has(`${record.class_id}|${record.subject_id}`);
    case 'reportComments': return scope.studentIds.has(record.student_id);
    case 'attendance': return scope.classIds.has(record.class_id);
    case 'timetableSlots': return scope.classIds.has(record.class_id) || record.teacher_id === user.id;
    default: return false;
  }
}

/** Fields never sent to non-admin users. Password hashes are needed for offline login,
 *  so a user always receives their own, and a school admin receives those of their staff. */
export function redactForUser(user, tbl, record) {
  if (tbl === 'users' && record && user.role !== 'school_admin' && record.id !== user.id) {
    const { password_hash, password_salt, password_iterations, ...safe } = record;
    return safe;
  }
  return record;
}

export { deleteRecord };
