import { ROOT } from './env.js';
import fs from 'node:fs';
import path from 'node:path';
import express from 'express';
import { initDb } from './db.js';
import { initAuth, requireAuth } from './auth.js';
import authRoutes from './routes/auth.js';
import usersRoutes from './routes/users.js';
import leadsRoutes from './routes/leads.js';
import callsRoutes from './routes/calls.js';
import dashboardRoutes from './routes/dashboard.js';
import metaRoutes, { webhook as metaWebhook } from './routes/meta.js';
import adminRoutes from './routes/admin.js';
import phoneRoutes, { APK_FILE } from './routes/phone.js';

export const app = express();
app.disable('x-powered-by');
app.set('trust proxy', 1);

app.use(
  express.json({
    limit: '10mb',
    verify: (req, _res, buf) => {
      req.rawBody = buf; // needed to check Meta's webhook signature
    },
  })
);

app.get('/api/health', (_req, res) => res.json({ ok: true }));
// The executives' Android app (public link, so it can be opened on the phone).
app.get('/download/bonitaa-crm.apk', (_req, res) => {
  if (!fs.existsSync(APK_FILE)) return res.status(404).send('The app is not available yet.');
  res.download(APK_FILE, 'bonitaa-crm.apk');
});
app.use('/api/meta/webhook', metaWebhook); // public: called by Meta
app.use('/api/auth', authRoutes);

app.use('/api', requireAuth);
app.use('/api/users', usersRoutes);
app.use('/api/leads', leadsRoutes);
app.use('/api/calls', callsRoutes);
app.use('/api/dashboard', dashboardRoutes);
app.use('/api/meta', metaRoutes);
app.use('/api/admin', adminRoutes);
app.use('/api/phone', phoneRoutes);
app.use('/api', (_req, res) => res.status(404).json({ error: 'Not found' }));

// Serve the built React app when running as a normal Node server.
// (On Vercel the static files are served by Vercel itself.)
export const dist = path.join(ROOT, 'client', 'dist');
if (!process.env.VERCEL && fs.existsSync(dist)) {
  app.use(express.static(dist));
  app.get(/^\/(?!api\/).*/, (_req, res) => res.sendFile(path.join(dist, 'index.html')));
}

app.use((err, _req, res, _next) => {
  if (err.type === 'entity.parse.failed') return res.status(400).json({ error: 'Invalid JSON' });
  if (!err.status || err.status >= 500) console.error(err);
  res.status(err.status || 500).json({ error: err.status ? err.message : 'Something went wrong on the server' });
});

let ready;
export function init() {
  if (!ready) {
    ready = (async () => {
      await initDb();
      await initAuth();
    })();
    ready.catch(() => {
      ready = null; // retry on the next request
    });
  }
  return ready;
}
