// Super Admin panel API and subscription endpoints.
import crypto from 'node:crypto';
import { Router } from 'express';
import { getStore, getRecord, putRecord, listRecords, currentSeq } from '../db.js';
import { getSubscription, refreshSubscription } from '../auth.js';
import { requireAuth, requireRole, wrap } from '../middleware.js';
import { hashPassword, publicUser } from '../../shared/password.js';
import { SUBSCRIPTION_FEE_PESEWAS, nextPaidUntilMonths } from '../../shared/subscription.js';
import { recordAudit } from '../audit.js';

export const subscriptionRouter = Router();
export const adminRouter = Router();

// Platform payment details shown to schools on the Subscription tab (set in the hosting env).
function payTo() {
  return {
    momo_number: process.env.MOMO_NUMBER || '',
    momo_name: process.env.MOMO_NAME || '',
    fee: SUBSCRIPTION_FEE_PESEWAS,
  };
}

// Any signed-in user can ask about their own school's subscription.
subscriptionRouter.get('/mine', requireAuth, wrap(async (req, res) => {
  if (!req.user.school_id) return res.json({ subscription: null, pay_to: null });
  res.json({ subscription: await refreshSubscription(req.user.school_id), pay_to: payTo() });
}));

// ---------- Super Admin ----------
adminRouter.get('/schools', requireAuth, requireRole('super_admin'), wrap(async (req, res) => {
  const store = await getStore();
  const allSchools = await listRecords('schools');
  const allUsers = await listRecords('users');
  const allStudents = await listRecords('students');
  const allSettings = await listRecords('settings');
  const schools = [];
  for (const school of allSchools) {
    const sub = await refreshSubscription(school.id);
    const users = allUsers.filter((u) => u.school_id === school.id && !u.deleted_at);
    const students = allStudents.filter((s) => s.school_id === school.id && !s.deleted_at);
    const lastSync = allSettings
      .filter((s) => s.school_id === school.id && s.key === '_last_sync' && s.value?.at)
      .map((s) => s.value.at).sort().pop() || null;
    schools.push({
      id: school.id, name: school.name, phone: school.phone || '', email: school.email || '',
      created_at: school.created_at, deleted_at: school.deleted_at || null,
      users: users.length, students: students.length, last_sync: lastSync,
      subscription: sub,
    });
  }
  const payments = await store.listPayments(200);
  const totals = {
    schools: schools.filter((s) => !s.deleted_at).length,
    active: schools.filter((s) => s.subscription?.status === 'active' && s.subscription.paid_until > Date.now()).length,
    trialing: schools.filter((s) => s.subscription?.status === 'trial' && s.subscription.paid_until > Date.now()).length,
    unpaid: schools.filter((s) => !(s.subscription?.paid_until > Date.now())).length,
    collected: payments.reduce((a, p) => a + Number(p.amount || 0), 0),
  };
  res.json({ schools, payments, totals, fee: SUBSCRIPTION_FEE_PESEWAS, server_time: new Date().toISOString() });
}));

/** Record a MoMo (or other) payment and extend the school's paid period. */
adminRouter.post('/schools/:id/payment', requireAuth, requireRole('super_admin'), wrap(async (req, res) => {
  const school = await getRecord('schools', req.params.id);
  if (!school) return res.status(404).json({ error: 'School not found.' });
  const amount = Math.round(Number(req.body?.amount) || SUBSCRIPTION_FEE_PESEWAS);
  const months = Math.max(1, Math.min(24, Math.round(Number(req.body?.months) || 1)));
  const method = String(req.body?.method || 'momo_mtn');
  const reference = String(req.body?.reference || '').slice(0, 120);
  const sub = await refreshSubscription(req.params.id);
  const now = Date.now();
  const paidUntil = nextPaidUntilMonths(sub.paid_until, now, months);
  const ts = new Date().toISOString();
  const store = await getStore();
  await store.upsertSubscription({ schoolId: req.params.id, status: 'active', paidUntil, updatedAt: ts });
  const payment = {
    id: crypto.randomUUID(), school_id: req.params.id, amount, method, reference, months,
    recorded_by: req.user.id, created_at: ts,
  };
  await store.insertPayment(payment);
  await recordAudit({ user: req.user, schoolId: req.params.id, action: 'subscription.payment_recorded', details: { payment_id: payment.id, amount, months } });
  res.json({ subscription: await getSubscription(req.params.id), payment });
}));

/** Manually set status (e.g. mark unpaid, give extra trial days). */
adminRouter.post('/schools/:id/status', requireAuth, requireRole('super_admin'), wrap(async (req, res) => {
  const school = await getRecord('schools', req.params.id);
  if (!school) return res.status(404).json({ error: 'School not found.' });
  const sub = await refreshSubscription(req.params.id);
  const status = String(req.body?.status || sub.status);
  if (!['active', 'trial', 'unpaid'].includes(status)) return res.status(400).json({ error: 'Unknown status.' });
  let paidUntil = Number.isFinite(Number(req.body?.paid_until)) ? Number(req.body.paid_until) : sub.paid_until;
  if (req.body?.trial_days) paidUntil = Date.now() + Math.max(0, Number(req.body.trial_days)) * 24 * 60 * 60 * 1000;
  const store = await getStore();
  await store.upsertSubscription({ schoolId: req.params.id, status, paidUntil, updatedAt: new Date().toISOString() });
  await recordAudit({ user: req.user, schoolId: req.params.id, action: 'subscription.status_changed', details: { status, paid_until: paidUntil } });
  res.json({ subscription: await getSubscription(req.params.id) });
}));

/** Soft-delete a school (and keep its data restorable). */
adminRouter.delete('/schools/:id', requireAuth, requireRole('super_admin'), wrap(async (req, res) => {
  const school = await getRecord('schools', req.params.id);
  if (!school) return res.status(404).json({ error: 'School not found.' });
  const ts = new Date().toISOString();
  await putRecord('schools', { ...school, deleted_at: ts, updated_at: ts });
  await recordAudit({ user: req.user, schoolId: req.params.id, action: 'school.deactivated', details: { school_id: req.params.id } });
  res.json({ ok: true });
}));

/** Reset a school admin's password (hands out a temporary password). */
adminRouter.post('/schools/:id/reset-admin', requireAuth, requireRole('super_admin'), wrap(async (req, res) => {
  const admins = (await listRecords('users')).filter((u) => u.school_id === req.params.id && !u.deleted_at && u.role === 'school_admin');
  if (admins.length === 0) return res.status(404).json({ error: 'This school has no school admin.' });
  const tempPassword = crypto.randomBytes(4).toString('hex');
  const pw = await hashPassword(tempPassword);
  for (const admin of admins) {
    await putRecord('users', { ...admin, password_hash: pw.hash, password_salt: pw.salt, password_iterations: pw.iterations, updated_at: new Date().toISOString() });
  }
  await recordAudit({ user: req.user, schoolId: req.params.id, action: 'school.admin_password_reset', details: { admin_count: admins.length } });
  res.json({ ok: true, username: admins[0].username, temp_password: tempPassword });
}));

/** Platform-wide sync activity for the super admin. */
adminRouter.get('/stats', requireAuth, requireRole('super_admin'), wrap(async (req, res) => {
  const schools = (await listRecords('schools')).filter((s) => !s.deleted_at);
  const users = (await listRecords('users')).filter((u) => !u.deleted_at && u.role !== 'super_admin');
  const students = (await listRecords('students')).filter((s) => !s.deleted_at);
  const settings = await listRecords('settings');
  const devices = new Set(settings.filter((s) => s.key === '_last_sync').map((s) => s.value?.device_id).filter(Boolean));
  const online = settings
    .filter((s) => s.key === '_last_sync' && s.value?.at && Date.now() - Date.parse(s.value.at) < 24 * 60 * 60 * 1000)
    .map((s) => ({ school_id: s.school_id, ...s.value }));
  res.json({ schools: schools.length, users: users.length, students: students.length, devices: devices.size, synced_last_24h: online, cursor: await currentSeq() });
}));

adminRouter.get('/users/:id', requireAuth, requireRole('super_admin'), wrap(async (req, res) => {
  const user = await getRecord('users', req.params.id);
  if (!user) return res.status(404).json({ error: 'User not found.' });
  res.json({ user: publicUser(user) });
}));
