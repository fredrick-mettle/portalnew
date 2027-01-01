import { useEffect, useState } from 'react';
import { KeyRound, ShieldCheck } from 'lucide-react';
import { api } from '../sync/api.js';
import { getSession } from '../sync/engine.js';
import { Banner, Card, Chip, Field, Input, Spinner } from './kit.jsx';

const ADMIN_ROLES = ['super_admin', 'school_admin', 'headteacher'];

/** Self-service authenticator-app enrollment for administrator accounts. */
export default function MfaSettingsCard({ user, onChanged }) {
  const [enabled, setEnabled] = useState(Boolean(user?.mfa_enabled));
  const [currentPassword, setCurrentPassword] = useState('');
  const [setup, setSetup] = useState(null);
  const [code, setCode] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [done, setDone] = useState('');

  async function request(path, body) {
    const token = (await getSession())?.token;
    if (!token) throw new Error('Sign in again while online to manage two-factor authentication.');
    return api(path, { method: body ? 'POST' : 'GET', token, ...(body ? { body } : {}) });
  }

  useEffect(() => {
    let alive = true;
    setEnabled(Boolean(user?.mfa_enabled));
    if (!user?.id || !ADMIN_ROLES.includes(user.role)) return undefined;
    request('/auth/mfa/status').then((res) => { if (alive) setEnabled(Boolean(res?.enabled)); }).catch(() => {});
    return () => { alive = false; };
  }, [user?.id, user?.mfa_enabled]);

  async function run(action) {
    setBusy(true); setError(''); setDone('');
    try {
      if (!currentPassword) throw new Error('Enter your current password first.');
      if (action === 'setup') {
        const res = await request('/auth/mfa/setup', { current_password: currentPassword });
        setSetup(res);
        setDone('Setup key created. Add it to your authenticator app, then enter the 6-digit code below.');
      } else if (action === 'enable') {
        if (code.length !== 6) throw new Error('Enter the 6-digit authenticator code.');
        const res = await request('/auth/mfa/enable', { current_password: currentPassword, code });
        setEnabled(true); setSetup(null); setCode(''); setCurrentPassword('');
        setDone('Two-factor authentication is enabled. Your next online sign-in will require the authenticator code.');
        await onChanged?.(res.user);
      } else if (action === 'disable') {
        if (code.length !== 6) throw new Error('Enter a current authenticator code to disable 2FA.');
        const res = await request('/auth/mfa/disable', { current_password: currentPassword, code });
        setEnabled(false); setCode(''); setCurrentPassword('');
        setDone('Two-factor authentication is disabled.');
        await onChanged?.(res.user);
      }
    } catch (err) { setError(err?.message || 'Could not update two-factor authentication.'); }
    finally { setBusy(false); }
  }

  if (!ADMIN_ROLES.includes(user?.role)) {
    return <Card className="p-5"><h2 className="flex items-center gap-2 text-base font-semibold"><ShieldCheck className="size-5" />Two-factor authentication</h2><p className="mt-2 text-sm text-zinc-500">Administrator accounts can use an authenticator app for an additional sign-in step.</p></Card>;
  }

  return (
    <Card className="p-5">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 className="flex items-center gap-2 text-base font-semibold text-zinc-900 dark:text-zinc-100"><ShieldCheck className="size-5 text-brand-700 dark:text-brand-300" />Two-factor authentication</h2>
          <p className="mt-1 text-sm text-zinc-500 dark:text-zinc-400">Use an authenticator app as a second step when signing in.</p>
        </div>
        <Chip tone={enabled ? 'green' : 'zinc'}>{enabled ? 'Enabled' : 'Not enabled'}</Chip>
      </div>
      {error ? <Banner tone="danger" className="mt-4">{error}</Banner> : null}
      {done ? <Banner tone="success" className="mt-4">{done}</Banner> : null}
      <div className="mt-4 space-y-3">
        <Field label="Password for 2FA" required>
          <Input type="password" autoComplete="current-password" value={currentPassword} onChange={(e) => setCurrentPassword(e.target.value)} placeholder="Your current password" />
        </Field>
        {!enabled && !setup ? (
          <button type="button" className="btn-primary" onClick={() => run('setup')} disabled={busy || !currentPassword}>{busy ? <Spinner /> : <KeyRound className="size-4" />}Generate setup key</button>
        ) : null}
        {setup ? (
          <div className="rounded-2xl border border-brand-200 bg-brand-50 p-4 dark:border-brand-500/30 dark:bg-brand-500/10">
            <p className="text-sm font-semibold text-brand-900 dark:text-brand-100">1. Add this key to your authenticator app</p>
            <p className="mt-1 text-xs leading-relaxed text-brand-800 dark:text-brand-200">Use the manual entry key if you cannot scan a QR code. The app should use SHA-1, 6 digits and a 30-second interval.</p>
            <code className="mt-3 block break-all rounded-xl bg-white px-3 py-2 font-mono text-sm font-bold text-brand-950 dark:bg-zinc-900 dark:text-brand-100">{setup.secret}</code>
            <p className="mt-3 text-sm font-semibold text-brand-900 dark:text-brand-100">2. Enter the code shown by the app</p>
            <div className="mt-2 flex flex-col gap-2 sm:flex-row">
              <Input inputMode="numeric" autoComplete="one-time-code" maxLength={6} value={code} onChange={(e) => setCode(e.target.value.replace(/\D/g, '').slice(0, 6))} placeholder="000000" className="sm:max-w-40" />
              <button type="button" className="btn-primary" onClick={() => run('enable')} disabled={busy || code.length !== 6 || !currentPassword}>{busy ? <Spinner /> : <ShieldCheck className="size-4" />}Enable 2FA</button>
            </div>
            <button type="button" className="btn-ghost btn-sm mt-2" onClick={() => { setSetup(null); setCode(''); setDone(''); }}>Cancel setup</button>
          </div>
        ) : null}
        {enabled ? (
          <div className="rounded-2xl border border-cream-300 p-4 dark:border-zinc-800">
            <p className="text-sm font-semibold text-zinc-800 dark:text-zinc-100">To disable 2FA, enter your current authenticator code.</p>
            <div className="mt-2 flex flex-col gap-2 sm:flex-row">
              <Input inputMode="numeric" autoComplete="one-time-code" maxLength={6} value={code} onChange={(e) => setCode(e.target.value.replace(/\D/g, '').slice(0, 6))} placeholder="000000" className="sm:max-w-40" />
              <button type="button" className="btn-secondary" onClick={() => run('disable')} disabled={busy || code.length !== 6 || !currentPassword}>{busy ? <Spinner /> : null}Disable 2FA</button>
            </div>
          </div>
        ) : null}
        <p className="text-xs leading-relaxed text-zinc-500 dark:text-zinc-400">While 2FA is enabled, offline password-only sign-in is not allowed. Connect to the internet once to verify your authenticator code. The secret is stored only on the server.</p>
      </div>
    </Card>
  );
}
