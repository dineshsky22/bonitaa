import jwt from 'jsonwebtoken';
import bcrypt from 'bcryptjs';
import { q, one } from './db.js';
import { getOrCreateSetting, randomToken } from './settings.js';

let SECRET;

export async function initAuth() {
  SECRET = process.env.JWT_SECRET || (await getOrCreateSetting('jwt_secret', () => randomToken(32)));
  await getOrCreateSetting('meta_verify_token', () => randomToken(16));

  const { n } = await one('SELECT count(*)::int AS n FROM users');
  if (n === 0) {
    const name = process.env.ADMIN_NAME || 'Admin';
    const email = (process.env.ADMIN_EMAIL || 'admin@bonitaa.local').toLowerCase();
    const password = process.env.ADMIN_PASSWORD || 'admin123';
    await q(`INSERT INTO users (name, email, password_hash, role) VALUES ($1, $2, $3, 'admin')`, [
      name,
      email,
      await bcrypt.hash(password, 10),
    ]);
    console.log(`[auth] first admin created: ${email} / ${password}  (change this password after login)`);
  }
}

export function signToken(user) {
  return jwt.sign({ id: user.id }, SECRET, { expiresIn: '7d' });
}

export async function requireAuth(req, res, next) {
  const header = req.headers.authorization || '';
  const token = header.startsWith('Bearer ') ? header.slice(7) : null;
  if (!token) return res.status(401).json({ error: 'Please log in' });
  try {
    const { id } = jwt.verify(token, SECRET);
    const user = await one('SELECT id, name, email, phone, role, active FROM users WHERE id = $1', [id]);
    if (!user || !user.active) return res.status(401).json({ error: 'Account disabled' });
    req.user = user;
    next();
  } catch {
    return res.status(401).json({ error: 'Session expired, please log in again' });
  }
}

export const requireRole =
  (...roles) =>
  (req, res, next) =>
    roles.includes(req.user.role) ? next() : res.status(403).json({ error: 'You do not have access to this' });
