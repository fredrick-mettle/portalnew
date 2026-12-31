// @vitest-environment jsdom
// Public FAQ, WhatsApp support link, and the homepage entry point for the local demo.
import 'fake-indexeddb/auto';
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import React from 'react';
import { render, cleanup, waitFor, fireEvent } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';

let App;
let db;
const calls = [];

beforeAll(async () => {
  globalThis.fetch = async (url, init = {}) => {
    const u = String(url);
    calls.push({ url: u, method: init.method || 'GET' });
    if (u.endsWith('/api/health')) {
      return new Response(JSON.stringify({ ok: true }), { status: 200, headers: { 'Content-Type': 'application/json' } });
    }
    return new Response(JSON.stringify({ error: 'offline-test' }), { status: 503, headers: { 'Content-Type': 'application/json' } });
  };
  Object.defineProperty(window, 'matchMedia', {
    writable: true,
    value: (query) => ({ matches: false, media: query, addEventListener() {}, removeEventListener() {}, addListener() {}, removeListener() {} }),
  });
  window.HTMLElement.prototype.scrollIntoView = () => {};
  Element.prototype.scrollIntoView = () => {};
  ({ db } = await import('../src/db/db.js'));
  await db.open();
  for (const table of db.tables) await table.clear();
  ({ default: App } = await import('../src/App.jsx'));
});

afterAll(() => cleanup());

describe('FAQ and homepage demo', () => {
  it('shows the requested FAQ topics and a real WhatsApp support link', async () => {
    const view = render(<MemoryRouter initialEntries={['/faq']}><App /></MemoryRouter>);
    await waitFor(() => expect(document.body.textContent).toMatch(/Frequently asked questions/), { timeout: 8000 });
    for (const text of [
      'set up my school',
      'import students from Excel',
      'without internet',
      'MoMo subscription',
      'backups and data recovery',
    ]) expect(document.body.textContent).toMatch(new RegExp(text, 'i'));

    const support = Array.from(document.querySelectorAll('a')).find((a) => /WhatsApp support/i.test(a.textContent));
    expect(support?.getAttribute('href')).toMatch(/^https:\/\/wa\.me\/233541122652\?text=/);

    const excelQuestion = Array.from(document.querySelectorAll('button')).find((b) => /import students from Excel/i.test(b.textContent));
    expect(excelQuestion?.getAttribute('aria-expanded')).toBe('false');
    fireEvent.click(excelQuestion);
    await waitFor(() => expect(document.body.textContent).toMatch(/Download the Excel template/));
    view.unmount();
    cleanup();
  }, 20000);

  it('opens the existing local-only demo from the homepage button', async () => {
    const view = render(<MemoryRouter initialEntries={['/']}><App /></MemoryRouter>);
    await waitFor(() => expect(document.body.textContent).toMatch(/Run your school/), { timeout: 8000 });
    const demoButton = Array.from(document.querySelectorAll('button')).find((b) => /Try the demo school/i.test(b.textContent));
    expect(demoButton).toBeTruthy();
    fireEvent.click(demoButton);
    await waitFor(() => expect(document.body.textContent).toMatch(/Demo Basic School/), { timeout: 10000 });
    await waitFor(() => expect(document.body.textContent).toMatch(/exploring the demo school/i), { timeout: 8000 });
    expect(await db.outbox.count()).toBe(0);
    expect(calls.some((call) => call.url.endsWith('/api/sync'))).toBe(false);
    view.unmount();
    cleanup();
  }, 30000);
});
