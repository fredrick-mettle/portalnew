// @vitest-environment jsdom
// Excel import on the Students page: the real .xlsx template (public/students-import-template.xlsx)
// uploads as-is — no CSV conversion — previews its rows, and imports them into the right classes.
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import 'fake-indexeddb/auto';
import fs from 'node:fs';
import path from 'node:path';
import { render, cleanup, waitFor, fireEvent } from '@testing-library/react';
import React from 'react';

let App; let db; let demo; let repo;

beforeAll(async () => {
  globalThis.fetch = async (url) => {
    const u = String(url);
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

describe('importing the Excel template', () => {
  it('uploads the .xlsx template, previews it and imports the students', async () => {
    // Signed in as the demo school's admin (sample school with Basic 1 / Basic 2 classes).
    const { school, user } = await demo.createDemoSchool();
    await repo.setMeta('session', { token: null, user: { id: user.id, username: user.username, role: user.role }, school, username: user.username, demo: true });
    await repo.setMeta('active_user_id', user.id);
    const before = await db.students.count();
    expect(before).toBe(12);

    const { MemoryRouter } = await import('react-router-dom');
    const r = render(<MemoryRouter initialEntries={['/students']}><App /></MemoryRouter>);
    await waitFor(() => expect(document.body.textContent).toMatch(/Students/), { timeout: 8000 });

    // Open the Import tab.
    const importTab = Array.from(document.querySelectorAll('button')).find((b) => b.textContent.trim() === 'Import');
    fireEvent.click(importTab);
    await waitFor(() => expect(document.body.textContent).toMatch(/Download Excel template/), { timeout: 8000 });
    expect(document.body.textContent).toMatch(/no need to convert/);

    // Upload the real template shipped in public/ — read through the same code path a phone uses.
    const bytes = fs.readFileSync(path.join(process.cwd(), 'public', 'students-import-template.xlsx'));
    const file = new File([new Uint8Array(bytes)], 'students-import-template.xlsx', { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' });
    const input = document.querySelector('input[type="file"]');
    fireEvent.change(input, { target: { files: [file] } });

    // The preview shows the template's two example rows.
    await waitFor(() => expect(document.body.textContent).toMatch(/Preview · 2 students found/), { timeout: 10000 });
    expect(document.body.textContent).toMatch(/Kofi Mensah/);
    expect(document.body.textContent).toMatch(/Ama Owusu/);

    // Import: both land in Basic 1 (the class named in the file), with dates and phones normalized.
    const importBtn = Array.from(document.querySelectorAll('button')).find((b) => /import 2 students/i.test(b.textContent));
    fireEvent.click(importBtn);
    await waitFor(async () => expect(await db.students.count()).toBe(before + 2), { timeout: 10000 });
    const kofi = (await db.students.toArray()).find((s) => s.name === 'Kofi Mensah');
    expect(kofi).toMatchObject({ index_number: 'STU001', gender: 'M', date_of_birth: '2014-05-12', guardian_phone: '+233244123456' });
    const classes = await db.classes.toArray();
    const basic1 = classes.find((c) => c.name === 'Basic 1');
    const enrollments = (await db.enrollments.toArray()).filter((e) => e.student_id === kofi.id);
    expect(enrollments.some((e) => e.class_id === basic1.id)).toBe(true);
    // Demo-school rows never enter the outbox.
    expect(await db.outbox.count()).toBe(0);
    r.unmount();
    cleanup();
  }, 30000);

  it('rejects a file that is not a spreadsheet with a clear message', async () => {
    const { MemoryRouter } = await import('react-router-dom');
    const r = render(<MemoryRouter initialEntries={['/students']}><App /></MemoryRouter>);
    await waitFor(() => expect(document.body.textContent).toMatch(/Students/), { timeout: 8000 });
    const importTab = Array.from(document.querySelectorAll('button')).find((b) => b.textContent.trim() === 'Import');
    fireEvent.click(importTab);
    await waitFor(() => expect(document.body.textContent).toMatch(/Download Excel template/), { timeout: 8000 });

    // A file named .xlsx that is not a real workbook.
    const file = new File([new Uint8Array([1, 2, 3, 4])], 'broken.xlsx', { type: 'application/octet-stream' });
    const input = document.querySelector('input[type="file"]');
    fireEvent.change(input, { target: { files: [file] } });
    await waitFor(() => expect(document.body.textContent).toMatch(/Could not read that file/), { timeout: 10000 });
    r.unmount();
    cleanup();
  }, 30000);
});
