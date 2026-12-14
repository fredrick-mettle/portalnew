// Express API + static hosting for the built app.
// In development Vite serves the app and proxies /api here (see vite.config.js).
import express from 'express';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { authRouter } from './routes/auth.js';
import { syncRouter } from './routes/sync.js';
import { subscriptionRouter, adminRouter } from './routes/subscription.js';
import { attachUser } from './middleware.js';
import { ensureSuperAdmin } from './auth.js';
import { dbFile } from './db.js';

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.join(here, '..');
const app = express();
const PORT = Number(process.env.PORT) || 3001;

app.disable('x-powered-by');
app.use(express.json({ limit: '12mb' }));

app.get('/api/health', (req, res) => {
  res.json({ ok: true, name: 'SchoolPortal API', time: new Date().toISOString() });
});

app.use('/api', attachUser);
app.use('/api/auth', authRouter);
app.use('/api/subscription', subscriptionRouter);
app.use('/api/admin', adminRouter);
app.use('/api/sync', syncRouter);

app.use('/api', (req, res) => res.status(404).json({ error: 'Not found.' }));

// Serve the built PWA when it exists (npm run build && npm start).
const dist = path.join(root, 'dist');
if (fs.existsSync(dist)) {
  app.use(express.static(dist, { setHeaders: (res, filePath) => {
    if (filePath.endsWith('sw.js') || filePath.endsWith('index.html') || filePath.endsWith('manifest.webmanifest')) {
      res.setHeader('Cache-Control', 'no-cache');
    }
  } }));
  app.get(/^(?!\/api).*/, (req, res) => res.sendFile(path.join(dist, 'index.html')));
}

// JSON error handler
app.use((err, req, res, next) => {
  if (res.headersSent) return next(err);
  const status = err.status || 500;
  if (status >= 500) console.error('[api error]', err);
  res.status(status).json({ error: status >= 500 ? 'Something went wrong on the server.' : err.message });
});

const server = app.listen(PORT, '0.0.0.0', () => {
  console.log(`[SchoolPortal] API listening on http://0.0.0.0:${server.address().port}`);
  console.log(`[SchoolPortal] Database: ${dbFile}`);
  ensureSuperAdmin();
});
server.on('error', (err) => {
  if (err.code === 'EADDRINUSE') {
    console.error(`[SchoolPortal] Port ${PORT} is already in use. Stop the other server or set PORT to a free port (e.g. PORT=3002 npm run server).`);
  } else {
    console.error('[SchoolPortal] Server error:', err);
  }
  process.exit(1);
});
