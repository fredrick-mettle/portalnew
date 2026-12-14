// First-run setup wizard: school profile → year & terms → classes → subjects → staff → grading.
import { useEffect, useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useLiveQuery } from 'dexie-react-hooks';
import {
  School, CalendarRange, Layers, BookOpen, Users, SlidersHorizontal, CheckCircle2, ArrowRight, ArrowLeft,
  Plus, Trash2, Upload, Sparkles,
} from 'lucide-react';
import { useApp } from '../ui/context.js';
import { db } from '../db/db.js';
import { getSetting, saveSetting, update } from '../db/repo.js';
import {
  createYear, setCurrentYear, createClass, seedSubjects, createSubject, offerSubjects,
  seedMessageTemplates, createStaff, saveWeights, saveGradeScale, updateSchoolProfile, assignTeacher,
} from '../db/school.js';
import { LEVELS, DEFAULT_SUBJECTS, DEFAULT_GRADE_SCALE, DEFAULT_SCORE_WEIGHTS } from '../../shared/constants.js';
import { validateScale, isValidWeights } from '../lib/calc/grading.js';
import { Card, Field, Input, Select, Spinner, cx, toast, Banner } from '../ui/kit.jsx';
import { resizeImageFile } from '../lib/image.js';

const STEPS = [
  { id: 'profile', label: 'School profile', icon: School },
  { id: 'year', label: 'Year & terms', icon: CalendarRange },
  { id: 'classes', label: 'Classes', icon: Layers },
  { id: 'subjects', label: 'Subjects', icon: BookOpen },
  { id: 'staff', label: 'Teachers (optional)', icon: Users },
  { id: 'grading', label: 'Grading & weights', icon: SlidersHorizontal },
];

export default function SetupWizard() {
  const { school, user, online } = useApp();
  const navigate = useNavigate();
  const [step, setStep] = useState(0);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const years = useLiveQuery(async () => (await db.academicYears.toArray()).filter((y) => !y.deleted_at && y.school_id === school?.id), [school?.id]);
  const terms = useLiveQuery(async () => (await db.terms.toArray()).filter((t) => !t.deleted_at), []);
  const classes = useLiveQuery(async () => (await db.classes.toArray()).filter((c) => !c.deleted_at), []);
  const subjects = useLiveQuery(async () => (await db.subjects.toArray()).filter((s) => !s.deleted_at), []);
  const staff = useLiveQuery(async () => (await db.users.toArray()).filter((u) => !u.deleted_at && u.school_id === school?.id), [school?.id]);

  // Profile form
  const [profile, setProfile] = useState({ name: school?.name || '', motto: '', address: '', phone: '', email: '', headteacher_name: '', logo: null });
  useEffect(() => {
    if (school) setProfile((p) => ({
      ...p, name: p.name || school.name || '', motto: school.motto || '', address: school.address || '',
      phone: school.phone || '', email: school.email || '', headteacher_name: school.headteacher_name || '', logo: school.logo || null,
    }));
  }, [school]);

  // Year form
  const currentYear = useMemo(() => (years || []).find((y) => y.is_current) || (years || [])[0] || null, [years]);
  const [yearName, setYearName] = useState(() => guessYearName());
  useEffect(() => { if (currentYear) setYearName(currentYear.name); }, [currentYear?.id]);

  // Classes
  const defaultLevels = LEVELS.map((l) => l.id);
  const [selectedLevels, setSelectedLevels] = useState(defaultLevels);
  useEffect(() => { if ((classes || []).length > 0 && school) { /* keep selection */ } }, [classes?.length]);

  // Subjects
  const [subjectDrafts, setSubjectDrafts] = useState(DEFAULT_SUBJECTS.map((s) => ({ ...s, selected: true })));
  const [newSubject, setNewSubject] = useState('');
  const [offerAll, setOfferAll] = useState(true);

  // Staff
  const [staffForm, setStaffForm] = useState({ name: '', username: '', phone: '', password: '', role: 'class_teacher' });
  const [classTeachers, setClassTeachers] = useState({}); // classId -> teacherId

  // Grading
  const [weights, setWeights] = useState({ ...DEFAULT_SCORE_WEIGHTS });
  const [scale, setScale] = useState(DEFAULT_GRADE_SCALE.map((b) => ({ ...b })));
  useEffect(() => {
    (async () => {
      if (!school) return;
      const w = await getSetting(school.id, 'weights', null);
      const s = await getSetting(school.id, 'grade_scale', null);
      if (w) setWeights(w);
      if (s) setScale(s);
    })();
  }, [school?.id]);

  if (!school) return null;

  async function persistProfile() {
    if (!profile.name.trim()) throw new Error('School name is required.');
    await updateSchoolProfile(school, {
      name: profile.name.trim(), motto: profile.motto.trim(), address: profile.address.trim(),
      phone: profile.phone.trim(), email: profile.email.trim(), headteacher_name: profile.headteacher_name.trim(), logo: profile.logo,
    });
  }

  async function persistYear() {
    if (!yearName.trim()) throw new Error('Enter the academic year name, e.g. 2025/2026.');
    if (currentYear) return;
    const { year } = await createYear(school.id, { name: yearName.trim(), makeCurrent: true });
    await setCurrentYear(school.id, year.id);
  }

  const yearClasses = useMemo(() => (classes || []).filter((c) => c.year_id === currentYear?.id), [classes, currentYear?.id]);

  async function persistClasses() {
    if (!currentYear) throw new Error('Create the academic year first.');
    const existingLevels = new Set(yearClasses.map((c) => c.level));
    for (const level of selectedLevels) {
      if (existingLevels.has(level)) continue;
      const info = LEVELS.find((l) => l.id === level);
      await createClass(school.id, { yearId: currentYear.id, level, name: info.name, order: info.order });
    }
  }

  const plannedSubjectNames = useMemo(() => ({
    default: subjectDrafts.filter((s) => s.selected).map((s) => s.name.toLowerCase()),
    existing: (subjects || []).map((s) => s.name.toLowerCase()),
  }), [subjectDrafts, subjects]);

  async function persistSubjects() {
    // Seed defaults that are selected, then create all existing + selected subjects.
    const defaultsToSeed = subjectDrafts.filter((s) => s.selected && !plannedSubjectNames.existing.includes(s.name.toLowerCase()));
    for (const s of defaultsToSeed) await createSubject(school.id, { name: s.name, shortName: s.shortName, isCore: s.isCore });
    if (offerAll) {
      const allSubjects = (await db.subjects.toArray()).filter((s) => !s.deleted_at && s.school_id === school.id);
      const allClasses = (await db.classes.toArray()).filter((c) => !c.deleted_at && c.year_id === currentYear?.id);
      for (const c of allClasses) {
        await offerSubjects(school.id, c.id, allSubjects.map((s) => s.id));
      }
    }
  }

  async function addCustomSubject() {
    const name = newSubject.trim();
    if (!name) return;
    if (subjectDrafts.some((s) => s.name.toLowerCase() === name.toLowerCase()) || (subjects || []).some((s) => s.name.toLowerCase() === name.toLowerCase())) {
      toast('That subject already exists', 'error'); return;
    }
    await createSubject(school.id, { name });
    setNewSubject('');
  }

  async function addStaff() {
    setError('');
    if (!staffForm.name.trim() || !staffForm.username.trim()) { setError('Enter the teacher\'s name and a username.'); return; }
    if (!staffForm.password || staffForm.password.length < 6) { setError('Password must be at least 6 characters.'); return; }
    try {
      await createStaff(school.id, { ...staffForm, name: staffForm.name.trim(), username: staffForm.username.trim() });
      setStaffForm({ name: '', username: '', phone: '', password: '', role: 'class_teacher' });
      toast('Teacher added');
      if (!currentYear) return;
    } catch (err) { setError(err.message); }
  }

  async function persistClassTeachers() {
    if (!currentYear) return;
    for (const [classId, teacherId] of Object.entries(classTeachers)) {
      if (!teacherId) continue;
      const cls = yearClasses.find((c) => c.id === classId);
      if (!cls || cls.class_teacher_id === teacherId) continue;
      await update('classes', classId, { class_teacher_id: teacherId });
      await assignTeacher(school.id, { yearId: currentYear.id, teacherId, classId, kind: 'class' });
    }
  }

  async function persistGrading() {
    if (!isValidWeights(weights)) throw new Error('Class and exam weights must add up to 100.');
    const errs = validateScale(scale);
    if (errs.length) throw new Error(errs[0]);
    await saveWeights(school.id, weights);
    await saveGradeScale(school.id, scale.map((b, i) => ({ id: b.id || `g${i + 1}`, min: Number(b.min), max: Number(b.max), grade: String(b.grade), remark: String(b.remark || '') })));
  }

  async function next() {
    setError(''); setBusy(true);
    try {
      if (step === 0) await persistProfile();
      if (step === 1) await persistYear();
      if (step === 2) await persistClasses();
      if (step === 3) await persistSubjects();
      if (step === 4) await persistClassTeachers();
      if (step === 5) {
        await persistGrading();
        await seedMessageTemplates(school.id);
        await saveSetting(school.id, 'setup_complete', true);
        setBusy(false);
        navigate('/', { replace: true });
        return;
      }
      setStep((s) => Math.min(STEPS.length - 1, s + 1));
    } catch (err) {
      setError(err.message || 'Something went wrong.');
    } finally { setBusy(false); }
  }

  function back() { setError(''); setStep((s) => Math.max(0, s - 1)); }

  return (
    <div className="mx-auto max-w-3xl">
      <div className="mb-6 text-center">
        <span className="chip bg-brand-100 text-brand-800 dark:bg-brand-500/15 dark:text-brand-300">Setup · step {step + 1} of {STEPS.length}</span>
        <h1 className="mt-2 font-display text-3xl font-semibold text-brand-950 dark:text-white">Set up {school.name}</h1>
        <p className="mt-1 text-sm text-zinc-500 dark:text-zinc-400">Takes about 3 minutes. Everything is saved on this device first, and syncs when you are online.</p>
      </div>

      <ol className="mb-5 flex flex-wrap items-center justify-center gap-1.5" aria-label="Setup steps">
        {STEPS.map((s, i) => (
          <li key={s.id}>
            <button type="button" onClick={() => { if (i < step) { setStep(i); setError(''); } }}
              className={cx('flex items-center gap-1.5 rounded-full px-3 py-1.5 text-xs font-semibold transition', i < step ? 'bg-brand-100 text-brand-800 cursor-pointer dark:bg-brand-500/15 dark:text-brand-300' : i === step ? 'bg-brand-700 text-white dark:bg-brand-500 dark:text-brand-950' : 'bg-cream-200 text-zinc-500 dark:bg-zinc-800 dark:text-zinc-500', i > step && 'cursor-default')}>
              {i < step ? <CheckCircle2 className="size-3.5" /> : <s.icon className="size-3.5" />}
              <span className={cx(i !== step && 'hidden sm:inline')}>{s.label}</span>
            </button>
          </li>
        ))}
      </ol>

      {error ? <Banner tone="danger" className="mb-4">{error}</Banner> : null}

      <Card className="p-5 sm:p-6">
        {step === 0 ? (
          <div className="space-y-4">
            <div className="flex flex-col gap-4 sm:flex-row sm:items-center">
              <div className="flex size-20 shrink-0 items-center justify-center overflow-hidden rounded-2xl border-2 border-dashed border-zinc-300 bg-cream-100 dark:border-zinc-700 dark:bg-zinc-800">
                {profile.logo ? <img src={profile.logo} alt="School logo" className="size-full object-cover" /> : <School className="size-8 text-zinc-400" />}
              </div>
              <div className="flex flex-wrap gap-2">
                <label className="btn-secondary btn-sm cursor-pointer">
                  <Upload className="size-4" />Upload logo
                  <input type="file" accept="image/*" className="hidden" onChange={async (e) => {
                    const file = e.target.files?.[0];
                    if (!file) return;
                    try { const logo = await resizeImageFile(file, { max: 256, quality: 0.85 }); setProfile((p) => ({ ...p, logo })); }
                    catch (err) { setError(err.message); }
                  }} />
                </label>
                {profile.logo ? <button type="button" className="btn-ghost btn-sm" onClick={() => setProfile((p) => ({ ...p, logo: null }))}>Remove</button> : null}
                <p className="w-full text-xs text-zinc-500">PNG or JPG. Shown on report cards.</p>
              </div>
            </div>
            <Field label="School name" required>
              <Input value={profile.name} onChange={(e) => setProfile((p) => ({ ...p, name: e.target.value }))} placeholder="e.g. St. Mary's Basic School" />
            </Field>
            <div className="grid gap-4 sm:grid-cols-2">
              <Field label="Motto"><Input value={profile.motto} onChange={(e) => setProfile((p) => ({ ...p, motto: e.target.value }))} placeholder="e.g. Knowledge is Light" /></Field>
              <Field label="Headteacher's name"><Input value={profile.headteacher_name} onChange={(e) => setProfile((p) => ({ ...p, headteacher_name: e.target.value }))} placeholder="e.g. Mr. K. Osei" /></Field>
              <Field label="Phone"><Input type="tel" value={profile.phone} onChange={(e) => setProfile((p) => ({ ...p, phone: e.target.value }))} placeholder="020 000 0000" /></Field>
              <Field label="Email"><Input type="email" value={profile.email} onChange={(e) => setProfile((p) => ({ ...p, email: e.target.value }))} placeholder="school@example.com" /></Field>
            </div>
            <Field label="Address"><Input value={profile.address} onChange={(e) => setProfile((p) => ({ ...p, address: e.target.value }))} placeholder="P.O. Box ..., Accra" /></Field>
          </div>
        ) : null}

        {step === 1 ? (
          <div className="space-y-4">
            <Field label="Academic year" required hint="Each year gets three terms: Term 1, Term 2 and Term 3.">
              <Input value={yearName} onChange={(e) => setYearName(e.target.value)} placeholder="e.g. 2025/2026" disabled={Boolean(currentYear)} />
            </Field>
            {currentYear ? (
              <div className="rounded-2xl bg-brand-50 p-4 dark:bg-brand-500/10">
                <p className="text-sm font-semibold text-brand-900 dark:text-brand-200">{currentYear.name} is your current year</p>
                <div className="mt-2 grid grid-cols-3 gap-2">
                  {[1, 2, 3].map((n) => (
                    <div key={n} className="rounded-xl bg-white px-3 py-2.5 text-center text-sm font-medium text-zinc-700 shadow-xs dark:bg-zinc-900 dark:text-zinc-200">Term {n}</div>
                  ))}
                </div>
              </div>
            ) : (
              <p className="text-sm text-zinc-500 dark:text-zinc-400">You can add more years later in Settings → Years & terms.</p>
            )}
          </div>
        ) : null}

        {step === 2 ? (
          <div className="space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <p className="text-sm text-zinc-600 dark:text-zinc-300">Tick the classes you run this year:</p>
              <div className="flex gap-2">
                <button type="button" className="btn-ghost btn-sm" onClick={() => setSelectedLevels(LEVELS.map((l) => l.id))}>Select all</button>
                <button type="button" className="btn-ghost btn-sm" onClick={() => setSelectedLevels([])}>Clear</button>
              </div>
            </div>
            <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
              {LEVELS.map((level) => {
                const exists = yearClasses.some((c) => c.level === level.id);
                const checked = exists || selectedLevels.includes(level.id);
                return (
                  <label key={level.id} className={cx('flex cursor-pointer items-center gap-2.5 rounded-xl border px-3 py-2.5 text-sm font-medium transition',
                    checked ? 'border-brand-500 bg-brand-50 text-brand-900 dark:border-brand-400 dark:bg-brand-500/10 dark:text-brand-200' : 'border-zinc-200 bg-white text-zinc-600 hover:border-zinc-300 dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-300')}>
                    <input type="checkbox" checked={checked} disabled={exists}
                      onChange={(e) => setSelectedLevels((cur) => e.target.checked ? [...new Set([...cur, level.id])] : cur.filter((l) => l !== level.id))}
                      className="size-4 accent-brand-700 dark:accent-brand-400" />
                    {level.name}
                    {exists ? <span className="ml-auto text-[10px] font-semibold uppercase text-brand-600 dark:text-brand-300">added</span> : null}
                  </label>
                );
              })}
            </div>
            <p className="text-xs text-zinc-500 dark:text-zinc-400">You can rename classes, merge streams (e.g. Basic 1 A / B) or add more later in Settings.</p>
          </div>
        ) : null}

        {step === 3 ? (
          <div className="space-y-4">
            <p className="text-sm text-zinc-600 dark:text-zinc-300">Pick the subjects you teach. Common Ghanaian basic school subjects are ticked for you.</p>
            <div className="grid gap-2 sm:grid-cols-2">
              {subjectDrafts.map((s, i) => {
                const exists = (subjects || []).some((x) => x.name.toLowerCase() === s.name.toLowerCase());
                return (
                  <label key={s.name} className="flex cursor-pointer items-center gap-2.5 rounded-xl border border-zinc-200 bg-white px-3 py-2.5 text-sm dark:border-zinc-700 dark:bg-zinc-900">
                    <input type="checkbox" checked={exists || s.selected} disabled={exists}
                      onChange={(e) => setSubjectDrafts((cur) => cur.map((x, j) => j === i ? { ...x, selected: e.target.checked } : x))}
                      className="size-4 accent-brand-700 dark:accent-brand-400" />
                    <span className="flex-1 font-medium text-zinc-700 dark:text-zinc-200">{s.name}</span>
                    <span className="text-xs text-zinc-400">{s.shortName}</span>
                  </label>
                );
              })}
            </div>
            {(subjects || []).filter((s) => !DEFAULT_SUBJECTS.some((d) => d.name.toLowerCase() === s.name.toLowerCase())).map((s) => (
              <div key={s.id} className="flex items-center gap-2 text-sm text-zinc-600 dark:text-zinc-300"><CheckCircle2 className="size-4 text-brand-600" />{s.name}</div>
            ))}
            <div className="flex gap-2">
              <Input value={newSubject} onChange={(e) => setNewSubject(e.target.value)} placeholder="Add another subject (e.g. French)" onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); addCustomSubject(); } }} />
              <button type="button" className="btn-secondary" onClick={addCustomSubject}><Plus className="size-4" />Add</button>
            </div>
            <label className="flex items-center gap-2.5 rounded-xl bg-cream-100 px-3 py-2.5 text-sm dark:bg-zinc-800/60">
              <input type="checkbox" checked={offerAll} onChange={(e) => setOfferAll(e.target.checked)} className="size-4 accent-brand-700 dark:accent-brand-400" />
              Offer these subjects in every class (you can change this per class in Settings)
            </label>
          </div>
        ) : null}

        {step === 4 ? (
          <div className="space-y-4">
            <p className="text-sm text-zinc-600 dark:text-zinc-300">Add teachers now or skip — you can add them any time in Settings → Teachers & staff.</p>
            <div className="grid gap-3 sm:grid-cols-2">
              <Field label="Full name"><Input value={staffForm.name} onChange={(e) => setStaffForm((f) => ({ ...f, name: e.target.value }))} placeholder="e.g. Ama Darko" /></Field>
              <Field label="Username"><Input autoCapitalize="none" value={staffForm.username} onChange={(e) => setStaffForm((f) => ({ ...f, username: e.target.value }))} placeholder="e.g. amadarko" /></Field>
              <Field label="Phone" hint="Optional"><Input type="tel" value={staffForm.phone} onChange={(e) => setStaffForm((f) => ({ ...f, phone: e.target.value }))} /></Field>
              <Field label="Temporary password" hint="At least 6 characters"><Input value={staffForm.password} onChange={(e) => setStaffForm((f) => ({ ...f, password: e.target.value }))} placeholder="They can change it later" /></Field>
              <Field label="Role">
                <Select value={staffForm.role} onChange={(e) => setStaffForm((f) => ({ ...f, role: e.target.value }))}>
                  <option value="class_teacher">Class Teacher</option>
                  <option value="subject_teacher">Subject Teacher</option>
                  <option value="headteacher">Headteacher</option>
                  <option value="accountant">Accountant</option>
                  <option value="school_admin">School Admin</option>
                </Select>
              </Field>
              <div className="flex items-end"><button type="button" className="btn-secondary w-full" onClick={addStaff}><Plus className="size-4" />Add teacher</button></div>
            </div>
            {(staff || []).filter((u) => u.id !== user?.id).length > 0 ? (
              <div className="divide-y divide-cream-300 rounded-xl border border-cream-300 dark:divide-zinc-800 dark:border-zinc-800">
                {staff.filter((u) => u.id !== user?.id).map((u) => (
                  <div key={u.id} className="flex items-center justify-between px-3.5 py-2.5 text-sm">
                    <div><p className="font-medium text-zinc-800 dark:text-zinc-100">{u.name}</p><p className="text-xs text-zinc-500">@{u.username} · {u.role.replace('_', ' ')}</p></div>
                    <CheckCircle2 className="size-4 text-brand-600" />
                  </div>
                ))}
              </div>
            ) : null}
            {yearClasses.length > 0 && (staff || []).filter((u) => ['class_teacher', 'headteacher'].includes(u.role) && u.id !== user?.id).length > 0 ? (
              <div className="rounded-2xl bg-cream-100 p-4 dark:bg-zinc-800/60">
                <p className="mb-2 text-sm font-semibold text-zinc-700 dark:text-zinc-200">Who teaches each class? (Class teachers see only their own class)</p>
                <div className="grid gap-2 sm:grid-cols-2">
                  {yearClasses.map((c) => (
                    <label key={c.id} className="flex items-center gap-2 text-sm">
                      <span className="w-24 shrink-0 font-medium text-zinc-600 dark:text-zinc-300">{c.name}</span>
                      <Select value={classTeachers[c.id] ?? c.class_teacher_id ?? ''} onChange={(e) => setClassTeachers((m) => ({ ...m, [c.id]: e.target.value }))}>
                        <option value="">— not assigned —</option>
                        {staff.filter((u) => u.id !== user?.id && ['class_teacher', 'headteacher', 'school_admin'].includes(u.role)).map((u) => <option key={u.id} value={u.id}>{u.name}</option>)}
                      </Select>
                    </label>
                  ))}
                </div>
              </div>
            ) : null}
          </div>
        ) : null}

        {step === 5 ? (
          <div className="space-y-5">
            <div>
              <h3 className="text-sm font-semibold text-zinc-800 dark:text-zinc-100">Score weights</h3>
              <p className="mb-3 text-xs text-zinc-500">How much class work and exams count towards the 100% total.</p>
              <div className="grid grid-cols-2 gap-3">
                <Field label="Class work %">
                  <Input type="number" min="0" max="100" value={weights.class} onChange={(e) => { const c = Number(e.target.value); setWeights({ class: c, exam: Math.max(0, 100 - c) }); }} />
                </Field>
                <Field label="Exam %" error={!isValidWeights(weights) ? 'Weights must add up to 100' : ''}>
                  <Input type="number" min="0" max="100" value={weights.exam} onChange={(e) => { const x = Number(e.target.value); setWeights({ exam: x, class: Math.max(0, 100 - x) }); }} />
                </Field>
              </div>
            </div>
            <div>
              <div className="mb-2 flex items-center justify-between">
                <div>
                  <h3 className="text-sm font-semibold text-zinc-800 dark:text-zinc-100">Grading scale</h3>
                  <p className="text-xs text-zinc-500">Default follows the Ghanaian basic school style. Edit, add or remove bands.</p>
                </div>
                <button type="button" className="btn-secondary btn-sm" onClick={() => setScale((s) => [...s, { id: `g${Date.now()}`, min: 0, max: 0, grade: '', remark: '' }])}><Plus className="size-4" />Band</button>
              </div>
              <div className="overflow-x-auto">
                <table className="w-full min-w-[480px] text-sm">
                  <thead><tr className="table-head"><th className="pb-2 pr-2">From %</th><th className="pb-2 pr-2">To %</th><th className="pb-2 pr-2">Grade</th><th className="pb-2 pr-2">Remark</th><th className="pb-2" /></tr></thead>
                  <tbody>
                    {scale.map((b, i) => (
                      <tr key={b.id || i}>
                        <td className="pr-2 py-1"><Input type="number" value={b.min} onChange={(e) => setScale((cur) => cur.map((x, j) => j === i ? { ...x, min: e.target.value } : x))} className="!py-1.5" /></td>
                        <td className="pr-2 py-1"><Input type="number" value={b.max} onChange={(e) => setScale((cur) => cur.map((x, j) => j === i ? { ...x, max: e.target.value } : x))} className="!py-1.5" /></td>
                        <td className="pr-2 py-1"><Input value={b.grade} onChange={(e) => setScale((cur) => cur.map((x, j) => j === i ? { ...x, grade: e.target.value } : x))} className="!py-1.5 !w-20" /></td>
                        <td className="pr-2 py-1"><Input value={b.remark} onChange={(e) => setScale((cur) => cur.map((x, j) => j === i ? { ...x, remark: e.target.value } : x))} className="!py-1.5" /></td>
                        <td className="py-1"><button type="button" className="rounded-lg p-1.5 text-zinc-400 hover:bg-red-50 hover:text-red-600 cursor-pointer" onClick={() => setScale((cur) => cur.filter((_, j) => j !== i))} aria-label="Remove band"><Trash2 className="size-4" /></button></td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              {validateScale(scale).length > 0 ? <p className="mt-2 text-xs font-medium text-red-600">{validateScale(scale)[0]}</p> : null}
            </div>
            <Banner tone="success" icon={Sparkles}>When you finish, you can start adding students and entering scores. Everything works offline.</Banner>
          </div>
        ) : null}

        <div className="mt-6 flex items-center justify-between gap-3 border-t border-cream-300/80 pt-4 dark:border-zinc-800">
          {step > 0 ? <button type="button" className="btn-secondary" onClick={back} disabled={busy}><ArrowLeft className="size-4" />Back</button> : <span />}
          <div className="flex items-center gap-3">
            <button type="button" className="btn-ghost" onClick={() => navigate('/')}>Skip for now</button>
            <button type="button" className="btn-primary" onClick={next} disabled={busy}>
              {busy ? <Spinner /> : null}
              {step === STEPS.length - 1 ? 'Finish setup' : 'Continue'}
              {step === STEPS.length - 1 ? <CheckCircle2 className="size-4" /> : <ArrowRight className="size-4" />}
            </button>
          </div>
        </div>
      </Card>
    </div>
  );
}

function guessYearName(d = new Date()) {
  const y = d.getFullYear();
  // Ghana school year runs September to July.
  const start = d.getMonth() >= 8 ? y : y - 1;
  return `${start}/${start + 1}`;
}
