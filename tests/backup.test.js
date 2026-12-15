import { describe, it, expect } from 'vitest';
import {
  encryptBackup, decryptBackup, serializeBackup, parseBackup, BACKUP_MAGIC, BACKUP_VERSION,
} from '../src/sync/crypto.js';

const snapshot = {
  app: 'metportal',
  version: BACKUP_VERSION,
  exported_at: '2026-06-15T12:00:00.000Z',
  device_id: 'dev-1',
  tables: {
    students: [{ id: 'a', name: 'Kofi Mensah', guardian_phone: '+233244123456' }, { id: 'b', name: 'Ama Owusu' }],
    scores: [{ id: 's1', class_score: 60, exam_score: 80 }],
  },
};

describe('encrypted backup', () => {
  it('round-trips a backup with a passphrase', async () => {
    const encrypted = await encryptBackup(snapshot, 'correct horse battery staple');
    expect(encrypted.magic).toBe(BACKUP_MAGIC);
    expect(encrypted.version).toBe(BACKUP_VERSION);
    expect(encrypted.ciphertext).not.toContain('Kofi');
    const decrypted = await decryptBackup(encrypted, 'correct horse battery staple');
    expect(decrypted).toEqual(snapshot);
  });

  it('is randomized: encrypting twice gives different ciphertext', async () => {
    const a = await encryptBackup(snapshot, 'secret-pass');
    const b = await encryptBackup(snapshot, 'secret-pass');
    expect(a.ciphertext).not.toBe(b.ciphertext);
    expect(a.salt).not.toBe(b.salt);
    expect(a.iv).not.toBe(b.iv);
  });

  it('rejects the wrong passphrase', async () => {
    const encrypted = await encryptBackup(snapshot, 'right-passphrase');
    await expect(decryptBackup(encrypted, 'wrong-passphrase')).rejects.toThrow(/passphrase/i);
  });

  it('detects tampering', async () => {
    const encrypted = await encryptBackup(snapshot, 'right-passphrase');
    const tampered = { ...encrypted, ciphertext: encrypted.ciphertext.slice(0, -4) + (encrypted.ciphertext.endsWith('AAAA') ? 'BBBB' : 'AAAA') };
    await expect(decryptBackup(tampered, 'right-passphrase')).rejects.toThrow();
  });

  it('rejects empty passphrases', async () => {
    await expect(encryptBackup(snapshot, '')).rejects.toThrow(/passphrase/i);
    await expect(encryptBackup(snapshot, '   ')).rejects.toThrow(/passphrase/i);
  });

  it('serializes to text and parses back', async () => {
    const encrypted = await encryptBackup(snapshot, 'secret-pass');
    const text = serializeBackup(encrypted);
    expect(typeof text).toBe('string');
    expect(text).not.toContain('Kofi');
    const parsed = parseBackup(text);
    expect(parsed).toEqual(encrypted);
    const decrypted = await decryptBackup(parsed, 'secret-pass');
    expect(decrypted).toEqual(snapshot);
  });

  it('writes the METPORTAL markers', async () => {
    const encrypted = await encryptBackup(snapshot, 'secret-pass');
    expect(encrypted.app).toBe('metportal');
    expect(encrypted.magic).toBe(BACKUP_MAGIC);
    expect(BACKUP_MAGIC).toBe('MPBACKUP');
  });

  it('still restores backups made before the rename (legacy markers)', async () => {
    const encrypted = await encryptBackup(snapshot, 'secret-pass');
    const legacy = { ...encrypted, app: 'schoolportal', magic: 'SPBACKUP' };
    const parsed = parseBackup(serializeBackup(legacy));
    expect(parsed).toEqual(legacy);
    const decrypted = await decryptBackup(parsed, 'secret-pass');
    expect(decrypted).toEqual(snapshot);
  });

  it('rejects files that are not backups or carry unknown markers', () => {
    expect(() => parseBackup('not json at all')).toThrow(/METPORTAL backup/);
    expect(() => parseBackup(JSON.stringify({ magic: 'MPBACKUP', app: 'otherapp' }))).toThrow(/METPORTAL backup/);
    expect(() => parseBackup(JSON.stringify({ magic: 'NOPE', app: 'metportal' }))).toThrow(/METPORTAL backup/);
  });

  it('rejects files that are not backups', () => {
    expect(() => parseBackup('not json at all')).toThrow(/backup/i);
    expect(() => parseBackup(JSON.stringify({ hello: 'world' }))).toThrow(/backup/i);
    expect(() => parseBackup(JSON.stringify({ app: 'somethingelse', magic: BACKUP_MAGIC }))).toThrow(/backup/i);
  });

  it('rejects a backup from a newer format version', async () => {
    const encrypted = await encryptBackup(snapshot, 'secret-pass');
    expect(() => parseBackup(serializeBackup({ ...encrypted, version: BACKUP_VERSION + 1 }))).toThrow(/version/i);
  });
});
