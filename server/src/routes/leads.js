import { Router } from 'express';
import { q, one, httpError } from '../db.js';
import { requireRole, requireMenu } from '../auth.js';
import { CLOSED_SQL, STATUSES, STAGES, NOT_CONNECTED_REASONS, istDateStr, istDayStart, addDays } from '../constants.js';
import { getSettings } from '../settings.js';
import {
  LEAD_COLUMNS,
  createLead,
  updateLead,
  assignLeads,
  autoSplit,
  canTouch,
  logActivity,
} from '../services/leads.js';

const router = Router();

function baseFilters(req, query, params) {
  const where = [];
  const p = (v) => {
    params.push(v);
    return `$${params.length}`;
  };
  if (req.user.role === 'executive') where.push(`l.assigned_to = ${p(req.user.id)}`);
  else if (query.exec === 'unassigned') where.push('l.assigned_to IS NULL');
  else if (query.exec) where.push(`l.assigned_to = ${p(Number(query.exec))}`);

  if (query.q) {
    const ph = p(`%${String(query.q).trim()}%`);
    where.push(
      `(l.name ILIKE ${ph} OR l.phone ILIKE ${ph} OR l.email ILIKE ${ph} OR l.city ILIKE ${ph} OR l.campaign ILIKE ${ph} OR l.treatment ILIKE ${ph})`
    );
  }
  if (query.notCalled === '1') where.push('l.first_called_at IS NULL');
  if (query.source) where.push(`l.source = ${p(query.source)}`);
  // Received-date range in IST, both ends inclusive.
  const isDate = (v) => /^\d{4}-\d{2}-\d{2}$/.test(v || '');
  if (isDate(query.from)) where.push(`l.created_at >= ${p(istDayStart(query.from))}`);
  if (isDate(query.to)) where.push(`l.created_at < ${p(istDayStart(addDays(query.to, 1)))}`);
  return { where, p };
}

function tabFilter(tab, where) {
  if (!tab || tab === 'open') where.push(`l.status NOT IN ${CLOSED_SQL}`);
  else if (tab === 'due') where.push(`l.status NOT IN ${CLOSED_SQL} AND l.follow_up_at <= now()`);
  else if (tab === 'all') return;
  else if (STATUSES.includes(tab)) where.push(`l.status = '${tab}'`); // safe: whitelisted
  else throw httpError(400, 'Unknown tab');
}

const SORTS = {
  newest: 'l.created_at DESC',
  oldest: 'l.created_at ASC',
  followup: 'l.follow_up_at ASC NULLS LAST, l.created_at DESC',
  value: 'l.value DESC, l.created_at DESC',
  contacted: 'l.last_contacted_at ASC NULLS FIRST',
};

router.get('/', requireMenu('leads', 'pipeline'), async (req, res) => {
  const params = [];
  const { where, p } = baseFilters(req, req.query, params);
  tabFilter(req.query.tab, where);
  if (req.query.stage) {
    if (!STAGES.includes(req.query.stage)) throw httpError(400, 'Unknown stage');
    where.push(`l.stage = ${p(req.query.stage)}`);
  }
  const settings = await getSettings();
  if (req.query.stale === '1') {
    where.push(
      `l.status NOT IN ${CLOSED_SQL} AND coalesce(l.last_contacted_at, l.created_at) < now() - make_interval(days => ${p(
        Number(settings.stale_days) || 3
      )}::int)`
    );
  }
  const whereSql = where.length ? `WHERE ${where.join(' AND ')}` : '';
  const sort = SORTS[req.query.sort] || (req.query.tab === 'due' ? SORTS.followup : SORTS.newest);
  const limit = Math.min(Number(req.query.limit) || 50, 500);
  const offset = Math.max(Number(req.query.offset) || 0, 0);

  const rows = await q(
    `SELECT ${LEAD_COLUMNS},
            (SELECT count(*)::int FROM calls c WHERE c.lead_id = l.id AND c.outcome IN ('connected','not_connected')) AS call_count
     FROM leads l LEFT JOIN users u ON u.id = l.assigned_to
     ${whereSql} ORDER BY ${sort} LIMIT ${limit} OFFSET ${offset}`,
    params
  );
  const { total } = await one(`SELECT count(*)::int AS total FROM leads l ${whereSql}`, params);
  res.json({ rows, total, staleDays: Number(settings.stale_days) || 3 });
});

router.get('/summary', requireMenu('leads', 'dashboard'), async (req, res) => {
  const params = [];
  const { where, p } = baseFilters(req, req.query, params);
  const s = await getSettings();
  const today = istDateStr();
  const todayStart = p(istDayStart(today));
  const monthStart = p(istDayStart(today.slice(0, 8) + '01'));
  const mins = p(Number(s.not_called_minutes) || 15);
  const whereSql = where.length ? `WHERE ${where.join(' AND ')}` : '';
  const open = `l.status NOT IN ${CLOSED_SQL}`;

  const row = await one(
    `SELECT
       count(*) FILTER (WHERE l.created_at >= ${todayStart})::int AS leads_today,
       count(*) FILTER (WHERE ${open} AND l.assigned_to IS NULL)::int AS waiting_split,
       count(*) FILTER (WHERE ${open} AND l.assigned_to IS NOT NULL AND l.first_called_at IS NULL
                         AND l.assigned_at < now() - make_interval(mins => ${mins}::int))::int AS not_called_in_time,
       count(*) FILTER (WHERE ${open} AND l.follow_up_at <= now())::int AS followups_due,
       count(*) FILTER (WHERE l.booked_at >= ${todayStart})::int AS booked_today,
       count(*) FILTER (WHERE l.booked_at >= ${monthStart})::int AS booked_month,
       count(*) FILTER (WHERE ${open})::int AS tab_open,
       count(*) FILTER (WHERE ${open} AND l.follow_up_at <= now())::int AS tab_due,
       count(*)::int AS tab_all,
       ${STATUSES.map((st) => `count(*) FILTER (WHERE l.status = '${st}')::int AS tab_${st}`).join(',\n       ')}
     FROM leads l ${whereSql}`,
    params
  );
  res.json({ ...row, not_called_minutes: Number(s.not_called_minutes) || 15 });
});

router.get('/pipeline', requireMenu('pipeline', 'dashboard'), async (req, res) => {
  const params = [];
  const { where } = baseFilters(req, req.query, params);
  const whereSql = where.length ? `WHERE ${where.join(' AND ')}` : '';
  const rows = await q(
    `SELECT l.stage, count(*)::int AS count, coalesce(sum(l.value), 0)::float8 AS value
     FROM leads l ${whereSql} GROUP BY l.stage`,
    params
  );
  const out = Object.fromEntries(STAGES.map((st) => [st, { count: 0, value: 0 }]));
  for (const r of rows) out[r.stage] = { count: r.count, value: r.value };
  res.json(out);
});

router.get('/export', requireMenu('leads'), async (req, res) => {
  const params = [];
  const { where } = baseFilters(req, req.query, params);
  tabFilter(req.query.tab || 'all', where);
  const whereSql = where.length ? `WHERE ${where.join(' AND ')}` : '';
  const rows = await q(
    `SELECT ${LEAD_COLUMNS} FROM leads l LEFT JOIN users u ON u.id = l.assigned_to ${whereSql} ORDER BY l.created_at DESC`,
    params
  );
  const cols = ['id', 'name', 'phone', 'email', 'city', 'treatment', 'source', 'campaign', 'status', 'stage', 'value', 'assigned_name', 'follow_up_at', 'last_contacted_at', 'created_at', 'notes'];
  const esc = (v) => {
    if (v === null || v === undefined) return '';
    const s = v instanceof Date ? v.toISOString() : String(v);
    // prefix formula-like cells so spreadsheets don't execute them
    const safe = /^[=+\-@]/.test(s) ? `'${s}` : s;
    return /[",\n\r]/.test(safe) ? `"${safe.replace(/"/g, '""')}"` : safe;
  };
  const csv = [cols.join(','), ...rows.map((r) => cols.map((c) => esc(r[c])).join(','))].join('\r\n');
  res.setHeader('Content-Type', 'text/csv; charset=utf-8');
  res.setHeader('Content-Disposition', `attachment; filename="leads-${istDateStr()}.csv"`);
  res.send('﻿' + csv);
});

router.post('/', async (req, res) => {
  const data = { ...req.body };
  if (req.user.role === 'executive') data.assigned_to = req.user.id;
  const result = await createLead(data, req.user, { skipDuplicates: !req.body?.force });
  if (result.duplicate) {
    return res.status(409).json({ error: `A lead with this phone already exists (${result.duplicate.name || '#' + result.duplicate.id})`, duplicate: result.duplicate });
  }
  res.status(201).json(result.lead);
});

const HEADER_MAP = {
  name: ['name', 'full_name', 'full name', 'customer name', 'lead name'],
  phone: ['phone', 'phone_number', 'phone number', 'mobile', 'mobile number', 'contact', 'whatsapp'],
  email: ['email', 'email address', 'e-mail'],
  city: ['city', 'location', 'area'],
  treatment: ['treatment', 'service', 'concern', 'interest'],
  campaign: ['campaign', 'campaign_name', 'campaign name'],
  source: ['source', 'lead source'],
  value: ['value', 'amount', 'deal value'],
  notes: ['notes', 'note', 'remarks', 'comments'],
};

router.post('/import', requireRole('admin', 'manager'), async (req, res) => {
  const rows = Array.isArray(req.body?.rows) ? req.body.rows : [];
  if (!rows.length) throw httpError(400, 'No rows found in the file');
  if (rows.length > 5000) throw httpError(400, 'Please import at most 5000 rows at a time');
  let added = 0;
  let duplicates = 0;
  let skipped = 0;
  for (const raw of rows) {
    const norm = {};
    for (const [k, v] of Object.entries(raw || {})) norm[String(k).trim().toLowerCase()] = v;
    const data = { source: 'csv' };
    for (const [field, keys] of Object.entries(HEADER_MAP)) {
      const key = keys.find((k) => norm[k] !== undefined && norm[k] !== '');
      if (key) data[field] = norm[key];
    }
    if (!data.name && !data.phone) {
      skipped++;
      continue;
    }
    const r = await createLead(data, req.user);
    if (r.lead) added++;
    else duplicates++;
  }
  res.json({ added, duplicates, skipped });
});

router.post('/assign', requireRole('admin', 'manager'), async (req, res) => {
  const ids = (req.body?.ids || []).map(Number).filter(Boolean);
  if (!ids.length) throw httpError(400, 'Select at least one lead');
  if (!req.body?.user_id) throw httpError(400, 'Choose who to assign to');
  const count = await assignLeads(ids, Number(req.body.user_id), req.user);
  res.json({ assigned: count });
});

router.post('/auto-split', requireRole('admin', 'manager'), async (req, res) => {
  const rows = await q(`SELECT id FROM leads WHERE assigned_to IS NULL AND status NOT IN ${CLOSED_SQL} ORDER BY created_at`);
  const count = await autoSplit(
    rows.map((r) => r.id),
    req.user
  );
  if (rows.length && !count) throw httpError(400, 'Add at least one active executive in Team first');
  res.json({ assigned: count });
});

router.get('/:id', async (req, res) => {
  const lead = await one(
    `SELECT ${LEAD_COLUMNS}, l.raw FROM leads l LEFT JOIN users u ON u.id = l.assigned_to WHERE l.id = $1`,
    [Number(req.params.id)]
  );
  if (!lead) throw httpError(404, 'Lead not found');
  if (!canTouch(req.user, lead)) throw httpError(403, 'This lead is not assigned to you');
  const calls = await q(
    `SELECT c.*, u.name AS user_name FROM calls c LEFT JOIN users u ON u.id = c.user_id
     WHERE c.lead_id = $1 ORDER BY c.called_at DESC`,
    [lead.id]
  );
  const activities = await q(
    `SELECT a.*, u.name AS user_name FROM activities a LEFT JOIN users u ON u.id = a.user_id
     WHERE a.lead_id = $1 ORDER BY a.created_at DESC LIMIT 100`,
    [lead.id]
  );
  res.json({ lead, calls, activities });
});

router.patch('/:id', async (req, res) => {
  const lead = await updateLead(Number(req.params.id), req.body || {}, req.user);
  res.json(lead);
});

router.delete('/:id', requireRole('admin'), async (req, res) => {
  await q('DELETE FROM leads WHERE id = $1', [Number(req.params.id)]);
  res.json({ ok: true });
});

/* ---------------------------------- calls --------------------------------- */

async function loadOwnLead(req) {
  const lead = await one('SELECT * FROM leads WHERE id = $1', [Number(req.params.id)]);
  if (!lead) throw httpError(404, 'Lead not found');
  if (!canTouch(req.user, lead)) throw httpError(403, 'This lead is not assigned to you');
  return lead;
}

// "Call" button pressed - recorded as a tap until the executive logs the result.
router.post('/:id/calls/tap', async (req, res) => {
  const lead = await loadOwnLead(req);
  const call = await one(`INSERT INTO calls (lead_id, user_id, outcome) VALUES ($1, $2, 'tap') RETURNING *`, [lead.id, req.user.id]);
  res.status(201).json(call);
});

router.post('/:id/calls', async (req, res) => {
  const lead = await loadOwnLead(req);
  const b = req.body || {};
  const outcome = b.outcome;
  if (!['connected', 'not_connected', 'missed'].includes(outcome)) throw httpError(400, 'Choose the call result');
  const direction = outcome === 'missed' ? 'incoming' : b.direction === 'incoming' ? 'incoming' : 'outgoing';
  const duration = outcome === 'connected' ? Math.max(0, Math.round(Number(b.duration_min || 0) * 60 + Number(b.duration_sec || 0))) : 0;
  const notes = b.notes ? String(b.notes).trim() : null;
  const reason = outcome === 'not_connected' && NOT_CONNECTED_REASONS[b.reason] ? b.reason : null;

  let call = null;
  if (b.call_id) {
    call = await one(
      `UPDATE calls SET outcome = $1, direction = $2, duration_sec = $3, notes = $4, reason = $8
       WHERE id = $5 AND lead_id = $6 AND user_id = $7 AND outcome = 'tap' RETURNING *`,
      [outcome, direction, duration, notes, Number(b.call_id), lead.id, req.user.id, reason]
    );
  }
  // The phone app may already have synced this call: keep its exact result and time, add the notes.
  let synced = false;
  if (!call && outcome !== 'missed') {
    call = await one(
      `UPDATE calls SET notes = coalesce($1, notes), reason = CASE WHEN outcome = 'not_connected' THEN coalesce($5, reason) ELSE reason END
       WHERE id = (SELECT id FROM calls WHERE lead_id = $2 AND user_id = $3 AND source = 'phone' AND outcome <> 'missed'
                     AND (id = $4 OR (notes IS NULL AND reason IS NULL AND called_at > now() - interval '30 minutes'))
                   ORDER BY (id = $4) DESC, called_at DESC LIMIT 1)
       RETURNING *`,
      [notes, lead.id, req.user.id, Number(b.call_id) || 0, reason]
    );
    synced = Boolean(call);
  }
  if (!call) {
    call = await one(
      `INSERT INTO calls (lead_id, user_id, outcome, direction, duration_sec, notes, reason) VALUES ($1, $2, $3, $4, $5, $6, $7) RETURNING *`,
      [lead.id, req.user.id, outcome, direction, duration, notes, reason]
    );
  }

  if (outcome !== 'missed') {
    await q(
      `UPDATE leads SET first_called_at = coalesce(first_called_at, now()), last_contacted_at = now(), updated_at = now() WHERE id = $1`,
      [lead.id]
    );
    if (direction === 'outgoing') {
      await q(`UPDATE calls SET returned = TRUE WHERE lead_id = $1 AND outcome = 'missed' AND NOT returned`, [lead.id]);
    }
  }
  const mins = Math.floor(call.duration_sec / 60);
  const why = call.reason ? ` (${NOT_CONNECTED_REASONS[call.reason]})` : '';
  const label = synced
    ? `Call notes added${why}`
    : { connected: `Call connected (${mins}m ${call.duration_sec % 60}s)`, not_connected: `Call not connected${why}`, missed: 'Missed incoming call' }[outcome];
  if (!synced || notes || why) await logActivity(lead.id, req.user.id, 'call', notes ? `${label}: ${notes}` : label);

  const patch = {};
  if (b.status) patch.status = b.status;
  if (b.follow_up_at !== undefined) patch.follow_up_at = b.follow_up_at;
  if (b.value !== undefined && b.value !== '') patch.value = b.value;
  if (!patch.status && lead.status === 'new' && call.outcome !== 'missed') patch.status = call.outcome === 'connected' ? 'contacted' : 'not_reachable';
  const updated = Object.keys(patch).length ? await updateLead(lead.id, patch, req.user) : lead;
  res.status(201).json({ call, lead: updated });
});

export default router;
