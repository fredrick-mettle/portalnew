// @vitest-environment jsdom
// Super Admin self-service password change: validate the form, call the authenticated
// endpoint, and keep the local offline credential/session without queueing a users sync.
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import 'fake-indexeddb/auto';
import { render, cleanup, waitFor, fireEvent, screen } from '@testing-library/react';
import React from 'react';

let db;
let SuperAdmin;
let AppContext;
let getSession;
let hashPassword;
let verifyPassword;
let publicUser;
let admin;
let passwordRequests;

function json(body, status = 200) {
  return new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });
}

beforeAll(async () => {
  passwordRequests = [];
  globalThis.fetch = async (url, options = {}) => {
    const path = String(url);
    if (path === '/api/admin/schools') return json({ schools: [], payments: [] });
    if (path === '/api/auth/change-password') {
      passwordRequests.push({ path, options });
      const body = JSON.parse(options.body || '{}');
      if (body.current_password !== 'old-test-password') {
        return json({ error: 'Current password is incorrect.' }, 400);
      }
      return json({ user: { ...publicUser(admin), updated_at: new Date().toISOString() } });
    }
    return json({ error: 'Not found' }, 404);
  };
  Object.defineProperty(window, 'matchMedia', {
    writable: true,
    value: (query) => ({ matches: false, media: query, addEventListener() {}, removeEventListener() {}, addListener() {}, removeListener() {} }),
  });

  ({ db } = await import('../src/db/db.js'));
  await db.open();
  for (const table of db.tables) await table.clear();
  ({ default: SuperAdmin } = await import('../src/pages/SuperAdmin.jsx'));
  ({ AppContext } = await import('../src/ui/context.js'));
  ({ getSession } = await import('../src/sync/engine.js'));
  ({ hashPassword, verifyPassword, publicUser } = await import('../shared/password.js'));
  const repo = await import('../src/db/repo.js');

  const ts = new Date().toISOString();
  const pw = await hashPassword('old-test-password');
  admin = {
    id: 'user-super-ui', school_id: null, name: 'Super Admin', username: 'superadmin', role: 'super_admin',
    phone: '', active: true, created_at: ts, updated_at: ts, deleted_at: null, device_id: 'dev-super-ui',
    password_hash: pw.hash, password_salt: pw.salt, password_iterations: pw.iterations,
  };
  await db.users.put(admin);
  await repo.setMeta('active_user_id', admin.id);
  await repo.setMeta('session', {
    token: 'ui-test-token', expires_at: new Date(Date.now() + 86400000).toISOString(),
    user: publicUser(admin), school: null,
  });
});

afterAll(() => cleanup());

describe('Super Admin password form', () => {
  it('validates input and changes the server and local credentials without syncing the user record', async () => {
    const view = render(<AppContext.Provider value={{ user: admin }}><SuperAdmin /></AppContext.Provider>);
    await waitFor(() => expect(document.body.textContent).toContain('Your Super Admin account'));

    const current = screen.getByLabelText(/Current password/);
    const next = screen.getByLabelText(/^New password/);
    const confirm = screen.getByLabelText(/Confirm new password/);
    const submit = screen.getByRole('button', { name: 'Change password' });
    const form = submit.closest('form');
    expect(next.minLength).toBe(6);

    fireEvent.change(current, { target: { value: 'old-test-password' } });
    fireEvent.change(next, { target: { value: '123' } });
    fireEvent.change(confirm, { target: { value: '123' } });
    fireEvent.submit(form);
    await waitFor(() => expect(document.body.textContent).toContain('New password must be at least 6 characters.'));
    expect(passwordRequests).toHaveLength(0);

    fireEvent.change(next, { target: { value: 'new-test-password' } });
    fireEvent.change(confirm, { target: { value: 'different-test-password' } });
    fireEvent.submit(form);
    await waitFor(() => expect(document.body.textContent).toContain('New passwords do not match.'));
    expect(passwordRequests).toHaveLength(0);

    fireEvent.change(confirm, { target: { value: 'new-test-password' } });
    fireEvent.submit(form);
    await waitFor(() => expect(passwordRequests).toHaveLength(1));
    expect(passwordRequests[0].options.method).toBe('POST');
    expect(passwordRequests[0].options.headers.Authorization).toBe('Bearer ui-test-token');
    expect(JSON.parse(passwordRequests[0].options.body)).toEqual({
      current_password: 'old-test-password', new_password: 'new-test-password',
    });

    await waitFor(async () => {
      const local = await db.users.get(admin.id);
      expect(await verifyPassword('new-test-password', local)).toBe(true);
      expect(await verifyPassword('old-test-password', local)).toBe(false);
    });
    const session = await getSession();
    expect(session.token).toBe('ui-test-token');
    expect(session.user.password_hash).toBeUndefined();
    expect(session.user.password_salt).toBeUndefined();
    expect(session.user.password_iterations).toBeUndefined();
    expect(await db.outbox.count()).toBe(0);
    expect(current.value).toBe('');
    expect(next.value).toBe('');
    expect(confirm.value).toBe('');
    expect(document.body.textContent).toContain('Password changed.');
    view.unmount();
  }, 20000);
});
