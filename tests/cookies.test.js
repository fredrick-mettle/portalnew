// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import {
  COOKIE_CONSENT_NAME,
  clearCookieConsent,
  readCookieConsent,
  writeCookieConsent,
} from '../src/lib/cookies.js';

beforeEach(() => clearCookieConsent());
afterEach(() => clearCookieConsent());

describe('first-party cookie consent', () => {
  it('remembers an accepted choice without adding optional cookies', () => {
    expect(readCookieConsent()).toBeNull();
    expect(writeCookieConsent('accepted')).toBe(true);
    expect(readCookieConsent()).toBe('accepted');
    expect(document.cookie).toContain(`${COOKIE_CONSENT_NAME}=accepted`);
    expect(document.cookie).not.toMatch(/analytics|advertising|tracking/i);
  });

  it('remembers a decline and rejects unknown choices', () => {
    writeCookieConsent('declined');
    expect(readCookieConsent()).toBe('declined');
    expect(() => writeCookieConsent('tracking')).toThrow(/Invalid cookie consent choice/);
    expect(readCookieConsent()).toBe('declined');
  });

  it('can clear only the consent cookie', () => {
    writeCookieConsent('accepted');
    clearCookieConsent();
    expect(readCookieConsent()).toBeNull();
  });
});
