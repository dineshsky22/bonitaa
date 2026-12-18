import crypto from 'node:crypto';
import { q } from '../db.js';
import { getSettings } from '../settings.js';
import { createLead } from './leads.js';
import { background } from '../background.js';

const sha256 = (v) => crypto.createHash('sha256').update(v).digest('hex');

export function normalizePhone(p) {
  let d = String(p || '').replace(/\D/g, '');
  if (d.length === 11 && d.startsWith('0')) d = d.slice(1);
  if (d.length === 10) d = '91' + d; // Indian numbers without country code
  return d;
}

async function logMeta(leadId, kind, eventName, ok, detail) {
  try {
    await q('INSERT INTO meta_events (lead_id, kind, event_name, ok, detail) VALUES ($1, $2, $3, $4, $5)', [
      leadId || null,
      kind,
      eventName || null,
      ok,
      typeof detail === 'string' ? detail.slice(0, 2000) : JSON.stringify(detail).slice(0, 2000),
    ]);
  } catch (e) {
    console.error('[meta] could not write log', e.message);
  }
}

function graphUrl(s, pathPart) {
  return `https://graph.facebook.com/${s.meta_graph_version || 'v23.0'}/${pathPart}`;
}

async function graphGet(s, pathPart, params, token) {
  const url = new URL(graphUrl(s, pathPart));
  for (const [k, v] of Object.entries(params || {})) url.searchParams.set(k, v);
  url.searchParams.set('access_token', token);
  const res = await fetch(url);
  const body = await res.json().catch(() => ({}));
  if (!res.ok || body.error) throw new Error(body.error?.message || `Meta API error ${res.status}`);
  return body;
}

// Lead forms, leads and page subscriptions need a Page access token. A System User or user
// token is exchanged for the Page's own token; a Page token returns itself.
const pageTokenCache = new Map();

async function pageToken(s) {
  const token = s.meta_page_token || s.meta_access_token;
  if (!token || !s.meta_page_id) return token;
  const key = `${s.meta_page_id}:${token}`;
  if (pageTokenCache.has(key)) return pageTokenCache.get(key);
  try {
    const res = await graphGet(s, s.meta_page_id, { fields: 'access_token' }, token);
    const resolved = res.access_token || token;
    pageTokenCache.set(key, resolved);
    return resolved;
  } catch {
    return token; // the real call will report the error
  }
}

/* ----------------------------- Conversions API ----------------------------- */

export function buildCapiEvent(lead, eventName, customData = {}) {
  const user_data = {};
  if (lead.phone) user_data.ph = [sha256(normalizePhone(lead.phone))];
  if (lead.email) user_data.em = [sha256(String(lead.email).trim().toLowerCase())];
  const parts = String(lead.name || '').trim().toLowerCase().split(/\s+/).filter(Boolean);
  if (parts[0]) user_data.fn = [sha256(parts[0])];
  if (parts.length > 1) user_data.ln = [sha256(parts[parts.length - 1])];
  if (lead.city) user_data.ct = [sha256(String(lead.city).toLowerCase().replace(/[^a-z]/g, ''))];
  user_data.country = [sha256('in')];
  if (lead.fbp) user_data.fbp = lead.fbp;
  if (lead.fbc) user_data.fbc = lead.fbc;
  if (lead.meta_lead_id) user_data.lead_id = '__LEAD_ID__';

  return {
    event_name: eventName,
    event_time: Math.floor(Date.now() / 1000),
    event_id: `crm-${lead.id}-${eventName}`,
    action_source: 'system_generated',
    user_data,
    custom_data: { event_source: 'crm', lead_event_source: 'Bonitaa CRM', ...customData },
  };
}

export async function sendCapiEvent(lead, eventName, customData = {}, { force = false } = {}) {
  const s = await getSettings();
  if (!s.meta_pixel_id || !s.meta_access_token) return { skipped: 'Pixel ID or access token not set' };
  if (!force && s.meta_capi_enabled !== 'true') return { skipped: 'Conversions API is turned off' };

  const payload = { data: [buildCapiEvent(lead, eventName, customData)] };
  if (s.meta_test_event_code) payload.test_event_code = s.meta_test_event_code;
  payload.access_token = s.meta_access_token;
  // Meta lead IDs are larger than JS numbers can hold, so splice the digits in as a raw JSON number.
  let body = JSON.stringify(payload);
  if (lead.meta_lead_id && /^\d+$/.test(lead.meta_lead_id)) body = body.replace('"__LEAD_ID__"', lead.meta_lead_id);
  else body = body.replace(/,?"lead_id":"__LEAD_ID__"/, '');

  try {
    const res = await fetch(graphUrl(s, `${s.meta_pixel_id}/events`), {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body,
    });
    const json = await res.json().catch(() => ({}));
    const ok = res.ok && !json.error;
    await logMeta(lead.id, 'capi', eventName, ok, ok ? json : json.error || json);
    return ok ? { ok: true, response: json } : { ok: false, error: json.error?.message || `HTTP ${res.status}` };
  } catch (e) {
    await logMeta(lead.id, 'capi', eventName, false, e.message);
    return { ok: false, error: e.message };
  }
}

/** Fire-and-forget: never block a user action on Meta. */
export function queueCapiEvent(lead, eventName, customData) {
  background('meta capi', sendCapiEvent(lead, eventName, customData));
}

/* -------------------------------- Lead Ads -------------------------------- */

const LEAD_FIELDS = 'id,created_time,field_data,ad_name,adset_name,campaign_name,form_id,platform';

function pick(fields, ...names) {
  for (const n of names) {
    const f = fields.find((x) => x.name.toLowerCase() === n);
    if (f && f.values?.length) return f.values.join(', ');
  }
  return null;
}

export function mapMetaLead(ml, formName) {
  const fields = ml.field_data || [];
  const first = pick(fields, 'first_name');
  const last = pick(fields, 'last_name');
  const name = pick(fields, 'full_name', 'name') || [first, last].filter(Boolean).join(' ');
  const known = new Set(['full_name', 'name', 'first_name', 'last_name', 'phone_number', 'phone', 'email', 'city']);
  const treatmentField = fields.find((f) => /treatment|concern|service|problem|interest/i.test(f.name));
  const extras = fields
    .filter((f) => !known.has(f.name.toLowerCase()) && f !== treatmentField)
    .map((f) => `${f.name.replace(/_/g, ' ')}: ${(f.values || []).join(', ')}`);

  return {
    meta_lead_id: String(ml.id),
    name,
    phone: pick(fields, 'phone_number', 'phone'),
    email: pick(fields, 'email'),
    city: pick(fields, 'city'),
    treatment: treatmentField ? (treatmentField.values || []).join(', ') : null,
    campaign: ml.campaign_name || null,
    adset: ml.adset_name || null,
    ad_name: ml.ad_name || null,
    form_name: formName || ml.form_id || null,
    source: ml.platform === 'ig' ? 'instagram' : 'facebook',
    notes: extras.length ? extras.join('\n') : null,
    created_at: ml.created_time || null,
    raw: ml,
  };
}

export async function ingestLeadgenId(leadgenId) {
  const s = await getSettings();
  const token = await pageToken(s);
  if (!token) throw new Error('Page access token is not set');
  const ml = await graphGet(s, leadgenId, { fields: LEAD_FIELDS }, token);
  const result = await createLead(mapMetaLead(ml), null, { skipDuplicates: false });
  await logMeta(result.lead?.id, 'lead', null, true, result.lead ? `Lead ${leadgenId} saved` : `Lead ${leadgenId} already in CRM`);
  return result;
}

export async function handleWebhook(body) {
  if (body?.object !== 'page') return;
  for (const entry of body.entry || []) {
    for (const change of entry.changes || []) {
      if (change.field !== 'leadgen' || !change.value?.leadgen_id) continue;
      try {
        await ingestLeadgenId(String(change.value.leadgen_id));
      } catch (e) {
        await logMeta(null, 'lead', null, false, `Webhook lead ${change.value.leadgen_id}: ${e.message}`);
      }
    }
  }
}

export function verifySignature(rawBody, header, appSecret) {
  if (!appSecret) return true; // signature check is enabled once the app secret is saved
  if (!header || !rawBody) return false;
  const expected = 'sha256=' + crypto.createHmac('sha256', appSecret).update(rawBody).digest('hex');
  const a = Buffer.from(expected);
  const b = Buffer.from(String(header));
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}

export async function listForms() {
  const s = await getSettings();
  if (!s.meta_page_id) throw new Error('Facebook Page ID is not set');
  const token = await pageToken(s);
  if (!token) throw new Error('Page access token is not set');
  const res = await graphGet(s, `${s.meta_page_id}/leadgen_forms`, { fields: 'id,name,status,leads_count', limit: '100' }, token);
  return res.data || [];
}

export async function syncForms(formIds, { maxPages = 10, quiet = false } = {}) {
  const s = await getSettings();
  const token = await pageToken(s);
  if (!token) throw new Error('Page access token is not set');
  let fetched = 0;
  let added = 0;
  for (const formId of formIds) {
    let formName = formId;
    try {
      formName = (await graphGet(s, formId, { fields: 'name' }, token)).name || formId;
    } catch {
      /* name is optional */
    }
    let next = null;
    let page = 0;
    do {
      const res = next
        ? await fetch(next).then((r) => r.json())
        : await graphGet(s, `${formId}/leads`, { fields: LEAD_FIELDS, limit: '100' }, token);
      if (res.error) throw new Error(res.error.message);
      for (const ml of res.data || []) {
        fetched++;
        const r = await createLead(mapMetaLead(ml, formName), null, { skipDuplicates: false });
        if (r.lead) added++;
      }
      next = res.paging?.next || null;
      page++;
    } while (next && page < maxPages);
  }
  if (!quiet || added) await logMeta(null, 'sync', null, true, `Synced ${formIds.length} form(s): ${fetched} fetched, ${added} new`);
  return { fetched, added };
}

/** The saved form IDs plus every active lead form on the Page, so a newly made form is picked up without changing settings. */
export async function formIdsToSync() {
  const s = await getSettings();
  const ids = new Set((s.meta_form_ids || '').split(',').map((x) => x.trim()).filter((x) => /^\d+$/.test(x)));
  if (s.meta_page_id) {
    try {
      for (const f of await listForms()) if (f.status === 'ACTIVE') ids.add(String(f.id));
    } catch (e) {
      console.error('[meta forms]', e.message);
    }
  }
  return [...ids];
}

/** Checks the lead forms for new leads every few minutes, so leads arrive even if a webhook call is missed. */
export function startMetaAutoSync(minutes = 10) {
  if (process.env.VERCEL) return;
  let running = false;
  const run = async () => {
    if (running) return;
    running = true;
    try {
      const ids = await formIdsToSync();
      if (ids.length) await syncForms(ids, { maxPages: 1, quiet: true });
    } catch (e) {
      console.error('[meta auto-sync]', e.message);
    } finally {
      running = false;
    }
  };
  setTimeout(run, 60e3).unref();
  setInterval(run, minutes * 60e3).unref();
}

export async function subscribePage() {
  const s = await getSettings();
  if (!s.meta_page_id) throw new Error('Facebook Page ID is not set');
  const token = await pageToken(s);
  if (!token) throw new Error('Page access token is not set');
  const res = await fetch(graphUrl(s, `${s.meta_page_id}/subscribed_apps`), {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ subscribed_fields: 'leadgen', access_token: token }),
  });
  const json = await res.json().catch(() => ({}));
  if (!res.ok || json.error) throw new Error(json.error?.message || `HTTP ${res.status}`);
  await logMeta(null, 'subscribe', null, true, json);
  return json;
}
