import { Router } from 'express';
import bcrypt from 'bcryptjs';
import { q, one } from '../db.js';
import { signToken, requireAuth } from '../auth.js';
import { userMenus } from '../constants.js';

const router = Router();

// Simple in-memory brute-force guard: 10 failed tries per IP+email in 15 minutes.
const attempts = new Map();
const WINDOW_MS = 15 * 60 * 1000;

router.post('/login', async (req, res) => {
  const email = String(req.body?.email || '').trim().toLowerCase();
  const password = String(req.body?.password || '');
  const key = `${req.ip}|${email}`;
  const now = Date.now();
  const a = attempts.get(key);
  if (a && a.count >= 10 && now - a.first < WINDOW_MS) {
    return res.status(429).json({ error: 'Too many attempts. Try again in a few minutes.' });
  }

  const user = await one('SELECT * FROM users WHERE email = $1', [email]);
  if (!user || !user.active || !(await bcrypt.compare(password, user.password_hash))) {
    const entry = a && now - a.first < WINDOW_MS ? a : { count: 0, first: now };
    entry.count++;
    attempts.set(key, entry);
    return res.status(401).json({ error: 'Wrong email or password' });
  }
  attempts.delete(key);
  const { password_hash, ...safe } = user;
  res.json({ token: signToken(user), user: { ...safe, menus: userMenus(user) } });
});

router.get('/me', requireAuth, (req, res) => res.json({ user: req.user }));

router.post('/password', requireAuth, async (req, res) => {
  const { current, next } = req.body || {};
  if (!next || String(next).length < 6) return res.status(400).json({ error: 'New password must be at least 6 characters' });
  const user = await one('SELECT password_hash FROM users WHERE id = $1', [req.user.id]);
  if (!(await bcrypt.compare(String(current || ''), user.password_hash))) {
    return res.status(400).json({ error: 'Current password is wrong' });
  }
  await q('UPDATE users SET password_hash = $1 WHERE id = $2', [await bcrypt.hash(String(next), 10), req.user.id]);
  res.json({ ok: true });
});

export default router;
