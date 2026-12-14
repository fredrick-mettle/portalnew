// Pure subscription state logic.
// Subscription is checked when online; offline keeps working for a 14-day grace period,
// then the app becomes read-only. Data is never deleted.
import { OFFLINE_GRACE_DAYS, SUBSCRIPTION_CACHE_DAYS } from '../../../shared/constants.js';

const DAY_MS = 24 * 60 * 60 * 1000;

export const SUBSCRIPTION_STATES = {
  ACTIVE: 'active',
  GRACE: 'grace',
  READ_ONLY: 'read_only',
  UNPAID: 'unpaid',
  UNKNOWN: 'unknown',
};

export function daysBetween(fromMs, toMs) {
  return Math.floor((toMs - fromMs) / DAY_MS);
}

export function addDays(ms, days) {
  return ms + days * DAY_MS;
}

export function addMonths(ms, months) {
  const d = new Date(ms);
  const day = d.getUTCDate();
  d.setUTCDate(1);
  d.setUTCMonth(d.getUTCMonth() + months);
  const lastDay = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 0)).getUTCDate();
  d.setUTCDate(Math.min(day, lastDay));
  return d.getTime();
}

/**
 * Compute subscription state.
 * input: {
 *   status: null | 'active' | 'unpaid' | 'trial',  // billing status cached from last server contact
 *   paidUntil: number | null,                      // ms timestamp paid through
 *   lastCheckedAt: number | null,                  // ms timestamp of last successful server check
 *   online: boolean,                               // whether we are online right now
 *   now: number,                                   // ms timestamp
 * }
 * Returns { state, readOnly, daysLeft, graceDaysLeft, expiresAt, message }
 */
export function subscriptionState({ status = null, paidUntil = null, lastCheckedAt = null, online = false, now = Date.now() } = {}) {
  const base = { readOnly: false, daysLeft: null, graceDaysLeft: null, expiresAt: paidUntil, message: '' };

  if (!lastCheckedAt && !status) {
    // Never checked in (fresh install offline). Allow local setup, treat as active until checked.
    return { ...base, state: SUBSCRIPTION_STATES.UNKNOWN, readOnly: false, message: 'Subscription has not been checked yet.' };
  }

  const isPaidStatus = status === 'active' || status === 'trial';
  const paidActive = Boolean(isPaidStatus && paidUntil && paidUntil > now);

  if (online && status !== null) {
    // Online: trust the server status directly.
    if (paidActive) {
      return {
        ...base,
        state: SUBSCRIPTION_STATES.ACTIVE,
        daysLeft: daysBetween(now, paidUntil),
        message: status === 'trial' ? `Trial active. ${daysBetween(now, paidUntil)} day(s) left.` : 'Subscription active.',
      };
    }
    return { ...base, state: SUBSCRIPTION_STATES.UNPAID, readOnly: true, message: 'Subscription payment is due. The app is read-only until payment is confirmed.' };
  }

  // Offline (or never successfully checked with a cached status).
  if (paidActive) {
    const cachedFresh = lastCheckedAt && daysBetween(lastCheckedAt, now) < SUBSCRIPTION_CACHE_DAYS;
    return {
      ...base,
      state: SUBSCRIPTION_STATES.ACTIVE,
      daysLeft: daysBetween(now, paidUntil),
      message: cachedFresh ? 'Subscription active (offline).' : 'Subscription active (last checked a while ago).',
    };
  }

  // Subscription expired. Grace period is measured from the later of expiry and last check-in.
  const reference = Math.max(Number(paidUntil) || 0, Number(lastCheckedAt) || 0);
  if (!reference) {
    return { ...base, state: SUBSCRIPTION_STATES.UNKNOWN, readOnly: false, message: 'Subscription has not been checked yet.' };
  }
  const graceEnds = addDays(reference, OFFLINE_GRACE_DAYS);
  if (now <= graceEnds) {
    const graceDaysLeft = Math.max(0, Math.ceil((graceEnds - now) / DAY_MS));
    return {
      ...base,
      state: SUBSCRIPTION_STATES.GRACE,
      daysLeft: Math.min(0, daysBetween(now, paidUntil || now)),
      graceDaysLeft,
      message: `Subscription expired. ${graceDaysLeft} day${graceDaysLeft === 1 ? '' : 's'} of offline grace left, then the app becomes read-only.`,
    };
  }
  return {
    ...base,
    state: SUBSCRIPTION_STATES.READ_ONLY,
    readOnly: true,
    graceDaysLeft: 0,
    message: 'Offline grace period has ended. The app is read-only until payment is confirmed online. Your data is safe.',
  };
}

/** When a payment made now should cover until. */
export function nextPaidUntil(previousPaidUntil, now = Date.now(), months = 1) {
  const start = previousPaidUntil && previousPaidUntil > now ? previousPaidUntil : now;
  return addMonths(start, months);
}

export function canWrite(state) {
  return !state || state.readOnly !== true;
}
