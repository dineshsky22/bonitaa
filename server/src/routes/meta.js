import { Router } from 'express';
import { q, httpError } from '../db.js';
import { requireRole } from '../auth.js';
import { background } from '../background.js';
import { getSettings, saveSettings, SECRET_KEYS } from '../settings.js';
import { handleWebhook, verifySignature, sendCapiEvent, listForms, syncForms, subscribePage } from '../services/meta.js';

/* ---------------- public webhook (Meta calls this, no login) ---------------- */
export const webhook = Router();

webhook.get('/', async (req, res) => {
  const s = await getSettings();
  if (req.query['hub.mode'] === 'subscribe' && req.query['hub.verify_token'] === s.meta_verify_token) {
    return res.status(200).send(String(req.query['hub.challenge'] || ''));
  }
  res.sendStatus(403);
});

webhook.post('/', async (req, res) => {
  const s = await getSettings();
  if (!verifySignature(req.rawBody, req.headers['x-hub-signature-256'], s.meta_app_secret)) {
    return res.sendStatus(401);
  }
  res.sendStatus(200); // reply fast, then process
  background('meta webhook', handleWebhook(req.body));
});

/* ------------------------- admin settings & tools ------------------------- */
const router = Router();

const EDITABLE = [
  'meta_pixel_id',
  'meta_access_token',
  'meta_test_event_code',
  'meta_capi_enabled',
  'meta_page_id',
  'meta_page_token',
  'meta_app_secret',
  'meta_verify_token',
  'meta_form_ids',
  'meta_graph_version',
  'auto_assign',
  'not_called_minutes',
  'stale_days',
];

const mask = (v) => (v ? `••••${String(v).slice(-4)}` : '');

router.get('/settings', requireRole('admin', 'manager'), async (req, res) => {
  const s = await getSettings();
  const out = {};
  for (const k of EDITABLE) out[k] = SECRET_KEYS.includes(k) ? mask(s[k]) : s[k] ?? '';
  for (const k of SECRET_KEYS) out[`${k}_set`] = Boolean(s[k]);
  res.json(out);
});

router.put('/settings', requireRole('admin'), async (req, res) => {
  const values = {};
  for (const k of EDITABLE) {
    if (req.body?.[k] === undefined) continue;
    let v = String(req.body[k]).trim();
    // leaving a masked secret unchanged keeps the saved value
    if (SECRET_KEYS.includes(k) && v.startsWith('••••')) continue;
    if (k === 'meta_graph_version' && v && !/^v\d+\.\d+$/.test(v)) throw httpError(400, 'Graph version looks like v23.0');
    if (['meta_pixel_id', 'meta_page_id'].includes(k) && v && !/^\d+$/.test(v)) throw httpError(400, 'IDs must be numbers only');
    values[k] = v;
  }
  await saveSettings(values);
  res.json({ ok: true });
});

router.get('/status', async (req, res) => {
  const s = await getSettings();
  const last = await q(`SELECT kind, ok, created_at FROM meta_events ORDER BY id DESC LIMIT 1`);
  res.json({
    pixel: Boolean(s.meta_pixel_id && s.meta_access_token),
    capi_enabled: s.meta_capi_enabled === 'true',
    lead_ads: Boolean(s.meta_page_id && (s.meta_page_token || s.meta_access_token)),
    forms: (s.meta_form_ids || '').split(',').map((x) => x.trim()).filter(Boolean),
    last_event: last[0] || null,
  });
});

router.get('/events', requireRole('admin', 'manager'), async (req, res) => {
  res.json(
    await q(
      `SELECT e.*, l.name AS lead_name FROM meta_events e LEFT JOIN leads l ON l.id = e.lead_id ORDER BY e.id DESC LIMIT 100`
    )
  );
});

router.post('/test-event', requireRole('admin'), async (req, res) => {
  const fake = { id: 0, name: 'Test Lead', phone: '9999999999', email: 'test@example.com', city: 'Chennai' };
  const r = await sendCapiEvent(fake, 'Lead', {}, { force: true });
  if (r.skipped) throw httpError(400, r.skipped);
  if (!r.ok) throw httpError(400, `Meta said: ${r.error}`);
  res.json(r);
});

router.get('/forms', requireRole('admin', 'manager'), async (req, res) => {
  try {
    res.json(await listForms());
  } catch (e) {
    throw httpError(400, e.message);
  }
});

router.post('/sync', requireRole('admin', 'manager'), async (req, res) => {
  const s = await getSettings();
  const ids = (req.body?.form_ids?.length ? req.body.form_ids : (s.meta_form_ids || '').split(','))
    .map((x) => String(x).trim())
    .filter((x) => /^\d+$/.test(x));
  if (!ids.length) throw httpError(400, 'Add at least one Lead form ID in Meta settings');
  try {
    res.json(await syncForms(ids));
  } catch (e) {
    throw httpError(400, e.message);
  }
});

router.post('/subscribe', requireRole('admin'), async (req, res) => {
  try {
    res.json(await subscribePage());
  } catch (e) {
    throw httpError(400, e.message);
  }
});

export default router;
