// Password hashing shared by the browser (offline login) and the Node server.
// PBKDF2-SHA256 via WebCrypto, hex encoded. Works in browsers and Node 22+.
export const PBKDF2_ITERATIONS = 100000;

const encoder = new TextEncoder();

function toHex(bytes) {
  return [...new Uint8Array(bytes)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

function fromHex(hex) {
  const out = new Uint8Array(hex.length / 2);
  for (let i = 0; i < out.length; i++) out[i] = parseInt(hex.substr(i * 2, 2), 16);
  return out;
}

export function randomHex(byteLength = 16) {
  const bytes = new Uint8Array(byteLength);
  crypto.getRandomValues(bytes);
  return toHex(bytes);
}

/** Returns { hash, salt, iterations } — store all three on the user record. */
export async function hashPassword(password, salt = null, iterations = PBKDF2_ITERATIONS) {
  const useSalt = salt || randomHex(16);
  const keyMaterial = await crypto.subtle.importKey('raw', encoder.encode(String(password)), 'PBKDF2', false, ['deriveBits']);
  const bits = await crypto.subtle.deriveBits(
    { name: 'PBKDF2', salt: fromHex(useSalt), iterations, hash: 'SHA-256' },
    keyMaterial,
    256,
  );
  return { hash: toHex(bits), salt: useSalt, iterations };
}

/** Constant-time-ish comparison of two hex strings. */
export function safeEqual(a, b) {
  const sa = String(a || '');
  const sb = String(b || '');
  if (sa.length !== sb.length) return false;
  let diff = 0;
  for (let i = 0; i < sa.length; i++) diff |= sa.charCodeAt(i) ^ sb.charCodeAt(i);
  return diff === 0;
}

export async function verifyPassword(password, user) {
  if (!user || !user.password_hash || !user.password_salt) return false;
  const { hash } = await hashPassword(password, user.password_salt, user.password_iterations || PBKDF2_ITERATIONS);
  return safeEqual(hash, user.password_hash);
}

/** Fields that must never leave the server or be synced to other schools. */
export function publicUser(user) {
  if (!user) return null;
  const { password_hash, password_salt, password_iterations, ...safe } = user;
  return safe;
}
