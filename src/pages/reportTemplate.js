// Auto-generated teacher comments based on position and average. Used as a fallback
// when a student has no typed comment, and by the "Suggest comments" button.
// Pure function; no React or database.

const TOP = [
  'An excellent result. Keep up the outstanding work.',
  'A very impressive performance this term. Well done.',
  'Outstanding effort — you are a shining example to your classmates.',
];
const GOOD = [
  'A good result this term. With more consistency you can reach the top.',
  'Well done. Keep working hard to improve even further.',
  'A commendable performance. Aim higher next term.',
];
const MID = [
  'A fair result. More effort at home will lift your marks.',
  'You have potential. Focus more in class and your results will improve.',
  'Keep pushing — steady practice will bring better results.',
];
const LOW = [
  'More support is needed at home and in class. Let us work together to improve.',
  'There is room for improvement. Please encourage regular study at home.',
  'Let us give extra attention to this child so results can improve next term.',
];

function pick(list, seed = 0) {
  return list[Math.abs(seed) % list.length];
}

/**
 * Build a short encouraging comment from the student's position and average.
 * If no scores exist yet, returns an empty string (nothing honest to say).
 */
export function contentForPosition({ position = null, classSize = 0, average = null, name = '', conduct = '' } = {}) {
  if (average === null || average === undefined) return '';
  const first = String(name).split(' ')[0] || 'The student';
  const seed = first.length + Math.round(Number(average) || 0);
  let base;
  if (position && classSize && position <= Math.max(2, Math.ceil(classSize * 0.15)) && average >= 70) base = pick(TOP, seed);
  else if (average >= 65) base = pick(GOOD, seed);
  else if (average >= 45) base = pick(MID, seed);
  else base = pick(LOW, seed);
  const conductNote = conduct && ['Excellent', 'Very Good'].includes(conduct) ? ' Behaviour is commendable.' : '';
  return `${first} scored an average of ${Number(average).toFixed(1)}%${position ? ` (position ${position} of ${classSize})` : ''}. ${base}${conductNote}`;
}

/** Convert "12/03/2026" or "2026-03-12" to a readable date, else return as-is. */
export function niceDate(value) {
  if (!value) return '';
  const iso = /^\d{4}-\d{2}-\d{2}/.test(value) ? value : null;
  if (iso) {
    const [y, m, d] = iso.split('-').map(Number);
    try { return new Date(y, m - 1, d).toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric' }); } catch { return value; }
  }
  const m = String(value).match(/^(\d{1,2})[/-](\d{1,2})[/-](\d{4})$/);
  if (m) return new Date(Number(m[3]), Number(m[2]) - 1, Number(m[1])).toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric' });
  return String(value);
}
