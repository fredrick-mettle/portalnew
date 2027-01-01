// App-wide contexts: the current session (user, school, role) and the live subscription state.
import { createContext, useContext, useState, useEffect, useCallback, useMemo, useRef } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { db } from '../db/db.js';
import { getMeta, setMeta, getDeviceId } from '../db/repo.js';
import { api } from '../sync/api.js';
import { syncNow, setSession, getSession, clearSession, onSyncEvent } from '../sync/engine.js';
import { subscriptionState, canWrite, SUBSCRIPTION_STATES } from '../lib/calc/subscription.js';
import { useOnlineStatus } from '../sync/useOnline.js';
import { publicUser, hashPassword, verifyPassword } from '../../shared/password.js';

export const AppContext = createContext(null);

export function useApp() {
  const ctx = useContext(AppContext);
  if (!ctx) throw new Error('useApp must be used inside AppProvider');
  return ctx;
}

export function useAuth() {
  const { user, school, role, isAdminLike, isTeacher, can } = useApp();
  return { user, school, role, isAdminLike, isTeacher, can };
}

/** Subscription state from local cache + online check. */
export function useSubscription(online) {
  const cached = useLiveQuery(() => getMeta('subscription', null), []);
  const [now, setNow] = useState(Date.now());
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 60000);
    return () => clearInterval(timer);
  }, []);
  const state = useMemo(() => subscriptionState({
    status: cached?.status ?? null,
    paidUntil: cached?.paid_until ?? null,
    lastCheckedAt: cached?.last_checked_at ?? null,
    online,
    now,
  }), [cached, online, now]);
  return { state, subscription: cached, canWrite: canWrite(state), refresh: () => {} };
}

/**
 * AppProvider: restores the local session, keeps the user synced with the
 * server when online, and exposes login/logout helpers.
 */
export function useAppState() {
  const online = useOnlineStatus();
  const [session, setSessionState] = useState(undefined); // undefined = loading, null = signed out
  const [user, setUser] = useState(null);
  const [school, setSchool] = useState(null);
  const [syncState, setSyncState] = useState({ syncing: false, lastResult: null, lastSyncAt: null, failed: 0, needsSignIn: false, pendingFor: false });
  const [pending, setPending] = useState(0);

  // Load stored session on start.
  useEffect(() => {
    (async () => {
      const stored = await getMeta('session', null);
      const activeUserId = await getMeta('active_user_id', null);
      if (stored?.user) {
        // Prefer the live local user record (may have been updated by sync).
        const liveUser = await db.users.get(activeUserId || stored.user.id);
        const liveSchool = liveUser?.school_id ? await db.schools.get(liveUser.school_id) : null;
        const storedUser = { ...stored.user, ...(liveUser && !liveUser.deleted_at ? liveUser : {}) };
        const sessionWithUser = { ...stored, user: publicUser(storedUser), school: liveSchool || stored.school || null };
        setSessionState(sessionWithUser);
        setUser(storedUser);
        setSchool(sessionWithUser.school);
      } else {
        setSessionState(null);
      }
      const lastSyncAt = await getMeta('last_sync_at', null);
      setSyncState((s) => ({ ...s, lastSyncAt }));
    })();
  }, []);

  // Keep user/school records live while signed in.
  const userId = user?.id;
  const schoolId = user?.school_id;
  const liveUser = useLiveQuery(() => (userId ? db.users.get(userId) : null), [userId]);
  const liveSchool = useLiveQuery(() => (schoolId ? db.schools.get(schoolId) : null), [schoolId]);
  useEffect(() => {
    if (liveUser && !liveUser.deleted_at) setUser((prev) => ({ ...prev, ...liveUser }));
  }, [liveUser]);
  useEffect(() => {
    if (liveSchool && !liveSchool.deleted_at) setSchool(liveSchool);
  }, [liveSchool]);

  // Outbox count for the sync badge.
  const pendingCount = useLiveQuery(async () => db.outbox.count(), []);
  useEffect(() => { setPending(pendingCount || 0); }, [pendingCount]);

  /**
   * A school registered while the app was offline has no server account yet.
   * The first time it is online, adopt it onto the server (same ids), then sync.
   */
  async function adoptOfflineSchool() {
    const s = await getSession();
    if (!s || s.token || !s.offlineCreated || !user?.id) return false;
    const localSchool = await db.schools.get(user.school_id);
    const localUser = await db.users.get(user.id);
    if (!localSchool || !localUser || localUser.deleted_at) return false;
    try {
      const res = await api('/auth/adopt-school', { method: 'POST', body: { school: localSchool, user: localUser } });
      const newSession = { ...s, token: res.token, expires_at: res.expires_at, user: publicUser(localUser), school: res.school || localSchool, offlineCreated: false };
      await setSession(newSession);
      await setMeta(`token:${localUser.id}`, res.token);
      if (res.subscription) {
        await setMeta('subscription', {
          status: res.subscription.status, paid_until: res.subscription.paid_until,
          last_checked_at: Date.now(), trial: res.subscription.status === 'trial',
        });
      }
      setSessionState(newSession);
      return true;
    } catch (err) {
      if (err.status === 409) {
        // Already on the server (e.g. adopted from another tab): it needs an online sign-in.
        return false;
      }
      return false;
    }
  }

  // Periodic sync + on regaining connectivity.
  const syncTimer = useRef(null);
  const signedIn = Boolean(session?.token && user) || Boolean(user);
  useEffect(() => {
    if (!signedIn || !online) return undefined;
    let cancelled = false;
    const run = async () => {
      if (cancelled) return;
      // A session whose token expired (after 30 days) or that signed in offline without a stored
      // token needs an online sign-in to resume syncing. Skip quietly and flag it for the badge.
      const current = await getSession();
      if (current?.demo) { setSyncState((s) => ({ ...s, syncing: false, needsSignIn: false, failed: 0 })); return; }
      if (current && !current.token && !current.offlineCreated) {
        const pendingFor = (await db.outbox.count()) > 0;
        setSyncState((s) => ({ ...s, syncing: false, needsSignIn: true, pendingFor }));
        return;
      }
      setSyncState((s) => ({ ...s, syncing: true, needsSignIn: false }));
      await adoptOfflineSchool();
      const result = await syncNow();
      if (cancelled) return;
      setSyncState((s) => ({ ...s, syncing: false, lastResult: result, lastSyncAt: result?.ok ? new Date().toISOString() : s.lastSyncAt, failed: result?.ok ? 0 : 1 }));
      if (result?.ok) refreshSessionFromServer().catch(() => {});
    };
    run();
    syncTimer.current = setInterval(run, 45000);
    const off = onSyncEvent((ev) => {
      if (ev.type === 'start') setSyncState((s) => ({ ...s, syncing: true }));
      if (ev.type !== 'start') setSyncState((s) => ({
        ...s, syncing: false, lastResult: ev.result,
        lastSyncAt: ev.result?.ok ? new Date().toISOString() : s.lastSyncAt,
        failed: ev.result?.ok ? 0 : ev.result?.skipped ? s.failed : (s.failed || 0) + 1,
        needsSignIn: ev.result?.skipped ? true : s.needsSignIn,
      }));
    });
    return () => { cancelled = true; clearInterval(syncTimer.current); off(); };
  }, [signedIn, online]);

  async function refreshSessionFromServer() {
    const s = await getSession();
    if (!s?.token) return;
    const me = await api('/auth/me', { token: s.token });
    if (me?.user) {
      // Keep the newest role/school from the server, but never lose local password creds.
      const local = await db.users.get(me.user.id);
      const merged = { ...(local || {}), ...me.user, password_hash: local?.password_hash || me.user.password_hash, password_salt: local?.password_salt || me.user.password_salt, password_iterations: local?.password_iterations || me.user.password_iterations };
      await db.users.put(merged);
      setUser((prev) => ({ ...prev, ...merged }));
      await setSession({ ...s, user: publicUser(merged), school: me.school || s.school });
      if (me.school) setSchool(me.school);
    }
  }

  /** Store a successful online login (including a completed MFA challenge) locally. */
  const acceptOnlineLogin = useCallback(async (res, clean, password) => {
    const localExisting = await db.users.get(res.user.id);
    const userRecord = {
      ...(localExisting || {}),
      ...res.user,
      password_hash: res.user.password_hash || localExisting?.password_hash || null,
      password_salt: res.user.password_salt || localExisting?.password_salt || null,
      password_iterations: res.user.password_iterations || localExisting?.password_iterations || null,
    };
    if (!userRecord.password_hash && password) {
      // The server redacts password hashes. Keep the local offline credential after either
      // a normal login or a completed second-factor challenge.
      const pw = await hashPassword(password);
      userRecord.password_hash = pw.hash;
      userRecord.password_salt = pw.salt;
      userRecord.password_iterations = pw.iterations;
    }
    await db.users.put(userRecord);
    if (res.school) await db.schools.put(res.school);
    if (res.subscription) {
      await setMeta('subscription', {
        status: res.subscription.status, paid_until: res.subscription.paid_until,
        last_checked_at: Date.now(), trial: res.subscription.status === 'trial',
      });
    }
    const username = clean || res.user.username || '';
    const newSession = { token: res.token, expires_at: res.expires_at, user: publicUser(userRecord), school: res.school || null, username };
    await setSession(newSession);
    await setMeta('active_user_id', userRecord.id);
    await setMeta(`token:${userRecord.id}`, res.token);
    setSessionState(newSession);
    setUser(userRecord);
    setSchool(res.school || null);
    return { ok: true };
  }, []);

  /**
   * Sign in. Goes to the server first when online (so credentials are confirmed and the
   * user record is pulled down); falls back to the local user record when offline.
   */
  const login = useCallback(async ({ username, password }) => {
    const clean = String(username || '').trim().toLowerCase();
    if (!clean || !password) return { error: 'Enter your username and password.' };

    // Demo-school accounts live on this device only (never sent to the server).
    // Only a matching password signs in as the demo account; otherwise fall through to the
    // normal paths, so a real school's account can never be shadowed by a demo username.
    const demoId = await getMeta('demo_school_id', null);
    if (demoId) {
      const demoUsers = (await db.users.where('school_id').equals(demoId).toArray()).filter((u) => !u.deleted_at);
      const demoUser = demoUsers.find((u) => String(u.username || '').toLowerCase() === clean);
      if (demoUser && await verifyPassword(password, demoUser)) {
        if (demoUser.active === false) return { error: 'This account has been disabled.' };
        const demoSchool = await db.schools.get(demoId);
        const newSession = { token: null, user: publicUser(demoUser), school: demoSchool || null, username: clean, demo: true };
        await setSession(newSession);
        await setMeta('active_user_id', demoUser.id);
        setSessionState(newSession);
        setUser(demoUser);
        setSchool(newSession.school || null);
        return { ok: true, demo: true };
      }
    }

    if (online) {
      try {
        const res = await api('/auth/login', { method: 'POST', body: { username: clean, password } });
        if (res.requires_mfa) return { requiresMfa: true, challenge: res.challenge };
        return acceptOnlineLogin(res, clean, password);
      } catch (err) {
        // Wrong password / disabled account: report directly.
        if (err.status === 400 || err.status === 401 || err.status === 403) return { error: err.message };
        // Network or server error: try offline credentials below.
      }
    }

    // Offline path: verify against the locally stored hash.
    const users = await db.users.toArray();
    const local = users.find((u) => !u.deleted_at && String(u.username || '').toLowerCase() === clean);
    if (!local) return { error: 'No internet, and this username has not signed in on this device before.' };
    const ok = await verifyPassword(password, local);
    if (!ok) return { error: 'Incorrect username or password.' };
    if (local.active === false) return { error: 'This account has been disabled.' };
    if (local.mfa_enabled) return { error: 'Two-factor authentication is enabled. Connect to the internet and sign in with your authenticator app.' };
    const localSchool = local.school_id ? await db.schools.get(local.school_id) : null;
    const savedToken = await getMeta(`token:${local.id}`, null);
    const newSession = { token: savedToken || null, user: publicUser(local), school: localSchool || null, username: clean };
    await setSession(newSession);
    await setMeta('active_user_id', local.id);
    setSessionState(newSession);
    setUser(local);
    setSchool(newSession.school || null);
    return { ok: true, offline: true };
  }, [online, acceptOnlineLogin]);

  /** Complete the second factor after the server has verified the password. */
  const verifyMfa = useCallback(async ({ challenge, code, password, username }) => {
    const clean = String(username || '').trim().toLowerCase();
    if (!challenge || !code) return { error: 'Enter the 6-digit code from your authenticator app.' };
    try {
      const res = await api('/auth/verify-mfa', { method: 'POST', body: { challenge, code } });
      return await acceptOnlineLogin(res, clean || res.user?.username || '', password);
    } catch (err) {
      return { error: err?.message || 'Could not verify the authenticator code.' };
    }
  }, [acceptOnlineLogin]);

  /**
   * Resume syncing after the 30-day session expired: confirm the password against the local
   * account, get a fresh token from the server and keep the session (and local data) intact.
   */
  const relogin = useCallback(async ({ password }) => {
    const s = await getSession();
    const local = user?.id ? await db.users.get(user.id) : null;
    if (!s || !local) return { error: 'Sign out and sign in again.' };
    const ok = await verifyPassword(password || '', local);
    if (!ok) return { error: 'Incorrect password.' };
    try {
      const res = await api('/auth/login', { method: 'POST', body: { username: local.username, password } });
      if (res.requires_mfa) return { error: 'Two-factor authentication is required. Sign out and sign in again with your authenticator app.' };
      const next = { ...s, token: res.token, expires_at: res.expires_at, expired: false, user: publicUser(local), school: res.school || s.school };
      await setSession(next);
      await setMeta(`token:${local.id}`, res.token);
      if (res.subscription) {
        await setMeta('subscription', {
          status: res.subscription.status, paid_until: res.subscription.paid_until,
          last_checked_at: Date.now(), trial: res.subscription.status === 'trial',
        });
      }
      setSessionState(next);
      setSyncState((st) => ({ ...st, needsSignIn: false, failed: 0 }));
      return { ok: true };
    } catch (err) {
      if (err.status === 401 || err.status === 400 || err.status === 403) return { error: err.message };
      return { error: 'Cannot reach the server. Check your internet and try again.' };
    }
  }, [user?.id]);

  /** Load the built-in demo school (sample data kept on this device only) and sign in as its admin. */
  const enterDemo = useCallback(async () => {
    const { createDemoSchool } = await import('../db/demo.js');
    const { school: demoSchool, user: demoUser } = await createDemoSchool();
    const newSession = { token: null, user: publicUser(demoUser), school: demoSchool, username: demoUser.username, demo: true };
    await setSession(newSession);
    await setMeta('active_user_id', demoUser.id);
    setSessionState(newSession);
    setUser(demoUser);
    setSchool(demoSchool);
    return { ok: true };
  }, []);

  /** Delete the demo school from this device and sign out (real school data is untouched). */
  const removeDemo = useCallback(async () => {
    const { removeDemoSchool } = await import('../db/demo.js');
    await removeDemoSchool();
    await clearSession();
    setSessionState(null);
    setUser(null);
    setSchool(null);
  }, []);

  const logout = useCallback(async () => {
    const s = await getSession();
    if (s?.token && online) {
      try { await api('/auth/logout', { method: 'POST', token: s.token }); } catch { /* offline logout is fine */ }
    }
    if (user?.id) await setMeta(`token:${user.id}`, null);
    // Leaving the demo must not leave its trial subscription cached for a real school login.
    if (s?.demo) await setMeta('subscription', null);
    await clearSession();
    setSessionState(null);
    setUser(null);
    setSchool(null);
  }, [online]);

  const subscription = useSubscription(online);
  const role = user?.role || null;
  const isAdminLike = role === 'super_admin' || role === 'school_admin' || role === 'headteacher';
  const isTeacher = role === 'class_teacher' || role === 'subject_teacher';
  const can = useCallback((perm) => PERMISSIONS[role]?.includes(perm) ?? false, [role]);

  const [deviceId, setDeviceId] = useState(null);
  useEffect(() => { getDeviceId().then(setDeviceId); }, []);

  return {
    session, user, school, role, isAdminLike, isTeacher, can, deviceId,
    online, subscription, canWrite: subscription.canWrite,
    login, verifyMfa, logout, relogin, refreshSessionFromServer, enterDemo, removeDemo,
    syncState, pending, sync: () => syncNow(),
    isDemo: Boolean(session?.demo),
    ready: session !== undefined,
  };
}

// Permission list per role. Keeps the UI honest; the server enforces the same rules.
export const PERMISSIONS = {
  super_admin: ['manage_platform'],
  school_admin: ['manage_school', 'manage_staff', 'manage_students', 'manage_results', 'manage_fees', 'manage_settings', 'manage_timetable', 'send_messages', 'view_analytics', 'sync', 'manage_reports'],
  headteacher: ['manage_students', 'manage_results', 'manage_settings', 'manage_timetable', 'send_messages', 'view_analytics', 'sync', 'manage_reports', 'view_fees'],
  class_teacher: ['enter_scores', 'manage_attendance', 'manage_comments', 'manage_reports', 'send_messages', 'sync', 'view_students'],
  subject_teacher: ['enter_scores', 'sync', 'view_students'],
  accountant: ['manage_fees', 'send_messages', 'sync', 'view_students', 'view_analytics'],
};
