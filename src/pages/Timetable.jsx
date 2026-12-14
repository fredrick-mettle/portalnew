// Timetable builder with clash detection (same class or same teacher in the same period).
import { useEffect, useMemo, useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { CalendarClock, Plus, Trash2, AlertTriangle, Printer, CheckCircle2 } from 'lucide-react';
import { useApp } from '../ui/context.js';
import {
  PageHeader, Card, CardHeader, Field, Input, Select, Spinner, Banner, EmptyState, Modal, ConfirmDialog, toast, cx,
} from '../ui/kit.jsx';
import { useRows, currentYear, yearClasses, useClassSubjects } from '../db/useLive.js';
import { db } from '../db/db.js';
import { saveTimetableSlot, deleteTimetableSlot } from '../db/ops.js';
import { findClash, allClashes, buildGrid } from '../lib/calc/timetable.js';
import { DAYS } from '../../shared/constants.js';
import { getSetting } from '../db/repo.js';

export default function Timetable() {
  const { school, user, role, canWrite } = useApp();
  const schoolId = school?.id;
  const years = useRows('academicYears');
  const classes = useRows('classes');
  const assignments = useRows('teachingAssignments');
  const teachers = useRows('users');
  const year = currentYear(years);
  const allClasses = yearClasses(classes, year?.id);
  const myClasses = role === 'class_teacher' ? allClasses.filter((c) => c.class_teacher_id === user.id) : allClasses;
  const canEdit = ['school_admin', 'headteacher'].includes(role) && canWrite;

  const [view, setView] = useState('class'); // 'class' | 'teacher'
  const [classId, setClassId] = useState('');
  const [teacherId, setTeacherId] = useState('');
  const [periods, setPeriods] = useState(8);
  const [editing, setEditing] = useState(null); // { day, period, slot? }
  const [busy, setBusy] = useState(false);

  useEffect(() => { if (!classId && myClasses.length) setClassId(myClasses[0].id); }, [myClasses, classId]);
  useEffect(() => { if (!teacherId && teachers?.length) setTeacherId(teachers.find((t) => t.id === user.id)?.id || teachers[0].id); }, [teachers, teacherId]);
  useEffect(() => { getSetting(schoolId, 'setup', null).then((s) => setPeriods(s?.periods_per_day || 8)); }, [schoolId]);

  const allSlots = useLiveQuery(async () => {
    if (!year?.id) return [];
    const rows = await db.timetableSlots.toArray();
    return rows.filter((r) => !r.deleted_at && r.year_id === year.id);
  }, [year?.id]);

  const subjects = useClassSubjects(classId);
  const classesById = useMemo(() => new Map(allClasses.map((c) => [c.id, c])), [allClasses]);
  const subjectsById = useLiveQuery(async () => new Map((await db.subjects.toArray()).filter((s) => !s.deleted_at).map((s) => [s.id, s])), []);
  const usersById = useMemo(() => new Map((teachers || []).map((t) => [t.id, t])), [teachers]);

  const visibleSlots = useMemo(() => {
    if (!allSlots) return [];
    if (view === 'class') return allSlots.filter((s) => s.class_id === classId);
    return allSlots.filter((s) => s.teacher_id === teacherId);
  }, [allSlots, view, classId, teacherId]);

  const clashes = useMemo(() => allClashes(allSlots || []), [allSlots]);
  const clashKeys = useMemo(() => {
    const set = new Set();
    for (const c of clashes) { set.add(c.a.id); set.add(c.b.id); }
    return set;
  }, [clashes]);

  const grid = useMemo(() => buildGrid(visibleSlots, { days: DAYS.map((d) => d.id), periods }), [visibleSlots, periods]);

  if (!year) return (<div><PageHeader title="Timetable" icon={CalendarClock} /><Card><EmptyState icon={CalendarClock} title="No academic year yet" hint="Set up the year and classes in Settings first." /></Card></div>);

  async function removeSlot(slot) {
    setBusy(true);
    try { await deleteTimetableSlot(slot.id); toast('Lesson removed'); }
    catch (err) { toast(err.message, 'error'); } finally { setBusy(false); }
  }

  return (
    <div>
      <PageHeader title="Timetable" icon={CalendarClock} subtitle={`${year.name} · see a class or teacher timetable; clashes are flagged automatically`}
        actions={<button type="button" className="btn-secondary" onClick={() => window.print()}><Printer className="size-4" />Print</button>} />

      <div className="mb-4 grid gap-3 sm:grid-cols-4">
        <Field label="View">
          <Select value={view} onChange={(e) => setView(e.target.value)}>
            <option value="class">By class</option>
            <option value="teacher">By teacher</option>
          </Select>
        </Field>
        {view === 'class' ? (
          <Field label="Class">
            <Select value={classId} onChange={(e) => setClassId(e.target.value)}>
              {myClasses.length === 0 ? <option value="">No classes</option> : null}
              {myClasses.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
            </Select>
          </Field>
        ) : (
          <Field label="Teacher">
            <Select value={teacherId} onChange={(e) => setTeacherId(e.target.value)}>
              {(teachers || []).filter((t) => ['class_teacher', 'subject_teacher', 'headteacher', 'school_admin'].includes(t.role)).map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}
            </Select>
          </Field>
        )}
        <Field label="Periods per day">
          <Select value={periods} onChange={(e) => setPeriods(Number(e.target.value))} disabled={view !== 'class' || !canEdit}>
            {[6, 7, 8, 9, 10].map((n) => <option key={n} value={n}>{n} periods</option>)}
          </Select>
        </Field>
        <div className="flex items-end">
          {canEdit ? <button type="button" className="btn-primary w-full" disabled={!classId} onClick={() => setEditing({ day: DAYS[0].id, period: 1 })}><Plus className="size-4" />Add lesson</button> : null}
        </div>
      </div>

      {clashes.length > 0 ? (
        <Banner tone="warning" icon={AlertTriangle} className="mb-4" title={`${clashes.length} clash${clashes.length === 1 ? '' : 'es'} in this year's timetable`}>
          <ul className="mt-1 space-y-0.5 text-xs">
            {clashes.slice(0, 6).map((c, i) => (
              <li key={i}>
                {DAYS.find((d) => d.id === Number(c.a.day))?.label} period {c.a.period}: {c.type === 'class' ? `${classesById.get(c.a.class_id)?.name || 'A class'} has two lessons` : `${usersById.get(c.a.teacher_id)?.name || 'A teacher'} is in two classes (${classesById.get(c.a.class_id)?.name} & ${classesById.get(c.b.class_id)?.name})`}
              </li>
            ))}
          </ul>
        </Banner>
      ) : (allSlots?.length ? <Banner tone="success" icon={CheckCircle2} className="mb-4">No clashes detected in this year&apos;s timetable.</Banner> : null)}

      <Card className="overflow-hidden">
        {!allSlots ? <div className="p-8 text-center"><Spinner /></div> : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm" style={{ minWidth: 140 + periods * 132 }}>
              <thead className="bg-cream-100 dark:bg-zinc-800/70">
                <tr>
                  <th className="table-head px-3 py-2.5">Period</th>
                  {DAYS.map((d) => <th key={d.id} className="table-head px-2 py-2.5 text-center">{d.label}</th>)}
                </tr>
              </thead>
              <tbody className="divide-y divide-cream-300/70 dark:divide-zinc-800">
                {Array.from({ length: periods }, (_, i) => i + 1).map((period) => (
                  <tr key={period}>
                    <td className="px-3 py-2 font-semibold text-zinc-500 dark:text-zinc-400">P{period}</td>
                    {DAYS.map((day) => {
                      const cellSlots = grid?.[day.id]?.[period] || [];
                      return (
                        <td key={day.id} className={cx('p-1.5 align-top', view === 'class' && canEdit && cellSlots.length === 0 && 'cursor-pointer hover:bg-cream-100 dark:hover:bg-zinc-800/50')}
                          onClick={view === 'class' && canEdit && cellSlots.length === 0 ? () => setEditing({ day: day.id, period }) : undefined}>
                          {cellSlots.length === 0 ? (
                            <span className="block rounded-lg px-2 py-3 text-center text-[11px] text-zinc-300 dark:text-zinc-600">{view === 'class' && canEdit ? '+' : '—'}</span>
                          ) : cellSlots.map((slot) => {
                            const subject = subjectsById?.get(slot.subject_id);
                            const klass = classesById.get(slot.class_id);
                            const teacher = usersById.get(slot.teacher_id);
                            const clash = clashKeys.has(slot.id);
                            return (
                              <button key={slot.id} type="button" onClick={() => canEdit && setEditing({ day: day.id, period, slot })}
                                className={cx('mb-1 w-full rounded-lg border px-2 py-1.5 text-left text-xs transition', canEdit && 'cursor-pointer hover:shadow-sm', clash ? 'border-red-400 bg-red-50 dark:border-red-500/50 dark:bg-red-500/10' : 'border-brand-200 bg-brand-50 dark:border-brand-500/30 dark:bg-brand-500/10')}>
                                <p className="truncate font-semibold text-zinc-800 dark:text-zinc-100">{subject?.name || 'Subject'}</p>
                                <p className="truncate text-[11px] text-zinc-500 dark:text-zinc-400">
                                  {view === 'class' ? (teacher?.name || 'No teacher') : (klass?.name || 'Class')}
                                </p>
                                {clash ? <p className="mt-0.5 flex items-center gap-1 text-[10px] font-semibold text-red-600 dark:text-red-400"><AlertTriangle className="size-3" />Clash</p> : null}
                              </button>
                            );
                          })}
                        </td>
                      );
                    })}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>

      {editing ? (
        <SlotModal school={school} year={year} classId={classId} classes={allClasses} subjects={subjects || []} teachers={(teachers || []).filter((t) => ['class_teacher', 'subject_teacher', 'headteacher', 'school_admin'].includes(t.role))}
          assignments={assignments || []} allSlots={allSlots || []} editing={editing} busy={busy}
          onClose={() => setEditing(null)}
          onDelete={async () => { setBusy(true); await removeSlot(editing.slot); setBusy(false); setEditing(null); }}
          onSave={async (data) => {
            setBusy(true);
            try {
              await saveTimetableSlot(school.id, { ...(editing.slot ? { id: editing.slot.id } : {}), year_id: year.id, ...data });
              toast(editing.slot ? 'Lesson updated' : 'Lesson added');
              setEditing(null);
            } catch (err) { toast(err.message || 'Could not save', 'error'); }
            finally { setBusy(false); }
          }} />
      ) : null}
    </div>
  );
}

function SlotModal({ school, year, classId, classes, subjects, teachers, assignments, allSlots, editing, onSave, onDelete, onClose, busy }) {
  const slot = editing.slot;
  const [form, setForm] = useState({
    class_id: slot?.class_id || classId,
    day: slot?.day || editing.day,
    period: slot?.period || editing.period,
    subject_id: slot?.subject_id || '',
    teacher_id: slot?.teacher_id || '',
  });
  const [error, setError] = useState('');
  const [confirmDelete, setConfirmDelete] = useState(false);

  const classSubjects = useClassSubjects(form.class_id);
  const subjectOptions = form.class_id === classId && subjects.length ? subjects : (classSubjects || []);

  // Suggest the teacher assigned to this subject/class, if any.
  useEffect(() => {
    if (form.teacher_id || !form.subject_id || !form.class_id) return;
    const assigned = (assignments || []).find((a) => !a.deleted_at && a.year_id === year.id && a.class_id === form.class_id && a.subject_id === form.subject_id);
    if (assigned?.teacher_id) setForm((f) => ({ ...f, teacher_id: assigned.teacher_id }));
  }, [form.subject_id, form.class_id]);

  const candidate = { id: slot?.id || null, ...form };
  const clash = findClash(candidate, allSlots);

  function submit(e) {
    e.preventDefault();
    if (!form.subject_id) { setError('Pick a subject.'); return; }
    if (clash) { setError(clash.message); return; }
    onSave(form);
  }

  return (
    <Modal open onClose={onClose} title={slot ? 'Edit lesson' : 'Add lesson'} size="md"
      footer={(
        <>
          {slot ? <button type="button" className="btn-ghost btn-sm mr-auto text-red-600" onClick={() => setConfirmDelete(true)} disabled={busy}><Trash2 className="size-4" />Remove</button> : null}
          <button type="button" className="btn-secondary" onClick={onClose} disabled={busy}>Cancel</button>
          <button type="submit" form="slot-form" className="btn-primary" disabled={busy || Boolean(clash)}>{busy ? <Spinner /> : null}{slot ? 'Save lesson' : 'Add lesson'}</button>
        </>
      )}>
      <form id="slot-form" onSubmit={submit} className="space-y-3">
        {error ? <Banner tone="danger">{error}</Banner> : null}
        <div className="grid grid-cols-2 gap-3">
          <Field label="Day">
            <Select value={form.day} onChange={(e) => setForm((f) => ({ ...f, day: Number(e.target.value) }))}>
              {DAYS.map((d) => <option key={d.id} value={d.id}>{d.label}</option>)}
            </Select>
          </Field>
          <Field label="Period">
            <Input type="number" min="1" max="12" value={form.period} onChange={(e) => setForm((f) => ({ ...f, period: Number(e.target.value) }))} />
          </Field>
        </div>
        <Field label="Class">
          <Select value={form.class_id} onChange={(e) => setForm((f) => ({ ...f, class_id: e.target.value, subject_id: '' }))}>
            {classes.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
          </Select>
        </Field>
        <Field label="Subject">
          <Select value={form.subject_id} onChange={(e) => setForm((f) => ({ ...f, subject_id: e.target.value }))}>
            <option value="">— select subject —</option>
            {subjectOptions.map((s) => <option key={s.subject_id} value={s.subject_id}>{s.name}</option>)}
          </Select>
        </Field>
        <Field label="Teacher" hint="Optional. Required to detect teacher clashes.">
          <Select value={form.teacher_id || ''} onChange={(e) => setForm((f) => ({ ...f, teacher_id: e.target.value }))}>
            <option value="">— no teacher —</option>
            {teachers.map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}
          </Select>
        </Field>
        {clash ? <Banner tone="danger" icon={AlertTriangle} title="Clash">{clash.message} Choose another day, period, class or teacher.</Banner> : null}
        {!clash && form.subject_id ? <Banner tone="success" icon={CheckCircle2}>No clash — {DAYS.find((d) => d.id === form.day)?.label} period {form.period} is free.</Banner> : null}
      </form>
      {confirmDelete ? (
        <ConfirmDialog open onClose={() => setConfirmDelete(false)} title="Remove lesson?" tone="danger" confirmLabel="Remove" busy={busy}
          message="This lesson will be removed from the timetable." onConfirm={onDelete} />
      ) : null}
    </Modal>
  );
}
