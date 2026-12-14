// The Express API app (no listening, no static files).
// Used by server/index.js (local hosting / dev) and api/index.js (Vercel function).
import express from 'express';
import { authRouter } from './routes/auth.js';
import { syncRouter } from './routes/sync.js';
import { subscriptionRouter, adminRouter } from './routes/subscription.js';
import { attachUser } from './middleware.js';

export function createApiApp() {
  const app = express();
  app.disable('x-powered-by');
  app.use(express.json({ limit: '4mb' }));

  app.get('/api/health', (req, res) => {
    res.json({ ok: true, name: 'SchoolPortal API', time: new Date().toISOString() });
  });

  app.use('/api', attachUser);
  app.use('/api/auth', authRouter);
  app.use('/api/subscription', subscriptionRouter);
  app.use('/api/admin', adminRouter);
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
