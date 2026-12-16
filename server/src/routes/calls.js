import { Router } from 'express';
import { q, httpError } from '../db.js';
import { requireMenu } from '../auth.js';
import { istDateStr, istDayStart, addDays, istHour } from '../constants.js';

const router = Router();
router.use(requireMenu('calls'));

const DAILY_TARGET_CALLS = 40; // per executive, used for the call score

function emptyBucket(key) {
  return {
    key, calls: 0, connected: 0, talk_sec: 0, taps: 0, missed: 0, missed_open: 0, notes: 0, execs: new Set(),
    from_phone: 0, no_recording: 0, ai_reports: 0, ai_score_sum: 0, red_flags: 0,
  };
}

function addCall(b, c) {
  if (c.source === 'phone' && c.outcome !== 'tap') b.from_phone++;
  if (c.rec_status === 'missing') b.no_recording++;
  if (c.ai_score != null) {
    b.ai_reports++;
    b.ai_score_sum += c.ai_score;
  }
  b.red_flags += c.red_flags || 0;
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
  const { execs, ai_score_sum, ...rest } = b;
  return {
    ...rest,
    execs_calling: execs.size,
    execs_total: execsTotal,
    score: score(b, execDays),
    ai_avg: b.ai_reports ? Math.round((ai_score_sum / b.ai_reports) * 10) / 10 : null,
  };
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
            c.source, c.rec_status, c.ai_score, c.ai_outcome, c.red_flags,
            coalesce(l.name, c.demo_name) AS lead_name, coalesce(l.phone, c.phone) AS lead_phone, u.name AS user_name,
            c.demo_name IS NOT NULL AS sample,
            coalesce(r.report->>'summary', r.transcript->>'summary') AS ai_summary, r.report->>'next_action' AS ai_next, r.report->>'follow_up_date' AS ai_follow_up
     FROM calls c LEFT JOIN leads l ON l.id = c.lead_id LEFT JOIN users u ON u.id = c.user_id
       LEFT JOIN call_recordings r ON r.call_id = c.id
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
      ? await q(`SELECT id, name, phone_synced_at, phone_permission, phone_recorder FROM users WHERE id = $1`, [req.user.id])
      : await q(`SELECT id, name, phone_synced_at, phone_permission, phone_recorder FROM users WHERE role = 'executive' AND (active OR email LIKE '%@sample.bonitaa') ORDER BY name`);
  const execsTotal = execRows.length;

  const calls = await loadCalls(req, from, to);
  const prevCalls = await loadCalls(req, prevFrom, from);

  // buckets: hours for a day view, days for a week view
  const buckets = new Map();
  if (view === 'day') for (let h = 8; h <= 21; h++) buckets.set(String(h), emptyBucket(String(h)));
  else for (let i = 0; i < 7; i++) buckets.set(addDays(start, i), emptyBucket(addDays(start, i)));

  const total = emptyBucket('total');
  const prev = emptyBucket('prev');
  const phoneOf = new Map(execRows.map((e) => [e.id, { synced_at: e.phone_synced_at, permission: e.phone_permission, recorder: e.phone_recorder }]));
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
      .map((e) => ({
        ...finish(e, 1, days),
        id: e.key,
        name: e.name,
        first_call: e.first_call || null,
        last_call: e.last_call || null,
        phone: phoneOf.get(e.key) || null,
      }))
      .sort((a, b) => b.calls - a.calls),
  });
});

router.get('/', async (req, res) => {
  // One day with ?date=, otherwise the last 7 days. ?connected=1 keeps only calls where someone talked.
  const date = req.query.date;
  if (date && !/^\d{4}-\d{2}-\d{2}$/.test(date)) throw httpError(400, 'date must be YYYY-MM-DD');
  const end = date || istDateStr();
  const calls = await loadCalls(req, istDayStart(date || addDays(end, -6)), istDayStart(addDays(end, 1)));
  res.json(calls.filter((c) => req.query.connected !== '1' || c.outcome === 'connected').reverse());
});

export default router;
