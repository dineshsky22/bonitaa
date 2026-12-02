import { q, one, httpError } from '../db.js';
import {
  STATUSES,
  STAGES,
  CLOSED_STATUSES,
  CLOSED_SQL,
  STATUS_LABEL,
  STAGE_LABEL,
  STATUS_META_EVENT,
  STAGE_META_EVENT,
} from '../constants.js';
import { getSettings } from '../settings.js';
import { queueCapiEvent } from './meta.js';

export const LEAD_COLUMNS = `
  l.id, l.name, l.phone, l.email, l.city, l.treatment, l.source, l.campaign, l.adset, l.ad_name, l.form_name,
  l.meta_lead_id, l.status, l.stage, l.value::float8 AS value, l.assigned_to, l.assigned_at, l.first_called_at,
  l.last_contacted_at, l.follow_up_at, l.booked_at, l.notes, l.created_at, l.updated_at,
  u.name AS assigned_name`;

const clean = (v) => {
  if (v === undefined) return undefined;
  if (v === null) return null;
  const s = String(v).trim();
  return s === '' ? null : s;
};

export const phoneKey = (p) => (p ? String(p).replace(/\D/g, '').slice(-10) : '');

export async function logActivity(leadId, userId, type, message) {
  await q('INSERT INTO activities (lead_id, user_id, type, message) VALUES ($1, $2, $3, $4)', [
    leadId,
    userId || null,
    type,
    message,
  ]);
}

export async function findByPhone(phone) {
  const key = phoneKey(phone);
  if (key.length < 10) return null;
  return one(
    `SELECT id, name, status FROM leads WHERE right(regexp_replace(coalesce(phone, ''), '\\D', '', 'g'), 10) = $1 LIMIT 1`,
    [key]
  );
}

export async function createLead(data, actor, { skipDuplicates = true } = {}) {
  const name = clean(data.name) || '';
  const phone = clean(data.phone);
  if (!name && !phone) throw httpError(400, 'Name or phone is required');
  if (skipDuplicates && phone) {
    const dup = await findByPhone(phone);
    if (dup) return { duplicate: dup };
  }
  const lead = await one(
    `INSERT INTO leads (name, phone, email, city, treatment, source, campaign, adset, ad_name, form_name,
                        meta_lead_id, fbp, fbc, value, notes, raw, created_at)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16, coalesce($17, now()))
     ON CONFLICT (meta_lead_id) DO NOTHING
     RETURNING *`,
    [
      name,
      phone,
      clean(data.email),
      clean(data.city),
      clean(data.treatment),
      clean(data.source) || 'manual',
      clean(data.campaign),
      clean(data.adset),
      clean(data.ad_name),
      clean(data.form_name),
      clean(data.meta_lead_id),
      clean(data.fbp),
      clean(data.fbc),
      Number(data.value) || 0,
      clean(data.notes),
      data.raw ? JSON.stringify(data.raw) : null,
      data.created_at ? new Date(data.created_at) : null,
    ]
  );
  if (!lead) return { duplicate: { meta_lead_id: data.meta_lead_id } };
  await logActivity(lead.id, actor?.id, 'created', `Lead added (${lead.source})`);

  if (data.assigned_to) {
    await assignLeads([lead.id], Number(data.assigned_to), actor);
  } else {
    const s = await getSettings();
    if (s.auto_assign === 'true') await autoSplit([lead.id], actor);
  }
  return { lead };
}

/** Pick the active executive with the fewest open leads. */
async function pickExecutive() {
  const row = await one(
    `SELECT u.id FROM users u
     WHERE u.role = 'executive' AND u.active
     ORDER BY (SELECT count(*) FROM leads l WHERE l.assigned_to = u.id AND l.status NOT IN ${CLOSED_SQL}), random()
     LIMIT 1`
  );
  return row?.id || null;
}

export async function assignLeads(ids, userId, actor) {
  const user = await one('SELECT id, name, active FROM users WHERE id = $1', [userId]);
  if (!user || !user.active) throw httpError(400, 'Choose an active team member');
  const rows = await q(
    `UPDATE leads SET assigned_to = $1, assigned_at = now(), updated_at = now()
     WHERE id = ANY($2::int[]) AND (assigned_to IS DISTINCT FROM $1)
     RETURNING id`,
    [userId, ids]
  );
  for (const r of rows) await logActivity(r.id, actor?.id, 'assigned', `Assigned to ${user.name}`);
  return rows.length;
}

export async function autoSplit(ids, actor) {
  let count = 0;
  for (const id of ids) {
    const execId = await pickExecutive();
    if (!execId) break;
    count += await assignLeads([id], execId, actor);
  }
  return count;
}

const stageIdx = (s) => STAGES.indexOf(s);
const OPEN_STAGES = ['new_lead', 'contacted', 'qualified', 'proposal', 'negotiation'];

/** When a caller changes status, move the pipeline stage along with it. */
function stageForStatus(status, stage) {
  if (status === 'booked') return 'won';
  if (status === 'not_interested' || status === 'invalid') return 'lost';
  if (!OPEN_STAGES.includes(stage)) return status === 'interested' ? 'qualified' : 'contacted';
  if (status === 'interested' && stageIdx(stage) < stageIdx('qualified')) return 'qualified';
  if (['contacted', 'callback', 'not_reachable'].includes(status) && stage === 'new_lead') return 'contacted';
  return stage;
}

/** When the pipeline stage changes, keep the calling status consistent. */
function statusForStage(stage, status) {
  if (stage === 'won') return 'booked';
  if (stage === 'lost') return status === 'invalid' || status === 'not_interested' ? status : 'not_interested';
  if (CLOSED_STATUSES.includes(status)) return stage === 'contacted' ? 'contacted' : 'interested';
  if (['qualified', 'proposal', 'negotiation'].includes(stage) && ['new', 'contacted', 'callback', 'not_reachable'].includes(status))
    return 'interested';
  if (stage === 'contacted' && status === 'new') return 'contacted';
  return status;
}

export function canTouch(user, lead) {
  return user.role !== 'executive' || lead.assigned_to === user.id;
}

export async function updateLead(id, patch, actor) {
  const lead = await one('SELECT * FROM leads WHERE id = $1', [id]);
  if (!lead) throw httpError(404, 'Lead not found');
  if (!canTouch(actor, lead)) throw httpError(403, 'This lead is not assigned to you');

  if (patch.status !== undefined && !STATUSES.includes(patch.status)) throw httpError(400, 'Unknown status');
  if (patch.stage !== undefined && !STAGES.includes(patch.stage)) throw httpError(400, 'Unknown stage');

  let status = patch.status ?? lead.status;
  let stage = patch.stage ?? lead.stage;
  if (patch.status !== undefined && patch.status !== lead.status && patch.stage === undefined) stage = stageForStatus(status, lead.stage);
  if (patch.stage !== undefined && patch.stage !== lead.stage && patch.status === undefined) status = statusForStage(stage, lead.status);

  const sets = [];
  const params = [];
  const acts = [];
  const set = (col, val) => {
    params.push(val);
    sets.push(`${col} = $${params.length}`);
  };

  for (const f of ['name', 'phone', 'email', 'city', 'treatment', 'campaign', 'notes']) {
    if (patch[f] === undefined) continue;
    const v = f === 'name' ? clean(patch[f]) || '' : clean(patch[f]);
    if (v !== lead[f]) {
      set(f, v);
      if (f === 'notes') acts.push(['note', 'Notes updated']);
    }
  }
  if (patch.value !== undefined && Number(patch.value) !== Number(lead.value)) {
    set('value', Number(patch.value) || 0);
    acts.push(['value', `Value set to ₹${Number(patch.value) || 0}`]);
  }
  if (patch.follow_up_at !== undefined) {
    const d = patch.follow_up_at ? new Date(patch.follow_up_at) : null;
    if (d && isNaN(d)) throw httpError(400, 'Invalid follow-up date');
    set('follow_up_at', d);
    acts.push(['follow_up', d ? `Follow-up set for ${d.toISOString()}` : 'Follow-up cleared']);
  }
  if (status !== lead.status) {
    set('status', status);
    if (status === 'booked') set('booked_at', new Date());
    acts.push(['status', `Status: ${STATUS_LABEL[lead.status]} → ${STATUS_LABEL[status]}`]);
  }
  if (stage !== lead.stage) {
    set('stage', stage);
    acts.push(['stage', `Stage: ${STAGE_LABEL[lead.stage]} → ${STAGE_LABEL[stage]}`]);
  }
  if (patch.assigned_to !== undefined && actor.role !== 'executive') {
    const to = patch.assigned_to ? Number(patch.assigned_to) : null;
    if (to !== lead.assigned_to) {
      if (to) {
        await assignLeads([id], to, actor);
      } else {
        set('assigned_to', null);
        set('assigned_at', null);
        acts.push(['assigned', 'Unassigned']);
      }
    }
  }

  if (sets.length) {
    sets.push('updated_at = now()');
    params.push(id);
    await q(`UPDATE leads SET ${sets.join(', ')} WHERE id = $${params.length}`, params);
    for (const [type, msg] of acts) await logActivity(id, actor.id, type, msg);
  }
  const updated = await one('SELECT * FROM leads WHERE id = $1', [id]);

  if (status !== lead.status && STATUS_META_EVENT[status]) {
    queueCapiEvent(updated, STATUS_META_EVENT[status], status === 'booked' ? { value: Number(updated.value) || 0, currency: 'INR' } : {});
  }
  if (stage !== lead.stage && STAGE_META_EVENT[stage]) {
    queueCapiEvent(updated, STAGE_META_EVENT[stage], { value: Number(updated.value) || 0, currency: 'INR' });
  }
  return updated;
}
