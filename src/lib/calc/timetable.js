// Pure timetable clash detection.
// slot: { id, class_id, day, period, subject_id, teacher_id }
// A clash is when two live slots share the same day + period AND
// same class, OR same teacher (when a teacher is set).

export function slotsClash(a, b) {
  if (!a || !b || a.id === b.id) return null;
  if (Number(a.day) !== Number(b.day) || Number(a.period) !== Number(b.period)) return null;
  if (a.class_id && a.class_id === b.class_id) return { type: 'class', message: 'This class already has a lesson in that period.' };
  if (a.teacher_id && b.teacher_id && a.teacher_id === b.teacher_id) return { type: 'teacher', message: 'This teacher is already teaching another class in that period.' };
  return null;
}

/** Find the first clash for a candidate slot against existing slots. Returns null or { type, message, slot }. */
export function findClash(candidate, existing = []) {
  for (const slot of existing) {
    if (!slot || slot.deleted_at) continue;
    if (candidate.id && slot.id === candidate.id) continue;
    const clash = slotsClash(candidate, slot);
    if (clash) return { ...clash, slot };
  }
  return null;
}

/** All clashes in a set of slots: [{ a, b, type, message }]. */
export function allClashes(slots = []) {
  const live = (slots || []).filter((s) => s && !s.deleted_at);
  const clashes = [];
  for (let i = 0; i < live.length; i++) {
    for (let j = i + 1; j < live.length; j++) {
      const clash = slotsClash(live[i], live[j]);
      if (clash) clashes.push({ a: live[i], b: live[j], ...clash });
    }
  }
  return clashes;
}

/** Group slots into grid[day][period] = slot[] */
export function buildGrid(slots = [], { days = [1, 2, 3, 4, 5], periods = 8 } = {}) {
  const grid = {};
  for (const d of days) {
    grid[d] = {};
    for (let p = 1; p <= periods; p++) grid[d][p] = [];
  }
  for (const s of slots || []) {
    if (!s || s.deleted_at) continue;
    const day = Number(s.day);
    const period = Number(s.period);
    if (!grid[day]) grid[day] = {};
    if (!grid[day][period]) grid[day][period] = [];
    grid[day][period].push(s);
  }
  return grid;
}
