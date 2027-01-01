// Attendance: daily register and term totals per class.
import { useEffect, useMemo, useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { CalendarCheck, Check, X, Clock, FileHeart, Users, ChevronLeft, ChevronRight, Save } from 'lucide-react';
import { useApp } from '../ui/context.js';
import {
  PageHeader, Card, CardHeader, Field, Select, Input, Chip, Spinner, Banner, EmptyState, Tabs, toast, cx,
} from '../ui/kit.jsx';
import { useRows, currentYear, yearClasses, yearTerms, loadClassStudents } from '../db/useLive.js';
import { db } from '../db/db.js';
import { markAttendance, markClassAttendance, loadRegister, loadTermAttendance } from '../db/ops.js';
import { attendanceTotals, todayISO, ATTENDANCE_STATUSES, formatDate } from '../lib/calc/attendance.js';
import { StudentAvatar } from './Students.jsx';

const STATUS_META = {
  present: { label: 'Present', icon: Check, tone: 'green', btn: 'bg-brand-600 text-white border-brand-600', soft: 'border-brand-300 bg-brand-50 text-brand-800 dark:border-brand-500/40 dark:bg-brand-500/10 dark:text-brand-200' },
  absent: { label: 'Absent', icon: X, tone: 'red', btn: 'bg-red-600 text-white border-red-600', soft: 'border-red-300 bg-red-50 text-red-700 dark:border-red-500/40 dark:bg-red-500/10 dark:text-red-300' },
  late: { label: 'Late', icon: Clock, tone: 'gold', btn: 'bg-gold-500 text-brand-950 border-gold-500', soft: 'border-gold-300 bg-gold-50 text-gold-800 dark:border-gold-500/40 dark:bg-gold-500/10 dark:text-gold-200' },
  excused: { label: 'Excused', icon: FileHeart, tone: 'blue', btn: 'bg-sky-600 text-white border-sky-600', soft: 'border-sky-300 bg-sky-50 text-sky-800 dark:border-sky-500/40 dark:bg-sky-500/10 dark:text-sky-200' },
};

export default function Attendance() {
  const { school, user, role, canWrite } = useApp();
  const schoolId = school?.id;
  const years = useRows('academicYears');
  const terms = useRows('terms');
  const classes = useRows('classes');
  const year = currentYear(years);
  const allClasses = yearClasses(classes, year?.id);
  const myClasses = role === 'class_teacher' ? allClasses.filter((c) => c.class_teacher_id === user.id) : allClasses;
  const yearTermList = yearTerms(terms, year?.id);

  const [tab, setTab] = useState('register');
  const [classId, setClassId] = useState('');
  const [termId, setTermId] = useState('');
  const [date, setDate] = useState(todayISO());

  useEffect(() => { if (!classId && myClasses.length) setClassId(myClasses[0].id); }, [myClasses, classId]);
  useEffect(() => { if (!termId && yearTermList.length) setTermId((yearTermList.find((t) => !t.locked) || yearTermList[0]).id); }, [yearTermList, termId]);

  const term = yearTermList.find((t) => t.id === termId);
  const locked = Boolean(term?.locked) || !canWrite;

  if (!year) return (<div><PageHeader title="Attendance" icon={CalendarCheck} /><Card><EmptyState icon={CalendarCheck} title="No academic year yet" hint="An admin needs to add classes in Settings first." /></Card></div>);
  if (myClasses.length === 0) {
    return (
      <div>
        <PageHeader title="Attendance" icon={CalendarCheck} />
        <Card><EmptyState icon={CalendarCheck} title="No classes to take attendance for" hint={role === 'class_teacher' ? 'Ask the admin to assign you a class in Settings → Teachers & staff.' : 'Add classes in Settings first.'} /></Card>
      </div>
    );
  }

  return (
    <div>
      <PageHeader title="Attendance" icon={CalendarCheck} subtitle={`${year.name}${term ? ` · ${term.name}` : ''}`} />
      <div className="mb-4 grid gap-3 sm:grid-cols-3">
        <Field label="Class">
          <Select value={classId} onChange={(e) => setClassId(e.target.value)}>
            {myClasses.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
          </Select>
        </Field>
        <Field label="Term">
          <Select value={termId} onChange={(e) => setTermId(e.target.value)}>
            {yearTermList.map((t) => <option key={t.id} value={t.id}>{t.name}{t.locked ? ' (locked)' : ''}</option>)}
          </Select>
        </Field>
        {tab === 'register' ? (
          <Field label="Date" hint="Pick today or a past day to correct it">
            <div className="flex gap-2">
              <button type="button" className="btn-secondary !px-2.5" onClick={() => setDate(shiftDate(date, -1))} aria-label="Previous day"><ChevronLeft className="size-4" /></button>
              <Input type="date" value={date} max={todayISO()} onChange={(e) => setDate(e.target.value || todayISO())} />
              <button type="button" className="btn-secondary !px-2.5" onClick={() => setDate(shiftDate(date, 1))} aria-label="Next day"><ChevronRight className="size-4" /></button>
            </div>
          </Field>
        ) : null}
      </div>

      {locked ? <Banner tone="warning" className="mb-4">This term is locked or you have read-only access. Attendance can be viewed but not changed.</Banner> : null}

      <Tabs className="mb-4" value={tab} onChange={setTab} tabs={[
        { id: 'register', label: 'Daily register', icon: CalendarCheck },
        { id: 'totals', label: 'Term totals', icon: Users },
      ]} />

      {tab === 'register' ? <Register schoolId={schoolId} classId={classId} termId={termId} date={date} locked={locked} /> : null}
      {tab === 'totals' ? <TermTotals classId={classId} termId={termId} term={term} /> : null}
    </div>
  );
}

function shiftDate(iso, days) {
  const [y, m, d] = iso.split('-').map(Number);
  const dt = new Date(y, m - 1, d + days);
  return todayISO(dt);
}

function Register({ schoolId, classId, termId, date, locked }) {
  const students = useLiveQuery(async () => {
    if (!classId) return [];
    const cls = await db.classes.get(classId);
    return loadClassStudents(classId, cls?.year_id);
  }, [classId]);
  const records = useLiveQuery(async () => (classId && date ? loadRegister({ class_id: classId, date }) : []), [classId, date]);
  const [busyId, setBusyId] = useState('');
  const [bulkBusy, setBulkBusy] = useState(false);

  const register = useMemo(() => {
    const byStudent = new Map((records || []).map((r) => [r.student_id, r]));
    return (students || []).map((s) => ({ student: s, status: byStudent.get(s.id)?.status || '' }));
  }, [students, records]);

  const totals = attendanceTotals((records || []).map((r) => ({ ...r, date })));
  const marked = register.filter((r) => r.status).length;

  async function setStatus(studentId, status) {
    if (locked) return;
    setBusyId(studentId);
    try { await markAttendance(schoolId, { term_id: termId, class_id: classId, student_id: studentId, date, status }); }
    catch (err) { toast(err.message || 'Could not save attendance', 'error'); }
    finally { setBusyId(''); }
  }

  async function markAll(status) {
    if (locked || !students?.length) return;
    setBulkBusy(true);
    try { await markClassAttendance(schoolId, { term_id: termId, class_id: classId, studentIds: students.map((s) => s.id), date, status }); toast(`Marked ${students.length} students ${STATUS_META[status].label.toLowerCase()}`); }
    catch (err) { toast(err.message || 'Could not save attendance', 'error'); }
    finally { setBulkBusy(false); }
  }

  if (!students) return <Card className="p-8 text-center"><Spinner /></Card>;
  if (students.length === 0) return <Card><EmptyState icon={Users} title="No students in this class" hint="Enroll students from the Students page." /></Card>;

  return (
    <Card className="overflow-hidden">
      <CardHeader title={formatDate(date)} subtitle={`${marked} of ${register.length} marked · ${totals.present} present · ${totals.absent} absent`}
        actions={!locked ? (
          <div className="flex gap-1.5">
            <button type="button" className="btn-secondary btn-sm" disabled={bulkBusy} onClick={() => markAll('present')}><Check className="size-4" />All present</button>
          </div>
        ) : null} />
      <ul className="divide-y divide-cream-300/80 dark:divide-zinc-800">
        {register.map(({ student, status }) => {
          const active = STATUS_META[status];
          return (
            <li key={student.id} className="flex flex-wrap items-center gap-3 px-4 py-2.5">
              <StudentAvatar student={student} size="size-9" />
              <div className="min-w-0 flex-1">
                <p className="truncate text-sm font-semibold text-zinc-800 dark:text-zinc-100">{student.name}</p>
                {active ? <p className={cx('text-xs font-medium', active.tone === 'green' ? 'text-brand-700 dark:text-brand-300' : active.tone === 'red' ? 'text-red-600 dark:text-red-400' : active.tone === 'gold' ? 'text-gold-700 dark:text-gold-300' : 'text-sky-700 dark:text-sky-300')}>{active.label}</p> : <p className="text-xs text-zinc-400">Not marked</p>}
              </div>
              <div className="flex gap-1" role="group" aria-label={`Attendance for ${student.name}`}>
                {ATTENDANCE_STATUSES.map((st) => {
                  const meta = STATUS_META[st];
                  const selected = status === st;
                  return (
                    <button key={st} type="button" disabled={locked || busyId === student.id} onClick={() => setStatus(student.id, st)}
                      title={meta.label} aria-label={`${meta.label} – ${student.name}`} aria-pressed={selected}
                      className={cx('attendance-status flex size-9 items-center justify-center rounded-xl border text-xs font-bold transition cursor-pointer disabled:opacity-50',
                        selected ? meta.btn : 'border-cream-300 bg-white text-zinc-400 hover:border-zinc-400 hover:text-zinc-600 dark:border-zinc-700 dark:bg-zinc-900 dark:hover:text-zinc-200')}>
                      {busyId === student.id && selected ? <Spinner className="size-3.5" /> : <meta.icon className="size-4" />}
                    </button>
                  );
                })}
              </div>
            </li>
          );
        })}
      </ul>
    </Card>
  );
}

function TermTotals({ classId, termId, term }) {
  const data = useLiveQuery(async () => {
    if (!classId || !termId) return null;
    const cls = await db.classes.get(classId);
    const students = await loadClassStudents(classId, cls?.year_id);
    const records = await loadTermAttendance({ term_id: termId, class_id: classId });
    return { students, records };
  }, [classId, termId]);

  if (!data) return <Card className="p-8 text-center"><Spinner /></Card>;
  if (data.students.length === 0) return <Card><EmptyState icon={Users} title="No students in this class" /></Card>;

  const byStudent = new Map();
  for (const r of data.records) {
    if (!byStudent.has(r.student_id)) byStudent.set(r.student_id, []);
    byStudent.get(r.student_id).push(r);
  }
  const all = attendanceTotals(data.records);

  return (
    <Card className="overflow-hidden">
      <CardHeader title={`${term?.name || 'Term'} attendance totals`} subtitle={`${all.days} school day${all.days === 1 ? '' : 's'} recorded · class rate ${all.presentRate}%`} />
      <div className="overflow-x-auto">
        <table className="w-full min-w-[560px] text-sm">
          <thead className="bg-cream-100 dark:bg-zinc-800/70">
            <tr>
              <th className="table-head px-4 py-2.5">Student</th>
              <th className="table-head px-3 py-2.5 text-center">Present</th>
              <th className="table-head px-3 py-2.5 text-center">Late</th>
              <th className="table-head px-3 py-2.5 text-center">Absent</th>
              <th className="table-head px-3 py-2.5 text-center">Excused</th>
              <th className="table-head px-3 py-2.5 text-center">Rate</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-cream-300/70 dark:divide-zinc-800">
            {data.students.map((s) => {
              const t = attendanceTotals(byStudent.get(s.id) || []);
              return (
                <tr key={s.id}>
                  <td className="px-4 py-2 font-medium text-zinc-800 dark:text-zinc-100">{s.name}</td>
                  <td className="px-3 py-2 text-center tabular-nums">{t.present}</td>
                  <td className="px-3 py-2 text-center tabular-nums">{t.late}</td>
                  <td className="px-3 py-2 text-center tabular-nums text-red-600 dark:text-red-400">{t.absent}</td>
                  <td className="px-3 py-2 text-center tabular-nums">{t.excused}</td>
                  <td className="px-3 py-2 text-center">
                    {t.total > 0 ? <Chip tone={t.presentRate >= 90 ? 'green' : t.presentRate >= 75 ? 'gold' : 'red'}>{t.presentRate}%</Chip> : <span className="text-zinc-400">—</span>}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      <p className="border-t border-cream-300/80 px-4 py-3 text-xs text-zinc-500 dark:border-zinc-800 dark:text-zinc-400">
        These totals appear on the report card when the Attendance section is turned on in the report card template.
      </p>
    </Card>
  );
}
