// Report cards: template editor, single/class printing (use "Save as PDF" in the print
// dialog), class broadsheet printout, and end-of-year report.
import { useEffect, useMemo, useRef, useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import {
  FileText, Printer, Table2, CalendarRange, GraduationCap, Users, Palette, CheckSquare, Square, MessageCircle,
} from 'lucide-react';
import { useApp } from '../ui/context.js';
import {
  PageHeader, Card, CardHeader, Field, Input, Select, Chip, Spinner, Banner, EmptyState,
  Tabs, toast, cx, Switch,
} from '../ui/kit.jsx';
import { useRows, currentYear, yearClasses, yearTerms, loadClassStudents } from '../db/useLive.js';
import { db } from '../db/db.js';
import { getSetting, saveSetting } from '../db/repo.js';
import { useBroadsheetData, useGradingConfig } from './Results.jsx';
import {
  classBroadsheet, ordinal, endOfYearReport, round2,
} from '../lib/calc/grading.js';
import { DEFAULT_GRADE_SCALE, DEFAULT_SCORE_WEIGHTS } from '../../shared/constants.js';
import { attendanceTotals } from '../lib/calc/attendance.js';
import { contentForPosition } from './reportTemplate.js';
import { ReportCard } from './ReportCard.jsx';
import { fitReportCardsToOneSheet } from '../lib/printFit.js';
import { reportShareMessage, checkerUrl, shareOnWhatsApp } from '../lib/share.js';
import ResultsReadyBanner from '../ui/ResultsReadyBanner.jsx';

/** Wait for fonts and images inside a print portal to load, then open the print dialog.
 *  Falls back to a short timeout so printing is never blocked. */
async function printWhenReady(root) {
  const wait = (ms) => new Promise((r) => setTimeout(r, ms));
  try { if (document.fonts?.ready) await Promise.race([document.fonts.ready, wait(800)]); } catch { /* ignore */ }
  const images = root ? Array.from(root.querySelectorAll('img')) : [];
  await Promise.race([
    Promise.all(images.map((img) => (img.complete ? Promise.resolve() : new Promise((res) => {
      img.addEventListener('load', res, { once: true });
      img.addEventListener('error', res, { once: true });
    })))),
    wait(1500),
  ]);
  await wait(150); // let layout settle before the dialog opens
  // Shrink any card taller than one A4 sheet so nothing spills onto a second page.
  fitReportCardsToOneSheet(root || document);
  window.print();
}

export const DEFAULT_TEMPLATE = {
  colors: { primary: '#155035', accent: '#d98e22', text: '#1c1917' },
  labels: {
    reportTitle: 'TERMINAL REPORT',
    classScore: 'Class Score',
    examScore: 'Exam Score',
    total: 'Total',
    grade: 'Grade',
    remark: 'Remark',
    position: 'Position',
    classAvg: 'Class Average',
    attendance: 'Attendance',
    fees: 'Fees',
    conduct: 'Conduct',
    attitude: 'Attitude',
    interest: 'Interest',
    teacherComment: "Class Teacher's Remarks",
    headComment: "Headteacher's Remarks",
    nextTerm: 'Next term begins',
    closingDate: 'Vacation date',
  },
  sections: {
    header: true, studentInfo: true, subjects: true, summary: true, attendance: true,
    fees: true, conduct: true, comments: true, signatures: true, photos: true, gradeKey: true,
  },
  paper: 'A4',
  showPosition: true,
  showClassAverage: true,
  showTeacherName: true,
  showSubjectRemarks: false,
  showSubjectPositions: true,
  headerLayout: 'center', // 'center' | 'left'
  fontScale: 1,
};

export function mergeTemplate(stored) {
  if (!stored) return DEFAULT_TEMPLATE;
  return {
    ...DEFAULT_TEMPLATE, ...stored,
    colors: { ...DEFAULT_TEMPLATE.colors, ...(stored.colors || {}) },
    labels: { ...DEFAULT_TEMPLATE.labels, ...(stored.labels || {}) },
    sections: { ...DEFAULT_TEMPLATE.sections, ...(stored.sections || {}) },
  };
}

export function useReportTemplate(schoolId) {
  return useLiveQuery(async () => mergeTemplate(schoolId ? await getSetting(schoolId, 'report_template', null) : null), [schoolId]);
}

export default function Reports() {
  const { school, user, role, canWrite } = useApp();
  const schoolId = school?.id;
  const years = useRows('academicYears');
  const terms = useRows('terms');
  const classes = useRows('classes');
  const year = currentYear(years);
  const cls = yearClasses(classes, year?.id);
  const yearTermList = yearTerms(terms, year?.id);
  const [tab, setTab] = useState('cards');

  const myClasses = useMemo(() => {
    if (role === 'class_teacher') return cls.filter((c) => c.class_teacher_id === user.id);
    return cls;
  }, [cls, role, user?.id]);

  if (!year) return (<div><PageHeader title="Report cards" icon={FileText} /><Card><EmptyState icon={FileText} title="No academic year yet" hint="Set up the year, classes and subjects in Settings first." /></Card></div>);

  const tabs = [
    { id: 'cards', label: 'Report cards', icon: FileText },
    { id: 'broadsheet', label: 'Broadsheet', icon: Table2 },
    { id: 'annual', label: 'End-of-year report', icon: CalendarRange },
    { id: 'template', label: 'Template', icon: Palette },
  ];

  return (
    <div>
      <PageHeader title="Report cards" icon={FileText} subtitle="Preview, edit the template, and print single cards or a whole class as PDF." />
      <ResultsReadyBanner school={school} role={role} className="mb-4" />
      <Tabs className="mb-4" value={tab} onChange={setTab} tabs={tabs} />
      {tab === 'cards' ? <CardsTab school={school} year={year} classes={myClasses} terms={yearTermList} role={role} user={user} /> : null}
      {tab === 'broadsheet' ? <BroadsheetPrintTab school={school} year={year} classes={myClasses} terms={yearTermList} /> : null}
      {tab === 'annual' ? <AnnualReportTab school={school} year={year} years={years} classes={myClasses} terms={terms} /> : null}
      {tab === 'template' ? <TemplateTab schoolId={schoolId} canWrite={canWrite} /> : null}
    </div>
  );
}

// ---------- Report cards tab ----------

function CardsTab({ school, year, classes, terms, role, user }) {
  const [classId, setClassId] = useState(classes.find((c) => c.class_teacher_id === user.id)?.id || classes[0]?.id || '');
  const [termId, setTermId] = useState(terms[0]?.id || '');
  const [studentId, setStudentId] = useState('');
  const [mode, setMode] = useState('single'); // single | class

  useEffect(() => { if (classId && !classes.some((c) => c.id === classId)) setClassId(classes[0]?.id || ''); }, [classes, classId]);
  useEffect(() => { if (termId && !terms.some((t) => t.id === termId)) setTermId(terms[0]?.id || ''); }, [terms, termId]);

  const data = useBroadsheetData(classId, termId);
  const template = useReportTemplate(school?.id) || DEFAULT_TEMPLATE;
  const config = useGradingConfig(school?.id);

  useEffect(() => { if (data?.students?.length && !data.students.some((s) => s.id === studentId)) setStudentId(data.students[0].id); }, [data?.students, studentId]);

  const term = terms.find((t) => t.id === termId);

  if (classes.length === 0) {
    return <Card><EmptyState icon={FileText} title="No classes available" hint={role === 'class_teacher' ? 'No class is assigned to you yet.' : 'Add classes in Settings.'} /></Card>;
  }

  // WhatsApp the selected student's result summary to their guardian (or pick a chat).
  function shareStudent() {
    if (!data || !studentId) return;
    const student = data.students.find((s) => s.id === studentId);
    if (!student) return;
    const broadsheet = classBroadsheet({ students: data.students, scoresByStudent: data.byStudent, subjects: data.subjects, weights: config?.weights, scale: config?.scale });
    const row = broadsheet.find((r) => r.student.id === student.id);
    const message = reportShareMessage({
      schoolName: school?.name, studentName: student.name, termName: term?.name, yearName: year?.name,
      average: row?.average ?? null, position: row?.position ?? null, classSize: row?.classSize || data.students.length,
      grade: row?.grade || '', url: checkerUrl(),
    });
    shareOnWhatsApp(student.guardian_phone || '', message);
  }

  async function openPrint(which) {
    if (!data) return;
    const broadsheet = classBroadsheet({ students: data.students, scoresByStudent: data.byStudent, subjects: data.subjects, weights: config?.weights, scale: config?.scale });
    const payload = await buildReportCards({
      school, year, term, template, config: config || {},
      students: which === 'class' ? data.students : data.students.filter((s) => s.id === studentId),
      subjects: data.subjects, comments: data.comments, broadsheet,
    });
    const el = document.createElement('div');
    el.id = 'print-cards-host';
    document.body.appendChild(el);
    const root = (await import('react-dom/client')).createRoot(el);
    root.render(<PrintHost payload={payload} onClose={() => { root.unmount(); el.remove(); }} />);
    printWhenReady(el);
  }

  return (
    <div className="grid gap-5 lg:grid-cols-[320px_1fr]">
      <div className="space-y-4">
        <Card className="p-4">
          <h2 className="mb-3 text-sm font-semibold uppercase tracking-wide text-zinc-500 dark:text-zinc-400">Choose what to print</h2>
          <div className="space-y-3">
            <Field label="Class">
              <Select value={classId} onChange={(e) => setClassId(e.target.value)}>
                {classes.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
              </Select>
            </Field>
            <Field label="Term">
              <Select value={termId} onChange={(e) => setTermId(e.target.value)}>
                {terms.map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}
              </Select>
            </Field>
            <div className="grid grid-cols-2 gap-2">
              <button type="button" onClick={() => setMode('single')} className={cx('flex flex-col items-start gap-1.5 rounded-xl border p-3 text-left text-sm font-semibold transition cursor-pointer', mode === 'single' ? 'border-brand-500 bg-brand-50 text-brand-900 dark:border-brand-400 dark:bg-brand-500/10 dark:text-brand-200' : 'border-cream-300 text-zinc-600 dark:border-zinc-700 dark:text-zinc-300')}>
                <GraduationCap className="size-5" />One student
              </button>
              <button type="button" onClick={() => setMode('class')} className={cx('flex flex-col items-start gap-1.5 rounded-xl border p-3 text-left text-sm font-semibold transition cursor-pointer', mode === 'class' ? 'border-brand-500 bg-brand-50 text-brand-900 dark:border-brand-400 dark:bg-brand-500/10 dark:text-brand-200' : 'border-cream-300 text-zinc-600 dark:border-zinc-700 dark:text-zinc-300')}>
                <Users className="size-5" />Whole class
              </button>
            </div>
            {mode === 'single' ? (
              <Field label="Student">
                <Select value={studentId} onChange={(e) => setStudentId(e.target.value)}>
                  {(data?.students || []).map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
                </Select>
              </Field>
            ) : (
              <p className="rounded-xl bg-cream-100 px-3 py-2 text-xs text-zinc-600 dark:bg-zinc-800/60 dark:text-zinc-300">
                {data?.students?.length || 0} report cards will be prepared, one page each. In the print dialog choose <strong>Destination → Save as PDF</strong> to get a single PDF file.
              </p>
            )}
            <button type="button" className="btn-primary w-full" onClick={() => openPrint(mode)} disabled={!data || (mode === 'single' && !studentId) || !data?.students?.length}>
              <Printer className="size-4" />Print {mode === 'class' ? `${data?.students?.length || 0} report cards` : 'report card'}
            </button>
            {mode === 'single' ? (
              <button type="button" className="btn-secondary w-full" onClick={shareStudent} disabled={!data || !studentId}>
                <MessageCircle className="size-4" />Send result on WhatsApp
              </button>
            ) : null}
            {term?.locked ? <p className="text-center text-xs text-zinc-500">Term is locked — cards will use the saved results.</p> : null}
          </div>
        </Card>
        <Card className="p-4 text-xs leading-relaxed text-zinc-500 dark:text-zinc-400">
          <p className="mb-1 font-semibold text-zinc-700 dark:text-zinc-200">Tips for clean PDFs</p>
          In the print window: set <strong>Margins: None or Default</strong>, turn <strong>off</strong> “Headers and footers”, and pick <strong>Save as PDF</strong> as the destination. Photos are printed small to keep quality high.
        </Card>
      </div>

      <div>
        <CardHeader className="!border-0 !px-0 !pb-3" title="Preview" subtitle={data?.cls ? `${data.cls.name} · ${term?.name} ${year.name}` : 'Loading…'} />
        {!data ? <Card className="p-8"><Spinner /></Card> : !data.students.length ? <Card><EmptyState icon={GraduationCap} title="No students" hint="Enroll students in this class first." /></Card> : (
          <div className="overflow-auto rounded-2xl bg-zinc-200/60 p-3 sm:p-6 dark:bg-zinc-800/60">
            <div className="mx-auto w-full max-w-[794px]">
              <PreviewHost school={school} year={year} term={term} template={template} config={config || {}} data={data} studentId={studentId} />
            </div>
          </div>
        )}
      </div>

    </div>
  );
}

async function buildReportCards({ school, year, term, template, config, students, comments, broadsheet }) {
  const weights = config?.weights || DEFAULT_SCORE_WEIGHTS;
  const scale = config?.scale || DEFAULT_GRADE_SCALE;
  const schoolId = school.id;
  const attendanceRows = await db.attendance.where('term_id').equals(term.id).toArray();
  const feeStructures = (await db.feeStructures.where('term_id').equals(term.id).toArray()).filter((f) => !f.deleted_at);
  const payments = (await db.payments.where('term_id').equals(term.id).toArray()).filter((p) => !p.deleted_at);
  const classesRows = await db.classes.toArray();
  const enrollments = await db.enrollments.toArray();
  const teachers = (await db.users.toArray()).filter((u) => !u.deleted_at && u.school_id === schoolId);
  const commentMap = new Map((comments || []).map((c) => [c.student_id, c]));
  const nextTerm = await getSetting(schoolId, 'next_term', null) || {};

  const cards = students.map((student) => {
    const row = broadsheet.find((r) => r.student.id === student.id) || null;
    const att = attendanceTotals(attendanceRows.filter((a) => a.student_id === student.id));
    const enroll = enrollments.find((e) => !e.deleted_at && e.student_id === student.id && e.year_id === year.id);
    const klass = classesRows.find((c) => c.id === enroll?.class_id);
    const structure = feeStructures.find((f) => f.class_id === enroll?.class_id);
    const due = structure ? (structure.items || []).reduce((a, i) => a + Number(i.amount || 0), 0) : 0;
    const paid = payments.filter((p) => p.student_id === student.id).reduce((a, p) => a + Number(p.amount || 0), 0);
    const comment = commentMap.get(student.id) || {};
    const classTeacherUser = klass?.class_teacher_id ? teachers.find((t) => t.id === klass.class_teacher_id) : null;
    const teacherName = classTeacherUser?.name || school.headteacher_name || '';
    const position = row?.position || null;
    const commentText = (comment.teacher_comment || '').trim() || contentForPosition({ position, classSize: row?.classSize || students.length, average: row?.average, name: student.name, conduct: comment.conduct });
    return {
      student, klass, row, subjects: row?.subjects || [], total: row?.total ?? null, average: row?.average ?? null,
      position, classAverage: row?.classAverage ?? null, classSize: row?.classSize || students.length,
      grade: row?.grade || '', remark: row?.remark || '',
      attendance: att, fees: { due, paid, balance: due - paid },
      comment: { ...comment, teacher_comment: commentText },
      classTeacherName: teacherName, nextTerm: nextTerm[term.id] || null,
    };
  });

  return {
    school, year, term, template, config: { weights, scale, ...config }, cards,
    gradeScale: scale, printedAt: new Date().toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric' }),
  };
}

const A4_WIDTH_PX = (210 / 25.4) * 96;
const A4_HEIGHT_PX = (296 / 25.4) * 96;

/** Scale the on-screen A4 preview; print CSS resets the wrappers when printing a preview. */
export function ReportPreview({ children }) {
  const frameRef = useRef(null);
  const scalerRef = useRef(null);
  const [scale, setScale] = useState(1);
  const [height, setHeight] = useState(A4_HEIGHT_PX);

  useEffect(() => {
    const frame = frameRef.current;
    const scaler = scalerRef.current;
    if (!frame || !scaler) return undefined;
    const update = () => {
      const width = frame.getBoundingClientRect().width;
      const nextScale = width > 0 ? Math.min(1, width / A4_WIDTH_PX) : 1;
      setScale(nextScale);
      setHeight(Math.max(A4_HEIGHT_PX, scaler.offsetHeight) * nextScale);
    };
    update();
    if (typeof ResizeObserver === 'undefined') {
      window.addEventListener('resize', update);
      return () => window.removeEventListener('resize', update);
    }
    const observer = new ResizeObserver(update);
    observer.observe(frame);
    observer.observe(scaler);
    return () => observer.disconnect();
  }, []);

  return (
    <div ref={frameRef} className="report-preview-frame mx-auto w-full min-w-0" style={{ height: `${height}px` }}>
      <div ref={scalerRef} className="report-preview-scaler mx-auto" style={{
        width: `${A4_WIDTH_PX}px`, minHeight: `${A4_HEIGHT_PX}px`,
        transform: `scale(${scale})`, transformOrigin: 'top left',
      }}>
        {children}
      </div>
    </div>
  );
}

function PreviewHost({ school, year, term, template, config, data, studentId }) {
  const [preview, setPreview] = useState(null);
  useEffect(() => {
    let alive = true;
    (async () => {
      const student = data.students.find((s) => s.id === studentId) || data.students[0];
      if (!student) { setPreview(null); return; }
      const broad = classBroadsheet({ students: data.students, scoresByStudent: data.byStudent, subjects: data.subjects, weights: config?.weights, scale: config?.scale });
      const built = await buildReportCards({ school, year, term, template, config, students: [student], comments: data.comments, broadsheet: broad });
      if (alive) setPreview(built);
    })();
    return () => { alive = false; };
  }, [school, year, term?.id, template, config, data, studentId]);

  if (!preview) return <div className="flex h-[500px] items-center justify-center rounded-xl bg-white"><Spinner className="size-6 text-brand-700" /></div>;
  const { cards, ...rest } = preview;
  return (
    <div className="print-preview">
      <ReportPreview>
        <ReportCard card={cards[0]} {...rest} />
      </ReportPreview>
    </div>
  );
}

export function PrintPortal({ children, className = '' }) {
  useEffect(() => {
    // The portal is outside the app root. Hide that root only while printing so
    // the underlying reports page cannot add extra pages to the printout.
    document.body.classList.add('print-portal-active');
    return () => document.body.classList.remove('print-portal-active');
  }, []);

  return <div className={cx('print-root', className)}>{children}</div>;
}

function PrintHost({ payload, onClose }) {
  useEffect(() => {
    const after = () => onClose?.();
    window.addEventListener('afterprint', after);
    return () => window.removeEventListener('afterprint', after);
  }, [onClose]);
  const { cards, ...rest } = payload;
  return (
    <PrintPortal className="fixed inset-0 z-[100] overflow-auto bg-white print:static print:overflow-visible">
      <div className="no-print sticky top-0 z-10 flex items-center justify-between gap-3 border-b border-zinc-200 bg-cream-50 px-4 py-3">
        <div>
          <p className="text-sm font-semibold text-zinc-800">Print dialog should open automatically</p>
          <p className="text-xs text-zinc-500">Choose “Save as PDF” to keep a copy. If nothing opened, tap Print again.</p>
        </div>
        <div className="flex gap-2">
          <button type="button" className="btn-secondary btn-sm" onClick={onClose}>Close</button>
          <button type="button" className="btn-primary btn-sm" onClick={() => { fitReportCardsToOneSheet(); window.print(); }}><Printer className="size-4" />Print</button>
        </div>
      </div>
      <div className="print-pages">
        {cards.map((card) => <ReportCard key={card.student.id} card={card} {...rest} />)}
      </div>
    </PrintPortal>
  );
}

// ---------- Broadsheet print ----------

function BroadsheetPrintTab({ school, year, classes, terms }) {
  const [classId, setClassId] = useState(classes[0]?.id || '');
  const [termId, setTermId] = useState(terms[0]?.id || '');
  const data = useBroadsheetData(classId, termId);
  const config = useGradingConfig(school?.id);
  const template = useReportTemplate(school?.id) || DEFAULT_TEMPLATE;
  const rows = useMemo(() => (data ? classBroadsheet({ students: data.students, scoresByStudent: data.byStudent, subjects: data.subjects, weights: config?.weights, scale: config?.scale }) : []), [data, config]);
  const term = terms.find((t) => t.id === termId);

  if (classes.length === 0) return <Card><EmptyState icon={Table2} title="No classes available" /></Card>;

  return (
    <Card className="p-4 sm:p-5">
      <div className="grid gap-3 sm:grid-cols-3">
        <Field label="Class"><Select value={classId} onChange={(e) => setClassId(e.target.value)}>{classes.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</Select></Field>
        <Field label="Term"><Select value={termId} onChange={(e) => setTermId(e.target.value)}>{terms.map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}</Select></Field>
        <div className="flex items-end">
          <button type="button" className="btn-primary w-full" disabled={!data || rows.length === 0} onClick={async () => {
            const payload = await buildBroadsheet({ school, year, term, template, config: config || {}, data, rows });
            const el = document.createElement('div');
            el.id = 'print-broadsheet-host';
            document.body.appendChild(el);
            const root = (await import('react-dom/client')).createRoot(el);
            root.render(<BroadsheetPrint payload={payload} onClose={() => { root.unmount(); el.remove(); }} />);
            printWhenReady(el);
          }}><Printer className="size-4" />Print broadsheet</button>
        </div>
      </div>
      {data && rows.length > 0 ? (
        <div className="mt-4 overflow-x-auto">
          <table className="w-full text-xs" style={{ minWidth: 160 + data.subjects.length * 64 + 130 }}>
            <thead><tr className="bg-cream-100 dark:bg-zinc-800"><th className="px-2 py-2 text-left">Student</th>{data.subjects.map((s) => <th key={s.subject_id} className="px-2 py-2 text-center">{s.short_name || s.name}</th>)}<th className="px-2 py-2 text-center">Avg</th><th className="px-2 py-2 text-center">Pos</th></tr></thead>
            <tbody>{rows.map((r) => (
              <tr key={r.student.id} className="border-t border-cream-300 dark:border-zinc-800">
                <td className="px-2 py-1.5 font-medium">{r.student.name}</td>
                {data.subjects.map((s) => { const cell = r.subjects.find((x) => x.subject_id === s.subject_id); return <td key={s.subject_id} className="px-2 py-1.5 text-center tabular-nums">{cell ? cell.total.toFixed(1) : '—'}</td>; })}
                <td className="px-2 py-1.5 text-center font-semibold tabular-nums">{r.average?.toFixed(1) ?? '—'}</td>
                <td className="px-2 py-1.5 text-center">{r.position ? ordinal(r.position) : '—'}</td>
              </tr>
            ))}</tbody>
          </table>
        </div>
      ) : <p className="mt-4 text-sm text-zinc-500">No scores to show yet.</p>}
    </Card>
  );
}

async function buildBroadsheet({ school, year, term, template, config, data, rows }) {
  const subjStats = [];
  for (const s of data.subjects) {
    const totals = rows.map((r) => r.subjects.find((x) => x.subject_id === s.subject_id)?.total).filter((v) => v !== undefined);
    subjStats.push({ subject_id: s.subject_id, average: totals.length ? round2(totals.reduce((a, b) => a + b, 0) / totals.length) : null });
  }
  return { school, year, term, template, config, className: data.cls?.name || '', subjects: data.subjects, rows, subjStats };
}

function BroadsheetPrint({ payload, onClose }) {
  const { school, year, term, template, className, subjects, rows, subjStats } = payload;
  const primary = template.colors.primary;
  const showPos = template.showSubjectPositions !== false; // default on
  return (
    <PrintPortal className="fixed inset-0 z-[100] overflow-auto bg-white p-4 print:static print:p-0">
      <div className="no-print mb-3 flex justify-end gap-2">
        <button type="button" className="btn-secondary btn-sm" onClick={onClose}>Close</button>
        <button type="button" className="btn-primary btn-sm" onClick={() => window.print()}><Printer className="size-4" />Print</button>
      </div>
      <div className="print-document mx-auto max-w-[1100px] text-black" style={{ fontFamily: 'Inter, sans-serif' }}>
        <div className="mb-3 flex items-center justify-between border-b-2 pb-2" style={{ borderColor: primary }}>
          <div className="flex items-center gap-3">
            {school.logo ? <img src={school.logo} alt="" className="size-12 object-contain" /> : null}
            <div>
              <p className="text-lg font-bold" style={{ color: primary }}>{school.name}</p>
              <p className="text-xs">{school.address || school.motto || ''}</p>
            </div>
          </div>
          <div className="text-right">
            <p className="text-sm font-bold uppercase">Class Broadsheet</p>
            <p className="text-xs">{className} · {term?.name} · {year?.name}</p>
          </div>
        </div>
        <div className="print-table-scroll">
        <table className="w-full border-collapse text-[11px]">
          <thead>
            <tr style={{ background: primary, color: 'white' }}>
              <th className="border border-zinc-400 px-1.5 py-1 text-left">#</th>
              <th className="border border-zinc-400 px-1.5 py-1 text-left">Student</th>
              {subjects.map((s) => (
                <th key={s.subject_id} className="border border-zinc-400 px-1 py-1 text-center">
                  {s.short_name || s.name}
                  {showPos ? <span className="block text-[8px] font-normal opacity-80">total · pos</span> : null}
                </th>
              ))}
              <th className="border border-zinc-400 px-1 py-1 text-center">Total</th>
              <th className="border border-zinc-400 px-1 py-1 text-center">Avg</th>
              <th className="border border-zinc-400 px-1 py-1 text-center">Pos</th>
              <th className="border border-zinc-400 px-1 py-1 text-center">Grade</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((r, i) => (
              <tr key={r.student.id}>
                <td className="border border-zinc-400 px-1.5 py-0.5">{i + 1}</td>
                <td className="border border-zinc-400 px-1.5 py-0.5 font-semibold">{r.student.name}</td>
                {subjects.map((s) => { const cell = r.subjects.find((x) => x.subject_id === s.subject_id); return (
                  <td key={s.subject_id} className="border border-zinc-400 px-1 py-0.5 text-center tabular-nums">
                    {cell ? cell.total.toFixed(1) : '—'}
                    {showPos && cell?.position ? <span className="block text-[8px] text-zinc-600">{ordinal(cell.position)}</span> : null}
                  </td>
                ); })}
                <td className="border border-zinc-400 px-1 py-0.5 text-center tabular-nums">{r.average !== null ? r.total.toFixed(1) : '—'}</td>
                <td className="border border-zinc-400 px-1 py-0.5 text-center font-bold tabular-nums">{r.average !== null ? r.average.toFixed(1) : '—'}</td>
                <td className="border border-zinc-400 px-1 py-0.5 text-center">{r.position ? ordinal(r.position) : '—'}</td>
                <td className="border border-zinc-400 px-1 py-0.5 text-center">{r.grade}</td>
              </tr>
            ))}
            <tr className="font-bold" style={{ background: '#f3ecdd' }}>
              <td className="border border-zinc-400 px-1.5 py-0.5" colSpan={2}>Subject average</td>
              {subjects.map((s) => { const st = subjStats.find((x) => x.subject_id === s.subject_id); return <td key={s.subject_id} className="border border-zinc-400 px-1 py-0.5 text-center tabular-nums">{st?.average !== null && st?.average !== undefined ? st.average.toFixed(1) : '—'}</td>; })}
              <td className="border border-zinc-400 px-1 py-0.5 text-center" colSpan={4}>Class average: {rows.find((r) => r.classAverage !== null && r.classAverage !== undefined)?.classAverage?.toFixed(1) ?? '—'}</td>
            </tr>
          </tbody>
        </table>
        </div>
        <p className="mt-3 text-[10px] text-zinc-500">Printed {new Date().toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric' })} · Weights: class {payload.config.weights?.class}% + exam {payload.config.weights?.exam}%</p>
      </div>
    </PrintPortal>
  );
}

// ---------- End-of-year report ----------

function AnnualReportTab({ school, year, years, classes, terms }) {
  const allTerms = terms || [];
  const [classId, setClassId] = useState(classes[0]?.id || '');
  const [printing, setPrinting] = useState(null);
  const config = useGradingConfig(school?.id);
  const template = useReportTemplate(school?.id) || DEFAULT_TEMPLATE;

  const data = useLiveQuery(async () => {
    if (!classId) return null;
    const cls = await db.classes.get(classId);
    if (!cls) return null;
    const students = await loadClassStudents(classId, cls.year_id);
    const yearTermList = allTerms.filter((t) => t.year_id === cls.year_id).sort((a, b) => a.number - b.number);
    const links = (await db.classSubjects.where('class_id').equals(classId).toArray()).filter((l) => !l.deleted_at);
    const allSubjects = (await db.subjects.toArray()).filter((s) => !s.deleted_at);
    const subjById = new Map(allSubjects.map((s) => [s.id, s]));
    const subjects = links.map((l) => ({ ...subjById.get(l.subject_id), subject_id: l.subject_id, order: l.order ?? 999 })).filter((s) => s && s.id).sort((a, b) => a.order - b.order);
    const allScores = [];
    for (const t of yearTermList) {
      const rows = (await db.scoreEntries.where('term_id').equals(t.id).toArray()).filter((r) => !r.deleted_at && r.class_id === classId);
      allScores.push({ term: t, rows });
    }
    return { cls, students, yearTermList, subjects, allScores };
  }, [classId, allTerms.length]);

  const annual = useMemo(() => {
    if (!data || !config) return [];
    const out = [];
    for (const student of data.students) {
      const termReports = [];
      for (const { term, rows } of data.allScores) {
        const entries = rows.filter((r) => r.student_id === student.id);
        if (entries.length === 0) continue;
        const broad = classBroadsheet({ students: [student], scoresByStudent: new Map([[student.id, entries]]), subjects: data.subjects, weights: config.weights, scale: config.scale });
        termReports.push({ term_id: term.id, average: broad[0]?.average ?? null, subjects: broad[0]?.subjects || [] });
      }
      const eoy = endOfYearReport(termReports, { promotionAverage: config.promotionAverage ?? 40 });
      out.push({ student, ...eoy, terms: termReports });
    }
    return out;
  }, [data, config]);

  if (classes.length === 0) return <Card><EmptyState icon={CalendarRange} title="No classes available" /></Card>;
  const maxTerms = data?.yearTermList?.length || 3;

  return (
    <div className="space-y-4">
      <Banner tone="info" title="End-of-year report">
        Averages the student&apos;s results across all {maxTerms} terms and shows a promotion recommendation (average of {config?.promotionAverage ?? 40}% or more is promoted).
      </Banner>
      <Card className="p-4 sm:p-5">
        <div className="grid gap-3 sm:grid-cols-3">
          <Field label="Class"><Select value={classId} onChange={(e) => setClassId(e.target.value)}>{classes.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</Select></Field>
          <div className="flex items-end sm:col-span-2 sm:justify-end">
            <button type="button" className="btn-primary" disabled={!data || annual.length === 0} onClick={async () => {
              const payload = { school, year: data.yearTermList[0] ? year : year, template, config: config || {}, className: data.cls?.name || '', terms: data.yearTermList, rows: annual };
              const el = document.createElement('div');
              document.body.appendChild(el);
              const root = (await import('react-dom/client')).createRoot(el);
              root.render(<AnnualPrint payload={payload} onClose={() => { root.unmount(); el.remove(); }} />);
              printWhenReady(el);
            }}><Printer className="size-4" />Print end-of-year report</button>
          </div>
        </div>
        {!data ? <div className="p-6 text-center"><Spinner /></div> : (
          <div className="mt-4 overflow-x-auto">
            <table className="w-full text-sm">
              <thead><tr className="bg-cream-100 dark:bg-zinc-800"><th className="table-head px-3 py-2">Student</th>{data.yearTermList.map((t) => <th key={t.id} className="table-head px-3 py-2 text-center">{t.name}</th>)}<th className="table-head px-3 py-2 text-center">Year avg</th><th className="table-head px-3 py-2 text-center">Decision</th></tr></thead>
              <tbody className="divide-y divide-cream-300/70 dark:divide-zinc-800">
                {annual.map((a) => (
                  <tr key={a.student.id}>
                    <td className="px-3 py-2 font-medium text-zinc-800 dark:text-zinc-100">{a.student.name}</td>
                    {data.yearTermList.map((t) => {
                      const tr = a.terms.find((x) => x.term_id === t.id);
                      return <td key={t.id} className="px-3 py-2 text-center tabular-nums text-zinc-600 dark:text-zinc-300">{tr?.average !== null && tr?.average !== undefined ? tr.average.toFixed(1) : '—'}</td>;
                    })}
                    <td className="px-3 py-2 text-center font-bold tabular-nums text-zinc-900 dark:text-zinc-50">{a.average !== null ? a.average.toFixed(1) : '—'}</td>
                    <td className="px-3 py-2 text-center">{a.promoted === null ? <span className="text-zinc-400">—</span> : a.promoted ? <Chip tone="green">Promote</Chip> : <Chip tone="red">Repeat / support</Chip>}</td>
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

function AnnualPrint({ payload, onClose }) {
  const { school, template, className, terms, rows } = payload;
  const primary = template.colors.primary;
  return (
    <PrintPortal className="fixed inset-0 z-[100] overflow-auto bg-white p-4 print:static print:p-0">
      <div className="no-print mb-3 flex justify-end gap-2">
        <button type="button" className="btn-secondary btn-sm" onClick={onClose}>Close</button>
        <button type="button" className="btn-primary btn-sm" onClick={() => window.print()}><Printer className="size-4" />Print</button>
      </div>
      <div className="print-document mx-auto max-w-[900px] text-black" style={{ fontFamily: 'Inter, sans-serif' }}>
        <div className="mb-3 flex items-center justify-between border-b-2 pb-2" style={{ borderColor: primary }}>
          <div className="flex items-center gap-3">
            {school.logo ? <img src={school.logo} alt="" className="size-12 object-contain" /> : null}
            <div><p className="text-lg font-bold" style={{ color: primary }}>{school.name}</p><p className="text-xs">{school.address || school.motto || ''}</p></div>
          </div>
          <div className="text-right"><p className="text-sm font-bold uppercase">End-of-Year Report</p><p className="text-xs">{className} · {payload.year?.name}</p></div>
        </div>
        <div className="print-table-scroll">
        <table className="w-full border-collapse text-[11px]">
          <thead><tr style={{ background: primary, color: 'white' }}>
            <th className="border border-zinc-400 px-1.5 py-1 text-left">#</th><th className="border border-zinc-400 px-1.5 py-1 text-left">Student</th>
            {terms.map((t) => <th key={t.id} className="border border-zinc-400 px-1 py-1 text-center">{t.name}</th>)}
            <th className="border border-zinc-400 px-1 py-1 text-center">Year Average</th><th className="border border-zinc-400 px-1 py-1 text-center">Decision</th>
          </tr></thead>
          <tbody>
            {rows.map((r, i) => (
              <tr key={r.student.id}>
                <td className="border border-zinc-400 px-1.5 py-1">{i + 1}</td>
                <td className="border border-zinc-400 px-1.5 py-1 font-semibold">{r.student.name}</td>
                {terms.map((t) => { const tr = r.terms.find((x) => x.term_id === t.id); return <td key={t.id} className="border border-zinc-400 px-1 py-1 text-center tabular-nums">{tr?.average !== null && tr?.average !== undefined ? tr.average.toFixed(1) : '—'}</td>; })}
                <td className="border border-zinc-400 px-1 py-1 text-center font-bold tabular-nums">{r.average !== null ? r.average.toFixed(1) : '—'}</td>
                <td className="border border-zinc-400 px-1 py-1 text-center">{r.promoted === null ? '—' : r.promoted ? 'Promoted' : 'Repeat / support'}</td>
              </tr>
            ))}
          </tbody>
        </table>
        </div>
        <div className="print-signatures mt-10 flex justify-between text-xs">
          <div className="w-48 border-t border-black pt-1 text-center">Class Teacher</div>
          <div className="w-48 border-t border-black pt-1 text-center">Headteacher</div>
        </div>
      </div>
    </PrintPortal>
  );
}

// ---------- Template editor ----------

function TemplateTab({ schoolId, canWrite }) {
  const stored = useLiveQuery(async () => (schoolId ? await getSetting(schoolId, 'report_template', null) : null), [schoolId]);
  const [tpl, setTpl] = useState(null);
  const [saving, setSaving] = useState(false);
  const [dirty, setDirty] = useState(false);

  useEffect(() => { if (stored !== undefined && !dirty) setTpl(mergeTemplate(stored)); }, [stored, dirty]);
  if (!tpl) return <Card className="p-6"><Spinner /></Card>;

  const set = (patch) => { setTpl((t) => ({ ...t, ...patch })); setDirty(true); };
  const setColor = (key, value) => { setTpl((t) => ({ ...t, colors: { ...t.colors, [key]: value } })); setDirty(true); };
  const setLabel = (key, value) => { setTpl((t) => ({ ...t, labels: { ...t.labels, [key]: value } })); setDirty(true); };
  const setSection = (key, value) => { setTpl((t) => ({ ...t, sections: { ...t.sections, [key]: value } })); setDirty(true); };

  async function save() {
    setSaving(true);
    try { await saveSetting(schoolId, 'report_template', tpl); setDirty(false); toast('Report card template saved'); }
    catch (err) { toast(err.message || 'Could not save', 'error'); }
    finally { setSaving(false); }
  }
  async function reset() {
    setTpl(mergeTemplate(null)); await saveSetting(schoolId, 'report_template', mergeTemplate(null)); setDirty(false); toast('Reset to the default template');
  }

  const sectionLabels = { header: 'School header (name, logo, motto)', studentInfo: 'Student details & photo', subjects: 'Subjects table', summary: 'Total, average, position', attendance: 'Attendance summary', fees: 'Fees summary', conduct: 'Conduct & attitude', comments: 'Teacher & headteacher comments', signatures: 'Signature lines', photos: 'Student photo', gradeKey: 'Grading key' };
  const labelFields = { reportTitle: 'Report title', classScore: 'Class score column', examScore: 'Exam score column', total: 'Total column', grade: 'Grade column', remark: 'Remark column', position: 'Position label', classAvg: 'Class average label', attendance: 'Attendance heading', fees: 'Fees heading', conduct: 'Conduct heading', attitude: 'Attitude heading', interest: 'Interest heading', teacherComment: "Class teacher's comment heading", headComment: "Headteacher's comment heading", nextTerm: 'Next term label', closingDate: 'Closing date label' };

  return (
    <div className="grid gap-5 lg:grid-cols-2">
      <Card className="p-5">
        <div className="mb-4 flex items-center justify-between">
          <div>
            <h2 className="text-base font-semibold text-zinc-900 dark:text-zinc-100">Report card template</h2>
            <p className="text-[13px] text-zinc-500">Toggle sections, change colours and labels. Saved for your whole school.</p>
          </div>
          <button type="button" className="btn-primary btn-sm" onClick={save} disabled={!canWrite || saving || !dirty}>{saving ? <Spinner /> : null}{dirty ? 'Save template' : 'Saved'}</button>
        </div>

        <h3 className="mb-2 text-xs font-semibold uppercase tracking-wide text-zinc-500">Sections</h3>
        <div className="mb-5 grid gap-1.5 sm:grid-cols-2">
          {Object.entries(tpl.sections).map(([key, value]) => (
            <button key={key} type="button" onClick={() => setSection(key, !value)} disabled={!canWrite}
              className={cx('flex items-center gap-2.5 rounded-xl border px-3 py-2 text-left text-sm transition cursor-pointer', value ? 'border-brand-400 bg-brand-50 text-brand-900 dark:border-brand-500/50 dark:bg-brand-500/10 dark:text-brand-200' : 'border-cream-300 text-zinc-500 dark:border-zinc-700 dark:text-zinc-400')}>
              {value ? <CheckSquare className="size-4 shrink-0" /> : <Square className="size-4 shrink-0" />}
              <span className="leading-tight">{sectionLabels[key] || key}</span>
            </button>
          ))}
        </div>

        <h3 className="mb-2 text-xs font-semibold uppercase tracking-wide text-zinc-500">Colours</h3>
        <div className="mb-5 grid grid-cols-1 gap-3 sm:grid-cols-3">
          {[['primary', 'Main colour'], ['accent', 'Accent (gold)'], ['text', 'Text']].map(([key, label]) => (
            <Field key={key} label={label}>
              <div className="flex items-center gap-2">
                <input type="color" value={tpl.colors[key]} onChange={(e) => setColor(key, e.target.value)} disabled={!canWrite} className="h-10 w-12 cursor-pointer rounded-lg border border-zinc-300 bg-transparent p-0.5 dark:border-zinc-700" aria-label={label} />
                <Input value={tpl.colors[key]} onChange={(e) => setColor(key, e.target.value)} className="!px-2 font-mono text-xs" />
              </div>
            </Field>
          ))}
        </div>

        <h3 className="mb-2 text-xs font-semibold uppercase tracking-wide text-zinc-500">Options</h3>
        <div className="mb-5 space-y-2.5">
          {[['showPosition', 'Show position on report card'], ['showClassAverage', 'Show class average'], ['showTeacherName', 'Show class teacher name'], ['showSubjectRemarks', 'Show remark beside each grade'], ['showSubjectPositions', 'Show subject positions (report card & broadsheet)']].map(([key, label]) => (
            <div key={key} className="flex items-center justify-between rounded-xl bg-cream-100 px-3 py-2 dark:bg-zinc-800/60">
              <span className="text-sm text-zinc-700 dark:text-zinc-200">{label}</span>
              <Switch checked={Boolean(tpl[key])} onChange={(v) => set(key, v)} disabled={!canWrite} label={label} />
            </div>
          ))}
          <div className="grid grid-cols-1 gap-3 pt-1 sm:grid-cols-2">
            <Field label="Header layout">
              <Select value={tpl.headerLayout} onChange={(e) => set(e.target.value)} disabled={!canWrite}>
                <option value="center">Centered</option><option value="left">Left aligned</option>
              </Select>
            </Field>
            <Field label="Text size">
              <Select value={String(tpl.fontScale)} onChange={(e) => set('fontScale', Number(e.target.value))} disabled={!canWrite}>
                <option value="0.9">Compact</option><option value="1">Normal</option><option value="1.08">Large</option>
              </Select>
            </Field>
          </div>
        </div>

        <h3 className="mb-2 text-xs font-semibold uppercase tracking-wide text-zinc-500">Labels</h3>
        <div className="grid gap-3 sm:grid-cols-2">
          {Object.entries(labelFields).map(([key, label]) => (
            <Field key={key} label={label}>
              <Input value={tpl.labels[key] || ''} onChange={(e) => setLabel(key, e.target.value)} disabled={!canWrite} className="!py-2 text-sm" />
            </Field>
          ))}
        </div>

        <div className="mt-5 flex justify-end border-t border-cream-300/80 pt-4 dark:border-zinc-800">
          <button type="button" className="btn-ghost btn-sm" onClick={reset} disabled={!canWrite}>Reset to default</button>
        </div>
      </Card>

      <div>
        <h2 className="mb-3 text-sm font-semibold uppercase tracking-wide text-zinc-500">Live preview</h2>
        <SamplePreview template={tpl} />
      </div>
    </div>
  );
}

function SamplePreview({ template }) {
  const school = { name: 'St. Mary\u2019s Basic School', address: 'P.O. Box 123, Accra', motto: 'Knowledge is Light', phone: '020 000 0000', headteacher_name: 'Mr. K. Osei' };
  const year = { name: '2025/2026' };
  const term = { name: 'Term 1' };
  const card = {
    student: { id: 'demo', name: 'Kofi Mensah', index_number: 'STU001', gender: 'M', photo: null, guardian_name: 'Mr. Mensah', guardian_phone: '0244 123 456' },
    klass: { name: 'JHS 1' },
    subjects: [
      { subject_id: '1', name: 'English Language', short_name: 'ENG', class_score: 64, exam_score: 72, total: 68, grade: '3', remark: 'Good' },
      { subject_id: '2', name: 'Mathematics', short_name: 'MATH', class_score: 70, exam_score: 80, total: 75, grade: '2', remark: 'Very Good' },
      { subject_id: '3', name: 'Integrated Science', short_name: 'SCI', class_score: 58, exam_score: 66, total: 62, grade: '3', remark: 'Good' },
      { subject_id: '4', name: 'Social Studies', short_name: 'SOC', class_score: 72, exam_score: 78, total: 75, grade: '2', remark: 'Very Good' },
    ],
    total: 280, average: 70, position: 3, classAverage: 63.5, classSize: 24, grade: '2', remark: 'Very Good',
    attendance: { present: 58, absent: 2, late: 1, excused: 0, total: 61, presentRate: 96.7, days: 61 },
    fees: { due: 49500, paid: 35000, balance: 14500 },
    comment: { conduct: 'Very Good', attitude: 'Good', interest: 'Reading, Science', teacher_comment: 'Kofi has worked hard this term and improved steadily in Mathematics. Keep up the good effort.', headteacher_comment: 'A commendable performance. Aim higher next term.' },
    classTeacherName: 'Mrs. A. Darko', nextTerm: { start: '2026-01-12', closing: '2025-12-19' },
  };
  return (
    <div className="overflow-auto rounded-2xl bg-zinc-200/60 p-3 sm:p-5 dark:bg-zinc-800/60">
      <div className="mx-auto w-full min-w-0 max-w-[720px]">
        <ReportPreview>
          <ReportCard card={card} school={school} year={year} term={term} template={template} config={{ weights: DEFAULT_SCORE_WEIGHTS, scale: DEFAULT_GRADE_SCALE }} gradeScale={DEFAULT_GRADE_SCALE} printedAt={new Date().toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric' })} />
        </ReportPreview>
      </div>
    </div>
  );
}
