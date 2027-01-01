// Analytics: averages, trends across terms, top/bottom students, fee collection.
import { useEffect, useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import {
  ChartNoAxesColumn, TrendingUp, TrendingDown, Minus, Trophy, AlertCircle, Wallet, Users, GraduationCap, ArrowUpRight,
} from 'lucide-react';
import { useApp } from '../ui/context.js';
import { PageHeader, Card, CardHeader, Field, Select, Chip, Spinner, Stat, EmptyState, Banner, cx } from '../ui/kit.jsx';
import { useRows, currentYear, yearClasses, yearTerms, loadClassStudents } from '../db/useLive.js';
import { db } from '../db/db.js';
import { useGradingConfig } from './Results.jsx';
import { classBroadsheet, ordinal, subjectAverages, average, round2 } from '../lib/calc/grading.js';
import { classStats, averageTrend, trendDirection, mostImproved } from '../lib/calc/analytics.js';
import { collectionSummary, formatMoney, structureTotal } from '../lib/calc/fees.js';
import { DEFAULT_GRADE_SCALE, DEFAULT_SCORE_WEIGHTS } from '../../shared/constants.js';

export default function Analytics() {
  const { school, role } = useApp();
  const schoolId = school?.id;
  const years = useRows('academicYears');
  const terms = useRows('terms');
  const classes = useRows('classes');
  const year = currentYear(years);
  const cls = yearClasses(classes, year?.id);
  const yearTermList = yearTerms(terms, year?.id);
  const config = useGradingConfig(schoolId) || { weights: DEFAULT_SCORE_WEIGHTS, scale: DEFAULT_GRADE_SCALE };
  const [className, setClassName] = useState('');
  useEffect(() => { if (!className && cls.length) setClassName(cls[0].id); }, [cls, className]);

  const data = useLiveQuery(async () => {
    if (!className) return null;
    const klass = await db.classes.get(className);
    if (!klass || !year) return null;
    const students = await loadClassStudents(className, klass.year_id);
    const links = (await db.classSubjects.where('class_id').equals(className).toArray()).filter((l) => !l.deleted_at);
    const subjectRows = (await db.subjects.toArray()).filter((s) => !s.deleted_at);
    const subjById = new Map(subjectRows.map((s) => [s.id, s]));
    const subjects = links.map((l) => ({ ...subjById.get(l.subject_id), subject_id: l.subject_id, order: l.order ?? 999 })).filter((s) => s && s.id).sort((a, b) => a.order - b.order || String(a.name).localeCompare(String(b.name)));
    const termData = [];
    for (const term of yearTermList) {
      const scores = (await db.scoreEntries.where('term_id').equals(term.id).toArray()).filter((r) => !r.deleted_at && r.class_id === className);
      const byStudent = new Map();
      for (const e of scores) { if (!byStudent.has(e.student_id)) byStudent.set(e.student_id, []); byStudent.get(e.student_id).push(e); }
      const rows = classBroadsheet({ students, scoresByStudent: byStudent, subjects, weights: config.weights, scale: config.scale });
      termData.push({ term, rows, hasScores: rows.some((r) => r.average !== null) });
    }
    return { klass, students, subjects, termData, subjectRows };
  }, [className, year?.id, yearTermList.length, config.weights.class, config.weights.exam, config.scale.length]);

  const feeSummary = useLiveQuery(async () => {
    if (!schoolId || !year) return null;
    const [feeStructures, payments, enrollments] = await Promise.all([
      db.feeStructures.where('school_id').equals(schoolId).toArray(),
      db.payments.where('school_id').equals(schoolId).toArray(),
      db.enrollments.where('school_id').equals(schoolId).toArray(),
    ]);
    const liveS = feeStructures.filter((f) => !f.deleted_at);
    const liveP = payments.filter((p) => !p.deleted_at);
    const liveE = enrollments.filter((e) => !e.deleted_at && e.year_id === year.id);
    const out = [];
    for (const term of yearTermList) {
      const structByClass = new Map(liveS.filter((f) => f.term_id === term.id).map((f) => [f.class_id, f]));
      const rows = liveE.map((e) => {
        const st = structByClass.get(e.class_id);
        const due = st ? structureTotal(st) : 0;
        const paid = liveP.filter((p) => p.student_id === e.student_id && p.term_id === term.id).reduce((a, p) => a + Number(p.amount || 0), 0);
        return { due, paid };
      }).filter((r) => r.due > 0);
      out.push({ term, summary: collectionSummary(rows) });
    }
    return out;
  }, [schoolId, year?.id, yearTermList.length]);

  const scoredTerms = (data?.termData || []).filter((t) => t.hasScores);
  const latest = scoredTerms[scoredTerms.length - 1] || null;
  const stats = latest ? classStats(latest.rows) : null;
  const trend = averageTrend((data?.termData || []).map((t) => ({ label: t.term.name, values: t.rows.map((r) => r.average) })));
  const direction = trendDirection(trend.map((t) => t.value));
  const subjAvgs = latest ? subjectAverages(latest.rows) : [];

  // First scored term vs latest scored term (no hooks here — keep them above any early return).
  const firstScored = scoredTerms[0] || null;
  const hasTwo = scoredTerms.length >= 2;
  const avgOf = (termData, studentId) => termData?.rows.find((r) => r.student.id === studentId)?.average ?? null;

  // Most improved: first scored term vs latest term
  const improved = !data || !hasTwo ? [] : mostImproved(data.students.map((s) => ({
    id: s.id, name: s.name, from: avgOf(firstScored, s.id), to: avgOf(latest, s.id),
  }))).filter((p) => p.change !== 0).slice(0, 5);

  // Per-student trend: compare first vs last scored term
  const studentTrends = new Map();
  if (data && hasTwo) {
    for (const s of data.students) {
      const a = avgOf(firstScored, s.id);
      const b = avgOf(latest, s.id);
      if (a !== null && b !== null) studentTrends.set(s.id, round2(b - a));
    }
  }

  if (!year) return (<div><PageHeader title="Analytics" icon={ChartNoAxesColumn} /><Card><EmptyState icon={ChartNoAxesColumn} title="No academic year yet" hint="Set up the year, terms and classes in Settings first." /></Card></div>);
  if (cls.length === 0) return (<div><PageHeader title="Analytics" icon={ChartNoAxesColumn} /><Card><EmptyState icon={ChartNoAxesColumn} title="No classes yet" hint="Add classes in Settings." /></Card></div>);

  return (
    <div className="space-y-5">
      <PageHeader title="Analytics" icon={ChartNoAxesColumn} subtitle={`${year.name} · averages, trends, top and bottom students, fee collection`} />
      <div className="grid gap-3 sm:grid-cols-3">
        <Field label="Class"><Select value={className} onChange={(e) => setClassName(e.target.value)}>{cls.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</Select></Field>
        <div className="sm:col-span-2 flex items-end gap-2 text-sm text-zinc-500 dark:text-zinc-400">
          {scoredTerms.length > 0 ? <Chip tone="green">{scoredTerms.length} term{scoredTerms.length === 1 ? '' : 's'} with scores</Chip> : null}
          {direction === 'up' ? <Chip tone="green" icon={TrendingUp}>Improving</Chip> : direction === 'down' ? <Chip tone="red" icon={TrendingDown}>Declining</Chip> : direction === 'flat' ? <Chip tone="zinc" icon={Minus}>Flat</Chip> : null}
        </div>
      </div>

      {!data ? <Card className="p-8 text-center"><Spinner /></Card> : !latest ? (
        <Card><EmptyState icon={ChartNoAxesColumn} title="No scores yet" hint="Enter scores in Results to see analytics for this class." /></Card>
      ) : (
        <>
          <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
            <Stat label="Class average" value={`${stats.average ?? 0}%`} icon={ChartNoAxesColumn} tone="green" sub={`${stats.scored} of ${stats.count} students scored`} />
            <Stat label="Highest" value={`${stats.highest ?? '—'}%`} icon={Trophy} tone="gold" sub={stats.top[0]?.name || ''} />
            <Stat label="Lowest" value={`${stats.lowest ?? '—'}%`} icon={AlertCircle} tone="red" sub={stats.bottom[0]?.name || ''} />
            <Stat label="Pass rate (≥40%)" value={stats.passRate !== null ? `${stats.passRate}%` : '—'} icon={GraduationCap} tone="blue" sub={latest.term.name} />
          </div>

          <div className="grid gap-5 lg:grid-cols-2">
            <Card className="p-5">
              <CardHeader className="!border-0 !px-0 !pb-4" title="Average across terms" subtitle="Class average for each term with scores" />
              <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:gap-5">
                <div className="flex h-44 w-full min-w-0 flex-1 items-end justify-around gap-3 border-b border-cream-300 pb-0 dark:border-zinc-700">
                  {trend.map((t, i) => (
                    <div key={i} className="flex h-full min-w-0 flex-1 flex-col items-center justify-end gap-1.5">
                      <span className="text-xs font-bold tabular-nums text-zinc-700 dark:text-zinc-200">{t.value !== null ? `${t.value}%` : '—'}</span>
                      <div className={cx('w-full max-w-16 rounded-t-lg transition-all', i === latestTermIndex(data) ? 'bg-brand-700 dark:bg-brand-400' : 'bg-brand-300 dark:bg-brand-500/50')} style={{ height: `${t.value !== null ? Math.max(4, t.value) : 2}%` }} />
                    </div>
                  ))}
                </div>
                <div className="flex flex-wrap gap-2 pb-0 sm:gap-3">{trend.map((t, i) => <span key={i} className="min-w-12 flex-1 text-center text-[11px] font-medium text-zinc-500 sm:w-14 sm:flex-none">{t.label}</span>)}</div>
              </div>
            </Card>

            <Card className="p-5">
              <CardHeader className="!border-0 !px-0 !pb-4" title="Subject averages" subtitle={`${latest.term.name} · where the class is strong and weak`} />
              {subjAvgs.length === 0 ? <p className="text-sm text-zinc-500">No subject scores yet.</p> : (
                <ul className="space-y-2.5">
                  {[...subjAvgs].sort((a, b) => (b.average ?? 0) - (a.average ?? 0)).map((s) => (
                    <li key={s.subject_id} className="flex items-center gap-3">
                      <span className="w-24 shrink-0 truncate text-sm font-medium text-zinc-700 sm:w-36 dark:text-zinc-200">{s.name}</span>
                      <div className="h-2.5 min-w-0 flex-1 overflow-hidden rounded-full bg-cream-200 dark:bg-zinc-800">
                        <div className={cx('h-full rounded-full', s.average >= 70 ? 'bg-brand-600' : s.average >= 50 ? 'bg-gold-500' : 'bg-red-500')} style={{ width: `${Math.min(100, s.average || 0)}%` }} />
                      </div>
                      <span className="w-10 shrink-0 text-right text-sm font-bold tabular-nums text-zinc-700 sm:w-12 dark:text-zinc-200">{s.average !== null ? `${s.average}%` : '—'}</span>
                    </li>
                  ))}
                </ul>
              )}
            </Card>
          </div>

          <div className="grid gap-5 lg:grid-cols-3">
            <Card className="p-5">
              <h3 className="mb-3 flex items-center gap-2 text-sm font-semibold text-brand-800 dark:text-brand-200"><Trophy className="size-4" />Top students · {latest.term.name}</h3>
              {stats.top.length === 0 ? <p className="text-sm text-zinc-500">No scores.</p> : (
                <ol className="space-y-2">
                  {stats.top.map((t) => (
                    <li key={t.id} className="flex items-center gap-3 text-sm">
                      <span className="flex size-6 items-center justify-center rounded-full bg-gold-100 text-xs font-bold text-gold-800 dark:bg-gold-500/20 dark:text-gold-300">{t.position}</span>
                      <span className="flex-1 truncate font-medium text-zinc-800 dark:text-zinc-100">{t.name}</span>
                      <span className="font-bold tabular-nums">{t.average}%</span>
                    </li>
                  ))}
                </ol>
              )}
            </Card>
            <Card className="p-5">
              <h3 className="mb-3 flex items-center gap-2 text-sm font-semibold text-red-700 dark:text-red-400"><AlertCircle className="size-4" />Needs support · {latest.term.name}</h3>
              {stats.bottom.length === 0 ? <p className="text-sm text-zinc-500">No scores.</p> : (
                <ol className="space-y-2">
                  {stats.bottom.map((t) => (
                    <li key={t.id} className="flex items-center gap-3 text-sm">
                      <span className="flex size-6 items-center justify-center rounded-full bg-red-100 text-xs font-bold text-red-700 dark:bg-red-500/20 dark:text-red-300">{t.position}</span>
                      <span className="flex-1 truncate font-medium text-zinc-800 dark:text-zinc-100">{t.name}</span>
                      <span className="font-bold tabular-nums">{t.average}%</span>
                    </li>
                  ))}
                </ol>
              )}
            </Card>
            <Card className="p-5">
              <h3 className="mb-3 flex items-center gap-2 text-sm font-semibold text-brand-800 dark:text-brand-200"><ArrowUpRight className="size-4" />Most improved</h3>
              {improved.length === 0 ? <p className="text-sm text-zinc-500">{scoredTerms.length < 2 ? 'Needs scores from at least two terms.' : 'No changes between terms yet.'}</p> : (
                <ol className="space-y-2">
                  {improved.map((t) => (
                    <li key={t.id} className="flex items-center gap-3 text-sm">
                      <span className={cx('flex size-6 items-center justify-center rounded-full text-xs font-bold', t.change > 0 ? 'bg-brand-100 text-brand-800 dark:bg-brand-500/20 dark:text-brand-300' : 'bg-red-100 text-red-700 dark:bg-red-500/20 dark:text-red-300')}>{t.change > 0 ? '+' : ''}{t.change}</span>
                      <span className="flex-1 truncate font-medium text-zinc-800 dark:text-zinc-100">{t.name}</span>
                      <span className="text-xs tabular-nums text-zinc-500">{t.from}% → {t.to}%</span>
                    </li>
                  ))}
                </ol>
              )}
            </Card>
          </div>

          <Card className="overflow-hidden">
            <CardHeader title={`Student averages · ${data.klass?.name}`} subtitle="Each term with scores, plus the change from the first term" />
            <div className="overflow-x-auto">
              <table className="w-full min-w-[560px] text-sm">
                <thead className="bg-cream-100 dark:bg-zinc-800/70"><tr>
                  <th className="table-head px-4 py-2.5">Student</th>
                  {data.termData.map((t) => <th key={t.term.id} className="table-head px-3 py-2.5 text-center">{t.term.name}</th>)}
                  <th className="table-head px-3 py-2.5 text-center">Change</th>
                </tr></thead>
                <tbody className="divide-y divide-cream-300/70 dark:divide-zinc-800">
                  {data.students.map((s) => {
                    const change = studentTrends.get(s.id);
                    return (
                      <tr key={s.id}>
                        <td className="px-4 py-2 font-medium text-zinc-800 dark:text-zinc-100">{s.name}</td>
                        {data.termData.map((t) => { const a = t.rows.find((r) => r.student.id === s.id)?.average; return <td key={t.term.id} className="px-3 py-2 text-center tabular-nums text-zinc-600 dark:text-zinc-300">{a !== null && a !== undefined ? `${a.toFixed(1)}%` : '—'}</td>; })}
                        <td className="px-3 py-2 text-center">{change === undefined ? <span className="text-zinc-400">—</span> : change > 0 ? <Chip tone="green">+{change}</Chip> : change < 0 ? <Chip tone="red">{change}</Chip> : <Chip tone="zinc">0</Chip>}</td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </Card>
        </>
      )}

      <Card className="overflow-hidden">
        <CardHeader title="Fee collection" subtitle={`${year.name} · collected vs expected per term`} />
        {!feeSummary ? <div className="p-8 text-center"><Spinner /></div> : (
          <div className="grid gap-4 p-5 sm:grid-cols-3">
            {feeSummary.map(({ term, summary }) => (
              <div key={term.id} className="rounded-2xl bg-cream-100 p-4 dark:bg-zinc-800/60">
                <p className="text-sm font-semibold text-zinc-800 dark:text-zinc-100">{term.name}</p>
                {summary.expected === 0 ? <p className="mt-1 text-xs text-zinc-500">No fee structure set for this term.</p> : (
                  <>
                    <p className="mt-1 text-xl font-bold tabular-nums text-zinc-900 dark:text-zinc-50">{formatMoney(summary.collected, { compact: true })}</p>
                    <p className="text-xs text-zinc-500">of {formatMoney(summary.expected, { compact: true })} expected</p>
                    <div className="mt-2 h-2 overflow-hidden rounded-full bg-zinc-200 dark:bg-zinc-700"><div className="h-full rounded-full bg-brand-600" style={{ width: `${Math.min(100, summary.rate)}%` }} /></div>
                    <p className="mt-1.5 text-xs text-zinc-500">{summary.rate}% collected · {formatMoney(summary.outstanding, { compact: true })} outstanding</p>
                  </>
                )}
              </div>
            ))}
          </div>
        )}
      </Card>
    </div>
  );
}

function latestTermIndex(data) {
  let idx = -1;
  data.termData.forEach((t, i) => { if (t.hasScores) idx = i; });
  return idx;
}
