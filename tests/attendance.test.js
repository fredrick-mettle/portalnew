import { describe, it, expect } from 'vitest';
import { attendanceTotals, buildRegister, todayISO, formatDate } from '../src/lib/calc/attendance.js';

describe('attendanceTotals', () => {
  it('counts each status and computes the present rate', () => {
    const totals = attendanceTotals([
      { student_id: 'a', date: '2026-01-05', status: 'present' },
      { student_id: 'b', date: '2026-01-05', status: 'absent' },
      { student_id: 'c', date: '2026-01-05', status: 'late' },
      { student_id: 'a', date: '2026-01-06', status: 'present' },
      { student_id: 'b', date: '2026-01-06', status: 'excused' },
    ]);
    expect(totals).toEqual({ present: 2, absent: 1, late: 1, excused: 1, total: 5, presentRate: 60, days: 2 });
  });

  it('counts late arrivals as present for the rate', () => {
    const totals = attendanceTotals([
      { student_id: 'a', date: '2026-01-05', status: 'late' },
      { student_id: 'a', date: '2026-01-06', status: 'present' },
    ]);
    expect(totals.presentRate).toBe(100);
  });

  it('ignores deleted records and unknown statuses', () => {
    const totals = attendanceTotals([
      { student_id: 'a', date: '2026-01-05', status: 'present' },
      { student_id: 'a', date: '2026-01-05', status: 'absent', deleted_at: '2026-01-06' },
      { student_id: 'b', date: '2026-01-05', status: 'something' },
    ]);
    expect(totals.total).toBe(1);
    expect(totals.presentRate).toBe(100);
  });

  it('returns zeros for no records', () => {
    expect(attendanceTotals([])).toEqual({ present: 0, absent: 0, late: 0, excused: 0, total: 0, presentRate: 0, days: 0 });
    expect(attendanceTotals(null).total).toBe(0);
  });

  it('rounds the rate to one decimal place', () => {
    const totals = attendanceTotals([
      { student_id: 'a', date: '2026-01-05', status: 'present' },
      { student_id: 'a', date: '2026-01-06', status: 'present' },
      { student_id: 'a', date: '2026-01-07', status: 'absent' },
    ]);
    expect(totals.presentRate).toBe(66.7);
  });
});

describe('buildRegister', () => {
  const students = [{ id: 'a', name: 'Ama' }, { id: 'b', name: 'Kofi' }, { id: 'c', name: 'Yaw' }];
  const records = [
    { student_id: 'a', date: '2026-01-05', status: 'present' },
    { student_id: 'b', date: '2026-01-05', status: 'absent', deleted_at: '2026-01-06' },
    { student_id: 'c', date: '2026-01-06', status: 'present' },
  ];
  it('matches records for the chosen date only', () => {
    const register = buildRegister({ students, records, date: '2026-01-05' });
    expect(register.map((r) => r.student.id)).toEqual(['a', 'b', 'c']);
    expect(register[0].status).toBe('present');
    expect(register[1].status).toBe(''); // deleted record is ignored
    expect(register[2].status).toBe('');
  });
  it('marks a student present when their record is in the list', () => {
    const register = buildRegister({ students, records, date: '2026-01-06' });
    expect(register[2].status).toBe('present');
    expect(register[0].status).toBe('');
  });
});

describe('date helpers', () => {
  it('formats today as YYYY-MM-DD in local time', () => {
    expect(todayISO(new Date(2026, 0, 5))).toBe('2026-01-05');
    expect(todayISO(new Date(2026, 11, 31))).toBe('2026-12-31');
  });
  it('formats dates for display', () => {
    expect(formatDate('2026-01-05')).toBe('5 Jan 2026');
    expect(formatDate('')).toBe('');
    expect(formatDate('garbage')).toBe('garbage');
  });
});
