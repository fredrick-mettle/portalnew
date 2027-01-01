// Parent messages: editable templates, a send queue for a whole class, and
// one-tap WhatsApp (wa.me) / SMS (sms:) links. No paid gateway is required.
import { useEffect, useMemo, useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import {
  MessageSquareText, Send, Users, FileText, Plus, Trash2, Phone, CheckCircle2, Clock, ExternalLink,
  MessageCircle, Smartphone, Eye, Copy, History, Sparkles,
} from 'lucide-react';
import { useApp } from '../ui/context.js';
import {
  PageHeader, Card, CardHeader, Field, Input, Select, Textarea, Chip, Spinner, Banner, EmptyState,
  Tabs, Modal, ConfirmDialog, SearchInput, toast, cx,
} from '../ui/kit.jsx';
import { useRows, currentYear, yearClasses, yearTerms, sortedBy } from '../db/useLive.js';
import { db } from '../db/db.js';
import { getSetting } from '../db/repo.js';
import { classBroadsheet as computeBroadsheet } from '../lib/calc/grading.js';
import { loadClassStudents } from '../db/useLive.js';
import { DEFAULT_GRADE_SCALE, DEFAULT_SCORE_WEIGHTS } from '../../shared/constants.js';
import { saveTemplate, deleteTemplate, queueMessages, markMessageSent, clearSentMessages } from '../db/ops.js';
import { useFeeData } from './Fees.jsx';
import { renderTemplate, studentVars, whatsappLink, smsLink, TEMPLATE_VARIABLES } from '../lib/calc/messages.js';
import { formatMoney } from '../lib/calc/fees.js';
import { ordinal } from '../lib/calc/grading.js';

export default function Messages() {
  const { school, user, role } = useApp();
  const years = useRows('academicYears');
  const terms = useRows('terms');
  const classes = useRows('classes');
  const year = currentYear(years);
  const allClasses = yearClasses(classes, year?.id);
  const myClasses = role === 'class_teacher' ? allClasses.filter((c) => c.class_teacher_id === user.id) : allClasses;
  const yearTermList = yearTerms(terms, year?.id);
  const templates = useRows('messageTemplates');
  const [tab, setTab] = useState('compose');
  const [termId, setTermId] = useState('');
  useEffect(() => { if (!termId && yearTermList.length) setTermId((yearTermList.find((t) => !t.locked) || yearTermList[0]).id); }, [yearTermList, termId]);
  const term = yearTermList.find((t) => t.id === termId);

  const [tplId, setTplId] = useState('');
  useEffect(() => {
    if (templates?.length && !tplId) setTplId((templates.find((t) => t.key === 'fees_reminder') || templates[0]).id);
  }, [templates, tplId]);

  if (!year) return (<div><PageHeader title="Parent messages" icon={MessageSquareText} /><Card><EmptyState icon={MessageSquareText} title="No academic year yet" hint="Set up the year, terms and classes in Settings first." /></Card></div>);

  const tabs = [
    { id: 'compose', label: 'Send messages', icon: Send },
    { id: 'queued', label: 'Queue & history', icon: History },
    { id: 'templates', label: 'Templates', icon: FileText },
  ];

  return (
    <div>
      <PageHeader title="Parent messages" icon={MessageSquareText} subtitle="Free WhatsApp and SMS links — pick a template and send to a class." />
      {myClasses.length === 0 && role === 'class_teacher' ? <Banner tone="info" className="mb-4">No class assigned to you yet. Ask the school admin to assign your class.</Banner> : null}
      <div className="mb-4 grid gap-3 sm:grid-cols-3">
        <Field label="Term"><Select value={termId} onChange={(e) => setTermId(e.target.value)}>{yearTermList.map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}</Select></Field>
      </div>
      <Tabs className="mb-4" value={tab} onChange={setTab} tabs={tabs} />
      {tab === 'compose' ? <ComposeTab school={school} user={user} year={year} term={term} classes={myClasses} templates={templates || []} tplId={tplId} setTplId={setTplId} /> : null}
      {tab === 'queued' ? <QueueTab schoolId={school.id} /> : null}
      {tab === 'templates' ? <TemplatesTab schoolId={school.id} templates={templates || []} tplId={tplId} setTplId={setTplId} /> : null}
    </div>
  );
}

function ComposeTab({ school, user, year, term, classes, templates, tplId, setTplId }) {
  const [classId, setClassId] = useState(classes[0]?.id || '');
  const [filter, setFilter] = useState('all'); // all | owing | absent
  const [previewId, setPreviewId] = useState(null);
  const [, setShowQueueHint] = useState(false);
  const tpl = templates.find((t) => t.id === tplId);
  const feeData = useFeeData(school.id, year.id, term?.id);

  const students = useLiveQuery(async () => {
    if (!classId) return [];
    return loadClassStudents(classId, year.id);
  }, [classId, year.id]);

  const attendance = useLiveQuery(async () => {
    if (!classId || !term?.id) return [];
    const rows = await db.attendance.where('term_id').equals(term.id).toArray();
    return rows.filter((r) => !r.deleted_at && r.class_id === classId && r.status === 'absent');
  }, [classId, term?.id]);

  const broadsheet = useLiveQuery(async () => {
    if (!classId || !term?.id) return null;
    const cls = await db.classes.get(classId);
    const classStudents = await loadClassStudents(classId, cls?.year_id);
    const scores = (await db.scoreEntries.where('term_id').equals(term.id).toArray()).filter((r) => !r.deleted_at && r.class_id === classId);
    const links = (await db.classSubjects.where('class_id').equals(classId).toArray()).filter((l) => !l.deleted_at);
    const subjectIds = new Set(links.map((l) => l.subject_id));
    const config = await getGrading(school.id);
    const byStudent = new Map();
    for (const e of scores) {
      if (!subjectIds.has(e.subject_id)) continue;
      if (!byStudent.has(e.student_id)) byStudent.set(e.student_id, []);
      byStudent.get(e.student_id).push(e);
    }
    const subjects = links.map((l) => ({ id: l.subject_id, subject_id: l.subject_id, name: l.subject_id }));
    const rows = computeBroadsheet({ students: classStudents, scoresByStudent: byStudent, subjects, weights: config.weights, scale: config.scale });
    return new Map(rows.map((r) => [r.student.id, r]));
  }, [classId, term?.id]);

  const klass = classes.find((c) => c.id === classId);
  const feeRowById = useMemo(() => new Map((feeData?.rows || []).map((r) => [r.student.id, r])), [feeData]);
  const absentIds = useMemo(() => new Set((attendance || []).map((a) => a.student_id)), [attendance]);

  const list = useMemo(() => {
    return (students || []).map((s) => {
      const fee = feeRowById.get(s.id);
      const grade = broadsheet?.get(s.id);
      return { student: s, fee, grade };
    }).filter((r) => {
      if (filter === 'owing') return r.fee && r.fee.balance > 0;
      if (filter === 'absent') return absentIds.has(r.student.id);
      if (filter === 'missing_phone') return !r.student.guardian_phone;
      if (filter === 'with_phone') return Boolean(r.student.guardian_phone);
      return true;
    });
  }, [students, feeRowById, broadsheet, filter, absentIds]);

  const headteacher = useLiveQuery(async () => (await db.users.toArray()).find((u) => !u.deleted_at && u.school_id === school.id && ['headteacher', 'school_admin'].includes(u.role) && u.id !== user.id)?.name || school.headteacher_name || user.name, [school.id, user.id]);

  const classTeacherName = useLiveQuery(async () => (klass?.class_teacher_id ? (await db.users.get(klass.class_teacher_id))?.name : null) || user.name, [klass?.class_teacher_id, user.name]);

  function varsFor(item) {
    const r = item;
    return studentVars({
      student: r.student, class_name: klass?.name, school, term: term?.name, year: year.name,
      balance: r.fee?.balance, due: r.fee?.due, paid: r.fee?.paid,
      average: r.grade?.average, position: r.grade?.position,
      teacher: classTeacherName || user.name, headteacher: headteacher || '',
      date: new Date().toLocaleDateString('en-GB'),
    });
  }

  function messageFor(item) {
    return tpl ? renderTemplate(tpl.body, varsFor(item)) : '';
  }

  async function sendOne(item, channel) {
    const message = messageFor(item);
    const phone = item.student.guardian_phone;
    if (!phone) { toast('No guardian phone for this student', 'error'); return; }
    const link = channel === 'sms' ? smsLink(phone, message) : whatsappLink(phone, message);
    await queueMessages(school.id, [{ student_id: item.student.id, template_key: tpl?.key || 'custom', channel, phone, message, status: 'queued' }]);
    if (channel === 'sms') window.location.href = link;
    else window.open(link, '_blank', 'noopener');
    toast(channel === 'sms' ? 'Opening SMS app…' : 'Opening WhatsApp…');
  }

  async function queueAll() {
    if (!tpl) { toast('Pick a template first', 'error'); return; }
    const entries = list.filter((r) => r.student.guardian_phone).map((item) => ({
      student_id: item.student.id, template_key: tpl.key, channel: tpl.channel === 'sms' ? 'sms' : 'whatsapp',
      phone: item.student.guardian_phone, message: messageFor(item),
    }));
    if (entries.length === 0) { toast('No students with a guardian phone in this list', 'error'); return; }
    await queueMessages(school.id, entries);
    setShowQueueHint(true);
    toast(`${entries.length} messages added to the queue — open the Queue tab to send them`);
  }

  if (classes.length === 0) return <Card><EmptyState icon={Users} title="No classes available" hint="Add classes in Settings first." /></Card>;

  return (
    <div className="space-y-4">
      <Card className="p-4 sm:p-5">
        <div className="grid gap-3 sm:grid-cols-4">
          <Field label="Class"><Select value={classId} onChange={(e) => setClassId(e.target.value)}>{classes.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</Select></Field>
          <Field label="Template" className="sm:col-span-2">
            <Select value={tplId} onChange={(e) => setTplId(e.target.value)}>
              {templates.map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}
            </Select>
          </Field>
          <Field label="Who">
            <Select value={filter} onChange={(e) => setFilter(e.target.value)}>
              <option value="all">All students</option>
              <option value="owing">Only those owing fees</option>
              <option value="absent">Only those absent this term</option>
              <option value="with_phone">Only those with a phone</option>
              <option value="missing_phone">Only those without a phone</option>
            </Select>
          </Field>
        </div>
        {tpl ? (
          <div className="mt-4 rounded-2xl bg-cream-100 p-4 dark:bg-zinc-800/60">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <p className="text-xs font-semibold uppercase tracking-wide text-zinc-500">Message preview for the first student</p>
              <div className="flex gap-1.5 text-[11px] text-zinc-500"><span className="rounded bg-white px-1.5 py-0.5 dark:bg-zinc-900">{"{{variable}}"} placeholders filled per student</span></div>
            </div>
            <p className="mt-2 whitespace-pre-wrap text-sm leading-relaxed text-zinc-700 dark:text-zinc-200">{list[0] ? messageFor(list[0]) : tpl.body}</p>
          </div>
        ) : null}
        <div className="mt-4 flex flex-wrap items-center justify-between gap-2">
          <p className="text-sm text-zinc-500 dark:text-zinc-400"><strong className="text-zinc-700 dark:text-zinc-200">{list.length}</strong> student{list.length === 1 ? '' : 's'} in this list · <strong className="text-zinc-700 dark:text-zinc-200">{list.filter((r) => r.student.guardian_phone).length}</strong> with a guardian phone</p>
          <button type="button" className="btn-primary" onClick={queueAll} disabled={!tpl || list.length === 0}><Send className="size-4" />Add {list.filter((r) => r.student.guardian_phone).length} to send queue</button>
        </div>
      </Card>

      <Card className="overflow-hidden">
        {list.length === 0 ? <EmptyState icon={Users} title="No students in this list" hint="Try a different filter or class." /> : (
          <ul className="divide-y divide-cream-300/80 dark:divide-zinc-800">
            {list.map((item) => (
              <li key={item.student.id} className="flex flex-wrap items-center gap-3 px-4 py-2.5">
                <div className="min-w-0 flex-1">
                  <p className="truncate text-sm font-semibold text-zinc-800 dark:text-zinc-100">{item.student.name}</p>
                  <p className="truncate text-xs text-zinc-500">
                    {item.student.guardian_phone || <span className="font-medium text-gold-700 dark:text-gold-400">No guardian phone</span>}
                    {item.fee && item.fee.balance > 0 ? ` · owes ${formatMoney(item.fee.balance)}` : ''}
                    {item.grade?.average !== null && item.grade?.average !== undefined ? ` · avg ${item.grade.average.toFixed(1)}%` : ''}
                  </p>
                </div>
                <button type="button" className="btn-ghost btn-sm" onClick={() => setPreviewId(item.student.id)}><Eye className="size-4" /><span className="hidden sm:inline">Preview</span></button>
                <button type="button" className="btn-secondary btn-sm" disabled={!item.student.guardian_phone || !tpl} onClick={() => sendOne(item, 'sms')} title="Open SMS app"><Smartphone className="size-4" />SMS</button>
                <button type="button" className="btn-primary btn-sm" disabled={!item.student.guardian_phone || !tpl} onClick={() => sendOne(item, 'whatsapp')} title="Open WhatsApp"><MessageCircle className="size-4" />WhatsApp</button>
              </li>
            ))}
          </ul>
        )}
      </Card>

      {previewId ? (() => {
        const item = list.find((r) => r.student.id === previewId);
        if (!item) return null;
        const message = messageFor(item);
        return (
          <Modal open onClose={() => setPreviewId(null)} title={`Message preview`} subtitle={`${item.student.name} · ${item.student.guardian_phone || 'no phone'}`}
            footer={<>
              <button type="button" className="btn-secondary" onClick={() => { navigator.clipboard?.writeText(message); toast('Copied'); }}><Copy className="size-4" />Copy</button>
              <button type="button" className="btn-secondary" disabled={!item.student.guardian_phone} onClick={() => { window.location.href = smsLink(item.student.guardian_phone, message); }}><Smartphone className="size-4" />SMS</button>
              <button type="button" className="btn-primary" disabled={!item.student.guardian_phone} onClick={() => { window.open(whatsappLink(item.student.guardian_phone, message), '_blank', 'noopener'); }}><MessageCircle className="size-4" />WhatsApp</button>
            </>}>
            <div className="rounded-2xl bg-[#dcf8c6] p-4 text-sm leading-relaxed text-zinc-900 dark:bg-brand-900 dark:text-brand-50" style={{ whiteSpace: 'pre-wrap' }}>{message}</div>
            <p className="mt-3 text-xs text-zinc-500">Sending opens WhatsApp or your phone&apos;s SMS app with the message ready. Nothing is sent automatically and no internet bundle is needed for SMS.</p>
          </Modal>
        );
      })() : null}
    </div>
  );
}

async function getGrading(schoolId) {
  const [weights, scale] = await Promise.all([getSetting(schoolId, 'weights', null), getSetting(schoolId, 'grade_scale', null)]);
  return { weights: weights || DEFAULT_SCORE_WEIGHTS, scale: Array.isArray(scale) && scale.length ? scale : DEFAULT_GRADE_SCALE };
}

function QueueTab({ schoolId }) {
  const logs = useRows('messageLogs');
  const students = useRows('students');
  const [filter, setFilter] = useState('all');
  const [busy, setBusy] = useState(false);
  const byId = useMemo(() => new Map((students || []).map((s) => [s.id, s])), [students]);
  const list = useMemo(() => {
    const sorted = sortedBy(logs || [], 'created_at', -1);
    return sorted.filter((l) => filter === 'all' || l.status === filter);
  }, [logs, filter]);
  const counts = useMemo(() => ({ all: (logs || []).length, queued: (logs || []).filter((l) => l.status === 'queued').length, sent: (logs || []).filter((l) => l.status === 'sent').length }), [logs]);

  async function openAgain(log, channel) {
    const phone = log.phone || byId.get(log.student_id)?.guardian_phone;
    if (!phone) { toast('No phone number', 'error'); return; }
    const link = channel === 'sms' ? smsLink(phone, log.message) : whatsappLink(phone, log.message);
    if (!log.status || log.status === 'queued') { try { await markMessageSent(log.id); } catch { /* ignore */ } }
    if (channel === 'sms') window.location.href = link; else window.open(link, '_blank', 'noopener');
  }

  return (
    <div className="space-y-4">
      <Banner tone="info" title="How the queue works">
        Messages stay here until you open them. Tap WhatsApp or SMS to open the app with the message ready to send — this keeps it free (no gateway fees). Then mark it as sent.
      </Banner>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex gap-1.5">
          {[['all', 'All', counts.all], ['queued', 'Waiting', counts.queued], ['sent', 'Sent', counts.sent]].map(([id, label, count]) => (
            <button key={id} type="button" onClick={() => setFilter(id)} className={cx('rounded-full px-3 py-1.5 text-xs font-semibold transition cursor-pointer', filter === id ? 'bg-brand-700 text-white dark:bg-brand-500 dark:text-brand-950' : 'bg-cream-200 text-zinc-600 dark:bg-zinc-800 dark:text-zinc-300')}>{label} · {count}</button>
          ))}
        </div>
        {counts.sent > 0 ? <button type="button" className="btn-ghost btn-sm" disabled={busy} onClick={async () => { setBusy(true); try { await clearSentMessages((logs || []).filter((l) => l.status === 'sent').map((l) => l.id)); toast('Sent messages cleared'); } finally { setBusy(false); } }}><Trash2 className="size-4" />Clear sent</button> : null}
      </div>
      <Card className="overflow-hidden">
        {list.length === 0 ? <EmptyState icon={History} title="No messages here yet" hint="Add messages from the Send messages tab." /> : (
          <ul className="divide-y divide-cream-300/80 dark:divide-zinc-800">
            {list.map((log) => {
              const s = byId.get(log.student_id);
              return (
                <li key={log.id} className="px-4 py-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="min-w-0">
                      <p className="text-sm font-semibold text-zinc-800 dark:text-zinc-100">{s?.name || 'Student'} <span className="font-normal text-zinc-400">· {log.phone || 'no phone'}</span></p>
                      <p className="text-xs text-zinc-500">{log.channel === 'sms' ? 'SMS' : 'WhatsApp'} · {new Date(log.created_at).toLocaleString('en-GB', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })}</p>
                    </div>
                    <div className="flex flex-wrap items-center gap-1.5">
                      {log.status === 'sent' ? <Chip tone="green" icon={CheckCircle2}>Sent</Chip> : <Chip tone="gold" icon={Clock}>Waiting</Chip>}
                      <button type="button" className="btn-secondary btn-sm" onClick={() => openAgain(log, 'sms')}><Smartphone className="size-3.5" />SMS</button>
                      <button type="button" className="btn-primary btn-sm" onClick={() => openAgain(log, 'whatsapp')}><MessageCircle className="size-3.5" />WhatsApp</button>
                      {log.status !== 'sent' ? <button type="button" className="btn-ghost btn-sm" onClick={async () => { await markMessageSent(log.id); toast('Marked as sent'); }}><CheckCircle2 className="size-3.5" />Mark sent</button> : null}
                    </div>
                  </div>
                  <p className="mt-1.5 line-clamp-2 text-xs text-zinc-500 dark:text-zinc-400">{log.message}</p>
                </li>
              );
            })}
          </ul>
        )}
      </Card>
    </div>
  );
}

function TemplatesTab({ schoolId, templates, tplId, setTplId }) {
  const selected = templates.find((t) => t.id === tplId) || templates[0];
  const [draft, setDraft] = useState({ name: '', body: '', channel: 'whatsapp' });
  const [dirty, setDirty] = useState(false);
  const [busy, setBusy] = useState(false);
  const [toDelete, setToDelete] = useState(null);
  const [creating, setCreating] = useState(false);

  useEffect(() => {
    if (selected && !dirty) setDraft({ name: selected.name || '', body: selected.body || '', channel: selected.channel || 'whatsapp' });
  }, [selected?.id, dirty]);

  if (templates.length === 0) {
    return <Card><EmptyState icon={FileText} title="No templates yet" hint="Add the default templates to get started." action={<button type="button" className="btn-primary" onClick={async () => { const { seedMessageTemplates } = await import('../db/school.js'); await seedMessageTemplates(schoolId); toast('Default templates added'); }}><Sparkles className="size-4" />Add default templates</button>} /></Card>;
  }

  async function save() {
    setBusy(true);
    try { await saveTemplate(schoolId, { id: selected.id, ...draft }); setDirty(false); toast('Template saved'); }
    catch (err) { toast(err.message, 'error'); } finally { setBusy(false); }
  }

  return (
    <div className="grid gap-5 lg:grid-cols-[280px_1fr]">
      <div className="space-y-2">
        {templates.map((t) => (
          <button key={t.id} type="button" onClick={() => { setTplId(t.id); setDirty(false); }}
            className={cx('w-full rounded-xl border px-3.5 py-2.5 text-left transition cursor-pointer', selected?.id === t.id ? 'border-brand-500 bg-brand-50 dark:border-brand-400 dark:bg-brand-500/10' : 'border-cream-300 bg-white hover:bg-cream-50 dark:border-zinc-800 dark:bg-zinc-900 dark:hover:bg-zinc-800/50')}>
            <p className="text-sm font-semibold text-zinc-800 dark:text-zinc-100">{t.name}</p>
            <p className="truncate text-xs text-zinc-500">{t.body}</p>
          </button>
        ))}
        <button type="button" className="btn-secondary w-full" onClick={() => setCreating(true)}><Plus className="size-4" />New template</button>
      </div>
      <Card className="p-5">
        <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
          <h2 className="text-base font-semibold text-zinc-900 dark:text-zinc-100">Edit template</h2>
          <div className="flex gap-1.5">
            {selected?.key?.startsWith('custom_') || selected?.id ? <button type="button" className="btn-ghost btn-sm text-red-600" onClick={() => setToDelete(selected)}><Trash2 className="size-4" />Delete</button> : null}
            <button type="button" className="btn-primary btn-sm" onClick={save} disabled={!dirty || busy}>{busy ? <Spinner /> : null}{dirty ? 'Save template' : 'Saved'}</button>
          </div>
        </div>
        <div className="grid gap-3 sm:grid-cols-2">
          <Field label="Template name"><Input value={draft.name} onChange={(e) => { setDraft((d) => ({ ...d, name: e.target.value })); setDirty(true); }} /></Field>
          <Field label="Preferred channel"><Select value={draft.channel} onChange={(e) => { setDraft((d) => ({ ...d, channel: e.target.value })); setDirty(true); }}><option value="whatsapp">WhatsApp</option><option value="sms">SMS</option></Select></Field>
        </div>
        <Field label="Message" className="mt-3" hint="Use {{variable}} placeholders; they are replaced for each student.">
          <Textarea rows={5} value={draft.body} onChange={(e) => { setDraft((d) => ({ ...d, body: e.target.value })); setDirty(true); }} />
        </Field>
        <div className="mt-3">
          <p className="mb-1.5 text-xs font-semibold uppercase tracking-wide text-zinc-500">Insert a variable</p>
          <div className="flex flex-wrap gap-1.5">
            {TEMPLATE_VARIABLES.map((v) => (
              <button key={v} type="button" className="rounded-full bg-cream-200 px-2.5 py-1 font-mono text-xs text-zinc-700 hover:bg-brand-100 cursor-pointer dark:bg-zinc-800 dark:text-zinc-300 dark:hover:bg-brand-500/20" onClick={() => { setDraft((d) => ({ ...d, body: `${d.body}{{${v}}}` })); setDirty(true); }}>{`{{${v}}}`}</button>
            ))}
          </div>
        </div>
        <div className="mt-4 rounded-2xl bg-cream-100 p-4 dark:bg-zinc-800/60">
          <p className="mb-1 text-xs font-semibold uppercase tracking-wide text-zinc-500">Example</p>
          <p className="whitespace-pre-wrap text-sm text-zinc-700 dark:text-zinc-200">{renderTemplate(draft.body, {
            student: 'Kofi Mensah', first_name: 'Kofi', class: 'JHS 1', guardian: 'Mr. Mensah', school: 'St. Mary\u2019s Basic School',
            term: 'Term 1', year: '2025/2026', balance: formatMoney(14500), due: formatMoney(49500), paid: formatMoney(35000),
            average: '70%', position: ordinal(3), date: new Date().toLocaleDateString('en-GB'), teacher: 'Mrs. A. Darko', headteacher: 'Mr. K. Osei',
          })}</p>
        </div>
      </Card>

      <Modal open={creating} onClose={() => setCreating(false)} title="New template" size="sm"
        footer={<>
          <button type="button" className="btn-secondary" onClick={() => setCreating(false)}>Cancel</button>
          <button type="button" className="btn-primary" onClick={async () => {
            if (!newTplName.trim() || !newTplBody.trim()) { toast('Enter a name and message', 'error'); return; }
            const rec = await saveTemplate(schoolId, { name: newTplName.trim(), body: newTplBody.trim(), channel: 'whatsapp' });
            setTplId(rec.id); setCreating(false); setNewTplName(''); setNewTplBody(''); setDirty(false); toast('Template created');
          }}>Create template</button>
        </>}>
        <NewTemplateFields name={newTplName} setName={setNewTplName} body={newTplBody} setBody={setNewTplBody} />
      </Modal>
      <ConfirmDialog open={Boolean(toDelete)} onClose={() => setToDelete(null)} title="Delete template?" tone="danger" confirmLabel="Delete"
        message={toDelete ? `"${toDelete.name}" will be removed. Messages already queued keep their text.` : ''}
        onConfirm={async () => { await deleteTemplate(toDelete.id); setToDelete(null); setTplId(''); setDirty(false); toast('Template deleted'); }} />
    </div>
  );
}

function NewTemplateFields({ name, setName, body, setBody }) {
  const [n, setN] = useState(name || '');
  const [b, setB] = useState(body || '');
  useEffect(() => { setName(n); }, [n]);
  useEffect(() => { setBody(b); }, [b]);
  return (
    <div className="space-y-3">
      <Field label="Name" required><Input value={n} onChange={(e) => setN(e.target.value)} placeholder="e.g. PTA meeting reminder" /></Field>
      <Field label="Message" required><Textarea rows={4} value={b} onChange={(e) => setB(e.target.value)} placeholder="Dear {{guardian}}, …" /></Field>
    </div>
  );
}
