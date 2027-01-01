// Fees: fee structure per class & term, payments (cash/MoMo) with printable receipts,
// arrears and the debtors list.
import { useEffect, useMemo, useState } from 'react';
import { createPortal } from 'react-dom';
import { useLiveQuery } from 'dexie-react-hooks';
import {
  Wallet, Plus, Trash2, Receipt, Users, HandCoins, Search, Phone, Printer, Pencil, TrendingDown, CheckCircle2, AlertCircle,
} from 'lucide-react';
import { useApp } from '../ui/context.js';
import {
  PageHeader, Card, CardHeader, Field, Input, Select, Textarea, Chip, Spinner, Banner, EmptyState,
  Tabs, Modal, ConfirmDialog, SearchInput, toast, cx, Stat, Switch,
} from '../ui/kit.jsx';
import { useRows, currentYear, yearClasses, yearTerms, sortedBy, loadClassStudents } from '../db/useLive.js';
import { db } from '../db/db.js';
import { saveFeeStructure, deleteFeeStructure, recordPayment, deletePayment } from '../db/ops.js';
import { structureTotal, arrearsFor, debtors, collectionSummary, formatMoney, parseMoneyToPesewas, amountDue } from '../lib/calc/fees.js';
import { PAYMENT_METHODS, PAYMENT_METHOD_LABELS, TERM_NUMBERS } from '../../shared/constants.js';
import { formatDate } from '../lib/calc/attendance.js';

const DEFAULT_ITEMS = () => [
  { name: 'Tuition', amount: '' },
  { name: 'Examination', amount: '' },
  { name: 'PTA', amount: '' },
];

export default function Fees() {
  const { school, user, role, canWrite } = useApp();
  const schoolId = school?.id;
  const years = useRows('academicYears');
  const terms = useRows('terms');
  const classes = useRows('classes');
  const year = currentYear(years);
  const cls = yearClasses(classes, year?.id);
  const yearTermList = yearTerms(terms, year?.id);
  const [tab, setTab] = useState('payments');
  const [termId, setTermId] = useState('');
  useEffect(() => { if (!termId && yearTermList.length) setTermId((yearTermList.find((t) => !t.locked) || yearTermList[0]).id); }, [yearTermList, termId]);
  const term = yearTermList.find((t) => t.id === termId);

  if (!year) return (<div><PageHeader title="Fees" icon={Wallet} /><Card><EmptyState icon={Wallet} title="No academic year yet" hint="Set up the year, terms and classes in Settings first." /></Card></div>);

  return (
    <div>
      <PageHeader title="Fees" icon={Wallet} subtitle={`${year.name} · fee structures, payments, receipts, arrears and debtors`} />
      <div className="mb-4 grid gap-3 sm:grid-cols-3">
        <Field label="Term">
          <Select value={termId} onChange={(e) => setTermId(e.target.value)}>
            {yearTermList.map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}
          </Select>
        </Field>
      </div>
      <Tabs className="mb-4" value={tab} onChange={setTab} tabs={[
        { id: 'payments', label: 'Payments & balances', icon: HandCoins },
        { id: 'debtors', label: 'Debtors', icon: TrendingDown },
        { id: 'structures', label: 'Fee structure', icon: Wallet },
      ]} />
      {tab === 'payments' ? <PaymentsTab school={school} user={user} year={year} term={term} classes={cls} canWrite={canWrite} /> : null}
      {tab === 'debtors' ? <DebtorsTab school={school} year={year} term={term} classes={cls} /> : null}
      {tab === 'structures' ? <StructuresTab schoolId={schoolId} year={year} term={term} classes={cls} canWrite={canWrite} /> : null}
    </div>
  );
}

/** Load per-student fee state for a term: students, class names, structures, payments. */
export function useFeeData(schoolId, yearId, termId) {
  return useLiveQuery(async () => {
    if (!schoolId || !yearId || !termId) return null;
    const [students, enrollments, classes, structures, payments, settings] = await Promise.all([
      db.students.where('school_id').equals(schoolId).toArray(),
      db.enrollments.where('school_id').equals(schoolId).toArray(),
      db.classes.where('school_id').equals(schoolId).toArray(),
      db.feeStructures.where('school_id').equals(schoolId).toArray(),
      db.payments.where('school_id').equals(schoolId).toArray(),
      db.settings.get(`${schoolId}:fee_discounts`),
    ]);
    const liveStudents = students.filter((s) => !s.deleted_at);
    const enroll = enrollments.filter((e) => !e.deleted_at && e.year_id === yearId);
    const klass = new Map(classes.filter((c) => !c.deleted_at).map((c) => [c.id, c]));
    const structByClass = new Map(structures.filter((f) => !f.deleted_at && f.term_id === termId).map((f) => [f.class_id, f]));
    const termPayments = payments.filter((p) => !p.deleted_at && p.term_id === termId);
    const allPayments = payments.filter((p) => !p.deleted_at);
    const discounts = settings && !settings.deleted_at ? (settings.value || {}) : {};
    const rows = enroll.map((e) => {
      const student = liveStudents.find((s) => s.id === e.student_id);
      if (!student) return null;
      const structure = structByClass.get(e.class_id);
      const discount = Number(discounts[student.id] || 0);
      const due = structure ? amountDue(structure, discount) : 0;
      const studentPayments = allPayments.filter((p) => p.student_id === student.id);
      const paid = studentPayments.filter((p) => p.term_id === termId).reduce((a, p) => a + Number(p.amount || 0), 0);
      return { student, class_id: e.class_id, className: klass.get(e.class_id)?.name || '', structure, discount, due, paid, balance: due - paid, payments: studentPayments };
    }).filter(Boolean).sort((a, b) => a.className.localeCompare(b.className) || a.student.name.localeCompare(b.student.name));
    return { rows, structByClass, termPayments, allPayments, discounts, klass };
  }, [schoolId, yearId, termId]);
}

function PaymentsTab({ school, user, year, term, classes, canWrite }) {
  const data = useFeeData(school.id, year.id, term?.id);
  const [search, setSearch] = useState('');
  const [classFilter, setClassFilter] = useState('all');
  const [statusFilter, setStatusFilter] = useState('all');
  const [payFor, setPayFor] = useState(null);
  const [receipt, setReceipt] = useState(null);
  const [historyFor, setHistoryFor] = useState(null);

  const hasStructures = data && [...data.structByClass.values()].length > 0;
  const rows = useMemo(() => {
    if (!data) return [];
    const q = search.trim().toLowerCase();
    return data.rows.filter((r) => {
      if (classFilter !== 'all' && r.class_id !== classFilter) return false;
      if (statusFilter === 'paid' && !(r.due > 0 && r.balance <= 0)) return false;
      if (statusFilter === 'owing' && !(r.balance > 0)) return false;
      if (statusFilter === 'unbilled' && r.due > 0) return false;
      if (q && !`${r.student.name} ${r.student.index_number || ''} ${r.student.guardian_phone || ''}`.toLowerCase().includes(q)) return false;
      return true;
    });
  }, [data, search, classFilter, statusFilter]);

  const summary = useMemo(() => collectionSummary(data?.rows || []), [data]);
  const billingRows = (data?.rows || []).filter((r) => r.due > 0);

  if (!data) return <Card className="p-6"><Spinner /></Card>;
  if (term?.locked) return <Banner tone="warning" title={`${term.name} is locked`}>Unlock the term in Results to record or change payments.</Banner>;

  return (
    <div className="space-y-4">
      {!hasStructures ? (
        <Banner tone="warning" title="No fee structure for this term yet" action={<button type="button" className="btn-secondary btn-sm" onClick={() => document.querySelector('[role="tablist"] button:last-child')?.click()}>Set up fees</button>}>
          Create a fee structure per class (tuition, exam, PTA…) so balances can be tracked.
        </Banner>
      ) : null}

      {billingRows.length > 0 ? (
        <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
          <Stat label="Expected" value={formatMoney(summary.expected, { compact: true })} icon={Wallet} tone="zinc" sub={`${billingRows.length} students billed`} />
          <Stat label="Collected" value={formatMoney(summary.collected, { compact: true })} icon={HandCoins} tone="green" sub={`${summary.rate}% of expected`} />
          <Stat label="Outstanding" value={formatMoney(summary.outstanding, { compact: true })} icon={AlertCircle} tone="gold" sub={`${summary.fullyPaid} fully paid`} />
          <Stat label="Fully paid" value={`${summary.total ? Math.round((summary.fullyPaid / summary.total) * 100) : 0}%`} icon={CheckCircle2} tone="blue" sub={`${summary.total - summary.fullyPaid} still owing`} />
        </div>
      ) : null}

      <div className="flex flex-col gap-2 sm:flex-row">
        <SearchInput value={search} onChange={setSearch} placeholder="Search student, index no. or guardian phone…" className="flex-1" />
        <Select value={classFilter} onChange={(e) => setClassFilter(e.target.value)} className="sm:w-44">
          <option value="all">All classes</option>
          {classes.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
        </Select>
        <Select value={statusFilter} onChange={(e) => setStatusFilter(e.target.value)} className="sm:w-40">
          <option value="all">All students</option><option value="owing">Owing</option><option value="paid">Fully paid</option><option value="unbilled">Not billed</option>
        </Select>
      </div>

      <Card className="overflow-hidden">
        {rows.length === 0 ? <EmptyState icon={Users} title="No students match" hint="Enroll students in classes and set up the fee structure." /> : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[620px] text-sm">
              <thead className="bg-cream-100 dark:bg-zinc-800/70"><tr>
                <th className="table-head px-4 py-2.5">Student</th><th className="table-head px-3 py-2.5">Class</th>
                <th className="table-head px-3 py-2.5 text-right">Due</th><th className="table-head px-3 py-2.5 text-right">Paid</th>
                <th className="table-head px-3 py-2.5 text-right">Balance</th><th className="table-head px-3 py-2.5 text-right">Action</th>
              </tr></thead>
              <tbody className="divide-y divide-cream-300/70 dark:divide-zinc-800">
                {rows.map((r) => (
                  <tr key={r.student.id} className="hover:bg-cream-50/60 dark:hover:bg-zinc-800/30">
                    <td className="px-4 py-2">
                      <p className="font-medium text-zinc-800 dark:text-zinc-100">{r.student.name}</p>
                      {r.student.guardian_phone ? <p className="text-xs text-zinc-500">{r.student.guardian_phone}</p> : null}
                    </td>
                    <td className="px-3 py-2 text-zinc-500 dark:text-zinc-400">{r.className}</td>
                    <td className="px-3 py-2 text-right tabular-nums">{r.due > 0 ? formatMoney(r.due, { compact: true }) : <span className="text-zinc-400">—</span>}</td>
                    <td className="px-3 py-2 text-right tabular-nums">{formatMoney(r.paid, { compact: true })}</td>
                    <td className="px-3 py-2 text-right font-semibold tabular-nums">
                      {r.due <= 0 ? <span className="text-zinc-400">—</span> : r.balance > 0 ? <span className="text-red-600 dark:text-red-400">{formatMoney(r.balance, { compact: true })}</span> : r.balance < 0 ? <span className="text-sky-600 dark:text-sky-400">+{formatMoney(-r.balance, { compact: true })}</span> : <span className="text-brand-700 dark:text-brand-300">Paid</span>}
                    </td>
                    <td className="px-3 py-2 text-right">
                      <div className="flex justify-end gap-1">
                        <button type="button" className="btn-ghost btn-sm !px-2" onClick={() => setHistoryFor(r)} title="Payment history"><Receipt className="size-4" /></button>
                        {canWrite ? <button type="button" className="btn-primary btn-sm" onClick={() => setPayFor(r)}><Plus className="size-3.5" />Pay</button> : null}
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>

      {payFor ? <PaymentModal school={school} user={user} year={year} term={term} row={payFor} onClose={() => setPayFor(null)} onDone={(payment) => { setPayFor(null); setReceipt(payment); }} /> : null}
      {receipt ? <ReceiptModal payment={receipt} school={school} term={term} year={year} student={data.rows.find((r) => r.student.id === receipt.student_id)?.student} onClose={() => setReceipt(null)} /> : null}
      {historyFor ? <HistoryModal row={historyFor} school={school} term={term} onClose={() => setHistoryFor(null)} onPay={() => { const r = historyFor; setHistoryFor(null); setPayFor(r); }} onReceipt={(p) => { setHistoryFor(null); setReceipt(p); }} canWrite={canWrite} /> : null}
    </div>
  );
}

function PaymentModal({ school, user, year, term, row, onClose, onDone }) {
  const suggested = row.balance > 0 ? row.balance : 0;
  const [amount, setAmount] = useState(suggested ? String(suggested / 100) : '');
  const [method, setMethod] = useState('cash');
  const [reference, setReference] = useState('');
  const [paidOn, setPaidOn] = useState(new Date().toISOString().slice(0, 10));
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  async function submit(e) {
    e.preventDefault();
    const pesewas = parseMoneyToPesewas(amount);
    if (pesewas <= 0) { setError('Enter an amount greater than zero.'); return; }
    setBusy(true); setError('');
    try {
      const payment = await recordPayment(school.id, {
        student_id: row.student.id, year_id: year.id, term_id: term.id, amount: pesewas,
        method, reference, note, paid_on: paidOn, recorded_by: user.id, discount: row.discount ?? null,
      });
      toast(`${formatMoney(pesewas)} recorded for ${row.student.name}`);
      onDone(payment);
    } catch (err) { setError(err.message || 'Could not record payment.'); }
    finally { setBusy(false); }
  }

  return (
    <Modal open onClose={onClose} title="Record payment" subtitle={`${row.student.name} · ${row.className}`}>
      <form onSubmit={submit} className="space-y-4">
        {error ? <Banner tone="danger">{error}</Banner> : null}
        <div className="rounded-2xl bg-cream-100 p-4 dark:bg-zinc-800/60">
          <div className="grid grid-cols-1 gap-2 text-center text-sm sm:grid-cols-3">
            <div><p className="text-xs text-zinc-500">Due</p><p className="font-semibold">{formatMoney(row.due)}</p></div>
            <div><p className="text-xs text-zinc-500">Paid</p><p className="font-semibold">{formatMoney(row.paid)}</p></div>
            <div><p className="text-xs text-zinc-500">Balance</p><p className={cx('font-semibold', row.balance > 0 ? 'text-red-600 dark:text-red-400' : 'text-brand-700 dark:text-brand-300')}>{row.balance >= 0 ? formatMoney(row.balance) : `${formatMoney(-row.balance)} credit`}</p></div>
          </div>
        </div>
        <div className="grid gap-3 sm:grid-cols-2">
          <Field label="Amount (GH₵)" required>
            <Input autoFocus inputMode="decimal" value={amount} onChange={(e) => setAmount(e.target.value)} placeholder="e.g. 300" required />
          </Field>
          <Field label="Date paid">
            <Input type="date" value={paidOn} onChange={(e) => setPaidOn(e.target.value)} />
          </Field>
          <Field label="Method">
            <Select value={method} onChange={(e) => setMethod(e.target.value)}>
              {PAYMENT_METHODS.map((m) => <option key={m} value={m}>{PAYMENT_METHOD_LABELS[m]}</option>)}
            </Select>
          </Field>
          <Field label="Reference / MoMo ID" hint={method.startsWith('momo') ? 'MoMo transaction ID' : 'Optional'}>
            <Input value={reference} onChange={(e) => setReference(e.target.value)} placeholder="e.g. 1234567890" />
          </Field>
        </div>
        <Field label="Note" hint="Optional">
          <Textarea rows={2} value={note} onChange={(e) => setNote(e.target.value)} placeholder="e.g. Part payment for Term 1" />
        </Field>
        <div className="flex flex-wrap justify-end gap-2 pt-1">
          {row.balance > 0 ? <button type="button" className="btn-ghost btn-sm" onClick={() => setAmount(String(row.balance / 100))}>Full balance {formatMoney(row.balance, { compact: true })}</button> : null}
          <button type="button" className="btn-secondary" onClick={onClose} disabled={busy}>Cancel</button>
          <button type="submit" className="btn-primary" disabled={busy}>{busy ? <Spinner /> : null}Record payment</button>
        </div>
      </form>
    </Modal>
  );
}

function ReceiptModal({ payment, school, term, year, student, onClose }) {
  const payDate = payment.paid_on || payment.created_at?.slice(0, 10);
  return (
    <Modal open onClose={onClose} title="Receipt" size="sm"
      footer={<>
        <button type="button" className="btn-secondary" onClick={onClose}>Close</button>
        <button type="button" className="btn-primary" onClick={() => window.print()}><Printer className="size-4" />Print receipt</button>
      </>}>
      <div className="receipt-print rounded-2xl border-2 border-dashed border-brand-300 bg-white p-5 text-center text-black dark:border-brand-500/40">
        <div className="receipt-header flex items-center justify-center gap-3">
          {school.logo ? <img src={school.logo} alt="" className="size-12 object-contain" /> : null}
          <div className="text-left">
            <p className="font-display text-lg font-bold text-brand-800">{school.name}</p>
            {school.address ? <p className="text-xs text-zinc-600">{school.address}</p> : null}
          </div>
        </div>
        <p className="mt-3 inline-block rounded-full bg-brand-700 px-4 py-1 text-xs font-bold uppercase tracking-wider text-white">Payment Receipt</p>
        <p className="mt-2 font-mono text-sm font-bold">{payment.receipt_number}</p>
        <dl className="mt-4 space-y-1.5 text-left text-sm">
          <ReceiptRow label="Received from" value={student?.guardian_name || student?.name || '—'} />
          <ReceiptRow label="Student" value={student?.name || '—'} />
          <ReceiptRow label="Term" value={`${term?.name || ''} ${year?.name || ''}`} />
          <ReceiptRow label="Date" value={formatDate(payDate)} />
          <ReceiptRow label="Method" value={PAYMENT_METHOD_LABELS[payment.method] || payment.method} />
          {payment.reference ? <ReceiptRow label="Reference" value={payment.reference} /> : null}
        </dl>
        <div className="mt-4 rounded-xl bg-brand-700 px-4 py-3 text-white">
          <p className="text-xs uppercase tracking-wider opacity-80">Amount received</p>
          <p className="text-2xl font-bold tabular-nums">{formatMoney(payment.amount)}</p>
        </div>
        {payment.note ? <p className="mt-2 text-xs text-zinc-600">{payment.note}</p> : null}
        <div className="mt-6 flex justify-between gap-6 text-xs text-zinc-600">
          <span className="flex-1 border-t border-zinc-400 pt-1 text-center">Cashier</span>
          <span className="flex-1 border-t border-zinc-400 pt-1 text-center">Parent / Guardian</span>
        </div>
        <p className="mt-3 text-[10px] text-zinc-500">Keep this receipt safe. Thank you.</p>
      </div>
      <style>{`@media print { body * { visibility: hidden !important; } .receipt-print, .receipt-print * { visibility: visible !important; } .receipt-print { position: fixed; left: 0; top: 0; width: 100%; border: none !important; padding: 16mm !important; } }`}</style>
    </Modal>
  );
}

function ReceiptRow({ label, value }) {
  return (
    <div className="flex justify-between gap-3 border-b border-dotted border-zinc-300 pb-1">
      <dt className="text-zinc-500">{label}</dt><dd className="font-medium text-right">{value}</dd>
    </div>
  );
}

function HistoryModal({ row, school, term, onClose, onPay, onReceipt, canWrite }) {
  const payments = row.payments.filter((p) => p.term_id === term.id).sort((a, b) => String(b.created_at).localeCompare(String(a.created_at)));
  const [toDelete, setToDelete] = useState(null);
  const [busy, setBusy] = useState(false);
  return (
    <Modal open onClose={onClose} title={`Payment history`} subtitle={`${row.student.name} · ${term?.name}`} size="lg"
      footer={<>
        <button type="button" className="btn-secondary" onClick={onClose}>Close</button>
        {canWrite ? <button type="button" className="btn-primary" onClick={onPay}><Plus className="size-4" />Record payment</button> : null}
      </>}>
      <div className="mb-4 grid grid-cols-1 gap-2 text-center text-sm sm:grid-cols-3">
        <div className="rounded-xl bg-cream-100 p-2.5 dark:bg-zinc-800"><p className="text-xs text-zinc-500">Due</p><p className="font-semibold">{formatMoney(row.due)}</p></div>
        <div className="rounded-xl bg-cream-100 p-2.5 dark:bg-zinc-800"><p className="text-xs text-zinc-500">Paid</p><p className="font-semibold">{formatMoney(row.paid)}</p></div>
        <div className="rounded-xl bg-cream-100 p-2.5 dark:bg-zinc-800"><p className="text-xs text-zinc-500">Balance</p><p className="font-semibold">{formatMoney(row.balance)}</p></div>
      </div>
      {payments.length === 0 ? <p className="py-4 text-center text-sm text-zinc-500">No payments recorded this term.</p> : (
        <ul className="divide-y divide-cream-300 dark:divide-zinc-800">
          {payments.map((p) => (
            <li key={p.id} className="flex items-center gap-3 py-2.5">
              <div className="min-w-0 flex-1">
                <p className="text-sm font-semibold text-zinc-800 dark:text-zinc-100">{formatMoney(p.amount)} · {PAYMENT_METHOD_LABELS[p.method] || p.method}</p>
                <p className="text-xs text-zinc-500">{formatDate(p.paid_on || p.created_at?.slice(0, 10))} · {p.receipt_number}{p.reference ? ` · Ref ${p.reference}` : ''}</p>
              </div>
              <button type="button" className="btn-ghost btn-sm !px-2" onClick={() => onReceipt(p)} title="View receipt"><Receipt className="size-4" /></button>
              {canWrite ? <button type="button" className="btn-ghost btn-sm !px-2 text-red-600" onClick={() => setToDelete(p)} title="Delete payment"><Trash2 className="size-4" /></button> : null}
            </li>
          ))}
        </ul>
      )}
      <ConfirmDialog open={Boolean(toDelete)} onClose={() => setToDelete(null)} title="Delete payment?" tone="danger" confirmLabel="Delete" busy={busy}
        message={toDelete ? `${formatMoney(toDelete.amount)} (${toDelete.receipt_number}) will be removed and the balance will go up again.` : ''}
        onConfirm={async () => { setBusy(true); try { await deletePayment(toDelete.id); toast('Payment deleted'); setToDelete(null); onClose(); } catch (err) { toast(err.message, 'error'); } finally { setBusy(false); } }} />
    </Modal>
  );
}

function DebtorsTab({ school, year, term, classes }) {
  const data = useFeeData(school.id, year.id, term?.id);
  const [search, setSearch] = useState('');
  if (!data) return <Card className="p-6"><Spinner /></Card>;
  const list = debtors(data.rows.filter((r) => r.due > 0).map((r) => ({ student_id: r.student.id, name: r.student.name, className: r.className, guardian_phone: r.student.guardian_phone, due: r.due, paid: r.paid })))
    .filter((d) => !search || d.name.toLowerCase().includes(search.toLowerCase()));
  const totalOwed = list.reduce((a, d) => a + d.balance, 0);

  return (
    <div className="space-y-4">
      <Banner tone="info" title={`${list.length} debtor${list.length === 1 ? '' : 's'} · ${formatMoney(totalOwed)} outstanding`}>
        Call or message parents from here. Balances update automatically as payments are recorded.
      </Banner>
      <SearchInput value={search} onChange={setSearch} placeholder="Search debtors…" className="sm:max-w-sm" />
      <Card className="overflow-hidden">
        {list.length === 0 ? <EmptyState icon={CheckCircle2} title="No debtors" hint={term ? `Everyone has paid for ${term.name}.` : 'Pick a term to see debtors.'} /> : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[560px] text-sm">
              <thead className="bg-cream-100 dark:bg-zinc-800/70"><tr>
                <th className="table-head px-4 py-2.5">#</th><th className="table-head px-3 py-2.5">Student</th><th className="table-head px-3 py-2.5">Class</th>
                <th className="table-head px-3 py-2.5 text-right">Due</th><th className="table-head px-3 py-2.5 text-right">Paid</th><th className="table-head px-3 py-2.5 text-right">Owing</th><th className="table-head px-3 py-2.5" />
              </tr></thead>
              <tbody className="divide-y divide-cream-300/70 dark:divide-zinc-800">
                {list.map((d, i) => (
                  <tr key={d.student_id}>
                    <td className="px-4 py-2 text-zinc-400 tabular-nums">{i + 1}</td>
                    <td className="px-3 py-2 font-medium text-zinc-800 dark:text-zinc-100">{d.name}</td>
                    <td className="px-3 py-2 text-zinc-500">{d.className}</td>
                    <td className="px-3 py-2 text-right tabular-nums">{formatMoney(d.due, { compact: true })}</td>
                    <td className="px-3 py-2 text-right tabular-nums">{formatMoney(d.paid, { compact: true })}</td>
                    <td className="px-3 py-2 text-right font-bold tabular-nums text-red-600 dark:text-red-400">{formatMoney(d.balance, { compact: true })}</td>
                    <td className="px-3 py-2 text-right">
                      {d.guardian_phone ? <a href={`tel:${d.guardian_phone}`} className="btn-secondary btn-sm"><Phone className="size-3.5" />Call</a> : <span className="text-xs text-zinc-400">No phone</span>}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>
    </div>
  );
}

function StructuresTab({ schoolId, year, term, classes, canWrite }) {
  const structures = useRows('feeStructures', { term_id: term?.id });
  const [classId, setClassId] = useState(classes[0]?.id || '');
  const existing = (structures || []).find((f) => f.class_id === classId);
  const [items, setItems] = useState(DEFAULT_ITEMS());
  const [copyToAll, setCopyToAll] = useState(true);
  const [saving, setSaving] = useState(false);
  const [toDelete, setToDelete] = useState(null);

  useEffect(() => {
    if (!classId) return;
    if (existing) setItems(existing.items?.length ? existing.items.map((i) => ({ name: i.name, amount: String(i.amount / 100) })) : DEFAULT_ITEMS());
    else setItems(DEFAULT_ITEMS());
  }, [classId, existing?.id]);

  const total = items.reduce((a, i) => a + parseMoneyToPesewas(i.amount), 0);

  async function save(e) {
    e.preventDefault();
    setSaving(true);
    try {
      const clean = items.map((i) => ({ name: i.name, amount: parseMoneyToPesewas(i.amount) })).filter((i) => i.name.trim() && i.amount > 0);
      if (clean.length === 0) throw new Error('Add at least one fee item with an amount.');
      const targets = copyToAll ? classes.map((c) => c.id) : [classId];
      for (const cid of targets) {
        await saveFeeStructure(schoolId, { year_id: year.id, term_id: term.id, class_id: cid, name: `${term.name} fees`, items: clean });
      }
      toast(copyToAll ? `Fee structure saved for ${targets.length} classes` : 'Fee structure saved');
    } catch (err) { toast(err.message || 'Could not save fee structure', 'error'); }
    finally { setSaving(false); }
  }

  if (!term) return <Card className="p-6"><Spinner /></Card>;

  return (
    <div className="grid gap-5 lg:grid-cols-[1fr_320px]">
      <Card className="p-5">
        <CardHeader className="!border-0 !px-0 !pb-4" title={`Fee structure · ${term.name}`} subtitle="Amounts in GH₵. Each class can have its own structure." />
        <div className="mb-4 grid gap-3 sm:grid-cols-2">
          <Field label="Class to edit">
            <Select value={classId} onChange={(e) => setClassId(e.target.value)}>{classes.map((c) => <option key={c.id} value={c.id}>{c.name}{structures?.some((f) => f.class_id === c.id) ? ' ✓' : ''}</option>)}</Select>
          </Field>
          <div className="flex items-end">
            <div className="w-full rounded-xl bg-brand-700 px-4 py-2.5 text-white dark:bg-brand-500 dark:text-brand-950">
              <span className="text-xs uppercase tracking-wide opacity-80">Total per student</span>
              <p className="text-xl font-bold tabular-nums">{formatMoney(total)}</p>
            </div>
          </div>
        </div>
        <form onSubmit={save} className="space-y-2.5">
          {items.map((item, i) => (
            <div key={i} className="fee-item-row flex gap-2">
              <Input value={item.name} onChange={(e) => setItems((cur) => cur.map((x, j) => j === i ? { ...x, name: e.target.value } : x))} placeholder="Item name (e.g. Tuition)" disabled={!canWrite} aria-label={`Fee item ${i + 1} name`} />
              <div className="fee-item-amount relative w-36 shrink-0">
                <span className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-xs font-semibold text-zinc-400">GH₵</span>
                <Input inputMode="decimal" value={item.amount} onChange={(e) => setItems((cur) => cur.map((x, j) => j === i ? { ...x, amount: e.target.value } : x))} placeholder="0.00" className="pl-10 text-right tabular-nums" disabled={!canWrite} aria-label={`Fee item ${i + 1} amount`} />
              </div>
              <button type="button" className="rounded-xl p-2 text-zinc-400 hover:bg-red-50 hover:text-red-600 cursor-pointer" onClick={() => setItems((cur) => cur.filter((_, j) => j !== i))} disabled={!canWrite} aria-label="Remove item"><Trash2 className="size-4" /></button>
            </div>
          ))}
          <button type="button" className="btn-ghost btn-sm" onClick={() => setItems((cur) => [...cur, { name: '', amount: '' }])} disabled={!canWrite}><Plus className="size-4" />Add fee item</button>
          {canWrite ? (
            <div className="flex flex-wrap items-center justify-between gap-3 border-t border-cream-300/80 pt-4 dark:border-zinc-800">
              <label className="flex items-center gap-2 text-sm text-zinc-600 dark:text-zinc-300">
                <Switch checked={copyToAll} onChange={setCopyToAll} label="Apply to all classes" /> Apply to all classes
              </label>
              <button type="submit" className="btn-primary" disabled={saving}>{saving ? <Spinner /> : null}Save fee structure</button>
            </div>
          ) : null}
        </form>
      </Card>
      <div className="space-y-3">
        <h3 className="text-sm font-semibold uppercase tracking-wide text-zinc-500">Structures this term</h3>
        {classes.map((c) => {
          const f = (structures || []).find((x) => x.class_id === c.id);
          return (
            <Card key={c.id} className="p-4">
              <div className="flex items-center justify-between gap-2">
                <p className="font-semibold text-zinc-800 dark:text-zinc-100">{c.name}</p>
                {f ? <Chip tone="green">{formatMoney(structureTotal(f), { compact: true })}</Chip> : <Chip tone="zinc">Not set</Chip>}
              </div>
              {f ? (
                <>
                  <ul className="mt-2 space-y-0.5 text-xs text-zinc-500 dark:text-zinc-400">
                    {(f.items || []).map((i, idx) => <li key={idx} className="flex justify-between"><span>{i.name}</span><span className="tabular-nums">{formatMoney(i.amount, { compact: true })}</span></li>)}
                  </ul>
                  {canWrite ? (
                    <div className="mt-2 flex gap-1">
                      <button type="button" className="btn-ghost btn-sm" onClick={() => setClassId(c.id)}><Pencil className="size-3.5" />Edit</button>
                      <button type="button" className="btn-ghost btn-sm text-red-600" onClick={() => setToDelete(f)}><Trash2 className="size-3.5" />Remove</button>
                    </div>
                  ) : null}
                </>
              ) : null}
            </Card>
          );
        })}
      </div>
      <ConfirmDialog open={Boolean(toDelete)} onClose={() => setToDelete(null)} title="Remove fee structure?" tone="danger" confirmLabel="Remove" busy={saving}
        message="Students in this class will show no amount due for this term until you set a structure again. Payments already recorded are kept."
        onConfirm={async () => { setSaving(true); try { await deleteFeeStructure(toDelete.id); toast('Fee structure removed'); setToDelete(null); } catch (err) { toast(err.message, 'error'); } finally { setSaving(false); } }} />
    </div>
  );
}
