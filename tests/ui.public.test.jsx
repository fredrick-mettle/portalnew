// @vitest-environment jsdom
// Public pages without a session: the landing page at "/" and the parent results checker
// at "/check". fetch is stubbed per API path; the real Express API is covered in public.test.js.
import 'fake-indexeddb/auto';
import { describe, it, expect, vi, beforeAll, afterAll } from 'vitest';
import React from 'react';
import { render, waitFor, fireEvent, cleanup } from '@testing-library/react';

const RESULT_PAYLOAD = {
  school: { id: 's1', name: 'Test Basic School', motto: 'Knowledge is light', address: 'Accra', phone: '0244000000', headteacher_name: 'Mr. Head', logo: null },
  student: { id: 'st1', name: 'Kofi Mensah', index_number: 'FEC-001', gender: 'M' },
  class_name: 'Basic 1',
  year_name: '2026/2027',
  terms: [{ id: 't1', name: 'Term 1', number: 1, has_scores: true }, { id: 't2', name: 'Term 2', number: 2, has_scores: false }],
  term: { id: 't1', name: 'Term 1', number: 1 },
  result: {
    subjects: [{ subject_id: 'sub1', name: 'English Language', short_name: 'ENG', class_score: 40, exam_score: 45, total: 42.5, grade: '5', remark: 'Pass', position: 2 }],
    total: 42.5, average: 47.5, grade: '5', remark: 'Pass', position: 1, class_size: 30, class_average: 55.1,
  },
  attendance: { present: 40, late: 2, absent: 3, total: 45, presentRate: 93.3 },
  fees: { due: 150000, paid: 150000, balance: 0 },
  comment: { conduct: 'Excellent', attitude: 'Very Good', interest: 'Sports', teacher_comment: 'Well done.', headteacher_comment: 'Keep it up.' },
  next_term: null,
};

const json = (data, status = 200) => Promise.resolve({ ok: status < 400, status, json: async () => data, text: async () => JSON.stringify(data) });
const calls = [];
beforeAll(() => {
  window.matchMedia = window.matchMedia || (() => ({ matches: false, addEventListener: () => {}, removeEventListener: () => {}, addListener: () => {}, removeListener: () => {} }));
  vi.stubGlobal('fetch', vi.fn((url, opts = {}) => {
    const u = String(url);
    calls.push({ url: u, body: opts.body ? JSON.parse(opts.body) : null });
    if (u.includes('/api/public/schools')) return json({ schools: [{ id: 's1', name: 'Test Basic School', motto: 'Knowledge is light' }] });
    if (u.includes('/api/public/results')) return json(RESULT_PAYLOAD);
    if (u.includes('/api/health')) return json({ ok: true, db: 'sqlite', time: new Date().toISOString() });
    return json({ error: 'nope' }, 404);
  }));
});

afterAll(() => { vi.unstubAllGlobals(); cleanup(); });

let App;
beforeAll(async () => {
  ({ default: App } = await import('../src/App.jsx'));
});

describe('public landing + results checker', () => {
  it('shows the marketing landing page at / with links to log in and check results', async () => {
    const { MemoryRouter } = await import('react-router-dom');
    const r = render(<MemoryRouter initialEntries={['/']}><App /></MemoryRouter>);
    await waitFor(() => expect(document.body.textContent).toMatch(/Run your school/), { timeout: 8000 });
    expect(document.body.textContent).toMatch(/GH₵100/);
    expect(document.body.textContent).toMatch(/0541122652/);
    expect(document.body.textContent).toMatch(/FREDRICK OFORI METTLE/);
    expect(document.body.textContent).toMatch(/See it in action/);
    expect(document.body.textContent).toMatch(/What schools are saying/);
    const hrefs = Array.from(document.querySelectorAll('a')).map((a) => a.getAttribute('href'));
    expect(hrefs).toContain('/login');
    expect(hrefs).toContain('/check');
    expect(hrefs).toContain('/privacy');
    expect(hrefs).toContain('/terms');
    expect(hrefs).toContain('/cookies');
    expect(document.body.textContent).toMatch(/Watch how it works/);
    r.unmount();
    cleanup();
  }, 20000);

  it('opens the public privacy and terms pages', async () => {
    const { MemoryRouter } = await import('react-router-dom');
    const privacy = render(<MemoryRouter initialEntries={['/privacy']}><App /></MemoryRouter>);
    await waitFor(() => expect(document.body.textContent).toMatch(/Privacy policy/), { timeout: 8000 });
    expect(document.body.textContent).toMatch(/Children’s data/);
    expect(document.body.textContent).toMatch(/0541122652/);
    privacy.unmount();
    cleanup();

    const terms = render(<MemoryRouter initialEntries={['/terms']}><App /></MemoryRouter>);
    await waitFor(() => expect(document.body.textContent).toMatch(/Terms of use/), { timeout: 8000 });
    expect(document.body.textContent).toMatch(/GH₵100 per month/);
    expect(document.body.textContent).toMatch(/Your data belongs to you/);
    terms.unmount();
    cleanup();

    const cookies = render(<MemoryRouter initialEntries={['/cookies']}><App /></MemoryRouter>);
    await waitFor(() => expect(document.body.textContent).toMatch(/Cookie policy/), { timeout: 8000 });
    expect(document.body.textContent).toMatch(/metportal_cookie_consent/);
    cookies.unmount();
    cleanup();
  }, 20000);

  it('opens the walkthrough video from the landing page', async () => {
    const { MemoryRouter } = await import('react-router-dom');
    const r = render(<MemoryRouter initialEntries={['/']}><App /></MemoryRouter>);
    await waitFor(() => expect(document.body.textContent).toMatch(/Watch how it works/), { timeout: 8000 });
    fireEvent.click(document.querySelector('button'));
    await waitFor(() => expect(document.querySelector('[role="dialog"]')).toBeTruthy());
    expect(document.querySelector('video')?.getAttribute('src')).toBe('/metportal-walkthrough.mp4');
    fireEvent.click(document.querySelector('button[aria-label="Close video"]'));
    await waitFor(() => expect(document.querySelector('[role="dialog"]')).toBeNull());
    r.unmount();
    cleanup();
  }, 20000);

  it('lets a parent pick the school, enter index + date of birth and see the result', async () => {
    const { MemoryRouter } = await import('react-router-dom');
    const r = render(<MemoryRouter initialEntries={['/check']}><App /></MemoryRouter>);
    // The only opted-in school loads and is auto-selected.
    await waitFor(() => expect(document.body.textContent).toMatch(/Check exam results/), { timeout: 8000 });
    await waitFor(() => {
      const sel = document.querySelector('select');
      expect(sel?.value).toBe('s1');
    }, { timeout: 8000 });
    const index = document.querySelector('input:not([type=date])');
    const dob = document.querySelector('input[type=date]');
    fireEvent.change(index, { target: { value: 'FEC-001' } });
    fireEvent.change(dob, { target: { value: '2018-03-14' } });
    fireEvent.submit(index.closest('form'));
    await waitFor(() => expect(document.body.textContent).toMatch(/Kofi Mensah/), { timeout: 8000 });
    expect(document.body.textContent).toMatch(/Test Basic School/);
    expect(document.body.textContent).toMatch(/English Language/);
    expect(document.body.textContent).toMatch(/47\.5/);
    expect(document.body.textContent).toMatch(/Well done\./);
    const post = calls.find((c) => c.url.includes('/api/public/results') && c.body);
    expect(post.body).toMatchObject({ school_id: 's1', index_number: 'FEC-001', date_of_birth: '2018-03-14' });
    r.unmount();
    cleanup();
  }, 20000);
});
