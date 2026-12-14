// Which tables and records each role can sync. Shared by the browser and the server.
import { ROLES } from '../../shared/constants.js';

const SCHOOL_TABLES = [
  'schools', 'academicYears', 'terms', 'classes', 'subjects', 'classSubjects',
  'teachingAssignments', 'students', 'enrollments', 'scoreEntries', 'reportComments',
  'attendance', 'feeStructures', 'payments', 'messageTemplates', 'messageLogs',
  'timetableSlots', 'settings',
];

const TABLES_BY_ROLE = {
  super_admin: ['schools', 'users', 'subscriptions', 'platformPayments'],
  school_admin: ['users', ...SCHOOL_TABLES],
  headteacher: SCHOOL_TABLES,
  accountant: ['schools', 'academicYears', 'terms', 'classes', 'students', 'enrollments', 'feeStructures', 'payments', 'messageTemplates', 'messageLogs', 'settings'],
  class_teacher: ['schools', 'users', 'academicYears', 'terms', 'classes', 'subjects', 'classSubjects', 'teachingAssignments', 'students', 'enrollments', 'scoreEntries', 'reportComments', 'attendance', 'timetableSlots', 'settings', 'messageTemplates', 'messageLogs'],
  subject_teacher: ['schools', 'users', 'academicYears', 'terms', 'classes', 'subjects', 'classSubjects', 'teachingAssignments', 'students', 'enrollments', 'scoreEntries', 'timetableSlots', 'settings'],
};

export function isValidRole(role) {
  return ROLES.includes(role);
}

/** A user can sync when they belong to a school, or is the super admin. */
export function canSync(user) {
  if (!user || !isValidRole(user.role)) return false;
  if (user.role === 'super_admin') return true;
  return Boolean(user.school_id);
}

export function tablesForUser(user) {
  if (!user || !isValidRole(user.role)) return [];
  return [...(TABLES_BY_ROLE[user.role] || [])];
}

/** Keep only records belonging to the user's school (super admin sees everything). */
export function scopeRecords(records, user) {
  if (!user) return [];
  if (user.role === 'super_admin' && !user.school_id) return records || [];
  return (records || []).filter((r) => r && (r.school_id === user.school_id || r.school_id === null || r.school_id === undefined));
}

export function isTeacher(role) {
  return role === 'class_teacher' || role === 'subject_teacher';
}

export function isAdminLike(role) {
  return role === 'super_admin' || role === 'school_admin' || role === 'headteacher';
}
