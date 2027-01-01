// Settings: school profile, staff & roles, years/terms/classes/subjects,
// grading & weights, language & appearance, report card default next-term dates.
import { useEffect, useMemo, useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import {
  Settings as SettingsIcon, School, Users, CalendarRange, SlidersHorizontal, Palette, Plus, Trash2, Upload, Pencil,
  UserPlus, KeyRound, BookOpen, Check, SearchCheck, Copy, ExternalLink, GraduationCap, MessageCircle, CalendarClock, ShieldCheck,
} from 'lucide-react';
import { useApp } from '../ui/context.js';
import {
  PageHeader, Card, CardHeader, Field, Input, Select, Chip, Spinner, Banner, Tabs,
  Modal, Switch, toast, cx,
} from '../ui/kit.jsx';
import { useRows, currentYear, yearClasses, yearTerms, sortedBy } from '../db/useLive.js';
import { db } from '../db/db.js';
import { update, softDelete, saveSetting, getSetting, update as repoUpdate } from '../db/repo.js';
import {
  createYear, setCurrentYear, createClass, createSubject, offerSubjects, assignTeacher, saveWeights, saveGradeScale,
  updateSchoolProfile, createStaff, updateStaff, setStaffPassword, deactivateStaff, reactivateStaff, saveSetupDefaults,
  rolloverYear,
} from '../db/school.js';
import { LEVELS } from '../../shared/constants.js';
import { nextYearName, buildRolloverPlan, levelName } from '../lib/calc/rollover.js';
import { whatsappLink } from '../lib/calc/messages.js';
import { checkerInviteMessage, shareOnWhatsApp } from '../lib/share.js';
import { validateScale, isValidWeights, round2 } from '../lib/calc/grading.js';
import { resizeImageFile } from '../lib/image.js';
import { LANGUAGES } from '../i18n/translations.js';
import { useT, setPrefs, isDark } from '../ui/usePrefs.js';
import { useGradingConfig } from './Results.jsx';
import { DEFAULT_SCORE_WEIGHTS, DEFAULT_GRADE_SCALE } from '../../shared/constants.js';
import { ROLE_LABELS } from '../../shared/constants.js';
import { hashPassword, verifyPassword } from '../../shared/password.js';
import { getSession } from '../sync/engine.js';
import { api } from '../sync/api.js';
import MfaSettingsCard from '../ui/MfaSettingsCard.jsx';
import NotificationSettingsCard from '../ui/NotificationSettingsCard.jsx';
import SecurityCenter from '../ui/SecurityCenter.jsx';

export default function SettingsPage() {
  const { school, user, role, canWrite, online, isAdminLike } = useApp();
  const [tab, setTab] = useState(queryTab() || 'profile');
  const isSchoolAdmin = role === 'school_admin';
  const canEditSchool = isAdminLike && canWrite;

  const tabs = [
    { id: 'profile', label: 'School profile', icon: School },
    ...(isSchoolAdmin ? [{ id: 'staff', label: 'Staff', icon: Users }] : []),
    { id: 'academic', label: 'Years, terms & classes', icon: CalendarRange },
    ...(canEditSchool ? [{ id: 'grading', label: 'Grading & weights', icon: SlidersHorizontal }] : []),
    ...(isAdminLike ? [{ id: 'security', label: 'Security & alerts', icon: ShieldCheck }] : []),
    { id: 'preferences', label: 'Language & appearance', icon: Palette },
    { id: 'account', label: 'My account', icon: KeyRound },
  ];

  if (!school) return null;

  return (
    <div>
      <PageHeader title="Settings" icon={SettingsIcon} subtitle="School details, staff, academic structure, grading, language and appearance." />
      <Tabs className="mb-4" value={tab} onChange={(v) => { setTab(v); history.replaceState(null, '', `?tab=${v}`); }} tabs={tabs} />
      {tab === 'profile' ? <ProfileTab school={school} canEdit={canEditSchool} /> : null}
      {tab === 'staff' && isSchoolAdmin ? <StaffTab school={school} me={user} /> : null}
      {tab === 'academic' ? <AcademicTab school={school} canEdit={canEditSchool} role={role} me={user} /> : null}
      {tab === 'grading' && canEditSchool ? <GradingTab schoolId={school.id} /> : null}
      {tab === 'security' && isAdminLike ? <SecurityCenter schoolName={school.name} /> : null}
      {tab === 'preferences' ? <PreferencesTab /> : null}
      {tab === 'account' ? <AccountTab user={user} /> : null}
    </div>
  );
}

function queryTab() {
  if (typeof window === 'undefined') return null;
  return new URLSearchParams(window.location.search).get('tab');
}

// ---------- Profile ----------

function ProfileTab({ school, canEdit }) {
  const profileOf = (s) => ({
    name: s?.name || '', motto: s?.motto || '', address: s?.address || '', phone: s?.phone || '',
    email: s?.email || '', headteacher_name: s?.headteacher_name || s?.headmaster_name || '', logo: s?.logo || null,
  });
  const [form, setForm] = useState(() => profileOf(school));
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  useEffect(() => {
    setForm(profileOf(school));
  }, [school.id, school.updated_at]);

  async function save(e) {
    e.preventDefault();
    if (!form.name.trim()) { setError('School name is required.'); return; }
    setSaving(true); setError('');
    try {
      await updateSchoolProfile(school, { ...form, name: form.name.trim() });
      toast('School profile saved');
    } catch (err) { setError(err.message || 'Could not save.'); }
    finally { setSaving(false); }
  }

  return (
    <div className="space-y-4">
      <Card className="p-5">
        <form onSubmit={save} className="space-y-4">
        <div className="flex flex-col gap-4 sm:flex-row sm:items-center">
          <div className="flex size-24 shrink-0 items-center justify-center overflow-hidden rounded-2xl border-2 border-dashed border-zinc-300 bg-cream-100 dark:border-zinc-700 dark:bg-zinc-800">
            {form.logo ? <img src={form.logo} alt="School logo" className="size-full object-cover" /> : <School className="size-8 text-zinc-400" />}
          </div>
          <div className="flex flex-wrap gap-2">
            <label className={cx('btn-secondary btn-sm', !canEdit && 'pointer-events-none opacity-50')}>
              <Upload className="size-4" />Upload logo
              <input type="file" accept="image/*" disabled={!canEdit} className="hidden" onChange={async (e) => {
                const file = e.target.files?.[0]; if (!file) return;
                try { const logo = await resizeImageFile(file, { max: 256, quality: 0.85 }); setForm((f) => ({ ...f, logo })); }
                catch (err) { setError(err.message); }
              }} />
            </label>
            {form.logo && canEdit ? <button type="button" className="btn-ghost btn-sm" onClick={() => setForm((f) => ({ ...f, logo: null }))}>Remove</button> : null}
            <p className="w-full text-xs text-zinc-500">Shown on report cards, receipts and the dashboard.</p>
          </div>
        </div>
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="School name" required className="sm:col-span-2"><Input value={form.name} disabled={!canEdit} onChange={(e) => setForm((f) => ({ ...f, name: e.target.value }))} /></Field>
          <Field label="Motto"><Input value={form.motto} disabled={!canEdit} onChange={(e) => setForm((f) => ({ ...f, motto: e.target.value }))} /></Field>
          <Field label="Headteacher's name"><Input value={form.headteacher_name} disabled={!canEdit} onChange={(e) => setForm((f) => ({ ...f, headteacher_name: e.target.value }))} /></Field>
          <Field label="Phone"><Input type="tel" value={form.phone} disabled={!canEdit} onChange={(e) => setForm((f) => ({ ...f, phone: e.target.value }))} /></Field>
          <Field label="Email"><Input type="email" value={form.email} disabled={!canEdit} onChange={(e) => setForm((f) => ({ ...f, email: e.target.value }))} /></Field>
          <Field label="Address" className="sm:col-span-2"><Input value={form.address} disabled={!canEdit} onChange={(e) => setForm((f) => ({ ...f, address: e.target.value }))} /></Field>
        </div>
          {error ? <Banner tone="danger">{error}</Banner> : null}
          {canEdit ? <div className="flex justify-end"><button type="submit" className="btn-primary" disabled={saving}>{saving ? <Spinner /> : null}Save profile</button></div> : <p className="text-xs text-zinc-500">Only school admins and headteachers can edit the school profile.</p>}
        </form>
      </Card>
      <ResultsCheckerCard school={school} canEdit={canEdit} />
      {canEdit ? <NotificationSettingsCard school={school} canEdit={canEdit} /> : null}
    </div>
  );
}

// ---------- Public results checker (parents) ----------

function ResultsCheckerCard({ school, canEdit }) {
  const [enabled, setEnabled] = useState(null);
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    let alive = true;
    getSetting(school.id, 'results_checker', { enabled: false }).then((v) => { if (alive) setEnabled(Boolean(v?.enabled)); });
    return () => { alive = false; };
  }, [school.id]);

  async function toggle(on) {
    setBusy(true);
    try {
      await saveSetting(school.id, 'results_checker', { enabled: on });
      setEnabled(on);
      toast(on ? 'Parent results checker is ON' : 'Parent results checker is OFF');
    } catch (err) { toast(err.message || 'Could not save.', 'error'); }
    finally { setBusy(false); }
  }

  const link = `${window.location.origin}/check`;
  return (
    <Card className="p-5">
      <CardHeader className="!border-0 !px-0 !pb-3"
        title={<span className="flex items-center gap-2"><SearchCheck className="size-4" />Public results checker</span>}
        subtitle="Let parents check their ward's results online, without an account. Only schools with this switched on appear on the checker page." />
      {enabled === null ? <Spinner /> : (
        <div className="space-y-3">
          <div className="flex items-center gap-3">
            <Switch checked={enabled} onChange={toggle} disabled={!canEdit || busy} label="Public results checker" />
            <span className="text-sm font-medium text-zinc-700 dark:text-zinc-200">{enabled ? 'Parents can check results online' : 'Results checking is off'}</span>
          </div>
          {enabled ? (
            <div className="rounded-xl bg-cream-100 p-3 text-sm dark:bg-zinc-800/70">
              <p className="mb-2 text-zinc-600 dark:text-zinc-300">Share this link with parents (WhatsApp works well):</p>
              <div className="flex flex-wrap items-center gap-2">
                <code className="rounded-lg bg-white px-2.5 py-1.5 text-xs font-semibold text-brand-900 dark:bg-zinc-900 dark:text-brand-200">{link}</code>
                <button type="button" className="btn-secondary btn-sm" onClick={() => { navigator.clipboard?.writeText(link).then(() => toast('Link copied')).catch(() => toast('Copy failed — select the link manually', 'error')); }}>
                  <Copy className="size-3.5" />Copy
                </button>
                <button type="button" className="btn-secondary btn-sm" onClick={() => shareOnWhatsApp('', checkerInviteMessage({ schoolName: school.name, url: link }))}>
                  <MessageCircle className="size-3.5" />WhatsApp
                </button>
                <a href={link} target="_blank" rel="noreferrer" className="btn-ghost btn-sm"><ExternalLink className="size-3.5" />Open</a>
              </div>
              <p className="mt-2 text-xs leading-relaxed text-zinc-500 dark:text-zinc-400">
                Parents choose the school and enter the student's index number and date of birth. They see subject scores,
                grades, position, attendance, fee balance and remarks — never the full class list.
              </p>
            </div>
          ) : (
            <p className="text-xs leading-relaxed text-zinc-500 dark:text-zinc-400">
              When on, anyone with the link who knows a student's index number and date of birth can see that student's results.
              Turn it off at any time.
            </p>
          )}
          {!canEdit ? <p className="text-xs text-zinc-500">Only school admins and headteachers can change this.</p> : null}
        </div>
      )}
    </Card>
  );
}

// ---------- Staff ----------

function StaffTab({ school, me }) {
  const staff = useLiveQuery(async () => {
    const rows = await db.users.where('school_id').equals(school.id).toArray();
    return rows.filter((u) => !u.deleted_at).sort((a, b) => String(a.name).localeCompare(String(b.name)));
  }, [school.id]);
  // Who teaches what this year — shown on each teacher's row so gaps are obvious.
  const teaching = useLiveQuery(async () => {
    const [years, classes, subjects, assignments] = await Promise.all([
      db.academicYears.where('school_id').equals(school.id).toArray(),
      db.classes.where('school_id').equals(school.id).toArray(),
      db.subjects.where('school_id').equals(school.id).toArray(),
      db.teachingAssignments.where('school_id').equals(school.id).toArray(),
    ]);
    const live = (rows) => rows.filter((r) => !r.deleted_at);
    const year = currentYear(live(years));
    const classById = new Map(live(classes).map((c) => [c.id, c]));
    const subjectById = new Map(live(subjects).map((s) => [s.id, s]));
    const byTeacher = {};
    for (const a of live(assignments)) {
      if (year && a.year_id !== year.id) continue;
      if (!a.teacher_id) continue;
      const cls = classById.get(a.class_id);
      if (!cls) continue;
      const entry = (byTeacher[a.teacher_id] ||= { classTeacherOf: [], subjects: [] });
      if (a.kind === 'class') entry.classTeacherOf.push(cls.name);
      else {
        const subject = subjectById.get(a.subject_id);
        if (subject) entry.subjects.push(`${cls.name}: ${subject.short_name || subject.name}`);
      }
    }
    for (const c of live(classes)) {
      if (year && c.year_id !== year.id) continue;
      if (c.class_teacher_id) {
        const entry = (byTeacher[c.class_teacher_id] ||= { classTeacherOf: [], subjects: [] });
        if (!entry.classTeacherOf.includes(c.name)) entry.classTeacherOf.push(c.name);
      }
    }
    return byTeacher;
  }, [school.id]);
  const [adding, setAdding] = useState(false);
  const [editing, setEditing] = useState(null);
  const [pwUser, setPwUser] = useState(null);
  const [assigning, setAssigning] = useState(null);
  const [busy, setBusy] = useState(false);

  const roleOptions = ['school_admin', 'headteacher', 'class_teacher', 'subject_teacher', 'accountant'];
  const isTeacherRole = (r) => ['class_teacher', 'subject_teacher', 'headteacher', 'school_admin'].includes(r);

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between gap-3">
        <p className="text-sm text-zinc-500 dark:text-zinc-400">{staff?.length || 0} staff account{staff?.length === 1 ? '' : 's'} · teachers only see their own classes and subjects</p>
        <button type="button" className="btn-primary" onClick={() => setAdding(true)}><UserPlus className="size-4" />Add staff</button>
      </div>
      <Card className="overflow-hidden">
        {!staff ? <div className="p-8 text-center"><Spinner /></div> : (
          <ul className="divide-y divide-cream-300/80 dark:divide-zinc-800">
            {staff.map((u) => {
              const t = teaching?.[u.id];
              return (
              <li key={u.id} className="flex flex-wrap items-center gap-3 px-4 py-3">
                <span className="flex size-10 items-center justify-center rounded-xl bg-brand-100 text-sm font-bold text-brand-800 dark:bg-brand-500/20 dark:text-brand-200">{String(u.name || '?').split(/\s+/).map((p) => p[0]).slice(0, 2).join('').toUpperCase()}</span>
                <div className="min-w-0 flex-1">
                  <p className="flex items-center gap-1.5 text-sm font-semibold text-zinc-800 dark:text-zinc-100">{u.name}{u.id === me.id ? <Chip tone="green">You</Chip> : null}{u.active === false ? <Chip tone="red">Disabled</Chip> : null}</p>
                  <p className="text-xs text-zinc-500">@{u.username} · {ROLE_LABELS[u.role] || u.role}{u.phone ? ` · ${u.phone}` : ''}</p>
                  {isTeacherRole(u.role) ? (
                    <p className="mt-0.5 text-xs text-zinc-600 dark:text-zinc-300">
                      {t && (t.classTeacherOf.length || t.subjects.length)
                        ? <>{t.classTeacherOf.length ? <span className="font-semibold text-brand-800 dark:text-brand-300">Class teacher: {t.classTeacherOf.join(', ')}</span> : null}{t.classTeacherOf.length && t.subjects.length ? ' · ' : ''}{t.subjects.length ? `Teaches ${t.subjects.join(' · ')}` : ''}</>
                        : <span className="text-gold-700 dark:text-gold-400">No classes or subjects assigned yet</span>}
                    </p>
                  ) : null}
                </div>
                {u.id !== me.id ? (
                  <div className="flex flex-wrap gap-1">
                    {isTeacherRole(u.role) && u.active !== false ? (
                      <button type="button" className="btn-secondary btn-sm" onClick={() => setAssigning(u)}><BookOpen className="size-3.5" />Classes &amp; subjects</button>
                    ) : null}
                    <button type="button" className="btn-ghost btn-sm" onClick={() => setEditing(u)}><Pencil className="size-3.5" />Edit</button>
                    <button type="button" className="btn-ghost btn-sm" onClick={() => setPwUser(u)}><KeyRound className="size-3.5" />Password</button>
                    {u.active === false
                      ? <button type="button" className="btn-ghost btn-sm" onClick={async () => { await reactivateStaff(u.id); toast('Staff re-enabled'); }}>Enable</button>
                      : <button type="button" className="btn-ghost btn-sm text-red-600" onClick={async () => { await deactivateStaff(u.id); toast('Staff disabled'); }}>Disable</button>}
                  </div>
                ) : null}
              </li>
              );
            })}
          </ul>
        )}
      </Card>

      {adding ? <StaffModal school={school} onClose={() => setAdding(false)} /> : null}
      {editing ? <EditStaffModal staff={editing} onClose={() => setEditing(null)} /> : null}
      {pwUser ? <PasswordModal staff={pwUser} onClose={() => setPwUser(null)} /> : null}
      {assigning ? <TeacherAssignModal school={school} teacher={assigning} onClose={() => setAssigning(null)} /> : null}
      <p className="text-xs leading-relaxed text-zinc-500">
        A new staff member signs in on any device that has synced with their username and the password you set. Ask them to change it from Settings → My account after first sign-in.
      </p>
    </div>
  );
}

function StaffModal({ school, onClose }) {
  const [form, setForm] = useState({ name: '', username: '', phone: '', password: '', role: 'class_teacher' });
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  async function submit(e) {
    e.preventDefault(); setError(''); setBusy(true);
    try {
      await createStaff(school.id, { ...form, name: form.name.trim(), username: form.username.trim(), password: form.password });
      toast(['class_teacher', 'subject_teacher'].includes(form.role)
        ? 'Account created — tap "Classes & subjects" on their row to assign what they teach'
        : 'Staff account created');
      onClose();
    } catch (err) { setError(err.message || 'Could not create account'); }
    finally { setBusy(false); }
  }
  return (
    <Modal open onClose={onClose} title="Add staff" subtitle="They can sign in right away with this username and password.">
      <form onSubmit={submit} className="space-y-3">
        {error ? <Banner tone="danger">{error}</Banner> : null}
        <Field label="Full name" required><Input autoFocus value={form.name} onChange={(e) => setForm((f) => ({ ...f, name: e.target.value }))} placeholder="e.g. Ama Darko" required /></Field>
        <div className="grid gap-3 sm:grid-cols-2">
          <Field label="Username" required hint="Lowercase, no spaces"><Input autoCapitalize="none" value={form.username} onChange={(e) => setForm((f) => ({ ...f, username: e.target.value }))} placeholder="e.g. amadarko" required /></Field>
          <Field label="Temporary password" required hint="At least 6 characters"><Input value={form.password} onChange={(e) => setForm((f) => ({ ...f, password: e.target.value }))} placeholder="They can change it later" required minLength={6} /></Field>
          <Field label="Role" required>
            <Select value={form.role} onChange={(e) => setForm((f) => ({ ...f, role: e.target.value }))}>
              <option value="class_teacher">Class Teacher — own class only</option>
              <option value="subject_teacher">Subject Teacher — own subjects only</option>
              <option value="headteacher">Headteacher</option>
              <option value="accountant">Accountant — fees only</option>
              <option value="school_admin">School Admin — everything</option>
            </Select>
          </Field>
          <Field label="Phone" hint="Optional"><Input type="tel" value={form.phone} onChange={(e) => setForm((f) => ({ ...f, phone: e.target.value }))} /></Field>
        </div>
        <div className="flex justify-end gap-2 pt-2">
          <button type="button" className="btn-secondary" onClick={onClose} disabled={busy}>Cancel</button>
          <button type="submit" className="btn-primary" disabled={busy}>{busy ? <Spinner /> : null}Create account</button>
        </div>
      </form>
    </Modal>
  );
}

function EditStaffModal({ staff, onClose }) {
  const [form, setForm] = useState({ name: staff.name || '', phone: staff.phone || '', role: staff.role });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  async function save(e) {
    e.preventDefault(); setBusy(true); setError('');
    try { await updateStaff(staff.id, { name: form.name.trim(), phone: form.phone.trim(), role: form.role }); toast('Staff updated'); onClose(); }
    catch (err) { setError(err.message || 'Could not save'); } finally { setBusy(false); }
  }
  return (
    <Modal open onClose={onClose} title={`Edit ${staff.name}`} size="sm"
      footer={<><button type="button" className="btn-secondary" onClick={onClose}>Cancel</button><button type="submit" form="edit-staff-form" className="btn-primary" disabled={busy}>{busy ? <Spinner /> : null}Save</button></>}>
      <form id="edit-staff-form" onSubmit={save} className="space-y-3">
        {error ? <Banner tone="danger">{error}</Banner> : null}
        <Field label="Full name" required><Input value={form.name} onChange={(e) => setForm((f) => ({ ...f, name: e.target.value }))} required /></Field>
        <Field label="Phone"><Input type="tel" value={form.phone} onChange={(e) => setForm((f) => ({ ...f, phone: e.target.value }))} /></Field>
        <Field label="Role">
          <Select value={form.role} onChange={(e) => setForm((f) => ({ ...f, role: e.target.value }))}>
            {Object.entries(ROLE_LABELS).filter(([r]) => r !== 'super_admin').map(([r, label]) => <option key={r} value={r}>{label}</option>)}
          </Select>
        </Field>
        <p className="text-xs text-zinc-500">Username cannot be changed: @{staff.username}</p>
      </form>
    </Modal>
  );
}

function PasswordModal({ staff, onClose }) {
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  async function save(e) {
    e.preventDefault(); setError('');
    if (password.length < 6) { setError('Password must be at least 6 characters.'); return; }
    setBusy(true);
    try { await setStaffPassword(staff.id, password); toast(`Password reset for ${staff.name}`); onClose(); }
    catch (err) { setError(err.message || 'Could not reset password'); } finally { setBusy(false); }
  }
  return (
    <Modal open onClose={onClose} title={`Reset password`} subtitle={`${staff.name} · @${staff.username}`} size="sm"
      footer={<><button type="button" className="btn-secondary" onClick={onClose}>Cancel</button><button type="submit" form="pw-form" className="btn-primary" disabled={busy}>{busy ? <Spinner /> : null}Set password</button></>}>
      <form id="pw-form" onSubmit={save} className="space-y-3">
        {error ? <Banner tone="danger">{error}</Banner> : null}
        <Field label="New temporary password" hint="Give it to them; they can change it in Settings → My account.">
          <Input autoFocus value={password} onChange={(e) => setPassword(e.target.value)} placeholder="At least 6 characters" minLength={6} required />
        </Field>
      </form>
    </Modal>
  );
}

/** Assign one teacher to classes and subjects — the teacher-side view of "who teaches what". */
function TeacherAssignModal({ school, teacher, onClose }) {
  const data = useLiveQuery(async () => {
    const [years, classes, subjects, classSubjects, assignments] = await Promise.all([
      db.academicYears.where('school_id').equals(school.id).toArray(),
      db.classes.where('school_id').equals(school.id).toArray(),
      db.subjects.where('school_id').equals(school.id).toArray(),
      db.classSubjects.where('school_id').equals(school.id).toArray(),
      db.teachingAssignments.where('school_id').equals(school.id).toArray(),
    ]);
    const live = (rows) => rows.filter((r) => !r.deleted_at);
    const year = currentYear(live(years));
    const yearClassList = year ? yearClasses(live(classes), year.id) : [];
    const subjectById = new Map(live(subjects).map((s) => [s.id, s]));
    const links = live(classSubjects);
    const myAssignments = live(assignments).filter((a) => a.teacher_id === teacher.id && (!year || a.year_id === year.id));
    return { year, classes: yearClassList, subjectById, links, myAssignments };
  }, [school.id, teacher.id]);

  if (!data) return null;
  const { year, classes, subjectById, links, myAssignments } = data;

  const isClassTeacherOf = (cls) => cls.class_teacher_id === teacher.id;
  const subjectAssignment = (cls, subjectId) => myAssignments.find((a) => a.kind === 'subject' && a.class_id === cls.id && a.subject_id === subjectId);

  async function toggleClassTeacher(cls, on) {
    try {
      if (on) {
        await update('classes', cls.id, { class_teacher_id: teacher.id });
        await assignTeacher(school.id, { yearId: year.id, teacherId: teacher.id, classId: cls.id, kind: 'class' });
        toast(`${teacher.name} is now class teacher of ${cls.name}`);
      } else {
        await update('classes', cls.id, { class_teacher_id: null });
        const mine = myAssignments.filter((a) => a.kind === 'class' && a.class_id === cls.id);
        for (const a of mine) await softDelete('teachingAssignments', a.id);
        toast(`${teacher.name} is no longer class teacher of ${cls.name}`);
      }
    } catch (err) { toast(err.message || 'Could not save', 'error'); }
  }

  async function toggleSubject(cls, subjectId, on) {
    try {
      if (on) {
        await assignTeacher(school.id, { yearId: year.id, teacherId: teacher.id, classId: cls.id, subjectId, kind: 'subject' });
        toast(`${teacher.name} now teaches ${subjectById.get(subjectId)?.name || 'the subject'} in ${cls.name}`);
      } else {
        const a = subjectAssignment(cls, subjectId);
        if (a) await softDelete('teachingAssignments', a.id);
      }
    } catch (err) { toast(err.message || 'Could not save', 'error'); }
  }

  return (
    <Modal open onClose={onClose} title={`${teacher.name} — classes & subjects`} subtitle={year ? `Tick what ${String(teacher.name || '').split(/\s+/)[0] || 'this teacher'} teaches in ${year.name}. Changes save immediately.` : 'Set up an academic year first.'} size="lg">
      {!year ? <Banner tone="warning">No academic year yet — create one in Years, terms &amp; classes first.</Banner> : classes.length === 0 ? (
        <Banner tone="warning">No classes in {year.name} yet — add them in Years, terms &amp; classes first.</Banner>
      ) : (
        <div className="space-y-3">
          {classes.map((cls) => {
            const offered = links.filter((cs) => cs.class_id === cls.id)
              .map((cs) => ({ link: cs, subject: subjectById.get(cs.subject_id) }))
              .filter((x) => x.subject)
              .sort((a, b) => (a.link.order ?? 99) - (b.link.order ?? 99));
            const ct = isClassTeacherOf(cls);
            const otherTeacher = cls.class_teacher_id && !ct;
            return (
              <div key={cls.id} className="rounded-2xl border border-cream-300 p-3.5 dark:border-zinc-800">
                <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
                  <p className="font-semibold text-zinc-800 dark:text-zinc-100">{cls.name}</p>
                  {otherTeacher ? (
                    <Chip tone="zinc">Class teacher: someone else</Chip>
                  ) : (
                    <label className="flex cursor-pointer items-center gap-2 text-xs font-semibold text-zinc-600 dark:text-zinc-300">
                      <input type="checkbox" checked={ct} onChange={(e) => toggleClassTeacher(cls, e.target.checked)} className="size-4 accent-brand-700 dark:accent-brand-400" />
                      Class teacher of {cls.name}
                    </label>
                  )}
                </div>
                {offered.length === 0 ? (
                  <p className="text-xs text-zinc-500">No subjects offered in {cls.name} yet — tick them under &ldquo;Subjects &amp; teachers&rdquo; on the class card first.</p>
                ) : (
                  <div className="flex flex-wrap gap-2">
                    {offered.map(({ subject }) => {
                      const on = Boolean(subjectAssignment(cls, subject.id));
                      return (
                        <label key={subject.id} className={cx('flex cursor-pointer items-center gap-1.5 rounded-full border px-3 py-1.5 text-xs font-semibold transition', on ? 'border-brand-500 bg-brand-50 text-brand-900 dark:border-brand-400 dark:bg-brand-500/15 dark:text-brand-200' : 'border-cream-300 text-zinc-600 dark:border-zinc-700 dark:text-zinc-300')}>
                          <input type="checkbox" checked={on} onChange={(e) => toggleSubject(cls, subject.id, e.target.checked)} className="size-3.5 accent-brand-700 dark:accent-brand-400" />
                          {subject.name}
                        </label>
                      );
                    })}
                  </div>
                )}
              </div>
            );
          })}
          <p className="text-xs leading-relaxed text-zinc-500">Subject teachers see only the classes and subjects ticked here. The class teacher sees every subject in their own class.</p>
        </div>
      )}
      <div className="mt-4 flex justify-end"><button type="button" className="btn-primary" onClick={onClose}><Check className="size-4" />Done</button></div>
    </Modal>
  );
}

// ---------- Academic structure ----------

function AcademicTab({ school, canEdit, role, me }) {
  const years = useRows('academicYears');
  const terms = useRows('terms');
  const classes = useRows('classes');
  const subjects = useRows('subjects');
  const classSubjects = useRows('classSubjects');
  const assignments = useRows('teachingAssignments');
  const staff = useLiveQuery(async () => (await db.users.where('school_id').equals(school.id).toArray()).filter((u) => !u.deleted_at && u.role !== 'super_admin'), [school.id]);
  const current = currentYear(years);
  const [selectedYearId, setSelectedYearId] = useState('');
  useEffect(() => { if (!selectedYearId && current) setSelectedYearId(current.id); }, [current?.id, selectedYearId]);
  const year = (years || []).find((y) => y.id === selectedYearId) || current;
  const yearTermList = yearTerms(terms, year?.id);
  const yearClassList = yearClasses(classes, year?.id);

  const [newYear, setNewYear] = useState('');
  const [newClass, setNewClass] = useState({ level: 'b1', name: '', classTeacherId: '' });
  const [newSubject, setNewSubject] = useState({ name: '', shortName: '' });
  const [manageClass, setManageClass] = useState(null);
  const [rolloverOpen, setRolloverOpen] = useState(false);
  const [busy, setBusy] = useState(false);

  const isClassTeacher = role === 'class_teacher';

  return (
    <div className="space-y-5">
      <Card className="p-5">
        <CardHeader className="!border-0 !px-0 !pb-4" title="Academic years" subtitle="Each year has Term 1, Term 2 and Term 3. Scores, fees and attendance belong to a term." />
        <div className="flex flex-wrap gap-2">
          {(years || []).map((y) => (
            <button key={y.id} type="button" onClick={() => setSelectedYearId(y.id)}
              className={cx('rounded-xl border px-3.5 py-2 text-sm font-semibold transition cursor-pointer', y.id === year?.id ? 'border-brand-500 bg-brand-50 text-brand-900 dark:border-brand-400 dark:bg-brand-500/10 dark:text-brand-200' : 'border-cream-300 text-zinc-600 dark:border-zinc-700 dark:text-zinc-300')}>
              {y.name}{y.is_current ? ' · current' : ''}
            </button>
          ))}
        </div>
        {canEdit ? (
          <div className="mt-4 flex flex-wrap items-end gap-2 border-t border-cream-300/80 pt-4 dark:border-zinc-800">
            <Field label="Add a new year" className="w-44"><Input value={newYear} onChange={(e) => setNewYear(e.target.value)} placeholder="e.g. 2026/2027" /></Field>
            <button type="button" className="btn-secondary" disabled={busy || !newYear.trim()} onClick={async () => {
              setBusy(true);
              try { const { year: created } = await createYear(school.id, { name: newYear.trim(), makeCurrent: true }); setSelectedYearId(created.id); setNewYear(''); toast(`${created.name} added with 3 terms`); }
              catch (err) { toast(err.message, 'error'); } finally { setBusy(false); }
            }}><Plus className="size-4" />Add year</button>
            {year && !year.is_current ? <button type="button" className="btn-ghost" onClick={async () => { await setCurrentYear(school.id, year.id); toast(`${year.name} is now the current year`); }}>Make {year.name} current</button> : null}
          </div>
        ) : null}
        {canEdit && current && yearClasses(classes, current.id).length > 0 ? (
          <div className="mt-4 flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-gold-300 bg-gold-200/40 px-4 py-3 dark:border-gold-500/40 dark:bg-gold-500/10">
            <div className="min-w-0">
              <p className="flex items-center gap-2 text-sm font-semibold text-zinc-900 dark:text-zinc-50"><GraduationCap className="size-4" />Finished with {current.name}?</p>
              <p className="text-xs leading-relaxed text-zinc-600 dark:text-zinc-300">Start the next academic year in one click: new terms, new classes, and every student promoted (JHS 3 graduates). This year's results stay untouched.</p>
            </div>
            <button type="button" className="btn-gold shrink-0" onClick={() => setRolloverOpen(true)}><CalendarClock className="size-4" />Start {nextYearName(current.name) || 'next year'}</button>
          </div>
        ) : null}
      </Card>

      {year ? (
        <>
          <Card className="p-5">
            <CardHeader className="!border-0 !px-0 !pb-3" title={`Terms · ${year.name}`} subtitle="Term dates show on report cards and help the dashboard find the current term." />
            <div className="grid gap-3 sm:grid-cols-3">
              {yearTermList.map((t) => <TermCard key={t.id} term={t} canEdit={canEdit} />)}
            </div>
          </Card>

          <Card className="p-5">
            <CardHeader className="!border-0 !px-0 !pb-4" title={`Classes · ${year.name}`} subtitle="Set the class teacher and the subjects offered in each class." />
            <div className="grid gap-3 sm:grid-cols-2">
              {yearClassList.map((c) => {
                const offered = (classSubjects || []).filter((cs) => cs.class_id === c.id).length;
                const teacher = (staff || []).find((u) => u.id === c.class_teacher_id);
                const count = (assignments || []).filter((a) => !a.deleted_at && a.year_id === year.id && a.class_id === c.id && a.kind === 'subject').length;
                return (
                  <div key={c.id} className="rounded-2xl border border-cream-300 p-4 dark:border-zinc-800">
                    <div className="flex items-center justify-between gap-2">
                      <p className="font-semibold text-zinc-800 dark:text-zinc-100">{c.name}</p>
                      <Chip tone={teacher ? 'green' : 'gold'}>{teacher ? teacher.name : 'No class teacher'}</Chip>
                    </div>
                    <p className="mt-1 text-xs text-zinc-500">{offered} subject{offered === 1 ? '' : 's'} offered{count ? ` · ${count} subject teacher${count === 1 ? '' : 's'} assigned` : ''}</p>
                    {canEdit || isClassTeacher ? (
                      <div className="mt-2 flex gap-1">
                        <button type="button" className="btn-secondary btn-sm" onClick={() => setManageClass(c)}><BookOpen className="size-3.5" />Subjects &amp; teachers</button>
                        {canEdit ? <button type="button" className="btn-ghost btn-sm text-red-600" onClick={async () => { if (confirm(`Remove ${c.name} from ${year.name}? Scores stay saved.`)) { await softDelete('classes', c.id); toast('Class removed'); } }}><Trash2 className="size-3.5" /></button> : null}
                      </div>
                    ) : null}
                  </div>
                );
              })}
              {yearClassList.length === 0 ? <p className="text-sm text-zinc-500">No classes in {year.name} yet.</p> : null}
            </div>
            {!canEdit ? (
              <p className="mt-3 rounded-xl bg-cream-100 px-3 py-2 text-xs text-zinc-600 dark:bg-zinc-800/60 dark:text-zinc-300">
                {isClassTeacher ? 'You can set the subjects offered in your own class. ' : ''}Only the school admin or headteacher can assign teachers to subjects — ask them to use Settings → Staff → &ldquo;Classes &amp; subjects&rdquo;.
              </p>
            ) : null}
            {canEdit ? (
              <div className="mt-4 grid items-end gap-2 border-t border-cream-300/80 pt-4 sm:grid-cols-4 dark:border-zinc-800">
                <Field label="Level"><Select value={newClass.level} onChange={(e) => setNewClass((f) => ({ ...f, level: e.target.value, name: LEVELS.find((l) => l.id === e.target.value)?.name || '' }))}>{LEVELS.map((l) => <option key={l.id} value={l.id}>{l.name}</option>)}</Select></Field>
                <Field label="Class name" hint="Add A/B for streams"><Input value={newClass.name} onChange={(e) => setNewClass((f) => ({ ...f, name: e.target.value }))} placeholder={LEVELS.find((l) => l.id === newClass.level)?.name || 'Class name'} /></Field>
                <Field label="Class teacher"><Select value={newClass.classTeacherId} onChange={(e) => setNewClass((f) => ({ ...f, classTeacherId: e.target.value }))}><option value="">— not assigned —</option>{(staff || []).filter((u) => u.role !== 'accountant').map((u) => <option key={u.id} value={u.id}>{u.name}</option>)}</Select></Field>
                <button type="button" className="btn-secondary" onClick={async () => {
                  const name = newClass.name.trim() || LEVELS.find((l) => l.id === newClass.level)?.name || 'Class';
                  if (yearClassList.some((c) => c.name.toLowerCase() === name.toLowerCase())) { toast('A class with that name already exists', 'error'); return; }
                  const created = await createClass(school.id, { yearId: year.id, level: newClass.level, name, classTeacherId: newClass.classTeacherId || null });
                  if (newClass.classTeacherId) await assignTeacher(school.id, { yearId: year.id, teacherId: newClass.classTeacherId, classId: created.id, kind: 'class' });
                  setNewClass({ level: newClass.level, name: '', classTeacherId: '' });
                  toast(`${name} added`);
                }}><Plus className="size-4" />Add class</button>
              </div>
            ) : null}
          </Card>
        </>
      ) : null}

      <Card className="p-5">
        <CardHeader className="!border-0 !px-0 !pb-4" title="Subjects" subtitle="Subjects taught at the school. Offer them per class in the class settings above." />
        <div className="flex flex-wrap gap-2">
          {(subjects || []).map((s) => (
            <span key={s.id} className="inline-flex items-center gap-1.5 rounded-full bg-cream-200 px-3 py-1.5 text-sm text-zinc-700 dark:bg-zinc-800 dark:text-zinc-200">
              {s.name} <span className="text-xs text-zinc-400">{s.short_name}</span>
              {canEdit ? <button type="button" className="rounded-full p-0.5 text-zinc-400 hover:bg-red-100 hover:text-red-600 cursor-pointer" onClick={async () => { await softDelete('subjects', s.id); toast('Subject removed'); }} aria-label={`Remove ${s.name}`}><Trash2 className="size-3.5" /></button> : null}
            </span>
          ))}
        </div>
        {canEdit ? (
          <div className="mt-4 flex flex-wrap items-end gap-2 border-t border-cream-300/80 pt-4 dark:border-zinc-800">
            <Field label="New subject" className="w-56"><Input value={newSubject.name} onChange={(e) => setNewSubject((f) => ({ ...f, name: e.target.value }))} placeholder="e.g. French" /></Field>
            <Field label="Short name" className="w-28"><Input value={newSubject.shortName} onChange={(e) => setNewSubject((f) => ({ ...f, shortName: e.target.value }))} placeholder="FRE" /></Field>
            <button type="button" className="btn-secondary" disabled={!newSubject.name.trim()} onClick={async () => {
              if ((subjects || []).some((s) => s.name.toLowerCase() === newSubject.name.trim().toLowerCase())) { toast('That subject exists', 'error'); return; }
              await createSubject(school.id, { name: newSubject.name.trim(), shortName: newSubject.shortName.trim().toUpperCase() });
              setNewSubject({ name: '', shortName: '' }); toast('Subject added');
            }}><Plus className="size-4" />Add subject</button>
          </div>
        ) : null}
      </Card>

      {manageClass && year ? (
        <ClassManageModal school={school} year={year} klass={manageClass} subjects={subjects || []} classSubjects={classSubjects || []} staff={staff || []} assignments={assignments || []} canEdit={canEdit} onClose={() => setManageClass(null)} />
      ) : null}
      {rolloverOpen && current ? (
        <RolloverModal school={school} fromYear={current} classes={yearClasses(classes, current.id)} years={years || []} onClose={() => setRolloverOpen(false)} />
      ) : null}
    </div>
  );
}

/** One-click academic-year rollover: preview the promotion, then create the next year. */
function RolloverModal({ school, fromYear, classes, years, onClose }) {
  const [name, setName] = useState(() => nextYearName(fromYear.name) || '');
  const [destinations, setDestinations] = useState({});
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [result, setResult] = useState(null);

  // Active students per class this year.
  const counts = useLiveQuery(async () => {
    const [enrollments, students] = await Promise.all([db.enrollments.toArray(), db.students.toArray()]);
    const liveStudents = new Set(students.filter((s) => !s.deleted_at && s.school_id === school.id).map((s) => s.id));
    const out = {};
    for (const c of classes) {
      out[c.id] = new Set(enrollments.filter((e) => !e.deleted_at && e.year_id === fromYear.id && e.class_id === c.id && e.status !== 'left' && liveStudents.has(e.student_id)).map((e) => e.student_id)).size;
    }
    return out;
  }, [school.id, fromYear.id, classes.length]) || {};

  const plan = useMemo(() => buildRolloverPlan({ classes, counts, destinations }), [classes, counts, destinations]);
  const nameTaken = years.some((y) => !y.deleted_at && y.name.toLowerCase() === name.trim().toLowerCase());

  async function run() {
    setBusy(true); setError('');
    try {
      const summary = await rolloverYear(school.id, { fromYearId: fromYear.id, name: name.trim(), destinations });
      setResult(summary);
      toast(`${summary.year.name} started — ${summary.promoted} promoted, ${summary.graduated} graduated`);
    } catch (err) { setError(err.message || 'Could not start the new year.'); }
    finally { setBusy(false); }
  }

  return (
    <Modal open onClose={onClose} title={`Start ${name.trim() || 'the new year'}`} subtitle={`Promote students from ${fromYear.name} in one click.`} size="lg">
      {result ? (
        <div className="space-y-4">
          <Banner tone="success" title={`${result.year.name} is ready`}>
            Created {result.terms.length} terms and {result.classesCreated} classes, promoted {result.promoted} student{result.promoted === 1 ? '' : 's'}
            {result.graduated ? ` and graduated ${result.graduated}` : ''}. It is now the current year — {fromYear.name} and all its results are kept for the record.
          </Banner>
          <div className="max-h-64 space-y-1.5 overflow-y-auto rounded-xl border border-cream-300 p-3 text-sm dark:border-zinc-800">
            {result.perClass.map((r) => (
              <p key={r.name} className="text-zinc-700 dark:text-zinc-200"><span className="font-semibold">{r.name}</span> → {r.to}: {r.promoted ? `${r.promoted} promoted` : ''}{r.promoted && r.graduated ? ', ' : ''}{r.graduated ? `${r.graduated} graduated` : ''}{!r.promoted && !r.graduated ? 'no students' : ''}</p>
            ))}
          </div>
          <div className="flex justify-end"><button type="button" className="btn-primary" onClick={onClose}><Check className="size-4" />Done</button></div>
        </div>
      ) : (
        <div className="space-y-4">
          {error ? <Banner tone="danger">{error}</Banner> : null}
          <div className="grid gap-3 sm:grid-cols-2">
            <Field label="New year name" required hint={nameTaken ? 'This year already exists.' : undefined}>
              <Input value={name} onChange={(e) => setName(e.target.value)} placeholder="e.g. 2027/2028" />
            </Field>
            <div className="flex items-end">
              <p className="text-xs leading-relaxed text-zinc-500 dark:text-zinc-400">Creates Term 1–3, makes the year current, and copies each class's subjects so score entry works from day one. Class names and teachers are kept where possible.</p>
            </div>
          </div>

          <div>
            <p className="mb-2 text-xs font-semibold uppercase tracking-wide text-zinc-500 dark:text-zinc-400">Where each class goes</p>
            <div className="max-h-72 space-y-2 overflow-y-auto pr-1">
              {plan.rows.map((row) => (
                <div key={row.classId} className="flex flex-wrap items-center gap-3 rounded-xl border border-cream-300 px-3 py-2 dark:border-zinc-800">
                  <div className="min-w-32 flex-1">
                    <p className="text-sm font-semibold text-zinc-800 dark:text-zinc-100">{row.name}</p>
                    <p className="text-xs text-zinc-500">{row.count} student{row.count === 1 ? '' : 's'}</p>
                  </div>
                  <span className="text-zinc-400">→</span>
                  <Select value={row.destination} onChange={(e) => setDestinations((d) => ({ ...d, [row.classId]: e.target.value }))} className="w-48">
                    {LEVELS.map((l) => <option key={l.id} value={l.id}>{l.name}</option>)}
                    <option value="graduate">Graduate (completed)</option>
                  </Select>
                </div>
              ))}
            </div>
          </div>

          <Banner tone="info">
            {plan.promoted} student{plan.promoted === 1 ? '' : 's'} will be promoted and {plan.graduating} will graduate.
            {' '}Next year will have {plan.nextLevels.length} classes. Old report cards, broadsheets and this year's results stay exactly as they are.
          </Banner>

          <div className="flex justify-end gap-2">
            <button type="button" className="btn-secondary" onClick={onClose} disabled={busy}>Cancel</button>
            <button type="button" className="btn-primary" onClick={run} disabled={busy || !name.trim() || nameTaken || plan.rows.length === 0}>
              {busy ? <Spinner /> : <GraduationCap className="size-4" />}Start {name.trim() || 'new year'}
            </button>
          </div>
        </div>
      )}
    </Modal>
  );
}

function TermCard({ term, canEdit }) {
  const [form, setForm] = useState({ start_date: term.start_date || '', end_date: term.end_date || '', name: term.name || `Term ${term.number}` });
  const [dirty, setDirty] = useState(false);
  const [busy, setBusy] = useState(false);
  useEffect(() => { if (!dirty) setForm({ start_date: term.start_date || '', end_date: term.end_date || '', name: term.name || `Term ${term.number}` }); }, [term.updated_at]);
  const set = (k) => (e) => { setForm((f) => ({ ...f, [k]: e.target.value })); setDirty(true); };
  async function save() { setBusy(true); try { await update('terms', term.id, form); setDirty(false); toast(`${form.name} saved`); } catch (err) { toast(err.message, 'error'); } finally { setBusy(false); } }
  return (
    <div className="rounded-2xl border border-cream-300 p-4 dark:border-zinc-800">
      <div className="mb-2 flex items-center justify-between">
        <p className="font-semibold text-zinc-800 dark:text-zinc-100">{term.name}</p>
        {term.locked ? <Chip tone="gold">Locked</Chip> : <Chip tone="green">Open</Chip>}
      </div>
      <div className="space-y-2">
        <Field label="Start date"><Input type="date" value={form.start_date} disabled={!canEdit} onChange={set('start_date')} /></Field>
        <Field label="End date"><Input type="date" value={form.end_date} disabled={!canEdit} onChange={set('end_date')} /></Field>
      </div>
      {canEdit ? <button type="button" className="btn-secondary btn-sm mt-3 w-full" disabled={!dirty || busy} onClick={save}>{busy ? <Spinner /> : null}{dirty ? 'Save dates' : 'Saved'}</button> : null}
    </div>
  );
}

function ClassManageModal({ school, year, klass, subjects, classSubjects, staff, assignments, canEdit, onClose }) {
  const links = classSubjects.filter((cs) => cs.class_id === klass.id);
  const offeredIds = new Set(links.map((cs) => cs.subject_id));
  const classAssignments = assignments.filter((a) => !a.deleted_at && a.year_id === year.id && a.class_id === klass.id && a.kind === 'subject');
  const subjectTeachers = staff.filter((u) => ['subject_teacher', 'class_teacher', 'headteacher', 'school_admin'].includes(u.role));
  const [draft, setDraft] = useState({}); // `${subjectId}` -> teacherId
  const [busy, setBusy] = useState(false);

  async function toggleSubject(subjectId, on) {
    if (on) await offerSubjects(school.id, klass.id, [subjectId]);
    else {
      const link = links.find((l) => l.subject_id === subjectId);
      if (link) await softDelete('classSubjects', link.id);
      const a = classAssignments.find((x) => x.subject_id === subjectId);
      if (a) await softDelete('teachingAssignments', a.id);
    }
  }

  async function assign(subjectId, teacherId) {
    setDraft((d) => ({ ...d, [subjectId]: teacherId }));
    const subjectName = subjects.find((s) => s.id === subjectId)?.name || 'the subject';
    const teacherName = staff.find((u) => u.id === teacherId)?.name || 'The teacher';
    try {
      const existing = classAssignments.filter((a) => a.subject_id === subjectId);
      if (!teacherId) {
        for (const a of existing) await softDelete('teachingAssignments', a.id);
        toast(`${subjectName} in ${klass.name} is now taught by the class teacher`);
        return;
      }
      if (existing.length) { await update('teachingAssignments', existing[0].id, { teacher_id: teacherId, deleted_at: null }); }
      else await assignTeacher(school.id, { yearId: year.id, teacherId, classId: klass.id, subjectId, kind: 'subject' });
      toast(`${teacherName} now teaches ${subjectName} in ${klass.name}`);
    } catch (err) { toast(err.message || 'Could not save the assignment', 'error'); }
  }

  return (
    <Modal open onClose={onClose} title={`${klass.name} · subjects & teachers`} subtitle={`${year.name} · class teacher: ${staff.find((u) => u.id === klass.class_teacher_id)?.name || 'not assigned'}`} size="lg">
      {subjectTeachers.length === 0 ? (
        <Banner tone="info" className="mb-3">
          No teacher accounts yet. Add your teachers in Settings → Staff (each gets a username and password), then come back here — or use &ldquo;Classes &amp; subjects&rdquo; next to each teacher in the Staff tab.
        </Banner>
      ) : null}
      <div className="space-y-2">
        {subjects.map((s) => {
          const offered = offeredIds.has(s.id);
          const a = classAssignments.find((x) => x.subject_id === s.id);
          const value = draft[s.id] !== undefined ? draft[s.id] : (a?.teacher_id || '');
          return (
            <div key={s.id} className={cx('flex flex-wrap items-center gap-3 rounded-xl border px-3 py-2.5', offered ? 'border-brand-300 bg-brand-50/60 dark:border-brand-500/40 dark:bg-brand-500/10' : 'border-cream-300 dark:border-zinc-800')}>
              <label className="flex min-w-36 flex-1 cursor-pointer items-center gap-2.5 text-sm font-medium text-zinc-800 dark:text-zinc-100">
                <input type="checkbox" checked={offered} disabled={!canEdit} onChange={(e) => toggleSubject(s.id, e.target.checked)} className="size-4 accent-brand-700 dark:accent-brand-400" />
                {s.name} <span className="text-xs font-normal text-zinc-400">{s.short_name}</span>
              </label>
              {offered ? (
                <label className="flex items-center gap-1.5 text-xs text-zinc-500">
                  <span>Teacher:</span>
                  <Select value={value} disabled={!canEdit} onChange={(e) => assign(s.id, e.target.value)} className="w-48 !py-1.5 text-sm">
                    <option value="">class teacher teaches it</option>
                    {subjectTeachers.map((u) => <option key={u.id} value={u.id}>{u.name}</option>)}
                  </Select>
                </label>
              ) : null}
            </div>
          );
        })}
      </div>
      <p className="mt-3 text-xs text-zinc-500">Tick a subject to offer it in this class, then choose who teaches it. Subject teachers only see the classes and subjects assigned here; the class teacher sees every subject in their own class. You can also assign everything from the Staff tab → &ldquo;Classes &amp; subjects&rdquo;.</p>
    </Modal>
  );
}

// ---------- Grading & weights ----------

function GradingTab({ schoolId }) {
  const config = useGradingConfig(schoolId);
  const [weights, setWeights] = useState({ class: 50, exam: 50 });
  const [scale, setScale] = useState([]);
  const [promotion, setPromotion] = useState(40);
  const [periods, setPeriods] = useState(8);
  const [dirty, setDirty] = useState(false);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!config) return;
    if (!dirty) {
      setWeights(config.weights); setScale(config.scale.map((b) => ({ ...b }))); setPromotion(config.promotionAverage); setPeriods(config.periodsPerDay);
    }
  }, [config, dirty]);

  if (!config) return <Card className="p-6"><Spinner /></Card>;

  async function save() {
    if (!isValidWeights(weights)) { toast('Class and exam weights must add up to 100', 'error'); return; }
    const errs = validateScale(scale);
    if (errs.length) { toast(errs[0], 'error'); return; }
    setBusy(true);
    try {
      await saveWeights(schoolId, weights);
      await saveGradeScale(schoolId, scale.map((b, i) => ({ id: b.id || `g${i + 1}`, min: Number(b.min), max: Number(b.max), grade: String(b.grade), remark: String(b.remark || '') })));
      await saveSetupDefaults(schoolId, { promotion_average: Number(promotion) || 40, periods_per_day: Number(periods) || 8 });
      setDirty(false); toast('Grading settings saved');
    } catch (err) { toast(err.message || 'Could not save', 'error'); }
    finally { setBusy(false); }
  }

  const weightError = !isValidWeights(weights);
  const scaleErrors = validateScale(scale);

  return (
    <div className="grid gap-5 lg:grid-cols-2">
      <Card className="p-5">
        <CardHeader className="!border-0 !px-0 !pb-4" title="Score weights" subtitle="Default is 50% class work + 50% exam. Each subject total is out of 100." />
        <div className="grid grid-cols-2 gap-3">
          <Field label="Class work %">
            <Input type="number" min="0" max="100" value={weights.class} onChange={(e) => { const c = Math.max(0, Math.min(100, Number(e.target.value) || 0)); setWeights({ class: c, exam: 100 - c }); setDirty(true); }} />
          </Field>
          <Field label="Exam %" error={weightError ? 'Must add up to 100' : ''}>
            <Input type="number" min="0" max="100" value={weights.exam} onChange={(e) => { const x = Math.max(0, Math.min(100, Number(e.target.value) || 0)); setWeights({ exam: x, class: 100 - x }); setDirty(true); }} />
          </Field>
        </div>
        <div className="mt-4 rounded-xl bg-cream-100 p-3 text-xs leading-relaxed text-zinc-600 dark:bg-zinc-800/60 dark:text-zinc-300">
          Example: class score 60 and exam 80 with {weights.class}/{weights.exam} weighting = <strong>{round2((60 * weights.class) / 100 + (80 * weights.exam) / 100)}</strong>.
        </div>
        <div className="mt-4 grid grid-cols-2 gap-3">
          <Field label="Promotion average %" hint="End-of-year average needed to be promoted">
            <Input type="number" min="0" max="100" value={promotion} onChange={(e) => { setPromotion(e.target.value); setDirty(true); }} />
          </Field>
          <Field label="Periods per day" hint="Used by the timetable">
            <Input type="number" min="4" max="12" value={periods} onChange={(e) => { setPeriods(e.target.value); setDirty(true); }} />
          </Field>
        </div>
      </Card>

      <Card className="p-5">
        <div className="mb-3 flex items-center justify-between">
          <div>
            <h2 className="text-base font-semibold text-zinc-900 dark:text-zinc-100">Grading scale</h2>
            <p className="text-[13px] text-zinc-500">Bands are matched by the lowest score (From %).</p>
          </div>
          <div className="flex gap-1.5">
            <button type="button" className="btn-ghost btn-sm" onClick={() => { setScale(DEFAULT_GRADE_SCALE.map((b) => ({ ...b }))); setDirty(true); }}>Reset</button>
            <button type="button" className="btn-secondary btn-sm" onClick={() => { setScale((s) => [...s, { id: `g${Date.now()}`, min: 0, max: 0, grade: '', remark: '' }]); setDirty(true); }}><Plus className="size-4" />Band</button>
          </div>
        </div>
        <div className="space-y-2">
          {[...scale].sort((a, b) => Number(b.min) - Number(a.min)).map((b) => {
            const setBand = (key) => (e) => { setScale((cur) => cur.map((x) => (x.id === b.id ? { ...x, [key]: e.target.value } : x))); setDirty(true); };
            return (
              <div key={b.id} className="grading-scale-row flex items-center gap-2">
                <div className="grading-scale-fields grid flex-1 grid-cols-4 gap-2">
                  <Field label="From %"><Input type="number" value={b.min} onChange={setBand('min')} className="!py-1.5" /></Field>
                  <Field label="To %"><Input type="number" value={b.max} onChange={setBand('max')} className="!py-1.5" /></Field>
                  <Field label="Grade"><Input value={b.grade} onChange={setBand('grade')} className="!py-1.5" /></Field>
                  <Field label="Remark"><Input value={b.remark} onChange={setBand('remark')} className="!py-1.5" /></Field>
                </div>
                <button type="button" className="mt-5 rounded-lg p-1.5 text-zinc-400 hover:bg-red-50 hover:text-red-600 cursor-pointer" onClick={() => { setScale((cur) => cur.filter((x) => x.id !== b.id)); setDirty(true); }} aria-label="Remove band"><Trash2 className="size-4" /></button>
              </div>
            );
          })}
        </div>
        {scaleErrors.length > 0 ? <p className="mt-3 text-xs font-medium text-red-600">{scaleErrors[0]}</p> : null}
      </Card>

      <div className="lg:col-span-2 flex justify-end">
        <button type="button" className="btn-primary" onClick={save} disabled={!dirty || busy || weightError || scaleErrors.length > 0}>{busy ? <Spinner /> : <Check className="size-4" />}{dirty ? 'Save grading settings' : 'Saved'}</button>
      </div>
    </div>
  );
}

// ---------- Preferences ----------

function PreferencesTab() {
  const { prefs } = useT();
  const dark = isDark(prefs.theme);
  return (
    <div className="grid gap-5 lg:grid-cols-2">
      <Card className="p-5">
        <h2 className="text-base font-semibold text-zinc-900 dark:text-zinc-100">Language</h2>
        <p className="mt-0.5 text-sm text-zinc-500">Menus and main labels are translated. Report card text you type stays as you enter it.</p>
        <div className="mt-4 grid grid-cols-2 gap-2">
          {LANGUAGES.map((l) => (
            <button key={l.code} type="button" onClick={() => { setPrefs({ lang: l.code }); }} className={cx('rounded-xl border px-4 py-3 text-left text-sm font-semibold transition cursor-pointer', prefs.lang === l.code ? 'border-brand-500 bg-brand-50 text-brand-900 dark:border-brand-400 dark:bg-brand-500/10 dark:text-brand-200' : 'border-cream-300 text-zinc-600 hover:bg-cream-50 dark:border-zinc-700 dark:text-zinc-300')}>
              {l.label}{prefs.lang === l.code ? ' ✓' : ''}
              <span className="block text-xs font-normal text-zinc-400">{l.code === 'en' ? 'English' : l.code === 'tw' ? 'Asante Twi' : l.code === 'ga' ? 'Ga' : 'Ewe'}</span>
            </button>
          ))}
        </div>
      </Card>
      <Card className="p-5">
        <h2 className="text-base font-semibold text-zinc-900 dark:text-zinc-100">Appearance</h2>
        <p className="mt-0.5 text-sm text-zinc-500">Choose how the app looks. Saved on this device.</p>
        <div className="mt-4 grid grid-cols-3 gap-2">
          {[['light', 'Light'], ['dark', 'Dark'], ['system', 'Follow phone']].map(([id, label]) => (
            <button key={id} type="button" onClick={() => setPrefs({ theme: id })} className={cx('rounded-xl border px-3 py-3 text-sm font-semibold transition cursor-pointer', prefs.theme === id ? 'border-brand-500 bg-brand-50 text-brand-900 dark:border-brand-400 dark:bg-brand-500/10 dark:text-brand-200' : 'border-cream-300 text-zinc-600 hover:bg-cream-50 dark:border-zinc-700 dark:text-zinc-300')}>
              {label}
            </button>
          ))}
        </div>
        <div className="mt-4 flex items-center justify-between rounded-xl bg-cream-100 px-3.5 py-3 dark:bg-zinc-800/60">
          <span className="text-sm text-zinc-700 dark:text-zinc-200">Dark mode is {dark ? 'on' : 'off'}</span>
          <Switch checked={prefs.theme === 'dark'} onChange={(v) => setPrefs({ theme: v ? 'dark' : 'light' })} label="Dark mode" />
        </div>
      </Card>
    </div>
  );
}

// ---------- My account ----------

function AccountTab({ user }) {
  const { online, refreshSessionFromServer } = useApp();
  const [form, setForm] = useState({ current: '', next: '', confirm: '' });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [done, setDone] = useState('');

  async function changePw(e) {
    e.preventDefault();
    setError(''); setDone('');
    if (form.next.length < 6) { setError('New password must be at least 6 characters.'); return; }
    if (form.next !== form.confirm) { setError('New passwords do not match.'); return; }
    setBusy(true);
    try {
      // Verify against the local hash first (works offline), then update.
      const local = await db.users.get(user.id);
      const ok = await verifyPassword(form.current, local);
      if (!ok) { setError('Current password is incorrect.'); return; }
      if (online) {
        // Online: the server changes the password and the new hash syncs to other devices.
        const token = (await getSession())?.token;
        if (token) {
          try { await api('/auth/change-password', { method: 'POST', token, body: { current_password: form.current, new_password: form.next } }); }
          catch (err) { if (err.status === 400 || err.status === 401) { setError(err.message); return; } /* network hiccup: fall back to local change */ }
        }
      }
      const pw = await hashPassword(form.next);
      await repoUpdate('users', user.id, { password_hash: pw.hash, password_salt: pw.salt, password_iterations: pw.iterations });
      setForm({ current: '', next: '', confirm: '' });
      setDone(online ? 'Password changed.' : 'Password changed on this device. It will sync to your other devices.');
    } catch (err) { setError(err.message || 'Could not change password.'); }
    finally { setBusy(false); }
  }

  return (
    <div className="grid gap-5 lg:grid-cols-2">
      <Card className="p-5">
        <h2 className="text-base font-semibold text-zinc-900 dark:text-zinc-100">Your account</h2>
        <dl className="mt-3 space-y-2 text-sm">
          <div className="flex justify-between"><dt className="text-zinc-500">Name</dt><dd className="font-medium">{user.name}</dd></div>
          <div className="flex justify-between"><dt className="text-zinc-500">Username</dt><dd className="font-medium">@{user.username}</dd></div>
          <div className="flex justify-between"><dt className="text-zinc-500">Role</dt><dd className="font-medium">{ROLE_LABELS[user.role] || user.role}</dd></div>
          <div className="flex justify-between"><dt className="text-zinc-500">Phone</dt><dd className="font-medium">{user.phone || '—'}</dd></div>
        </dl>
        <p className="mt-3 text-xs text-zinc-500">Ask the school admin to change your name or role.</p>
      </Card>
      <Card className="p-5">
        <h2 className="text-base font-semibold text-zinc-900 dark:text-zinc-100">Change password</h2>
        <form onSubmit={changePw} className="mt-3 space-y-3">
          {error ? <Banner tone="danger">{error}</Banner> : null}
          {done ? <Banner tone="success">{done}</Banner> : null}
          <Field label="Current password" required><Input type="password" value={form.current} onChange={(e) => setForm((f) => ({ ...f, current: e.target.value }))} autoComplete="current-password" required /></Field>
          <div className="grid gap-3 sm:grid-cols-2">
            <Field label="New password" required hint="At least 6 characters"><Input type="password" value={form.next} onChange={(e) => setForm((f) => ({ ...f, next: e.target.value }))} autoComplete="new-password" required minLength={6} /></Field>
            <Field label="Confirm new password" required><Input type="password" value={form.confirm} onChange={(e) => setForm((f) => ({ ...f, confirm: e.target.value }))} autoComplete="new-password" required /></Field>
          </div>
          <div className="flex justify-end"><button type="submit" className="btn-primary" disabled={busy}>{busy ? <Spinner /> : <KeyRound className="size-4" />}Change password</button></div>
        </form>
      </Card>
      <div className="lg:col-span-2"><MfaSettingsCard user={user} onChanged={refreshSessionFromServer} /></div>
    </div>
  );
}
