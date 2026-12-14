import { describe, it, expect } from 'vitest';
import {
  subscriptionState, nextPaidUntil, addMonths, addDays, daysBetween, canWrite, SUBSCRIPTION_STATES,
} from '../src/lib/calc/subscription.js';
import { OFFLINE_GRACE_DAYS } from '../shared/constants.js';

const DAY = 24 * 60 * 60 * 1000;
const NOW = Date.UTC(2026, 5, 15, 12, 0, 0); // 15 June 2026

describe('subscription: online', () => {
  it('is active when the server says active and paid until the future', () => {
    const s = subscriptionState({ status: 'active', paidUntil: NOW + 10 * DAY, lastCheckedAt: NOW, online: true, now: NOW });
    expect(s.state).toBe(SUBSCRIPTION_STATES.ACTIVE);
    expect(s.readOnly).toBe(false);
    expect(s.daysLeft).toBe(10);
  });

  it('is unpaid and read-only when online and the subscription has expired', () => {
    const s = subscriptionState({ status: 'active', paidUntil: NOW - DAY, lastCheckedAt: NOW, online: true, now: NOW });
    expect(s.state).toBe(SUBSCRIPTION_STATES.UNPAID);
    expect(s.readOnly).toBe(true);
  });

  it('is unpaid and read-only when online and billing is unpaid', () => {
    const s = subscriptionState({ status: 'unpaid', paidUntil: null, lastCheckedAt: NOW, online: true, now: NOW });
    expect(s.state).toBe(SUBSCRIPTION_STATES.UNPAID);
    expect(s.readOnly).toBe(true);
    expect(canWrite(s)).toBe(false);
  });

  it('treats a trial as active while it has days left', () => {
    const s = subscriptionState({ status: 'trial', paidUntil: NOW + 5 * DAY, lastCheckedAt: NOW, online: true, now: NOW });
    expect(s.state).toBe(SUBSCRIPTION_STATES.ACTIVE);
    expect(s.readOnly).toBe(false);
    expect(s.daysLeft).toBe(5);
  });

  it('treats an expired trial as unpaid and read-only when online', () => {
    const s = subscriptionState({ status: 'trial', paidUntil: NOW - DAY, lastCheckedAt: NOW, online: true, now: NOW });
    expect(s.state).toBe(SUBSCRIPTION_STATES.UNPAID);
    expect(s.readOnly).toBe(true);
  });

  it('gives an expired trial the offline grace period too', () => {
    const s = subscriptionState({ status: 'trial', paidUntil: NOW - 2 * DAY, lastCheckedAt: NOW - 2 * DAY, online: false, now: NOW });
    expect(s.state).toBe(SUBSCRIPTION_STATES.GRACE);
    expect(s.readOnly).toBe(false);
    expect(s.graceDaysLeft).toBe(12);
  });
});

describe('subscription: offline while paid', () => {
  it('stays active offline while paid_until is in the future', () => {
    const s = subscriptionState({ status: 'active', paidUntil: NOW + 20 * DAY, lastCheckedAt: NOW - 25 * DAY, online: false, now: NOW });
    expect(s.state).toBe(SUBSCRIPTION_STATES.ACTIVE);
    expect(s.readOnly).toBe(false);
    expect(s.daysLeft).toBe(20);
  });

  it('is still active offline after paid_until when the last check was recent (grace)', () => {
    const s = subscriptionState({ status: 'active', paidUntil: NOW - 3 * DAY, lastCheckedAt: NOW - 5 * DAY, online: false, now: NOW });
    expect(s.state).toBe(SUBSCRIPTION_STATES.GRACE);
    expect(s.readOnly).toBe(false);
    expect(s.graceDaysLeft).toBeGreaterThan(0);
  });
});

describe('subscription: offline grace period', () => {
  it('gives a 14-day grace period after expiry', () => {
    expect(OFFLINE_GRACE_DAYS).toBe(14);
    const s = subscriptionState({ status: 'active', paidUntil: NOW - 1 * DAY, lastCheckedAt: NOW - 1 * DAY, online: false, now: NOW });
    expect(s.state).toBe(SUBSCRIPTION_STATES.GRACE);
    expect(s.readOnly).toBe(false);
    expect(s.graceDaysLeft).toBe(13); // 14 days from expiry, one already used
  });

  it('counts the grace days down', () => {
    const s = subscriptionState({ status: 'active', paidUntil: NOW - 10 * DAY, lastCheckedAt: NOW - 10 * DAY, online: false, now: NOW });
    expect(s.state).toBe(SUBSCRIPTION_STATES.GRACE);
    expect(s.graceDaysLeft).toBe(4);
    expect(s.readOnly).toBe(false);
  });

  it('is still in grace on the last day', () => {
    const s = subscriptionState({ status: 'active', paidUntil: NOW - 14 * DAY, lastCheckedAt: NOW - 14 * DAY, online: false, now: NOW });
    expect(s.state).toBe(SUBSCRIPTION_STATES.GRACE);
    expect(s.readOnly).toBe(false);
  });

  it('becomes read-only after the grace period ends', () => {
    const s = subscriptionState({ status: 'active', paidUntil: NOW - 14 * DAY - 1, lastCheckedAt: NOW - 14 * DAY - 1, online: false, now: NOW });
    expect(s.state).toBe(SUBSCRIPTION_STATES.READ_ONLY);
    expect(s.readOnly).toBe(true);
    expect(canWrite(s)).toBe(false);
  });

  it('becomes read-only after a long offline spell even if paid_until was in the past', () => {
    const s = subscriptionState({ status: 'active', paidUntil: NOW - 60 * DAY, lastCheckedAt: NOW - 60 * DAY, online: false, now: NOW });
    expect(s.state).toBe(SUBSCRIPTION_STATES.READ_ONLY);
    expect(s.readOnly).toBe(true);
  });

  it('uses whichever is later, expiry or last check, as the start of grace', () => {
    // checked in recently but plan lapsed long ago -> grace starts at last check
    const s = subscriptionState({ status: 'active', paidUntil: NOW - 50 * DAY, lastCheckedAt: NOW - 2 * DAY, online: false, now: NOW });
    expect(s.state).toBe(SUBSCRIPTION_STATES.GRACE);
    expect(s.graceDaysLeft).toBe(12);
  });

  it('never enters grace from an unpaid status while online', () => {
    const s = subscriptionState({ status: 'unpaid', paidUntil: NOW - 2 * DAY, lastCheckedAt: NOW, online: true, now: NOW });
    expect(s.state).toBe(SUBSCRIPTION_STATES.UNPAID);
    expect(s.readOnly).toBe(true);
  });
});

describe('subscription: fresh install', () => {
  it('is unknown but allowed when never checked in', () => {
    const s = subscriptionState({ status: null, paidUntil: null, lastCheckedAt: null, online: false, now: NOW });
    expect(s.state).toBe(SUBSCRIPTION_STATES.UNKNOWN);
    expect(s.readOnly).toBe(false);
  });
});

describe('subscription date helpers', () => {
  it('adds days', () => {
    expect(addDays(NOW, 14) - NOW).toBe(14 * DAY);
  });
  it('adds months, clamping to end of month', () => {
    const jan31 = Date.UTC(2026, 0, 31);
    const feb = new Date(addMonths(jan31, 1));
    expect(feb.getUTCMonth()).toBe(1);
    expect(feb.getUTCDate()).toBe(28);
    const mar = new Date(addMonths(jan31, 2));
    expect(mar.getUTCMonth()).toBe(2);
    expect(mar.getUTCDate()).toBe(31); // 31 March exists
  });
  it('extends from the current expiry when renewing early', () => {
    const paidUntil = NOW + 10 * DAY;
    const next = nextPaidUntil(paidUntil, NOW);
    expect(next).toBeGreaterThan(paidUntil);
    expect(daysBetween(paidUntil, next)).toBeGreaterThanOrEqual(28);
  });
  it('starts from now when the subscription has already lapsed', () => {
    const next = nextPaidUntil(NOW - 5 * DAY, NOW);
    expect(next).toBeGreaterThan(NOW);
    expect(daysBetween(NOW, next)).toBeGreaterThanOrEqual(28);
  });
});
