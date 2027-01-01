// Guardian-only parent portal. It is intentionally separate from staff sessions: a parent
// signs in with the registered student/guardian details and receives a short-lived API token.
import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  BookOpen, History, LogIn, Printer, Receipt, School as SchoolIcon,
  ShieldCheck, UserRound,
} from 'lucide-react';
import { api } from '../sync/api.js';
import { formatMoney } from '../lib/calc/fees.js';
import { PAYMENT_METHOD_LABELS } from '../../shared/constants.js';
import { Banner, Card, Chip, Field, Input, Spinner } from '../ui/kit.jsx';

const STORAGE_KEY = 'metportal.parent_session';
const EMPTY_FORM = { school_id: '', index_number: '', date_of_birth: '', guardian_phone: '' };

function savedSession() {
  try { return JSON.parse(localStorage.getItem(STORAGE_KEY) || 'null'); } catch { return null; }
}

function ord(n) {
  if (n == null) return '—';
  const suffix = ['th', 'st', 'nd', 'rd'];
  const value = n % 100;
  return `${n}${suffix[(value - 20) % 10] || suffix[value] || suffix[0]}`;
}

export default function ParentPortal() {
  const [schools, setSchools] = useState([]);
  const [form, setForm] = useState(EMPTY_FORM);
  const [session, setSession] = useState(savedSession);
  const [history, setHistory] = useState(null);
  const [report, setReport] = useState(null);
  const [selectedTerm, setSelectedTerm] = useState('');
  const [selectedReceipt, setSelectedReceipt] = useState(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [printTarget, setPrintTarget] = useState('report');

  async function loadHistory(token) {
    const res = await api('/public/parent/history', { method: 'POST', token, body: {} });
    setHistory(res);
    setSelectedTerm((current) => current || res.history?.find((item) => item.has_result)?.term_id || res.history?.[0]?.term_id || '');
    return res;
  }

  useEffect(() => {
    api('/public/schools').then((res) => {
      setSchools(res?.schools || []);
      setForm((current) => ({ ...current, school_id: current.school_id || res?.schools?.[0]?.id || '' }));
    }).catch(() => setError('Could not load schools. Check your internet connection.'));
    const existing = savedSession();
    if (existing?.token) {
      loadHistory(existing.token).catch(() => {
        localStorage.removeItem(STORAGE_KEY);
        setSession(null);
        setError('Your parent session expired. Sign in again.');
      });
    }
  }, []);

  async function signIn(e) {
    e.preventDefault();
    setBusy(true); setError('');
    try {
      const res = await api('/public/parent/login', { method: 'POST', body: form });
      const next = { token: res.token, expires_at: res.expires_at, student: res.student, school: res.school };
      localStorage.setItem(STORAGE_KEY, JSON.stringify(next));
      setSession(next); setHistory(null); setReport(null); setSelectedReceipt(null);
      await loadHistory(res.token);
    } catch (err) { setError(err?.message || 'Could not sign in. Check the details and try again.'); }
    finally { setBusy(false); }
  }

  async function openTerm(termId) {
    if (!session?.token || !termId) return;
    setBusy(true); setError(''); setSelectedReceipt(null);
    try {
      const res = await api('/public/parent/result', { method: 'POST', token: session.token, body: { term_id: termId } });
      setReport(res); setSelectedTerm(termId);
    } catch (err) { setError(err?.message || 'Could not open that report card.'); }
    finally { setBusy(false); }
  }

  async function signOut() {
    if (session?.token) await api('/public/parent/logout', { method: 'POST', token: session.token }).catch(() => {});
    localStorage.removeItem(STORAGE_KEY);
    setSession(null); setHistory(null); setReport(null); setSelectedReceipt(null); setForm(EMPTY_FORM);
  }

  function print(kind) {
    setPrintTarget(kind);
    setTimeout(() => window.print(), 60);
  }

  const receipts = history?.receipts || [];
  const visibleReceipt = selectedReceipt || (receipts.length ? receipts[0] : null);

  return (
    <div className="public-page min-h-dvh bg-cream-100 pb-16 text-zinc-800 dark:bg-zinc-950 dark:text-zinc-100">
      <style>{`@media print { body * { visibility: hidden !important; } #parent-report, #parent-report * { visibility: ${printTarget === 'report' ? 'visible' : 'hidden'} !important; } #parent-receipts, #parent-receipts * { visibility: ${printTarget === 'receipts' ? 'visible' : 'hidden'} !important; } #parent-report, #parent-receipts { position: absolute; inset: 0; margin: 0 auto; box-shadow: none !important; border: none !important; } .no-print { display: none !important; } }`}</style>
      <header className="no-print mx-auto flex max-w-5xl flex-col items-start gap-3 px-4 py-4 sm:flex-row sm:items-center sm:justify-between sm:px-6">
        <Link to="/" className="flex items-center gap-2.5">
          <span className="flex size-9 items-center justify-center rounded-xl bg-brand-700 text-white dark:bg-brand-500 dark:text-brand-950"><BookOpen className="size-5" /></span>
          <span className="font-display text-lg font-bold text-brand-900 dark:text-brand-100">METPORTAL</span>
        </Link>
        <div className="flex flex-wrap gap-2">
          <Link to="/check" className="btn-ghost btn-sm">No-login checker</Link>
          {session ? <button type="button" className="btn-ghost btn-sm" onClick={signOut}><LogIn className="size-4" />Sign out</button> : null}
        </div>
      </header>

      <main className="mx-auto max-w-5xl px-4 sm:px-6">
        <div className="no-print mb-6 text-center">
          <h1 className="font-display text-3xl font-bold text-brand-900 dark:text-brand-100">Parent portal</h1>
          <p className="mx-auto mt-2 max-w-2xl text-sm leading-relaxed text-zinc-600 dark:text-zinc-300">Sign in to view previous terms, print report cards, and download or print fee receipts. Access is only available when the school has recorded your guardian permission.</p>
        </div>

        {!session ? (
          <Card className="no-print mx-auto max-w-xl p-5 sm:p-6">
            <div className="mb-5 flex items-center gap-3">
              <span className="flex size-11 items-center justify-center rounded-2xl bg-brand-100 text-brand-800 dark:bg-brand-500/15 dark:text-brand-200"><UserRound className="size-6" /></span>
              <div><h2 className="font-display text-xl font-bold">Guardian sign in</h2><p className="text-sm text-zinc-500">Use the details registered by your child&rsquo;s school.</p></div>
            </div>
            <form onSubmit={signIn} className="space-y-4">
              <Field label="School" required>
                <select className="input" value={form.school_id} onChange={(e) => setForm((current) => ({ ...current, school_id: e.target.value }))} required>
                  <option value="">Choose your school…</option>
                  {schools.map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}
                </select>
              </Field>
              <div className="grid gap-4 sm:grid-cols-2">
                <Field label="Student index number" required><Input value={form.index_number} onChange={(e) => setForm((current) => ({ ...current, index_number: e.target.value }))} placeholder="e.g. FEC-001" required /></Field>
                <Field label="Student date of birth" required><Input type="date" value={form.date_of_birth} onChange={(e) => setForm((current) => ({ ...current, date_of_birth: e.target.value }))} required /></Field>
              </div>
              <Field label="Registered guardian phone" required hint="Must match the phone number recorded by the school."><Input type="tel" value={form.guardian_phone} onChange={(e) => setForm((current) => ({ ...current, guardian_phone: e.target.value }))} placeholder="0244 123 456" required /></Field>
              {error ? <Banner tone="danger">{error}</Banner> : null}
              <button type="submit" className="btn-primary w-full" disabled={busy || !form.school_id}>{busy ? <Spinner /> : <ShieldCheck className="size-4" />}{busy ? 'Signing in…' : 'Sign in to parent portal'}</button>
              <p className="text-center text-xs leading-relaxed text-zinc-500">No account is created and no guardian password is stored on this device. The school can withdraw access by changing the guardian permission.</p>
            </form>
          </Card>
        ) : (
          <>
            <div className="no-print mb-5 flex flex-wrap items-center justify-between gap-3">
              <div><p className="text-sm text-zinc-500">Signed in as</p><p className="font-semibold">{history?.student?.guardian_name || session.student?.guardian_name || 'Guardian'} · {history?.student?.name || session.student?.name}</p></div>
              <Chip tone="green"><ShieldCheck className="size-3.5" />Guardian verified</Chip>
            </div>
            {error ? <Banner tone="danger" className="no-print mb-5">{error}</Banner> : null}

            <div className="no-print mb-6 grid gap-4 lg:grid-cols-2">
              <Card className="p-5">
                <h2 className="flex items-center gap-2 font-display text-xl font-bold"><History className="size-5 text-brand-700" />Previous terms</h2>
                <p className="mt-1 text-sm text-zinc-500">Choose a term to open its report card.</p>
                <div className="mt-4 space-y-2">
                  {(history?.history || []).map((item) => (
                    <button key={item.term_id} type="button" onClick={() => openTerm(item.term_id)} disabled={!item.has_result || busy}
                      className={`w-full rounded-xl border p-3 text-left transition ${selectedTerm === item.term_id ? 'border-brand-500 bg-brand-50 dark:bg-brand-500/10' : 'border-cream-300 hover:border-brand-300 dark:border-zinc-700'} disabled:cursor-not-allowed disabled:opacity-50`}>
                      <span className="block text-sm font-semibold">{item.term_name} · {item.year_name || 'Year not set'}</span>
                      <span className="mt-1 block text-xs text-zinc-500">{item.has_result ? 'Report card available' : 'No scores published yet'}</span>
                    </button>
                  ))}
                  {history && !(history.history || []).length ? <p className="text-sm text-zinc-500">No terms are enrolled for this student yet.</p> : null}
                </div>
              </Card>
              <Card className="p-5">
                <h2 className="flex items-center gap-2 font-display text-xl font-bold"><Receipt className="size-5 text-brand-700" />Fee receipts</h2>
                <p className="mt-1 text-sm text-zinc-500">Download or print a receipt for each term with payments.</p>
                <div className="mt-4 space-y-2">
                  {receipts.map((receipt) => (
                    <button key={receipt.id} type="button" onClick={() => { setSelectedReceipt(receipt); setReport(null); }} className={`w-full rounded-xl border p-3 text-left ${visibleReceipt?.id === receipt.id ? 'border-brand-500 bg-brand-50 dark:bg-brand-500/10' : 'border-cream-300 dark:border-zinc-700'}`}>
                      <span className="block text-sm font-semibold">{receipt.term_name} · {receipt.year_name || 'Year not set'}</span>
                      <span className="mt-1 block text-xs text-zinc-500">{receipt.payments.length} payment{receipt.payments.length === 1 ? '' : 's'} · {formatMoney(receipt.total_paid)} paid</span>
                    </button>
                  ))}
                  {!receipts.length ? <p className="text-sm text-zinc-500">No fee receipts are available yet.</p> : null}
                </div>
              </Card>
            </div>

            {report ? <ReportCard data={report} onPrint={() => print('report')} /> : null}
            {visibleReceipt ? <FeeReceipt receipt={visibleReceipt} onPrint={() => print('receipts')} /> : null}
          </>
        )}
      </main>
    </div>
  );
}

function ReportCard({ data, onPrint }) {
  const result = data.result;
  return (
    <section id="parent-report" className="card mb-6 overflow-hidden p-0" aria-label="Parent report card">
      <div className="bg-brand-800 px-5 py-4 text-white dark:bg-brand-900">
        <div className="flex items-center gap-3">
          {data.school.logo ? <img src={data.school.logo} alt="" className="size-12 rounded-xl bg-white object-cover" /> : <SchoolIcon className="size-8" />}
          <div><p className="font-display text-lg font-bold">{data.school.name}</p><p className="text-xs text-brand-100">{[data.school.address, data.school.phone].filter(Boolean).join(' · ')}</p></div>
        </div>
      </div>
      <div className="p-5">
        <div className="no-print mb-4 flex justify-end"><button type="button" className="btn-secondary" onClick={onPrint}><Printer className="size-4" />Print / save as PDF</button></div>
        <div className="mb-4 flex flex-wrap items-end justify-between gap-3">
          <div><h2 className="font-display text-xl font-bold">{data.student.name}</h2><p className="text-sm text-zinc-500">{[data.class_name, data.year_name, `Index No. ${data.student.index_number}`].filter(Boolean).join(' · ')}</p></div>
          <div className="text-right"><p className="font-semibold">{data.term.name}</p><p className="text-xs text-zinc-500">{data.year_name}</p></div>
        </div>
        {result?.subjects?.length ? (
          <>
            <div className="overflow-x-auto"><table className="w-full text-sm"><thead><tr className="bg-cream-100 text-left dark:bg-zinc-800"><th className="px-3 py-2">Subject</th><th className="px-2 py-2 text-center">Class</th><th className="px-2 py-2 text-center">Exam</th><th className="px-2 py-2 text-center">Total</th><th className="px-2 py-2 text-center">Grade</th><th className="px-2 py-2">Remark</th></tr></thead><tbody className="divide-y divide-cream-300/70 dark:divide-zinc-800">{result.subjects.map((subject) => <tr key={subject.subject_id}><td className="px-3 py-2 font-medium">{subject.name}</td><td className="px-2 py-2 text-center">{subject.class_score ?? '—'}</td><td className="px-2 py-2 text-center">{subject.exam_score ?? '—'}</td><td className="px-2 py-2 text-center font-bold">{subject.total ?? '—'}</td><td className="px-2 py-2 text-center">{subject.grade || '—'}</td><td className="px-2 py-2">{subject.remark || '—'}</td></tr>)}</tbody></table></div>
            <div className="mt-4 grid grid-cols-2 gap-3 sm:grid-cols-4">
              <Summary label="Average" value={result.average != null ? result.average.toFixed(1) : '—'} />
              <Summary label="Position" value={result.position != null ? ord(result.position) : '—'} />
              <Summary label="Grade" value={result.grade || '—'} />
              <Summary label="Attendance" value={data.attendance?.total ? `${(data.attendance.present || 0) + (data.attendance.late || 0)}/${data.attendance.total}` : '—'} />
            </div>
            {data.comment ? <div className="mt-4 space-y-2 text-sm">{data.comment.conduct ? <p><strong>Conduct:</strong> {data.comment.conduct}</p> : null}{data.comment.teacher_comment ? <p><strong>Class teacher:</strong> {data.comment.teacher_comment}</p> : null}{data.comment.headteacher_comment ? <p><strong>Headteacher:</strong> {data.comment.headteacher_comment}</p> : null}</div> : null}
          </>
        ) : <p className="rounded-xl bg-cream-100 p-4 text-sm dark:bg-zinc-800">No scores have been published for this term yet.</p>}
      </div>
    </section>
  );
}

function Summary({ label, value }) {
  return <div className="rounded-xl bg-cream-100 p-3 text-center dark:bg-zinc-800"><p className="text-[11px] font-semibold uppercase tracking-wide text-zinc-500">{label}</p><p className="font-display text-2xl font-bold text-brand-900 dark:text-brand-100">{value}</p></div>;
}

function FeeReceipt({ receipt, onPrint }) {
  return (
    <section id="parent-receipts" className="card mb-6 overflow-hidden p-0" aria-label="Parent fee receipt">
      <div className="border-b border-cream-300 p-5 dark:border-zinc-700">
        <div className="no-print mb-4 flex justify-end"><button type="button" className="btn-secondary" onClick={onPrint}><Printer className="size-4" />Print / save as PDF</button></div>
        <h2 className="flex items-center gap-2 font-display text-xl font-bold"><Receipt className="size-5" />Fee receipt</h2>
        <p className="mt-1 text-sm text-zinc-500">{receipt.school?.name} · {receipt.student?.name}</p>
        <p className="mt-2 text-sm font-semibold">{receipt.term_name} · {receipt.year_name || 'Year not set'}</p>
      </div>
      <div className="p-5">
        <div className="overflow-x-auto"><table className="w-full text-sm"><thead><tr className="text-left text-xs text-zinc-500"><th className="py-2">Date</th><th>Receipt</th><th>Method</th><th className="text-right">Amount</th></tr></thead><tbody className="divide-y divide-cream-200 dark:divide-zinc-800">{receipt.payments.map((payment) => <tr key={payment.id}><td className="py-2">{payment.paid_on || '—'}</td><td className="py-2 font-mono text-xs">{payment.receipt_number || payment.id.slice(0, 8)}</td><td className="py-2">{PAYMENT_METHOD_LABELS[payment.method] || payment.method || '—'}</td><td className="py-2 text-right font-semibold">{formatMoney(payment.amount)}</td></tr>)}</tbody></table></div>
        <div className="mt-4 flex flex-wrap justify-end gap-6 text-sm"><p>Total paid: <strong>{formatMoney(receipt.total_paid)}</strong></p><p>Balance: <strong>{formatMoney(receipt.balance)}</strong></p></div>
      </div>
    </section>
  );
}
