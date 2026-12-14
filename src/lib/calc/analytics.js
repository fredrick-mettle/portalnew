// Pure analytics: averages, trends, top/bottom students.
import { average, round2 } from './grading.js';

/** Rows come from classBroadsheet: [{ student, average, position, subjects }] */
export function classStats(rows) {
  const list = rows || [];
  const scored = list.filter((r) => r.average !== null && r.average !== undefined);
  const avg = average(scored.map((r) => r.average));
  const sorted = [...scored].sort((a, b) => b.average - a.average);
  const nameOf = (r) => r.student?.name || '';
  const top = sorted.slice(0, 3).map((r) => ({ id: r.student?.id, name: nameOf(r), average: r.average, position: r.position }));
  const bottom = sorted
    .slice(-3)
    .reverse()
    .filter((r) => !top.some((t) => t.id === r.student?.id))
    .map((r) => ({ id: r.student?.id, name: nameOf(r), average: r.average, position: r.position }));
  const passRate = avg === null ? null : round2((scored.filter((r) => r.average >= 40).length / scored.length) * 100);
  return {
    count: list.length,
    scored: scored.length,
    average: avg,
    top,
    bottom,
    passRate,
    highest: sorted[0]?.average ?? null,
    lowest: sorted.length ? sorted[sorted.length - 1].average : null,
  };
}

/** Trend of averages: series = [{ label, values: [..] }] -> [{ label, value }] */
export function averageTrend(series) {
  return (series || []).map((s) => ({ label: s.label, value: average(s.values || []) }));
}

/** Simple trend direction across values: 'up' | 'down' | 'flat' | null */
export function trendDirection(values) {
  const valid = (values || []).filter((v) => v !== null && v !== undefined && Number.isFinite(Number(v)));
  if (valid.length < 2) return null;
  const diff = Number(valid[valid.length - 1]) - Number(valid[0]);
  if (Math.abs(diff) < 0.5) return 'flat';
  return diff > 0 ? 'up' : 'down';
}

/** Rank students by improvement: pairs = [{ id, name, from, to }] */
export function mostImproved(pairs) {
  return (pairs || [])
    .filter((p) => p.from !== null && p.from !== undefined && p.to !== null && p.to !== undefined)
    .map((p) => ({ ...p, change: round2(Number(p.to) - Number(p.from)) }))
    .sort((a, b) => b.change - a.change);
}
