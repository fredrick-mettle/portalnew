// Shared subscription helpers used by the server (and reusable in the browser).
import { SUBSCRIPTION_FEE_PESEWAS, OFFLINE_GRACE_DAYS } from './constants.js';

export { SUBSCRIPTION_FEE_PESEWAS, OFFLINE_GRACE_DAYS };
export const TRIAL_DAYS = 14;

/** Add months to a timestamp, clamping to the last day of the target month (UTC). */
export function addMonthsUTC(ms, months) {
  const d = new Date(ms);
  const day = d.getUTCDate();
  d.setUTCDate(1);
  d.setUTCMonth(d.getUTCMonth() + months);
  const lastDay = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 0)).getUTCDate();
  d.setUTCDate(Math.min(day, lastDay));
  return d.getTime();
}

/** If the school is still within a paid period, extend from there; otherwise start now. */
export function nextPaidUntilMonths(previousPaidUntil, now = Date.now(), months = 1) {
  const start = previousPaidUntil && previousPaidUntil > now ? previousPaidUntil : now;
  return addMonthsUTC(start, months);
}
