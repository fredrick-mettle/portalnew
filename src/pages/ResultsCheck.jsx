// Public results checker for parents — no account needed. Pick the school, enter the
// student's index number and date of birth, and see the term's result sheet. Schools opt in
// from Settings → "Public results checker"; the data comes from /api/public/*.
import { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { BookOpen, SearchCheck, Printer, AlertCircle, ChevronLeft, School as SchoolIcon } from 'lucide-react';
import { api } from '../sync/api.js';
import { formatMoney } from '../lib/calc/fees.js';

function ord(n) {
  if (n == null) return '—';
  const s = ['th', 'st', 'nd', 'rd'];
  const v = n % 100;
  return `${n}${s[(v - 20) % 10] || s[v] || s[0]}`;
}

export default function ResultsCheck() {
  const [schools, setSchools] = useState(null); // null = loading
  const [schoolId, setSchoolId] = useState('');
  const [indexNumber, setIndexNumber] = useState('');
  const [dob, setDob] = useState('');
  const [busy, setBusy] = useState(false);
  const [termBusy, setTermBusy] = useState(false);
  const [error, setError] = useState('');
  const [data, setData] = useState(null);

  useEffect(() => {
    let alive = true;
    api('/public/schools')
      .then((res) => {
        if (!alive) return;
        const list = res?.schools || [];
        setSchools(list);
        if (list.length === 1) setSchoolId(list[0].id);
      })
      .catch(() => { if (alive) { setSchools([]); setError('Could not load schools. Check your internet connection and try again.'); } });
    return () => { alive = false; };
  }, []);

  async function check(e) {
    e.preventDefault();
    if (!schoolId || !indexNumber.trim() || !dob) { setError('Choose the school and enter the index number and date of birth.'); return; }
    setBusy(true); setError(''); setData(null);
    try {
      const res = await api('/public/results', { method: 'POST', body: { school_id: schoolId, index_number: indexNumber.trim(), date_of_birth: dob } });
      setData(res);
    } catch (err) {
      setError(err?.message || 'No result found. Check the details and try again.');
    } finally { setBusy(false); }
  }

  async function loadTerm(termId) {
    if (!data) return;
    setTermBusy(true); setError('');
    try {
      const res = await api('/public/results', {
        method: 'POST',
        body: { school_id: schoolId, index_number: indexNumber.trim(), date_of_birth: dob, term_id: termId },
      });
      setData(res);
    } catch (err) {
      setError(err?.message || 'Could not load that term.');
    } finally { setTermBusy(false); }
  }

  const school = useMemo(() => (schools || []).find((s) => s.id === schoolId) || null, [schools, schoolId]);
  const result = data?.result || null;
  const att = data?.attendance || null;
  const attPresent = att ? (att.present || 0) + (att.late || 0) : 0;

  return (
    <div className="min-h-dvh bg-cream-100 pb-16 text-zinc-800 dark:bg-zinc-950 dark:text-zinc-100">
      <style>{`@media print { body * { visibility: hidden !important; } #result-sheet, #result-sheet * { visibility: visible !important; } #result-sheet { position: absolute; inset: 0; margin: 0 auto; box-shadow: none !important; border: none !important; } .no-print { display: none !important; } }`}</style>

      <header className="no-print mx-auto flex max-w-3xl items-center justify-between px-4 py-4 sm:px-6">
        <Link to="/" className="flex items-center gap-2.5">
          <span className="flex size-9 items-center justify-center rounded-xl bg-brand-700 text-white dark:bg-brand-500 dark:text-brand-950"><BookOpen className="size-5" /></span>
          <span className="font-display text-lg font-bold text-brand-900 dark:text-brand-100">METPORTAL</span>
        </Link>
        <Link to="/login" className="btn-ghost btn-sm">School login</Link>
      </header>

      <main className="mx-auto max-w-3xl px-4 sm:px-6">
        <div className="no-print mb-6 text-center">
          <h1 className="font-display text-3xl font-bold text-brand-900 dark:text-brand-100">Check exam results</h1>
          <p className="mx-auto mt-2 max-w-xl text-sm leading-relaxed text-zinc-600 dark:text-zinc-300">
            Pick your ward&rsquo;s school, then enter the index number and date of birth. No account needed.
          </p>
        </div>

        {/* Search form */}
        <form onSubmit={check} className="no-print card mb-6 p-5">
          {schools === null ? (
            <p className="text-sm text-zinc-500">Loading schools…</p>
          ) : schools.length === 0 ? (
            <p className="text-sm leading-relaxed text-zinc-600 dark:text-zinc-300">
              No school has switched on online results checking yet. Ask your ward&rsquo;s school to enable
              &ldquo;Public results checker&rdquo; in their METPORTAL settings, or check back later.
            </p>
          ) : (
            <div className="grid gap-4 sm:grid-cols-3">
              <label className="block">
                <span className="mb-1 block text-xs font-semibold uppercase tracking-wide text-zinc-500">School</span>
                <div className="relative">
                  <SchoolIcon className="pointer-events-none absolute left-2.5 top-1/2 size-4 -translate-y-1/2 text-zinc-400" />
                  <select value={schoolId} onChange={(e) => setSchoolId(e.target.value)} required
                    className="w-full rounded-xl border border-zinc-300 bg-white py-2.5 pl-8 pr-2 text-sm dark:border-zinc-700 dark:bg-zinc-900">
                    <option value="">Choose the school…</option>
                    {schools.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
                  </select>
                </div>
              </label>
              <label className="block">
                <span className="mb-1 block text-xs font-semibold uppercase tracking-wide text-zinc-500">Index number</span>
                <input value={indexNumber} onChange={(e) => setIndexNumber(e.target.value)} required placeholder="e.g. FEC-001" autoCapitalize="characters"
                  className="w-full rounded-xl border border-zinc-300 bg-white px-3 py-2.5 text-sm uppercase dark:border-zinc-700 dark:bg-zinc-900" />
              </label>
              <label className="block">
                <span className="mb-1 block text-xs font-semibold uppercase tracking-wide text-zinc-500">Date of birth</span>
                <input type="date" value={dob} onChange={(e) => setDob(e.target.value)} required
                  className="w-full rounded-xl border border-zinc-300 bg-white px-3 py-2.5 text-sm dark:border-zinc-700 dark:bg-zinc-900" />
              </label>
              <div className="sm:col-span-3">
                <button type="submit" className="btn-primary w-full sm:w-auto" disabled={busy}>
                  <SearchCheck className="size-4" />{busy ? 'Checking…' : 'Check result'}
                </button>
              </div>
            </div>
          )}
          {error ? (
            <p className="mt-3 flex items-start gap-2 rounded-xl bg-red-50 px-3 py-2 text-sm text-red-700 dark:bg-red-500/10 dark:text-red-300">
              <AlertCircle className="mt-0.5 size-4 shrink-0" />{error}
            </p>
          ) : null}
        </form>

        {/* Result sheet */}
        {data ? (
          <div id="result-sheet" className="card overflow-hidden p-0">
            <div className="bg-brand-800 px-5 py-4 text-white dark:bg-brand-900">
              <div className="flex items-center gap-3">
                {data.school.logo
                  ? <img src={data.school.logo} alt="" className="size-12 rounded-xl bg-white object-cover" />
                  : <span className="flex size-12 items-center justify-center rounded-xl bg-white/15"><SchoolIcon className="size-6" /></span>}
                <div className="min-w-0">
                  <p className="truncate font-display text-lg font-bold">{data.school.name}</p>
                  <p className="truncate text-xs text-brand-100">{[data.school.motto, data.school.address, data.school.phone].filter(Boolean).join(' · ')}</p>
                </div>
              </div>
            </div>

            <div className="p-5">
              {/* Student + term */}
              <div className="mb-4 flex flex-wrap items-end justify-between gap-3">
                <div>
                  <p className="font-display text-xl font-bold text-zinc-900 dark:text-zinc-50">{data.student.name}</p>
                  <p className="text-sm text-zinc-500 dark:text-zinc-400">
                    {[data.class_name, data.year_name, `Index No. ${data.student.index_number}`].filter(Boolean).join(' · ')}
                  </p>
                </div>
                <label className="no-print block">
                  <span className="mb-1 block text-xs font-semibold uppercase tracking-wide text-zinc-500">Term</span>
                  <select value={data.term.id} onChange={(e) => loadTerm(e.target.value)} disabled={termBusy}
                    className="rounded-xl border border-zinc-300 bg-white px-3 py-2 text-sm dark:border-zinc-700 dark:bg-zinc-900">
                    {(data.terms || []).map((t) => <option key={t.id} value={t.id}>{t.name}{t.has_scores ? '' : ' (no scores)'}</option>)}
                  </select>
                </label>
              </div>

              {!result || (result.subjects || []).length === 0 ? (
                <p className="rounded-xl bg-cream-200/70 px-4 py-3 text-sm text-zinc-600 dark:bg-zinc-800/70 dark:text-zinc-300">
                  No scores have been entered for {data.term.name} yet. Check back later.
                </p>
              ) : (
                <>
                  <div className="mb-4 overflow-x-auto">
                    <table className="w-full text-sm">
                      <thead>
                        <tr className="bg-cream-100 text-left dark:bg-zinc-800">
                          <th className="px-3 py-2 font-semibold">Subject</th>
                          <th className="px-2 py-2 text-center font-semibold">Class</th>
                          <th className="px-2 py-2 text-center font-semibold">Exam</th>
                          <th className="px-2 py-2 text-center font-semibold">Total</th>
                          <th className="px-2 py-2 text-center font-semibold">Grade</th>
                          <th className="px-2 py-2 text-left font-semibold">Remark</th>
                          <th className="px-2 py-2 text-center font-semibold">Pos.</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-cream-300/70 dark:divide-zinc-800">
                        {result.subjects.map((s) => (
                          <tr key={s.subject_id}>
                            <td className="px-3 py-2 font-medium text-zinc-800 dark:text-zinc-100">{s.name}</td>
                            <td className="px-2 py-2 text-center tabular-nums">{s.class_score ?? '—'}</td>
                            <td className="px-2 py-2 text-center tabular-nums">{s.exam_score ?? '—'}</td>
                            <td className="px-2 py-2 text-center font-bold tabular-nums">{s.total ?? '—'}</td>
                            <td className="px-2 py-2 text-center font-semibold">{s.grade || '—'}</td>
                            <td className="px-2 py-2 text-zinc-600 dark:text-zinc-300">{s.remark || '—'}</td>
                            <td className="px-2 py-2 text-center tabular-nums">{s.position ?? '—'}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>

                  <div className="mb-4 grid grid-cols-2 gap-3 sm:grid-cols-4">
                    <div className="rounded-xl bg-cream-100 p-3 text-center dark:bg-zinc-800">
                      <p className="text-[11px] font-semibold uppercase tracking-wide text-zinc-500">Average</p>
                      <p className="font-display text-2xl font-bold text-brand-900 dark:text-brand-100">{result.average != null ? result.average.toFixed(1) : '—'}</p>
                    </div>
                    <div className="rounded-xl bg-cream-100 p-3 text-center dark:bg-zinc-800">
                      <p className="text-[11px] font-semibold uppercase tracking-wide text-zinc-500">Position</p>
                      <p className="font-display text-2xl font-bold text-brand-900 dark:text-brand-100">{result.position != null ? `${ord(result.position)}` : '—'}</p>
                      <p className="text-[11px] text-zinc-500">out of {result.class_size}</p>
                    </div>
                    <div className="rounded-xl bg-cream-100 p-3 text-center dark:bg-zinc-800">
                      <p className="text-[11px] font-semibold uppercase tracking-wide text-zinc-500">Grade</p>
                      <p className="font-display text-2xl font-bold text-brand-900 dark:text-brand-100">{result.grade || '—'}</p>
                      <p className="text-[11px] text-zinc-500">{result.remark}</p>
                    </div>
                    <div className="rounded-xl bg-cream-100 p-3 text-center dark:bg-zinc-800">
                      <p className="text-[11px] font-semibold uppercase tracking-wide text-zinc-500">Attendance</p>
                      <p className="font-display text-2xl font-bold text-brand-900 dark:text-brand-100">{att && att.total ? `${attPresent}/${att.total}` : '—'}</p>
                      <p className="text-[11px] text-zinc-500">{att && att.total ? `${att.presentRate}%` : 'not marked'}</p>
                    </div>
                  </div>

                  {data.fees && data.fees.due > 0 ? (
                    <p className="mb-4 rounded-xl bg-cream-200/70 px-4 py-2.5 text-sm dark:bg-zinc-800/70">
                      <span className="font-semibold">Fees:</span> {formatMoney(data.fees.due)} due · {formatMoney(data.fees.paid)} paid ·{' '}
                      <span className={data.fees.balance > 0 ? 'font-semibold text-red-700 dark:text-red-300' : 'font-semibold text-brand-700 dark:text-brand-300'}>
                        {data.fees.balance > 0 ? `${formatMoney(data.fees.balance)} outstanding` : 'fully paid'}
                      </span>
                    </p>
                  ) : null}

                  {data.comment ? (
                    <div className="space-y-2 text-sm">
                      {data.comment.conduct ? <p><span className="font-semibold">Conduct:</span> {data.comment.conduct}{data.comment.attitude ? ` · Attitude: ${data.comment.attitude}` : ''}{data.comment.interest ? ` · Interest: ${data.comment.interest}` : ''}</p> : null}
                      {data.comment.teacher_comment ? <p><span className="font-semibold">Class teacher&rsquo;s remark:</span> {data.comment.teacher_comment}</p> : null}
                      {data.comment.headteacher_comment ? <p><span className="font-semibold">Headteacher&rsquo;s remark:</span> {data.comment.headteacher_comment}</p> : null}
                    </div>
                  ) : null}
                  {data.next_term ? <p className="mt-3 text-sm"><span className="font-semibold">Next term begins:</span> {data.next_term}</p> : null}
                  {data.school.headteacher_name ? <p className="mt-4 text-xs text-zinc-500 dark:text-zinc-400">Headteacher: {data.school.headteacher_name}</p> : null}
                </>
              )}
            </div>
          </div>
        ) : null}

        {data ? (
          <div className="no-print mt-4 flex flex-wrap justify-center gap-3">
            <button type="button" className="btn-secondary" onClick={() => window.print()}><Printer className="size-4" />Print / save as PDF</button>
            <button type="button" className="btn-ghost" onClick={() => { setData(null); setError(''); }}><ChevronLeft className="size-4" />Check another student</button>
          </div>
        ) : null}

        <p className="no-print mt-8 text-center text-xs text-zinc-500 dark:text-zinc-400">
          Powered by <Link to="/" className="font-semibold text-brand-800 hover:underline dark:text-brand-300">METPORTAL</Link> — results, report cards, fees &amp; attendance for basic schools in Ghana.
        </p>
      </main>
    </div>
  );
}
