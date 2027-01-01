import { Router } from 'express';
import { login, registerSchool, adoptSchool, changePassword, destroySession, refreshSubscription, createSession } from '../auth.js';
import { publicUser, verifyPassword } from '../../shared/password.js';
import { requireAuth, wrap } from '../middleware.js';
import { getRecord } from '../db.js';
import { beginMfaSetup, disableMfa, enableMfa, mfaStatus, verifyMfaChallenge } from '../mfa.js';
import { recordAudit } from '../audit.js';

export const authRouter = Router();

authRouter.post('/login', wrap(async (req, res) => {
  const result = await login(req.body || {});
  if (result.error) return res.status(result.status).json({ error: result.error });
  if (result.requires_mfa) return res.status(202).json({ requires_mfa: true, challenge: result.challenge });
  const school = result.user.school_id ? await getRecord('schools', result.user.school_id) : null;
  const subscription = result.user.school_id ? await refreshSubscription(result.user.school_id) : null;
  res.json({ ...result, school, subscription });
}));

authRouter.post('/verify-mfa', wrap(async (req, res) => {
  const result = await verifyMfaChallenge(req.body?.challenge, req.body?.code);
  if (result.error) {
    await recordAudit({ action: 'auth.mfa_failed', status: 'failed', details: { reason: 'invalid_code' } });
    return res.status(result.status).json({ error: result.error });
  }
  const user = result.user;
  const session = await createSession(user);
  await recordAudit({ user, action: 'auth.mfa_verified', details: { method: 'totp' } });
  const school = user.school_id ? await getRecord('schools', user.school_id) : null;
  const subscription = user.school_id ? await refreshSubscription(user.school_id) : null;
  res.json({ user: publicUser(user), token: session.token, expires_at: session.expires_at, school, subscription });
}));

authRouter.get('/mfa/status', requireAuth, wrap(async (req, res) => {
  res.json(await mfaStatus(req.user));
}));

authRouter.post('/mfa/setup', requireAuth, wrap(async (req, res) => {
  if (!await verifyPassword(req.body?.current_password, req.user)) return res.status(400).json({ error: 'Current password is incorrect.' });
  const result = await beginMfaSetup(req.user);
  if (result.error) return res.status(result.status).json({ error: result.error });
  await recordAudit({ user: req.user, action: 'auth.mfa_setup_started' });
  res.json(result);
}));

authRouter.post('/mfa/enable', requireAuth, wrap(async (req, res) => {
  if (!await verifyPassword(req.body?.current_password, req.user)) return res.status(400).json({ error: 'Current password is incorrect.' });
  const result = await enableMfa(req.user, req.body?.code);
  if (result.error) return res.status(result.status).json({ error: result.error });
  await recordAudit({ user: req.user, action: 'auth.mfa_enabled' });
  res.json({ user: publicUser(result.user) });
}));

authRouter.post('/mfa/disable', requireAuth, wrap(async (req, res) => {
  if (!await verifyPassword(req.body?.current_password, req.user)) return res.status(400).json({ error: 'Current password is incorrect.' });
  const result = await disableMfa(req.user, req.body?.code);
  if (result.error) return res.status(result.status).json({ error: result.error });
  await recordAudit({ user: req.user, action: 'auth.mfa_disabled' });
  res.json({ user: publicUser(result.user) });
}));

authRouter.post('/register-school', wrap(async (req, res) => {
  const result = await registerSchool(req.body || {});
  if (result.error) return res.status(result.status).json({ error: result.error });
  const subscription = await refreshSubscription(result.user.school_id);
  res.json({ ...result, subscription });
}));

// A school created offline (before it had internet) is adopted onto the server, keeping its ids.
authRouter.post('/adopt-school', wrap(async (req, res) => {
  const result = await adoptSchool(req.body || {});
  if (result.error) return res.status(result.status).json({ error: result.error });
  const subscription = await refreshSubscription(result.user.school_id);
  res.json({ ...result, subscription });
}));

authRouter.get('/me', requireAuth, wrap(async (req, res) => {
  const school = req.user.school_id ? await getRecord('schools', req.user.school_id) : null;
  const subscription = req.user.school_id ? await refreshSubscription(req.user.school_id) : null;
  res.json({ user: publicUser(req.user), school, subscription });
}));

authRouter.post('/change-password', requireAuth, wrap(async (req, res) => {
  const result = await changePassword(req.user, req.body || {});
  if (result.error) return res.status(result.status).json({ error: result.error });
  await recordAudit({ user: req.user, action: 'auth.password_changed' });
  res.json(result);
}));

authRouter.post('/logout', wrap(async (req, res) => {
  await destroySession(req.token);
  res.json({ ok: true });
}));
