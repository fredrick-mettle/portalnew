// App shell: sidebar on desktop, top bar + bottom nav on phones.
import { useState, useEffect } from 'react';
import { NavLink, Outlet, useLocation, useNavigate, Link } from 'react-router-dom';
import {
  LayoutDashboard, GraduationCap, ClipboardList, FileText, CalendarCheck, Wallet, MessageSquareText,
  CalendarClock, ChartNoAxesColumn, RefreshCw, Settings, ShieldCheck, Menu, X, LogOut, Moon, Sun,
  WifiOff, Wifi, CloudUpload, CloudCheck, BookOpen, Lock, ChevronRight, Languages, School, Users, Compass, Sparkles,
} from 'lucide-react';
import { useApp } from '../ui/context.js';
import { useT, setPrefs, isDark } from '../ui/usePrefs.js';
import { LANGUAGES } from '../i18n/translations.js';
import { cx, MenuButton, MenuItem, Banner, Chip, Spinner } from '../ui/kit.jsx';

function navFor(role, can) {
  const items = [
    { to: '/', labelKey: 'nav.dashboard', icon: LayoutDashboard, end: true, show: true },
    { to: '/students', labelKey: 'nav.students', icon: GraduationCap, show: role !== 'accountant' || true },
    { to: '/results', labelKey: 'nav.results', icon: ClipboardList, show: ['headteacher', 'class_teacher', 'subject_teacher', 'school_admin'].includes(role) },
    { to: '/reports', labelKey: 'nav.reports', icon: FileText, show: ['headteacher', 'class_teacher', 'school_admin'].includes(role) },
    { to: '/attendance', labelKey: 'nav.attendance', icon: CalendarCheck, show: ['headteacher', 'class_teacher', 'school_admin'].includes(role) },
    { to: '/fees', labelKey: 'nav.fees', icon: Wallet, show: ['school_admin', 'headteacher', 'accountant'].includes(role) },
    { to: '/messages', labelKey: 'nav.messages', icon: MessageSquareText, show: ['school_admin', 'headteacher', 'class_teacher', 'accountant'].includes(role) },
    { to: '/timetable', labelKey: 'nav.timetable', icon: CalendarClock, show: ['school_admin', 'headteacher', 'class_teacher', 'subject_teacher'].includes(role) },
    { to: '/analytics', labelKey: 'nav.analytics', icon: ChartNoAxesColumn, show: ['school_admin', 'headteacher', 'accountant'].includes(role) },
    { to: '/sync', labelKey: 'nav.sync', icon: RefreshCw, show: role !== 'super_admin' },
    { to: '/settings', labelKey: 'nav.settings', icon: Settings, show: role !== 'super_admin' },
    { to: '/guide', labelKey: 'nav.guide', icon: Compass, show: role !== 'super_admin' },
  ];
  return items.filter((i) => i.show);
}

function Logo({ compact = false }) {
  return (
    <Link to="/" className="flex items-center gap-2.5" aria-label="METPORTAL home">
      <span className="flex size-9 items-center justify-center rounded-xl bg-brand-700 text-white shadow-sm dark:bg-brand-500 dark:text-brand-950">
        <BookOpen className="size-5" />
      </span>
      {!compact ? <span className="font-display text-[19px] font-semibold tracking-tight text-brand-950 dark:text-white">METPORTAL</span> : null}
    </Link>
  );
}

function SyncBadge() {
  const { online, syncState, pending, isDemo } = useApp();
  const { t } = useT();
  const [open, setOpen] = useState(false);
  if (isDemo) {
    return (
      <Link to="/sync" className="flex items-center gap-2 rounded-full border border-gold-300 bg-gold-50 px-3 py-1.5 text-xs font-semibold text-gold-900 hover:bg-gold-100 dark:border-gold-500/40 dark:bg-gold-500/10 dark:text-gold-200" title="Demo school — this sample data stays on this device" aria-label="Demo school — local only">
        <Sparkles className="size-3.5" /><span className="hidden sm:inline">Demo · local only</span>
      </Link>
    );
  }
  let icon = <CloudCheck className="size-4" />;
  let label = t('sync.synced');
  let tone = 'text-brand-700 dark:text-brand-300';
  if (!online) { icon = <WifiOff className="size-4" />; label = t('sync.offline'); tone = 'text-zinc-500'; }
  else if (syncState.syncing) { icon = <Spinner className="size-4" />; label = t('sync.syncing'); tone = 'text-gold-700 dark:text-gold-300'; }
  else if (syncState.needsSignIn || syncState.failed) { icon = <CloudUpload className="size-4" />; label = 'Sync needs attention'; tone = 'text-red-600 dark:text-red-400'; }
  else if (pending > 0) { icon = <CloudUpload className="size-4" />; label = `${pending} ${t('sync.pending')}`; tone = 'text-gold-700 dark:text-gold-300'; }
  return (
    <Link to="/sync" className={cx('flex items-center gap-2 rounded-full border border-cream-300 bg-white px-3 py-1.5 text-xs font-semibold shadow-xs hover:bg-cream-50 dark:border-zinc-700 dark:bg-zinc-900 dark:hover:bg-zinc-800', tone)} title={label} aria-label={label}>
      {icon}
      <span className="hidden sm:inline">{label}</span>
    </Link>
  );
}

export default function Layout() {
  const { user, school, role, online, logout, canWrite, subscription, isAdminLike, isDemo } = useApp();
  const { t, prefs } = useT();
  const [mobileOpen, setMobileOpen] = useState(false);
  const [langOpen, setLangOpen] = useState(false);
  const location = useLocation();
  const navigate = useNavigate();
  const items = navFor(role, null);
  const dark = isDark(prefs.theme);

  useEffect(() => { setMobileOpen(false); setLangOpen(false); }, [location.pathname]);

  useEffect(() => {
    if (!mobileOpen) return undefined;
    const onKey = (event) => { if (event.key === 'Escape') setMobileOpen(false); };
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    document.addEventListener('keydown', onKey);
    return () => {
      document.body.style.overflow = previousOverflow;
      document.removeEventListener('keydown', onKey);
    };
  }, [mobileOpen]);

  const sub = subscription.state;
  const showReadOnly = !canWrite && role !== 'super_admin';

  const navLinks = (onNavigate) => (
    <nav className="flex flex-col gap-0.5" aria-label="Main">
      {items.map((item) => (
        <NavLink key={item.to} to={item.to} end={item.end} onClick={onNavigate}
          className={({ isActive }) => cx(
            'group flex items-center gap-3 rounded-xl px-3 py-2.5 text-[14px] font-medium transition',
            isActive
              ? 'bg-brand-700 text-white shadow-sm dark:bg-brand-500 dark:text-brand-950'
              : 'text-zinc-600 hover:bg-cream-200 hover:text-zinc-900 dark:text-zinc-300 dark:hover:bg-zinc-800 dark:hover:text-white',
          )}>
          <item.icon className="size-[18px] shrink-0" />
          {t(item.labelKey)}
        </NavLink>
      ))}
    </nav>
  );

  return (
    <div className="min-h-dvh bg-cream-100 dark:bg-zinc-950">
      {/* Desktop sidebar */}
      <aside className="fixed inset-y-0 left-0 z-30 hidden w-[250px] flex-col border-r border-cream-300 bg-cream-50 px-3.5 py-5 lg:flex dark:border-zinc-800 dark:bg-zinc-900/60">
        <div className="px-2"><Logo /></div>
        {school ? (
          <div className="mt-4 flex items-center gap-2 rounded-xl bg-cream-200/70 px-3 py-2 dark:bg-zinc-800/70">
            {school.logo
              ? <img src={school.logo} alt="" className="size-7 rounded-lg object-cover" />
              : <span className="flex size-7 items-center justify-center rounded-lg bg-white text-brand-700 dark:bg-zinc-700 dark:text-brand-300"><School className="size-4" /></span>}
            <div className="min-w-0">
              <p className="truncate text-[13px] font-semibold text-zinc-800 dark:text-zinc-100">{school.name}</p>
              <p className="truncate text-[11px] text-zinc-500 dark:text-zinc-400">{user?.name} · {roleLabel(role)}</p>
            </div>
          </div>
        ) : null}
        <div className="mt-4 flex-1 overflow-y-auto">{navLinks()}</div>
        {role === 'super_admin' ? (
          <NavLink to="/superadmin" className="mb-2 flex items-center gap-2 rounded-xl bg-gold-100 px-3 py-2.5 text-sm font-semibold text-gold-900 hover:bg-gold-200 dark:bg-gold-500/15 dark:text-gold-300">
            <ShieldCheck className="size-[18px]" />{t('nav.superadmin')}
          </NavLink>
        ) : null}
        <div className="rounded-xl border border-cream-300 bg-white p-3 dark:border-zinc-800 dark:bg-zinc-900">
          <div className="flex items-center gap-2 text-xs font-semibold">
            {online ? <Wifi className="size-3.5 text-brand-600" /> : <WifiOff className="size-3.5 text-zinc-400" />}
            <span className={online ? 'text-brand-700 dark:text-brand-300' : 'text-zinc-500'}>{online ? t('sync.online') : t('sync.offline')}</span>
          </div>
          <p className="mt-1 text-[11px] leading-snug text-zinc-500 dark:text-zinc-400">
            {sub === 'active' ? subscriptionMessage(subscription.state, t) : subscriptionMessage(subscription.state, t)}
          </p>
        </div>
      </aside>

      {/* Mobile drawer */}
      {mobileOpen ? (
        <div className="fixed inset-0 z-40 lg:hidden">
          <div className="absolute inset-0 bg-brand-950/50 animate-fade-in" onClick={() => setMobileOpen(false)} />
          <div className="mobile-drawer relative flex h-full w-[280px] max-w-[85vw] flex-col overflow-y-auto bg-cream-50 px-3.5 py-5 shadow-pop animate-fade-in dark:bg-zinc-900" role="dialog" aria-modal="true" aria-label="Navigation menu">
            <div className="flex items-center justify-between px-2">
              <Logo />
              <button className="rounded-lg p-1.5 text-zinc-500 hover:bg-zinc-100 dark:hover:bg-zinc-800" onClick={() => setMobileOpen(false)} aria-label="Close menu"><X className="size-5" /></button>
            </div>
            <div className="mt-4 flex-1 overflow-y-auto">{navLinks(() => setMobileOpen(false))}</div>
            {role === 'super_admin' ? (
              <NavLink to="/superadmin" onClick={() => setMobileOpen(false)} className="mt-2 flex items-center gap-2 rounded-xl bg-gold-100 px-3 py-2.5 text-sm font-semibold text-gold-900 dark:bg-gold-500/15 dark:text-gold-300">
                <ShieldCheck className="size-[18px]" />{t('nav.superadmin')}
              </NavLink>
            ) : null}
            <button type="button" onClick={() => { setMobileOpen(false); logout(); }} className="mt-2 flex items-center gap-2 rounded-xl px-3 py-2.5 text-sm font-medium text-zinc-600 hover:bg-cream-200 dark:text-zinc-300 dark:hover:bg-zinc-800">
              <LogOut className="size-[18px]" />{t('action.signout')}
            </button>
          </div>
        </div>
      ) : null}

      {/* Main column */}
      <div className="lg:pl-[250px]">
        <header className="app-header sticky top-0 z-20 border-b border-cream-300/80 bg-cream-100/85 backdrop-blur-md dark:border-zinc-800 dark:bg-zinc-950/85">
          <div className="app-header-inner mx-auto flex h-14 max-w-6xl items-center justify-between gap-1 px-4 sm:gap-2 sm:px-6">
            <div className="flex items-center gap-1 sm:gap-2 lg:hidden">
              <button type="button" onClick={() => setMobileOpen(true)} className="shrink-0 rounded-lg p-2 text-zinc-600 hover:bg-cream-200 dark:text-zinc-300 dark:hover:bg-zinc-800" aria-label="Open menu">
                <Menu className="size-5" />
              </button>
              <Logo compact />
            </div>
            <div className="hidden min-w-0 items-center gap-2 text-sm text-zinc-500 lg:flex dark:text-zinc-400">
              {school ? <><School className="size-4" /><span className="truncate font-medium text-zinc-700 dark:text-zinc-200">{school.name}</span></> : <span className="font-medium text-zinc-700 dark:text-zinc-200">Super Admin</span>}
            </div>
            <div className="flex items-center gap-1 sm:gap-2">
              <SyncBadge />
              <MenuButton label={LANGUAGES.find((l) => l.code === prefs.lang)?.short || 'EN'} icon={Languages} ariaLabel="Language" className="!px-2 max-[359px]:hidden">
                {(close) => LANGUAGES.map((l) => (
                  <MenuItem key={l.code} onClick={() => { setPrefs({ lang: l.code }); close(); }}>{l.label}{prefs.lang === l.code ? ' ✓' : ''}</MenuItem>
                ))}
              </MenuButton>
              <button type="button" className="btn-secondary btn-sm shrink-0 !px-2.5" aria-label="Toggle dark mode" title={t('settings.darkMode')}
                onClick={() => setPrefs({ theme: dark ? 'light' : 'dark' })}>
                {dark ? <Sun className="size-4" /> : <Moon className="size-4" />}
              </button>
              <MenuButton label={<span className="hidden max-w-28 truncate sm:inline">{user?.name?.split(' ')[0] || 'Account'}</span>} icon={Users} ariaLabel="Account menu">
                {(close) => (
                  <>
                    <div className="px-2.5 py-1.5">
                      <p className="text-sm font-semibold text-zinc-800 dark:text-zinc-100">{user?.name}</p>
                      <p className="text-xs text-zinc-500">{roleLabel(role)}</p>
                    </div>
                    {role === 'super_admin' ? <MenuItem icon={ShieldCheck} onClick={() => { close(); navigate('/superadmin'); }}>{t('nav.superadmin')}</MenuItem> : null}
                    <MenuItem icon={Settings} onClick={() => { close(); navigate('/settings'); }}>{t('nav.settings')}</MenuItem>
                    <MenuItem icon={LogOut} tone="danger" onClick={() => { close(); logout(); }}>{t('action.signout')}</MenuItem>
                  </>
                )}
              </MenuButton>
            </div>
          </div>
        </header>

        {isDemo ? (
          <div className="mx-auto max-w-6xl px-4 pt-4 sm:px-6">
            <Banner tone="info" icon={Sparkles} title="You are exploring the demo school"
              action={<Link to="/sync" className="btn-secondary btn-sm">Leave demo</Link>}>
              This is sample data saved only on this device — it never syncs to the server. Sign out to go back to your own school.
            </Banner>
          </div>
        ) : null}
        {showReadOnly ? (
          <div className="mx-auto max-w-6xl px-4 pt-4 sm:px-6">
            <Banner tone="warning" icon={Lock} title={t('sync.readonly')} action={<Link to="/sync" className="btn-gold btn-sm">Pay / Sync</Link>}>
              {subscription.state.message}
            </Banner>
          </div>
        ) : null}
        {sub === 'grace' && role !== 'super_admin' ? (
          <div className="mx-auto max-w-6xl px-4 pt-4 sm:px-6">
            <Banner tone="warning" title={t('sync.grace')} action={<Link to="/sync" className="btn-secondary btn-sm">Details</Link>}>
              {subscription.state.message}
            </Banner>
          </div>
        ) : null}

        <main className="app-main mx-auto max-w-6xl px-4 pb-28 pt-5 sm:px-6 lg:pb-12">
          <Outlet />
        </main>
      </div>

      {/* Mobile bottom nav */}
      <nav className="mobile-bottom-nav fixed inset-x-0 bottom-0 z-30 border-t border-cream-300 bg-white/95 backdrop-blur-md lg:hidden dark:border-zinc-800 dark:bg-zinc-900/95" aria-label="Bottom navigation">
        <div className="mobile-bottom-nav-inner mx-auto grid max-w-lg grid-cols-5 px-1 pb-[env(safe-area-inset-bottom)]">
          {bottomItems(items).map((item) => (
            <NavLink key={item.to} to={item.to} end={item.end}
              className={({ isActive }) => cx('flex flex-col items-center gap-0.5 px-1 py-2 text-[10.5px] font-medium', isActive ? 'text-brand-700 dark:text-brand-300' : 'text-zinc-500 dark:text-zinc-400')}>
              <item.icon className="size-[21px]" />
              <span className="truncate">{t(item.labelKey)}</span>
            </NavLink>
          ))}
        </div>
      </nav>
    </div>
  );
}

function bottomItems(items) {
  const wanted = ['/', '/students', '/results', '/attendance', '/fees', '/messages', '/settings', '/timetable', '/reports'];
  const picked = wanted.map((to) => items.find((i) => i.to === to)).filter(Boolean).slice(0, 4);
  return [...picked, { to: '/more', labelKey: 'nav.more', icon: Menu, end: false }];
}

function roleLabel(role) {
  return { super_admin: 'Super Admin', school_admin: 'School Admin', headteacher: 'Headteacher', class_teacher: 'Class Teacher', subject_teacher: 'Subject Teacher', accountant: 'Accountant' }[role] || '';
}

function subscriptionMessage(state, t) {
  if (state.state === 'active') return state.daysLeft !== null ? `Renews in ${state.daysLeft} day${state.daysLeft === 1 ? '' : 's'}${state.daysLeft < 0 ? ' (expired)' : ''}.` : 'Active';
  return state.message || '';
}

/** "More" page for phone users: shows every destination in the sidebar. */
export function MorePage() {
  const { role, logout, user, school } = useApp();
  const { t } = useT();
  const items = navFor(role, null);
  return (
    <div className="more-page space-y-4">
      <div className="card p-5">
        <p className="font-display text-lg font-semibold text-zinc-900 dark:text-white">{school?.name || 'METPORTAL'}</p>
        <p className="text-sm text-zinc-500">{user?.name} · {roleLabel(role)}</p>
      </div>
      <div className="card divide-y divide-cream-300/80 overflow-hidden dark:divide-zinc-800">
        {items.map((item) => (
          <Link key={item.to} to={item.to} className="flex items-center gap-3 px-4 py-3.5 text-[15px] font-medium text-zinc-700 hover:bg-cream-50 dark:text-zinc-200 dark:hover:bg-zinc-800/60">
            <item.icon className="size-5 text-brand-700 dark:text-brand-300" />
            <span className="flex-1">{t(item.labelKey)}</span>
            <ChevronRight className="size-4 text-zinc-400" />
          </Link>
        ))}
        {role === 'super_admin' ? (
          <Link to="/superadmin" className="flex items-center gap-3 px-4 py-3.5 text-[15px] font-medium text-zinc-700 dark:text-zinc-200">
            <ShieldCheck className="size-5 text-gold-600" /><span className="flex-1">{t('nav.superadmin')}</span><ChevronRight className="size-4 text-zinc-400" />
          </Link>
        ) : null}
        <button type="button" onClick={logout} className="flex w-full items-center gap-3 px-4 py-3.5 text-left text-[15px] font-medium text-red-600">
          <LogOut className="size-5" /><span className="flex-1">{t('action.signout')}</span>
        </button>
      </div>
    </div>
  );
}
