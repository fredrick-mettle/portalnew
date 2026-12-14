// Vercel serverless function: every /api/* request is rewritten here (see vercel.json)
// and handled by the same Express app the local server uses. Storage is Supabase
// Postgres (DATABASE_URL), since serverless disks are ephemeral.
import { createApiApp } from '../server/app.js';
import { ensureSuperAdmin } from '../server/auth.js';

const app = createApiApp();
let ready = null;

function ensureReady() {
  if (!ready) {
    ready = ensureSuperAdmin()
      .then((info) => {
        if (info.created) console.log('[SchoolPortal] Super Admin created (username superadmin).');
      })
      .catch((err) => { ready = null; throw err; });
  }
  return ready;
}

/**
 * Rebuild the original URL when Vercel rewrote /api/<path> to /api?__path=<path>.
 * If the platform already passes the original path through (req.url stays /api/<path>),
 * just strip the helper query param.
 */
export function normalizeUrl(req) {
  const raw = req.url || '/';
  const qIndex = raw.indexOf('?');
  const rawPath = qIndex === -1 ? raw : raw.slice(0, qIndex);
  const params = new URLSearchParams(qIndex === -1 ? '' : raw.slice(qIndex + 1));
  const injected = params.get('__path');
  params.delete('__path');
  let path = rawPath;
  if (injected !== null && (rawPath === '/api' || rawPath === '/api/')) {
    // Only safe path characters, never "..", so a crafted value cannot escape /api.
    if (!/^[A-Za-z0-9_\-/]*$/.test(injected) || injected.includes('..')) {
      req.url = '/api/__bad_path__';
      return;
    }
    path = `/api/${injected.replace(/^\/+/, '')}`;
  }
  const qs = params.toString();
  req.url = path + (qs ? `?${qs}` : '');
}

function escapeHtml(value) {
  return String(value ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}

function sendStartupError(req, res, err) {
  const message = err && err.message ? err.message : String(err);
  const details = {
    code: err && err.code ? err.code : undefined,
    hasDatabaseUrl: Boolean(process.env.DATABASE_URL),
    node: process.version,
  };
  if (String(req.headers.accept || '').includes('text/html')) {
    res.statusCode = 500;
    res.setHeader('Content-Type', 'text/html; charset=utf-8');
    res.end(`<!doctype html><html><head><meta charset="utf-8"><title>SchoolPortal API — startup error</title></head><body style="font:15px/1.5 system-ui;max-width:44rem;margin:2rem auto;padding:0 1rem">
<h1 style="color:#b91c1c">SchoolPortal API — startup error</h1>
<p><code>${escapeHtml(message)}</code></p>
<p>DATABASE_URL: ${details.hasDatabaseUrl ? 'set' : 'not set'} · Node ${escapeHtml(details.node)}${details.code ? ` · code ${escapeHtml(details.code)}` : ''}</p>
<p><a href="/">Open the app</a></p></body></html>`);
    return;
  }
  res.statusCode = 500;
  res.setHeader('Content-Type', 'application/json');
  res.end(JSON.stringify({ error: 'The server is not ready. Check DATABASE_URL.', detail: message, ...details }));
}

export default async function handler(req, res) {
  normalizeUrl(req);
  // The health check must always answer (with the error details), even when storage is down.
  if (req.url === '/api/health' || req.url.startsWith('/api/health?')) {
    return app(req, res);
  }
  try {
    await ensureReady();
  } catch (err) {
    console.error('[SchoolPortal] start-up failed:', err);
    sendStartupError(req, res, err);
    return;
  }
  return app(req, res);
}
