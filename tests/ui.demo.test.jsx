// @vitest-environment jsdom
// Demo school UI flow: from the login screen, "Try a demo school" loads a full sample school
// on the device, shows the demo banner and chip, and lets the user browse the pages. Leaving
// the demo returns to the login screen. The demo is local-only: no sync request is made.
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import 'fake-indexeddb/auto';
import { render, cleanup, waitFor, fireEvent } from '@testing-library/react';
import React from 'react';

let App; let db; let demo;
const calls = [];

beforeAll(async () => {
  globalThis.fetch = async (url, init = {}) => {
    const u = String(url);
    calls.push({ url: u, method: init.method || 'GET' });
    if (u.endsWith('/api/health')) return new Response(JSON.stringify({ ok: true }), { status: 200, headers: { 'Content-Type': 'application/json' } });
    return new Response(JSON.stringify({ error: 'stub' }), { status: 503, headers: { 'Content-Type': 'application/json' } });
  };
  Object.defineProperty(window, 'matchMedia', { writable: true, value: (q) => ({ matches: false, media: q, addEventListener() {}, removeEventListener() {}, addListener() {}, removeListener() {} }) });
  window.HTMLElement.prototype.scrollIntoView = () => {};
  Element.prototype.scrollIntoView = () => {};
  ({ db } = await import('../src/db/db.js'));
  await db.open();
  for (const t of db.tables) await t.clear();
  demo = await import('../src/db/demo.js');
  ({ default: App } = await import('../src/App.jsx'));
});

afterAll(() => { cleanup(); });

describe('demo school from the login screen', () => {
  it('loads the demo school, shows the demo banner and never calls sync', async () => {
    const { MemoryRouter } = await import('react-router-dom');
    const r = render(<MemoryRouter initialEntries={['/login']}><App /></MemoryRouter>);
    await waitFor(() => expect(document.body.textContent).toMatch(/Try a demo school/), { timeout: 8000 });
    const btn = Array.from(document.querySelectorAll('button')).find((b) => /try a demo school/i.test(b.textContent));
    fireEvent.click(btn);

    // Signed in as the demo admin: the dashboard greets the admin and shows the demo banner.
    await waitFor(() => expect(document.body.textContent).toMatch(/Demo Basic School/), { timeout: 10000 });
    await waitFor(() => expect(document.body.textContent).toMatch(/exploring the demo school/i), { timeout: 8000 });
    expect(document.body.textContent).toMatch(/Demo · local only/);
    expect(document.body.textContent).toMatch(/Adwoa Mensah/);

    // The sample data is in IndexedDB.
    const schools = await db.schools.toArray();
    expect(schools.some((s) => s.name === 'Demo Basic School')).toBe(true);
    expect((await db.students.toArray()).length).toBe(12);

    // No sync request went out, and nothing is queued in the outbox.
    expect(calls.some((c) => c.url.endsWith('/api/sync'))).toBe(false);
    expect(await db.outbox.count()).toBe(0);
    r.unmount();
  }, 30000);

  it('the demo admin can sign in with the demo password and the guide page opens', async () => {
    const { MemoryRouter } = await import('react-router-dom');
    const { default: Guide } = await import('../src/pages/Guide.jsx');
    // Leave demo via logout first: App shows the login screen again when no session is stored.
    const repo = await import('../src/db/repo.js');
    await repo.setMeta('session', null);
    cleanup();
    const r = render(<MemoryRouter initialEntries={['/login']}><App /></MemoryRouter>);
    await waitFor(() => expect(document.body.textContent).toMatch(/Register/), { timeout: 8000 });
    // Sign in as the demo admin.
    const inputs = Array.from(document.querySelectorAll('input'));
    fireEvent.change(inputs[0], { target: { value: 'demo_admin' } });
    fireEvent.change(inputs[1], { target: { value: 'demo123' } });
    const submit = Array.from(document.querySelectorAll('button[type="submit"]')).find((b) => /sign in/i.test(b.textContent));
    fireEvent.click(submit);
    await waitFor(() => expect(document.body.textContent).toMatch(/Demo Basic School/), { timeout: 10000 });
    expect(document.body.textContent).toMatch(/exploring the demo school/i);
    r.unmount();

    cleanup();
    const g = render(<MemoryRouter initialEntries={['/guide']}><Guide /></MemoryRouter>);
    await waitFor(() => expect(document.body.textContent).toMatch(/Onboarding guide/), { timeout: 5000 });
    expect(document.body.textContent).toMatch(/Print report cards/);
    expect(document.body.textContent).toMatch(/Sync and back up/);
    g.unmount();
  }, 30000);

  it('leaving the demo removes its data and returns to the login screen', async () => {
    const repo = await import('../src/db/repo.js');
    const session = await repo.getMeta('session', null);
    expect(session?.demo).toBe(true);
    await repo.setMeta('subscription', null);
    await repo.setMeta('session', null);
    await repo.setMeta('active_user_id', null);
    const removed = await demo.removeDemoSchool();
    expect(removed).toBeGreaterThan(50);
    expect(await db.students.count()).toBe(0);

    cleanup();
    const { MemoryRouter } = await import('react-router-dom');
    const r = render(<MemoryRouter initialEntries={['/login']}><App /></MemoryRouter>);
    await waitFor(() => expect(document.body.textContent).toMatch(/Try a demo school/), { timeout: 8000 });
    expect(document.body.textContent).not.toMatch(/exploring the demo school/i);
    r.unmount();
  }, 30000);
});
