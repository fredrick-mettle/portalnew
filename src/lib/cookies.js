// First-party cookie choices only. METPORTAL does not use analytics or advertising cookies.
export const COOKIE_CONSENT_NAME = 'metportal_cookie_consent';
export const COOKIE_CONSENT_MAX_AGE_SECONDS = 60 * 60 * 24 * 180; // six months

const CHOICES = new Set(['accepted', 'declined']);

function secureAttribute() {
  return typeof window !== 'undefined' && window.location?.protocol === 'https:' ? '; Secure' : '';
}

/** Return the saved choice, or null when the visitor has not chosen yet. */
export function readCookieConsent() {
  if (typeof document === 'undefined') return null;
  const prefix = `${COOKIE_CONSENT_NAME}=`;
  const entry = document.cookie
    .split(';')
    .map((part) => part.trim())
    .find((part) => part.startsWith(prefix));
  if (!entry) return null;
  try {
    const value = decodeURIComponent(entry.slice(prefix.length));
    return CHOICES.has(value) ? value : null;
  } catch {
    return null;
  }
}

/** Remember a choice without adding any optional/tracking cookie. */
export function writeCookieConsent(choice) {
  if (!CHOICES.has(choice)) throw new Error('Invalid cookie consent choice');
  if (typeof document === 'undefined') return false;
  try {
    document.cookie = `${COOKIE_CONSENT_NAME}=${encodeURIComponent(choice)}; Max-Age=${COOKIE_CONSENT_MAX_AGE_SECONDS}; Path=/; SameSite=Lax${secureAttribute()}`;
    return true;
  } catch {
    return false;
  }
}

/** Clear only METPORTAL's consent cookie, primarily for browser settings and tests. */
export function clearCookieConsent() {
  if (typeof document === 'undefined') return;
  document.cookie = `${COOKIE_CONSENT_NAME}=; Max-Age=0; Path=/; SameSite=Lax${secureAttribute()}`;
}
