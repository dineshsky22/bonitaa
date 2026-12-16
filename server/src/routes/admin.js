import { Router } from 'express';
import crypto from 'node:crypto';
import { requireRole } from '../auth.js';
import { seedDemo, clearDemo, demoStatus } from '../services/demo.js';
import { seedDemoCalls, clearDemoCalls, demoCallsStatus } from '../services/demoCalls.js';

const router = Router();
router.use(requireRole('admin'));

router.get('/demo', async (_req, res) => res.json(await demoStatus()));

// A fresh random password for the demo accounts, shown once to the admin.
router.post('/demo', async (_req, res) => {
  const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnpqrstuvwxyz23456789';
  const password = 'Demo-' + [...crypto.randomBytes(8)].map((b) => alphabet[b % alphabet.length]).join('');
  const r = await seedDemo({ password });
  res.status(201).json({ ...r, password });
});

router.delete('/demo', async (_req, res) => res.json(await clearDemo()));

// Sample calls for the Call monitoring page; they work next to real leads.
router.get('/demo-calls', async (_req, res) => res.json(await demoCallsStatus()));
router.post('/demo-calls', async (_req, res) => res.status(201).json(await seedDemoCalls()));
router.delete('/demo-calls', async (_req, res) => res.json(await clearDemoCalls()));

export default router;
