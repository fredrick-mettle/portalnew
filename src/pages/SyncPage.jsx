// Sync & Backup: outbox queue, sync status, conflict log, encrypted backup/restore,
// and subscription status / payment instructions.
import { useEffect, useMemo, useRef, useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import {
  RefreshCw, CloudUpload, CloudCheck, Wifi, WifiOff, ShieldCheck, Download, Upload, KeyRound, Trash2,
  AlertTriangle, CheckCircle2, History, Lock, CreditCard, FileJson, RotateCcw, Info, Sparkles,
} from 'lucide-react';
import { useApp } from '../ui/context.js';
import {
  PageHeader, Card, CardHeader, Field, Input, Chip, Spinner, Banner, EmptyState, Tabs, Modal,
  ConfirmDialog, toast, cx, Stat,
} from '../ui/kit.jsx';
import { db } from '../db/db.js';
import { getMeta, setMeta, getDeviceId, nowISO, resetLocalDevice } from '../db/repo.js';
import { SYNC_TABLES, SUBSCRIPTION_FEE_PESEWAS, OFFLINE_GRACE_DAYS } from '../../shared/constants.js';
import { syncNow, outboxSummary, getSession, onSyncEvent, isSyncing } from '../sync/engine.js';
import { encryptBackup, decryptBackup, serializeBackup, parseBackup, BACKUP_VERSION } from '../sync/crypto.js';
import { formatMoney } from '../lib/calc/fees.js';
import { round2 } from '../lib/calc/grading.js';
import { api } from '../sync/api.js';
import SecurityCenter from '../ui/SecurityCenter.jsx';

const TABLE_LABELS = {
  schools: 'School profile', users: 'Users & staff', academicYears: 'Academic years', terms: 'Terms', classes: 'Classes',
  subjects: 'Subjects', classSubjects: 'Class subjects', teachingAssignments: 'Teaching assignments', students: 'Students',
  enrollments: 'Enrollments', scoreEntries: 'Scores', reportComments: 'Comments', attendance: 'Attendance',
  feeStructures: 'Fee structures', payments: 'Payments', messageTemplates: 'Message templates', messageLogs: 'Message log',
  timetableSlots: 'Timetable', settings: 'Settings',
};

export default function SyncPage() {
  const { online, syncState, pending, sync, user, school, role, subscription, canWrite, deviceId, relogin, isDemo, removeDemo } = useApp();
  const [tab, setTab] = useState('status');
  const [syncing, setSyncing] = useState(false);
  const [lastResult, setLastResult] = useState(null);
  const session = useLiveQuery(() => getSession(), []);
  const needsSignIn = Boolean(session && !session.token && !session.offlineCreated && !session.demo);

  const outbox = useLiveQuery(async () => {
    const rows = await db.outbox.toArray();
    const counts = {};
    for (const r of rows) counts[r.table] = (counts[r.table] || 0) + 1;
    return { total: rows.length, counts };
  }, []);
  const conflicts = useLiveQuery(async () => (await db.conflicts.orderBy('id').reverse().toArray()), []);
  const lastSyncAt = useLiveQuery(() => getMeta('last_sync_at', null), []);
  const cursor = useLiveQuery(() => getMeta('sync_cursor', 0), []);

  async function runSync() {
    if (syncing) return;
    setSyncing(true);
    const res = await syncNow({ force: true });
    setLastResult(res);
    setSyncing(false);
    if (res.ok) toast(`Sync complete · ${res.pushed} sent, ${res.applied} received${res.conflicts ? `, ${res.conflicts} conflict${res.conflicts === 1 ? '' : 's'}` : ''}${res.rejected ? `, ${res.rejected} not accepted` : ''}`);
    else toast(res.error || 'Sync failed', 'error');
  }

  // "Reset this device": erase everything stored locally (records, outbox, conflicts, saved
  // logins) and start fresh, instead of syncing old data to the server. The server copy and
  // other devices are not touched.
  const [resetOpen, setResetOpen] = useState(false);
  const [resetBusy, setResetBusy] = useState(false);
  async function doReset() {
    if (isSyncing()) { toast('A sync is running — wait a moment and try again', 'error'); return; }
    setResetBusy(true);
    try {
      await resetLocalDevice();
      setResetOpen(false);
      toast('This device was reset');
      window.location.reload();
    } catch (err) {
      toast(err?.message || 'Reset failed', 'error');
    } finally {
      setResetBusy(false);
    }
  }

  return (
    <div>
      <PageHeader title="Sync & Backup" icon={RefreshCw} subtitle="Your data lives on this device first. Sync shares it with your other devices, and backups keep it safe."
        actions={<button type="button" className="btn-primary" onClick={runSync} disabled={isDemo || !online || syncing}>{syncing ? <Spinner /> : <RefreshCw className={cx('size-4', syncing && 'animate-spin')} />}{isDemo ? 'Demo — local only' : online ? 'Sync now' : 'Offline'}</button>} />

      <Tabs className="mb-4" value={tab} onChange={setTab} tabs={[
        { id: 'status', label: 'Status', icon: RefreshCw },
        { id: 'conflicts', label: 'Conflict log', icon: History, count: conflicts?.length || 0 },
        { id: 'backup', label: 'Backup & restore', icon: ShieldCheck },
        ...(role === 'school_admin' || role === 'headteacher' ? [{ id: 'monitoring', label: 'Server health', icon: ShieldCheck }] : []),
        { id: 'subscription', label: 'Subscription', icon: CreditCard },
      ]} />

      {isDemo ? (
        <Banner tone="info" icon={Sparkles} className="mb-4" title="Demo school — nothing here syncs"
          action={<button type="button" className="btn-secondary btn-sm" onClick={async () => { await removeDemo(); toast('Demo removed'); }}><Trash2 className="size-4" />Leave demo</button>}>
          The demo school is sample data on this device only. Sign out (or leave the demo) to return to your own school — your real data is not changed.
        </Banner>
      ) : null}

      {tab === 'status' ? (
        <div className="space-y-4">
          <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
            <Stat label="Connection" value={online ? 'Online' : 'Offline'} icon={online ? Wifi : WifiOff} tone={online ? 'green' : 'zinc'} sub={online ? 'Changes sync automatically' : 'Everything is saved on this device'} />
            <Stat label="Waiting to sync" value={pending || 0} icon={CloudUpload} tone={pending ? 'gold' : 'green'} sub={pending ? 'changes in the outbox' : 'outbox is empty'} />
            <Stat label="Last sync" value={lastSyncAt ? timeAgo(lastSyncAt) : 'Never'} icon={CloudCheck} tone="blue" sub={lastSyncAt ? new Date(lastSyncAt).toLocaleString('en-GB', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }) : 'Sync once online'} />
            <Stat label="This device" value={deviceId ? deviceId.slice(4, 10) : '…'} icon={Info} tone="zinc" sub={`cursor #${cursor ?? 0}`} />
          </div>

          {lastResult?.ok ? (
            <Banner tone="success" icon={CheckCircle2} title="Last sync succeeded">
              Sent {lastResult.pushed} record{lastResult.pushed === 1 ? '' : 's'}, received {lastResult.applied} update{lastResult.applied === 1 ? '' : 's'}{lastResult.conflicts ? `, resolved ${lastResult.conflicts} conflict${lastResult.conflicts === 1 ? '' : 's'}` : ''}{lastResult.rejected ? `, ${lastResult.rejected} change${lastResult.rejected === 1 ? ' was' : 's were'} not accepted by the server (see the conflict log)` : ''}.
            </Banner>
          ) : null}
          {(() => {
            const failed = lastResult && !lastResult.ok && !lastResult.skipped ? lastResult : (syncState.lastResult && !syncState.lastResult.ok && !syncState.lastResult.skipped && !syncState.needsSignIn ? syncState.lastResult : null);
            if (!failed) return null;
            const authError = failed.status === 401;
            return (
              <Banner tone="danger" title="Sync did not complete">
                {authError ? 'The server did not accept this device’s login (it may have expired). ' : `${failed.error}. `}
                Nothing is lost — your changes stay in the outbox and will retry automatically.
              </Banner>
            );
          })()}

          {!online ? <Banner tone="info" icon={WifiOff} title="You are offline">Keep working as normal. Every change is saved on this device and queued below. When you get internet, it syncs by itself or tap “Sync now”.</Banner> : null}

          {online && needsSignIn ? (
            <SignInToSync
              username={session?.username || user?.username || ''}
              expired={Boolean(session?.expired)}
              pending={outbox?.total || 0}
              onReset={() => setResetOpen(true)}
              onSignIn={async (password) => {
                const res = await relogin({ password });
                if (res?.ok) { toast('Signed in again — syncing now'); runSync(); }
                return res;
              }}
            />
          ) : null}

          <Card className="overflow-hidden">
            <CardHeader title="Outbox queue" subtitle={`${outbox?.total || 0} change${outbox?.total === 1 ? '' : 's'} waiting to be sent to the server`} />
            {!outbox || outbox.total === 0 ? <EmptyState icon={CloudCheck} title="Everything is synced" hint="New changes will appear here until the server confirms them." className="!py-8" /> : (
              <ul className="divide-y divide-cream-300/80 dark:divide-zinc-800">
                {Object.entries(outbox.counts).map(([table, count]) => (
                  <li key={table} className="flex items-center justify-between px-4 py-2.5 text-sm">
                    <span className="font-medium text-zinc-700 dark:text-zinc-200">{TABLE_LABELS[table] || table}</span>
                    <Chip tone="gold">{count}</Chip>
                  </li>
                ))}
              </ul>
            )}
          </Card>

          <div className="card p-5 text-sm leading-relaxed text-zinc-600 dark:text-zinc-300">
            <h3 className="mb-1 font-semibold text-zinc-800 dark:text-zinc-100">How sync works</h3>
            <ul className="list-disc space-y-1 pl-5 text-[13px]">
              <li>Every record has a unique ID made on this device, plus created, updated and deleted times.</li>
              <li>When two devices edit the same record, the most recent edit wins (last-write-wins). Both versions are kept in the conflict log.</li>
              <li>Deleting never removes data from the server — it sets a deleted time so all devices agree.</li>
              <li>Teachers only receive their own classes and subjects from the server.</li>
            </ul>
          </div>

          <div className="card border-2 border-red-200 p-5 dark:border-red-900/60">
            <h3 className="flex items-center gap-2 text-sm font-semibold text-red-800 dark:text-red-200">
              <AlertTriangle className="size-4" />Reset this device
            </h3>
            <p className="mt-1 text-[13px] leading-relaxed text-zinc-600 dark:text-zinc-300">
              If this device has old data you do not want to send to the server — for example it was used for
              another school or term — erase it here and start fresh <strong>instead of syncing</strong>. Everything
              on this device is deleted: records, queued changes, the conflict log and saved logins. The server and
              your other devices are not affected — sign in again afterwards and your school&apos;s data syncs back
              down. Make an encrypted backup first (Backup &amp; restore tab) if you need to keep anything.
            </p>
            <button type="button" className="btn-danger mt-3" onClick={() => setResetOpen(true)} disabled={resetBusy}>
              <Trash2 className="size-4" />Reset this device
            </button>
          </div>
        </div>
      ) : null}

      {tab === 'conflicts' ? <ConflictLog conflicts={conflicts || []} /> : null}
      {tab === 'backup' ? (
        <div className="space-y-5">
          {['school_admin', 'headteacher'].includes(role) && !isDemo ? <ServerBackupCard online={online} session={session} role={role} /> : null}
          <BackupPanel school={school} user={user} onRestored={() => window.location.reload()} />
        </div>
      ) : null}
      {tab === 'monitoring' && (role === 'school_admin' || role === 'headteacher') ? <SecurityCenter monitoringOnly schoolName={school?.name} /> : null}
      {tab === 'subscription' ? <SubscriptionPanel subscription={subscription} canWrite={canWrite} school={school} role={role} online={online} /> : null}

      <ConfirmDialog
        open={resetOpen}
        busy={resetBusy}
        title="Reset this device?"
        confirmLabel="Erase everything on this device"
        message="This permanently deletes all data stored on this device: school records, queued changes, the conflict log and saved logins. It cannot be undone. The server and your other devices are not affected — sign in again afterwards and your school's data will sync back down. Make an encrypted backup first if you need to keep anything."
        onConfirm={doReset}
        onClose={() => setResetOpen(false)}
      />
    </div>
  );
}

/** Shown when a device's session has expired (after 30 days) or the stored login is missing. */
function SignInToSync({ username, expired, pending, onSignIn, onReset }) {
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  async function submit(e) {
    e.preventDefault();
    if (!password) return;
    setBusy(true); setError('');
    const res = await onSignIn(password);
    setBusy(false);
    if (res?.error) setError(res.error); else setPassword('');
  }
  return (
    <div className="card border-2 border-red-200 p-5 dark:border-red-900/60">
      <div className="flex items-start gap-3">
        <span className="flex size-10 shrink-0 items-center justify-center rounded-xl bg-red-100 text-red-700 dark:bg-red-500/15 dark:text-red-300"><KeyRound className="size-5" /></span>
        <div className="min-w-0 flex-1">
          <h3 className="text-base font-semibold text-zinc-900 dark:text-zinc-100">Sign in again to resume syncing</h3>
          <p className="mt-0.5 text-sm text-zinc-600 dark:text-zinc-300">
            {expired ? 'This device’s login expired (logins last 30 days).' : 'This device needs an online sign-in once to sync.'}
            {' '}Your data is safe on this device{pending ? ` and ${pending} change${pending === 1 ? '' : 's'} are waiting to sync` : ''}. Enter your password to reconnect — nothing is lost.
          </p>
          {error ? <Banner tone="danger" className="mt-3">{error}</Banner> : null}
          <form onSubmit={submit} className="mt-3 flex flex-col gap-2 sm:flex-row sm:items-end">
            <Field label="Username" className="sm:w-44"><Input value={username} disabled autoCapitalize="none" /></Field>
            <Field label="Password" className="flex-1"><Input type="password" autoFocus value={password} onChange={(e) => setPassword(e.target.value)} placeholder="Your password" autoComplete="current-password" /></Field>
            <button type="submit" className="btn-primary" disabled={busy || !password}>{busy ? <Spinner /> : <KeyRound className="size-4" />}Sign in again</button>
          </form>
          {onReset ? (
            <p className="mt-3 text-xs leading-relaxed text-zinc-500 dark:text-zinc-400">
              This device has old data you would rather not send to the server?{' '}
              <button type="button" className="font-semibold text-red-700 underline underline-offset-2 hover:no-underline dark:text-red-300" onClick={onReset}>Reset this device instead</button>
              {' '}— it erases the local copy and starts fresh. The server and your other devices are not affected.
            </p>
          ) : null}
        </div>
      </div>
    </div>
  );
}

function timeAgo(iso) {
  const ms = Date.now() - Date.parse(iso);
  if (ms < 60000) return 'Just now';
  if (ms < 3600000) return `${Math.floor(ms / 60000)} min ago`;
  if (ms < 86400000) return `${Math.floor(ms / 3600000)} h ago`;
  return `${Math.floor(ms / 86400000)} d ago`;
}

function ConflictLog({ conflicts }) {
  const [open, setOpen] = useState(null);
  const [busy, setBusy] = useState(false);
  async function clearAll() {
    setBusy(true);
    try { await db.conflicts.clear(); toast('Conflict log cleared'); } finally { setBusy(false); }
  }
  if (conflicts.length === 0) {
    return <Card><EmptyState icon={History} title="No conflicts" hint="When this device and another device edit the same record at the same time, the resolved conflict is listed here so you can check it." /></Card>;
  }
  return (
    <div className="space-y-4">
      <Banner tone="info" title={`${conflicts.length} conflict${conflicts.length === 1 ? '' : 's'} recorded`}>The newer edit was kept automatically. Open a conflict to compare both versions.</Banner>
      <div className="flex justify-end"><button type="button" className="btn-ghost btn-sm" onClick={clearAll} disabled={busy}><Trash2 className="size-4" />Clear log</button></div>
      <Card className="overflow-hidden">
        <ul className="divide-y divide-cream-300/80 dark:divide-zinc-800">
          {conflicts.map((c) => (
            <li key={c.id} className="flex flex-wrap items-center gap-3 px-4 py-3">
              <div className="min-w-0 flex-1">
                <p className="text-sm font-semibold text-zinc-800 dark:text-zinc-100">{TABLE_LABELS[c.table] || c.table} · <span className="font-mono text-xs font-normal text-zinc-500">{c.record_id?.slice(0, 8)}</span></p>
                <p className="text-xs text-zinc-500">{new Date(c.resolved_at || c.created_at).toLocaleString('en-GB')} · kept the {c.winner === 'remote' ? 'other device' : 'this device'}&apos;s version</p>
              </div>
              <Chip tone={c.winner === 'remote' ? 'gold' : 'green'}>{c.winner === 'remote' ? 'Server version kept' : 'This device kept'}</Chip>
              <button type="button" className="btn-secondary btn-sm" onClick={() => setOpen(c)}>Compare</button>
            </li>
          ))}
        </ul>
      </Card>
      {open ? (
        <Modal open onClose={() => setOpen(null)} title="Compare versions" subtitle={`${TABLE_LABELS[open.table] || open.table} · ${open.record_id}`} size="xl">
          <p className="mb-3 text-sm text-zinc-600 dark:text-zinc-300">{open.note}</p>
          <div className="grid gap-3 md:grid-cols-2">
            <div><p className="mb-1 text-xs font-semibold uppercase tracking-wide text-zinc-500">This device (older)</p><pre className="max-h-80 overflow-auto rounded-xl bg-cream-100 p-3 text-[11px] leading-relaxed dark:bg-zinc-800">{JSON.stringify(open.local, null, 2)}</pre></div>
            <div><p className="mb-1 text-xs font-semibold uppercase tracking-wide text-zinc-500">Other device (kept)</p><pre className="max-h-80 overflow-auto rounded-xl bg-cream-100 p-3 text-[11px] leading-relaxed dark:bg-zinc-800">{JSON.stringify(open.remote, null, 2)}</pre></div>
          </div>
        </Modal>
      ) : null}
    </div>
  );
}

async function collectSnapshot() {
  const tables = {};
  for (const table of SYNC_TABLES) {
    const rows = await db.table(table).toArray();
    if (rows.length) tables[table] = rows;
  }
  const device_id = await getDeviceId();
  return { app: 'metportal', version: BACKUP_VERSION, exported_at: nowISO(), device_id, tables };
}

/** Server-side snapshots: the server backs the school up automatically every week (Monday
 *  02:00 UTC); admins can see the snapshots, make one right now, and download them. */
function ServerBackupCard({ online, session, role }) {
  const [state, setState] = useState({ loading: true, backups: [], error: '' });
  const [busy, setBusy] = useState(false);
  const [restoring, setRestoring] = useState(null); // backup awaiting typed confirmation
  const [restoreText, setRestoreText] = useState('');
  const [restoreError, setRestoreError] = useState('');
  const token = session?.token || null;
  const canRestore = role === 'school_admin';

  async function load() {
    if (!token || !online) { setState({ loading: false, backups: [], error: '' }); return; }
    try {
      const res = await api('/backups', { token });
      setState({ loading: false, backups: res.backups || [], keep: res.keep, error: '' });
    } catch (err) {
      setState({ loading: false, backups: [], error: err.message || 'Could not load server backups.' });
    }
  }
  useEffect(() => { load(); }, [token, online]);

  async function createNow() {
    setBusy(true);
    try {
      const res = await api('/backups/create', { method: 'POST', token });
      setState({ loading: false, backups: res.backups || [], error: '' });
      toast('Server backup created');
    } catch (err) { toast(err.message || 'Backup failed', 'error'); }
    finally { setBusy(false); }
  }

  async function download(backup) {
    setBusy(true);
    try {
      const res = await fetch(`/api/backups/${backup.id}/download`, { headers: { Authorization: `Bearer ${token}` } });
      if (!res.ok) throw new Error('Download failed.');
      const blob = await res.blob();
      const a = document.createElement('a');
      a.href = URL.createObjectURL(blob);
      a.download = `metportal-server-backup-${String(backup.created_at).slice(0, 10)}.json`;
      document.body.appendChild(a); a.click(); a.remove();
      setTimeout(() => URL.revokeObjectURL(a.href), 5000);
    } catch (err) { toast(err.message || 'Download failed', 'error'); }
    finally { setBusy(false); }
  }

  // Restore the school's server data from a snapshot, then pull it down to this device.
  async function doRestore() {
    if (!restoring) return;
    setBusy(true); setRestoreError('');
    try {
      const res = await api(`/backups/${restoring.id}/restore`, { method: 'POST', token, body: { confirm: 'RESTORE' } });
      setState({ loading: false, backups: res.backups || [], error: '' });
      setRestoring(null); setRestoreText('');
      toast(`Restored ${res.restored} records from the snapshot`);
      // Pull the restored records onto this device, then reload so every screen shows them.
      try { await syncNow({ force: true }); } catch { /* the periodic sync will catch up */ }
      setTimeout(() => window.location.reload(), 1200);
    } catch (err) { setRestoreError(err.message || 'Restore failed.'); }
    finally { setBusy(false); }
  }

  const latest = state.backups[0];
  const kb = (n) => (n > 1024 * 1024 ? `${(n / 1024 / 1024).toFixed(1)} MB` : `${Math.max(1, Math.round(n / 1024))} KB`);
  return (
    <Card className="p-5">
      <h2 className="flex items-center gap-2 text-base font-semibold text-zinc-900 dark:text-zinc-100"><CloudCheck className="size-5 text-brand-700 dark:text-brand-300" />Automatic server backup</h2>
      <p className="mt-1 text-sm text-zinc-500 dark:text-zinc-400">
        Every week the server takes a snapshot of all your school's data and keeps the last {state.keep || 8}. It also survives a lost or broken phone.
      </p>
      {!online ? <p className="mt-3 text-sm text-zinc-500">Go online to see or download server backups.</p>
        : state.loading ? <div className="mt-3"><Spinner /></div>
        : state.error ? <div className="mt-3"><Banner tone="warning">{state.error}</Banner></div>
        : (
          <div className="mt-3 space-y-3">
            {latest ? (
              <p className="text-sm text-zinc-700 dark:text-zinc-200">
                Latest snapshot: <strong>{new Date(latest.created_at).toLocaleString()}</strong> · {latest.record_count} records · {kb(latest.size)} · {state.backups.length} kept
              </p>
            ) : (
              <p className="text-sm text-zinc-500">No snapshot yet — the first one arrives with the next weekly run, or make one now.</p>
            )}
            <div className="flex flex-wrap gap-2">
              <button type="button" className="btn-primary btn-sm" onClick={createNow} disabled={busy || !token}>{busy ? <Spinner /> : <CloudUpload className="size-4" />}Back up now</button>
              {latest ? <button type="button" className="btn-secondary btn-sm" onClick={() => download(latest)} disabled={busy || !token}><Download className="size-4" />Download latest</button> : null}
              {latest && canRestore ? <button type="button" className="btn-secondary btn-sm text-gold-700 dark:text-gold-400" onClick={() => { setRestoring(latest); setRestoreText(''); setRestoreError(''); }} disabled={busy || !token}><RotateCcw className="size-4" />Restore…</button> : null}
            </div>
            {state.backups.length > 1 ? (
              <details className="text-xs text-zinc-500 dark:text-zinc-400">
                <summary className="cursor-pointer font-semibold text-zinc-600 dark:text-zinc-300">All snapshots ({state.backups.length})</summary>
                <ul className="mt-2 space-y-1">
                  {state.backups.map((b) => (
                    <li key={b.id} className="flex items-center justify-between gap-2">
                      <span>{new Date(b.created_at).toLocaleString()} · {b.record_count} records · {kb(b.size)}</span>
                      <span className="flex shrink-0">
                        <button type="button" className="btn-ghost btn-sm" onClick={() => download(b)} disabled={busy || !token} title="Download"><Download className="size-3.5" /></button>
                        {canRestore ? <button type="button" className="btn-ghost btn-sm" onClick={() => { setRestoring(b); setRestoreText(''); setRestoreError(''); }} disabled={busy || !token} title="Restore the school from this snapshot"><RotateCcw className="size-3.5" /></button> : null}
                      </span>
                    </li>
                  ))}
                </ul>
              </details>
            ) : null}
            <p className="text-xs leading-relaxed text-zinc-500 dark:text-zinc-400">
              Server snapshots are stored unencrypted on the server — they include staff accounts so everything can be brought back. Restoring first takes a snapshot of the current state, so it can always be undone. Device backups below are encrypted and private to you.
            </p>
          </div>
        )}
      {restoring ? (
        <Modal open onClose={() => setRestoring(null)} title="Restore from server snapshot" subtitle={new Date(restoring.created_at).toLocaleString()} size="sm"
          footer={<>
            <button type="button" className="btn-secondary" onClick={() => setRestoring(null)} disabled={busy}>Cancel</button>
            <button type="button" className="btn-primary" onClick={doRestore} disabled={busy || restoreText.trim().toUpperCase() !== 'RESTORE'}>{busy ? <Spinner /> : <RotateCcw className="size-4" />}Restore now</button>
          </>}>
          <div className="space-y-3 text-sm leading-relaxed text-zinc-600 dark:text-zinc-300">
            {restoreError ? <Banner tone="danger">{restoreError}</Banner> : null}
            <p>This writes the snapshot&rsquo;s <strong>{restoring.record_count} records</strong> back to the school on the server. Every device then syncs them down.</p>
            <ul className="list-disc space-y-1 pl-5">
              <li>Everything in the snapshot comes back as it was then — including staff accounts and their passwords.</li>
              <li>Records created <em>after</em> the snapshot are kept, not deleted.</li>
              <li>A snapshot of the <strong>current state is taken first</strong>, so this can be undone.</li>
            </ul>
            <Field label="Type RESTORE to confirm">
              <Input autoFocus value={restoreText} onChange={(e) => setRestoreText(e.target.value)} placeholder="RESTORE" autoCapitalize="characters" />
            </Field>
          </div>
        </Modal>
      ) : null}
    </Card>
  );
}

function BackupPanel({ school, user, onRestored }) {
  const [passphrase, setPassphrase] = useState('');
  const [confirm, setConfirm] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [status, setStatus] = useState('');
  const [restoreMode, setRestoreMode] = useState('merge'); // merge | replace
  const [pendingRestore, setPendingRestore] = useState(null); // decrypted snapshot awaiting confirm
  const [restorePass, setRestorePass] = useState('');
  const fileRef = useRef(null);
  const counts = useLiveQuery(async () => {
    const out = {};
    for (const table of SYNC_TABLES) out[table] = await db.table(table).count();
    return out;
  }, []);
  const totalRecords = useMemo(() => Object.values(counts || {}).reduce((a, b) => a + b, 0), [counts]);

  async function doBackup() {
    setError(''); setStatus('');
    if (passphrase.length < 6) { setError('Use a passphrase of at least 6 characters so the backup is properly protected.'); return; }
    if (passphrase !== confirm) { setError('The two passphrases do not match.'); return; }
    setBusy(true);
    try {
      const snapshot = await collectSnapshot();
      const envelope = await encryptBackup(snapshot, passphrase);
      const text = serializeBackup(envelope);
      const blob = new Blob([text], { type: 'application/json' });
      const a = document.createElement('a');
      const stamp = new Date().toISOString().slice(0, 10);
      a.href = URL.createObjectURL(blob);
      a.download = `${(school?.name || 'school').replace(/[^a-z0-9]+/gi, '-').toLowerCase()}-backup-${stamp}.spbackup.json`;
      a.click();
      URL.revokeObjectURL(a.href);
      setStatus(`Encrypted backup downloaded (${Object.values(snapshot.tables).reduce((a, l) => a + l.length, 0)} records). Keep the passphrase safe — it cannot be recovered.`);
      setPassphrase(''); setConfirm('');
      toast('Backup downloaded');
    } catch (err) { setError(err.message || 'Backup failed.'); }
    finally { setBusy(false); }
  }

  async function onPickFile(file) {
    setError(''); setStatus('');
    if (!file) return;
    try {
      const text = await file.text();
      try {
        const envelope = parseBackup(text);
        setPendingRestore({ envelope, fileName: file.name });
      } catch {
        // Not an encrypted device backup — maybe a downloaded server snapshot (plain JSON).
        let parsed = null;
        try { parsed = JSON.parse(text); } catch { /* fall through */ }
        if (parsed?.format === 'MPSERVERBACKUP' && parsed.tables && typeof parsed.tables === 'object') {
          setPendingRestore({ snapshot: parsed, fileName: file.name, server: true });
        } else {
          throw new Error('That file is not a METPORTAL backup or server snapshot.');
        }
      }
      setRestorePass('');
    } catch (err) { setError(err.message || 'That file is not a valid backup.'); }
  }

  async function doRestore() {
    setError('');
    if (!pendingRestore) return;
    setBusy(true);
    try {
      const snapshot = pendingRestore.server ? pendingRestore.snapshot : await decryptBackup(pendingRestore.envelope, restorePass);
      let applied = 0; let skipped = 0;
      for (const [table, records] of Object.entries(snapshot.tables || {})) {
        if (!SYNC_TABLES.includes(table) || !Array.isArray(records)) continue;
        for (const remote of records) {
          if (!remote || !remote.id) continue;
          const local = await db.table(table).get(remote.id);
          if (restoreMode === 'merge' && local) {
            const localMs = Date.parse(local.updated_at) || 0;
            const remoteMs = Date.parse(remote.updated_at) || 0;
            if (localMs > remoteMs) { skipped += 1; continue; }
          }
          await db.table(table).put(remote);
          // Device backups queue restored records so other devices get them too. A downloaded
          // server snapshot is loaded on THIS device only — the proper whole-school restore
          // is the "Restore" button in Server snapshots above.
          if (!pendingRestore.server) await db.outbox.add({ table, record_id: remote.id, op: remote.deleted_at ? 'delete' : 'put', created_at: nowISO() });
          applied += 1;
        }
      }
      const wasServer = pendingRestore.server;
      setPendingRestore(null); setRestorePass('');
      setStatus(`Restored ${applied} records${skipped ? ` (${skipped} newer local records were kept)` : ''}${wasServer ? ' onto this device from the server snapshot — other devices and the server were not changed' : ''}. Reloading…`);
      toast('Restore complete');
      setTimeout(() => onRestored?.(), 900);
    } catch (err) { setError(err.message || 'Restore failed.'); }
    finally { setBusy(false); }
  }

  return (
    <div className="space-y-4">
      {error ? <Banner tone="danger">{error}</Banner> : null}
      {status ? <Banner tone="success">{status}</Banner> : null}

      <div className="grid gap-5 lg:grid-cols-2">
        <Card className="p-5">
          <h2 className="flex items-center gap-2 text-base font-semibold text-zinc-900 dark:text-zinc-100"><Download className="size-5 text-brand-700 dark:text-brand-300" />Encrypted backup</h2>
          <p className="mt-1 text-sm text-zinc-500 dark:text-zinc-400">Downloads a single encrypted file of all {totalRecords} records on this device. Only someone with the passphrase can open it.</p>
          <div className="mt-4 space-y-3">
            <Field label="Choose a passphrase" hint="At least 6 characters. You will need it to restore.">
              <Input type="password" value={passphrase} onChange={(e) => setPassphrase(e.target.value)} placeholder="e.g. kofi-2026-secret" autoComplete="new-password" />
            </Field>
            <Field label="Repeat passphrase" error={confirm && confirm !== passphrase ? 'Does not match' : ''}>
              <Input type="password" value={confirm} onChange={(e) => setConfirm(e.target.value)} placeholder="Type it again" autoComplete="new-password" />
            </Field>
            <button type="button" className="btn-primary w-full" onClick={doBackup} disabled={busy || !passphrase}>{busy ? <Spinner /> : <ShieldCheck className="size-4" />}Download encrypted backup</button>
          </div>
          <div className="mt-4 grid grid-cols-2 gap-1.5 text-xs text-zinc-500 sm:grid-cols-3">
            {Object.entries(counts || {}).filter(([, n]) => n > 0).map(([t, n]) => <span key={t} className="rounded-lg bg-cream-100 px-2 py-1 dark:bg-zinc-800">{TABLE_LABELS[t] || t}: <strong>{n}</strong></span>)}
          </div>
        </Card>

        <Card className="p-5">
          <h2 className="flex items-center gap-2 text-base font-semibold text-zinc-900 dark:text-zinc-100"><Upload className="size-5 text-gold-600" />Restore from backup</h2>
          <p className="mt-1 text-sm text-zinc-500 dark:text-zinc-400">Load a backup file made by this app, or a server snapshot downloaded above. Encrypted backups need their passphrase; server snapshots do not.</p>
          <input ref={fileRef} type="file" accept=".json,.spbackup,application/json" className="hidden" onChange={(e) => { onPickFile(e.target.files?.[0]); e.target.value = ''; }} />
          <button type="button" className="btn-secondary mt-4 w-full" onClick={() => fileRef.current?.click()}><FileJson className="size-4" />Choose backup file</button>
          <ul className="mt-4 space-y-1.5 text-xs text-zinc-500">
            <li><strong>Merge (recommended):</strong> keeps whichever copy of each record is newer.</li>
            <li><strong>Replace:</strong> overwrites records on this device with the backup, even if older.</li>
          </ul>
          <div className="mt-3 grid grid-cols-2 gap-2">
            {[['merge', 'Merge with this device'], ['replace', 'Replace this device']].map(([id, label]) => (
              <button key={id} type="button" onClick={() => setRestoreMode(id)} className={cx('rounded-xl border px-3 py-2 text-xs font-semibold transition cursor-pointer', restoreMode === id ? 'border-brand-500 bg-brand-50 text-brand-900 dark:border-brand-400 dark:bg-brand-500/10 dark:text-brand-200' : 'border-cream-300 text-zinc-600 dark:border-zinc-700 dark:text-zinc-300')}>{label}</button>
            ))}
          </div>
        </Card>
      </div>

      <div className="card p-5 text-[13px] leading-relaxed text-zinc-600 dark:text-zinc-300">
        <h3 className="mb-1 flex items-center gap-2 text-sm font-semibold text-zinc-800 dark:text-zinc-100"><KeyRound className="size-4" />About backup security</h3>
        Backups are encrypted on this device with AES-256-GCM using a key derived from your passphrase (PBKDF2, {`210,000`} iterations). The file has no readable names, scores or phone numbers without the passphrase. If you lose the passphrase, the backup cannot be recovered — write it somewhere safe.
      </div>

      {pendingRestore ? (
        <Modal open onClose={() => setPendingRestore(null)} title={pendingRestore.server ? 'Restore from server snapshot' : 'Restore backup'} subtitle={pendingRestore.fileName} size="sm"
          footer={<>
            <button type="button" className="btn-secondary" onClick={() => setPendingRestore(null)} disabled={busy}>Cancel</button>
            <button type="button" className="btn-primary" onClick={doRestore} disabled={busy || (!pendingRestore.server && !restorePass)}>{busy ? <Spinner /> : <RotateCcw className="size-4" />}Restore now</button>
          </>}>
          {pendingRestore.server ? (
            <div className="space-y-2 text-sm text-zinc-600 dark:text-zinc-300">
              <p>This is a downloaded <strong>server snapshot</strong>{pendingRestore.snapshot?.created_at ? ` from ${new Date(pendingRestore.snapshot.created_at).toLocaleString()}` : ''}. No passphrase is needed — server snapshots are not encrypted.</p>
              <p>It will be loaded onto <strong>this device only</strong> ({restoreMode === 'merge' ? 'keeping whichever copy of each record is newer' : 'replacing the records on this device'}). The server and other devices are not changed — to restore the whole school on the server, use &ldquo;Restore&rdquo; in Server snapshots above.</p>
            </div>
          ) : (
            <>
              <p className="text-sm text-zinc-600 dark:text-zinc-300">Enter the passphrase that was used to create this backup. Mode: <strong>{restoreMode === 'merge' ? 'merge (keep newest)' : 'replace this device'}</strong>.</p>
              <Field label="Backup passphrase" className="mt-3">
                <Input type="password" autoFocus value={restorePass} onChange={(e) => setRestorePass(e.target.value)} placeholder="Passphrase" />
              </Field>
            </>
          )}
        </Modal>
      ) : null}
    </div>
  );
}

function SubscriptionPanel({ subscription, canWrite, school, role, online }) {
  const { state, subscription: cached } = subscription;
  const [payTo, setPayTo] = useState(null);
  const [loading, setLoading] = useState(false);
  const paidUntil = cached?.paid_until;
  const isAdmin = ['school_admin', 'headteacher'].includes(role);

  useEffect(() => {
    (async () => {
      if (!online) return;
      setLoading(true);
      try {
        const res = await api('/subscription/mine', { token: (await getSession())?.token });
        if (res?.pay_to) setPayTo(res.pay_to);
      } catch { /* offline is fine */ } finally { setLoading(false); }
    })();
  }, [online]);

  const badgeTone = state.state === 'active' ? 'green' : state.state === 'grace' ? 'gold' : state.state === 'unknown' ? 'zinc' : 'red';

  return (
    <div className="space-y-4">
      <Card className="p-5">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <h2 className="text-base font-semibold text-zinc-900 dark:text-zinc-100">Subscription</h2>
            <p className="mt-0.5 text-sm text-zinc-500 dark:text-zinc-400">{formatMoney(SUBSCRIPTION_FEE_PESEWAS)} per month · paid by Mobile Money</p>
          </div>
          <Chip tone={badgeTone}>{state.state === 'active' ? 'Active' : state.state === 'grace' ? 'Grace period' : state.state === 'read_only' || state.state === 'unpaid' ? 'Read-only' : 'Not checked yet'}</Chip>
        </div>
        <div className="mt-4 grid gap-3 sm:grid-cols-3">
          <div className="rounded-xl bg-cream-100 p-3 text-sm dark:bg-zinc-800/60">
            <p className="text-xs text-zinc-500">Status</p>
            <p className="font-semibold text-zinc-800 dark:text-zinc-100">{cached?.status === 'trial' ? 'Free trial' : cached?.status === 'active' ? 'Paid & active' : cached?.status === 'unpaid' ? 'Payment due' : 'Not checked yet'}</p>
          </div>
          <div className="rounded-xl bg-cream-100 p-3 text-sm dark:bg-zinc-800/60">
            <p className="text-xs text-zinc-500">Paid until</p>
            <p className="font-semibold text-zinc-800 dark:text-zinc-100">{paidUntil ? new Date(paidUntil).toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric' }) : '—'}</p>
          </div>
          <div className="rounded-xl bg-cream-100 p-3 text-sm dark:bg-zinc-800/60">
            <p className="text-xs text-zinc-500">Offline grace</p>
            <p className="font-semibold text-zinc-800 dark:text-zinc-100">{state.graceDaysLeft !== null && state.state === 'grace' ? `${state.graceDaysLeft} days left` : state.daysLeft !== null && state.daysLeft >= 0 ? `${state.daysLeft} days of access` : `${OFFLINE_GRACE_DAYS} days after expiry`}</p>
          </div>
        </div>
        <p className="mt-3 text-sm leading-relaxed text-zinc-600 dark:text-zinc-300">{state.message}</p>
        {!canWrite ? (
          <Banner tone="warning" icon={Lock} className="mt-3" title="The app is read-only right now">
            You can still view and print everything, and your data is safe. Pay your subscription and connect to the internet once to unlock editing again.
          </Banner>
        ) : null}
      </Card>

      <Card className="p-5">
        <h3 className="flex items-center gap-2 text-base font-semibold text-zinc-900 dark:text-zinc-100"><CreditCard className="size-5 text-gold-600" />How to pay by MoMo</h3>
        <div className="mt-3 rounded-xl bg-gold-50 px-4 py-3 dark:bg-gold-500/10">
          <p className="text-xs font-semibold uppercase tracking-wide text-gold-800 dark:text-gold-300">Pay to</p>
          {payTo?.momo_number ? (
            <p className="mt-0.5 text-lg font-bold tracking-wide text-zinc-900 dark:text-zinc-50">
              <a href={`tel:${payTo.momo_number}`} className="hover:underline">{payTo.momo_number}</a>
              {payTo.momo_name ? <span className="ml-2 text-sm font-medium text-zinc-600 dark:text-zinc-300">({payTo.momo_name})</span> : null}
            </p>
          ) : (
            <p className="mt-0.5 text-sm text-zinc-600 dark:text-zinc-300">{payTo === null ? (online ? 'Loading…' : 'Connect to the internet once to see the payment number, or ask METPORTAL support.') : 'Ask METPORTAL support for the MoMo number to pay.'}</p>
          )}
        </div>
        <ol className="mt-3 list-decimal space-y-2 pl-5 text-sm leading-relaxed text-zinc-600 dark:text-zinc-300">
          <li>Dial <strong>*170#</strong> (MTN MoMo), <strong>*110#</strong> (Telecel Cash) or <strong>*227#</strong> (AT Money) on your phone.</li>
          <li>Choose <strong>Send Money</strong> and send <strong>{formatMoney(SUBSCRIPTION_FEE_PESEWAS)}</strong> to the number above.</li>
          <li>Use your school name as the <strong>reference</strong>: <strong>{school?.name || 'your school'}</strong>.</li>
          <li>Keep the MoMo transaction ID. When you next open the app online, the Super Admin confirms the payment and your school unlocks for another month.</li>
        </ol>
        <p className="mt-3 text-xs text-zinc-500">If you have already paid and are still locked, contact METPORTAL support with your MoMo transaction ID. {loading ? 'Checking payment status…' : ''}</p>
        {isAdmin ? <p className="mt-2 text-xs text-zinc-500">Tip: sync now when online so the subscription check happens right away.</p> : null}
      </Card>
    </div>
  );
}
