import { Router } from 'express';
import { q, httpError } from '../db.js';
import { istDateStr, istDayStart, addDays, istHour } from '../constants.js';

const router = Router();

const DAILY_TARGET_CALLS = 40; // per executive, used for the call score

function emptyBucket(key) {
  return { key, calls: 0, connected: 0, talk_sec: 0, taps: 0, missed: 0, missed_open: 0, notes: 0, execs: new Set() };
}

function addCall(b, c) {
  if (c.outcome === 'tap') b.taps++;
  else if (c.outcome === 'missed') {
    b.missed++;
    if (!c.returned) b.missed_open++;
  } else {
    b.calls++;
    if (c.user_id) b.execs.add(c.user_id);
    if (c.outcome === 'connected') {
      b.connected++;
      b.talk_sec += c.duration_sec;
    }
    if (c.notes) b.notes++;
  }
}

/**
 * Score 0-100: 60% connect rate + 40% call volume vs. a daily target.
 * Returns null when there were no calls.
 */
function score(b, execDays) {
  if (!b.calls) return null;
  const rate = b.connected / b.calls;
  const volume = Math.min(1, b.calls / (DAILY_TARGET_CALLS * Math.max(1, execDays)));
  return Math.round(rate * 60 + volume * 40);
}

function finish(b, execsTotal, execDays) {
  const { execs, ...rest } = b;
  return { ...rest, execs_calling: execs.size, execs_total: execsTotal, score: score(b, execDays) };
}

async function loadCalls(req, from, to) {
  const params = [from, to];
  let extra = '';
  if (req.user.role === 'executive') {
    params.push(req.user.id);
    extra = `AND c.user_id = $3`;
  } else if (req.query.exec) {
    params.push(Number(req.query.exec));
    extra = `AND c.user_id = $3`;
  }
  return q(
    `SELECT c.id, c.lead_id, c.user_id, c.outcome, c.direction, c.duration_sec, c.notes, c.returned, c.called_at,
            l.name AS lead_name, l.phone AS lead_phone, u.name AS user_name
     FROM calls c LEFT JOIN leads l ON l.id = c.lead_id LEFT JOIN users u ON u.id = c.user_id
     WHERE c.called_at >= $1 AND c.called_at < $2 ${extra}
     ORDER BY c.called_at`,
    params
  );
}

router.get('/stats', async (req, res) => {
  const view = req.query.view === 'day' ? 'day' : 'week';
  const end = /^\d{4}-\d{2}-\d{2}$/.test(req.query.date || '') ? req.query.date : istDateStr();
  const days = view === 'day' ? 1 : 7;
  const start = addDays(end, -(days - 1));
  const from = istDayStart(start);
  const to = istDayStart(addDays(end, 1));
  const prevFrom = istDayStart(addDays(start, -days));

  const execRows =
    req.user.role === 'executive'
      ? [{ id: req.user.id, name: req.user.name }]
      : await q(`SELECT id, name FROM users WHERE role = 'executive' AND active ORDER BY name`);
  const execsTotal = execRows.length;

  const calls = await loadCalls(req, from, to);
  const prevCalls = await loadCalls(req, prevFrom, from);

  // buckets: hours for a day view, days for a week view
  const buckets = new Map();
  if (view === 'day') for (let h = 8; h <= 21; h++) buckets.set(String(h), emptyBucket(String(h)));
  else for (let i = 0; i < 7; i++) buckets.set(addDays(start, i), emptyBucket(addDays(start, i)));

  const total = emptyBucket('total');
  const prev = emptyBucket('prev');
  const perExec = new Map(execRows.map((e) => [e.id, { ...emptyBucket(e.id), name: e.name }]));

  for (const c of calls) {
    const key = view === 'day' ? String(Math.min(21, Math.max(8, istHour(c.called_at)))) : istDateStr(new Date(c.called_at));
    const b = buckets.get(key);
    if (b) addCall(b, c);
    addCall(total, c);
    if (c.user_id) {
      if (!perExec.has(c.user_id)) perExec.set(c.user_id, { ...emptyBucket(c.user_id), name: c.user_name || 'Unknown' });
      const e = perExec.get(c.user_id);
      addCall(e, c);
      e.first_call = e.first_call || c.called_at;
      e.last_call = c.called_at;
    }
  }
  for (const c of prevCalls) addCall(prev, c);

  res.json({
    view,
    start,
    end,
    summary: finish(total, execsTotal, execsTotal * days),
    previous: finish(prev, execsTotal, execsTotal * days),
    buckets: [...buckets.values()].map((b) => finish(b, execsTotal, view === 'day' ? execsTotal / 14 : execsTotal)),
    executives: [...perExec.values()]
      .map((e) => ({ ...finish(e, 1, days), id: e.key, name: e.name, first_call: e.first_call || null, last_call: e.last_call || null }))
      .sort((a, b) => b.calls - a.calls),
  });
});

router.get('/', async (req, res) => {
  const date = req.query.date;
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date || '')) throw httpError(400, 'date=YYYY-MM-DD is required');
  const calls = await loadCalls(req, istDayStart(date), istDayStart(addDays(date, 1)));
  res.json(calls.reverse());
});

export default router;
