// Dashboard: quick snapshot of the school with role-aware shortcuts.
import { useMemo } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { useLiveQuery } from 'dexie-react-hooks';
import {
  GraduationCap, Layers, Users, Wallet, TrendingUp, CalendarCheck, ClipboardList, FileText,
  MessageSquareText, Settings, Sparkles, ArrowRight, AlertTriangle, CheckCircle2, Clock,
} from 'lucide-react';
import { useApp } from '../ui/context.js';
import { useT } from '../ui/usePrefs.js';
import { db } from '../db/db.js';
import { Card, Stat, Chip, Banner, EmptyState, cx } from '../ui/kit.jsx';
import { currentYear, yearClasses, yearTerms, sortedBy, sum } from '../db/useLive.js';
import { formatMoney, collectionSummary, structureTotal } from '../lib/calc/fees.js';
import { attendanceTotals, todayISO } from '../lib/calc/attendance.js';
import { getSetting } from '../db/repo.js';
import ResultsReadyBanner from '../ui/ResultsReadyBanner.jsx';

export default function Dashboard() {
  const { user, school, role, online, syncState } = useApp();
  const { t } = useT();
  const navigate = useNavigate();
  const schoolId = school?.id;

  const data = useLiveQuery(async () => {
    if (!schoolId) return null;
    const [years, terms, classes, users, students, enrollments, payments, feeStructures, attendance, setupDone, settings] = await Promise.all([
      db.academicYears.where('school_id').equals(schoolId).toArray(),
      db.terms.toArray(),
      db.classes.where('school_id').equals(schoolId).toArray(),
      db.users.where('school_id').equals(schoolId).toArray(),
      db.students.where('school_id').equals(schoolId).toArray(),
      db.enrollments.where('school_id').equals(schoolId).toArray(),
      db.payments.where('school_id').equals(schoolId).toArray(),
      db.feeStructures.where('school_id').equals(schoolId).toArray(),
      db.attendance.where('school_id').equals(schoolId).toArray(),
      getSetting(schoolId, 'setup_complete', false),
      db.settings.get(`${schoolId}:setup`),
    ]);
    const live = (rows) => rows.filter((r) => !r.deleted_at);
    const year = currentYear(live(years));
    const yearTermList = year ? sortedBy(live(terms).filter((tm) => tm.year_id === year.id), 'number') : [];
    const today = todayISO();
    const currentTerm = yearTermList.find((tm) => tm.start_date && tm.end_date && today >= tm.start_date && today <= tm.end_date) || yearTermList[0] || null;
    return {
      years: live(years), year, terms: yearTermList, currentTerm,
      classes: live(classes), users: live(users), students: live(students), enrollments: live(enrollments),
      payments: live(payments), feeStructures: live(feeStructures), attendance: live(attendance),
      setupDone,
    };
  }, [schoolId]);

  // Fee summary for the current term. Must be declared before any early return: hooks
  // cannot run conditionally, or React throws when the first live-query result arrives.
  const currentTerm = data?.currentTerm || null;
  const yearId = data?.year?.id;
  const feeStructures = data?.feeStructures;
  const enrollments = data?.enrollments;
  const payments = data?.payments;
  const termFees = useMemo(() => {
    if (!currentTerm || !feeStructures || !enrollments || !payments) return null;
    const structures = feeStructures.filter((f) => f.term_id === currentTerm.id);
    if (structures.length === 0) return null;
    const byClass = new Map(structures.map((f) => [f.class_id, f]));
    const termEnroll = enrollments.filter((e) => e.year_id === yearId);
    const rows = termEnroll.map((e) => {
      const structure = byClass.get(e.class_id);
      const due = structure ? structureTotal(structure) : 0;
      const paid = payments.filter((p) => p.student_id === e.student_id && p.term_id === currentTerm.id).reduce((a, p) => a + Number(p.amount || 0), 0);
      return { due, paid };
    }).filter((r) => r.due > 0);
    return collectionSummary(rows);
  }, [currentTerm, feeStructures, enrollments, payments, yearId]);

  if (!data) return null;
  const { year, terms, classes, users, students, attendance, setupDone } = data;
  const cls = yearClasses(classes, year?.id);
  const teachers = users.filter((u) => ['class_teacher', 'subject_teacher'].includes(u.role) && u.active !== false);
  const activeStudents = students.filter((s) => s.status !== 'completed' && s.status !== 'left');

  // My classes (for class teacher / subject teachers)
  const myClassIds = new Set();
  if (role === 'class_teacher') {
    cls.filter((c) => c.class_teacher_id === user.id).forEach((c) => myClassIds.add(c.id));
  }

  const todayAttendance = attendance.filter((a) => a.date === todayISO());
  const todayTotals = attendanceTotals(todayAttendance);

  const hour = new Date().getHours();
  const greeting = hour < 12 ? 'Good morning' : hour < 17 ? 'Good afternoon' : 'Good evening';

  if (!setupDone && ['school_admin', 'headteacher'].includes(role)) {
    return (
      <div className="mx-auto max-w-2xl">
        <Card className="overflow-hidden">
          <div className="bg-brand-800 px-6 py-8 text-white dark:bg-brand-950">
            <Sparkles className="size-7 text-gold-300" />
            <h1 className="mt-3 font-display text-2xl font-semibold">{greeting}, {user.name.split(' ')[0]}</h1>
            <p className="mt-1 text-brand-100/90">Welcome to METPORTAL. Let&apos;s set up {school?.name} in a few quick steps: year, classes, subjects and grading.</p>
          </div>
          <div className="flex flex-wrap items-center justify-between gap-3 p-5">
            <div className="text-sm text-zinc-600 dark:text-zinc-300">You can change everything later in Settings.</div>
            <Link to="/setup" className="btn-gold">Start setup <ArrowRight className="size-4" /></Link>
          </div>
        </Card>
      </div>
    );
  }

  const shortcuts = [
    { to: '/results', label: 'Enter scores', icon: ClipboardList, show: ['school_admin', 'headteacher', 'class_teacher', 'subject_teacher'].includes(role), tone: 'bg-brand-700 text-white' },
    { to: '/attendance', label: 'Take attendance', icon: CalendarCheck, show: ['school_admin', 'headteacher', 'class_teacher'].includes(role), tone: 'bg-gold-400 text-brand-950' },
    { to: '/fees', label: 'Record fee payment', icon: Wallet, show: ['school_admin', 'headteacher', 'accountant'].includes(role), tone: 'bg-sky-600 text-white' },
    { to: '/reports', label: 'Print report cards', icon: FileText, show: ['school_admin', 'headteacher', 'class_teacher'].includes(role), tone: 'bg-violet-600 text-white' },
    { to: '/messages', label: 'Message parents', icon: MessageSquareText, show: ['school_admin', 'headteacher', 'class_teacher', 'accountant'].includes(role), tone: 'bg-zinc-800 text-white dark:bg-zinc-700' },
    { to: '/settings', label: 'School settings', icon: Settings, show: ['school_admin', 'headteacher'].includes(role), tone: 'bg-zinc-200 text-zinc-800 dark:bg-zinc-700 dark:text-zinc-100' },
  ].filter((s) => s.show);

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <p className="text-sm font-medium text-gold-700 dark:text-gold-400">{greeting}</p>
          <h1 className="font-display text-3xl font-semibold text-brand-950 dark:text-white">{user.name}</h1>
          <p className="mt-1 text-sm text-zinc-500 dark:text-zinc-400">
            {school?.name} · {year ? `${year.name}` : 'No academic year yet'}{currentTerm ? ` · ${currentTerm.name}` : ''}
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          {year && currentTerm && ['school_admin', 'headteacher'].includes(role) ? (
            <Chip tone={currentTerm.locked ? 'gold' : 'green'} icon={currentTerm.locked ? Clock : CheckCircle2}>
              {currentTerm.name} {currentTerm.locked ? 'locked' : 'open'}
            </Chip>
          ) : null}
          {!online ? <Chip tone="zinc" icon={AlertTriangle}>Offline — changes save on this device</Chip> : null}
        </div>
      </div>

      {!year ? (
        <Banner tone="warning" title="No academic year set up yet" action={<Link to="/settings" className="btn-secondary btn-sm">Open settings</Link>}>
          Create a year and its three terms in Settings → Years, terms &amp; classes.
        </Banner>
      ) : null}

      {role === 'class_teacher' && myClassIds.size === 0 ? (
        <Banner tone="info" title="No class assigned to you yet">Ask the school admin to assign you as class teacher for your class in Settings → Teachers &amp; staff.</Banner>
      ) : null}

      <ResultsReadyBanner school={school} role={role} />

      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Stat label={t('dashboard.students')} value={activeStudents.length} icon={GraduationCap} tone="green" sub={`${enrollments.filter((e) => e.year_id === year?.id).length} enrolled this year`} />
        <Stat label={t('dashboard.classes')} value={cls.length} icon={Layers} tone="gold" sub={cls.length ? `${cls[0]?.name} – ${cls[cls.length - 1]?.name}` : '—'} />
        {['school_admin', 'headteacher'].includes(role) ? (
          <Stat label={t('dashboard.teachers')} value={teachers.length} icon={Users} tone="blue" sub={`${users.filter((u) => u.role === 'class_teacher').length} class teachers`} />
        ) : (
          <Stat label="My classes" value={myClassIds.size || (role === 'subject_teacher' ? '—' : 0)} icon={Users} tone="blue" />
        )}
        {['school_admin', 'headteacher', 'accountant'].includes(role) ? (
          <Stat label={t('dashboard.feesCollected')} value={termFees ? formatMoney(termFees.collected, { compact: true }) : '—'} icon={Wallet} tone="blue"
            sub={termFees ? `${termFees.rate}% of ${formatMoney(termFees.expected, { compact: true })}` : 'No fee structure yet'} />
        ) : (
          <Stat label="Attendance today" value={todayTotals.total ? `${todayTotals.presentRate}%` : '—'} icon={CalendarCheck} tone="gold" sub={`${todayTotals.present + todayTotals.late}/${todayTotals.total} present`} />
        )}
      </div>

      {shortcuts.length > 0 ? (
        <div>
          <h2 className="mb-3 text-sm font-semibold uppercase tracking-wide text-zinc-500 dark:text-zinc-400">Quick actions</h2>
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-6">
            {shortcuts.map((s) => (
              <button key={s.to} type="button" onClick={() => navigate(s.to)}
                className="card group flex cursor-pointer flex-col items-start gap-3 p-3.5 text-left transition hover:-translate-y-0.5 hover:shadow-pop">
                <span className={cx('flex size-10 items-center justify-center rounded-xl', s.tone)}><s.icon className="size-5" /></span>
                <span className="text-[13px] font-semibold leading-tight text-zinc-800 dark:text-zinc-100">{s.label}</span>
              </button>
            ))}
          </div>
        </div>
      ) : null}

      <div className="grid gap-5 lg:grid-cols-2">
        <Card>
          <div className="card-header flex flex-wrap items-center justify-between gap-2 px-5 py-4">
            <div>
              <h2 className="text-base font-semibold text-zinc-900 dark:text-zinc-100">This term</h2>
              <p className="text-[13px] text-zinc-500 dark:text-zinc-400">{year?.name} · {currentTerm?.name || 'no term'}</p>
            </div>
            <Link to="/analytics" className="btn-ghost btn-sm">Analytics <ArrowRight className="size-4" /></Link>
          </div>
          <div className="space-y-3 px-5 pb-5">
            {terms.length > 0 ? (
              <div className="grid grid-cols-3 gap-2">
                {terms.map((tm) => (
                  <div key={tm.id} className={cx('rounded-xl px-3 py-2.5 text-center', currentTerm?.id === tm.id ? 'bg-brand-700 text-white dark:bg-brand-500 dark:text-brand-950' : 'bg-cream-200/70 text-zinc-600 dark:bg-zinc-800 dark:text-zinc-300')}>
                    <p className="text-sm font-semibold">{tm.name}</p>
                    <p className={cx('text-[11px]', currentTerm?.id === tm.id ? 'opacity-80' : 'opacity-70')}>{tm.locked ? 'Locked' : 'Open'}</p>
                  </div>
                ))}
              </div>
            ) : <p className="text-sm text-zinc-500">No terms yet.</p>}
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl bg-cream-100 px-4 py-3 dark:bg-zinc-800/60">
              <div className="flex items-center gap-2 text-sm text-zinc-600 dark:text-zinc-300"><CalendarCheck className="size-4" />Attendance recorded today</div>
              <span className="text-sm font-semibold text-zinc-800 dark:text-zinc-100">{todayTotals.total ? `${todayTotals.present + todayTotals.late} present · ${todayTotals.absent} absent` : 'Not taken yet'}</span>
            </div>
          </div>
        </Card>

        <Card>
          <div className="card-header flex flex-wrap items-center justify-between gap-2 px-5 py-4">
            <div>
              <h2 className="text-base font-semibold text-zinc-900 dark:text-zinc-100">{t('dashboard.feesCollected')}</h2>
              <p className="text-[13px] text-zinc-500 dark:text-zinc-400">{currentTerm?.name || 'No term'}</p>
            </div>
            <Link to="/fees" className="btn-ghost btn-sm">Fees <ArrowRight className="size-4" /></Link>
          </div>
          <div className="px-5 pb-5">
            {termFees ? (
              <>
                <div className="flex flex-wrap items-end justify-between gap-2">
                  <p className="text-2xl font-bold text-zinc-900 dark:text-zinc-50 tabular-nums">{formatMoney(termFees.collected)}</p>
                  <p className="text-sm text-zinc-500">of {formatMoney(termFees.expected)}</p>
                </div>
                <div className="mt-3 h-2.5 overflow-hidden rounded-full bg-cream-200 dark:bg-zinc-800">
                  <div className="h-full rounded-full bg-brand-600 dark:bg-brand-400" style={{ width: `${Math.min(100, termFees.rate)}%` }} />
                </div>
                <div className="mt-2 flex justify-between text-xs text-zinc-500 dark:text-zinc-400">
                  <span>{termFees.rate}% collected</span>
                  <span>{formatMoney(termFees.outstanding)} outstanding</span>
                </div>
              </>
            ) : (
              <EmptyState icon={Wallet} title="No fee structure yet" hint="Create the term's fee structure in Fees → Fee structure to start tracking payments." className="!py-6" />
            )}
          </div>
        </Card>
      </div>

      {syncState.lastResult && !syncState.lastResult.ok && online ? (
        <Banner tone="warning" title="Last sync did not complete">{syncState.lastResult.error || 'Check your connection and try again.'} <Link to="/sync" className="font-semibold underline">Open Sync</Link></Banner>
      ) : null}
    </div>
  );
}
