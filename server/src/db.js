import fs from 'node:fs';
import path from 'node:path';
import { ROOT } from './env.js';
import schema from './schema.js';

let client;

export async function initDb() {
  const url = process.env.DATABASE_URL || process.env.POSTGRES_URL;
  if (!url && process.env.VERCEL) {
    throw new Error('DATABASE_URL is not set. Connect a Postgres database (e.g. Neon) to this Vercel project.');
  }
  if (url) {
    const { default: pg } = await import('pg');
    // small pool: serverless functions run many short-lived copies
    const pool = new pg.Pool({ connectionString: url, max: process.env.VERCEL ? 3 : 10 });
    client = { query: (text, params) => pool.query(text, params), exec: (text) => pool.query(text) };
    console.log('[db] using PostgreSQL from DATABASE_URL');
  } else {
    const { PGlite } = await import('@electric-sql/pglite');
    const dir = process.env.PGLITE_DIR || path.join(ROOT, 'data', 'pgdata');
    fs.mkdirSync(dir, { recursive: true });
    const db = new PGlite(dir);
    await db.waitReady;
    client = { query: (text, params) => db.query(text, params), exec: (text) => db.exec(text) };
    console.log(`[db] using built-in PGlite database at ${dir}`);
  }
  await client.exec(schema);
}

export async function q(text, params = []) {
  const res = await client.query(text, params);
  return res.rows;
}

export async function one(text, params = []) {
  const rows = await q(text, params);
  return rows[0] || null;
}

export function httpError(status, message) {
  const err = new Error(message);
  err.status = status;
  return err;
}
