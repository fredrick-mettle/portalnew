// Pure attendance calculations: daily register statuses and term totals.
export const ATTENDANCE_STATUSES = ['present', 'absent', 'late', 'excused'];

/**
 * records: [{ student_id, date: 'YYYY-MM-DD', status }]
 * Returns { present, absent, late, excused, total, presentRate, days }
 * presentRate = (present + late) / total, as a percentage rounded to 1 decimal.
 * days = number of distinct dates that have at least one live record.
 */
export function attendanceTotals(records) {
  const totals = { present: 0, absent: 0, late: 0, excused: 0, total: 0, presentRate: 0, days: 0 };
  const dates = new Set();
  for (const r of records || []) {
    if (!r || r.deleted_at) continue;
    if (!ATTENDANCE_STATUSES.includes(r.status)) continue;
    totals[r.status] += 1;
    totals.total += 1;
    if (r.date) dates.add(r.date);
  }
  totals.presentRate = totals.total ? Math.round(((totals.present + totals.late) / totals.total) * 1000) / 10 : 0;
  totals.days = dates.size;
  return totals;
}

/** Build the register for one class and date from existing records. */
export function buildRegister({ students, records, date }) {
  const byStudent = new Map();
  for (const r of records || []) {
    if (r && !r.deleted_at && r.date === date) byStudent.set(r.student_id, r);
  }
  return (students || []).map((s) => ({ student: s, record: byStudent.get(s.id) || null, status: byStudent.get(s.id)?.status || '' }));
}

/** Today's date as YYYY-MM-DD in local time. */
export function todayISO(date = new Date()) {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

/** Format a YYYY-MM-DD date for display. */
export function formatDate(iso, locale = 'en-GB') {
  if (!iso) return '';
  const [y, m, d] = String(iso).split('-').map(Number);
  if (!y || !m || !d) return String(iso);
  try {
    return new Date(y, m - 1, d).toLocaleDateString(locale, { day: 'numeric', month: 'short', year: 'numeric' });
  } catch {
    return String(iso);
  }
}
