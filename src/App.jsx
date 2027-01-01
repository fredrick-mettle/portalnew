import { lazy, Suspense, useContext } from 'react';
import { Routes, Route, Navigate } from 'react-router-dom';
import { AppContext, useAppState } from './ui/context.js';
import Layout, { MorePage } from './layout/Layout.jsx';
import LoginPage from './pages/LoginPage.jsx';
import { Spinner, Toaster } from './ui/kit.jsx';
import CookieConsent from './ui/CookieConsent.jsx';
import { useT } from './ui/usePrefs.js';

const Landing = lazy(() => import('./pages/Landing.jsx'));
const Legal = lazy(() => import('./pages/Legal.jsx'));
const Faq = lazy(() => import('./pages/Faq.jsx'));
const ResultsCheck = lazy(() => import('./pages/ResultsCheck.jsx'));
const ParentPortal = lazy(() => import('./pages/ParentPortal.jsx'));
const Dashboard = lazy(() => import('./pages/Dashboard.jsx'));
const SetupWizard = lazy(() => import('./pages/SetupWizard.jsx'));
const Students = lazy(() => import('./pages/Students.jsx'));
const Results = lazy(() => import('./pages/Results.jsx'));
const Reports = lazy(() => import('./pages/Reports.jsx'));
const Attendance = lazy(() => import('./pages/Attendance.jsx'));
const Fees = lazy(() => import('./pages/Fees.jsx'));
const Messages = lazy(() => import('./pages/Messages.jsx'));
const Timetable = lazy(() => import('./pages/Timetable.jsx'));
const Analytics = lazy(() => import('./pages/Analytics.jsx'));
const SyncPage = lazy(() => import('./pages/SyncPage.jsx'));
const SettingsPage = lazy(() => import('./pages/Settings.jsx'));
const SuperAdmin = lazy(() => import('./pages/SuperAdmin.jsx'));
const Guide = lazy(() => import('./pages/Guide.jsx'));

function FullScreenLoader() {
  return (
    <div className="flex min-h-dvh items-center justify-center bg-cream-100 dark:bg-zinc-950">
      <div className="flex flex-col items-center gap-3 text-brand-800 dark:text-brand-200">
        <Spinner className="size-7" />
        <span className="text-sm font-medium">Loading…</span>
      </div>
    </div>
  );
}

function Guard({ roles, children }) {
  const ctx = useAppContext();
  if (roles && !roles.includes(ctx.role)) return <Navigate to="/" replace />;
  return children;
}

function useAppContext() { return useContext(AppContext); }

function AppRoutes() {
  const ctx = useAppContext();
  const { t } = useT();
  if (!ctx.ready) return <FullScreenLoader />;
  if (!ctx.user) {
    // Public pages: the landing page at "/", the login screen and the parent results checker.
    return (
      <Suspense fallback={<FullScreenLoader />}>
        <Routes>
          <Route path="/" element={<Landing />} />
          <Route path="/login" element={<LoginPage />} />
          <Route path="/faq" element={<Faq />} />
          <Route path="/check" element={<ResultsCheck />} />
          <Route path="/parent" element={<ParentPortal />} />
          <Route path="/privacy" element={<Legal kind="privacy" />} />
          <Route path="/terms" element={<Legal kind="terms" />} />
          <Route path="/cookies" element={<Legal kind="cookies" />} />
          <Route path="*" element={<Navigate to="/" replace />} />
        </Routes>
      </Suspense>
    );
  }

  const role = ctx.role;

  // Super admin only gets the platform panel.
  if (role === 'super_admin') {
    return (
      <Suspense fallback={<FullScreenLoader />}>
        <Routes>
          <Route path="/faq" element={<Faq />} />
          <Route path="/check" element={<ResultsCheck />} />
          <Route path="/parent" element={<ParentPortal />} />
          <Route path="/cookies" element={<Legal kind="cookies" />} />
          <Route element={<Layout />}>
            <Route path="/superadmin" element={<SuperAdmin />} />
            <Route path="*" element={<Navigate to="/superadmin" replace />} />
          </Route>
        </Routes>
      </Suspense>
    );
  }

  return (
    <Suspense fallback={<FullScreenLoader />}>
      <Routes>
        <Route path="/faq" element={<Faq />} />
        <Route path="/check" element={<ResultsCheck />} />
        <Route path="/parent" element={<ParentPortal />} />
        <Route path="/privacy" element={<Legal kind="privacy" />} />
        <Route path="/terms" element={<Legal kind="terms" />} />
        <Route path="/cookies" element={<Legal kind="cookies" />} />
        <Route element={<Layout />}>
          <Route index element={<Dashboard />} />
          <Route path="/setup" element={<Guard roles={['school_admin', 'headteacher']}><SetupWizard /></Guard>} />
          <Route path="/students" element={<Students />} />
          <Route path="/results" element={<Guard roles={['school_admin', 'headteacher', 'class_teacher', 'subject_teacher']}><Results /></Guard>} />
          <Route path="/reports" element={<Guard roles={['school_admin', 'headteacher', 'class_teacher']}><Reports /></Guard>} />
          <Route path="/attendance" element={<Guard roles={['school_admin', 'headteacher', 'class_teacher']}><Attendance /></Guard>} />
          <Route path="/fees" element={<Guard roles={['school_admin', 'headteacher', 'accountant']}><Fees /></Guard>} />
          <Route path="/messages" element={<Guard roles={['school_admin', 'headteacher', 'class_teacher', 'accountant']}><Messages /></Guard>} />
          <Route path="/timetable" element={<Guard roles={['school_admin', 'headteacher', 'class_teacher', 'subject_teacher']}><Timetable /></Guard>} />
          <Route path="/analytics" element={<Guard roles={['school_admin', 'headteacher', 'accountant']}><Analytics /></Guard>} />
          <Route path="/sync" element={<SyncPage />} />
          <Route path="/settings" element={<SettingsPage />} />
          <Route path="/guide" element={<Guide />} />
          <Route path="/more" element={<MorePage />} />
          <Route path="*" element={<Navigate to="/" replace />} />
        </Route>
      </Routes>
    </Suspense>
  );
}

export default function App() {
  const state = useAppState();
  const key = state.user ? `${state.user.id}:${state.role}` : 'guest';
  return (
    <AppContext.Provider value={state}>
      <AppRoutes key={key} />
      <CookieConsent />
      <Toaster />
    </AppContext.Provider>
  );
}
