// The Express API app (no listening, no static files).
// Used by server/index.js (local hosting / dev) and api/index.js (Vercel function).
import express from 'express';
import { authRouter } from './routes/auth.js';
import { syncRouter } from './routes/sync.js';
import { publicRouter } from './routes/public.js';
import { subscriptionRouter, adminRouter } from './routes/subscription.js';
import { cronRouter, backupsRouter } from './routes/backups.js';
import { securityRouter, notificationCronRouter } from './routes/security.js';
import { attachUser } from './middleware.js';
import { getStore } from './db.js';

function escapeHtml(value) {
  return String(value ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}

function healthPage(info) {
  const rows = info.lines.map((l) => `<li><code>${escapeHtml(l)}</code></li>`).join('');
  return `<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>METPORTAL API status</title>
<style>body{font:15px/1.5 system-ui,sans-serif;margin:2rem auto;max-width:44rem;padding:0 1rem;color:#18181b}h1{font-size:1.3rem}
.ok{color:#1d4ed8}.bad{color:#b91c1c}code{background:#f4f4f5;padding:2px 6px;border-radius:4px;word-break:break-word}</style></head><body>
<h1>METPORTAL API — <span class="${info.ok ? 'ok' : 'bad'}">${info.ok ? 'OK' : 'ERROR'}</span></h1>
<ul>${rows}</ul><p><a href="/api/health?deep=1">Run the write test</a> · <a href="/">Open the app</a></p></body></html>`;
}

async function checkHealth({ deep = false } = {}) {
  const lines = [];
  let ok = true;
  lines.push(`Time: ${new Date().toISOString()}`);
  lines.push(`Node: ${process.version}`);
  lines.push(`DATABASE_URL: ${process.env.DATABASE_URL ? 'set' : 'not set (using local SQLite)'}`);
  lines.push(`SUPERADMIN_PASSWORD: ${process.env.SUPERADMIN_PASSWORD ? 'set' : 'not set (random password on first run)'}`);
  try {
    const store = await getStore();
    const seq = await store.currentSeq();
    lines.push(`Storage: ${process.env.DATABASE_URL ? 'Postgres (Supabase)' : 'SQLite file'} — reachable (seq ${seq})`);
    if (deep) {
      // Write -> read -> delete a throwaway record inside one transaction, to prove writes work.
      const id = `__healthcheck_${Date.now()}`;
      const ts = new Date().toISOString();
      await store.tx(async () => {
        await store.putRecord('settings', { id, school_id: null, key: id, value: { ok: true }, created_at: ts, updated_at: ts, deleted_at: null, device_id: 'health' });
        const back = await store.getRecord('settings', id);
        if (!back || back.value?.ok !== true) throw new Error('write round-trip failed');
        await store.deleteRecord('settings', id);
      });
      lines.push('Write test: OK (write, read back and delete in one transaction)');
    }
  } catch (err) {
    ok = false;
    const code = err && err.code ? ` [${err.code}]` : '';
    lines.push(`Storage check failed${code}: ${err && err.message ? err.message : String(err)}`);
  }
  return { ok, lines };
}

export function createApiApp() {
  const app = express();
  app.disable('x-powered-by');
  app.use(express.json({ limit: '4mb' }));

  app.get('/api/health', (req, res, next) => {
    // The app pings this as JSON; a browser (Accept: text/html) gets a status page
    // that also checks the storage backend, which makes deployment checks easy.
    const wantsHtml = String(req.headers.accept || '').includes('text/html');
    const deep = req.query?.deep === '1' || req.query?.deep === 'true';
    return checkHealth({ deep }).then((info) => {
      if (wantsHtml) return res.status(200).type('html').send(healthPage(info));
      return res.status(info.ok ? 200 : 503).json({ ok: info.ok, name: 'METPORTAL API', time: new Date().toISOString(), lines: info.lines });
    }).catch(next);
  });

  // Public (no-login) endpoints: school list + parent results checker.
  app.use('/api/public', publicRouter);
  // Vercel cron jobs authenticate with CRON_SECRET themselves, not a user session.
  app.use('/api/cron', cronRouter);
  app.use('/api/cron', notificationCronRouter);

  app.use('/api', attachUser);
  app.use('/api', securityRouter);
  app.use('/api/auth', authRouter);
  app.use('/api/subscription', subscriptionRouter);
  app.use('/api/admin', adminRouter);
  app.use('/api/backups', backupsRouter);
  app.use('/api/sync', syncRouter);

  app.use('/api', (req, res) => res.status(404).json({ error: 'Not found.' }));

  // JSON error handler
  app.use((err, req, res, next) => {
    if (res.headersSent) return next(err);
    const status = err.status || err.statusCode || 500;
    if (status >= 500) console.error('[api error]', err);
    res.status(status).json({ error: status >= 500 ? 'Something went wrong on the server.' : err.message });
  });

  return app;
}
