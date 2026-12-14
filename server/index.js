// Express API + static hosting for the built app (local hosting / dev).
// In development Vite serves the app and proxies /api here (see vite.config.js).
// On Vercel the same Express app is exported from api/index.js instead.
import express from 'express';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createApiApp } from './app.js';
import { ensureSuperAdmin } from './auth.js';
import { dbFile } from './db.js';

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.join(here, '..');
const PORT = Number(process.env.PORT) || 3001;

const app = createApiApp();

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

const server = app.listen(PORT, '0.0.0.0', () => {
  console.log(`[SchoolPortal] API listening on http://0.0.0.0:${server.address().port}`);
  console.log(`[SchoolPortal] Database: ${dbFile}`);
  ensureSuperAdmin().then((info) => {
    if (info.created) console.log(`\n[SchoolPortal] Super Admin account created: username "superadmin"${info.password ? `, password "${info.password}"` : ''}\n(Change it after first sign-in.${info.password ? ' This is shown only once.' : ''})\n`);
  }).catch((err) => console.error('[SchoolPortal] Could not create the Super Admin account:', err));
});
server.on('error', (err) => {
  if (err.code === 'EADDRINUSE') {
    console.error(`[SchoolPortal] Port ${PORT} is already in use. Stop the other server or set PORT to a free port (e.g. PORT=3002 npm run server).`);
  } else {
    console.error('[SchoolPortal] Server error:', err);
  }
  process.exit(1);
});
