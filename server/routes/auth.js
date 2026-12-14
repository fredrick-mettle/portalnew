import { Router } from 'express';
import { login, registerSchool, adoptSchool, changePassword, destroySession, refreshSubscription } from '../auth.js';
import { publicUser } from '../../shared/password.js';
import { requireAuth, wrap } from '../middleware.js';
import { getRecord } from '../db.js';

export const authRouter = Router();

authRouter.post('/login', wrap(async (req, res) => {
  const result = await login(req.body || {});
  if (result.error) return res.status(result.status).json({ error: result.error });
  const school = result.user.school_id ? await getRecord('schools', result.user.school_id) : null;
  const subscription = result.user.school_id ? await refreshSubscription(result.user.school_id) : null;
  res.json({ ...result, school, subscription });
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
  res.json(result);
}));

authRouter.post('/logout', wrap(async (req, res) => {
  await destroySession(req.token);
  res.json({ ok: true });
}));
