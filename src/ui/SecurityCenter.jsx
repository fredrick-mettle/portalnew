import { useCallback, useEffect, useState } from 'react';
import { Activity, BellRing, RefreshCw, ShieldCheck } from 'lucide-react';
import { api } from '../sync/api.js';
import { getSession } from '../sync/engine.js';
import { Banner, Card, Chip, Spinner } from './kit.jsx';

function time(value) {
  if (!value) return '—';
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? String(value) : date.toLocaleString();
}

function statusTone(status) {
  return ['sent', 'active', 'recent', 'success'].includes(status) ? 'green'
    : ['failed', 'blocked', 'stale', 'due'].includes(status) ? 'red'
      : ['queued', 'sending', 'pending'].includes(status) ? 'gold' : 'zinc';
}

/** Shared school/platform security, notification and backup-health panel. */
export default function SecurityCenter({ platform = false, monitoringOnly = false, schoolName = '' }) {
  const [audit, setAudit] = useState([]);
  const [notifications, setNotifications] = useState(null);
  const [monitoring, setMonitoring] = useState(null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const load = useCallback(async () => {
    setLoading(true); setError('');
    try {
      const token = (await getSession())?.token;
      if (!token) throw new Error('Sign in online to load security and monitoring information.');
      if (monitoringOnly && !platform) {
        const monitorRes = await api('/monitoring', { token });
        setMonitoring(monitorRes); setAudit([]); setNotifications(null);
        return;
      }
      if (platform) {
        const [auditRes, monitorRes] = await Promise.all([
          api('/admin/audit', { token }), api('/admin/monitoring', { token }),
        ]);
        setAudit(auditRes?.events || []); setMonitoring(monitorRes); setNotifications(null);
      } else {
        const [auditRes, notificationRes, monitorRes] = await Promise.all([
          api('/audit', { token }), api('/notifications', { token }), api('/monitoring', { token }),
        ]);
        setAudit(auditRes?.events || []); setNotifications(notificationRes); setMonitoring(monitorRes);
      }
    } catch (err) { setError(err?.message || 'Could not load security information.'); }
    finally { setLoading(false); }
  }, [platform, monitoringOnly]);

  useEffect(() => { load(); }, [load]);

  async function processQueue() {
    setBusy(true); setError('');
    try {
      const result = await api('/notifications/process', { method: 'POST', token: (await getSession())?.token, body: {} });
      await load();
      setError(result?.failed || result?.blocked ? 'Queue processed. Some messages need attention; see their status below.' : '');
    } catch (err) { setError(err?.message || 'Could not process the queue.'); }
    finally { setBusy(false); }
  }

  async function retry(id) {
    setBusy(true); setError('');
    try {
      await api('/notifications/retry', { method: 'POST', token: (await getSession())?.token, body: { id } });
      await load();
    } catch (err) { setError(err?.message || 'Could not retry that notification.'); }
    finally { setBusy(false); }
  }

  const events = notifications?.events || [];
  return (
    <div className="space-y-5">
      <div className="no-print flex flex-wrap items-center justify-between gap-3">
        <div><h2 className="flex items-center gap-2 text-lg font-semibold"><ShieldCheck className="size-5 text-brand-700" />{platform ? 'Platform security & monitoring' : 'Security, notifications & monitoring'}</h2><p className="mt-1 text-sm text-zinc-500">{schoolName || 'School'} · server-side activity and delivery status</p></div>
        <button type="button" className="btn-secondary btn-sm" onClick={load} disabled={loading}>{loading ? <Spinner /> : <RefreshCw className="size-4" />}Refresh</button>
      </div>
      {error ? <Banner tone={error.startsWith('Queue processed') ? 'warning' : 'danger'}>{error}</Banner> : null}
      {loading && !monitoring ? <Card className="p-6"><Spinner className="size-5" /> <span className="ml-2 text-sm">Loading server status…</span></Card> : null}

      {!monitoringOnly ? (
        <>
          {!platform ? (
            <Card className="p-5">
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div><h3 className="flex items-center gap-2 font-semibold"><BellRing className="size-5 text-brand-700" />Automated guardian notifications</h3><p className="mt-1 text-sm text-zinc-500">WhatsApp/SMS are queued only after each guardian’s consent and the school setting are checked.</p></div>
                <button type="button" className="btn-secondary btn-sm" onClick={processQueue} disabled={busy}>{busy ? <Spinner /> : <RefreshCw className="size-4" />}Process queue</button>
              </div>
              <div className="mt-4 flex flex-wrap gap-2">
                <Chip tone={notifications?.provider?.whatsapp ? 'green' : 'zinc'}>WhatsApp provider: {notifications?.provider?.whatsapp ? 'configured' : 'not configured'}</Chip>
                <Chip tone={notifications?.provider?.sms ? 'green' : 'zinc'}>SMS provider: {notifications?.provider?.sms ? 'configured' : 'not configured'}</Chip>
              </div>
              <Banner tone="info" className="mt-4">A <strong>sent</strong> status means the messaging provider accepted the request. It does not mean the guardian read or received the message on their phone.</Banner>
              <div className="mt-4 overflow-x-auto">
                <table className="w-full text-sm"><thead><tr className="text-left text-xs text-zinc-500"><th className="py-2">Created</th><th>Event</th><th>Channel</th><th>Status</th><th>Attempts</th><th>Provider / error</th><th></th></tr></thead>
                  <tbody className="divide-y divide-cream-300 dark:divide-zinc-800">
                    {events.map((event) => <tr key={event.id}><td className="py-2 text-xs">{time(event.created_at)}</td><td className="py-2">{event.event_type}</td><td className="py-2 capitalize">{event.channel}</td><td className="py-2"><Chip tone={statusTone(event.status)}>{event.status}</Chip></td><td className="py-2">{event.attempts || 0}</td><td className="max-w-64 py-2 text-xs text-zinc-500">{event.provider_status || event.error || '—'}</td><td className="py-2 text-right">{['failed', 'blocked'].includes(event.status) ? <button type="button" className="btn-ghost btn-sm" onClick={() => retry(event.id)} disabled={busy}>Retry</button> : null}</td></tr>)}
                  </tbody></table>
                {!events.length ? <p className="py-4 text-sm text-zinc-500">No notification events yet.</p> : null}
              </div>
            </Card>
          ) : null}

          <Card className="p-5">
            <h3 className="font-semibold">Audit log</h3>
            <p className="mt-1 text-sm text-zinc-500">Security-relevant actions are stored separately from synced school records and backups.</p>
            <div className="mt-4 overflow-x-auto"><table className="w-full text-sm"><thead><tr className="text-left text-xs text-zinc-500"><th className="py-2">When</th><th>Action</th><th>Actor</th><th>Status</th><th>Details</th></tr></thead><tbody className="divide-y divide-cream-300 dark:divide-zinc-800">{audit.map((event) => <tr key={event.id}><td className="py-2 text-xs">{time(event.created_at)}</td><td className="py-2 font-mono text-xs">{event.action}</td><td className="py-2">{event.actor_name || 'System'}{event.actor_role ? ` · ${event.actor_role}` : ''}</td><td className="py-2"><Chip tone={statusTone(event.status)}>{event.status}</Chip></td><td className="max-w-72 py-2 text-xs text-zinc-500">{Object.keys(event.details || {}).length ? JSON.stringify(event.details) : '—'}</td></tr>)}</tbody></table>{!audit.length ? <p className="py-4 text-sm text-zinc-500">No audit events yet.</p> : null}</div>
          </Card>
        </>
      ) : null}

      <Card className="p-5">
        <h3 className="flex items-center gap-2 font-semibold"><Activity className="size-5 text-brand-700" />Backup &amp; sync status</h3>
        <p className="mt-1 text-sm text-zinc-500">Metadata only — student records and backup contents are not shown here.</p>
        <div className="mt-4 overflow-x-auto"><table className="w-full text-sm"><thead><tr className="text-left text-xs text-zinc-500"><th className="py-2">School</th><th>Last sync</th><th>Sync</th><th>Latest backup</th><th>Backup</th><th>Snapshots</th></tr></thead><tbody className="divide-y divide-cream-300 dark:divide-zinc-800">{(monitoring?.schools || []).map((row) => <tr key={row.id}><td className="py-2 font-medium">{row.name}</td><td className="py-2 text-xs">{time(row.last_sync)}</td><td className="py-2"><Chip tone={statusTone(row.sync_status)}>{row.sync_status}</Chip></td><td className="py-2 text-xs">{row.latest_backup ? time(row.latest_backup.created_at) : '—'}</td><td className="py-2"><Chip tone={statusTone(row.backup_status)}>{row.backup_status}</Chip></td><td className="py-2">{row.backup_count}</td></tr>)}</tbody></table>{monitoring && !(monitoring.schools || []).length ? <p className="py-4 text-sm text-zinc-500">No school monitoring records yet.</p> : null}</div>
      </Card>
    </div>
  );
}
