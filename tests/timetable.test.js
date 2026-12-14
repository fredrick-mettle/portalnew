import { describe, it, expect } from 'vitest';
import { slotsClash, findClash, allClashes, buildGrid } from '../src/lib/calc/timetable.js';

const slot = (over = {}) => ({ id: 's1', class_id: 'c1', day: 1, period: 1, subject_id: 'sub1', teacher_id: 't1', ...over });

describe('slotsClash', () => {
  it('flags two lessons in the same class, day and period', () => {
    const clash = slotsClash(slot(), slot({ id: 's2', teacher_id: 't2' }));
    expect(clash.type).toBe('class');
  });

  it('flags a teacher double-booked in another class at the same time', () => {
    const clash = slotsClash(slot(), slot({ id: 's2', class_id: 'c2' }));
    expect(clash.type).toBe('teacher');
  });

  it('does not flag different days or periods', () => {
    expect(slotsClash(slot(), slot({ id: 's2', day: 2 }))).toBeNull();
    expect(slotsClash(slot(), slot({ id: 's2', period: 2 }))).toBeNull();
  });

  it('does not flag different classes with different teachers', () => {
    expect(slotsClash(slot(), slot({ id: 's2', class_id: 'c2', teacher_id: 't2' }))).toBeNull();
  });

  it('does not flag a slot against itself', () => {
    expect(slotsClash(slot(), slot())).toBeNull();
  });

  it('ignores the teacher check when no teacher is assigned', () => {
    expect(slotsClash(slot({ teacher_id: '' }), slot({ id: 's2', class_id: 'c2', teacher_id: '' }))).toBeNull();
    expect(slotsClash(slot({ teacher_id: null }), slot({ id: 's2', class_id: 'c2', teacher_id: null }))).toBeNull();
  });

  it('compares day and period as numbers (strings still clash)', () => {
    const clash = slotsClash(slot({ day: '1', period: '1' }), slot({ id: 's2', day: 1, period: 1, teacher_id: 't2' }));
    expect(clash.type).toBe('class');
  });
});

describe('findClash', () => {
  const existing = [
    slot({ id: 'a', class_id: 'c1', day: 1, period: 2, teacher_id: 't1' }),
    slot({ id: 'b', class_id: 'c2', day: 1, period: 2, teacher_id: 't2' }),
  ];

  it('finds a class clash', () => {
    const clash = findClash(slot({ day: 1, period: 2, class_id: 'c1', teacher_id: 't9' }), existing);
    expect(clash.type).toBe('class');
    expect(clash.slot.id).toBe('a');
  });

  it('finds a teacher clash in another class', () => {
    const clash = findClash(slot({ day: 1, period: 2, class_id: 'c5', teacher_id: 't2' }), existing);
    expect(clash.type).toBe('teacher');
    expect(clash.slot.id).toBe('b');
  });

  it('returns null when there is no clash', () => {
    expect(findClash(slot({ day: 3, period: 2, class_id: 'c5', teacher_id: 't5' }), existing)).toBeNull();
  });

  it('ignores deleted slots', () => {
    const withDeleted = [{ ...existing[0], deleted_at: '2026-01-01' }];
    expect(findClash(slot({ day: 1, period: 2, class_id: 'c1' }), withDeleted)).toBeNull();
  });

  it('does not clash with itself when editing an existing slot', () => {
    expect(findClash(slot({ id: 'a', class_id: 'c1', day: 1, period: 2, teacher_id: 't1' }), [existing[0]])).toBeNull();
  });
});

describe('allClashes', () => {
  it('lists every clash in a timetable', () => {
    const slots = [
      slot({ id: 'a', class_id: 'c1', teacher_id: 't1', day: 1, period: 1 }),
      slot({ id: 'b', class_id: 'c2', teacher_id: 't1', day: 1, period: 1 }), // teacher clash with a
      slot({ id: 'c', class_id: 'c1', teacher_id: 't5', day: 1, period: 1 }), // class clash with a
      slot({ id: 'd', class_id: 'c3', teacher_id: 't3', day: 2, period: 1 }), // fine
    ];
    const clashes = allClashes(slots);
    expect(clashes).toHaveLength(2);
    expect(clashes.map((c) => c.type).sort()).toEqual(['class', 'teacher']);
  });
  it('returns nothing for a clean timetable', () => {
    expect(allClashes([slot({ id: 'a', day: 1, period: 1, teacher_id: 't1' }), slot({ id: 'b', day: 1, period: 2, teacher_id: 't1' })])).toEqual([]);
  });
});

describe('buildGrid', () => {
  it('groups slots into days and periods', () => {
    const grid = buildGrid([
      slot({ id: 'a', day: 1, period: 1 }),
      slot({ id: 'b', day: 1, period: 2 }),
      slot({ id: 'c', day: 3, period: 1 }),
      slot({ id: 'd', day: 1, period: 1, deleted_at: 'x' }),
    ], { days: [1, 2, 3], periods: 2 });
    expect(grid[1][1].map((s) => s.id)).toEqual(['a']);
    expect(grid[1][2].map((s) => s.id)).toEqual(['b']);
    expect(grid[2][1]).toEqual([]);
    expect(grid[3][1].map((s) => s.id)).toEqual(['c']);
  });
});
