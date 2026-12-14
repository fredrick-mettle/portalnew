// Reset this device: erases everything stored locally — records, outbox, conflicts and
// cached logins/meta — and hands out a fresh device id afterwards. The server is not
// involved at all, and the local database stays usable so the device can sign in again.
import { describe, it, expect, beforeAll } from 'vitest';
import 'fake-indexeddb/auto';

let db; let repo; let demo; let firstDeviceId;

beforeAll(async () => {
  ({ db } = await import('../src/db/db.js'));
  await db.open();
  for (const t of db.tables) await t.clear();
  repo = await import('../src/db/repo.js');
  demo = await import('../src/db/demo.js');
});

describe('resetLocalDevice', () => {
  it('erases every local table, the outbox, the conflict log and all meta values', async () => {
    // A device full of old data: a demo school, queued changes, conflicts and cached logins.
    const { school, user } = await demo.createDemoSchool();
    await db.outbox.add({ table: 'students', record_id: 'old-row', op: 'put', created_at: new Date().toISOString() });
    await db.conflicts.add({ table: 'students', record_id: 'old-row', winner: 'remote', local: null, remote: null, resolved_at: new Date().toISOString(), note: 'old' });
    await repo.setMeta('session', { token: 'old-token', user: { id: user.id }, school, username: user.username });
    await repo.setMeta('active_user_id', user.id);
    await repo.setMeta(`token:${user.id}`, 'old-token');
    await repo.setMeta('sync_cursor', 42);
    await repo.setMeta('last_sync_at', new Date().toISOString());
    await repo.setMeta('subscription', { status: 'trial' });
    expect((await db.students.count())).toBeGreaterThan(5);
    firstDeviceId = await repo.getDeviceId();

    await repo.resetLocalDevice();

    for (const table of db.tables) {
      expect(await table.count(), `${table.name} should be empty`).toBe(0);
    }
    expect(await repo.getMeta('session', null)).toBe(null);
    expect(await repo.getMeta('sync_cursor', 0)).toBe(0);
    expect(await repo.getMeta('last_sync_at', null)).toBe(null);
    expect(await repo.getMeta('subscription', null)).toBe(null);
    expect(await repo.getMeta(`token:${user.id}`, null)).toBe(null);
    expect(await repo.getMeta('demo_school_id', null)).toBe(null);
  });

  it('gives the device a fresh identity and leaves the database usable', async () => {
    // The reset erased the old device id from meta; the next request mints a new one.
    expect(await repo.getMeta('device_id', null)).toBe(null);
    const newDeviceId = await repo.getDeviceId();
    expect(newDeviceId).toMatch(/^dev_/);
    expect(newDeviceId).not.toBe(firstDeviceId);

    // ...and normal work continues: new records are saved and queued like on a new device.
    const rec = await repo.create('students', 'school-1', { name: 'New Student' });
    expect((await db.students.toArray()).map((s) => s.name)).toEqual(['New Student']);
    expect(rec.device_id).toBe(newDeviceId);
    const queued = await db.outbox.toArray();
    expect(queued.length).toBe(1);
    expect(queued[0]).toMatchObject({ table: 'students', record_id: rec.id });
  });

  it('can be run twice in a row without errors', async () => {
    await repo.resetLocalDevice();
    await repo.resetLocalDevice();
    for (const table of db.tables) {
      expect(await table.count()).toBe(0);
    }
  });
});
