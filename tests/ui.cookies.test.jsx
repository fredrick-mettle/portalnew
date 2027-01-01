// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { cleanup, fireEvent, render } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import React from 'react';
import CookieConsent from '../src/ui/CookieConsent.jsx';
import Legal from '../src/pages/Legal.jsx';
import { clearCookieConsent, readCookieConsent } from '../src/lib/cookies.js';

beforeEach(() => clearCookieConsent());
afterEach(() => {
  cleanup();
  clearCookieConsent();
});

function renderBanner() {
  return render(<MemoryRouter><CookieConsent /></MemoryRouter>);
}

describe('cookie consent and policy', () => {
  it('asks for a choice and remembers acceptance', () => {
    const view = renderBanner();
    expect(view.getByRole('region', { name: 'Cookie consent' })).toBeTruthy();
    expect(view.getByRole('link', { name: /read our cookie policy/i }).getAttribute('href')).toBe('/cookies');
    fireEvent.click(view.getByRole('button', { name: /accept essential/i }));
    expect(readCookieConsent()).toBe('accepted');
    expect(view.queryByRole('region', { name: 'Cookie consent' })).toBeNull();
  });

  it('remembers a decline without enabling optional cookies', () => {
    const view = renderBanner();
    fireEvent.click(view.getByRole('button', { name: /decline optional/i }));
    expect(readCookieConsent()).toBe('declined');
    expect(view.queryByRole('region', { name: 'Cookie consent' })).toBeNull();
    expect(document.cookie).not.toMatch(/analytics|advertising|tracking/i);
  });

  it('shows the public cookie policy', () => {
    const view = render(<MemoryRouter><Legal kind="cookies" /></MemoryRouter>);
    expect(view.getByRole('heading', { name: 'Cookie policy' })).toBeTruthy();
    expect(view.getByText(/metportal_cookie_consent/)).toBeTruthy();
    expect(view.getByText(/no advertising, analytics or tracking cookies/i)).toBeTruthy();
  });
});
