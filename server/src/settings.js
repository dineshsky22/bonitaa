import crypto from 'node:crypto';
import { q, one } from './db.js';
import { DEFAULT_SETTINGS } from './constants.js';

const ENV_FALLBACK = {
  meta_pixel_id: 'META_PIXEL_ID',
  meta_access_token: 'META_ACCESS_TOKEN',
  meta_page_id: 'META_PAGE_ID',
  meta_page_token: 'META_PAGE_TOKEN',
  meta_app_secret: 'META_APP_SECRET',
  meta_verify_token: 'META_VERIFY_TOKEN',
  meta_graph_version: 'META_GRAPH_VERSION',
  gemini_api_key: 'GEMINI_API_KEY',
  anthropic_api_key: 'ANTHROPIC_API_KEY',
};

export const SECRET_KEYS = ['meta_access_token', 'meta_page_token', 'meta_app_secret', 'gemini_api_key', 'anthropic_api_key'];

let cache = null;

export async function getSettings() {
  if (cache) return cache;
  const rows = await q('SELECT key, value FROM settings');
  const s = { ...DEFAULT_SETTINGS };
  for (const [k, env] of Object.entries(ENV_FALLBACK)) if (process.env[env]) s[k] = process.env[env];
  for (const r of rows) if (r.value !== null && r.value !== '') s[r.key] = r.value;
  cache = s;
  return s;
}

export async function saveSettings(values) {
  for (const [k, v] of Object.entries(values)) {
    await q(
      `INSERT INTO settings (key, value) VALUES ($1, $2)
       ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value`,
      [k, v === null || v === undefined ? '' : String(v)]
    );
  }
  cache = null;
}

export async function getOrCreateSetting(key, make) {
  const row = await one('SELECT value FROM settings WHERE key = $1', [key]);
  if (row && row.value) return row.value;
  const value = make();
  await saveSettings({ [key]: value });
  return value;
}

export function randomToken(bytes = 24) {
  return crypto.randomBytes(bytes).toString('hex');
}
