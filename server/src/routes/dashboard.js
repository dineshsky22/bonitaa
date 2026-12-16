import { Router } from 'express';
import { q } from '../db.js';
import { requireMenu } from '../auth.js';
import { CLOSED_SQL, istDateStr, istDayStart, addDays } from '../constants.js';

const router = Router();
router.use(requireMenu('dashboard'));

router.get('/', async (req, res) => {
  const scope = req.user.role === 'executive' ? 'AND l.assigned_to = $2' : '';
  const today = istDateStr();
  const from = istDayStart(addDays(today, -13));
  const params = req.user.role === 'executive' ? [from, req.user.id] : [from];

  const created = await q(`SELECT l.created_at, l.booked_at, l.source FROM leads l WHERE (l.created_at >= $1 OR l.booked_at >= $1) ${scope}`, params);
  const days = [];
  for (let i = 0; i < 14; i++) days.push({ date: addDays(today, -13 + i), leads: 0, booked: 0 });
  const idx = new Map(days.map((d, i) => [d.date, i]));
  const sources = {};
  for (const r of created) {
    if (r.created_at >= from) {
      const i = idx.get(istDateStr(new Date(r.created_at)));
      if (i !== undefined) days[i].leads++;
      sources[r.source] = (sources[r.source] || 0) + 1;
    }
    if (r.booked_at && r.booked_at >= from) {
      const i = idx.get(istDateStr(new Date(r.booked_at)));
      if (i !== undefined) days[i].booked++;
    }
  }

  const scope2 = req.user.role === 'executive' ? 'AND l.assigned_to = $1' : '';
  const p2 = req.user.role === 'executive' ? [req.user.id] : [];
  const recent = await q(
    `SELECT l.id, l.name, l.phone, l.source, l.status, l.treatment, l.created_at, u.name AS assigned_name
     FROM leads l LEFT JOIN users u ON u.id = l.assigned_to WHERE TRUE ${scope2} ORDER BY l.created_at DESC LIMIT 8`,
    p2
  );
  const due = await q(
    `SELECT l.id, l.name, l.phone, l.follow_up_at, l.status, u.name AS assigned_name
     FROM leads l LEFT JOIN users u ON u.id = l.assigned_to
     WHERE l.status NOT IN ${CLOSED_SQL} AND l.follow_up_at IS NOT NULL AND l.follow_up_at <= now() + interval '1 day' ${scope2}
     ORDER BY l.follow_up_at LIMIT 8`,
    p2
  );
  res.json({ days, sources, recent, due });
});

export default router;
