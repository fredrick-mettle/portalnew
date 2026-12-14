// Auth: login, school registration, sessions, password hashing.
import crypto from 'node:crypto';
import { hashPassword, verifyPassword, publicUser } from '../shared/password.js';
import { db, getRecord, putRecord, listRecords, getMeta, setMeta } from './db.js';

const SESSION_DAYS = 30;

export function hashToken(token) {
  return crypto.createHash('sha256').update(token).digest('hex');
}

export function createSession(user) {
  const token = crypto.randomBytes(32).toString('base64url');
  const now = new Date();
  const expires = new Date(now.getTime() + SESSION_DAYS * 24 * 60 * 60 * 1000);
  db.prepare('INSERT INTO sessions (token_hash, user_id, school_id, created_at, expires_at) VALUES (?, ?, ?, ?, ?)')
    .run(hashToken(token), user.id, user.school_id ?? null, now.toISOString(), expires.toISOString());
  return { token, expires_at: expires.toISOString() };
}

export function userFromToken(token) {
  if (!token) return null;
  const row = db.prepare('SELECT user_id, expires_at FROM sessions WHERE token_hash = ?').get(hashToken(token));
  if (!row) return null;
  if (new Date(row.expires_at).getTime() < Date.now()) {
    db.prepare('DELETE FROM sessions WHERE token_hash = ?').run(hashToken(token));
    return null;
  }
  const user = getRecord('users', row.user_id);
  if (!user || user.deleted_at) return null;
  return user;
}

export function destroySession(token) {
  if (!token) return;
  db.prepare('DELETE FROM sessions WHERE token_hash = ?').run(hashToken(token));
}

export function findUserByUsername(username) {
  const name = String(username || '').trim().toLowerCase();
  if (!name) return null;
  const users = listRecords('users');
  return users.find((u) => !u.deleted_at && String(u.username || '').toLowerCase() === name) || null;
}

export async function login({ username, password }) {
  const user = findUserByUsername(username);
  if (!user) return { error: 'Incorrect username or password.', status: 401 };
  if (user.active === false) return { error: 'This account has been disabled.', status: 403 };
  const ok = await verifyPassword(password, user);
  if (!ok) return { error: 'Incorrect username or password.', status: 401 };
  // Make sure the synced user record is visible to other devices.
  putRecord('users', user);
  const session = createSession(user);
  return { user: publicUser(user), token: session.token, expires_at: session.expires_at };
}

export async function registerSchool({ school_name, admin_name, username, password, phone, email }) {
  const cleanSchool = String(school_name || '').trim();
  const cleanUser = String(username || '').trim().toLowerCase();
  if (!cleanSchool) return { error: 'School name is required.', status: 400 };
  if (!cleanUser || cleanUser.length < 3) return { error: 'Username must be at least 3 characters.', status: 400 };
  if (!password || String(password).length < 6) return { error: 'Password must be at least 6 characters.', status: 400 };
  if (findUserByUsername(cleanUser)) return { error: 'That username is already taken.', status: 409 };

  const ts = new Date().toISOString();
  const schoolId = crypto.randomUUID();
  const userId = crypto.randomUUID();
  const deviceId = crypto.randomUUID();

  const school = {
    id: schoolId, school_id: schoolId,
    name: cleanSchool, phone: phone || '', email: email || '',
    address: '', logo: null, motto: '', headmaster_name: admin_name || '',
    created_at: ts, updated_at: ts, deleted_at: null, device_id: deviceId,
  };
  putRecord('schools', school);

  const pw = await hashPassword(password);
  const user = {
    id: userId, school_id: schoolId,
    name: admin_name || 'School Admin', username: cleanUser, role: 'school_admin',
    phone: phone || '', active: true,
    password_hash: pw.hash, password_salt: pw.salt, password_iterations: pw.iterations,
    created_at: ts, updated_at: ts, deleted_at: null, device_id: deviceId,
  };
  putRecord('users', user);

  // New schools get a 14-day trial. Payment is checked monthly after that.
  const trialEnds = Date.now() + 14 * 24 * 60 * 60 * 1000;
  db.prepare(`INSERT INTO subscriptions (school_id, status, paid_until, updated_at) VALUES (?, 'trial', ?, ?)
              ON CONFLICT(school_id) DO UPDATE SET status = 'trial', paid_until = excluded.paid_until, updated_at = excluded.updated_at`)
    .run(schoolId, trialEnds, ts);

  const session = createSession(user);
  return { user: publicUser(user), token: session.token, expires_at: session.expires_at, school };
}

export async function changePassword(user, { current_password, new_password }) {
  if (!new_password || String(new_password).length < 6) return { error: 'New password must be at least 6 characters.', status: 400 };
  const ok = await verifyPassword(current_password, user);
  if (!ok) return { error: 'Current password is incorrect.', status: 400 };
  const pw = await hashPassword(new_password);
  const updated = { ...user, password_hash: pw.hash, password_salt: pw.salt, password_iterations: pw.iterations, updated_at: new Date().toISOString() };
  putRecord('users', updated);
  return { user: publicUser(updated) };
}

// ---------- Subscription helpers ----------

export function getSubscription(schoolId) {
  const row = db.prepare('SELECT school_id, status, paid_until, updated_at FROM subscriptions WHERE school_id = ?').get(schoolId);
  if (!row) return { school_id: schoolId, status: 'unpaid', paid_until: null, updated_at: null };
  return row;
}

export function refreshSubscription(schoolId) {
  const sub = getSubscription(schoolId);
  if (sub.status === 'active' && (!sub.paid_until || sub.paid_until <= Date.now())) {
    const ts = new Date().toISOString();
    db.prepare("UPDATE subscriptions SET status = 'unpaid', updated_at = ? WHERE school_id = ?").run(ts, schoolId);
    return getSubscription(schoolId);
  }
  return sub;
}

export function activeSchools() {
  return db.prepare('SELECT school_id, status, paid_until, updated_at FROM subscriptions').all();
}

export function ensureSuperAdmin() {
  const existing = getMeta('super_admin_created', false);
  if (existing) return;
  const users = listRecords('users').filter((u) => !u.deleted_at && u.role === 'super_admin');
  if (users.length > 0) { setMeta('super_admin_created', true); return; }
  // Created on first run with a random password printed once to the server console
  // (or SUPERADMIN_PASSWORD if you set it in the environment).
  const password = process.env.SUPERADMIN_PASSWORD || crypto.randomBytes(9).toString('base64url');
  const ts = new Date().toISOString();
  const user = {
    id: crypto.randomUUID(), school_id: null, name: 'Super Admin', username: 'superadmin', role: 'super_admin',
    phone: '', active: true, password_hash: '', password_salt: '', password_iterations: 100000,
    created_at: ts, updated_at: ts, deleted_at: null, device_id: 'server',
  };
  hashPassword(password).then((pw) => {
    Object.assign(user, { password_hash: pw.hash, password_salt: pw.salt, password_iterations: pw.iterations });
    putRecord('users', user);
    setMeta('super_admin_created', true);
    console.log(`\n[SchoolPortal] Super Admin account created: username "superadmin", password "${password}"\n(Change it after first sign-in. This is shown only once.)\n`);
  });
}
