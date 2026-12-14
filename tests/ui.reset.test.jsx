// @vitest-environment jsdom
// "Reset this device": the Sync & Backup page can erase everything stored on this device
// (records, queued changes, the conflict log, saved logins) so old data is never synced to
// the database. It is offered both as a danger card and from the "sign in again to resume
// syncing" card, always behind a confirmation, and it never touches the server.
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import 'fake-indexeddb/auto';
import { render, cleanup, waitFor, fireEvent } from '@testing-library/react';
import React from 'react';

let App; let db; let demo; let repo;
const calls = [];

beforeAll(async () => {
  // jsdom logs "Not implemented: navigation" for window.location.reload() after a reset.
  const orig = console.error;
  console.error = (...args) => { if (!String(args[0]).includes('Not implemented: navigation')) orig(...args); };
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
  repo = await import('../src/db/repo.js');
  ({ default: App } = await import('../src/App.jsx'));
});

afterAll(() => { cleanup(); });

function confirmEraseButton() {
  return Array.from(document.querySelectorAll('button')).find((b) => /erase everything on this device/i.test(b.textContent));
}

describe('reset this device', () => {
  it('the danger card asks for confirmation, then erases all local data without syncing', async () => {
    // A device with old data: the demo school plus a queued change and a conflict entry.
    const { school, user } = await demo.createDemoSchool();
    await db.outbox.add({ table: 'students', record_id: 'old-row', op: 'put', created_at: new Date().toISOString() });
    await db.conflicts.add({ table: 'students', record_id: 'old-row', winner: 'remote', local: null, remote: null, resolved_at: new Date().toISOString(), note: 'old' });
    await repo.setMeta('session', { token: null, user: { id: user.id, username: user.username, role: user.role }, school, username: user.username, demo: true });
    await repo.setMeta('active_user_id', user.id);
    await repo.setMeta('sync_cursor', 42);

    const { MemoryRouter } = await import('react-router-dom');
    const r = render(<MemoryRouter initialEntries={['/sync']}><App /></MemoryRouter>);
    await waitFor(() => expect(document.body.textContent).toMatch(/Reset this device/), { timeout: 8000 });
    expect(document.body.textContent).toMatch(/instead of syncing/);
    await waitFor(() => expect(document.body.textContent).toMatch(/1 change waiting to be sent/), { timeout: 8000 });

    // Opening the dialog explains what happens and does not erase anything yet.
    const cardBtn = Array.from(document.querySelectorAll('button')).find((b) => b.textContent.trim() === 'Reset this device');
    fireEvent.click(cardBtn);
    await waitFor(() => expect(confirmEraseButton()).toBeTruthy());
    expect(document.body.textContent).toMatch(/permanently deletes all data stored on this device/);
    expect(await db.students.count()).toBeGreaterThan(5);

    // Confirming wipes every table, the outbox, the conflict log and the saved session.
    fireEvent.click(confirmEraseButton());
    await waitFor(async () => expect(await db.students.count()).toBe(0), { timeout: 8000 });
    for (const table of db.tables) {
      expect(await table.count(), `${table.name} should be empty`).toBe(0);
    }
    expect(await repo.getMeta('session', null)).toBe(null);
    expect(await repo.getMeta('sync_cursor', 0)).toBe(0);
    // Nothing was sent to the server, and the page is back to its normal state.
    expect(calls.some((c) => c.url.endsWith('/api/sync'))).toBe(false);
    expect(document.body.textContent).not.toMatch(/permanently deletes all data/);
    r.unmount();
    cleanup();
  }, 30000);

  it('the expired-login card offers “Reset this device instead” and it wipes the device too', async () => {
    // Same device, but with a real (expired) login: the sync page asks for the password.
    const { school, user } = await demo.createDemoSchool();
    await db.outbox.add({ table: 'scoreEntries', record_id: 'old-score', op: 'put', created_at: new Date().toISOString() });
    await repo.setMeta('session', {
      token: null, expired: true,
      user: { id: user.id, username: user.username, role: user.role, school_id: user.school_id },
      school, username: user.username,
    });
    await repo.setMeta('active_user_id', user.id);

    const { MemoryRouter } = await import('react-router-dom');
    const r = render(<MemoryRouter initialEntries={['/sync']}><App /></MemoryRouter>);
    await waitFor(() => expect(document.body.textContent).toMatch(/Sign in again to resume syncing/), { timeout: 8000 });
    expect(document.body.textContent).toMatch(/Reset this device instead/);

    const linkBtn = Array.from(document.querySelectorAll('button')).find((b) => /reset this device instead/i.test(b.textContent));
    fireEvent.click(linkBtn);
    await waitFor(() => expect(confirmEraseButton()).toBeTruthy());
    fireEvent.click(confirmEraseButton());
    await waitFor(async () => expect(await db.students.count()).toBe(0), { timeout: 8000 });
    expect(await db.outbox.count()).toBe(0);
    expect(await repo.getMeta('session', null)).toBe(null);
    r.unmount();
    cleanup();
  }, 30000);
});
