// Results: score entry grid, broadsheet, comments & conduct, term lock.
import { useMemo, useState, useEffect, useRef } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import {
  ClipboardList, Lock, LockOpen, Table2, MessageSquareText, Check, Sparkles, BellRing,
} from 'lucide-react';
import { useApp } from '../ui/context.js';
import {
  PageHeader, Card, CardHeader, Field, Select, Input, Textarea, Chip, Spinner, Banner, EmptyState,
  Tabs, toast, cx, ConfirmDialog,
} from '../ui/kit.jsx';
import { useRows, currentYear, yearClasses, yearTerms, useClassSubjects } from '../db/useLive.js';
import { contentForPosition } from './reportTemplate.js';
import { db } from '../db/db.js';
import { saveScore, saveStudentComment, loadClassScores } from '../db/ops.js';
import { lockTerm, unlockTerm } from '../db/school.js';
import {
  weightedTotal, gradeFor, classBroadsheet, ordinal, isValidWeights, isEntered, subjectAverages, parseScoreInput,
} from '../lib/calc/grading.js';
import { DEFAULT_GRADE_SCALE, DEFAULT_SCORE_WEIGHTS, CONDUCT_RATINGS } from '../../shared/constants.js';
import { getSetting } from '../db/repo.js';
import { api } from '../sync/api.js';
import { getSession } from '../sync/engine.js';

/** Load weights and grading scale for the school. */
export function useGradingConfig(schoolId) {
  return useLiveQuery(async () => {
    if (!schoolId) return { weights: DEFAULT_SCORE_WEIGHTS, scale: DEFAULT_GRADE_SCALE, promotionAverage: 40, periodsPerDay: 8 };
    const [weights, scale, setup] = await Promise.all([
      getSetting(schoolId, 'weights', null),
      getSetting(schoolId, 'grade_scale', null),
      getSetting(schoolId, 'setup', null),
    ]);
    return {
      weights: isValidWeights(weights) ? weights : { ...DEFAULT_SCORE_WEIGHTS },
      scale: Array.isArray(scale) && scale.length ? scale : DEFAULT_GRADE_SCALE,
      promotionAverage: setup?.promotion_average ?? 40,
      periodsPerDay: setup?.periods_per_day ?? 8,
    };
  }, [schoolId]);
}

/** Live score entries for a class in a term (live query). */
export function useTermScores(termId, classId) {
  return useLiveQuery(async () => {
    if (!termId || !classId) return [];
    const rows = await db.scoreEntries.where('term_id').equals(termId).toArray();
    return rows.filter((r) => !r.deleted_at && r.class_id === classId);
  }, [termId, classId]);
}

/** Which subjects can this user enter scores for in a class? */
export function useEditableSubjects({ user, role, classId, subjects, assignments, yearId }) {
  return useMemo(() => {
    if (!subjects) return [];
    if (role === 'school_admin' || role === 'headteacher') return subjects;
    if (role === 'class_teacher') {
      // Class teacher can enter all subjects offered in their class
      return subjects;
    }
    if (role === 'subject_teacher') {
      const allowed = new Set((assignments || []).filter((a) => !a.deleted_at && a.teacher_id === user.id && a.class_id === classId && (!yearId || a.year_id === yearId)).map((a) => a.subject_id));
      return subjects.filter((s) => allowed.has(s.subject_id));
    }
    return [];
  }, [user?.id, role, classId, subjects, assignments, yearId]);
}

/** Classes the current user can work with in Results. */
export function useMyClasses() {
  const { user, role } = useApp();
  const years = useRows('academicYears');
  const classes = useRows('classes');
  const assignments = useRows('teachingAssignments');
  const year = currentYear(years);
  const all = yearClasses(classes, year?.id);
  const mine = useMemo(() => {
    if (role === 'school_admin' || role === 'headteacher') return all;
    if (role === 'class_teacher') return all.filter((c) => c.class_teacher_id === user.id);
    if (role === 'subject_teacher') {
      const ids = new Set((assignments || []).filter((a) => a.teacher_id === user.id && (!year?.id || a.year_id === year.id)).map((a) => a.class_id));
      return all.filter((c) => ids.has(c.id));
    }
    return [];
  }, [all, role, user?.id, assignments, year?.id]);
  return { year, classes: mine, allClasses: all };
}

export default function Results() {
  const { school, user, role, canWrite, online } = useApp();
  const schoolId = school?.id;
  const { year, classes } = useMyClasses();
  const terms = useRows('terms');
  const [tab, setTab] = useState('entry');
  const [classId, setClassId] = useState('');
  const [termId, setTermId] = useState('');
  const [subjectId, setSubjectId] = useState('');
  const [confirmLockOpen, setConfirmLockOpen] = useState(false);
  const [locking, setLocking] = useState(false);
  const [publishing, setPublishing] = useState(false);

  const yearTermList = yearTerms(terms, year?.id);
  useEffect(() => { if (!classId && classes?.length) setClassId(classes[0].id); }, [classes, classId]);
  useEffect(() => { if (!termId && yearTermList.length) setTermId((yearTermList.find((t) => !t.locked) || yearTermList[0]).id); }, [yearTermList, termId]);

  const subjects = useClassSubjects(classId);
  const [assignments, setAssignments] = useState([]);
  useEffect(() => { db.teachingAssignments.toArray().then((rows) => setAssignments(rows.filter((a) => !a.deleted_at))); }, []);
  const editableSubjects = useEditableSubjects({ user, role, classId, subjects: subjects || [], assignments, yearId: year?.id });

  useEffect(() => {
    if (editableSubjects.length === 0) { setSubjectId(''); return; }
    if (!editableSubjects.some((s) => s.subject_id === subjectId)) setSubjectId(editableSubjects[0].subject_id);
  }, [editableSubjects, subjectId]);

  const term = yearTermList.find((t) => t.id === termId) || null;
  const locked = Boolean(term?.locked);
  const canLock = ['school_admin', 'headteacher'].includes(role) && canWrite;

  async function publishGuardianAlerts() {
    if (!term || publishing) return;
    if (!online) { toast('Connect to the internet to queue guardian alerts.', 'error'); return; }
    setPublishing(true);
    try {
      const token = (await getSession())?.token;
      if (!token) throw new Error('Sign in online again to queue guardian alerts.');
      const res = await api('/notifications/publish', { method: 'POST', token, body: { term_id: term.id, confirm: 'PUBLISH' } });
      const queued = res?.queued?.queued || 0;
      const accepted = res?.delivery?.sent || 0;
      toast(`Queued ${queued} guardian alert${queued === 1 ? '' : 's'}. ${accepted} provider acceptance${accepted === 1 ? '' : 's'}; check Settings → Security & alerts for status.`);
    } catch (err) { toast(err?.message || 'Could not queue guardian alerts.', 'error'); }
    finally { setPublishing(false); }
  }

  if (!year) {
    return (
      <div>
        <PageHeader title="Results" icon={ClipboardList} />
        <Card><EmptyState icon={ClipboardList} title="No academic year yet" hint="An admin needs to add the academic year and classes in Settings first." /></Card>
      </div>
    );
  }

  const tabs = [
    { id: 'entry', label: 'Score entry', icon: ClipboardList },
    { id: 'broadsheet', label: 'Broadsheet', icon: Table2 },
    { id: 'comments', label: 'Comments & conduct', icon: MessageSquareText },
  ];

  return (
    <div>
      <PageHeader title="Results" icon={ClipboardList} subtitle={`${year.name} · enter scores, check the broadsheet, add comments`}
        actions={term && canLock ? (
          locked
            ? <button type="button" className="btn-secondary" onClick={async () => { await unlockTerm(term.id); toast(`${term.name} unlocked`); }}><LockOpen className="size-4" />Unlock {term.name}</button>
            : <button type="button" className="btn-secondary" onClick={() => setConfirmLockOpen(true)}><Lock className="size-4" />Lock {term.name}</button>
        ) : null}
      />

      <div className="mb-4 grid gap-3 sm:grid-cols-3">
        <Field label="Class">
          <Select value={classId} onChange={(e) => { setClassId(e.target.value); setSubjectId(''); }}>
            {classes.length === 0 ? <option value="">No classes assigned</option> : null}
            {classes.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
          </Select>
        </Field>
        <Field label="Term">
          <Select value={termId} onChange={(e) => setTermId(e.target.value)}>
            {yearTermList.map((t) => <option key={t.id} value={t.id}>{t.name}{t.locked ? ' (locked)' : ''}</option>)}
          </Select>
        </Field>
        <Field label="Subject" hint={tab !== 'entry' ? 'Broadsheet and comments cover all subjects' : ''}>
          <Select value={subjectId} onChange={(e) => setSubjectId(e.target.value)} disabled={tab !== 'entry' || editableSubjects.length === 0}>
            {editableSubjects.length === 0 ? <option value="">No subjects assigned</option> : null}
            {editableSubjects.map((s) => <option key={s.subject_id} value={s.subject_id}>{s.name}</option>)}
          </Select>
        </Field>
      </div>

      {locked ? (
        <Banner tone="warning" icon={Lock} className="mb-4" title={`${term.name} is locked`}
          action={canLock ? <button type="button" className="btn-secondary btn-sm" onClick={publishGuardianAlerts} disabled={publishing}>{publishing ? <Spinner /> : <BellRing className="size-4" />}Queue guardian alerts</button> : null}>
          Scores and comments for this term cannot be edited. Ask the school admin or headteacher to unlock it if a correction is needed. Guardian alerts require consent and a configured provider.
        </Banner>
      ) : null}

      {classes.length === 0 && role !== 'school_admin' && role !== 'headteacher' ? (
        <Banner tone="info" className="mb-4" title="No classes assigned to you">Ask the school admin to assign you to a class (class teacher) or to subjects (subject teacher) in Settings → Teachers &amp; staff.</Banner>
      ) : null}

      <Tabs className="mb-4" value={tab} onChange={setTab} tabs={tabs} />

      {tab === 'entry' ? (
        editableSubjects.length === 0 || !subjectId ? (
          <Card><EmptyState icon={ClipboardList} title="No subject to enter" hint={role === 'subject_teacher' ? 'You have not been assigned any subject in this class yet.' : 'Add subjects to this class in Settings → Classes, or pick another class.'} /></Card>
        ) : (
          <ScoreEntryGrid schoolId={schoolId} classId={classId} termId={termId} subjectId={subjectId} subject={editableSubjects.find((s) => s.subject_id === subjectId)} locked={locked} canWrite={canWrite} />
        )
      ) : null}
      {tab === 'broadsheet' && classId && termId ? <BroadsheetView classId={classId} termId={termId} term={term} year={year} /> : null}
      {tab === 'comments' && classId && termId ? <CommentsPanel schoolId={schoolId} classId={classId} termId={termId} locked={locked || !canWrite} /> : null}

      <ConfirmDialog
        open={confirmLockOpen}
        onClose={() => setConfirmLockOpen(false)}
        title={term ? `Lock ${term.name}?` : 'Lock term?'}
        tone="primary"
        confirmLabel="Lock term"
        busy={locking}
        message={`Locking ${term?.name || 'this term'} stops anyone from editing scores, attendance and comments for it. You can unlock it again if a correction is needed.`}
        onConfirm={async () => {
          if (!term) return;
          setLocking(true);
          try {
            await lockTerm(term.id, user);
            toast(`${term.name} locked`);
            setConfirmLockOpen(false);
          } catch (err) { toast(err.message || 'Could not lock the term', 'error'); }
          finally { setLocking(false); }
        }}
      />
    </div>
  );
}

function ScoreEntryGrid({ schoolId, classId, termId, subjectId, subject, locked, canWrite }) {
  const studentsLive = useLiveQuery(async () => {
    if (!classId) return [];
    const yearId = (await db.classes.get(classId))?.year_id;
    const { loadClassStudents } = await import('../db/useLive.js');
    return loadClassStudents(classId, yearId);
  }, [classId]);
  const { weights, scale } = useGradingConfig(schoolId) || {};
  const w = weights || DEFAULT_SCORE_WEIGHTS;
  const sc = scale || DEFAULT_GRADE_SCALE;
  const entries = useTermScores(termId, classId);
  const [local, setLocal] = useState({}); // studentId -> { class_score: text, exam_score: text }
  const localRef = useRef({});             // always-fresh copy for timers and flushing
  const [errors, setErrors] = useState({}); // `${studentId}:${field}` -> message
  const [savingCount, setSavingCount] = useState(0);
  const timers = useRef({});               // studentId -> timeout id
  const inputRefs = useRef({});            // `${studentId}:${field}` -> input element

  const byStudent = useMemo(() => {
    const m = new Map();
    for (const e of entries || []) if (e.subject_id === subjectId) m.set(e.student_id, e);
    return m;
  }, [entries, subjectId]);
  const byStudentRef = useRef(byStudent);
  byStudentRef.current = byStudent;

  const list = studentsLive || [];
  const listRef = useRef(list);
  listRef.current = list;
  const disabled = locked || !canWrite;
  const disabledRef = useRef(disabled);
  disabledRef.current = disabled;

  const savedText = (saved, field) => (isEntered(saved?.[field]) ? String(saved[field]) : '');
  const textFor = (studentId, field, localMap = local) => {
    if (localMap[studentId]?.[field] !== undefined) return localMap[studentId][field];
    return savedText(byStudentRef.current.get(studentId), field);
  };

  /** Validate + save one student's two boxes (debounced, or on flush). Reads text from localRef. */
  async function saveStudent(studentId, { silent = false } = {}) {
    const cur = localRef.current[studentId];
    if (cur === undefined) return;
    const saved = byStudentRef.current.get(studentId) || {};
    const classText = cur.class_score !== undefined ? cur.class_score : savedText(saved, 'class_score');
    const examText = cur.exam_score !== undefined ? cur.exam_score : savedText(saved, 'exam_score');
    const pc = parseScoreInput(classText, 100);
    const pe = parseScoreInput(examText, 100);

    setErrors((prev) => {
      const next = { ...prev };
      delete next[`${studentId}:class_score`];
      delete next[`${studentId}:exam_score`];
      if (pc.error) next[`${studentId}:class_score`] = pc.error;
      if (pe.error) next[`${studentId}:exam_score`] = pe.error;
      return next;
    });
    if (pc.error || pe.error) return; // keep the typed text; wait for a valid value

    const same = (numOrNull, savedVal) => (isEntered(savedVal) ? Number(savedVal) : null) === numOrNull;
    if (same(pc.value, saved.class_score) && same(pe.value, saved.exam_score)) return;

    setSavingCount((n) => n + 1);
    try {
      await saveScore(schoolId, { term_id: termId, class_id: classId, subject_id: subjectId, student_id: studentId, class_score: pc.value, exam_score: pe.value });
    } catch (err) {
      if (!silent) toast(err.message || 'Could not save score', 'error');
    } finally {
      setSavingCount((n) => Math.max(0, n - 1));
    }
  }
  const saveStudentRef = useRef(saveStudent);
  saveStudentRef.current = saveStudent;

  function onChange(studentId, field, text) {
    const nextLocal = { ...localRef.current, [studentId]: { ...(localRef.current[studentId] || {}), [field]: text } };
    localRef.current = nextLocal;
    setLocal(nextLocal);
    clearTimeout(timers.current[studentId]);
    timers.current[studentId] = setTimeout(() => {
      delete timers.current[studentId];
      if (!disabledRef.current) saveStudentRef.current(studentId);
    }, 500);
  }

  /** Save everything still waiting on a timer (called when switching subject/class/term or leaving the page). */
  function flushPending() {
    const ids = Object.keys(timers.current);
    for (const id of ids) { clearTimeout(timers.current[id]); delete timers.current[id]; }
    if (disabledRef.current) return;
    for (const id of ids) saveStudentRef.current(id, { silent: true });
  }

  // Flush pending edits with the OLD subject/class/term when they change, and on unmount.
  // (Cleanup runs before the reset effect below, so localRef still holds the old edits.)
  useEffect(() => () => { flushPending(); }, [classId, termId, subjectId]);
  useEffect(() => () => { Object.values(timers.current).forEach(clearTimeout); }, []);
  // Reset local edits when the subject/class/term changes (after the flush above).
  useEffect(() => { setLocal({}); localRef.current = {}; setErrors({}); }, [classId, termId, subjectId]);

  // Keyboard flow: Enter or ↓ moves to the same column in the next student; ↑ moves up.
  function moveFocus(studentId, field, dir) {
    const rows = listRef.current;
    const idx = rows.findIndex((r) => r.id === studentId);
    const target = rows[idx + dir];
    if (!target) return;
    const el = inputRefs.current[`${target.id}:${field}`];
    if (el) { el.focus(); el.select?.(); }
  }

  function handleKey(e, studentId, field) {
    if (e.key === 'Enter' || e.key === 'ArrowDown') { e.preventDefault(); moveFocus(studentId, field, 1); }
    else if (e.key === 'ArrowUp') { e.preventDefault(); moveFocus(studentId, field, -1); }
  }

  const computed = list.map((s) => {
    const cText = textFor(s.id, 'class_score');
    const eText = textFor(s.id, 'exam_score');
    const pc = parseScoreInput(cText, 100);
    const pe = parseScoreInput(eText, 100);
    const invalid = Boolean(pc.error || pe.error);
    const has = !invalid && (pc.value !== null || pe.value !== null);
    const total = has ? weightedTotal({ class_score: pc.value ?? 0, exam_score: pe.value ?? 0, class_max: 100, exam_max: 100, weights: w }) : null;
    return { id: s.id, total, invalid, errors: { class_score: pc.error, exam_score: pe.error } };
  });
  const enteredCount = computed.filter((t) => t.total !== null).length;
  const invalidCount = computed.filter((t) => t.invalid).length;

  if (list.length === 0) {
    return <Card><EmptyState icon={ClipboardList} title="No students in this class" hint="Enroll students in this class from the Students page." /></Card>;
  }

  return (
    <Card className="overflow-hidden">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-cream-300/80 px-4 py-3 dark:border-zinc-800">
        <div>
          <h2 className="text-base font-semibold text-zinc-900 dark:text-zinc-100">{subject?.name}</h2>
          <p className="text-xs text-zinc-500 dark:text-zinc-400">
            Class work {w.class}% + Exam {w.exam}% · {enteredCount}/{list.length} entered · saves automatically
          </p>
        </div>
        <div className="flex items-center gap-2">
          {invalidCount > 0 ? <Chip tone="red">{invalidCount} value{invalidCount === 1 ? '' : 's'} need fixing</Chip> : null}
          {savingCount > 0 ? <Chip tone="gold" icon={Spinner}>Saving…</Chip> : <Chip tone="green" icon={Check}>Saved on this device</Chip>}
        </div>
      </div>
      <div className="overflow-x-auto">
        <table className="w-full min-w-[560px] text-sm">
          <thead className="bg-cream-100 dark:bg-zinc-800/70">
            <tr>
              <th className="table-head px-4 py-2.5 w-10">#</th>
              <th className="table-head px-4 py-2.5">Student</th>
              <th className="table-head px-3 py-2.5 w-28 text-center">Class ({w.class}%)</th>
              <th className="table-head px-3 py-2.5 w-28 text-center">Exam ({w.exam}%)</th>
              <th className="table-head px-3 py-2.5 w-24 text-center">Total</th>
              <th className="table-head px-3 py-2.5 w-24 text-center">Grade</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-cream-300/70 dark:divide-zinc-800">
            {list.map((s, i) => {
              const row = computed[i];
              const cText = textFor(s.id, 'class_score');
              const eText = textFor(s.id, 'exam_score');
              const cErr = errors[`${s.id}:class_score`] || row.errors.class_score;
              const eErr = errors[`${s.id}:exam_score`] || row.errors.exam_score;
              const g = row.total !== null ? gradeFor(row.total, sc) : null;
              return (
                <tr key={s.id} className="hover:bg-cream-50/60 dark:hover:bg-zinc-800/30">
                  <td className="px-4 py-1.5 text-zinc-400 tabular-nums">{i + 1}</td>
                  <td className="px-4 py-1.5 font-medium text-zinc-800 dark:text-zinc-100">{s.name}</td>
                  <td className="px-2 py-1.5 align-top">
                    <ScoreInput value={cText} error={cErr} disabled={disabled} label={`${s.name} class score`}
                      inputRef={(el) => { inputRefs.current[`${s.id}:class_score`] = el; }}
                      onChange={(v) => onChange(s.id, 'class_score', v)} onKeyDown={(e) => handleKey(e, s.id, 'class_score')} />
                  </td>
                  <td className="px-2 py-1.5 align-top">
                    <ScoreInput value={eText} error={eErr} disabled={disabled} label={`${s.name} exam score`}
                      inputRef={(el) => { inputRefs.current[`${s.id}:exam_score`] = el; }}
                      onChange={(v) => onChange(s.id, 'exam_score', v)} onKeyDown={(e) => handleKey(e, s.id, 'exam_score')} />
                  </td>
                  <td className="px-3 py-1.5 text-center align-top font-bold tabular-nums text-zinc-800 dark:text-zinc-100">
                    {row.total !== null ? <span className="inline-block pt-1.5">{row.total.toFixed(1)}</span> : <span className="inline-block pt-1.5 text-zinc-300 dark:text-zinc-600">{row.invalid ? '!' : '—'}</span>}
                  </td>
                  <td className="px-3 py-1.5 text-center align-top">
                    {g ? <span className="inline-block pt-0.5"><Chip tone={gradeTone(g.grade)}>{g.grade}</Chip></span> : <span className="inline-block pt-1.5 text-zinc-300 dark:text-zinc-600">—</span>}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      <div className="border-t border-cream-300/80 px-4 py-2.5 text-[11px] text-zinc-500 dark:border-zinc-800 dark:text-zinc-400">
        Press <kbd className="rounded border border-zinc-300 px-1 dark:border-zinc-700">Enter</kbd> or <kbd className="rounded border border-zinc-300 px-1 dark:border-zinc-700">↓</kbd> to jump to the next student. Scores must be between 0 and 100 — anything else is flagged and not saved.
      </div>
    </Card>
  );
}

function ScoreInput({ value, onChange, disabled, label, error, inputRef, onKeyDown }) {
  return (
    <div>
      <input
        ref={inputRef}
        type="text" inputMode="decimal" autoComplete="off" enterKeyHint="next"
        aria-label={label} aria-invalid={Boolean(error)}
        value={value ?? ''}
        disabled={disabled}
        onChange={(e) => onChange(e.target.value)}
        onKeyDown={onKeyDown}
        onFocus={(e) => e.target.select()}
        placeholder="—"
        className={cx(
          'w-full rounded-lg border bg-white px-2 py-1.5 text-center text-[15px] font-semibold tabular-nums text-zinc-900 focus:ring-2 focus:outline-none dark:bg-zinc-900 dark:text-zinc-100',
          error ? 'border-red-400 focus:border-red-500 focus:ring-red-500/25 dark:border-red-500/60' : 'border-zinc-300 focus:border-brand-500 focus:ring-brand-500/25 dark:border-zinc-700',
          disabled && 'opacity-60',
        )}
      />
      {error ? <p className="mt-0.5 text-center text-[10px] font-semibold text-red-600 dark:text-red-400">{error}</p> : null}
    </div>
  );
}

export function gradeTone(grade) {
  const g = String(grade || '');
  if (['1', '2', 'A', 'B', 'A1', 'B2', 'B3'].includes(g)) return 'green';
  if (['3', '4', 'C', 'B4', 'C4', 'C5', 'C6'].includes(g)) return 'gold';
  if (['5', '6', 'D', 'D7', 'E8'].includes(g)) return 'blue';
  return 'red';
}

/** Broadsheet: all students × all subjects for a class and term, with totals, averages, positions. */
export function useBroadsheetData(classId, termId) {
  return useLiveQuery(async () => {
    if (!classId || !termId) return null;
    const { loadClassStudents } = await import('../db/useLive.js');
    const cls = await db.classes.get(classId);
    const students = await loadClassStudents(classId, cls?.year_id);
    const scores = await loadClassScores({ term_id: termId, class_id: classId });
    const links = (await db.classSubjects.where('class_id').equals(classId).toArray()).filter((l) => !l.deleted_at);
    const allSubjects = (await db.subjects.toArray()).filter((s) => !s.deleted_at);
    const subjById = new Map(allSubjects.map((s) => [s.id, s]));
    const subjects = links
      .map((l) => ({ ...subjById.get(l.subject_id), subject_id: l.subject_id, order: l.order ?? 999 }))
      .filter((s) => s && s.id)
      .sort((a, b) => a.order - b.order || String(a.name).localeCompare(String(b.name)));
    const byStudent = new Map();
    for (const e of scores) {
      if (!byStudent.has(e.student_id)) byStudent.set(e.student_id, []);
      byStudent.get(e.student_id).push(e);
    }
    const comments = (await db.reportComments.where('term_id').equals(termId).toArray()).filter((c) => !c.deleted_at);
    return { cls, students, scores, subjects, byStudent, comments };
  }, [classId, termId]);
}

function BroadsheetView({ classId, termId, term, year }) {
  const { school } = useApp();
  const config = useGradingConfig(school?.id);
  const data = useBroadsheetData(classId, termId);
  const weights = config?.weights || DEFAULT_SCORE_WEIGHTS;
  const scale = config?.scale || DEFAULT_GRADE_SCALE;

  const rows = useMemo(() => {
    if (!data) return [];
    return classBroadsheet({ students: data.students, scoresByStudent: data.byStudent, subjects: data.subjects, weights, scale });
  }, [data, weights, scale]);

  if (!data) return <Card className="p-6"><Spinner /></Card>;
  if (data.students.length === 0) return <Card><EmptyState icon={Table2} title="No students in this class" /></Card>;
  if (data.subjects.length === 0) return <Card><EmptyState icon={Table2} title="No subjects offered in this class" hint="Add subjects to the class in Settings → Classes." /></Card>;

  const subjStats = subjectAverages(rows);
  const classAverage = rows.find((r) => r.average !== null)?.classAverage ?? null;

  return (
    <Card className="overflow-hidden">
      <CardHeader title={`Broadsheet · ${data.cls?.name}`} subtitle={`${term?.name} ${year?.name} · ${data.students.length} students · ${data.subjects.length} subjects`} />
      <div className="overflow-x-auto">
        <table className="w-full text-xs sm:text-sm" style={{ minWidth: 180 + data.subjects.length * 72 + 150 }}>
          <thead className="bg-cream-100 dark:bg-zinc-800/70">
            <tr>
              <th className="table-head sticky left-0 bg-cream-100 px-3 py-2.5 dark:bg-zinc-800">Student</th>
              {data.subjects.map((s) => <th key={s.subject_id} className="table-head px-2 py-2.5 text-center" title={`${s.name} — total and position`}>{s.short_name || s.name}</th>)}
              <th className="table-head px-2 py-2.5 text-center">Total</th>
              <th className="table-head px-2 py-2.5 text-center">Avg</th>
              <th className="table-head px-2 py-2.5 text-center">Pos</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-cream-300/70 dark:divide-zinc-800">
            {rows.map((r) => (
              <tr key={r.student.id} className="hover:bg-cream-50/60 dark:hover:bg-zinc-800/30">
                <td className="sticky left-0 max-w-44 truncate bg-white px-3 py-1.5 font-medium text-zinc-800 dark:bg-zinc-900 dark:text-zinc-100">{r.student.name}</td>
                {data.subjects.map((s) => {
                  const cell = r.subjects.find((x) => x.subject_id === s.subject_id);
                  return (
                    <td key={s.subject_id} className={cx('px-2 py-1.5 text-center tabular-nums', cell ? 'text-zinc-700 dark:text-zinc-200' : 'text-zinc-300 dark:text-zinc-600')}>
                      {cell ? cell.total.toFixed(1) : '—'}
                      {cell?.position ? <span className="block text-[10px] font-medium text-zinc-400">{ordinal(cell.position)}</span> : null}
                    </td>
                  );
                })}
                <td className="px-2 py-1.5 text-center font-semibold tabular-nums text-zinc-800 dark:text-zinc-100">{r.average !== null ? r.total.toFixed(1) : '—'}</td>
                <td className="px-2 py-1.5 text-center font-semibold tabular-nums text-zinc-800 dark:text-zinc-100">{r.average !== null ? r.average.toFixed(1) : '—'}</td>
                <td className="px-2 py-1.5 text-center font-semibold text-brand-700 dark:text-brand-300">{r.position ? ordinal(r.position) : '—'}</td>
              </tr>
            ))}
          </tbody>
          <tfoot className="bg-cream-100 font-semibold dark:bg-zinc-800/70">
            <tr>
              <td className="sticky left-0 bg-cream-100 px-3 py-2 text-zinc-600 dark:bg-zinc-800 dark:text-zinc-300">Subject avg</td>
              {data.subjects.map((s) => {
                const st = subjStats.find((x) => x.subject_id === s.subject_id);
                return <td key={s.subject_id} className="px-2 py-2 text-center tabular-nums text-zinc-700 dark:text-zinc-200">{st?.average !== null && st?.average !== undefined ? st.average.toFixed(1) : '—'}</td>;
              })}
              <td className="px-2 py-2 text-center text-zinc-700 dark:text-zinc-200" colSpan={2}>Class avg: {classAverage !== null ? classAverage.toFixed(1) : '—'}</td>
              <td />
            </tr>
          </tfoot>
        </table>
      </div>
      <div className="border-t border-cream-300/80 px-4 py-3 text-xs text-zinc-500 dark:border-zinc-800 dark:text-zinc-400">
        Each subject shows the score and the student&apos;s position in that subject. Report cards → Broadsheet has a printable version for the class. Weights: class {weights.class}% + exam {weights.exam}%.
      </div>
    </Card>
  );
}

function CommentsPanel({ schoolId, classId, termId, locked }) {
  const data = useBroadsheetData(classId, termId);
  const config = useGradingConfig(schoolId);
  const [drafts, setDrafts] = useState({});
  const draftsRef = useRef({});
  const [savingId, setSavingId] = useState(null);
  const timers = useRef({});

  const commentsByStudent = useMemo(() => {
    const m = new Map();
    for (const c of data?.comments || []) m.set(c.student_id, c);
    return m;
  }, [data?.comments]);
  const commentsRef = useRef(commentsByStudent);
  commentsRef.current = commentsByStudent;
  const lockedRef = useRef(locked);
  lockedRef.current = locked;

  async function saveDraft(studentId, { silent = false } = {}) {
    const all = draftsRef.current[studentId];
    const cur = commentsRef.current.get(studentId) || {};
    if (all === undefined) return;
    const pick = (field) => (all[field] !== undefined ? all[field] : (cur[field] ?? ''));
    const patch = {
      teacher_comment: pick('teacher_comment'),
      headteacher_comment: pick('headteacher_comment'),
      conduct: pick('conduct'),
      attitude: pick('attitude'),
      interest: pick('interest'),
      attendance_note: pick('attendance_note'),
    };
    setSavingId(studentId);
    try {
      await saveStudentComment(schoolId, termId, studentId, patch);
    } catch (err) {
      if (!silent) toast(err.message || 'Could not save comment', 'error');
    } finally {
      setSavingId((id) => (id === studentId ? null : id));
    }
  }
  const saveDraftRef = useRef(saveDraft);
  saveDraftRef.current = saveDraft;

  function flushPending() {
    const ids = Object.keys(timers.current);
    for (const id of ids) { clearTimeout(timers.current[id]); delete timers.current[id]; }
    if (lockedRef.current) return;
    for (const id of ids) saveDraftRef.current(id, { silent: true });
  }

  // Flush pending comment edits when leaving the class/term or unmounting.
  useEffect(() => () => { flushPending(); }, [classId, termId]);
  useEffect(() => () => { Object.values(timers.current).forEach(clearTimeout); }, []);

  if (!data) return <Card className="p-6"><Spinner /></Card>;
  if (data.students.length === 0) return <Card><EmptyState icon={MessageSquareText} title="No students in this class" /></Card>;

  function fieldFor(studentId, field) {
    if (drafts[studentId]?.[field] !== undefined) return drafts[studentId][field];
    return commentsByStudent.get(studentId)?.[field] ?? '';
  }

  function setField(studentId, field, value) {
    const nextDrafts = { ...draftsRef.current, [studentId]: { ...(draftsRef.current[studentId] || {}), [field]: value } };
    draftsRef.current = nextDrafts;
    setDrafts(nextDrafts);
    clearTimeout(timers.current[studentId]);
    timers.current[studentId] = setTimeout(() => {
      delete timers.current[studentId];
      if (!lockedRef.current) saveDraftRef.current(studentId);
    }, 500);
  }

  async function autoFillComments() {
    if (!data) return;
    // Use each child's actual position and average so the wording matches their result.
    const rows = classBroadsheet({ students: data.students, scoresByStudent: data.byStudent, subjects: data.subjects, weights: config?.weights, scale: config?.scale });
    const rowById = new Map(rows.map((r) => [r.student.id, r]));
    const bulk = {};
    for (const s of data.students) {
      const cur = commentsByStudent.get(s.id) || {};
      if (cur.teacher_comment) continue;
      const row = rowById.get(s.id);
      const suggested = contentForPosition({
        position: row?.position ?? null, classSize: row?.classSize ?? data.students.length,
        average: row?.average ?? null, name: s.name, conduct: cur.conduct || '',
      });
      bulk[s.id] = { teacher_comment: suggested || suggestComment(commentsByStudent, s) };
    }
    if (Object.keys(bulk).length === 0) { toast('Every student already has a comment'); return; }
    const { saveReportComments } = await import('../db/ops.js');
    try {
      await saveReportComments(schoolId, termId, bulk);
      toast('Suggested comments added — edit them to suit each child');
    } catch (err) { toast(err.message || 'Could not add comments', 'error'); }
  }

  return (
    <div className="space-y-3">
      <Banner tone="info" title="Comments and conduct ratings appear on the report card.">
        {locked ? 'This term is locked, so comments cannot be changed.' : 'They save automatically as you type. Pick a conduct rating and write a short comment for each student.'}
      </Banner>
      {!locked ? (
        <div className="flex justify-end">
          <button type="button" className="btn-secondary btn-sm" onClick={autoFillComments}><Sparkles className="size-4" />Suggest comments</button>
        </div>
      ) : null}
      {data.students.map((s) => {
        const conduct = fieldFor(s.id, 'conduct');
        const cur = commentsByStudent.get(s.id) || {};
        return (
          <Card key={s.id} className="p-4">
            <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2.5">
                {s.photo ? <img src={s.photo} alt="" className="size-9 rounded-xl object-cover" /> : <span className="flex size-9 items-center justify-center rounded-xl bg-brand-100 text-xs font-bold text-brand-800 dark:bg-brand-500/20 dark:text-brand-200">{initials(s.name)}</span>}
                <div>
                  <p className="font-semibold text-zinc-800 dark:text-zinc-100">{s.name}</p>
                  <p className="text-xs text-zinc-500">{s.index_number || 'No index number'}</p>
                </div>
              </div>
              <div className="flex items-center gap-2">
                {savingId === s.id ? <Chip tone="gold" icon={Spinner}>Saving…</Chip> : <Chip tone="green" icon={Check}>Saved</Chip>}
              </div>
            </div>
            <div className="grid gap-3 sm:grid-cols-4">
              <Field label="Conduct">
                <Select value={conduct} disabled={locked} onChange={(e) => setField(s.id, 'conduct', e.target.value)}>
                  <option value="">— select —</option>
                  {CONDUCT_RATINGS.map((c) => <option key={c} value={c}>{c}</option>)}
                </Select>
              </Field>
              <Field label="Attitude">
                <Select value={fieldFor(s.id, 'attitude')} disabled={locked} onChange={(e) => setField(s.id, 'attitude', e.target.value)}>
                  <option value="">— select —</option>
                  {CONDUCT_RATINGS.map((c) => <option key={c} value={c}>{c}</option>)}
                </Select>
              </Field>
              <Field label="Interest" className="sm:col-span-2">
                <Input value={fieldFor(s.id, 'interest')} disabled={locked} onChange={(e) => setField(s.id, 'interest', e.target.value)} placeholder="e.g. Reading, Mathematics, Sports" />
              </Field>
              <Field label="Class teacher's comment" className="sm:col-span-2">
                <Textarea rows={2} value={fieldFor(s.id, 'teacher_comment')} disabled={locked} onChange={(e) => setField(s.id, 'teacher_comment', e.target.value)} placeholder={cur.teacher_comment || 'Short comment about progress and behaviour'} />
              </Field>
              <Field label="Headteacher's comment" className="sm:col-span-2">
                <Textarea rows={2} value={fieldFor(s.id, 'headteacher_comment')} disabled={locked} onChange={(e) => setField(s.id, 'headteacher_comment', e.target.value)} placeholder="Optional" />
              </Field>
            </div>
          </Card>
        );
      })}
    </div>
  );
}

function suggestComment(commentsByStudent, student) {
  const c = commentsByStudent.get(student.id);
  const first = student.name.split(' ')[0];
  if (c?.conduct === 'Excellent') return `${first} has been outstanding this term. Keep it up!`;
  if (c?.conduct === 'Needs Improvement') return `${first} needs more support at home and in class. Let us work together next term.`;
  return `${first} has shown steady effort this term. With continued practice at home, results will keep improving.`;
}

function initials(name) {
  return String(name || '?').split(/\s+/).map((p) => p[0]).slice(0, 2).join('').toUpperCase();
}
