// @vitest-environment jsdom
// UI smoke test: renders every page of the real app as a signed-in school admin (and as a
// class teacher) with live IndexedDB data, in jsdom. Catches blank-screen crashes and
// broken imports on real devices — no browser needed.
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import 'fake-indexeddb/auto';
import { render, cleanup, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import React from 'react';

let db; let ops; let school; let App;
const consoleErrors = [];

beforeAll(async () => {
  // Fetch stub: the app pings /api/health and other endpoints. Pretend we are online with
  // a healthy API but return clean "empty" responses so no network is needed.
  globalThis.fetch = async (url) => {
    const u = String(url);
    if (u.endsWith('/api/health')) return new Response(JSON.stringify({ ok: true }), { status: 200, headers: { 'Content-Type': 'application/json' } });
    return new Response(JSON.stringify({ error: 'offline-test' }), { status: 503, headers: { 'Content-Type': 'application/json' } });
  };
  Object.defineProperty(window, 'matchMedia', { writable: true, value: (q) => ({ matches: false, media: q, addEventListener() {}, removeEventListener() {}, addListener() {}, removeListener() {} }) });
  window.HTMLElement.prototype.scrollIntoView = () => {};
  Element.prototype.scrollIntoView = () => {};
  const origError = console.error;
  console.error = (...args) => { consoleErrors.push(args.map(String).join(' ')); if (process.env.DEBUG_UI) origError(...args); };

  ({ db } = await import('../src/db/db.js'));
  await db.open();
  ops = await import('../src/db/ops.js');
  school = await import('../src/db/school.js');
  const repo = await import('../src/db/repo.js');
  const { hashPassword } = await import('../shared/password.js');
  const appMod = await import('../src/App.jsx');
  App = appMod.default;

  const schoolId = 'school-ui-1';
  const ts = new Date().toISOString();
  const base = { created_at: ts, updated_at: ts, deleted_at: null, device_id: 'dev-ui' };
  const admin = { ...base, id: 'user-admin', school_id: schoolId, name: 'Grace Owusu', username: 'grace', role: 'school_admin', active: true, phone: '0244000000' };
  const pw = await hashPassword('secret123');
  Object.assign(admin, { password_hash: pw.hash, password_salt: pw.salt, password_iterations: pw.iterations });
  await db.schools.put({ ...base, id: schoolId, school_id: schoolId, name: 'Bright Future Basic', motto: 'Learn and Grow', phone: '0244000000', email: '', address: 'Accra', logo: null, headteacher_name: 'Grace Owusu' });
  await db.users.put(admin);

  const { year, terms } = await school.createYear(schoolId, { name: '2025/2026', makeCurrent: true });
  const cls = await school.createClass(schoolId, { yearId: year.id, level: 'b1', name: 'Basic 1', order: 3 });
  const eng = await school.createSubject(schoolId, { name: 'English Language', shortName: 'ENG' });
  const math = await school.createSubject(schoolId, { name: 'Mathematics', shortName: 'MATH' });
  await school.offerSubjects(schoolId, cls.id, [eng.id, math.id]);
  await school.saveWeights(schoolId, { class: 50, exam: 50 });
  await school.seedMessageTemplates(schoolId);
  const s1 = await ops.addStudent(schoolId, { name: 'Kofi Mensah', gender: 'male', guardian_phone: '0244111111' }, cls.id, year.id);
  const s2 = await ops.addStudent(schoolId, { name: 'Ama Serwaa', gender: 'female', guardian_phone: '0244222222' }, cls.id, year.id);
  await ops.saveScore(schoolId, { term_id: terms[0].id, class_id: cls.id, subject_id: eng.id, student_id: s1.id, class_score: 42, exam_score: 38 });
  await ops.saveScore(schoolId, { term_id: terms[0].id, class_id: cls.id, subject_id: eng.id, student_id: s2.id, class_score: 35, exam_score: 31 });
  await ops.saveScore(schoolId, { term_id: terms[0].id, class_id: cls.id, subject_id: math.id, student_id: s1.id, class_score: 48, exam_score: 46 });
  await ops.markClassAttendance(schoolId, { term_id: terms[0].id, class_id: cls.id, studentIds: [s1.id, s2.id], date: '2026-03-02', status: 'present' });
  await ops.saveFeeStructure(schoolId, { year_id: year.id, term_id: terms[0].id, class_id: cls.id, name: 'Term 1 fees', items: [{ name: 'Tuition', amount: 30000 }] });
  await ops.recordPayment(schoolId, { student_id: s1.id, year_id: year.id, term_id: terms[0].id, amount: 20000, method: 'momo_mtn' });
  await school.lockTerm(terms[1].id, admin); // Term 2 locked (to exercise locked UI)
  await db.settings.put({ ...base, id: `${schoolId}:setup_complete`, school_id: schoolId, key: 'setup_complete', value: true });
  await repo.setMeta('device_id', 'dev-ui');
  await repo.setMeta('active_user_id', admin.id);
  await repo.setMeta('subscription', { status: 'trial', paid_until: Date.now() + 10 * 86400000, last_checked_at: Date.now(), trial: true });
  await repo.setMeta('session', { token: 'test-token', expires_at: new Date(Date.now() + 86400000).toISOString(), user: admin, school: await db.schools.get(schoolId) });
});

afterAll(() => {
  cleanup();
});

describe('expired login on a device', () => {
  it('shows the "sign in again" prompt on Sync & Backup when the stored token is gone', async () => {
    const repo = await import('../src/db/repo.js');
    const { MemoryRouter: MR } = await import('react-router-dom');
    const before = await repo.getMeta('session', null);
    await repo.setMeta('session', { ...before, token: null, expired: true, username: 'grace' });
    cleanup();
    let r;
    try {
      r = render(<MR initialEntries={['/sync']}><App /></MR>);
      await waitFor(() => {
        const text = document.body.textContent || '';
        if (!text.includes('Sign in again to resume syncing')) throw new Error('prompt not shown yet');
      }, { timeout: 8000 });
      const text = document.body.textContent;
      expect(text).toMatch(/login expired/i);
      expect(text).toMatch(/nothing is lost/i);
      // The badge tells the user sync needs attention instead of claiming "Synced".
      expect(text).toMatch(/Sync needs attention/);
    } finally {
      r?.unmount();
      await repo.setMeta('session', before);
    }
  }, 20000);
});

describe('pages render without crashing', () => {
  it('renders each page for a school admin', async () => {
    // Load the pages eagerly (away from Suspense timing) and render them with a real
    // AppProvider so the whole app shell is exercised.
    // Render the real App component inside a router — App assumes a Router above it.
    const { MemoryRouter: MR } = await import('react-router-dom');
    const paths = ['/', '/students', '/results', '/reports', '/attendance', '/fees', '/messages', '/timetable', '/analytics', '/sync', '/settings', '/guide', '/more', '/setup'];
    for (const p of paths) {
      cleanup();
      consoleErrors.length = 0;
      const r = render(<MR initialEntries={[p]}><App /></MR>);
      // Wait for the signed-in shell (a heading or nav) to appear.
      await waitFor(() => {
        const text = document.body.textContent || '';
        if (text.includes('Loading…') || text.trim().length < 2) throw new Error('still loading');
      }, { timeout: 8000 });
      await new Promise((res) => setTimeout(res, 350));
      const text = document.body.textContent || '';
      expect(text.length, `page ${p} rendered empty`).toBeGreaterThan(20);
      expect(text).not.toMatch(/Something went wrong|Unexpected Application Error/i);
      if (process.env.DEBUG_UI) console.log(`[${p}]`, consoleErrors.join(' || ').slice(0, 600));
      const fatal = consoleErrors.filter((e) => /is not a function|Cannot read|undefined is not|Minified React error|does not provide an export|Each child in a list|Rendered more hooks|Rendered fewer hooks|Maximum update depth/i.test(e));
      expect(fatal, `page ${p} console errors:\n${fatal.join('\n')}`).toEqual([]);
      r.unmount();
    }
  }, 60000);
});
