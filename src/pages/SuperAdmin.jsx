// Super Admin panel: schools, subscriptions, MoMo payments, password resets, platform stats.
// Online-only: it talks to the server's /api/admin endpoints with the super admin's session token.
import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  ShieldCheck, RefreshCw, School, Wallet, CheckCircle2, AlertTriangle, Search, KeyRound, Ban, Plus,
  TrendingUp, Users, Wifi, CreditCard, X, Trash2, Archive, Download, RotateCcw, CloudUpload,
} from 'lucide-react';
import { PageHeader, Card, CardHeader, Field, Input, Select, Chip, Spinner, Banner, EmptyState, Stat, Modal, toast, cx } from '../ui/kit.jsx';
import { api } from '../sync/api.js';
import { getSession, setSession } from '../sync/engine.js';
import { db } from '../db/db.js';
import { useApp } from '../ui/context.js';
import { hashPassword, publicUser } from '../../shared/password.js';
import { formatMoney, parseMoneyToPesewas } from '../lib/calc/fees.js';
import { PAYMENT_METHODS, PAYMENT_METHOD_LABELS, SUBSCRIPTION_FEE_PESEWAS } from '../../shared/constants.js';
import MfaSettingsCard from '../ui/MfaSettingsCard.jsx';
import SecurityCenter from '../ui/SecurityCenter.jsx';

const DAY = 86400000;

export default function SuperAdmin() {
  const { user, refreshSessionFromServer } = useApp();
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [filter, setFilter] = useState('all');
  const [query, setQuery] = useState('');
  const [payFor, setPayFor] = useState(null);
  const [resetInfo, setResetInfo] = useState(null);
  const [backupsFor, setBackupsFor] = useState(null);
  const [busyId, setBusyId] = useState(null);

  const load = useCallback(async (quiet = false) => {
    if (!quiet) setLoading(true);
    setError('');
    try {
      const token = (await getSession())?.token;
      if (!token) throw new Error('Not signed in. Sign out and sign in again while online.');
      const res = await api('/admin/schools', { token });
      setData(res);
    } catch (err) { setError(err.message || 'Could not load schools.'); }
    finally { setLoading(false); }
  }, []);

  useEffect(() => { load(); }, [load]);

  const schools = data?.schools || [];
  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return schools.filter((s) => {
      if (filter === 'active' && !(s.subscription?.status === 'active' && s.subscription.paid_until > Date.now())) return false;
      if (filter === 'trial' && !(s.subscription?.status === 'trial' && s.subscription.paid_until > Date.now())) return false;
      if (filter === 'unpaid' && s.subscription?.paid_until > Date.now() && s.subscription?.status !== 'unpaid') return false;
      if (filter === 'deleted' && !s.deleted_at) return false;
      if (filter !== 'deleted' && s.deleted_at) return false;
      if (q && !`${s.name} ${s.phone} ${s.email}`.toLowerCase().includes(q)) return false;
      return true;
    });
  }, [schools, filter, query]);

  const totals = useMemo(() => ({
    schools: schools.filter((s) => !s.deleted_at).length,
    active: schools.filter((s) => s.subscription?.status === 'active' && s.subscription.paid_until > Date.now()).length,
    trialing: schools.filter((s) => s.subscription?.status === 'trial' && s.subscription.paid_until > Date.now()).length,
    unpaid: schools.filter((s) => !s.deleted_at && !(s.subscription?.paid_until > Date.now())).length,
    collected: (data?.payments || []).reduce((a, p) => a + Number(p.amount || 0), 0),
  }), [schools, data?.payments]);

  async function quickOp(school, path, body, success) {
    setBusyId(school.id);
    try {
      const token = (await getSession())?.token;
      await api(path, { method: 'POST', token, body });
      toast(success);
      await load(true);
    } catch (err) { toast(err.message || 'Action failed', 'error'); }
    finally { setBusyId(null); }
  }

  async function resetAdmin(school) {
    if (!confirm(`Reset the school admin password for ${school.name}? A temporary password will be shown once.`)) return;
    setBusyId(school.id);
    try {
      const token = (await getSession())?.token;
      const res = await api(`/admin/schools/${school.id}/reset-admin`, { method: 'POST', token });
      setResetInfo({ school, ...res });
    } catch (err) { toast(err.message || 'Reset failed', 'error'); }
    finally { setBusyId(null); }
  }

  async function removeSchool(school) {
    if (!confirm(`Deactivate "${school.name}"? Its data stays on the server and can be restored later.`)) return;
    setBusyId(school.id);
    try {
      const token = (await getSession())?.token;
      await api(`/admin/schools/${school.id}`, { method: 'DELETE', token });
      toast('School deactivated');
      await load(true);
    } catch (err) { toast(err.message || 'Could not deactivate', 'error'); }
    finally { setBusyId(null); }
  }

  return (
    <div className="space-y-5">
      <PageHeader title="Super Admin" icon={ShieldCheck} subtitle="Every school on METPORTAL, their subscriptions, MoMo payments and support actions."
        actions={<button type="button" className="btn-secondary" onClick={() => load()} disabled={loading}>{loading ? <Spinner /> : <RefreshCw className="size-4" />}Refresh</button>} />

      {error ? <Banner tone="danger" title="Could not reach the server">{error} The Super Admin panel needs internet access.</Banner> : null}

      <div className="grid grid-cols-2 gap-3 lg:grid-cols-5">
        <Stat label="Schools" value={totals.schools} icon={School} tone="green" />
        <Stat label="Paying" value={totals.active} icon={CheckCircle2} tone="green" sub="active subscriptions" />
        <Stat label="On trial" value={totals.trialing} icon={TrendingUp} tone="blue" sub="free trial running" />
        <Stat label="Unpaid" value={totals.unpaid} icon={AlertTriangle} tone="red" sub="past trial or expiry" />
        <Stat label="Collected" value={formatMoney(totals.collected, { compact: true })} icon={Wallet} tone="gold" sub="all recorded payments" />
      </div>

      <SuperAdminPasswordCard user={user} />
      <MfaSettingsCard user={user} onChanged={refreshSessionFromServer} />
      <SecurityCenter platform />

      <div className="flex flex-col gap-3 sm:flex-row sm:items-end">
        <Field label="Search schools" className="flex-1"><Input value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Name, phone or email" /></Field>
        <div className="flex flex-wrap gap-1.5">
          {[['all', 'All'], ['active', 'Active'], ['trial', 'Trial'], ['unpaid', 'Unpaid'], ['deleted', 'Deactivated']].map(([id, label]) => (
            <button key={id} type="button" onClick={() => setFilter(id)} className={cx('rounded-xl border px-3 py-2 text-xs font-semibold transition cursor-pointer', filter === id ? 'border-brand-500 bg-brand-50 text-brand-900 dark:border-brand-400 dark:bg-brand-500/10 dark:text-brand-200' : 'border-cream-300 text-zinc-600 dark:border-zinc-700 dark:text-zinc-300')}>{label}</button>
          ))}
        </div>
      </div>

      {loading && !data ? <Card className="p-10 text-center"><Spinner className="mx-auto size-6" /></Card> : null}

      {data && filtered.length === 0 ? <Card><EmptyState icon={School} title="No schools here" hint="Schools appear when a school admin registers a new school from the login screen." /></Card> : null}

      <div className="space-y-3">
        {filtered.map((s) => {
          const sub = s.subscription || {};
          const until = sub.paid_until || 0;
          const active = until > Date.now() && (sub.status === 'active' || sub.status === 'trial');
          const daysLeft = Math.ceil((until - Date.now()) / DAY);
          return (
            <Card key={s.id} className={cx('p-4 sm:p-5', s.deleted_at && 'opacity-60')}>
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-2">
                    <h3 className="text-base font-semibold text-zinc-900 dark:text-zinc-100">{s.name}</h3>
                    {s.deleted_at ? <Chip tone="red">Deactivated</Chip> : sub.status === 'active' && active ? <Chip tone="green">Active · {daysLeft} day{daysLeft === 1 ? '' : 's'} left</Chip> : sub.status === 'trial' && active ? <Chip tone="blue">Trial · {daysLeft} day{daysLeft === 1 ? '' : 's'} left</Chip> : <Chip tone="red">{until ? `Unpaid since ${new Date(until).toLocaleDateString('en-GB')}` : 'No subscription'}</Chip>}
                    {s.last_sync ? <Chip tone={Date.now() - Date.parse(s.last_sync) < DAY ? 'green' : 'zinc'} icon={Wifi}>Synced {relative(s.last_sync)}</Chip> : <Chip tone="zinc">Never synced</Chip>}
                  </div>
                  <p className="mt-1 text-sm text-zinc-500">{s.phone || 'No phone'}{s.email ? ` · ${s.email}` : ''} · {s.users} staff · {s.students} students · joined {new Date(s.created_at).toLocaleDateString('en-GB', { month: 'short', year: 'numeric' })}</p>
                  {until ? <p className="mt-0.5 text-xs text-zinc-400">Paid through {new Date(until).toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric' })}</p> : null}
                </div>
                {!s.deleted_at ? (
                  <div className="flex flex-wrap gap-1.5">
                    <button type="button" className="btn-primary btn-sm" onClick={() => setPayFor(s)} disabled={busyId === s.id}><CreditCard className="size-3.5" />Record payment</button>
                    <button type="button" className="btn-secondary btn-sm" onClick={() => quickOp(s, `/admin/schools/${s.id}/status`, { status: 'active', trial_days: 14 }, `14-day trial/extension given to ${s.name}`)} disabled={busyId === s.id}><Plus className="size-3.5" />Give 14 days</button>
                    <button type="button" className="btn-ghost btn-sm" onClick={() => quickOp(s, `/admin/schools/${s.id}/status`, { status: 'unpaid' }, `${s.name} marked unpaid`)} disabled={busyId === s.id}><Ban className="size-3.5" />Mark unpaid</button>
                    <button type="button" className="btn-ghost btn-sm" onClick={() => setBackupsFor(s)} disabled={busyId === s.id}><Archive className="size-3.5" />Backups</button>
                    <button type="button" className="btn-ghost btn-sm" onClick={() => resetAdmin(s)} disabled={busyId === s.id}><KeyRound className="size-3.5" />Reset admin password</button>
                    <button type="button" className="btn-ghost btn-sm text-red-600" onClick={() => removeSchool(s)} disabled={busyId === s.id}><Trash2 className="size-3.5" />Deactivate</button>
                  </div>
                ) : null}
              </div>
            </Card>
          );
        })}
      </div>

      {data?.payments?.length ? (
        <Card className="overflow-hidden">
          <CardHeader title="Recent MoMo payments" subtitle={`${data.payments.length} recorded · fee is ${formatMoney(data.fee || SUBSCRIPTION_FEE_PESEWAS)} per month`} />
          <div className="overflow-x-auto">
            <table className="w-full min-w-[640px] text-sm">
              <thead className="bg-cream-100 dark:bg-zinc-800/70">
                <tr>
                  <th className="table-head px-4 py-2.5">Date</th>
                  <th className="table-head px-4 py-2.5">School</th>
                  <th className="table-head px-4 py-2.5">Method</th>
                  <th className="table-head px-4 py-2.5">Reference</th>
                  <th className="table-head px-4 py-2.5 text-right">Months</th>
                  <th className="table-head px-4 py-2.5 text-right">Amount</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-cream-300/70 dark:divide-zinc-800">
                {data.payments.map((p) => {
                  const school = schools.find((s) => s.id === p.school_id);
                  return (
                    <tr key={p.id}>
                      <td className="px-4 py-2 whitespace-nowrap text-zinc-600 dark:text-zinc-300">{new Date(p.created_at).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' })}</td>
                      <td className="px-4 py-2 font-medium text-zinc-800 dark:text-zinc-100">{school?.name || p.school_id.slice(0, 8)}</td>
                      <td className="px-4 py-2 text-zinc-600 dark:text-zinc-300">{PAYMENT_METHOD_LABELS[p.method] || p.method}</td>
                      <td className="px-4 py-2 font-mono text-xs text-zinc-500">{p.reference || '—'}</td>
                      <td className="px-4 py-2 text-right tabular-nums">{p.months}</td>
                      <td className="px-4 py-2 text-right font-semibold tabular-nums">{formatMoney(p.amount)}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </Card>
      ) : null}

      {payFor ? <PaymentModal school={payFor} onClose={() => setPayFor(null)} onDone={() => { setPayFor(null); load(true); }} /> : null}
      {backupsFor ? <BackupsModal school={backupsFor} onClose={() => setBackupsFor(null)} /> : null}

      {resetInfo ? (
        <Modal open onClose={() => setResetInfo(null)} title="Temporary password" subtitle={resetInfo.school.name} size="sm"
          footer={<button type="button" className="btn-primary" onClick={() => setResetInfo(null)}>Done</button>}>
          <p className="text-sm text-zinc-600 dark:text-zinc-300">Give these to the school admin. They should change the password from Settings → My account after signing in.</p>
          <div className="mt-3 space-y-2 rounded-xl bg-cream-100 p-4 text-sm dark:bg-zinc-800">
            <p><span className="text-zinc-500">Username:</span> <strong className="font-mono">{resetInfo.username}</strong></p>
            <p><span className="text-zinc-500">Temporary password:</span> <strong className="font-mono text-lg">{resetInfo.temp_password}</strong></p>
          </div>
        </Modal>
      ) : null}
    </div>
  );
}

/**
 * Super Admins do not have access to Settings -> My account. Keep their self-service
 * password change here, against the authenticated server endpoint.
 *
 * The server owns the authoritative credential. After it succeeds, write a fresh local
 * PBKDF2 hash directly to IndexedDB so offline login uses the new password. A direct put
 * is intentional: generic repo updates queue a users sync, which is not the Super Admin
 * credential-change path. The existing session token remains valid.
 */
export function SuperAdminPasswordCard({ user }) {
  const [form, setForm] = useState({ current: '', next: '', confirm: '' });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [done, setDone] = useState('');

  async function changePw(e) {
    e.preventDefault();
    setError('');
    setDone('');
    if (form.next.length < 6) { setError('New password must be at least 6 characters.'); return; }
    if (form.next !== form.confirm) { setError('New passwords do not match.'); return; }
    if (!user?.id) { setError('Your account session is unavailable. Sign in again.'); return; }

    setBusy(true);
    let changedOnServer = false;
    try {
      const session = await getSession();
      if (!session?.token) throw new Error('Not signed in. Sign out and sign in again while online.');
      const res = await api('/auth/change-password', {
        method: 'POST',
        token: session.token,
        body: { current_password: form.current, new_password: form.next },
      });
      changedOnServer = true;

      const pw = await hashPassword(form.next);
      const local = await db.users.get(user.id);
      const updated = {
        ...(local || user),
        ...(res?.user || {}),
        id: user.id,
        updated_at: res?.user?.updated_at || new Date().toISOString(),
        device_id: local?.device_id || user.device_id || res?.user?.device_id || 'local',
        password_hash: pw.hash,
        password_salt: pw.salt,
        password_iterations: pw.iterations,
      };
      // Do not use repo.update here: Super Admin user records are not generic sync pushes.
      await db.users.put(updated);
      await setSession({ ...session, user: publicUser(updated), school: session.school || null });

      setForm({ current: '', next: '', confirm: '' });
      setDone('Password changed. Your current session stays signed in; use the new password next time.');
    } catch (err) {
      if (changedOnServer) {
        // The server change cannot be rolled back locally. Do not claim that it failed.
        setForm({ current: '', next: '', confirm: '' });
        setDone('Password changed on the server. Sign in again while online if this device cannot update its offline login.');
      } else {
        setError(err.message || 'Could not change password.');
      }
    } finally {
      setBusy(false);
    }
  }

  return (
    <Card className="p-5">
      <div className="flex items-start gap-3">
        <span className="flex size-10 shrink-0 items-center justify-center rounded-xl bg-brand-50 text-brand-700 dark:bg-brand-500/10 dark:text-brand-300"><KeyRound className="size-5" /></span>
        <div>
          <h2 className="text-base font-semibold text-zinc-900 dark:text-zinc-100">Your Super Admin account</h2>
          <p className="mt-0.5 text-sm text-zinc-500 dark:text-zinc-400">Signed in as {user?.username ? <strong className="font-medium">@{user.username}</strong> : 'your account'}. Change your own password here.</p>
        </div>
      </div>
      <form onSubmit={changePw} className="mt-4 space-y-3">
        {error ? <Banner tone="danger">{error}</Banner> : null}
        {done ? <Banner tone="success">{done}</Banner> : null}
        <Field label="Current password" required>
          <Input type="password" value={form.current} onChange={(e) => setForm((f) => ({ ...f, current: e.target.value }))} autoComplete="current-password" required />
        </Field>
        <div className="grid gap-3 sm:grid-cols-2">
          <Field label="New password" required hint="At least 6 characters">
            <Input type="password" value={form.next} onChange={(e) => setForm((f) => ({ ...f, next: e.target.value }))} autoComplete="new-password" required minLength={6} />
          </Field>
          <Field label="Confirm new password" required>
            <Input type="password" value={form.confirm} onChange={(e) => setForm((f) => ({ ...f, confirm: e.target.value }))} autoComplete="new-password" required />
          </Field>
        </div>
        <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
          <p className="text-xs text-zinc-500 dark:text-zinc-400">The new password is required the next time you sign in.</p>
          <button type="submit" className="btn-primary" disabled={busy}>{busy ? <Spinner /> : <KeyRound className="size-4" />}Change password</button>
        </div>
      </form>
    </Card>
  );
}

function PaymentModal({ school, onClose, onDone }) {
  const [form, setForm] = useState({ amount: String((SUBSCRIPTION_FEE_PESEWAS / 100).toFixed(2)), months: '1', method: 'momo_mtn', reference: '' });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const amountPesewas = parseMoneyToPesewas(form.amount);

  async function submit(e) {
    e.preventDefault();
    setError('');
    if (!amountPesewas || amountPesewas <= 0) { setError('Enter the amount received in GH₵.'); return; }
    setBusy(true);
    try {
      const token = (await getSession())?.token;
      await api(`/admin/schools/${school.id}/payment`, { method: 'POST', token, body: { amount: amountPesewas, months: Number(form.months) || 1, method: form.method, reference: form.reference.trim() } });
      toast(`Payment recorded · ${school.name} extended`);
      onDone();
    } catch (err) { setError(err.message || 'Could not record payment.'); }
    finally { setBusy(false); }
  }

  return (
    <Modal open onClose={onClose} title="Record MoMo payment" subtitle={`${school.name} · current status: ${school.subscription?.status || 'none'}`}
      footer={<><button type="button" className="btn-secondary" onClick={onClose} disabled={busy}>Cancel</button><button type="submit" form="pay-form" className="btn-primary" disabled={busy}>{busy ? <Spinner /> : <CheckCircle2 className="size-4" />}Record payment</button></>}>
      <form id="pay-form" onSubmit={submit} className="space-y-3">
        {error ? <Banner tone="danger">{error}</Banner> : null}
        <div className="grid gap-3 sm:grid-cols-2">
          <Field label="Amount received (GH₵)" required hint={`Suggested: ${formatMoney(SUBSCRIPTION_FEE_PESEWAS * (Number(form.months) || 1))} for ${form.months} month(s)`}>
            <Input inputMode="decimal" value={form.amount} onChange={(e) => setForm((f) => ({ ...f, amount: e.target.value }))} required />
          </Field>
          <Field label="Months covered" required>
            <Select value={form.months} onChange={(e) => setForm((f) => ({ ...f, months: e.target.value, amount: (SUBSCRIPTION_FEE_PESEWAS * Number(e.target.value) / 100).toFixed(2) }))}>
              {[1, 2, 3, 6, 12].map((m) => <option key={m} value={m}>{m} month{m === 1 ? '' : 's'}</option>)}
            </Select>
          </Field>
          <Field label="Payment method" required>
            <Select value={form.method} onChange={(e) => setForm((f) => ({ ...f, method: e.target.value }))}>
              {PAYMENT_METHODS.map((m) => <option key={m} value={m}>{PAYMENT_METHOD_LABELS[m] || m}</option>)}
            </Select>
          </Field>
          <Field label="MoMo transaction ID / reference" hint="Optional, from the parent's SMS">
            <Input value={form.reference} onChange={(e) => setForm((f) => ({ ...f, reference: e.target.value }))} placeholder="e.g. MP240614.1234.A56789" />
          </Field>
        </div>
        <p className="text-xs text-zinc-500">Recording this payment extends the school&apos;s paid period from {school.subscription?.paid_until > Date.now() ? new Date(school.subscription.paid_until).toLocaleDateString('en-GB') : 'today'} and unlocks editing on their devices the next time they sync.</p>
      </form>
    </Modal>
  );
}

function relative(iso) {
  const ms = Date.now() - Date.parse(iso);
  if (!Number.isFinite(ms)) return 'recently';
  if (ms < 3600000) return `${Math.max(1, Math.round(ms / 60000))}m ago`;
  if (ms < DAY) return `${Math.round(ms / 3600000)}h ago`;
  return `${Math.round(ms / DAY)}d ago`;
}

/** Server snapshots for one school: list, back up now, download, restore (typed confirm), delete. */
function BackupsModal({ school, onClose }) {
  const [state, setState] = useState({ loading: true, backups: [], error: '' });
  const [busy, setBusy] = useState(false);
  const [restoring, setRestoring] = useState(null); // backup awaiting typed confirmation
  const [restoreText, setRestoreText] = useState('');
  const [restoreError, setRestoreError] = useState('');

  const token = async () => (await getSession())?.token;

  const load = useCallback(async () => {
    setState((s) => ({ ...s, loading: true, error: '' }));
    try {
      const res = await api(`/backups/admin/list?school_id=${encodeURIComponent(school.id)}`, { token: await token() });
      setState({ loading: false, backups: res.backups || [], error: '' });
    } catch (err) { setState({ loading: false, backups: [], error: err.message || 'Could not load backups.' }); }
  }, [school.id]);
  useEffect(() => { load(); }, [load]);

  async function createNow() {
    setBusy(true);
    try { await api(`/backups/admin/${school.id}/create`, { method: 'POST', token: await token() }); toast('Snapshot created'); await load(); }
    catch (err) { toast(err.message || 'Backup failed', 'error'); }
    finally { setBusy(false); }
  }

  async function download(b) {
    setBusy(true);
    try {
      const res = await fetch(`/api/backups/admin/${b.id}/download`, { headers: { Authorization: `Bearer ${await token()}` } });
      if (!res.ok) throw new Error('Download failed.');
      const blob = await res.blob();
      const a = document.createElement('a');
      a.href = URL.createObjectURL(blob);
      a.download = `metportal-backup-${(school.name || 'school').replace(/[^a-z0-9]+/gi, '-').toLowerCase()}-${String(b.created_at).slice(0, 10)}.json`;
      document.body.appendChild(a); a.click(); a.remove();
      setTimeout(() => URL.revokeObjectURL(a.href), 5000);
    } catch (err) { toast(err.message || 'Download failed', 'error'); }
    finally { setBusy(false); }
  }

  async function doRestore() {
    if (!restoring) return;
    setBusy(true); setRestoreError('');
    try {
      const res = await api(`/backups/admin/${restoring.id}/restore`, { method: 'POST', token: await token(), body: { confirm: 'RESTORE' } });
      setRestoring(null); setRestoreText('');
      toast(`Restored ${res.restored} records — devices pull them on their next sync`);
      await load();
    } catch (err) { setRestoreError(err.message || 'Restore failed.'); }
    finally { setBusy(false); }
  }

  async function remove(b) {
    if (!confirm('Delete this snapshot permanently?')) return;
    setBusy(true);
    try { await api(`/backups/admin/${b.id}`, { method: 'DELETE', token: await token() }); toast('Snapshot deleted'); await load(); }
    catch (err) { toast(err.message || 'Delete failed', 'error'); }
    finally { setBusy(false); }
  }

  const kb = (n) => (n > 1024 * 1024 ? `${(n / 1024 / 1024).toFixed(1)} MB` : `${Math.max(1, Math.round(n / 1024))} KB`);
  return (
    <Modal open onClose={onClose} title={`Backups · ${school.name}`} subtitle="Automatic weekly snapshots kept on the server." size="lg">
      <div className="space-y-3">
        {state.error ? <Banner tone="danger">{state.error}</Banner> : null}
        <div className="flex justify-end">
          <button type="button" className="btn-primary btn-sm" onClick={createNow} disabled={busy}>{busy ? <Spinner /> : <CloudUpload className="size-4" />}Back up now</button>
        </div>
        {state.loading ? <div className="p-6 text-center"><Spinner className="mx-auto" /></div> : state.backups.length === 0 ? (
          <p className="rounded-xl bg-cream-100 px-4 py-3 text-sm text-zinc-600 dark:bg-zinc-800/60 dark:text-zinc-300">No snapshots yet for this school. The weekly cron creates one automatically, or use &ldquo;Back up now&rdquo;.</p>
        ) : (
          <ul className="divide-y divide-cream-300/70 dark:divide-zinc-800">
            {state.backups.map((b) => (
              <li key={b.id} className="flex flex-wrap items-center justify-between gap-2 py-2.5 text-sm">
                <span className="text-zinc-700 dark:text-zinc-200">{new Date(b.created_at).toLocaleString()} · {b.record_count} records · {kb(b.size)}</span>
                <span className="flex gap-1">
                  <button type="button" className="btn-ghost btn-sm" onClick={() => download(b)} disabled={busy} title="Download"><Download className="size-3.5" /></button>
                  <button type="button" className="btn-secondary btn-sm" onClick={() => { setRestoring(b); setRestoreText(''); setRestoreError(''); }} disabled={busy}><RotateCcw className="size-3.5" />Restore</button>
                  <button type="button" className="btn-ghost btn-sm text-red-600" onClick={() => remove(b)} disabled={busy} title="Delete snapshot"><Trash2 className="size-3.5" /></button>
                </span>
              </li>
            ))}
          </ul>
        )}
        <p className="text-xs leading-relaxed text-zinc-500 dark:text-zinc-400">Restoring writes the snapshot&rsquo;s records back to the server with a fresh timestamp, so every device pulls them on its next sync. Records created after the snapshot are kept. A snapshot of the current state is taken first, so a restore can be undone.</p>
      </div>

      {restoring ? (
        <div className="mt-4 rounded-2xl border border-red-300 bg-red-50/60 p-4 dark:border-red-500/40 dark:bg-red-500/10">
          <p className="text-sm font-semibold text-zinc-900 dark:text-zinc-50">Restore {school.name} to {new Date(restoring.created_at).toLocaleString()}?</p>
          <p className="mt-1 text-xs leading-relaxed text-zinc-600 dark:text-zinc-300">{restoring.record_count} records will be written back. Staff accounts return to how they were then (later password changes are reverted). The current state is snapshotted first.</p>
          {restoreError ? <div className="mt-2"><Banner tone="danger">{restoreError}</Banner></div> : null}
          <div className="mt-3 flex flex-wrap items-center gap-2">
            <Input value={restoreText} onChange={(e) => setRestoreText(e.target.value)} placeholder="Type RESTORE to confirm" className="w-56" autoCapitalize="characters" />
            <button type="button" className="btn-primary" onClick={doRestore} disabled={busy || restoreText.trim().toUpperCase() !== 'RESTORE'}>{busy ? <Spinner /> : <RotateCcw className="size-4" />}Restore now</button>
            <button type="button" className="btn-ghost" onClick={() => setRestoring(null)} disabled={busy}>Cancel</button>
          </div>
        </div>
      ) : null}
    </Modal>
  );
}
