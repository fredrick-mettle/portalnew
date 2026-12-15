// Encrypted backup format: AES-GCM with a passphrase-derived key (PBKDF2-SHA256).
// Uses WebCrypto (browser) and Node's globalThis.crypto (tests, Node 22+).

export const BACKUP_MAGIC = 'MPBACKUP';
// Backups written before the app was renamed to METPORTAL carry these markers;
// they still restore fine, so validation accepts them alongside the current ones.
const LEGACY_MAGICS = ['SPBACKUP'];
const LEGACY_APPS = ['schoolportal'];
const KNOWN_MAGICS = [BACKUP_MAGIC, ...LEGACY_MAGICS];
const KNOWN_APPS = ['metportal', ...LEGACY_APPS];
export const BACKUP_VERSION = 1;
const PBKDF2_ITERATIONS = 210000;

const encoder = new TextEncoder();
const decoder = new TextDecoder();

function toBase64(bytes) {
  if (typeof Buffer !== 'undefined') return Buffer.from(bytes).toString('base64');
  let binary = '';
  for (; bytes.length > 0; bytes = bytes.subarray(8192)) {
    binary += String.fromCharCode.apply(null, bytes.subarray(0, 8192));
  }
  return btoa(binary);
}

function fromBase64(text) {
  if (typeof Buffer !== 'undefined') return new Uint8Array(Buffer.from(text, 'base64'));
  const binary = atob(text);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
  return bytes;
}

async function deriveKey(passphrase, salt, iterations, usage) {
  const keyMaterial = await crypto.subtle.importKey('raw', encoder.encode(passphrase), 'PBKDF2', false, ['deriveKey']);
  return crypto.subtle.deriveKey(
    { name: 'PBKDF2', salt, iterations, hash: 'SHA-256' },
    keyMaterial,
    { name: 'AES-GCM', length: 256 },
    false,
    [usage],
  );
}

/** Encrypt a plain snapshot object into a backup envelope (all binary parts base64). */
export async function encryptBackup(snapshot, passphrase) {
  if (!passphrase || String(passphrase).trim().length < 4) {
    throw new Error('Enter a passphrase of at least 4 characters.');
  }
  const salt = crypto.getRandomValues(new Uint8Array(16));
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const key = await deriveKey(String(passphrase), salt, PBKDF2_ITERATIONS, 'encrypt');
  const plaintext = encoder.encode(JSON.stringify(snapshot));
  const cipher = await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, key, plaintext);
  return {
    app: 'metportal',
    magic: BACKUP_MAGIC,
    version: BACKUP_VERSION,
    algorithm: 'AES-256-GCM',
    kdf: 'PBKDF2-SHA256',
    iterations: PBKDF2_ITERATIONS,
    salt: toBase64(salt),
    iv: toBase64(iv),
    ciphertext: toBase64(new Uint8Array(cipher)),
    created_at: new Date().toISOString(),
  };
}

/** Decrypt a backup envelope. Throws a friendly error on wrong passphrase or bad data. */
export async function decryptBackup(envelope, passphrase) {
  if (!envelope || !KNOWN_MAGICS.includes(envelope.magic)) throw new Error('This file is not a METPORTAL backup.');
  if ((envelope.version || 0) > BACKUP_VERSION) throw new Error('This backup was made by a newer version of the app.');
  const salt = fromBase64(envelope.salt);
  const iv = fromBase64(envelope.iv);
  const key = await deriveKey(String(passphrase), salt, Number(envelope.iterations) || PBKDF2_ITERATIONS, 'decrypt');
  let plain;
  try {
    plain = await crypto.subtle.decrypt({ name: 'AES-GCM', iv }, key, fromBase64(envelope.ciphertext));
  } catch {
    throw new Error('Could not decrypt the backup. Check the passphrase and try again.');
  }
  const snapshot = JSON.parse(decoder.decode(plain));
  if (!snapshot || typeof snapshot !== 'object' || !snapshot.tables) throw new Error('The backup content is not valid.');
  return snapshot;
}

export function serializeBackup(envelope) {
  return JSON.stringify(envelope);
}

export function parseBackup(text) {
  let obj;
  try {
    obj = JSON.parse(String(text));
  } catch {
    throw new Error('This file is not a valid METPORTAL backup.');
  }
  if (!obj || !KNOWN_MAGICS.includes(obj.magic) || !KNOWN_APPS.includes(obj.app)) throw new Error('This file is not a valid METPORTAL backup.');
  if ((obj.version || 0) > BACKUP_VERSION) throw new Error('This backup was made by a newer version of the app.');
  return obj;
}
