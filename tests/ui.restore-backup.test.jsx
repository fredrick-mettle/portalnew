// @vitest-environment jsdom
// Self-restore from server backups: a school admin opens Sync & Backup -> Backup & restore,
// taps "Restore…" on the server snapshot, and the restore only fires after typing RESTORE.
// The POST must carry { confirm: 'RESTORE' }; headteachers see no restore button.
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import 'fake-indexeddb/auto';
import { render, cleanup, waitFor, fireEvent } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import React from 'react';

let db; let school; let repo; let App;
const SCHOOL_ID = 'school-rst-1';
const SNAP_AT = '2026-12-21T02:00:00.000Z';
const calls = [];

function json(body, status = 200) { return new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } }); }

beforeAll(async () => {
  globalThis.fetch = async (url, opts = {}) => {
    const u = String(url);
    if (u.endsWith('/api/health')) return json({ ok: true });
    if (u.includes('/api/backups/') && u.endsWith('/restore')) {
      calls.push({ url: u, body: opts.body ? JSON.parse(opts.body) : null });
      return json({ ok: true, school_id: SCHOOL_ID, restored: 5, tables: { students: 5 }, pre_restore_backup_id: 'pre-1', restored_at: new Date().toISOString(), backups: [] });
    }
    if (u.endsWith('/api/backups')) {
      return json({ backups: [{ id: 'bk-1', school_id: SCHOOL_ID, created_at: SNAP_AT, record_count: 5, size: 2048 }], keep: 8 });
    }
    return json({ error: 'offline-test' }, 503);
  };
  Object.defineProperty(window, 'matchMedia', { writable: true, value: (q) => ({ matches: false, media: q, addEventListener() {}, removeEventListener() {}, addListener() {}, removeListener() {} }) });
  window.HTMLElement.prototype.scrollIntoView = () => {};
  Element.prototype.scrollIntoView = () => {};
  try { window.location.reload = () => {}; } catch { /* jsdom may refuse; harmless */ }

  ({ db } = await import('../src/db/db.js'));
  await db.open();
  for (const t of db.tables) await t.clear();
  school = await import('../src/db/school.js');
  repo = await import('../src/db/repo.js');
  const { hashPassword } = await import('../shared/password.js');
  ({ default: App } = await import('../src/App.jsx'));

  const ts = new Date().toISOString();
  const base = { created_at: ts, updated_at: ts, deleted_at: null, device_id: 'dev-rst' };
  const pw = await hashPassword('secret123');
  const admin = { ...base, id: 'user-admin', school_id: SCHOOL_ID, name: 'Grace Owusu', username: 'grace', role: 'school_admin', active: true, phone: '0244000000', password_hash: pw.hash, password_salt: pw.salt, password_iterations: pw.iterations };
  const schoolRec = { ...base, id: SCHOOL_ID, school_id: SCHOOL_ID, name: 'Restore Test School', motto: '', phone: '', email: '', address: '', logo: null, headteacher_name: 'Grace Owusu' };
  await db.schools.put(schoolRec);
  await db.users.put(admin);
  await db.settings.put({ ...base, id: `${SCHOOL_ID}:setup_complete`, school_id: SCHOOL_ID, key: 'setup_complete', value: true });
  await repo.setMeta('device_id', 'dev-rst');
  await repo.setMeta('active_user_id', admin.id);
  await repo.setMeta('subscription', { status: 'trial', paid_until: Date.now() + 10 * 86400000, last_checked_at: Date.now(), trial: true });
  await repo.setMeta('session', { token: 'test-token', expires_at: new Date(Date.now() + 86400000).toISOString(), user: admin, school: schoolRec });
});

afterAll(() => cleanup());

describe('school admin restores from a server snapshot', () => {
  it('requires typing RESTORE, then posts the confirmation', async () => {
    render(<MemoryRouter initialEntries={['/sync']}><App /></MemoryRouter>);
    await waitFor(() => expect(document.body.textContent).toMatch(/Backup & restore/), { timeout: 8000 });
    const tabBtn = Array.from(document.querySelectorAll('button')).find((b) => /backup & restore/i.test(b.textContent));
    fireEvent.click(tabBtn);

    // The server snapshot card lists the snapshot and offers Restore.
    await waitFor(() => expect(document.body.textContent).toMatch(/5 records/), { timeout: 8000 });
    const restoreBtn = Array.from(document.querySelectorAll('button')).find((b) => /^restore…$/i.test(b.textContent.trim()));
    expect(restoreBtn).toBeTruthy();
    fireEvent.click(restoreBtn);

    // Confirmation dialog: Restore now is disabled until RESTORE is typed.
    const dialog = await waitFor(() => document.querySelector('[role="dialog"]'), { timeout: 4000 });
    expect(dialog.textContent).toMatch(/current state is taken first/i);
    const confirmBtn = Array.from(dialog.querySelectorAll('button')).find((b) => /restore now/i.test(b.textContent));
    expect(confirmBtn.disabled).toBe(true);
    const input = dialog.querySelector('input');
    fireEvent.change(input, { target: { value: 'restore' } });
    expect(confirmBtn.disabled).toBe(false);
    fireEvent.click(confirmBtn);

    await waitFor(() => expect(calls.length).toBe(1), { timeout: 4000 });
    expect(calls[0].url).toContain('/api/backups/bk-1/restore');
    expect(calls[0].body).toEqual({ confirm: 'RESTORE' });
  });
});
