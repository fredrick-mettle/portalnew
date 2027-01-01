# METPORTAL — offline-first school management for private basic schools in Ghana

Results and report cards that work fully offline on phones and PCs, then sync when there is internet.
Built for private basic schools (KG 1 – JHS 3): students, results, report cards, attendance, fees,
parent messages, timetable, analytics, sync/backup and a Super Admin subscription panel.

**Stack:** React + Vite + Tailwind (PWA) · Dexie (IndexedDB) for local data · Node.js + Express + SQLite (`node:sqlite`) for sync.
**Rules:** local-first (every change is saved on the device first, queued in an outbox, synced later); all IDs are device-generated UUIDs; every synced record has `created_at, updated_at, deleted_at, device_id, school_id`; deletions are soft.

## Requirements

- Node.js **22.5+** (uses the built-in `node:sqlite`)
- npm 10+

## Run it

```bash
npm install
npm run dev          # API on :3001 + web on http://localhost:5173 (one command)
```

Or separately:

```bash
npm run server       # Express API + serves the built PWA from dist/ when present (port 3001)
npm run web          # Vite dev server on 0.0.0.0:5173, proxies /api -> 127.0.0.1:3001
```

Environment variables (see `.env.example`):

| Variable | Default | Purpose |
| --- | --- | --- |
| `PORT` | `3001` | API port |
| `DB_FILE` | `server/data/schoolportal.db` | SQLite database file |
| `SUPERADMIN_PASSWORD` | random (printed once at first start) | Password for the `superadmin` account created on first run |
| `CRON_SECRET` | unset | Bearer secret for authenticated backup and notification cron requests; required before those cron routes run. |
| `PUBLIC_RATE_LIMIT` | `30` | Public checker attempts per IP per minute. |
| `BACKUP_KEEP` | `8` | Number of server snapshots retained per school. |
| `PUBLIC_APP_URL` | `VERCEL_URL` when available | Public origin used to include the `/parent` portal link in result alerts. |
| `NOTIFICATION_WEBHOOK_URL` / `NOTIFICATION_WEBHOOK_TOKEN` | unset | Shared provider webhook and optional bearer token for guardian notifications. |
| `WHATSAPP_WEBHOOK_URL` / `WHATSAPP_WEBHOOK_TOKEN` | unset | WhatsApp-specific provider override; falls back to the shared webhook settings. |
| `SMS_WEBHOOK_URL` / `SMS_WEBHOOK_TOKEN` | unset | SMS-specific provider override; falls back to the shared webhook settings. |
| `MOMO_NUMBER` | unset | Mobile Money number schools pay their subscription to (shown on Sync & Backup → Subscription). |
| `MOMO_NAME` | unset | Name shown next to the MoMo number (e.g. the account holder). |
| `DATABASE_URL` | unset | Postgres connection string. When set the API uses Postgres (Supabase) instead of the SQLite file — this is how the Vercel function stores data. Use Supabase's shared pooler, transaction mode (`aws-<N>-<region>.pooler.supabase.com:6543`, user `postgres.<ref>`); copy the exact host from the Supabase Connect dialog — `<N>` is the project's cluster and cannot be guessed (a wrong `N` gives `tenant/user ... not found`). |

First start creates the database and the Super Admin account. Sign in as `superadmin` at the login screen (or register a new school from there — the first user of a school is its **School Admin**).

For a production-style run: `npm run build && npm run start` (the API serves `dist/` with the PWA service worker).

## Test

```bash
npm test             # vitest: calc units, API end-to-end, guardian parent portal, security/MFA, sync, backups, jsdom page renders, offline registration and demo flows
```

## How it works

- **Local-first.** Pages call `src/db/ops.js` / `src/db/school.js`, which write to IndexedDB through `src/db/repo.js` and add an outbox entry. `src/sync/engine.js` pushes the outbox and pulls changes when online; conflicts use last-write-wins and are logged in the Conflict log (Sync & Backup page).
- **Grading engine** — `src/lib/calc/grading.js` (pure functions): weighted totals (default 50% class + 50% exam, editable), editable grade scale/remarks, competition ranking for class and subject positions (ties share a position, next is skipped), end-of-year averaging and promotion.
- **Report cards** — `src/pages/Reports.jsx` (template editor, print one / whole class via the browser's "Save as PDF", printable broadsheet, end-of-year report) and `src/pages/ReportCard.jsx` (the printable card). Every card prints on exactly one A4 sheet: the printed sheet box is page-sized, and a card taller than the sheet (long comments, many subjects, larger template font) is scaled down to fit instead of spilling onto a second page (`src/lib/printFit.js`).
- **Term lock** — locking a term in Results blocks score and comment saves in the data layer (`assertTermOpen`), not just in the UI.
- **Subscription** — monthly MoMo subscription recorded by the Super Admin; checked when online; 14 days of offline grace, then read-only. Data is never deleted.
- **Languages & theme** — English, Twi, Ga, Ewe; light/dark/system (Settings → Language & appearance).
- **Demo school** — “Try a demo school” on the login screen loads a finished sample school (2 classes, 12 students, 54 Term 1 scores, comments, 3 days of attendance, fee structures, payments, templates and a timetable) kept on this device only — it never enters the outbox or syncs. Demo logins all use the password `demo123` (`demo_admin`, `demo_head`, `demo_teacher1`, `demo_teacher2`, `demo_accountant`). Leave the demo on Sync & Backup or by signing out.
- **Academic-year rollover** — Settings → Years, terms & classes → "Start 2027/2028": creates the new year with Term 1–3, makes it current, recreates one class per level (subjects copied, so score entry works from day one), promotes every student (kg1 → kg2 → … → Basic 6 → JHS 1) and marks JHS 3 students as completed. The destination per class can be overridden (keep a class back, graduate early). The old year is left untouched, so last year's results, broadsheets and report cards stay available (`rolloverYear` in `src/db/school.js`, planning helpers in `src/lib/calc/rollover.js`).
- **Server-side scheduled backups** — a weekly Vercel cron (Mondays 02:00 UTC, `vercel.json` → `crons`) snapshots every live school's records into the `school_backups` table, authenticated with `Authorization: Bearer <CRON_SECRET>` (env `CRON_SECRET`; the route answers 503 until it is set). School admins and headteachers see, create and download their own school's snapshots from Sync & Backup → Backup & restore; the super admin manages all of them under `/api/backups/admin/*`. The newest `BACKUP_KEEP` (default 8) snapshots per school are kept. Snapshots contain staff accounts (needed for a full restore) — the school's own device backups stay AES-encrypted and private. **Self-restore:** a school admin can restore their own school from any snapshot (`POST /api/backups/:id/restore`) and the super admin from any school's (`POST /api/backups/admin/:id/restore`); both require `{ "confirm": "RESTORE" }`. Restore writes the snapshot's records back with a fresh `updated_at` (devices pull them on the next sync), keeps records created after the snapshot, and first takes an automatic pre-restore snapshot so it can be undone. Downloaded server snapshots (`format: MPSERVERBACKUP`) can also be loaded onto a single device via the Restore card in Sync & Backup.
- **Parent history and printable documents** — `/parent` is a guardian-only portal. A student must have `parent_history_opt_in` and a registered guardian phone; the parent signs in with the school, index number, date of birth and matching phone, receives a short-lived server-side session, and can open previous terms and print/save report cards and fee receipts as PDF. The original no-login checker remains at `/check`; without guardian verification it only exposes the current enrollment's year. Parent sessions are revalidated against current consent on every request.
- **Automated WhatsApp/SMS queue** — Settings → Profile → “Automated guardian notifications” enables result-ready and payment-receipt queueing for the school. Each student also has separate WhatsApp/SMS consent controls under Students → Edit → Guardian permissions. The server stores notification events separately from synced records, processes them through the configured provider webhook and a daily cron (06:00 UTC; Hobby supports daily schedules), and exposes queue/retry status in Settings → Security & alerts. Use “Process queue” for an immediate delivery attempt. A `sent` status means only that the provider returned a successful response; it is not a read or handset-delivery receipt. Existing WhatsApp/SMS deep-link sharing remains available and is not automatic delivery.
- **WhatsApp share** — Reports → Report cards → "Send result on WhatsApp" sends the selected student's result summary (average, position, checker link) to their guardian via `wa.me`; Settings → Public results checker → "WhatsApp" shares the checker invite. Message text built in `src/lib/share.js`.
- **"Results are ready" nudge** — when ≥80% of a term's expected score grid is entered (`src/lib/calc/readiness.js`), admins see a banner on the Dashboard and on Report cards offering to announce it to parents on WhatsApp (with the checker link) — or to switch the checker on when it is still off. Dismissing or sharing marks the term as announced (setting `results_announced`).
- **Landing page & public results checker** — visitors who are not signed in get a public marketing page at `/` (`src/pages/Landing.jsx`: features, product-preview mockups, sample testimonials, GH₵100/month pricing with the MoMo details, links to register and log in) and a no-login parent results checker at `/check` (`src/pages/ResultsCheck.jsx`). Schools opt in from Settings → Profile → “Public results checker”; the server exposes `GET /api/public/schools` (opted-in, non-deleted schools) and `POST /api/public/results` (school id + student index number + date of birth + optional term id) in `server/routes/public.js`. Responses contain only that one student (subject scores, grades, position, attendance totals, fee balance, remarks) — never a class list — wrong index/DOB pairs get the same generic 404, and requests are rate-limited per IP (`PUBLIC_RATE_LIMIT`, default 30/min). Signed-in users can open `/check` too. Guardian-verified history, receipts and parent sessions are separate routes in the same module; payment details require the student's explicit parent-history opt-in.

- **Student import** — Students → Import takes an `.xlsx` spreadsheet directly (CSV and pasted rows work too), with a downloadable Excel template (`public/students-import-template.xlsx`) whose columns are Full Name, Index Number, Gender, Date of Birth, Guardian Name, Guardian Phone, Class. Dates and phone numbers are normalized, duplicate names/index numbers are skipped, and missing classes can be created during import.
- **Reset this device** — Sync & Backup can erase everything stored on a device (records, queued changes, conflict log, saved logins) so old data is never pushed to the database; offered behind a confirmation on the status tab and from the "sign in again to resume syncing" card. The server and other devices are not affected — the device signs in again afterwards and pulls the school's data back down (`resetLocalDevice` in `src/db/repo.js`).

## Roles

Super Admin (platform panel only) · School Admin · Headteacher · Class Teacher (own class) · Subject Teacher (assigned subjects) · Accountant (fees, messages, analytics).

## Project layout

```
shared/        constants, password hashing, subscription date helpers
src/lib/calc/  pure calculations: grading, fees, attendance, timetable, analytics, csv, messages, subscription
src/db/        Dexie schema, repo helpers, domain operations (ops.js), live queries, school setup helpers
src/sync/      sync engine, merge (LWW), scope/permissions, encrypted backup crypto, API client
src/pages/     LoginPage, ParentPortal, SetupWizard, Dashboard, Students, Results, Reports, ReportCard, Attendance, Fees,
               Messages, Timetable, Analytics, SyncPage, Settings, SuperAdmin, Guide
src/ui/        app context, UI kit, preferences, MFA/notification/security panels
server/        Express API: app.js (routes), auth.js, parent.js, audit.js, mfa.js, notifications.js, scope.js, routes/;
               storage storeSqlite.js (local) / storePg.js (Postgres)
api/           Vercel serverless function: re-exports the same Express app for /api/*
tests/         vitest suites for the calculations, sync merge/scope, backup, results operations and the API flows
```

## Deploy on Vercel (app + API)

- Live at **https://metportal.vercel.app** (Vercel project `portalnew`, linked to this repo; production branch `main`). The old address `https://portalnew-sigma.vercel.app` keeps working so existing home-screen installs and bookmarks are not broken.
- `vercel.json` sets the Vite preset (build `npm run build`, output `dist`), rewrites every `/api/*` request to the
  single serverless function `api/index.js`, and adds the SPA fallback (deep links like `/results` work on refresh)
  plus no-cache headers for the service worker and manifest.
- The function runs the same Express API as `npm run server`, but stores data in **Supabase Postgres**:
  - Vercel project env var `DATABASE_URL` = Supabase shared pooler, transaction mode:
    `postgresql://postgres.<project-ref>:<db-password>@aws-<N>-<region>.pooler.supabase.com:6543/postgres`
    (find the host in Supabase → Connect → Transaction pooler; for the live project it is `aws-1-eu-west-1.pooler.supabase.com`)
  - Check a deployment: open `https://<your-app>/api/health` in a browser — it shows the storage backend and a
    "Run the write test" link (`?deep=1`) that writes, reads back and deletes a throwaway record.
  - Vercel project env var `SUPERADMIN_PASSWORD` = password for the built-in `superadmin` account
    (created on the first API request; change it after first sign-in).
  - Set `CRON_SECRET` to the same long random bearer secret used by the cron caller, and configure
    `NOTIFICATION_WEBHOOK_URL` plus the appropriate token (or channel-specific WhatsApp/SMS overrides).
    `vercel.json` includes the notification queue cron; provider credentials stay in the server environment.
  - The tables (`records`, `sessions`, `subscriptions`, `subscription_payments`, `server_meta`, `school_backups`, `server_events`) are created
    automatically on the first request and are locked down with row level security (only the API's
    `postgres` connection can read them). Audit events, parent sessions and notification queue events
    live in server-only storage and are not included in synced school records or school backups.
- To redeploy: merge to `main` (auto-deploy is off for this project — trigger a deployment from the Vercel
  dashboard/CLI) or run `vercel --prod`.
- Sync is paged: pulls come back in pages (capped by rows and bytes) and pushes are split into batches, so a
  school with large photo data stays under the 4.5 MB serverless request/response limit.
- A school registered while the app was offline is adopted onto the server automatically the first time it
  comes online (`POST /api/auth/adopt-school`), keeping its local ids, then syncs normally.

You can still host everything on one machine with `npm run build && npm start` (Express + SQLite file) —
the same API code runs in both places.

## Notes / limits

- Parent messages can still open WhatsApp (`wa.me`) or the phone's SMS app via links — no gateway is bundled. Automated queueing requires a server-configured provider webhook and `CRON_SECRET`; until then events remain queued or blocked and are never described as delivered.
- Subscription payment is manual MoMo reconciliation in the Super Admin panel (no payment gateway).
- Print/PDF uses the browser's print dialog ("Save as PDF").
- Free-tier Supabase projects pause after a week without activity; open the app (or restore the project in the Supabase dashboard) to wake it.
