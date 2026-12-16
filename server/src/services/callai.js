// Call reports. A lead call recorded by the phone's own call recorder is turned into:
//   1. a transcript with speakers and a short summary (Google Gemini listens to the audio), then
//   2. only when an Anthropic API key is saved: a call report for the manager (Claude): what the customer wanted, objections, outcome, next step,
//      and a score for the executive.
// Runs as a small background queue: an upload queues the call, tick() handles one call at a time and
// failures are retried 3 times (10 times when Gemini is only busy).
import fs from 'node:fs';
import path from 'node:path';
import Anthropic from '@anthropic-ai/sdk';
import { ROOT } from '../env.js';
import { q, one, httpError } from '../db.js';
import { getSettings } from '../settings.js';
import { logActivity } from './leads.js';
import { STATUSES, STATUS_LABEL } from '../constants.js';

export const REC_DIR = process.env.RECORDINGS_DIR || path.join(ROOT, 'data', 'recordings');

const EXT = {
  'audio/mp4': 'm4a', 'audio/x-m4a': 'm4a', 'audio/m4a': 'm4a', 'audio/aac': 'aac', 'audio/mpeg': 'mp3', 'audio/mp3': 'mp3',
  'audio/amr': 'amr', 'audio/3gpp': '3gp', 'audio/ogg': 'ogg', 'audio/opus': 'opus', 'audio/wav': 'wav', 'audio/x-wav': 'wav',
  'audio/webm': 'webm', 'audio/flac': 'flac',
};
// Gemini knows only a few audio types by name; the rest go as the closest one it accepts.
const GEMINI_MIME = { m4a: 'audio/aac', aac: 'audio/aac', mp3: 'audio/mp3', amr: 'audio/aac', '3gp': 'audio/aac', ogg: 'audio/ogg', opus: 'audio/ogg', wav: 'audio/wav', webm: 'audio/ogg', flac: 'audio/flac' };
const PLAY_MIME = { m4a: 'audio/mp4', aac: 'audio/aac', mp3: 'audio/mpeg', amr: 'audio/amr', '3gp': 'audio/3gpp', ogg: 'audio/ogg', opus: 'audio/ogg', wav: 'audio/wav', webm: 'audio/webm', flac: 'audio/flac' };

export const OUTCOMES = ['appointment_booked', 'will_visit_later', 'call_back', 'price_concern', 'needs_more_info', 'not_interested', 'wrong_number', 'no_conversation', 'other'];
export const OUTCOME_LABEL = {
  appointment_booked: 'Appointment booked', will_visit_later: 'Will visit later', call_back: 'Call back', price_concern: 'Price concern',
  needs_more_info: 'Needs more info', not_interested: 'Not interested', wrong_number: 'Wrong number', no_conversation: 'No conversation', other: 'Other',
};
const REPORT_MODEL = 'claude-opus-5-5';

export function audioExt(mime, name) {
  const m = String(mime || '').split(';')[0].trim().toLowerCase();
  if (EXT[m]) return EXT[m];
  const e = String(name || '').toLowerCase().match(/\.([a-z0-9]{2,4})$/);
  return e && Object.values(EXT).includes(e[1]) ? e[1] : null;
}
export const playMime = (file) => PLAY_MIME[String(file).split('.').pop()] || 'application/octet-stream';

/** Stores the audio for a call and queues it. A new upload replaces the old audio and starts again. */
export async function saveRecording(call, buf, mime, name, userId) {
  const ext = audioExt(mime, name);
  if (!ext) throw httpError(400, `Unsupported audio type: ${mime || name || 'unknown'}`);
  if (!buf?.length || buf.length < 1000) throw httpError(400, 'The recording is empty');
  fs.mkdirSync(REC_DIR, { recursive: true });
  const old = await one('SELECT file FROM call_recordings WHERE call_id = $1', [call.id]);
  if (old?.file) fs.rmSync(path.join(REC_DIR, old.file), { force: true });
  const file = `${call.id}.${ext}`;
  fs.writeFileSync(path.join(REC_DIR, file), buf);
  await q(
    `INSERT INTO call_recordings (call_id, file, mime, bytes, source_name, uploaded_by, uploaded_at, status, attempts)
     VALUES ($1, $2, $3, $4, $5, $6, now(), 'queued', 0)
     ON CONFLICT (call_id) DO UPDATE SET file = EXCLUDED.file, mime = EXCLUDED.mime, bytes = EXCLUDED.bytes,
       source_name = EXCLUDED.source_name, uploaded_by = EXCLUDED.uploaded_by, uploaded_at = now(), status = 'queued',
       attempts = 0, next_try_at = NULL, error = NULL, transcript = NULL, report = NULL, done_at = NULL, audio_deleted_at = NULL`,
    [call.id, file, `audio/${ext}`, buf.length, String(name || '').slice(0, 200), userId]
  );
  await q(`UPDATE calls SET rec_status = 'queued', ai_score = NULL, ai_outcome = NULL, red_flags = 0 WHERE id = $1`, [call.id]);
}

async function setStatus(callId, status, extra = {}) {
  const cols = Object.keys(extra);
  await q(
    `UPDATE call_recordings SET status = $1${cols.map((c, i) => `, ${c} = $${i + 3}`).join('')} WHERE call_id = $2`,
    [status, callId, ...cols.map((c) => extra[c])]
  );
  await q('UPDATE calls SET rec_status = $1 WHERE id = $2', [status, callId]);
}

const keyError = (message) => Object.assign(new Error(message), { code: 'no_key' });

/* ------------------------- Gemini: audio → transcript ------------------------- */

const geminiBase = () => process.env.GEMINI_BASE || 'https://generativelanguage.googleapis.com';
const TRANSCRIPT_SCHEMA = {
  type: 'OBJECT',
  properties: {
    language: { type: 'STRING', description: 'Main language(s) spoken, e.g. "Tamil", "Tamil + English"' },
    summary: { type: 'STRING', description: 'What happened on the call, 1-2 short sentences in English; empty if there was no conversation' },
    tamil_summary: { type: 'STRING', description: 'The same summary in 1-2 short sentences of simple Tamil, in Tamil script; empty if there was no conversation' },
    note: { type: 'STRING', description: 'Empty, or why there is no conversation (voicemail, ringing only, network message, silence)' },
    turns: {
      type: 'ARRAY',
      items: {
        type: 'OBJECT',
        properties: {
          speaker: { type: 'STRING', enum: ['Executive', 'Customer', 'Other'] },
          start: { type: 'STRING', description: 'm:ss from the start of the recording' },
          original: { type: 'STRING', description: 'Exactly what was said: Tamil words in Tamil script, English words in English' },
          english: { type: 'STRING', description: 'Faithful English translation' },
        },
        required: ['speaker', 'start', 'original', 'english'],
      },
    },
  },
  required: ['language', 'summary', 'tamil_summary', 'note', 'turns'],
};

function transcriptPrompt(ctx) {
  return `This is a recorded phone call from Bonitaa Skin and Hair Care, a skin, hair and aesthetic clinic in Tamil Nadu (treatments such as PRP / GFC for hair fall, hair transplant, laser hair removal, acne and acne-scar treatment, pigmentation, skin glow and anti-ageing). It was recorded on the phone of the Bonitaa executive ${ctx.exec_name}. The other person is the customer${ctx.lead_name ? ` (${ctx.lead_name})` : ''}, who enquired through a Bonitaa ad or form. ${ctx.direction === 'incoming' ? 'The customer called the executive.' : 'The executive called the customer.'}
They mostly speak Tamil, often mixed with English (Tanglish).
Words often heard on these calls: hair fall / hair drop (முடி கொட்டுதல்), dandruff (பொடுகு), dry hair, bald patch, pimples, acne marks, pigmentation, dark spots, PRP, GFC, laser, consultation, appointment, lead form. These differ in meaning, so listen closely and write the one actually spoken; if you cannot tell, write [unclear] rather than guess.

Transcribe the whole call in order, one entry per turn:
- speaker: "Executive" (introduces Bonitaa, asks about the skin or hair concern, explains the treatment, price and offers, books a consultation or appointment) or "Customer". Use "Other" only for a third voice or a network/IVR message.
- start: time from the start of the recording, m:ss.
- original: exactly what was said: Tamil words in Tamil script, English words in English. Do not correct or clean up.
- english: a faithful English translation of that turn.
Do not shorten or skip anything in the turns. Write [unclear] for words you cannot make out. Prices are in rupees.
In "summary", say in 1-2 short English sentences what the customer wanted and what was agreed, using only what was said. In "tamil_summary", say the same in simple everyday Tamil (Tamil script).
If there is no real conversation (voicemail, only ringing, a network message, silence), return no turns and say why in "note".`;
}

async function geminiFetch(url, opts, key) {
  const res = await fetch(url, { ...opts, headers: { 'x-goog-api-key': key, ...(opts.headers || {}) } });
  const text = await res.text();
  let j = null;
  try {
    j = JSON.parse(text);
  } catch {
    j = null;
  }
  if (!res.ok) throw Object.assign(new Error(`Gemini ${res.status}: ${j?.error?.message || text.slice(0, 200)}`), { status: res.status });
  return { j, res };
}

// Files over ~14 MB go through the Gemini Files API instead of inline (the inline request limit is 20 MB).
async function geminiUploadFile(buf, mime, key) {
  const start = await fetch(`${geminiBase()}/upload/v1beta/files`, {
    method: 'POST',
    headers: {
      'x-goog-api-key': key,
      'X-Goog-Upload-Protocol': 'resumable',
      'X-Goog-Upload-Command': 'start',
      'X-Goog-Upload-Header-Content-Length': String(buf.length),
      'X-Goog-Upload-Header-Content-Type': mime,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({ file: { display_name: 'bonitaa-call' } }),
  });
  const upUrl = start.headers.get('x-goog-upload-url');
  if (!start.ok || !upUrl) throw new Error(`Gemini upload could not start (${start.status})`);
  const { j } = await geminiFetch(upUrl, { method: 'POST', headers: { 'X-Goog-Upload-Offset': '0', 'X-Goog-Upload-Command': 'upload, finalize' }, body: buf }, key);
  let file = j.file;
  for (let i = 0; i < 30 && file.state === 'PROCESSING'; i++) {
    await new Promise((r) => setTimeout(r, 2000));
    file = (await geminiFetch(`${geminiBase()}/v1beta/${file.name}`, { method: 'GET' }, key)).j;
  }
  if (file.state && file.state !== 'ACTIVE') throw new Error(`Gemini could not read the audio file (${file.state})`);
  return file;
}

async function transcribe(rec, ctx, s) {
  const key = s.gemini_api_key;
  if (!key) throw keyError('Add the Google Gemini API key in Settings → Call AI.');
  const buf = fs.readFileSync(path.join(REC_DIR, rec.file));
  const mime = GEMINI_MIME[rec.file.split('.').pop()] || 'audio/aac';
  const audioPart =
    buf.length > 14 * 1024 * 1024
      ? await geminiUploadFile(buf, mime, key).then((f) => ({ fileData: { mimeType: f.mimeType || mime, fileUri: f.uri } }))
      : { inlineData: { mimeType: mime, data: buf.toString('base64') } };
  const body = {
    contents: [{ role: 'user', parts: [audioPart, { text: transcriptPrompt(ctx) }] }],
    generationConfig: { responseMimeType: 'application/json', responseSchema: TRANSCRIPT_SCHEMA, temperature: 0.2 },
  };
  // The chosen model first, then others if it is busy or not available for this key.
  const models = [...new Set([s.gemini_model || 'gemini-3.6-flash', 'gemini-3.6-flash', 'gemini-3.8-flash', 'gemini-3.5-flash-lite'])];
  let last;
  for (const model of models) {
    try {
      const { j } = await geminiFetch(
        `${geminiBase()}/v1beta/models/${encodeURIComponent(model)}:generateContent`,
        { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) },
        key
      );
      const cand = (j.candidates || [])[0];
      const text = cand?.content?.parts?.map((p) => p.text || '').join('');
      if (!text) throw new Error(`Gemini returned no transcript${cand?.finishReason ? ` (${cand.finishReason})` : ''}`);
      const t = JSON.parse(text);
      t.turns = (Array.isArray(t.turns) ? t.turns : []).map((x) => ({
        speaker: ['Executive', 'Customer', 'Other'].includes(x.speaker) ? x.speaker : 'Other',
        start: String(x.start || '').slice(0, 8),
        original: String(x.original || ''),
        english: String(x.english || ''),
      }));
      return { language: String(t.language || ''), summary: String(t.summary || ''), tamil_summary: String(t.tamil_summary || ''), note: String(t.note || ''), turns: t.turns, model };
    } catch (e) {
      last = e;
      if (e.status === 400 || e.status === 401 || e.status === 403) {
        if (e.status !== 400) throw keyError('The Gemini API key was rejected. Check it in Settings → Call AI.');
        break; // bad audio: another model will not help
      }
      if (![404, 429, 500, 503].includes(e.status)) break;
    }
  }
  if ([429, 500, 503].includes(last.status)) last.busy = true;
  throw last;
}

/* ------------------------- Claude: transcript → call report ------------------------- */

const strArray = { type: 'array', items: { type: 'string' } };
export const REPORT_SCHEMA = {
  type: 'object',
  properties: {
    summary: { type: 'string', description: '2–3 sentences in English: what happened on the call' },
    tamil_summary: { type: 'string', description: 'The same in 1–2 short sentences of simple Tamil, for the executive' },
    customer_concern: { type: 'string', description: 'The skin or hair problem and what the customer wants, in their words where useful; empty if unclear' },
    treatment_interest: { type: 'string', description: 'Treatment(s) discussed, e.g. "PRP for hair fall"; empty if none' },
    objections: strArray,
    outcome: { type: 'string', enum: OUTCOMES },
    appointment: { type: 'string', description: 'Agreed consultation/appointment day, time and branch, as said; empty if none was fixed' },
    next_action: { type: 'string', description: 'The one next step and who does it' },
    follow_up_date: { type: 'string', description: 'YYYY-MM-DD if a follow-up or visit day was agreed or is needed, else empty' },
    suggested_status: { type: 'string', enum: ['', ...STATUSES], description: 'The CRM lead status this call points to, or empty to keep the current one' },
    customer_sentiment: { type: 'string', enum: ['positive', 'neutral', 'negative'] },
    exec_score: { type: 'integer', description: '1 to 10' },
    score_reason: { type: 'string' },
    did_well: strArray,
    to_improve: strArray,
    red_flags: strArray,
  },
  required: [
    'summary', 'tamil_summary', 'customer_concern', 'treatment_interest', 'objections', 'outcome', 'appointment', 'next_action',
    'follow_up_date', 'suggested_status', 'customer_sentiment', 'exec_score', 'score_reason', 'did_well', 'to_improve', 'red_flags',
  ],
  additionalProperties: false,
};

const REPORT_RULES = `You review sales phone calls for Bonitaa Skin and Hair Care, a skin, hair and aesthetic clinic in Tamil Nadu. Bonitaa's executives call people who enquired through Meta (Facebook / Instagram) ads and forms about treatments such as PRP / GFC for hair fall, hair transplant, laser hair removal, acne and acne scars, pigmentation, and skin glow. The goal of a call is to understand the concern and book a consultation or appointment at the clinic.

You get the transcript of one call (Tamil original + English translation, with speaker labels that may occasionally be wrong; use the content to tell who is who) and write the manager's call report.

Score the executive from 1 to 10 on: a polite greeting and introducing Bonitaa; understanding the concern (what problem, since when, anything tried before); explaining the suitable treatment, sessions and price or offer clearly and correctly, without medical guarantees; handling doubts and objections; asking for the appointment and confirming the day, time, branch and the customer's name; tone and patience; agreeing a clear next step. A call where the customer simply was not interested can still score well if the executive handled it well. Explain the score in one or two sentences.

CRM lead statuses: ${STATUSES.map((s) => `${s} (${STATUS_LABEL[s]})`).join(', ')}. Suggest "booked" only when an appointment was actually fixed.

Red flags are serious problems only: rude, abusive or impatient talk; wrong prices or promises the clinic may not keep (guaranteed results, "100% cure", free treatments or discounts that were not offered); medical advice beyond the executive's role, such as telling the customer to take or stop a medicine; asking the customer to pay to a personal number or UPI; sending the customer to another clinic; ignoring a complaint; sharing other customers' details. Leave red_flags empty when there are none; do not invent problems.

Use only what is in the transcript. Keep every field short and concrete. Quote amounts in rupees as ₹.`;

const transcriptText = (t) =>
  (t.turns || []).map((x) => `[${x.start}] ${x.speaker}: ${x.english}${x.original && x.original !== x.english ? `  (said: ${x.original})` : ''}`).join('\n');

async function writeReport(transcript, ctx, s) {
  if (!s.anthropic_api_key) throw keyError('Add the Anthropic API key in Settings → Call AI.');
  const client = new Anthropic({ apiKey: s.anthropic_api_key });
  const info = `Call: ${ctx.direction === 'incoming' ? 'incoming' : 'outgoing'}, ${ctx.duration_sec} seconds, on ${ctx.at_ist} IST (today is ${ctx.today}).
Executive: ${ctx.exec_name}. Customer: ${ctx.lead_name || 'unknown'}${ctx.lead_city ? `, ${ctx.lead_city}` : ''}. Lead status before the call: ${ctx.lead_status || 'n/a'}${ctx.lead_treatment ? `; enquired about: ${ctx.lead_treatment}` : ''}.
Language: ${transcript.language || 'Tamil'}.${transcript.note ? ` Note from the transcriber: ${transcript.note}` : ''}

Transcript:
${transcriptText(transcript) || '(no conversation)'}`;

  let msg;
  try {
    msg = await client.beta.messages.create({
      model: REPORT_MODEL,
      max_tokens: 16000,
      betas: ['server-side-fallback-2026-07-01'],
      fallbacks: 'default',
      output_config: { effort: 'medium', format: { type: 'json_schema', schema: REPORT_SCHEMA } },
      system: REPORT_RULES,
      messages: [{ role: 'user', content: info }],
    });
  } catch (e) {
    if (e instanceof Anthropic.AuthenticationError || e instanceof Anthropic.PermissionDeniedError) {
      throw keyError('The Anthropic API key was rejected. Check it in Settings → Call AI.');
    }
    if (e instanceof Anthropic.RateLimitError) throw new Error('Claude is busy (rate limit). Will retry.');
    if (e instanceof Anthropic.APIError) throw new Error(`Claude ${e.status ?? ''}: ${e.message}`);
    throw new Error(`Claude: ${e.message}`);
  }
  if (msg.stop_reason === 'refusal') throw new Error('Claude declined to review this call.');
  if (msg.stop_reason === 'max_tokens') throw new Error('The call report was cut short.');
  const text = msg.content.filter((b) => b.type === 'text').map((b) => b.text).join('');
  const r = JSON.parse(text);
  r.exec_score = Math.max(1, Math.min(10, Math.round(Number(r.exec_score) || 1)));
  if (!OUTCOMES.includes(r.outcome)) r.outcome = 'other';
  if (!/^\d{4}-\d{2}-\d{2}$/.test(r.follow_up_date || '')) r.follow_up_date = '';
  if (!STATUSES.includes(r.suggested_status)) r.suggested_status = '';
  for (const k of ['objections', 'did_well', 'to_improve', 'red_flags']) if (!Array.isArray(r[k])) r[k] = [];
  return { report: r, model: msg.model || REPORT_MODEL, usage: msg.usage || {} };
}

/* ---------------------------------- queue ---------------------------------- */

async function context(callId) {
  const c = await one(
    `SELECT c.*, u.name AS exec_name, l.name AS lead_name, l.city AS lead_city, l.status AS lead_status, l.treatment AS lead_treatment
     FROM calls c LEFT JOIN users u ON u.id = c.user_id LEFT JOIN leads l ON l.id = c.lead_id WHERE c.id = $1`,
    [callId]
  );
  if (!c) return null;
  const fmt = (d, opts) => new Date(d).toLocaleString('en-IN', { timeZone: 'Asia/Kolkata', ...opts });
  c.at_ist = fmt(c.called_at, { dateStyle: 'medium', timeStyle: 'short' });
  c.today = new Date(Date.now() + 330 * 60000).toISOString().slice(0, 10);
  c.exec_name = c.exec_name || 'the executive';
  return c;
}

async function processOne(callId) {
  const rec = await one('SELECT * FROM call_recordings WHERE call_id = $1', [callId]);
  const ctx = await context(callId);
  if (!rec || !ctx) return;
  if (!rec.file || rec.audio_deleted_at || !fs.existsSync(path.join(REC_DIR, rec.file))) {
    return setStatus(callId, 'failed', { error: 'The audio file is gone.' });
  }
  const s = await getSettings();
  await q('UPDATE call_recordings SET attempts = attempts + 1 WHERE call_id = $1', [callId]);
  try {
    let transcript = rec.transcript;
    if (!transcript) {
      await setStatus(callId, 'transcribing');
      const t = await transcribe(rec, ctx, s);
      transcript = { language: t.language, summary: t.summary, tamil_summary: t.tamil_summary, note: t.note, turns: t.turns };
      await q('UPDATE call_recordings SET transcript = $1, language = $2, stt_model = $3 WHERE call_id = $4', [
        JSON.stringify(transcript),
        t.language.slice(0, 60),
        t.model,
        callId,
      ]);
    }
    // Without an Anthropic key the conversation and its short summary are the result.
    if (!s.anthropic_api_key) {
      await setStatus(callId, 'done', { done_at: new Date(), error: null });
      if (ctx.lead_id && transcript.summary) await logActivity(ctx.lead_id, ctx.user_id, 'call_report', `Call summary: ${transcript.summary}`.slice(0, 2000));
      return;
    }
    await setStatus(callId, 'reporting');
    const { report, model, usage } = await writeReport(transcript, ctx, s);
    await setStatus(callId, 'done', {
      report: JSON.stringify(report),
      report_model: model,
      input_tokens: usage.input_tokens || 0,
      output_tokens: usage.output_tokens || 0,
      done_at: new Date(),
      error: null,
    });
    await q('UPDATE calls SET ai_score = $1, ai_outcome = $2, red_flags = $3 WHERE id = $4', [report.exec_score, report.outcome, report.red_flags.length, callId]);
    if (ctx.lead_id) {
      const msg =
        `AI call report · ${report.exec_score}/10 · ${OUTCOME_LABEL[report.outcome]}: ${report.summary}` +
        (report.next_action ? ` Next: ${report.next_action}` : '') +
        (report.red_flags.length ? ` ⚠ ${report.red_flags.join('; ')}` : '');
      await logActivity(ctx.lead_id, ctx.user_id, 'call_report', msg.slice(0, 2000));
    }
  } catch (e) {
    const fresh = await one('SELECT attempts FROM call_recordings WHERE call_id = $1', [callId]);
    const error = String(e.message || e).slice(0, 500);
    if (e.code === 'no_key') await setStatus(callId, 'waiting_key', { error });
    else if (fresh.attempts >= (e.busy ? 10 : 3)) await setStatus(callId, 'failed', { error });
    else await setStatus(callId, 'queued', { error, next_try_at: new Date(Date.now() + fresh.attempts * 5 * 60e3) });
  }
}

let busy = false;
export async function tick() {
  if (busy) return;
  busy = true;
  try {
    const s = await getSettings();
    if (s.call_ai_enabled === 'false') return;
    // Calls that waited for a key start again once the Gemini key is saved.
    if (s.gemini_api_key) {
      await q(`UPDATE calls SET rec_status = 'queued' WHERE id IN (SELECT call_id FROM call_recordings WHERE status = 'waiting_key')`);
      await q(`UPDATE call_recordings SET status = 'queued', attempts = 0, next_try_at = NULL WHERE status = 'waiting_key'`);
    }
    for (let i = 0; i < 20; i++) {
      const next = await one(
        `SELECT call_id FROM call_recordings WHERE status = 'queued' AND (next_try_at IS NULL OR next_try_at <= now())
         ORDER BY uploaded_at LIMIT 1`
      );
      if (!next) break;
      await processOne(next.call_id);
    }
  } finally {
    busy = false;
  }
}

/** Sends failed calls (or one call) through the queue again. */
export async function retry(callId) {
  const where = callId ? 'call_id = $1' : "status IN ('failed', 'waiting_key')";
  const params = callId ? [callId] : [];
  const rows = await q(`UPDATE call_recordings SET status = 'queued', attempts = 0, next_try_at = NULL, error = NULL WHERE ${where} AND file IS NOT NULL AND audio_deleted_at IS NULL RETURNING call_id`, params);
  for (const r of rows) await q(`UPDATE calls SET rec_status = 'queued' WHERE id = $1`, [r.call_id]);
  return rows.length;
}

/** Deletes old audio files; the transcript and report stay. */
export async function cleanup() {
  const s = await getSettings();
  const days = Math.max(1, Number(s.call_audio_keep_days) || 90);
  const rows = await q(
    `SELECT call_id, file FROM call_recordings WHERE audio_deleted_at IS NULL AND file IS NOT NULL
     AND uploaded_at < now() - make_interval(days => $1::int) AND status IN ('done', 'failed')`,
    [days]
  );
  for (const r of rows) {
    fs.rmSync(path.join(REC_DIR, r.file), { force: true });
    await q('UPDATE call_recordings SET audio_deleted_at = now() WHERE call_id = $1', [r.call_id]);
  }
}

let timer = null;
/** Long-running servers only (not serverless): process the queue every 30 s and clean up every 6 h. */
export async function startCallAi() {
  if (timer || process.env.CALL_AI === '0') return;
  // Anything left half-way by a restart goes back in the queue.
  await q(`UPDATE call_recordings SET status = 'queued' WHERE status IN ('transcribing', 'reporting')`);
  await q(`UPDATE calls SET rec_status = 'queued' WHERE rec_status IN ('transcribing', 'reporting')`);
  const run = () => tick().catch((e) => console.error('[call ai]', e.message));
  timer = setInterval(run, 30e3);
  setInterval(() => cleanup().catch(() => {}), 6 * 3600e3);
  setTimeout(() => {
    run();
    cleanup().catch(() => {});
  }, 5e3);
}
