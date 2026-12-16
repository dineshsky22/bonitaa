// Phone call monitoring, used by the Bonitaa CRM Android app and the Call monitoring page.
// The app reads the phone's call log and sends only calls to the numbers on this user's watchlist (their
// leads and the leads they tapped "Call" on), so personal calls never leave the phone. For connected
// calls it then uploads the phone recorder's recording, which the call AI turns into a report.
import fs from 'node:fs';
import path from 'node:path';
import express, { Router } from 'express';
import { q, one, httpError } from '../db.js';
import { requireRole } from '../auth.js';
import { background } from '../background.js';
import { getSettings, saveSettings, SECRET_KEYS } from '../settings.js';
import { ROOT } from '../env.js';
import { logActivity, updateLead } from '../services/leads.js';
import { REC_DIR, saveRecording, tick, retry, playMime, OUTCOME_LABEL } from '../services/callai.js';

const router = Router();

const WATCH_DAYS = 3; // a tapped lead stays on the watchlist this long
const MIN_REC_SEC = 10; // shorter connected calls are not worth a report
const last10 = (v) => String(v || '').replace(/\D/g, '').slice(-10);
const PHONE_SQL = `right(regexp_replace(coalesce(l.phone, ''), '[^0-9]', '', 'g'), 10)`;

async function watchlist(userId) {
  const rows = await q(
    `SELECT DISTINCT ${PHONE_SQL} AS phone FROM leads l
     WHERE l.phone IS NOT NULL AND (l.assigned_to = $1 OR l.id IN (
       SELECT lead_id FROM calls WHERE user_id = $1 AND called_at > now() - make_interval(days => $2::int)))`,
    [userId, WATCH_DAYS]
  );
  return rows.map((r) => r.phone).filter((p) => p.length === 10);
}

router.get('/watchlist', async (req, res) => {
  res.json({ phones: await watchlist(req.user.id), at: new Date().toISOString() });
});

async function needAudio(userId) {
  return q(
    `SELECT id, phone, called_at AS at, duration_sec AS duration FROM calls
     WHERE user_id = $1 AND source = 'phone' AND rec_status IN ('waiting', 'missing') AND called_at > now() - interval '2 days'
     ORDER BY called_at`,
    [userId]
  );
}

const TYPES = {
  out: (d) => ({ direction: 'outgoing', outcome: d > 0 ? 'connected' : 'not_connected' }),
  in: (d) => (d > 0 ? { direction: 'incoming', outcome: 'connected' } : { direction: 'incoming', outcome: 'missed' }),
  missed: () => ({ direction: 'incoming', outcome: 'missed' }),
  rejected: () => ({ direction: 'incoming', outcome: 'missed' }),
};

/** One call from the phone's call log → a CRM call. Returns true when it was new. */
async function syncOne(user, c, watch) {
  const phone = last10(c.phone);
  const phoneCallId = String(c.id || '').slice(0, 64);
  const at = new Date(c.at);
  const dur = Math.max(0, Math.round(Number(c.duration) || 0));
  if (!phoneCallId || phone.length !== 10 || !watch.has(phone) || isNaN(at) || !TYPES[c.type]) return false;
  if (await one('SELECT id FROM calls WHERE user_id = $1 AND phone_call_id = $2', [user.id, phoneCallId])) return false;

  const lead = await one(
    `SELECT l.* FROM leads l WHERE ${PHONE_SQL} = $1 ORDER BY (l.assigned_to = $2) DESC NULLS LAST, l.id DESC LIMIT 1`,
    [phone, user.id]
  );
  if (!lead) return false;
  const { direction, outcome } = TYPES[c.type](dur);
  const duration = outcome === 'connected' ? dur : 0;
  const recStatus = outcome === 'connected' && dur >= MIN_REC_SEC ? 'waiting' : null;

  // The same call may already be in the CRM: the "Call" tap that started it, or a result the executive
  // logged by hand. The phone's numbers are exact, so they replace the typed ones; notes are kept.
  let call = null;
  if (direction === 'outgoing') {
    call = await one(
      `UPDATE calls SET source = 'phone', phone_call_id = $1, phone = $2, outcome = $3, direction = 'outgoing', duration_sec = $4,
         called_at = $5, rec_status = $6
       WHERE id = (SELECT id FROM calls WHERE user_id = $7 AND lead_id = $8 AND phone_call_id IS NULL
                     AND (outcome = 'tap' OR (source = 'manual' AND outcome IN ('connected', 'not_connected')))
                     AND called_at BETWEEN $5::timestamptz - interval '6 hours' AND $5::timestamptz + interval '20 minutes'
                   ORDER BY (outcome = 'tap') DESC, called_at DESC LIMIT 1)
       RETURNING *`,
      [phoneCallId, phone, outcome, duration, at, recStatus, user.id, lead.id]
    );
  }
  if (!call) {
    // A missed call counts as returned when an outgoing call to the lead came after it.
    call = await one(
      `INSERT INTO calls (lead_id, user_id, outcome, direction, duration_sec, called_at, source, phone_call_id, phone, rec_status, returned)
       VALUES ($1, $2, $3, $4, $5, $6, 'phone', $7, $8, $9,
         $3 = 'missed' AND EXISTS (SELECT 1 FROM calls WHERE lead_id = $1 AND direction = 'outgoing' AND outcome <> 'tap' AND called_at > $6))
       RETURNING *`,
      [lead.id, user.id, outcome, direction, duration, at, phoneCallId, phone, recStatus]
    );
  }

  if (outcome !== 'missed') {
    await q(
      `UPDATE leads SET first_called_at = LEAST(coalesce(first_called_at, $2), $2), last_contacted_at = GREATEST(coalesce(last_contacted_at, $2), $2),
         updated_at = now() WHERE id = $1`,
      [lead.id, at]
    );
    if (direction === 'outgoing') {
      await q(`UPDATE calls SET returned = TRUE WHERE lead_id = $1 AND outcome = 'missed' AND NOT returned AND called_at < $2`, [lead.id, at]);
    }
  }
  const mins = Math.floor(duration / 60);
  const label =
    outcome === 'missed'
      ? 'Missed call from the customer'
      : `${direction === 'incoming' ? 'Incoming' : 'Outgoing'} call ${outcome === 'connected' ? `connected (${mins}m ${duration % 60}s)` : 'not answered'}`;
  await logActivity(lead.id, user.id, 'call', `${label}, from the phone`);

  // A first real conversation moves a new lead to Contacted.
  if (lead.status === 'new' && outcome === 'connected') {
    try {
      await updateLead(lead.id, { status: 'contacted' }, user);
    } catch {
      // not this user's lead: leave the status to its owner
    }
  }
  return true;
}

router.post('/sync', async (req, res) => {
  const b = req.body || {};
  const calls = (Array.isArray(b.calls) ? b.calls.slice(0, 1000) : []).sort((x, y) => new Date(x?.at) - new Date(y?.at));
  const watch = new Set(await watchlist(req.user.id));
  let added = 0;
  for (const c of calls) if (await syncOne(req.user, c, watch)) added++;
  await q(
    `UPDATE users SET phone_synced_at = now(), phone_permission = coalesce($2, phone_permission), phone_app_version = coalesce($3, phone_app_version)
     WHERE id = $1`,
    [req.user.id, typeof b.permission === 'boolean' ? b.permission : null, b.app_version ? String(b.app_version).slice(0, 20) : null]
  );
  res.json({ ok: true, added, ignored: calls.length - added, need_audio: await needAudio(req.user.id) });
});

// The app looked and found no recording for these calls.
router.post('/recording-missing', async (req, res) => {
  const ids = (Array.isArray(req.body?.ids) ? req.body.ids : []).map(Number).filter(Number.isInteger);
  if (ids.length) {
    await q(`UPDATE calls SET rec_status = 'missing' WHERE user_id = $1 AND id = ANY($2::int[]) AND rec_status = 'waiting'`, [req.user.id, ids]);
  }
  if (typeof req.body?.recorder_found === 'boolean') {
    await q('UPDATE users SET phone_recorder = $2 WHERE id = $1', [req.user.id, req.body.recorder_found]);
  }
  res.json({ ok: true });
});

/* ------------------------------- recordings ------------------------------- */

async function loadCall(req, id) {
  const call = await one(
    `SELECT c.*, coalesce(l.name, c.demo_name) AS lead_name, coalesce(l.phone, c.phone) AS lead_phone, l.assigned_to AS lead_owner, u.name AS user_name
     FROM calls c LEFT JOIN leads l ON l.id = c.lead_id LEFT JOIN users u ON u.id = c.user_id WHERE c.id = $1`,
    [Number(id)]
  );
  if (!call) throw httpError(404, 'Call not found');
  if (req.user.role === 'executive' && call.user_id !== req.user.id && call.lead_owner !== req.user.id) {
    throw httpError(403, 'This call is not yours');
  }
  return call;
}

const rawAudio = express.raw({ type: () => true, limit: '40mb' });

async function upload(req, res, callId) {
  const call = await loadCall(req, callId);
  if (req.user.role === 'executive' && call.user_id !== req.user.id) throw httpError(403, 'This call is not yours');
  if (call.outcome !== 'connected') throw httpError(400, 'Only connected calls have a recording');
  await saveRecording(call, req.body, req.headers['content-type'], req.query.name, req.user.id);
  background('call ai', tick());
  res.json({ ok: true });
}

// From the app: POST /api/phone/recording?call=<id>&name=<file name>, body = the audio file.
router.post('/recording', rawAudio, (req, res) => upload(req, res, req.query.call));
// From the web (manual upload when there is no app).
router.post('/calls/:id/recording', rawAudio, (req, res) => upload(req, res, req.params.id));

router.get('/calls/:id/report', async (req, res) => {
  const call = await loadCall(req, req.params.id);
  const rec = await one(
    `SELECT status, error, language, transcript, report, stt_model, report_model, uploaded_at, done_at, bytes,
            (file IS NOT NULL AND audio_deleted_at IS NULL) AS has_audio
     FROM call_recordings WHERE call_id = $1`,
    [call.id]
  );
  res.json({ call, recording: rec, outcome_label: rec?.report ? OUTCOME_LABEL[rec.report.outcome] : null });
});

router.get('/calls/:id/audio', async (req, res) => {
  const call = await loadCall(req, req.params.id);
  const rec = await one('SELECT file, audio_deleted_at FROM call_recordings WHERE call_id = $1', [call.id]);
  const file = rec?.file && !rec.audio_deleted_at ? path.join(REC_DIR, rec.file) : null;
  if (!file || !fs.existsSync(file)) throw httpError(404, 'No recording for this call');
  res.type(playMime(rec.file));
  res.sendFile(file);
});

router.post('/calls/:id/retry', requireRole('admin', 'manager'), async (req, res) => {
  const call = await loadCall(req, req.params.id);
  const n = await retry(call.id);
  background('call ai', tick());
  res.json({ ok: true, queued: n });
});

/* ------------------------------- Android app ------------------------------- */

export const APK_FILE = process.env.APP_APK || path.join(ROOT, 'apk', 'bonitaa-crm.apk');

router.get('/app', async (req, res) => {
  const available = fs.existsSync(APK_FILE);
  let version = null;
  try {
    version = fs.readFileSync(path.join(path.dirname(APK_FILE), 'version.txt'), 'utf8').trim();
  } catch {
    version = null;
  }
  res.json({ available, version });
});

/* ------------------------------ admin settings ------------------------------ */

const AI_KEYS = ['gemini_api_key', 'anthropic_api_key', 'gemini_model', 'call_ai_enabled', 'call_audio_keep_days'];
const mask = (v) => (v ? `••••${String(v).slice(-4)}` : '');

router.get('/settings', requireRole('admin'), async (req, res) => {
  const s = await getSettings();
  const out = {};
  for (const k of AI_KEYS) out[k] = SECRET_KEYS.includes(k) ? mask(s[k]) : s[k] ?? '';
  const counts = await q('SELECT status, count(*)::int AS n FROM call_recordings GROUP BY status');
  const usage = await one(
    `SELECT count(*)::int AS reports, coalesce(sum(input_tokens), 0)::int AS input_tokens, coalesce(sum(output_tokens), 0)::int AS output_tokens
     FROM call_recordings WHERE status = 'done' AND done_at > now() - interval '30 days'`
  );
  const phones = await q(
    `SELECT id, name, role, phone_synced_at, phone_permission, phone_recorder, phone_app_version FROM users WHERE active ORDER BY name`
  );
  res.json({ settings: out, queue: Object.fromEntries(counts.map((c) => [c.status, c.n])), usage, phones });
});

router.put('/settings', requireRole('admin'), async (req, res) => {
  const values = {};
  for (const k of AI_KEYS) {
    if (req.body?.[k] === undefined) continue;
    const v = String(req.body[k]).trim();
    if (SECRET_KEYS.includes(k) && v.startsWith('••••')) continue; // unchanged secret
    if (k === 'call_audio_keep_days' && v && !(Number(v) >= 1)) throw httpError(400, 'Keep audio for at least 1 day');
    if (k === 'call_ai_enabled') values[k] = v === 'false' ? 'false' : 'true';
    else values[k] = v;
  }
  await saveSettings(values);
  background('call ai', tick());
  res.json({ ok: true });
});

router.post('/retry-failed', requireRole('admin'), async (req, res) => {
  const n = await retry();
  background('call ai', tick());
  res.json({ ok: true, queued: n });
});

export default router;
