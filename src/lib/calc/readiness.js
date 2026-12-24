// "Are this term's results ready?" — decides when to nudge the school admin to tell
// parents the results are out. Pure functions over already-loaded rows.

/**
 * How much of a term's score grid has been entered, across the whole school year.
 * expected = sum over classes of (active students x subjects offered); actual = saved entries.
 * ready at 80% so a couple of missing cells do not block the nudge.
 */
export function termResultsCoverage({ classes = [], enrollments = [], classSubjects = [], scoreEntries = [] }) {
  let expected = 0;
  for (const cls of classes) {
    const students = new Set(enrollments.filter((e) => e.class_id === cls.id && e.status !== 'left').map((e) => e.student_id));
    const subjects = new Set(classSubjects.filter((cs) => cs.class_id === cls.id).map((cs) => cs.subject_id));
    expected += students.size * Math.max(1, subjects.size);
  }
  const actual = scoreEntries.length;
  const pct = expected > 0 ? Math.min(1, actual / expected) : 0;
  return { expected, actual, pct, ready: expected > 0 && actual > 0 && pct >= 0.8 };
}

/** Pick the latest term whose results look ready, with its coverage. terms: [{id, number, name}]. */
export function readyTerm({ terms, coverageByTerm }) {
  const ready = (terms || [])
    .filter((t) => coverageByTerm[t.id]?.ready)
    .sort((a, b) => (b.number ?? 0) - (a.number ?? 0));
  return ready[0] ? { term: ready[0], coverage: coverageByTerm[ready[0].id] } : null;
}
