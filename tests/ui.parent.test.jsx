// @vitest-environment jsdom
import { describe, it, expect, vi, beforeAll, afterAll, beforeEach } from 'vitest';
import React from 'react';
import { render, screen, fireEvent, waitFor, cleanup } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import ParentPortal from '../src/pages/ParentPortal.jsx';

const json = (data, status = 200) => Promise.resolve({ ok: status < 400, status, json: async () => data, text: async () => JSON.stringify(data) });
const calls = [];

beforeAll(() => {
  vi.stubGlobal('fetch', vi.fn((url, opts = {}) => {
    const path = String(url);
    calls.push({ path, body: opts.body ? JSON.parse(opts.body) : null, authorization: opts.headers?.Authorization || '' });
    if (path === '/api/public/schools') return json({ schools: [{ id: 's1', name: 'Test School' }] });
    if (path === '/api/public/parent/login') return json({ token: 'parent-token', expires_at: '2026-12-15T00:00:00.000Z', student: { id: 'st1', name: 'Kofi Mensah', guardian_name: 'Mr. Mensah' }, school: { id: 's1', name: 'Test School' } });
    if (path === '/api/public/parent/history') return json({ student: { id: 'st1', name: 'Kofi Mensah', guardian_name: 'Mr. Mensah' }, school: { id: 's1', name: 'Test School' }, history: [{ term_id: 't1', term_name: 'Term 1', year_name: '2026/2027', has_result: true }], receipts: [] });
    if (path === '/api/public/parent/result') return json({ school: { id: 's1', name: 'Test School' }, student: { id: 'st1', name: 'Kofi Mensah', index_number: 'FEC-001' }, class_name: 'Basic 1', year_name: '2026/2027', term: { id: 't1', name: 'Term 1' }, terms: [], result: { subjects: [] }, attendance: { total: 0 }, fees: { due: 0, paid: 0, balance: 0 }, comment: null });
    return json({ error: 'not found' }, 404);
  }));
});

beforeEach(() => { localStorage.clear(); calls.length = 0; });
afterAll(() => { vi.unstubAllGlobals(); cleanup(); });

describe('parent portal browser flow', () => {
  it('uses the public parent routes for sign-in, history and report cards', async () => {
    render(<MemoryRouter><ParentPortal /></MemoryRouter>);
    await waitFor(() => expect(screen.getByLabelText(/School/)).toBeTruthy());
    fireEvent.change(screen.getByLabelText(/Student index number/), { target: { value: 'FEC-001' } });
    fireEvent.change(screen.getByLabelText(/Student date of birth/), { target: { value: '2014-03-14' } });
    fireEvent.change(screen.getByLabelText(/Registered guardian phone/), { target: { value: '0244111111' } });
    fireEvent.submit(screen.getByRole('button', { name: /Sign in to parent portal/ }).closest('form'));
    await waitFor(() => expect(calls.some((call) => call.path === '/api/public/parent/login')).toBe(true));
    await waitFor(() => expect(calls.some((call) => call.path === '/api/public/parent/history')).toBe(true));
    expect(calls.find((call) => call.path === '/api/public/parent/login').body).toMatchObject({ school_id: 's1', index_number: 'FEC-001', guardian_phone: '0244111111' });

    fireEvent.click(await screen.findByRole('button', { name: /Term 1 · 2026\/2027/ }));
    await waitFor(() => expect(calls.some((call) => call.path === '/api/public/parent/result')).toBe(true));
    const resultCall = calls.find((call) => call.path === '/api/public/parent/result');
    expect(resultCall.body).toEqual({ term_id: 't1' });
    expect(resultCall.authorization).toBe('Bearer parent-token');
  });
});
