// Students: list, add/edit, import (CSV/Excel-exported CSV), promote, photos, guardian phone.
import { useMemo, useRef, useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import {
  GraduationCap, Plus, Upload, ArrowUpFromLine, Search, Pencil, Trash2, Phone, UserPlus, FileSpreadsheet, ArrowRight, Users,
} from 'lucide-react';
import { useApp } from '../ui/context.js';
import {
  PageHeader, Card, CardHeader, Modal, Field, Input, Select, Textarea, Chip, EmptyState, Spinner,
  ConfirmDialog, MenuButton, MenuItem, SearchInput, Banner, toast, cx, Tabs,
} from '../ui/kit.jsx';
import { useRows, currentYear, yearClasses, sortedBy, loadClassStudents } from '../db/useLive.js';
import { db } from '../db/db.js';
import { addStudent, updateStudent, deleteStudent, enrollStudent, importStudents, unenrollStudent } from '../db/ops.js';
import { promoteClass } from '../db/school.js';
import { LEVELS } from '../../shared/constants.js';
import { parseCSVObjects, mapStudentRows, sheetGridToObjects, pickStudentSheet, normalizePhone } from '../lib/calc/csv.js';
import { resizeImageFile } from '../lib/image.js';
import { formatDate } from '../lib/calc/attendance.js';

const EMPTY = {
  name: '', index_number: '', gender: '', date_of_birth: '', guardian_name: '', guardian_phone: '',
  parent_history_opt_in: false, notification_consent: { whatsapp: false, sms: false, updated_at: null },
  address: '', notes: '', photo: null,
};

export default function Students() {
  const { school, user, role, canWrite, online } = useApp();
  const schoolId = school?.id;
  const years = useRows('academicYears');
  const terms = useRows('terms');
  const classes = useRows('classes');
  const students = useRows('students');
  const enrollments = useRows('enrollments');
  const [search, setSearch] = useState('');
  const [filterClass, setFilterClass] = useState('all');
  const [tab, setTab] = useState('list');
  const [editing, setEditing] = useState(null); // student or EMPTY
  const [showForm, setShowForm] = useState(false);
  const [form, setForm] = useState(EMPTY);
  const [formClass, setFormClass] = useState('');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [toDelete, setToDelete] = useState(null);
  const [busy, setBusy] = useState(false);

  const year = currentYear(years);
  const cls = yearClasses(classes, year?.id);
  const canManage = ['school_admin', 'headteacher'].includes(role) && canWrite;
  const canPromote = ['school_admin', 'headteacher'].includes(role) && canWrite;

  const classById = useMemo(() => new Map((classes || []).map((c) => [c.id, c])), [classes]);
  const currentEnrollment = useMemo(() => {
    const map = new Map();
    for (const e of enrollments || []) {
      if (e.year_id !== year?.id) continue;
      if (!map.has(e.student_id) || e.updated_at > map.get(e.student_id).updated_at) map.set(e.student_id, e);
    }
    return map;
  }, [enrollments, year?.id]);

  // Teachers only see students in their own classes.
  const myClassIds = useMemo(() => {
    if (role === 'class_teacher') return new Set(cls.filter((c) => c.class_teacher_id === user.id).map((c) => c.id));
    return null; // null = all
  }, [role, cls, user?.id]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return sortedBy(students || [], 'name').filter((s) => {
      const enr = currentEnrollment.get(s.id);
      if (myClassIds && (!enr || !myClassIds.has(enr.class_id))) return false;
      if (filterClass !== 'all') {
        if (filterClass === 'none' ? Boolean(enr) : enr?.class_id !== filterClass) return false;
      }
      if (q) {
        const hay = `${s.name} ${s.index_number || ''} ${s.guardian_name || ''} ${s.guardian_phone || ''}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [students, currentEnrollment, filterClass, search, myClassIds]);

  function openAdd() {
    setEditing(null); setForm(EMPTY); setFormClass(cls[0]?.id || ''); setError(''); setShowForm(true);
  }

  function openEdit(student) {
    setEditing(student);
    setForm({
      name: student.name || '', index_number: student.index_number || '', gender: student.gender || '',
      date_of_birth: student.date_of_birth || '', guardian_name: student.guardian_name || '',
      guardian_phone: student.guardian_phone || '',
      parent_history_opt_in: student.parent_history_opt_in === true,
      notification_consent: {
        whatsapp: student.notification_consent?.whatsapp === true,
        sms: student.notification_consent?.sms === true,
        updated_at: student.notification_consent?.updated_at || null,
      },
      address: student.address || '', notes: student.notes || '', photo: student.photo || null,
    });
    setFormClass(currentEnrollment.get(student.id)?.class_id || '');
    setError(''); setShowForm(true);
  }

  async function saveStudent(e) {
    e.preventDefault();
    setError('');
    if (!form.name.trim()) { setError('Student name is required.'); return; }
    const wantsPermission = form.parent_history_opt_in || form.notification_consent?.whatsapp || form.notification_consent?.sms;
    if (wantsPermission && !form.guardian_phone.trim()) { setError('Add a guardian phone number before recording guardian permissions.'); return; }
    setSaving(true);
    try {
      const previousConsent = editing?.notification_consent || {};
      const nextConsent = { whatsapp: form.notification_consent?.whatsapp === true, sms: form.notification_consent?.sms === true };
      const consentChanged = previousConsent.whatsapp !== nextConsent.whatsapp
        || previousConsent.sms !== nextConsent.sms
        || Boolean(editing?.parent_history_opt_in) !== Boolean(form.parent_history_opt_in);
      const hasPermission = form.parent_history_opt_in || nextConsent.whatsapp || nextConsent.sms;
      const consentUpdatedAt = consentChanged || (hasPermission && !previousConsent.updated_at)
        ? new Date().toISOString()
        : (previousConsent.updated_at || null);
      const clean = {
        ...form, name: form.name.trim(), guardian_phone: form.guardian_phone ? normalizePhone(form.guardian_phone) : '',
        parent_history_opt_in: form.parent_history_opt_in === true,
        notification_consent: { ...nextConsent, updated_at: hasPermission ? consentUpdatedAt : new Date().toISOString() },
      };
      let student;
      if (editing) {
        student = await updateStudent(editing.id, clean);
        const cur = currentEnrollment.get(editing.id);
        if (formClass && cur?.class_id !== formClass) await enrollStudent(schoolId, editing.id, formClass, year.id);
      } else {
        student = await addStudent(schoolId, clean, formClass || null, year?.id || null);
      }
      await db.students.put(student); // ensure latest local
      setShowForm(false);
      toast(editing ? 'Student updated' : 'Student added');
    } catch (err) { setError(err.message || 'Could not save.'); }
    finally { setSaving(false); }
  }

  async function confirmDelete() {
    setBusy(true);
    try { await deleteStudent(toDelete.id); toast('Student removed (can be restored from Sync backup)'); setToDelete(null); }
    catch (err) { toast(err.message, 'error'); }
    finally { setBusy(false); }
  }

  const counts = useMemo(() => {
    const m = { all: (students || []).length, none: 0 };
    for (const s of students || []) {
      const enr = currentEnrollment.get(s.id);
      if (!enr) m.none += 1;
      else m[enr.class_id] = (m[enr.class_id] || 0) + 1;
    }
    return m;
  }, [students, currentEnrollment]);

  return (
    <div>
      <PageHeader title="Students" icon={GraduationCap} subtitle={`${students?.length || 0} students on record${year ? ` · ${year.name}` : ''}`}
        actions={canManage ? (
          <>
            <button type="button" className="btn-secondary" onClick={() => setTab('import')}><Upload className="size-4" /><span className="hidden sm:inline">Import</span></button>
            <button type="button" className="btn-secondary" onClick={() => setTab('promote')}><ArrowUpFromLine className="size-4" /><span className="hidden sm:inline">Promote</span></button>
            <button type="button" className="btn-primary" onClick={openAdd}><Plus className="size-4" />Add student</button>
          </>
        ) : null}
      />

      {role === 'class_teacher' ? <Banner tone="info" className="mb-4">You see only students in the class assigned to you.</Banner> : null}

      <Tabs className="mb-4" value={tab} onChange={setTab} tabs={[
        { id: 'list', label: 'All students', icon: Users, count: counts.all },
        ...(canManage ? [{ id: 'import', label: 'Import', icon: FileSpreadsheet }, { id: 'promote', label: 'Promote', icon: ArrowUpFromLine }] : []),
      ]} />

      {tab === 'list' ? (
        <>
          <div className="mb-4 flex flex-col gap-2 sm:flex-row">
            <SearchInput value={search} onChange={setSearch} placeholder="Search name, index number, guardian or phone…" className="flex-1" />
            <Select value={filterClass} onChange={(e) => setFilterClass(e.target.value)} className="sm:w-56">
              <option value="all">All classes</option>
              {cls.map((c) => <option key={c.id} value={c.id}>{c.name} ({counts[c.id] || 0})</option>)}
              <option value="none">Not enrolled ({counts.none})</option>
            </Select>
          </div>

          <Card className="overflow-hidden">
            {filtered.length === 0 ? (
              <EmptyState icon={GraduationCap} title={students?.length ? 'No students match' : 'No students yet'}
                hint={canManage ? 'Add your first student, or import a list from Excel/CSV.' : 'The school admin adds students.'}
                action={canManage ? <button type="button" className="btn-primary" onClick={openAdd}><UserPlus className="size-4" />Add student</button> : null} />
            ) : (
              <ul className="divide-y divide-cream-300/80 dark:divide-zinc-800">
                {filtered.map((s) => {
                  const enr = currentEnrollment.get(s.id);
                  const klass = enr ? classById.get(enr.class_id) : null;
                  return (
                    <li key={s.id} className="flex items-center gap-3 px-4 py-3 hover:bg-cream-50/70 dark:hover:bg-zinc-800/40">
                      <StudentAvatar student={s} />
                      <div className="min-w-0 flex-1">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <p className="truncate font-semibold text-zinc-800 dark:text-zinc-100">{s.name}</p>
                          {s.status === 'completed' ? <Chip tone="gold">Completed</Chip> : s.status === 'left' ? <Chip tone="zinc">Left</Chip> : null}
                          {s.gender ? <span className="text-xs text-zinc-400">{s.gender === 'F' ? 'Girl' : 'Boy'}</span> : null}
                        </div>
                        <p className="truncate text-[13px] text-zinc-500 dark:text-zinc-400">
                          {klass ? klass.name : <span className="italic text-gold-700 dark:text-gold-400">Not enrolled</span>}
                          {s.index_number ? ` · ${s.index_number}` : ''}
                        </p>
                      </div>
                      {s.guardian_phone ? (
                        <a href={`tel:${s.guardian_phone}`} className="hidden items-center gap-1.5 text-xs font-medium text-zinc-500 hover:text-brand-700 sm:flex dark:text-zinc-400">
                          <Phone className="size-3.5" />{s.guardian_phone}
                        </a>
                      ) : null}
                      {canManage ? (
                        <MenuButton label={<span className="sr-only">Actions</span>} icon={Pencil} className="!px-2">
                          {(close) => (
                            <>
                              <MenuItem icon={Pencil} onClick={() => { close(); openEdit(s); }}>Edit</MenuItem>
                              <MenuItem icon={Trash2} tone="danger" onClick={() => { close(); setToDelete(s); }}>Remove</MenuItem>
                            </>
                          )}
                        </MenuButton>
                      ) : null}
                    </li>
                  );
                })}
              </ul>
            )}
          </Card>
        </>
      ) : null}

      {tab === 'import' && canManage ? <ImportPanel schoolId={schoolId} year={year} classes={cls} onDone={() => setTab('list')} /> : null}
      {tab === 'promote' && canPromote ? <PromotePanel school={school} year={year} years={years} classes={classes} cls={cls} /> : null}

      <Modal open={showForm} onClose={() => setShowForm(false)} title={editing ? 'Edit student' : 'Add student'} size="lg">
        <form onSubmit={saveStudent} className="space-y-4">
          {error ? <Banner tone="danger">{error}</Banner> : null}
          <div className="flex flex-col gap-4 sm:flex-row sm:items-start">
            <div className="flex flex-col items-center gap-2">
              <div className="flex size-24 items-center justify-center overflow-hidden rounded-2xl border-2 border-dashed border-zinc-300 bg-cream-100 dark:border-zinc-700 dark:bg-zinc-800">
                {form.photo ? <img src={form.photo} alt="" className="size-full object-cover" /> : <GraduationCap className="size-8 text-zinc-400" />}
              </div>
              <label className="btn-secondary btn-sm cursor-pointer">
                <Upload className="size-3.5" />Photo
                <input type="file" accept="image/*" className="hidden" onChange={async (e) => {
                  const file = e.target.files?.[0];
                  if (!file) return;
                  try { const photo = await resizeImageFile(file, { max: 320 }); setForm((f) => ({ ...f, photo })); }
                  catch (err) { setError(err.message); }
                }} />
              </label>
              {form.photo ? <button type="button" className="btn-ghost btn-sm" onClick={() => setForm((f) => ({ ...f, photo: null }))}>Remove photo</button> : null}
            </div>
            <div className="grid flex-1 gap-3.5 sm:grid-cols-2">
              <Field label="Full name" required className="sm:col-span-2">
                <Input autoFocus value={form.name} onChange={(e) => setForm((f) => ({ ...f, name: e.target.value }))} placeholder="e.g. Kofi Mensah" required />
              </Field>
              <Field label="Index / admission number">
                <Input value={form.index_number} onChange={(e) => setForm((f) => ({ ...f, index_number: e.target.value }))} placeholder="e.g. STU001" />
              </Field>
              <Field label="Class">
                <Select value={formClass} onChange={(e) => setFormClass(e.target.value)}>
                  <option value="">Not enrolled</option>
                  {cls.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
                </Select>
              </Field>
              <Field label="Gender">
                <Select value={form.gender} onChange={(e) => setForm((f) => ({ ...f, gender: e.target.value }))}>
                  <option value="">—</option><option value="M">Male</option><option value="F">Female</option>
                </Select>
              </Field>
              <Field label="Date of birth">
                <Input type="date" value={form.date_of_birth} onChange={(e) => setForm((f) => ({ ...f, date_of_birth: e.target.value }))} />
              </Field>
              <Field label="Guardian name">
                <Input value={form.guardian_name} onChange={(e) => setForm((f) => ({ ...f, guardian_name: e.target.value }))} placeholder="e.g. Mr. Mensah" />
              </Field>
              <Field label="Guardian phone" hint="Required for parent history and automated notifications">
                <Input type="tel" value={form.guardian_phone} onChange={(e) => setForm((f) => ({ ...f, guardian_phone: e.target.value }))} placeholder="0244 123 456" />
              </Field>
              <div className="rounded-2xl border border-cream-300 bg-cream-50 p-3.5 sm:col-span-2 dark:border-zinc-700 dark:bg-zinc-800/50">
                <p className="text-sm font-semibold text-zinc-800 dark:text-zinc-100">Guardian permissions</p>
                <p className="mt-1 text-xs leading-relaxed text-zinc-500 dark:text-zinc-400">Only record these after the guardian has agreed. Each permission can be withdrawn later by editing this student.</p>
                <div className="mt-3 space-y-2.5">
                  <label className="flex items-start gap-2 text-sm text-zinc-700 dark:text-zinc-200">
                    <input type="checkbox" className="mt-0.5 size-4 accent-brand-700" checked={form.parent_history_opt_in} onChange={(e) => setForm((f) => ({ ...f, parent_history_opt_in: e.target.checked }))} />
                    <span>Allow parent history &amp; fee receipts <span className="block text-xs text-zinc-500">Previous terms and printable receipts through the verified parent checker.</span></span>
                  </label>
                  <label className="flex items-center gap-2 text-sm text-zinc-700 dark:text-zinc-200">
                    <input type="checkbox" className="size-4 accent-brand-700" checked={form.notification_consent?.whatsapp === true} onChange={(e) => setForm((f) => ({ ...f, notification_consent: { ...f.notification_consent, whatsapp: e.target.checked } }))} />
                    Consent to automated WhatsApp result and receipt alerts
                  </label>
                  <label className="flex items-center gap-2 text-sm text-zinc-700 dark:text-zinc-200">
                    <input type="checkbox" className="size-4 accent-brand-700" checked={form.notification_consent?.sms === true} onChange={(e) => setForm((f) => ({ ...f, notification_consent: { ...f.notification_consent, sms: e.target.checked } }))} />
                    Consent to automated SMS result and receipt alerts
                  </label>
                </div>
              </div>
              <Field label="Address" className="sm:col-span-2">
                <Input value={form.address} onChange={(e) => setForm((f) => ({ ...f, address: e.target.value }))} />
              </Field>
              <Field label="Notes" className="sm:col-span-2">
                <Textarea rows={2} value={form.notes} onChange={(e) => setForm((f) => ({ ...f, notes: e.target.value }))} placeholder="Allergies, transport, anything important" />
              </Field>
            </div>
          </div>
          <div className="flex justify-end gap-2 border-t border-cream-300/80 pt-4 dark:border-zinc-800">
            <button type="button" className="btn-secondary" onClick={() => setShowForm(false)} disabled={saving}>Cancel</button>
            <button type="submit" className="btn-primary" disabled={saving}>{saving ? <Spinner /> : null}{editing ? 'Save changes' : 'Add student'}</button>
          </div>
        </form>
      </Modal>

      <ConfirmDialog open={Boolean(toDelete)} title="Remove student?" tone="danger" confirmLabel="Remove" busy={busy}
        message={toDelete ? `${toDelete.name} will be hidden from lists. Scores and payments are kept and can be restored from a backup.` : ''}
        onConfirm={confirmDelete} onClose={() => setToDelete(null)} />
    </div>
  );
}

export function StudentAvatar({ student, size = 'size-10' }) {
  const initials = String(student.name || '?').split(/\s+/).map((p) => p[0]).slice(0, 2).join('').toUpperCase();
  if (student.photo) {
    return <img src={student.photo} alt="" className={cx(size, 'shrink-0 rounded-xl object-cover ring-1 ring-cream-300 dark:ring-zinc-700')} />;
  }
  return (
    <span className={cx(size, 'flex shrink-0 items-center justify-center rounded-xl bg-brand-100 text-sm font-bold text-brand-800 dark:bg-brand-500/20 dark:text-brand-200')}>
      {initials}
    </span>
  );
}

function ImportPanel({ schoolId, year, classes, onDone }) {
  const [text, setText] = useState('');
  const [fileName, setFileName] = useState('');
  const [parsed, setParsed] = useState(null);
  const [targetClass, setTargetClass] = useState(classes[0]?.id || '');
  const [createMissing, setCreateMissing] = useState(true);
  const [busy, setBusy] = useState(false);
  const fileRef = useRef(null);

  async function loadFile(file) {
    if (!file) return;
    setFileName(file.name);
    try {
      const lower = file.name.toLowerCase();
      if (lower.endsWith('.xlsx') || lower.endsWith('.xlsm')) {
        // Excel workbook, uploaded as-is: read every sheet and use the one that
        // looks like a student list (works for the app's template and any other .xlsx).
        const { default: readXlsxFile } = await import('read-excel-file/universal-single-thread');
        const sheets = await readXlsxFile(await file.arrayBuffer(), { trim: true });
        const { headers, rows } = sheetGridToObjects(pickStudentSheet(sheets));
        const { students, errors } = mapStudentRows(rows, headers);
        setParsed({ headers, rows, students, errors });
        setText('');
      } else {
        const content = await file.text();
        setText(content);
        analyze(content);
      }
    } catch {
      setParsed(null);
      toast('Could not read that file. Upload the .xlsx template, or save your sheet as CSV and try again.', 'error');
    }
  }

  function analyze(content) {
    const { headers, rows } = parseCSVObjects(content);
    const { students, errors } = mapStudentRows(rows, headers);
    setParsed({ headers, rows, students, errors });
  }

  async function doImport() {
    if (!parsed?.students?.length) return;
    setBusy(true);
    try {
      const classByName = new Map(classes.map((c) => [c.name.toLowerCase(), c]));
      const groups = new Map();
      for (const s of parsed.students) {
        const key = s.class_name ? s.class_name.toLowerCase() : '';
        if (!groups.has(key)) groups.set(key, []);
        groups.get(key).push(s);
      }
      let created = 0; let skipped = 0; let newClasses = 0;
      for (const [className, rows] of groups) {
        let classId = targetClass;
        if (className) {
          const match = classByName.get(className) || classes.find((c) => c.name.toLowerCase().includes(className) || className.includes(c.name.toLowerCase()));
          if (match) classId = match.id;
          else if (createMissing && year) {
            // try to match a known level name
            const level = LEVELS.find((l) => l.name.toLowerCase() === className);
            const { createClass } = await import('../db/school.js');
            const createdClass = await createClass(schoolId, { yearId: year.id, level: level?.id || 'b1', name: rows[0].class_name, order: level?.order ?? 99 });
            classId = createdClass.id; classByName.set(className, createdClass); newClasses += 1;
          }
        }
        const res = await importStudents(schoolId, rows, { classId: classId || null, yearId: year?.id || null });
        created += res.created; skipped += res.skipped;
      }
      toast(`Imported ${created} students${skipped ? `, skipped ${skipped} duplicates` : ''}${newClasses ? `, created ${newClasses} classes` : ''}`);
      onDone?.();
    } catch (err) { toast(err.message || 'Import failed', 'error'); }
    finally { setBusy(false); }
  }



  return (
    <div className="space-y-4">
      <Card className="p-5">
        <h2 className="text-base font-semibold text-zinc-900 dark:text-zinc-100">Import students from Excel or CSV</h2>
        <ol className="mt-2 list-decimal space-y-1 pl-5 text-sm text-zinc-600 dark:text-zinc-300">
          <li>Download the <strong>Excel template</strong> and replace the example rows with your students — columns: <strong>Full Name, Index Number, Gender, Date of Birth, Guardian Name, Guardian Phone, Class</strong>.</li>
          <li>Upload the same <strong>.xlsx</strong> file here — no need to convert it. (Saving as <strong>CSV</strong>, or copying the sheet and pasting it below, also works.)</li>
          <li>Check the preview, choose the class for rows without one, then import.</li>
        </ol>
        <div className="mt-4 flex flex-wrap gap-2">
          <button type="button" className="btn-secondary" onClick={() => fileRef.current?.click()}><Upload className="size-4" />Choose spreadsheet file</button>
          <input ref={fileRef} type="file" accept=".xlsx,.xlsm,.csv,text/csv,text/plain" className="hidden" onChange={(e) => loadFile(e.target.files?.[0])} />
          <a className="btn-ghost" href={`${import.meta.env.BASE_URL}students-import-template.xlsx`} download><FileSpreadsheet className="size-4" />Download Excel template</a>
        </div>
        <div className="mt-3">
          <Field label="Or paste rows here (from Excel / Google Sheets)">
            <Textarea rows={5} value={text} onChange={(e) => { setText(e.target.value); if (e.target.value.trim()) analyze(e.target.value); else setParsed(null); }} placeholder={'Full Name\tIndex Number\tGender\tClass\nKofi Mensah\tSTU001\tM\tJHS 1'} />
          </Field>
        </div>
      </Card>

      {parsed ? (
        <Card className="overflow-hidden">
          <CardHeader title={`Preview · ${parsed.students.length} student${parsed.students.length === 1 ? '' : 's'} found`} subtitle={fileName || 'Pasted data'} />
          {parsed.errors.length > 0 ? <div className="border-b border-cream-300 px-5 py-3 dark:border-zinc-800"><Banner tone="warning">{parsed.errors.slice(0, 5).map((e) => <div key={e}>{e}</div>)}</Banner></div> : null}
          <div className="max-h-80 overflow-auto">
            <table className="w-full text-sm">
              <thead className="sticky top-0 bg-cream-100 dark:bg-zinc-800"><tr>
                <th className="table-head px-4 py-2">Name</th><th className="table-head px-4 py-2">Index</th><th className="table-head px-4 py-2">Gender</th>
                <th className="table-head px-4 py-2">DOB</th><th className="table-head px-4 py-2">Guardian</th><th className="table-head px-4 py-2">Phone</th><th className="table-head px-4 py-2">Class</th>
              </tr></thead>
              <tbody className="divide-y divide-cream-300/70 dark:divide-zinc-800">
                {parsed.students.slice(0, 100).map((s, i) => (
                  <tr key={i}>
                    <td className="px-4 py-2 font-medium text-zinc-800 dark:text-zinc-100">{s.name}</td>
                    <td className="px-4 py-2 text-zinc-500">{s.index_number}</td>
                    <td className="px-4 py-2 text-zinc-500">{s.gender}</td>
                    <td className="px-4 py-2 text-zinc-500">{s.date_of_birth ? formatDate(s.date_of_birth) : ''}</td>
                    <td className="px-4 py-2 text-zinc-500">{s.guardian_name}</td>
                    <td className="px-4 py-2 text-zinc-500">{s.guardian_phone}</td>
                    <td className="px-4 py-2 text-zinc-500">{s.class_name}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <div className="flex flex-wrap items-end justify-between gap-3 border-t border-cream-300/80 p-4 dark:border-zinc-800">
            <div className="flex flex-wrap items-end gap-3">
              <Field label="Class for rows without a class">
                <Select value={targetClass} onChange={(e) => setTargetClass(e.target.value)} className="w-44">
                  <option value="">Not enrolled</option>
                  {classes.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
                </Select>
              </Field>
              <label className="flex items-center gap-2 pb-2.5 text-sm">
                <input type="checkbox" checked={createMissing} onChange={(e) => setCreateMissing(e.target.checked)} className="size-4 accent-brand-700" />
                Create classes that don&apos;t exist yet
              </label>
            </div>
            <button type="button" className="btn-primary" onClick={doImport} disabled={busy || parsed.students.length === 0}>
              {busy ? <Spinner /> : <Upload className="size-4" />}Import {parsed.students.length} students
            </button>
          </div>
        </Card>
      ) : null}
    </div>
  );
}

function PromotePanel({ school, year, years, classes, cls }) {
  const [fromClassId, setFromClassId] = useState('');
  const [toYearId, setToYearId] = useState('');
  const [students, setStudents] = useState([]);
  const [repeatIds, setRepeatIds] = useState(new Set());
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState(null);

  const fromClass = cls.find((c) => c.id === fromClassId);
  const otherYears = sortedBy((years || []), 'name');
  const targetYearId = toYearId || (otherYears.find((y) => y.id !== year?.id)?.id || year?.id || '');
  const nextInfo = fromClass ? LEVELS[LEVELS.findIndex((l) => l.id === fromClass.level) + 1] : null;

  async function loadStudents(classId) {
    setFromClassId(classId); setResult(null); setRepeatIds(new Set());
    if (!classId) { setStudents([]); return; }
    const list = await loadClassStudents(classId, year?.id);
    setStudents(list);
  }

  async function run() {
    if (!fromClass || !targetYearId) return;
    setBusy(true);
    try {
      const res = await promoteClass({
        schoolId: school.id, fromClass, toYearId: targetYearId,
        studentIds: students.map((s) => s.id), repeatIds: [...repeatIds],
      });
      setResult(res);
      toast(`Promotion done: ${res.promoted} promoted${res.repeated ? `, ${res.repeated} repeating` : ''}${res.completed ? `, ${res.completed} completed` : ''}`);
    } catch (err) { toast(err.message || 'Promotion failed', 'error'); }
    finally { setBusy(false); }
  }

  return (
    <div className="space-y-4">
      <Banner tone="info" title="Promote a class to the next level">
        Choose the class and the year to promote into. Students move up one level (e.g. Basic 1 → Basic 2). JHS 3 students are marked as completed. Tick any student who will repeat.
      </Banner>
      <Card className="p-5">
        <div className="grid gap-4 sm:grid-cols-3">
          <Field label="From class" hint={year ? `${year.name}` : ''}>
            <Select value={fromClassId} onChange={(e) => loadStudents(e.target.value)}>
              <option value="">Select class…</option>
              {cls.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
            </Select>
          </Field>
          <Field label="Into year">
            <Select value={targetYearId} onChange={(e) => setToYearId(e.target.value)}>
              {otherYears.map((y) => <option key={y.id} value={y.id}>{y.name}{y.id === year?.id ? ' (current)' : ''}</option>)}
            </Select>
          </Field>
          <div className="flex items-end">
            <div className="rounded-xl bg-cream-100 px-4 py-2.5 text-sm dark:bg-zinc-800/60">
              {fromClass ? (nextInfo ? <>Next: <strong>{nextInfo.name}</strong></> : <>Final class → <strong>Completed</strong></>) : 'Pick a class'}
            </div>
          </div>
        </div>
        {fromClass && students.length === 0 ? <p className="mt-3 text-sm text-zinc-500">This class has no students enrolled in {year?.name}.</p> : null}
        {students.length > 0 ? (
          <div className="mt-4">
            <div className="mb-2 flex items-center justify-between">
              <p className="text-sm font-semibold text-zinc-700 dark:text-zinc-200">{students.length} student{students.length === 1 ? '' : 's'} · tick to repeat</p>
              <button type="button" className="btn-ghost btn-sm" onClick={() => setRepeatIds(new Set())}>Clear repeats</button>
            </div>
            <ul className="grid gap-1.5 sm:grid-cols-2">
              {students.map((s) => {
                const repeat = repeatIds.has(s.id);
                return (
                  <li key={s.id}>
                    <label className={cx('flex cursor-pointer items-center gap-2.5 rounded-xl border px-3 py-2 text-sm', repeat ? 'border-gold-400 bg-gold-50 dark:border-gold-500/50 dark:bg-gold-500/10' : 'border-cream-300 dark:border-zinc-800')}>
                      <input type="checkbox" checked={repeat} className="size-4 accent-gold-500" onChange={(e) => setRepeatIds((cur) => { const n = new Set(cur); if (e.target.checked) n.add(s.id); else n.delete(s.id); return n; })} />
                      <span className="flex-1 truncate font-medium text-zinc-700 dark:text-zinc-200">{s.name}</span>
                      {repeat ? <Chip tone="gold">Repeat</Chip> : <Chip tone="green">Promote</Chip>}
                    </label>
                  </li>
                );
              })}
            </ul>
            <div className="mt-4 flex justify-end">
              <button type="button" className="btn-primary" onClick={run} disabled={busy || !targetYearId}>
                {busy ? <Spinner /> : <ArrowUpFromLine className="size-4" />}Promote {students.length - repeatIds.size} student{students.length - repeatIds.size === 1 ? '' : 's'} <ArrowRight className="size-4" />
              </button>
            </div>
          </div>
        ) : null}
        {result ? (
          <div className="mt-4 rounded-xl bg-brand-50 p-4 text-sm text-brand-900 dark:bg-brand-500/10 dark:text-brand-200">
            {result.promoted} promoted to {result.targetClass?.name || 'next class'}
            {result.repeated ? ` · ${result.repeated} repeating ${result.repeatClass?.name || ''}` : ''}
            {result.completed ? ` · ${result.completed} marked completed` : ''}.
          </div>
        ) : null}
      </Card>
    </div>
  );
}
