import { Router } from 'express';
import bcrypt from 'bcryptjs';
import { q, one, httpError } from '../db.js';
import { requireRole } from '../auth.js';
import { CLOSED_SQL, GRANTABLE_MENUS } from '../constants.js';

const router = Router();
const ROLES = ['admin', 'manager', 'executive'];

/** undefined = leave as is, null = role defaults, otherwise a comma list of allowed menus. */
function parseMenus(value, role) {
  if (value === undefined) return undefined;
  if (role === 'admin' || value === null) return null;
  if (!Array.isArray(value)) throw httpError(400, 'menus must be a list');
  return GRANTABLE_MENUS.filter((m) => value.includes(m)).join(',');
}

router.get('/', async (req, res) => {
  const rows = await q(
    `SELECT u.id, u.name, u.email, u.phone, u.role, u.active, u.menus, u.created_at,
            (SELECT count(*)::int FROM leads l WHERE l.assigned_to = u.id AND l.status NOT IN ${CLOSED_SQL}) AS open_leads
     FROM users u ORDER BY u.active DESC, u.name`
  );
  res.json(rows);
});

router.post('/', requireRole('admin'), async (req, res) => {
  const name = String(req.body?.name || '').trim();
  const email = String(req.body?.email || '').trim().toLowerCase();
  const password = String(req.body?.password || '');
  const role = req.body?.role || 'executive';
  if (!name || !email) throw httpError(400, 'Name and email are required');
  if (password.length < 6) throw httpError(400, 'Password must be at least 6 characters');
  if (!ROLES.includes(role)) throw httpError(400, 'Unknown role');
  if (await one('SELECT id FROM users WHERE email = $1', [email])) throw httpError(409, 'This email is already used');
  const menus = parseMenus(req.body?.menus, role) ?? null;
  const user = await one(
    `INSERT INTO users (name, email, phone, password_hash, role, menus) VALUES ($1, $2, $3, $4, $5, $6)
     RETURNING id, name, email, phone, role, active, menus, created_at`,
    [name, email, req.body?.phone || null, await bcrypt.hash(password, 10), role, menus]
  );
  res.status(201).json(user);
});

router.patch('/:id', requireRole('admin'), async (req, res) => {
  const id = Number(req.params.id);
  const user = await one('SELECT * FROM users WHERE id = $1', [id]);
  if (!user) throw httpError(404, 'User not found');
  const b = req.body || {};
  if (id === req.user.id && (b.active === false || (b.role && b.role !== 'admin'))) {
    throw httpError(400, 'You cannot disable or demote your own account');
  }
  if (b.role && !ROLES.includes(b.role)) throw httpError(400, 'Unknown role');
  const email = b.email === undefined ? null : String(b.email).trim().toLowerCase();
  if (email !== null) {
    if (!/^[^\s@]+@[^\s@]+$/.test(email)) throw httpError(400, 'Enter a valid email');
    if (await one('SELECT id FROM users WHERE email = $1 AND id <> $2', [email, id])) throw httpError(409, 'This email is already used');
  }
  if (b.password !== undefined && b.password !== '' && String(b.password).length < 6) {
    throw httpError(400, 'Password must be at least 6 characters');
  }
  const role = b.role || user.role;
  // Switching to admin clears the custom list, since admins always see every menu.
  const menus = role === 'admin' ? null : parseMenus(b.menus, role);
  const setMenus = role === 'admin' || menus !== undefined;
  const updated = await one(
    `UPDATE users SET
       name = coalesce($1, name),
       phone = coalesce($2, phone),
       role = coalesce($3, role),
       active = coalesce($4, active),
       password_hash = coalesce($5, password_hash),
       email = coalesce($7, email),
       menus = CASE WHEN $8 THEN $9 ELSE menus END
     WHERE id = $6
     RETURNING id, name, email, phone, role, active, menus, created_at`,
    [
      b.name?.trim() || null,
      b.phone ?? null,
      b.role || null,
      typeof b.active === 'boolean' ? b.active : null,
      b.password ? await bcrypt.hash(String(b.password), 10) : null,
      id,
      email,
      setMenus,
      menus ?? null,
    ]
  );
  res.json(updated);
});

export default router;
