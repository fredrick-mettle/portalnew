// @vitest-environment jsdom
// Offline UI flow: with no network, a new school can still register on the phone and is
// created locally; the app then shows the setup screen. When the network returns, the school
// is adopted onto the server through /api/auth/adopt-school and sync starts.
import { describe, it, expect, beforeAll } from 'vitest';
import 'fake-indexeddb/auto';
import { render, cleanup, waitFor, fireEvent } from '@testing-library/react';
import React from 'react';

let App;
let db;
let fetchMode = 'offline';
const calls = [];
// jsdom logs "Not implemented: navigation" when window.location.href is assigned; that is
// the registration's redirect to /setup, harmless here.
beforeAll(() => {
  const orig = console.error;
  console.error = (...args) => { if (!String(args[0]).includes('Not implemented: navigation')) orig(...args); };
});

function jsonResponse(body, status = 200) {
  return new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });
}

beforeAll(async () => {
  globalThis.fetch = async (url, init = {}) => {
    const u = String(url);
    calls.push({ url: u, method: init.method || 'GET', body: init.body ? JSON.parse(init.body) : null });
    if (fetchMode === 'offline') throw new TypeError('Failed to fetch');
    if (u.endsWith('/api/health')) return jsonResponse({ ok: true });
    if (u.endsWith('/api/auth/adopt-school')) {
      const body = JSON.parse(init.body);
      return jsonResponse({
        user: body.user, token: 'adopted-token', expires_at: new Date(Date.now() + 86400000).toISOString(),
        school: body.school, subscription: { status: 'trial', paid_until: Date.now() + 14 * 86400000 },
      });
    }
    if (u.endsWith('/api/sync')) {
      return jsonResponse({ server_time: new Date().toISOString(), cursor: 0, head: 0, has_more: false, applied_count: 0, applied: [], rejected: [], conflicts: [], tables: {}, subscription: { status: 'trial', paid_until: Date.now() + 14 * 86400000 } });
    }
    return jsonResponse({ error: 'not stubbed' }, 404);
  };
  Object.defineProperty(window, 'matchMedia', { writable: true, value: (q) => ({ matches: false, media: q, addEventListener() {}, removeEventListener() {}, addListener() {}, removeListener() {} }) });
  Object.defineProperty(navigator, 'onLine', { configurable: true, get: () => fetchMode !== 'offline' });

  ({ db } = await import('../src/db/db.js'));
  await db.open();
  for (const t of db.tables) await t.clear();
  ({ default: App } = await import('../src/App.jsx'));
});

describe('offline registration → adopt when back online', () => {
  it('registers a school with no internet and opens setup', async () => {
    const { MemoryRouter } = await import('react-router-dom');
    const r = render(<MemoryRouter initialEntries={['/login']}><App /></MemoryRouter>);
    // Login page appears (offline banner + Register tab).
    await waitFor(() => expect(document.body.textContent).toMatch(/Register/), { timeout: 8000 });
    expect(document.body.textContent).toMatch(/offline/i);
    const registerTab = Array.from(document.querySelectorAll('button[type="button"]')).find((b) => /register/i.test(b.textContent));
    fireEvent.click(registerTab);
    await waitFor(() => expect(document.body.textContent).toMatch(/School name/), { timeout: 5000 });
    // Register form order: school name, admin name, phone, username, password.
    const inputs = Array.from(document.querySelectorAll('input'));
    fireEvent.change(inputs[0], { target: { value: 'Sunrise Academy' } });
    fireEvent.change(inputs[1], { target: { value: 'Kojo Antwi' } });
    fireEvent.change(inputs[3], { target: { value: 'kojo' } });
    fireEvent.change(inputs[4], { target: { value: 'secret123' } });
    const submit = Array.from(document.querySelectorAll('button[type="submit"]')).find((b) => /register your school/i.test(b.textContent));
    fireEvent.click(submit);
    // School + admin saved locally in IndexedDB.
    await waitFor(async () => {
      const schools = await db.schools.toArray();
      expect(schools.some((s) => s.name === 'Sunrise Academy')).toBe(true);
    }, { timeout: 8000 });
    const users = await db.users.toArray();
    const admin = users.find((u) => u.username === 'kojo');
    expect(admin).toBeTruthy();
    expect(admin.role).toBe('school_admin');
    expect(admin.password_hash).toMatch(/^[0-9a-f]{64}$/);
    const school = (await db.schools.toArray())[0];
    expect(admin.school_id).toBe(school.id);
    const outbox = await db.outbox.toArray();
    expect(outbox.some((o) => o.table === 'schools')).toBe(true);
    expect(outbox.some((o) => o.table === 'users')).toBe(true);
    // The session is stored locally with no server token, flagged as created offline.
    const sessionRow = await db.meta.get('session');
    expect(sessionRow.value.user.username).toBe('kojo');
    expect(sessionRow.value.token).toBeNull();
    expect(sessionRow.value.offlineCreated).toBe(true);
    r.unmount();
    cleanup();
  }, 30000);

  it('adopts the school onto the server when the network returns', async () => {
    fetchMode = 'online';
    const ctxMod = await import('../src/ui/context.js');
    // Render the app again: the stored session has no token + offlineCreated, so the
    // auto-sync loop must call adopt-school and store the token.
    const { MemoryRouter } = await import('react-router-dom');
    const r = render(<MemoryRouter initialEntries={['/']}><App /></MemoryRouter>);
    await waitFor(async () => {
      const meta = await db.meta.get('session');
      expect(meta?.value?.token).toBe('adopted-token');
    }, { timeout: 15000 });
    const adopt = calls.find((c) => c.url.endsWith('/api/auth/adopt-school'));
    expect(adopt).toBeTruthy();
    expect(adopt.body.school.name).toBe('Sunrise Academy');
    expect(adopt.body.user.username).toBe('kojo');
    // Old offline ids are kept so local records keep matching.
    const school = (await db.schools.toArray())[0];
    expect(adopt.body.school.id).toBe(school.id);
    const meta = await db.meta.get('session');
    expect(meta.value.offlineCreated).toBe(false);
    expect(ctxMod).toBeTruthy();
    r.unmount();
    cleanup();
  }, 30000);
});
