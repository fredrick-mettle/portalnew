// Shared constants used by both the browser app and the Node server.

export const ROLES = ['super_admin', 'school_admin', 'headteacher', 'class_teacher', 'subject_teacher', 'accountant'];

export const ROLE_LABELS = {
  super_admin: 'Super Admin',
  school_admin: 'School Admin',
  headteacher: 'Headteacher',
  class_teacher: 'Class Teacher',
  subject_teacher: 'Subject Teacher',
  accountant: 'Accountant',
};

// Tables that sync between devices and the server.
// `scope: 'school'` records belong to one school, `scope: 'global'` to none.
export const SYNC_TABLES = [
  'schools',
  'users',
  'academicYears',
  'terms',
  'classes',
  'subjects',
  'classSubjects',
  'teachingAssignments',
  'students',
  'enrollments',
  'scoreEntries',
  'reportComments',
  'attendance',
  'feeStructures',
  'payments',
  'messageTemplates',
  'messageLogs',
  'timetableSlots',
  'settings',
];

// Local-only tables (never sent to the server).
export const LOCAL_TABLES = ['outbox', 'conflicts', 'meta'];

// Default score weights and grading scale (Ghana basic school style).
export const DEFAULT_SCORE_WEIGHTS = { class: 50, exam: 50 };

export const DEFAULT_GRADE_SCALE = [
  { id: 'g1', min: 80, max: 100, grade: '1', remark: 'Excellent' },
  { id: 'g2', min: 70, max: 79.99, grade: '2', remark: 'Very Good' },
  { id: 'g3', min: 60, max: 69.99, grade: '3', remark: 'Good' },
  { id: 'g4', min: 50, max: 59.99, grade: '4', remark: 'Credit' },
  { id: 'g5', min: 40, max: 49.99, grade: '5', remark: 'Pass' },
  { id: 'g6', min: 0, max: 39.99, grade: '9', remark: 'Fail' },
];

export const CONDUCT_RATINGS = ['Excellent', 'Very Good', 'Good', 'Satisfactory', 'Needs Improvement'];

export const DAYS = [
  { id: 1, key: 'mon', label: 'Monday' },
  { id: 2, key: 'tue', label: 'Tuesday' },
  { id: 3, key: 'wed', label: 'Wednesday' },
  { id: 4, key: 'thu', label: 'Thursday' },
  { id: 5, key: 'fri', label: 'Friday' },
];

// Ghana basic school levels, KG1 to JHS3.
export const LEVELS = [
  { id: 'kg1', name: 'KG 1', stage: 'kg', order: 1 },
  { id: 'kg2', name: 'KG 2', stage: 'kg', order: 2 },
  { id: 'b1', name: 'Basic 1', stage: 'primary', order: 3 },
  { id: 'b2', name: 'Basic 2', stage: 'primary', order: 4 },
  { id: 'b3', name: 'Basic 3', stage: 'primary', order: 5 },
  { id: 'b4', name: 'Basic 4', stage: 'primary', order: 6 },
  { id: 'b5', name: 'Basic 5', stage: 'primary', order: 7 },
  { id: 'b6', name: 'Basic 6', stage: 'primary', order: 8 },
  { id: 'b7', name: 'JHS 1', stage: 'jhs', order: 9 },
  { id: 'b8', name: 'JHS 2', stage: 'jhs', order: 10 },
  { id: 'b9', name: 'JHS 3', stage: 'jhs', order: 11 },
];

export const DEFAULT_SUBJECTS = [
  { name: 'English Language', shortName: 'ENG', isCore: true },
  { name: 'Mathematics', shortName: 'MATH', isCore: true },
  { name: 'Integrated Science', shortName: 'SCI', isCore: true },
  { name: 'Social Studies', shortName: 'SOC', isCore: true },
  { name: 'Religious & Moral Education', shortName: 'RME', isCore: true },
  { name: 'Ghanaian Language', shortName: 'GHL', isCore: true },
  { name: 'Computing (ICT)', shortName: 'ICT', isCore: true },
  { name: 'Creative Arts & Design', shortName: 'CAD', isCore: true },
  { name: 'Our World Our People', shortName: 'OWOP', isCore: true },
  { name: 'Career Technology', shortName: 'CTECH', isCore: false },
];

export const TERM_NUMBERS = [1, 2, 3];

// Subscription: monthly fee in pesewas (GHS 100.00), offline grace period in days.
export const SUBSCRIPTION_FEE_PESEWAS = 10000;
export const OFFLINE_GRACE_DAYS = 14;
// How long a cached "active" subscription keeps the app unlocked while offline.
export const SUBSCRIPTION_CACHE_DAYS = 30;
export const PAYMENT_METHODS = ['momo_mtn', 'momo_telecel', 'momo_airteltigo', 'cash', 'bank'];
export const PAYMENT_METHOD_LABELS = {
  momo_mtn: 'MTN MoMo',
  momo_telecel: 'Telecel Cash',
  momo_airteltigo: 'AT Money',
  cash: 'Cash',
  bank: 'Bank',
};
