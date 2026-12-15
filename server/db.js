// Storage facade for the API. Picks the store by environment:
//   - DATABASE_URL set  -> Postgres (Supabase), used by the Vercel function
//   - otherwise         -> SQLite file (node:sqlite), used by `npm run server` and tests
// Both stores share the same async interface (see storeSqlite.js / storePg.js).
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createPgStore } from './storePg.js';

const here = path.dirname(fileURLToPath(import.meta.url));
export const dataDir = process.env.DATA_DIR || path.join(here, 'data');
// The default filename is a stable on-disk identifier (and matches what self-hosted installs
// already have); renaming it would orphan existing databases. Override with DB_FILE.
export const dbFile = process.env.DB_FILE || path.join(dataDir, 'schoolportal.db');

let storePromise = null;

async function createStore() {
  if (process.env.DATABASE_URL) {
    // Postgres (Supabase) — used by the Vercel function.
    const store = createPgStore({ connectionString: process.env.DATABASE_URL });
    await store.init();
    return store;
  }
  // SQLite file — used by `npm run server` and the tests. Imported lazily so the
  // Vercel function (Postgres only) never loads node:sqlite.
  const { createSqliteStore } = await import('./storeSqlite.js');
  return createSqliteStore({ file: dbFile });
}

/** The active store (created once per process; retried after a failed start-up). */
export function getStore() {
  if (!storePromise) {
    storePromise = createStore().catch((err) => { storePromise = null; throw err; });
  }
  return storePromise;
}

/** Test helper: swap in a different store (e.g. a fresh SQLite file). */
export function setStore(store) {
  storePromise = store ? Promise.resolve(store) : null;
}

// Convenience wrappers so route code reads like before.
export async function getMeta(key, fallback = null) { return (await getStore()).getMeta(key, fallback); }
export async function setMeta(key, value) { return (await getStore()).setMeta(key, value); }
export async function currentSeq() { return (await getStore()).currentSeq(); }
export async function nextSeq() { return (await getStore()).nextSeq(); }
export async function allocSeq(count) { return (await getStore()).allocSeq(count); }
export async function getRecord(tbl, id) { return (await getStore()).getRecord(tbl, id); }
export async function getRecords(tbl, ids) { return (await getStore()).getRecords(tbl, ids); }
export async function putRecord(tbl, record) { return (await getStore()).putRecord(tbl, record); }
export async function putRecords(tbl, records) { return (await getStore()).putRecords(tbl, records); }
export async function deleteRecord(tbl, id) { return (await getStore()).deleteRecord(tbl, id); }
export async function listRecords(tbl, opts) { return (await getStore()).listRecords(tbl, opts); }
export async function recordsAfter(seq, limit) { return (await getStore()).recordsAfter(seq, limit); }
export async function tx(fn) { return (await getStore()).tx(fn); }
