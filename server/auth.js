// Auth: login, school registration, sessions, password hashing, subscriptions.
// All storage calls are async so the same code runs on SQLite (local) and Postgres (Vercel).
import crypto from 'node:crypto';
import { hashPassword, verifyPassword, publicUser } from '../shared/password.js';
import { getStore, getRecord, putRecord, listRecords, getMeta, setMeta } from './db.js';
import { createMfaChallenge, mfaRequired } from './mfa.js';
import { recordAudit } from './audit.js';

const SESSION_DAYS = 30;

export function hashToken(token) {
  return crypto.createHash('sha256').update(token).digest('hex');
}

export async function createSession(user) {
  const token = crypto.randomBytes(32).toString('base64url');
  const now = new Date();
  const expires = new Date(now.getTime() + SESSION_DAYS * 24 * 60 * 60 * 1000);
  const store = await getStore();
  await store.insertSession({
    tokenHash: hashToken(token), userId: user.id, schoolId: user.school_id ?? null,
    createdAt: now.toISOString(), expiresAt: expires.toISOString(),
  });
  return { token, expires_at: expires.toISOString() };
}

export async function userFromToken(token) {
  if (!token) return null;
  const store = await getStore();
  const row = await store.getSessionRow(hashToken(token));
  if (!row) return null;
  if (new Date(row.expires_at).getTime() < Date.now()) {
    await store.deleteSessionRow(hashToken(token));
    return null;
  }
  const user = await getRecord('users', row.user_id);
  if (!user || user.deleted_at) return null;
  return user;
}

export async function destroySession(token) {
  if (!token) return;
  const store = await getStore();
  await store.deleteSessionRow(hashToken(token));
}

export async function findUserByUsername(username) {
  const name = String(username || '').trim().toLowerCase();
  if (!name) return null;
  const users = await listRecords('users');
  return users.find((u) => !u.deleted_at && String(u.username || '').toLowerCase() === name) || null;
}

export async function login({ username, password }) {
  const user = await findUserByUsername(username);
  if (!user) {
    await recordAudit({ action: 'auth.login_failed', status: 'failed', details: { reason: 'unknown_user' } });
    return { error: 'Incorrect username or password.', status: 401 };
  }
  if (user.active === false) {
    await recordAudit({ user, action: 'auth.login_failed', status: 'failed', details: { reason: 'disabled' } });
    return { error: 'This account has been disabled.', status: 403 };
  }
  const ok = await verifyPassword(password, user);
  if (!ok) {
    await recordAudit({ user, action: 'auth.login_failed', status: 'failed', details: { reason: 'bad_password' } });
    return { error: 'Incorrect username or password.', status: 401 };
  }
  // Make sure the synced user record is visible to other devices.
  await putRecord('users', user);
  if (await mfaRequired(user)) {
    const challenge = await createMfaChallenge(user);
    await recordAudit({ user, action: 'auth.mfa_challenge', details: { method: 'totp' } });
    return { requires_mfa: true, challenge, status: 202 };
  }
  const session = await createSession(user);
  await recordAudit({ user, action: 'auth.login' });
  return { user: publicUser(user), token: session.token, expires_at: session.expires_at };
}

export async function registerSchool({ school_name, admin_name, username, password, phone, email }) {
  const cleanSchool = String(school_name || '').trim();
  const cleanUser = String(username || '').trim().toLowerCase();
  if (!cleanSchool) return { error: 'School name is required.', status: 400 };
  if (!cleanUser || cleanUser.length < 3) return { error: 'Username must be at least 3 characters.', status: 400 };
  if (!password || String(password).length < 6) return { error: 'Password must be at least 6 characters.', status: 400 };
  if (await findUserByUsername(cleanUser)) return { error: 'That username is already taken.', status: 409 };

  const ts = new Date().toISOString();
  const schoolId = crypto.randomUUID();
  const userId = crypto.randomUUID();
  const deviceId = crypto.randomUUID();

  const school = {
    id: schoolId, school_id: schoolId,
    name: cleanSchool, phone: phone || '', email: email || '',
    address: '', logo: null, motto: '', headteacher_name: admin_name || '',
    created_at: ts, updated_at: ts, deleted_at: null, device_id: deviceId,
  };
  await putRecord('schools', school);

  const pw = await hashPassword(password);
  const user = {
    id: userId, school_id: schoolId,
    name: admin_name || 'School Admin', username: cleanUser, role: 'school_admin',
    phone: phone || '', active: true,
    password_hash: pw.hash, password_salt: pw.salt, password_iterations: pw.iterations,
    created_at: ts, updated_at: ts, deleted_at: null, device_id: deviceId,
  };
  await putRecord('users', user);

  // New schools get a 14-day trial. Payment is checked monthly after that.
  const trialEnds = Date.now() + 14 * 24 * 60 * 60 * 1000;
  const store = await getStore();
  await store.upsertSubscription({ schoolId, status: 'trial', paidUntil: trialEnds, updatedAt: ts });

  const session = await createSession(user);
  await recordAudit({ user, schoolId, action: 'school.registered' });
  return { user: publicUser(user), token: session.token, expires_at: session.expires_at, school };
}

/**
 * Adopt a school that was created offline (on a device, no server account yet).
 * The client sends its local school + school-admin records; we keep the same ids
 * (so all its locally-created records keep matching school_id/user ids), verify the
 * records are new and the username is free, and open a normal 14-day trial + session.
 */
export async function adoptSchool({ school, user }) {
  const s = (school && typeof school === 'object') ? school : {};
  const u = (user && typeof user === 'object') ? user : {};
  const schoolId = String(s.id || '');
  const userId = String(u.id || '');
  if (!/^[A-Za-z0-9-]{8,100}$/.test(schoolId) || !/^[A-Za-z0-9-]{8,100}$/.test(userId)) return { error: 'Bad school id.', status: 400 };
  const cleanSchool = String(s.name || '').trim();
  const cleanUser = String(u.username || '').trim().toLowerCase();
  if (!cleanSchool) return { error: 'School name is required.', status: 400 };
  if (cleanUser.length < 3) return { error: 'Username must be at least 3 characters.', status: 400 };
  if (cleanUser === 'superadmin') return { error: 'That username is not allowed.', status: 400 };
  if (!/^[0-9a-f]{64}$/i.test(String(u.password_hash || '')) || !/^[0-9a-f]{32}$/i.test(String(u.password_salt || ''))) {
    return { error: 'A password is required.', status: 400 };
  }
  if (u.role && u.role !== 'school_admin') return { error: 'Only school admin accounts can be adopted.', status: 400 };
  if (u.school_id && u.school_id !== schoolId) return { error: 'School mismatch.', status: 400 };
  if (await getRecord('schools', schoolId) || await getRecord('users', userId)) {
    return { error: 'This school is already on the server.', status: 409 };
  }
  if (await findUserByUsername(cleanUser)) return { error: 'That username is already taken.', status: 409 };

  const ts = new Date().toISOString();
  const keep = (record, keys) => Object.fromEntries(keys.map((k) => [k, record[k]]).filter(([, v]) => v !== undefined));
  const schoolRec = {
    ...keep(s, ['phone', 'email', 'address', 'motto', 'logo', 'headteacher_name', 'headmaster_name']),
    id: schoolId, school_id: schoolId, name: cleanSchool,
    created_at: typeof s.created_at === 'string' ? s.created_at : ts, updated_at: ts, deleted_at: null,
    device_id: String(s.device_id || 'device').slice(0, 100),
  };
  const userRec = {
    ...keep(u, ['name', 'phone', 'active', 'password_iterations']),
    id: userId, school_id: schoolId, username: cleanUser, role: 'school_admin',
    password_hash: String(u.password_hash).toLowerCase(), password_salt: String(u.password_salt).toLowerCase(),
    password_iterations: Number(u.password_iterations) || 100000,
    created_at: typeof u.created_at === 'string' ? u.created_at : ts, updated_at: ts, deleted_at: null,
    device_id: String(u.device_id || 'device').slice(0, 100),
  };
  await putRecord('schools', schoolRec);
  await putRecord('users', userRec);

  const trialEnds = Date.now() + 14 * 24 * 60 * 60 * 1000;
  const store = await getStore();
  await store.upsertSubscription({ schoolId, status: 'trial', paidUntil: trialEnds, updatedAt: ts });

  const session = await createSession(userRec);
  await recordAudit({ user: userRec, schoolId, action: 'school.adopted' });
  return { user: publicUser(userRec), token: session.token, expires_at: session.expires_at, school: schoolRec };
}

export async function changePassword(user, { current_password, new_password }) {
  if (!new_password || String(new_password).length < 6) return { error: 'New password must be at least 6 characters.', status: 400 };
  const ok = await verifyPassword(current_password, user);
  if (!ok) return { error: 'Current password is incorrect.', status: 400 };
  const pw = await hashPassword(new_password);
  const updated = { ...user, password_hash: pw.hash, password_salt: pw.salt, password_iterations: pw.iterations, updated_at: new Date().toISOString() };
  await putRecord('users', updated);
  return { user: publicUser(updated) };
}

// ---------- Subscription helpers ----------

export async function getSubscription(schoolId) {
  const store = await getStore();
  const row = await store.getSubscriptionRow(schoolId);
  if (!row) return { school_id: schoolId, status: 'unpaid', paid_until: null, updated_at: null };
  return row;
}

export async function refreshSubscription(schoolId) {
  const sub = await getSubscription(schoolId);
  if (sub.status === 'active' && (!sub.paid_until || sub.paid_until <= Date.now())) {
    const store = await getStore();
    await store.upsertSubscription({ schoolId, status: 'unpaid', paidUntil: sub.paid_until, updatedAt: new Date().toISOString() });
    return getSubscription(schoolId);
  }
  return sub;
}

export async function activeSchools() {
  const store = await getStore();
  return store.allSubscriptions();
}

/**
 * Create the built-in "superadmin" account on first run.
 * The password comes from SUPERADMIN_PASSWORD, or is random and returned once so the
 * caller can print it (local server) or keep it in the function logs.
 */
export async function ensureSuperAdmin() {
  if (await getMeta('super_admin_created', false)) return { created: false };
  const users = (await listRecords('users')).filter((u) => !u.deleted_at && u.role === 'super_admin');
  if (users.length > 0) { await setMeta('super_admin_created', true); return { created: false }; }

  const password = process.env.SUPERADMIN_PASSWORD || crypto.randomBytes(9).toString('base64url');
  const ts = new Date().toISOString();
  const pw = await hashPassword(password);
  const user = {
    id: crypto.randomUUID(), school_id: null, name: 'Super Admin', username: 'superadmin', role: 'super_admin',
    phone: '', active: true, password_hash: pw.hash, password_salt: pw.salt, password_iterations: pw.iterations,
    created_at: ts, updated_at: ts, deleted_at: null, device_id: 'server',
  };
  await putRecord('users', user);
  await setMeta('super_admin_created', true);
  return { created: true, username: 'superadmin', password: process.env.SUPERADMIN_PASSWORD ? undefined : password };
}
