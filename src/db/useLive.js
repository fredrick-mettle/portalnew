// Live queries (Dexie + React) for tables, plus common school-scoped selectors.
import { useLiveQuery } from 'dexie-react-hooks';
import { db } from './db.js';
import { useApp } from '../ui/context.js';

/** Live non-deleted rows for a table, scoped to the user's school. */
export function useRows(table, filter = {}, deps = []) {
  const { user } = useApp();
  const schoolId = user?.school_id ?? null;
  return useLiveQuery(async () => {
    const all = await db.table(table).toArray();
    return all.filter((r) => {
      if (r.deleted_at) return false;
      if (schoolId && r.school_id !== null && r.school_id !== undefined && r.school_id !== schoolId) return false;
      for (const [k, v] of Object.entries(filter)) {
        if (v !== undefined && r[k] !== v) return false;
      }
      return true;
    });
  }, [table, schoolId, JSON.stringify(filter), ...deps]);
}

/** Like useRows but includes soft-deleted rows (for restore screens). */
export function useAllRows(table, filter = {}) {
  const { user } = useApp();
  const schoolId = user?.school_id ?? null;
  return useLiveQuery(async () => {
    const all = await db.table(table).toArray();
    return all.filter((r) => {
      if (schoolId && r.school_id && r.school_id !== schoolId) return false;
      for (const [k, v] of Object.entries(filter)) {
        if (v !== undefined && r[k] !== v) return false;
      }
      return true;
    });
  }, [table, schoolId, JSON.stringify(filter)]);
}

/** Ordered by a numeric field (e.g. classes by order). */
export function sortedBy(rows, key, dir = 1) {
  return [...(rows || [])].sort((a, b) => {
    const av = a?.[key]; const bv = b?.[key];
    if (typeof av === 'number' && typeof bv === 'number') return (av - bv) * dir;
    return String(av ?? '').localeCompare(String(bv ?? '')) * dir;
  });
}

export function byName(rows) {
  return sortedBy(rows, 'name');
}

export function sum(rows, key) {
  return (rows || []).reduce((a, r) => a + (Number(r?.[key]) || 0), 0);
}

/** Common selectors. */
export function currentYear(years) {
  if (!years || years.length === 0) return null;
  return years.find((y) => y.is_current) || sortedBy(years, 'name', -1)[0];
}

export function yearTerms(terms, yearId) {
  return sortedBy((terms || []).filter((t) => t.year_id === yearId), 'number');
}

export function yearClasses(classes, yearId) {
  return sortedBy((classes || []).filter((c) => c.year_id === yearId && !c.deleted_at), 'order');
}

/** Students enrolled in a class for a year (live). */
export async function loadClassStudents(classId, yearId) {
  const enrollments = (await db.enrollments.where('class_id').equals(classId).toArray())
    .filter((e) => !e.deleted_at && (!yearId || e.year_id === yearId));
  const ids = new Set(enrollments.map((e) => e.student_id));
  const students = (await db.students.toArray()).filter((s) => ids.has(s.id) && !s.deleted_at);
  return students.sort((a, b) => String(a.name).localeCompare(String(b.name)));
}

/** Live version of loadClassStudents. */
export function useClassStudents(classId, yearId) {
  return useLiveQuery(async () => {
    if (!classId) return [];
    return loadClassStudents(classId, yearId);
  }, [classId, yearId]);
}

/** Subjects offered in a class (live), ordered. */
export function useClassSubjects(classId) {
  const rows = useRows('classSubjects', { class_id: classId }, [classId]);
  const subjects = useRows('subjects');
  return useLiveQuery(async () => {
    if (!rows || !subjects) return [];
    const byId = new Map(subjects.map((s) => [s.id, s]));
    return rows
      .map((cs) => ({ ...byId.get(cs.subject_id), link_id: cs.id, subject_id: cs.subject_id, order: cs.order ?? 999 }))
      .filter((s) => s.id)
      .sort((a, b) => a.order - b.order || String(a.name).localeCompare(String(b.name)));
  }, [rows, subjects]);
}

/** Latest comments record for a student in a term. */
export function useReportComment(studentId, termId) {
  return useLiveQuery(async () => {
    if (!studentId || !termId) return null;
    const rows = (await db.reportComments.where('student_id').equals(studentId).toArray())
      .filter((r) => !r.deleted_at && r.term_id === termId);
    return rows.sort((a, b) => String(b.updated_at).localeCompare(String(a.updated_at)))[0] || null;
  }, [studentId, termId]);
}

/** Is a term locked? Reads the term's own `locked` flag (set by lockTerm/unlockTerm). */
export function useTermLock(termId) {
  return useLiveQuery(async () => {
    if (!termId) return false;
    const term = await db.terms.get(termId);
    return Boolean(term?.locked);
  }, [termId]);
}
