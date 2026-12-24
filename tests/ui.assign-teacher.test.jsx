// @vitest-environment jsdom
// Reproduces "I can't assign a teacher to a subject": a school admin opens
// Settings -> Years, terms & classes -> "Subjects & teachers" on a class and picks a
// teacher for an offered subject. The assignment must save locally and show as selected.
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import 'fake-indexeddb/auto';
import { render, cleanup, waitFor, fireEvent } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import React from 'react';

let db; let school; let ops; let repo; let App;
const SCHOOL_ID = 'school-asg-1';
let teacher; let cls; let eng;

beforeAll(async () => {
  globalThis.fetch = async (url) => {
    const u = String(url);
    if (u.endsWith('/api/health')) return new Response(JSON.stringify({ ok: true }), { status: 200, headers: { 'Content-Type': 'application/json' } });
    return new Response(JSON.stringify({ error: 'offline-test' }), { status: 503, headers: { 'Content-Type': 'application/json' } });
  };
  Object.defineProperty(window, 'matchMedia', { writable: true, value: (q) => ({ matches: false, media: q, addEventListener() {}, removeEventListener() {}, addListener() {}, removeListener() {} }) });
  window.HTMLElement.prototype.scrollIntoView = () => {};
  Element.prototype.scrollIntoView = () => {};

  ({ db } = await import('../src/db/db.js'));
  await db.open();
  for (const t of db.tables) await t.clear();
  ops = await import('../src/db/ops.js');
  school = await import('../src/db/school.js');
  repo = await import('../src/db/repo.js');
  const { hashPassword } = await import('../shared/password.js');
  ({ default: App } = await import('../src/App.jsx'));

  const ts = new Date().toISOString();
  const base = { created_at: ts, updated_at: ts, deleted_at: null, device_id: 'dev-asg' };
  const pw = await hashPassword('secret123');
  const admin = { ...base, id: 'user-admin', school_id: SCHOOL_ID, name: 'Grace Owusu', username: 'grace', role: 'school_admin', active: true, phone: '0244000000', password_hash: pw.hash, password_salt: pw.salt, password_iterations: pw.iterations };
  await db.schools.put({ ...base, id: SCHOOL_ID, school_id: SCHOOL_ID, name: 'Assign Test School', motto: '', phone: '', email: '', address: '', logo: null, headteacher_name: 'Grace Owusu' });
  await db.users.put(admin);
  teacher = await school.createStaff(SCHOOL_ID, { name: 'Mr. Mensah', username: 'mmensah', password: 'secret123', role: 'subject_teacher' });

  const { year } = await school.createYear(SCHOOL_ID, { name: '2025/2026', makeCurrent: true });
  cls = await school.createClass(SCHOOL_ID, { yearId: year.id, level: 'b1', name: 'Basic 1', order: 3 });
  eng = await school.createSubject(SCHOOL_ID, { name: 'English Language', shortName: 'ENG' });
  await school.offerSubjects(SCHOOL_ID, cls.id, [eng.id]);
  await db.settings.put({ ...base, id: `${SCHOOL_ID}:setup_complete`, school_id: SCHOOL_ID, key: 'setup_complete', value: true });
  await repo.setMeta('device_id', 'dev-asg');
  await repo.setMeta('active_user_id', admin.id);
  await repo.setMeta('subscription', { status: 'trial', paid_until: Date.now() + 10 * 86400000, last_checked_at: Date.now(), trial: true });
  await repo.setMeta('session', { token: 'test-token', expires_at: new Date(Date.now() + 86400000).toISOString(), user: admin, school: await db.schools.get(SCHOOL_ID) });
});

afterAll(() => cleanup());

describe('assigning a subject teacher from Settings', () => {
  it('lists the teacher and saves the assignment', async () => {
    const r = render(<MemoryRouter initialEntries={['/settings']}><App /></MemoryRouter>);
    // Open the "Years, terms & classes" tab like a real user.
    await waitFor(() => expect(document.body.textContent).toMatch(/Years, terms & classes/), { timeout: 8000 });
    const tabBtn = Array.from(document.querySelectorAll('button')).find((b) => /years, terms & classes/i.test(b.textContent));
    fireEvent.click(tabBtn);
    // The class card appears with a "Subjects & teachers" button.
    await waitFor(() => expect(document.body.textContent).toMatch(/Subjects & teachers/), { timeout: 8000 });
    const openBtn = Array.from(document.querySelectorAll('button')).find((b) => /subjects & teachers/i.test(b.textContent));
    fireEvent.click(openBtn);
    // The modal lists the subject and a teacher select that includes Mr. Mensah.
    await waitFor(() => expect(document.body.textContent).toMatch(/English Language/), { timeout: 5000 });
    const dialog = document.querySelector('[role="dialog"]');
    expect(dialog).toBeTruthy();
    const selects = Array.from(dialog.querySelectorAll('select'));
    const teacherSelect = selects.find((s) => Array.from(s.options).some((o) => /Mr\. Mensah/.test(o.textContent)));
    expect(teacherSelect).toBeTruthy();
    expect(teacherSelect.disabled).toBe(false);
    fireEvent.change(teacherSelect, { target: { value: teacher.id } });
    // Saved in IndexedDB + queued for sync, and the select shows the teacher.
    await waitFor(async () => {
      const rows = (await db.teachingAssignments.toArray()).filter((a) => !a.deleted_at);
      expect(rows.some((a) => a.class_id === cls.id && a.subject_id === eng.id && a.teacher_id === teacher.id && a.kind === 'subject')).toBe(true);
    }, { timeout: 5000 });
    const outbox = await db.outbox.toArray();
    expect(outbox.some((o) => o.table === 'teachingAssignments')).toBe(true);
    await waitFor(() => expect(teacherSelect.value).toBe(teacher.id), { timeout: 5000 });
    r.unmount();
  }, 20000);

  it('assigns a subject to a teacher from the Staff tab (teacher-side view)', async () => {
    // Reset: remove the assignment made by the first test so we start clean.
    for (const a of (await db.teachingAssignments.toArray())) await db.teachingAssignments.delete(a.id);
    const r = render(<MemoryRouter initialEntries={['/settings']}><App /></MemoryRouter>);
    await waitFor(() => expect(document.body.textContent).toMatch(/Years, terms & classes/), { timeout: 8000 });
    const staffTab = Array.from(document.querySelectorAll('button')).find((b) => /^staff$/i.test(b.textContent.trim()));
    fireEvent.click(staffTab);
    // Mr. Mensah's row shows "No classes or subjects assigned yet" and a "Classes & subjects" button.
    await waitFor(() => expect(document.body.textContent).toMatch(/No classes or subjects assigned yet/), { timeout: 8000 });
    const assignBtn = Array.from(document.querySelectorAll('button')).find((b) => /classes & subjects/i.test(b.textContent));
    fireEvent.click(assignBtn);
    // The modal lists every class with subject pills; tick English Language in Basic 1.
    await waitFor(() => expect(document.body.textContent).toMatch(/Mr\. Mensah — classes & subjects/), { timeout: 5000 });
    const dialog = document.querySelector('[role="dialog"]');
    const engLabel = Array.from(dialog.querySelectorAll('label')).find((l) => /English Language/.test(l.textContent));
    expect(engLabel).toBeTruthy();
    fireEvent.click(engLabel.querySelector('input'));
    await waitFor(async () => {
      const rows = (await db.teachingAssignments.toArray()).filter((a) => !a.deleted_at);
      expect(rows.some((a) => a.class_id === cls.id && a.subject_id === eng.id && a.teacher_id === teacher.id && a.kind === 'subject')).toBe(true);
    }, { timeout: 5000 });
    // And the row now shows what he teaches.
    const doneBtn = Array.from(dialog.querySelectorAll('button')).find((b) => /done/i.test(b.textContent));
    fireEvent.click(doneBtn);
    await waitFor(() => expect(document.body.textContent).toMatch(/Teaches Basic 1: ENG/), { timeout: 5000 });
    r.unmount();
  }, 20000);
});
