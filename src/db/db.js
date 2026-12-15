// Dexie (IndexedDB) setup. Every sync table has the same base fields:
// id (UUID made on the device), created_at, updated_at, deleted_at, device_id, school_id.
import Dexie from 'dexie';
import { SYNC_TABLES } from '../../shared/constants.js';

// The database name is a stable on-device identifier, not the product name: renaming it
// would orphan every installed device's local data on update. Do not change it.
export const db = new Dexie('schoolportal');

const syncStores = {};
for (const table of SYNC_TABLES) {
  syncStores[table] = 'id, school_id, updated_at, deleted_at';
}
// Extra indexes for the tables we query often.
Object.assign(syncStores, {
  users: 'id, school_id, username, role, updated_at, deleted_at',
  academicYears: 'id, school_id, is_current, updated_at, deleted_at',
  terms: 'id, school_id, year_id, number, updated_at, deleted_at',
  classes: 'id, school_id, year_id, order, updated_at, deleted_at',
  subjects: 'id, school_id, updated_at, deleted_at',
  classSubjects: 'id, school_id, class_id, subject_id, updated_at, deleted_at',
  teachingAssignments: 'id, school_id, year_id, teacher_id, class_id, subject_id, updated_at, deleted_at',
  students: 'id, school_id, name, status, updated_at, deleted_at',
  enrollments: 'id, school_id, year_id, class_id, student_id, updated_at, deleted_at',
  scoreEntries: 'id, school_id, term_id, class_id, subject_id, student_id, updated_at, deleted_at',
  reportComments: 'id, school_id, term_id, student_id, updated_at, deleted_at',
  attendance: 'id, school_id, term_id, class_id, student_id, date, updated_at, deleted_at',
  feeStructures: 'id, school_id, year_id, term_id, class_id, updated_at, deleted_at',
  payments: 'id, school_id, year_id, term_id, student_id, updated_at, deleted_at',
  messageTemplates: 'id, school_id, key, updated_at, deleted_at',
  messageLogs: 'id, school_id, student_id, template_key, updated_at, deleted_at',
  timetableSlots: 'id, school_id, year_id, class_id, teacher_id, day, period, updated_at, deleted_at',
  settings: 'id, school_id, key, updated_at, deleted_at',
});

db.version(1).stores({
  ...syncStores,
  // Local-only tables, never synced:
  outbox: '++seq, table, record_id, created_at',
  conflicts: '++id, table, record_id, created_at',
  meta: 'key',
});

export default db;
