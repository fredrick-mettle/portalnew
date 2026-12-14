// Last-write-wins merge logic. Pure functions, no database access.

export function isNewer(a, b) {
  if (!a || !b) return false;
  return new Date(a).getTime() > new Date(b).getTime();
}

/** Compare two records ignoring transient metadata. */
export function sameContent(a, b) {
  if (!a || !b) return a === b;
  const strip = ({ updated_at, ...rest }) => rest;
  return JSON.stringify(sortKeys(strip(a))) === JSON.stringify(sortKeys(strip(b)));
}

function sortKeys(value) {
  if (Array.isArray(value)) return value.map(sortKeys);
  if (value && typeof value === 'object') {
    return Object.keys(value).sort().reduce((acc, k) => { acc[k] = sortKeys(value[k]); return acc; }, {});
  }
  return value;
}

/**
 * Merge one record.
 * - Newer updated_at wins; equal timestamps keep local (no conflict).
 * - When a common ancestor (`common`) is given and both sides changed the record
 *   in different ways after it, the result is flagged as a conflict (the newer
 *   version is still applied; the conflict is logged by the caller).
 * Returns { record, winner: 'local'|'remote', loser, conflict }.
 */
export function mergeRecord(local, remote, common = null) {
  if (!local && !remote) return null;
  if (!local) return { record: remote, winner: 'remote', loser: null, conflict: false };
  if (!remote) return { record: local, winner: 'local', loser: null, conflict: false };

  const remoteWins = isNewer(remote.updated_at, local.updated_at);
  const winner = remoteWins ? 'remote' : 'local';
  const record = remoteWins ? remote : local;
  const loser = remoteWins ? local : remote;

  let conflict = false;
  if (common) {
    const localChanged = !sameContent(local, common);
    const remoteChanged = !sameContent(remote, common);
    conflict = localChanged && remoteChanged && !sameContent(local, remote);
  }
  return { record, winner, loser, conflict };
}

/**
 * Merge a list of remote records into a local map (id -> record).
 * baseById holds the last known synced version of records (for conflict detection).
 * Returns { apply: [remote records to write locally], push: [local records to send],
 *           conflicts: [{ record_id, winner, local, remote, resolved }] }.
 */
export function mergeRecords(localById, remoteList, { table, baseById = {} } = {}) {
  const local = localById || {};
  const remote = remoteList || [];
  const apply = [];
  const push = [];
  const conflicts = [];
  const seen = new Set();

  for (const remoteRecord of remote) {
    if (!remoteRecord || !remoteRecord.id) continue;
    seen.add(remoteRecord.id);
    const localRecord = local[remoteRecord.id];
    if (!localRecord) {
      apply.push(remoteRecord);
      continue;
    }
    const common = baseById[remoteRecord.id] || null;
    const result = mergeRecord(localRecord, remoteRecord, common);
    if (result.winner === 'remote') {
      if (!sameContent(localRecord, remoteRecord)) apply.push(remoteRecord);
    } else if (!sameContent(localRecord, remoteRecord)) {
      push.push(localRecord);
    }
    if (result.conflict) {
      conflicts.push({
        table,
        record_id: remoteRecord.id,
        winner: result.winner,
        local: localRecord,
        remote: remoteRecord,
        resolved: result.record,
      });
    }
  }

  for (const [id, localRecord] of Object.entries(local)) {
    if (seen.has(id)) continue;
    push.push(localRecord);
  }
  return { apply, push, conflicts };
}

/** Pick the record with the newest updated_at. */
export function lastWriteWins(list) {
  return (list || []).reduce((best, r) => (r && (!best || isNewer(r.updated_at, best.updated_at)) ? r : best), null);
}

/** Index a list of records by id (first one wins). */
export function indexRecords(list) {
  const map = new Map();
  for (const r of list || []) {
    if (r && r.id && !map.has(r.id)) map.set(r.id, r);
  }
  return map;
}
