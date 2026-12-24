// Pure helpers for the one-click academic-year rollover ("Start 2027/2028"):
// suggested next-year name, default promotion destination per class, and the
// plan summary shown before anything is written. No database access here.
import { LEVELS } from '../../../shared/constants.js';

/** "2026/2027" -> "2027/2028". Also accepts "2026" -> "2027". Returns '' when it cannot tell. */
export function nextYearName(name) {
  const text = String(name || '').trim();
  const range = text.match(/^(\d{4})\s*\/\s*(\d{4})$/);
  if (range) {
    const a = Number(range[1]); const b = Number(range[2]);
    if (b === a + 1) return `${a + 1}/${b + 1}`;
    return '';
  }
  const single = text.match(/^(\d{4})$/);
  if (single) return String(Number(single[1]) + 1);
  return '';
}

/** The level a class normally promotes into next year, or 'graduate' for the final level (JHS 3). */
export function defaultDestination(levelId) {
  const idx = LEVELS.findIndex((l) => l.id === levelId);
  if (idx === -1) return levelId; // unknown level: keep students in the same level
  if (idx === LEVELS.length - 1) return 'graduate';
  return LEVELS[idx + 1].id;
}

export function levelName(levelId) {
  if (levelId === 'graduate') return 'Graduate (completed)';
  return LEVELS.find((l) => l.id === levelId)?.name || levelId;
}

/**
 * Build the preview rows for the rollover dialog.
 * classes: live classes of the current year; counts: { [classId]: activeStudentCount };
 * destinations: optional { [classId]: levelId | 'graduate' } overrides.
 */
export function buildRolloverPlan({ classes, counts = {}, destinations = {} }) {
  const sorted = [...(classes || [])].sort((a, b) => (a.order ?? 99) - (b.order ?? 99) || String(a.name).localeCompare(String(b.name)));
  const rows = sorted.map((c) => {
    const destination = destinations[c.id] || defaultDestination(c.level);
    return { classId: c.id, name: c.name, level: c.level, count: counts[c.id] || 0, destination };
  });
  const promoted = rows.filter((r) => r.destination !== 'graduate').reduce((a, r) => a + r.count, 0);
  const graduating = rows.filter((r) => r.destination === 'graduate').reduce((a, r) => a + r.count, 0);
  // Levels that will exist next year: every current level (new intake) plus every promotion target.
  const nextLevels = [...new Set([
    ...sorted.map((c) => c.level),
    ...rows.map((r) => r.destination).filter((d) => d !== 'graduate'),
  ])].sort((a, b) => (LEVELS.find((l) => l.id === a)?.order ?? 99) - (LEVELS.find((l) => l.id === b)?.order ?? 99));
  return { rows, promoted, graduating, nextLevels };
}
