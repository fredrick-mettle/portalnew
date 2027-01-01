// Authenticator-app (RFC 6238 TOTP) helpers for administrator accounts.
// Secrets and login challenges live in server_meta, never in synced user records.
import crypto from 'node:crypto';
import { getMeta, setMeta, getRecord, putRecord } from './db.js';

export const MFA_ADMIN_ROLES = ['super_admin', 'school_admin', 'headteacher'];
const STEP = 30;
const DIGITS = 6;
const CHALLENGE_MS = 5 * 60 * 1000;
const MAX_ATTEMPTS = 5;

function hash(value) {
  return crypto.createHash('sha256').update(String(value)).digest('hex');
}

function stateKey(userId) { return `mfa:${userId}`; }
function pendingKey(userId) { return `mfa_pending:${userId}`; }
function challengeKey(token) { return `mfa_challenge:${hash(token)}`; }

export function isMfaAdmin(user) {
  return Boolean(user && MFA_ADMIN_ROLES.includes(user.role));
}

export function base32Encode(buffer) {
  const alphabet = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';
  let bits = 0;
  let value = 0;
  let out = '';
  for (const byte of buffer) {
    value = (value << 8) | byte;
    bits += 8;
    while (bits >= 5) {
      out += alphabet[(value >>> (bits - 5)) & 31];
      bits -= 5;
    }
  }
  if (bits > 0) out += alphabet[(value << (5 - bits)) & 31];
  return out;
}

export function base32Decode(input) {
  const alphabet = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';
  const clean = String(input || '').toUpperCase().replace(/[^A-Z2-7]/g, '');
  let bits = 0;
  let value = 0;
  const out = [];
  for (const char of clean) {
    value = (value << 5) | alphabet.indexOf(char);
    bits += 5;
    if (bits >= 8) {
      out.push((value >>> (bits - 8)) & 255);
      bits -= 8;
    }
  }
  return Uint8Array.from(out);
}

/** Generate a 6-digit TOTP for a particular timestamp (exported for deterministic tests). */
export function totp(secret, at = Date.now()) {
  const counter = Math.floor(at / 1000 / STEP);
  const buffer = Buffer.alloc(8);
  buffer.writeBigUInt64BE(BigInt(counter));
  const key = base32Decode(secret);
  const digest = crypto.createHmac('sha1', key).update(buffer).digest();
  const offset = digest[digest.length - 1] & 0x0f;
  const binary = ((digest[offset] & 0x7f) << 24)
    | ((digest[offset + 1] & 0xff) << 16)
    | ((digest[offset + 2] & 0xff) << 8)
    | (digest[offset + 3] & 0xff);
  return String(binary % (10 ** DIGITS)).padStart(DIGITS, '0');
}

export function verifyTotp(secret, code, at = Date.now()) {
  const clean = String(code || '').trim();
  if (!secret || !/^\d{6}$/.test(clean)) return false;
  // Allow one 30-second step of clock drift in either direction.
  return [-STEP, 0, STEP].some((offset) => {
    const expected = totp(secret, at + offset * 1000);
    const a = Buffer.from(clean);
    const b = Buffer.from(expected);
    return a.length === b.length && crypto.timingSafeEqual(a, b);
  });
}

export async function getMfaState(user) {
  if (!user?.id) return null;
  return await getMeta(stateKey(user.id), null);
}

export async function mfaRequired(user) {
  if (!isMfaAdmin(user)) return false;
  const state = await getMfaState(user);
  // The synced flag is only a UI hint. A challenge is possible only when the server
  // actually has both an enabled state and a secret to verify against.
  return Boolean(state?.enabled && state.secret);
}

export async function mfaStatus(user) {
  const state = await getMfaState(user);
  return {
    admin: isMfaAdmin(user),
    enabled: Boolean(state?.enabled && state?.secret),
    configured: Boolean(state?.secret),
  };
}

export async function createMfaChallenge(user) {
  const token = crypto.randomBytes(32).toString('base64url');
  const now = Date.now();
  await setMeta(challengeKey(token), {
    user_id: user.id,
    expires_at: new Date(now + CHALLENGE_MS).toISOString(),
    attempts: 0,
  });
  return token;
}

export async function verifyMfaChallenge(token, code) {
  if (!token) return { error: 'The two-factor sign-in challenge is missing.', status: 400 };
  const key = challengeKey(token);
  const challenge = await getMeta(key, null);
  if (!challenge || Date.parse(challenge.expires_at) < Date.now()) {
    await setMeta(key, null);
    return { error: 'The two-factor sign-in challenge expired. Sign in with your password again.', status: 401 };
  }
  if ((challenge.attempts || 0) >= MAX_ATTEMPTS) {
    await setMeta(key, null);
    return { error: 'Too many incorrect codes. Sign in with your password again.', status: 429 };
  }
  const user = await getRecord('users', challenge.user_id);
  const state = user ? await getMfaState(user) : null;
  if (!user || user.deleted_at || user.active === false || !state?.enabled || !state.secret) {
    return { error: 'Two-factor sign-in is not available for this account.', status: 401 };
  }
  if (!verifyTotp(state.secret, code)) {
    const attempts = (challenge.attempts || 0) + 1;
    if (attempts >= MAX_ATTEMPTS) await setMeta(key, null);
    else await setMeta(key, { ...challenge, attempts });
    return { error: 'Incorrect authenticator code. Try again.', status: 401 };
  }
  await setMeta(key, null);
  return { user, state };
}

export async function beginMfaSetup(user) {
  if (!isMfaAdmin(user)) return { error: 'Two-factor authentication is only available for administrator accounts.', status: 403 };
  const secret = base32Encode(crypto.randomBytes(20));
  const ts = new Date().toISOString();
  await setMeta(pendingKey(user.id), { secret, created_at: ts });
  const account = encodeURIComponent(`METPORTAL:${user.username || user.id}`);
  const otpauthUrl = `otpauth://totp/${account}?secret=${encodeURIComponent(secret)}&issuer=METPORTAL&algorithm=SHA1&digits=${DIGITS}&period=${STEP}`;
  return { secret, otpauth_url: otpauthUrl, period: STEP, digits: DIGITS };
}

export async function enableMfa(user, code) {
  if (!isMfaAdmin(user)) return { error: 'Two-factor authentication is only available for administrator accounts.', status: 403 };
  const pending = await getMeta(pendingKey(user.id), null);
  if (!pending?.secret) return { error: 'Generate an authenticator setup key first.', status: 400 };
  if (!verifyTotp(pending.secret, code)) return { error: 'That code does not match the authenticator app. Check the time and try again.', status: 400 };
  const ts = new Date().toISOString();
  await setMeta(stateKey(user.id), { secret: pending.secret, enabled: true, enabled_at: ts });
  await setMeta(pendingKey(user.id), null);
  const updated = { ...user, mfa_enabled: true, mfa_enabled_at: ts, updated_at: ts };
  await putRecord('users', updated);
  return { user: updated };
}

export async function disableMfa(user, code) {
  if (!isMfaAdmin(user)) return { error: 'Two-factor authentication is only available for administrator accounts.', status: 403 };
  const state = await getMfaState(user);
  if (!state?.enabled || !state.secret) return { error: 'Two-factor authentication is not enabled.', status: 400 };
  if (!verifyTotp(state.secret, code)) return { error: 'Enter a current authenticator code to disable 2FA.', status: 400 };
  const ts = new Date().toISOString();
  await setMeta(stateKey(user.id), null);
  await setMeta(pendingKey(user.id), null);
  const updated = { ...user, mfa_enabled: false, mfa_enabled_at: null, updated_at: ts };
  await putRecord('users', updated);
  return { user: updated };
}
