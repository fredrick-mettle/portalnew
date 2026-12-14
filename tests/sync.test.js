import { describe, it, expect } from 'vitest';
import { mergeRecord, mergeRecords, lastWriteWins, isNewer, indexRecords } from '../src/sync/merge.js';
import { canSync, tablesForUser, scopeRecords } from '../src/sync/scope.js';

const base = {
  id: 'r1', school_id: 'sch1', created_at: '2026-01-01T00:00:00.000Z',
  updated_at: '2026-01-01T00:00:00.000Z', deleted_at: null, device_id: 'devA',
};

describe('last-write-wins merge', () => {
  it('keeps the newer record by updated_at', () => {
    const local = { ...base, updated_at: '2026-01-02T00:00:00.000Z', name: 'local' };
    const remote = { ...base, updated_at: '2026-01-03T00:00:00.000Z', name: 'remote' };
    expect(mergeRecord(local, remote).record.name).toBe('remote');
    expect(mergeRecord(local, remote).winner).toBe('remote');
    expect(mergeRecord(remote, local).record.name).toBe('remote');
    expect(mergeRecord(remote, local).winner).toBe('local'); // "local" argument is the newer record here
  });

  it('prefers local when timestamps are equal (no conflict)', () => {
    const local = { ...base, name: 'local' };
    const remote = { ...base, name: 'remote' };
    const result = mergeRecord(local, remote);
    expect(result.winner).toBe('local');
    expect(result.conflict).toBe(false);
  });

  it('reports a conflict when both sides changed differently since the common ancestor', () => {
    const common = { ...base, updated_at: '2026-01-01T00:00:00.000Z', name: 'orig' };
    const local = { ...base, updated_at: '2026-01-03T00:00:00.000Z', name: 'local' };
    const remote = { ...base, updated_at: '2026-01-02T00:00:00.000Z', name: 'remote' };
    const result = mergeRecord(local, remote, common);
    expect(result.winner).toBe('local'); // newer timestamp wins
    expect(result.record.name).toBe('local');
    expect(result.conflict).toBe(true); // but the other edit is still logged
    expect(result.loser.name).toBe('remote');
  });

  it('does not report a conflict when remote changed but local did not', () => {
    const common = { ...base, updated_at: '2026-01-01T00:00:00.000Z', name: 'orig' };
    const local = { ...common }; // unchanged
    const remote = { ...base, updated_at: '2026-01-02T00:00:00.000Z', name: 'remote' };
    const result = mergeRecord(local, remote, common);
    expect(result.winner).toBe('remote');
    expect(result.conflict).toBe(false);
  });

  it('propagates deletions that are newer than local edits', () => {
    const local = { ...base, updated_at: '2026-01-02T00:00:00.000Z', name: 'local' };
    const remote = { ...base, updated_at: '2026-01-05T00:00:00.000Z', deleted_at: '2026-01-05T00:00:00.000Z', name: 'local' };
    const result = mergeRecord(local, remote);
    expect(result.winner).toBe('remote');
    expect(result.record.deleted_at).toBe('2026-01-05T00:00:00.000Z');
  });

  it('keeps a local edit that is newer than a remote deletion', () => {
    const local = { ...base, updated_at: '2026-01-06T00:00:00.000Z', name: 'restored' };
    const remote = { ...base, updated_at: '2026-01-05T00:00:00.000Z', deleted_at: '2026-01-05T00:00:00.000Z' };
    const result = mergeRecord(local, remote);
    expect(result.winner).toBe('local');
    expect(result.record.deleted_at).toBeNull();
  });

  it('handles missing sides', () => {
    expect(mergeRecord(null, base).winner).toBe('remote');
    expect(mergeRecord(base, null).winner).toBe('local');
    expect(mergeRecord(null, null)).toBeNull();
  });

  it('isNewer compares ISO timestamps', () => {
    expect(isNewer('2026-01-02T00:00:00.000Z', '2026-01-01T00:00:00.000Z')).toBe(true);
    expect(isNewer('2026-01-01T00:00:00.000Z', '2026-01-02T00:00:00.000Z')).toBe(false);
    expect(isNewer(null, '2026-01-01T00:00:00.000Z')).toBe(false);
  });
});

describe('mergeRecords (bulk)', () => {
  it('merges remote records into local and reports changes and conflicts', () => {
    const local = {
      a: { ...base, id: 'a', updated_at: '2026-01-02T00:00:00.000Z', name: 'local a' },
      b: { ...base, id: 'b', updated_at: '2026-01-05T00:00:00.000Z', name: 'local b' },
      c: { ...base, id: 'c', updated_at: '2026-01-01T00:00:00.000Z', name: 'c' },
    };
    const remote = [
      { ...base, id: 'a', updated_at: '2026-01-03T00:00:00.000Z', name: 'remote a' }, // remote newer
      { ...base, id: 'b', updated_at: '2026-01-04T00:00:00.000Z', name: 'remote b' }, // local newer
      { ...base, id: 'd', updated_at: '2026-01-01T00:00:00.000Z', name: 'new d' },    // only remote
    ];
    const result = mergeRecords(local, remote);
    expect(result.apply.map((r) => r.id).sort()).toEqual(['a', 'd']);
    expect(result.apply.find((r) => r.id === 'a').name).toBe('remote a');
    expect(result.push.map((r) => r.id).sort()).toEqual(['b', 'c']); // b is newer locally, c was never on the server
    expect(result.push.find((r) => r.id === 'b').name).toBe('local b');
  });

  it('does not push records that are identical to the server copy', () => {
    const same = { ...base, id: 'a', name: 'same' };
    const result = mergeRecords({ a: same }, [same]);
    expect(result.apply).toEqual([]);
    expect(result.push).toEqual([]);
  });

  it('pushes local-only records that have never synced', () => {
    const local = { x: { ...base, id: 'x', name: 'only local' } };
    const result = mergeRecords(local, []);
    expect(result.push.map((r) => r.id)).toEqual(['x']);
  });

  it('logs a conflict for both-sides-changed records, with the winner applied', () => {
    const common = { ...base, id: 'a', updated_at: '2026-01-01T00:00:00.000Z', name: 'orig' };
    const local = { a: { ...base, id: 'a', updated_at: '2026-01-02T00:00:00.000Z', name: 'local' } };
    const remote = [{ ...base, id: 'a', updated_at: '2026-01-03T00:00:00.000Z', name: 'remote' }];
    const result = mergeRecords(local, remote, { table: 'students', baseById: { a: common } });
    expect(result.apply.find((r) => r.id === 'a').name).toBe('remote');
    expect(result.push).toEqual([]);
    expect(result.conflicts).toHaveLength(1);
    expect(result.conflicts[0]).toMatchObject({ table: 'students', record_id: 'a', winner: 'remote', local: { name: 'local' }, resolved: { name: 'remote' } });
    expect(result.conflicts[0].remote.name).toBe('remote');
  });

  it('lastWriteWins picks the newest from a list', () => {
    const list = [
      { id: '1', updated_at: '2026-01-01T00:00:00.000Z' },
      { id: '1', updated_at: '2026-01-05T00:00:00.000Z' },
      { id: '1', updated_at: '2026-01-03T00:00:00.000Z' },
    ];
    expect(lastWriteWins(list).updated_at).toBe('2026-01-05T00:00:00.000Z');
    expect(indexRecords(list).get('1').updated_at).toBe('2026-01-01T00:00:00.000Z'); // first occurrence wins
  });
});

describe('sync scope and permissions', () => {
  const users = [
    { id: 'u1', role: 'school_admin', school_id: 's1' },
    { id: 'u2', role: 'class_teacher', school_id: 's1' },
    { id: 'u3', role: 'super_admin', school_id: null },
  ];
  it('only allows users with a school, or the super admin, to sync', () => {
    expect(canSync(users[0])).toBe(true);
    expect(canSync(users[1])).toBe(true);
    expect(canSync({ id: 'x', role: 'super_admin', school_id: null })).toBe(true);
    expect(canSync({ id: 'x', role: 'class_teacher', school_id: null })).toBe(false);
    expect(canSync(null)).toBe(false);
  });
  it('gives teachers their own tables only', () => {
    const teacherTables = tablesForUser({ id: 'u2', role: 'class_teacher' });
    expect(teacherTables).toContain('scoreEntries');
    expect(teacherTables).toContain('attendance');
    expect(teacherTables).not.toContain('payments');
    expect(teacherTables).toContain('users'); // names only; password hashes are redacted by the server
    const adminTables = tablesForUser({ id: 'u1', role: 'school_admin' });
    expect(adminTables).toContain('payments');
    expect(adminTables).toContain('users');
    expect(tablesForUser({ id: 'u1', role: 'accountant' })).not.toContain('scoreEntries');
  });
  it('scopes records by school id', () => {
    const records = [
      { id: 'a', school_id: 's1' },
      { id: 'b', school_id: 's2' },
      { id: 'c', school_id: null },
    ];
    expect(scopeRecords(records, { id: 'u1', role: 'school_admin', school_id: 's1' }).map((r) => r.id)).toEqual(['a', 'c']);
    expect(scopeRecords(records, { id: 'u3', role: 'super_admin', school_id: null }).map((r) => r.id)).toEqual(['a', 'b', 'c']);
  });
});
