# SchoolPortal — offline-first school management for private basic schools in Ghana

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

First start creates the database and the Super Admin account. Sign in as `superadmin` at the login screen (or register a new school from there — the first user of a school is its **School Admin**).

For a production-style run: `npm run build && npm run start` (the API serves `dist/` with the PWA service worker).

## Test

```bash
npm test             # vitest: 9 files, 163 tests (grading, fees, attendance, timetable, subscription, sync merge/scope, backup crypto, CSV/messages/analytics, results ops)
```

## How it works

- **Local-first.** Pages call `src/db/ops.js` / `src/db/school.js`, which write to IndexedDB through `src/db/repo.js` and add an outbox entry. `src/sync/engine.js` pushes the outbox and pulls changes when online; conflicts use last-write-wins and are logged in the Conflict log (Sync & Backup page).
- **Grading engine** — `src/lib/calc/grading.js` (pure functions): weighted totals (default 50% class + 50% exam, editable), editable grade scale/remarks, competition ranking for class and subject positions (ties share a position, next is skipped), end-of-year averaging and promotion.
- **Report cards** — `src/pages/Reports.jsx` (template editor, print one / whole class via the browser's "Save as PDF", printable broadsheet, end-of-year report) and `src/pages/ReportCard.jsx` (the printable card).
- **Term lock** — locking a term in Results blocks score and comment saves in the data layer (`assertTermOpen`), not just in the UI.
- **Subscription** — monthly MoMo subscription recorded by the Super Admin; checked when online; 14 days of offline grace, then read-only. Data is never deleted.
- **Languages & theme** — English, Twi, Ga, Ewe; light/dark/system (Settings → Language & appearance).

## Roles

Super Admin (platform panel only) · School Admin · Headteacher · Class Teacher (own class) · Subject Teacher (assigned subjects) · Accountant (fees, messages, analytics).

## Project layout

```
shared/        constants, password hashing, subscription date helpers
src/lib/calc/  pure calculations: grading, fees, attendance, timetable, analytics, csv, messages, subscription
src/db/        Dexie schema, repo helpers, domain operations (ops.js), live queries, school setup helpers
src/sync/      sync engine, merge (LWW), scope/permissions, encrypted backup crypto, API client
src/pages/     LoginPage, SetupWizard, Dashboard, Students, Results, Reports, ReportCard, Attendance, Fees,
               Messages, Timetable, Analytics, SyncPage, Settings, SuperAdmin
src/ui/        app context, UI kit, preferences (theme/language)
server/        Express API: auth, sync, subscriptions/admin; SQLite via node:sqlite
tests/         vitest suites for the calculations, sync merge/scope, backup and results operations
```

## Deploy the app on Vercel

The frontend is a static PWA (every record lives in the browser's IndexedDB), so it hosts on Vercel as-is.
`vercel.json` sets the Vite framework preset, the SPA rewrite (so deep links like `/results` work on refresh)
and no-cache headers for the service worker and manifest.

- Live at **https://portalnew-sigma.vercel.app** (project `portalnew`, linked to this repo; production branch `main`).
- To redeploy: merge to `main`, or import the repo in Vercel (Framework: Vite, Build: `npm run build`, Output: `dist`) / run `vercel --prod`.

**About the sync server:** `server/` (Express + SQLite via `node:sqlite`) needs a host with a persistent disk
(Render, Railway, Fly.io, a VPS, or a computer at the school). Vercel's serverless filesystem is ephemeral, so it
is not deployed there. Without the API the app still works fully on each device (register/login offline, compute,
print) — changes just stay on that device instead of syncing between devices.

## Notes / limits

- Excel import accepts CSV files and pasted spreadsheet rows (not `.xlsx`).
- Parent messages open WhatsApp (`wa.me`) or the phone's SMS app via links — no gateway is bundled.
- Subscription payment is manual MoMo reconciliation in the Super Admin panel (no payment gateway).
- Print/PDF uses the browser's print dialog ("Save as PDF").
