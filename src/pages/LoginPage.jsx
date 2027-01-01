// Sign-in and school registration. Works offline with a previously used account.
import { useState } from 'react';
import { Link } from 'react-router-dom';
import { BookOpen, Eye, EyeOff, LogIn, School, WifiOff, UserPlus, Languages, Sparkles, SearchCheck, ShieldCheck } from 'lucide-react';
import { useApp } from '../ui/context.js';
import { useT, setPrefs } from '../ui/usePrefs.js';
import { LANGUAGES } from '../i18n/translations.js';
import { Field, Input, Banner, Spinner, cx } from '../ui/kit.jsx';
import { api } from '../sync/api.js';
import { db } from '../db/db.js';
import { setMeta } from '../db/repo.js';
import { setSession } from '../sync/engine.js';
import { publicUser, hashPassword } from '../../shared/password.js';

export default function LoginPage() {
  const { login, verifyMfa, online, enterDemo } = useApp();
  const [demoBusy, setDemoBusy] = useState(false);
  const { t, prefs } = useT();
  const [mode, setMode] = useState(() => {
    try { return new URLSearchParams(window.location.search).get('mode') === 'register' ? 'register' : 'signin'; } catch { return 'signin'; }
  }); // 'signin' | 'register'
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [info, setInfo] = useState('');
  const [showPw, setShowPw] = useState(false);
  const [mfaChallenge, setMfaChallenge] = useState(null);
  const [mfaCode, setMfaCode] = useState('');
  const [mfaBusy, setMfaBusy] = useState(false);
  const [form, setForm] = useState({ username: '', password: '', school_name: '', admin_name: '', phone: '' });

  const set = (k) => (e) => setForm((f) => ({ ...f, [k]: e.target.value }));

  async function onSignIn(e) {
    e.preventDefault();
    setBusy(true); setError(''); setInfo('');
    const res = await login({ username: form.username, password: form.password });
    setBusy(false);
    if (res?.requiresMfa) {
      setMfaChallenge(res.challenge);
      setMfaCode('');
      setError('');
    } else if (res?.error) setError(res.error);
    else if (res?.offline) setInfo('Signed in offline. Your changes will sync when you get internet.');
  }

  async function onVerifyMfa(e) {
    e.preventDefault();
    setMfaBusy(true); setError('');
    const res = await verifyMfa({ challenge: mfaChallenge, code: mfaCode, password: form.password, username: form.username });
    setMfaBusy(false);
    if (res?.error) setError(res.error);
    else { setMfaChallenge(null); setMfaCode(''); }
  }

  async function onRegister(e) {
    e.preventDefault();
    setBusy(true); setError(''); setInfo('');
    const username = form.username.trim().toLowerCase();
    try {
      if (!online) {
        // Offline registration: create the school on this device; the first sync sends it up.
        const { createSchoolLocally } = await import('../db/ops.js');
        const { school, user } = await createSchoolLocally({
          schoolName: form.school_name.trim(), adminName: form.admin_name.trim(), username, password: form.password,
        });
        const session = { token: null, user: publicUser(user), school, offlineCreated: true };
        await setSession(session);
        await setMeta('active_user_id', user.id);
        window.location.href = '/setup';
        return;
      }
      const res = await api('/auth/register-school', {
        method: 'POST',
        body: { school_name: form.school_name.trim(), admin_name: form.admin_name.trim(), username, password: form.password, phone: form.phone.trim() },
      });
      const localUser = {
        ...res.user,
        password_hash: res.user.password_hash || null,
        password_salt: res.user.password_salt || null,
        password_iterations: res.user.password_iterations || null,
      };
      if (!localUser.password_hash) {
        const pw = await hashPassword(form.password);
        Object.assign(localUser, { password_hash: pw.hash, password_salt: pw.salt, password_iterations: pw.iterations });
      }
      await db.users.put(localUser);
      if (res.school) await db.schools.put(res.school);
      if (res.subscription) await setMeta('subscription', { status: res.subscription.status, paid_until: res.subscription.paid_until, last_checked_at: Date.now(), trial: true });
      const session = { token: res.token, expires_at: res.expires_at, user: publicUser(localUser), school: res.school || null };
      await setSession(session);
      await setMeta('active_user_id', localUser.id);
      await setMeta(`token:${localUser.id}`, res.token);
      window.location.href = '/setup';
    } catch (err) {
      setError(err.message || 'Could not register. Try again.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="public-page flex min-h-dvh flex-col bg-cream-100 dark:bg-zinc-950">
      <div className="public-hero relative overflow-hidden bg-brand-800 pb-24 pt-10 text-white dark:bg-brand-950">
        <div className="pointer-events-none absolute -right-24 -top-24 size-80 rounded-full bg-brand-700/60 blur-2xl" />
        <div className="pointer-events-none absolute -bottom-32 -left-16 size-72 rounded-full bg-gold-500/20 blur-2xl" />
        <div className="relative mx-auto flex max-w-md flex-col items-center px-6 text-center">
          <span className="flex size-16 items-center justify-center rounded-2xl bg-white/10 ring-1 ring-white/20 shadow-pop">
            <BookOpen className="size-8 text-gold-300" />
          </span>
          <h1 className="mt-4 font-display text-3xl font-semibold tracking-tight">METPORTAL</h1>
          <p className="mt-2 text-sm text-brand-100/90">Results, report cards and school records for private basic schools in Ghana. Works offline.</p>
        </div>
      </div>

      <div className="relative mx-auto -mt-16 w-full max-w-md px-4 pb-12">
        <div className="card p-4 shadow-pop sm:p-6">
          <div className="mb-5 flex flex-wrap items-center justify-between gap-2">
            <div className="login-mode-switch flex gap-1 rounded-xl bg-cream-200 p-1 dark:bg-zinc-800">
              <button type="button" onClick={() => { setMode('signin'); setError(''); }}
                className={cx('flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-sm font-semibold transition cursor-pointer', mode === 'signin' ? 'bg-white text-brand-900 shadow-sm dark:bg-zinc-700 dark:text-white' : 'text-zinc-600 dark:text-zinc-400')}>
                <LogIn className="size-4" />{t('auth.signin')}
              </button>
              <button type="button" onClick={() => { setMode('register'); setError(''); }}
                className={cx('flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-sm font-semibold transition cursor-pointer', mode === 'register' ? 'bg-white text-brand-900 shadow-sm dark:bg-zinc-700 dark:text-white' : 'text-zinc-600 dark:text-zinc-400')}>
                <UserPlus className="size-4" />Register
              </button>
            </div>
            <label className="login-language relative">
              <Languages className="pointer-events-none absolute left-2 top-1/2 size-4 -translate-y-1/2 text-zinc-400" />
              <select value={prefs.lang} onChange={(e) => setPrefs({ lang: e.target.value })} aria-label={t('settings.language')}
                className="rounded-lg border border-zinc-300 bg-white py-1.5 pl-7 pr-1 text-xs font-medium dark:border-zinc-700 dark:bg-zinc-900">
                {LANGUAGES.map((l) => <option key={l.code} value={l.code}>{l.label}</option>)}
              </select>
            </label>
          </div>

          {!online ? <Banner tone="info" icon={WifiOff} className="mb-4">You are offline. You can sign in with an account that has been used on this device before.</Banner> : null}
          {error ? <Banner tone="danger" className="mb-4">{error}</Banner> : null}
          {info ? <Banner tone="success" className="mb-4">{info}</Banner> : null}

          {mfaChallenge ? (
            <form onSubmit={onVerifyMfa} className="space-y-4">
              <div className="rounded-2xl bg-brand-50 p-4 text-sm text-brand-900 dark:bg-brand-500/10 dark:text-brand-100">
                <p className="flex items-center gap-2 font-semibold"><ShieldCheck className="size-5" />Two-factor authentication</p>
                <p className="mt-1 text-xs leading-relaxed opacity-90">Your password was accepted. Enter the 6-digit code from your authenticator app to finish signing in.</p>
              </div>
              <Field label="Authenticator code" required>
                <Input autoFocus inputMode="numeric" autoComplete="one-time-code" pattern="[0-9]{6}" maxLength={6} value={mfaCode} onChange={(e) => setMfaCode(e.target.value.replace(/\D/g, '').slice(0, 6))} placeholder="000000" required />
              </Field>
              <button type="submit" className="btn-primary w-full" disabled={mfaBusy || mfaCode.length !== 6}>{mfaBusy ? <Spinner /> : <ShieldCheck className="size-4" />}Verify &amp; sign in</button>
              <button type="button" className="btn-ghost w-full" onClick={() => { setMfaChallenge(null); setMfaCode(''); setError(''); }}>Back to password sign in</button>
            </form>
          ) : mode === 'signin' ? (
            <form onSubmit={onSignIn} className="space-y-4">
              <Field label={t('auth.username')} required>
                <Input autoFocus autoCapitalize="none" autoComplete="username" value={form.username} onChange={set('username')} placeholder="e.g. kwame" required />
              </Field>
              <Field label={t('auth.password')} required>
                <div className="relative">
                  <Input type={showPw ? 'text' : 'password'} autoComplete="current-password" value={form.password} onChange={set('password')} placeholder="••••••••" required className="pr-11" />
                  <button type="button" onClick={() => setShowPw((s) => !s)} className="absolute right-2.5 top-1/2 -translate-y-1/2 rounded-lg p-1.5 text-zinc-400 hover:text-zinc-600 cursor-pointer" aria-label={showPw ? 'Hide password' : 'Show password'}>
                    {showPw ? <EyeOff className="size-4" /> : <Eye className="size-4" />}
                  </button>
                </div>
              </Field>
              <button type="submit" className="btn-primary w-full" disabled={busy}>{busy ? <Spinner /> : <LogIn className="size-4" />}{t('auth.signin')}</button>
              <p className="text-center text-xs leading-relaxed text-zinc-500 dark:text-zinc-400">{t('auth.offlineNote')}</p>
            </form>
          ) : (
            <form onSubmit={onRegister} className="space-y-3.5">
              <Field label="School name" required>
                <Input icon={School} value={form.school_name} onChange={set('school_name')} placeholder="e.g. St. Mary's Basic School" required />
              </Field>
              <Field label="Your name (School Admin)" required>
                <Input value={form.admin_name} onChange={set('admin_name')} placeholder="e.g. Grace Mensah" required />
              </Field>
              <Field label="School phone" hint={t('common.optional')}>
                <Input type="tel" value={form.phone} onChange={set('phone')} placeholder="0244 123 456" />
              </Field>
              <div className="grid grid-cols-1 gap-3.5 sm:grid-cols-2">
                <Field label={t('auth.username')} required hint="Use lowercase letters and numbers">
                  <Input autoCapitalize="none" value={form.username} onChange={set('username')} placeholder="e.g. grace" required />
                </Field>
                <Field label={t('auth.password')} required hint="At least 6 characters">
                  <Input type="password" value={form.password} onChange={set('password')} placeholder="••••••••" required minLength={6} />
                </Field>
              </div>
              <button type="submit" className="btn-gold w-full" disabled={busy}>{busy ? <Spinner /> : <><UserPlus className="size-4" />{t('auth.getStarted')}</>}</button>
              <p className="text-center text-xs text-zinc-500 dark:text-zinc-400">14-day free trial, then GH₵100 per month by MoMo. Works offline too — {online ? 'you are online now.' : 'you are offline; the school will be created on this device.'}</p>
            </form>
          )}

          <div className="mt-5 border-t border-cream-300/80 pt-4 dark:border-zinc-800">
            <button type="button" className="btn-secondary w-full" disabled={demoBusy}
              onClick={async () => { setDemoBusy(true); setError(''); try { await enterDemo(); } finally { setDemoBusy(false); } }}>
              {demoBusy ? <Spinner /> : <Sparkles className="size-4" />}Try a demo school
            </button>
            <p className="mt-2 text-center text-[11px] leading-relaxed text-zinc-500 dark:text-zinc-400">
              Loads a sample school with students, scores, fees and report cards. It stays on this device only and never syncs.
            </p>
          </div>

          <div className="mt-4 flex flex-wrap items-center justify-center gap-x-4 gap-y-2 text-xs">
            <Link to="/" className="font-medium text-brand-800 hover:underline dark:text-brand-300">← About METPORTAL</Link>
            <Link to="/check" className="flex items-center gap-1 font-medium text-brand-800 hover:underline dark:text-brand-300"><SearchCheck className="size-3.5" />Check exam results</Link>
            <Link to="/parent" className="font-medium text-brand-800 hover:underline dark:text-brand-300">Guardian parent portal</Link>
          </div>
        </div>
      </div>
    </div>
  );
}
