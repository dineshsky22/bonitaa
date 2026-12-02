// Adds demo executives, leads and calls so the screens can be shown before real data arrives.
// Usage: npm run seed:demo
import './env.js';
import bcrypt from 'bcryptjs';
import { initDb, q, one } from './db.js';
import { initAuth } from './auth.js';
import { STATUSES, STAGES } from './constants.js';

await initDb();
await initAuth();

const { n } = await one(`SELECT count(*)::int AS n FROM leads`);
if (n > 0) {
  console.log(`Database already has ${n} leads - demo data not added.`);
  process.exit(0);
}

const hash = await bcrypt.hash('demo123', 10);
const execNames = ['Priya', 'Karthik', 'Divya', 'Arun'];
const execs = [];
for (const name of execNames) {
  const email = `${name.toLowerCase()}@bonitaa.local`;
  const u =
    (await one('SELECT id FROM users WHERE email = $1', [email])) ||
    (await one(`INSERT INTO users (name, email, password_hash, role) VALUES ($1, $2, $3, 'executive') RETURNING id`, [name, email, hash]));
  execs.push(u.id);
}
await one(
  `INSERT INTO users (name, email, password_hash, role) VALUES ('Sales Manager', 'manager@bonitaa.local', $1, 'manager')
   ON CONFLICT (email) DO NOTHING RETURNING id`,
  [hash]
);

const first = ['Anitha', 'Ramesh', 'Lakshmi', 'Vignesh', 'Meena', 'Suresh', 'Kavya', 'Sathish', 'Revathi', 'Gokul', 'Nandhini', 'Bala', 'Deepa', 'Hari', 'Janani', 'Mohan'];
const last = ['K', 'R', 'S', 'M', 'Kumar', 'Raj', 'Priya', 'Devi'];
const cities = ['Chennai', 'Coimbatore', 'Madurai', 'Trichy', 'Salem', 'Bangalore', 'Pondicherry'];
const treatments = ['Hair transplant', 'Hair fall treatment', 'PRP', 'Acne scar', 'Laser hair removal', 'Pigmentation', 'Skin brightening', 'Dandruff'];
const campaigns = ['Hair Transplant - Nov', 'PRP Offer', 'Skin Glow Dec', 'Laser Hair Removal'];
const sources = ['facebook', 'facebook', 'instagram', 'instagram', 'manual', 'csv'];
const rnd = (a) => a[Math.floor(Math.random() * a.length)];
const now = Date.now();
const DAY = 86400000;

for (let i = 0; i < 80; i++) {
  const created = new Date(now - Math.random() * 10 * DAY);
  const status = Math.random() < 0.25 ? 'new' : rnd(STATUSES);
  const stage =
    status === 'booked' ? 'won' : ['not_interested', 'invalid'].includes(status) ? 'lost' : status === 'new' ? 'new_lead' : rnd(STAGES.slice(1, 5));
  const assigned = Math.random() < 0.85 ? rnd(execs) : null;
  const value = ['proposal', 'negotiation', 'won'].includes(stage) ? Math.round(15 + Math.random() * 120) * 1000 : 0;
  const lead = await one(
    `INSERT INTO leads (name, phone, city, treatment, source, campaign, status, stage, value, assigned_to, assigned_at,
                        follow_up_at, booked_at, created_at, updated_at)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$14) RETURNING id`,
    [
      `${rnd(first)} ${rnd(last)}`,
      `9${Math.floor(100000000 + Math.random() * 899999999)}`,
      rnd(cities),
      rnd(treatments),
      rnd(sources),
      rnd(campaigns),
      status,
      stage,
      value,
      assigned,
      assigned ? new Date(created.getTime() + 5 * 60000) : null,
      ['callback', 'interested', 'contacted'].includes(status) ? new Date(now + (Math.random() * 3 - 1) * DAY) : null,
      status === 'booked' ? new Date(created.getTime() + Math.random() * 2 * DAY) : null,
      created,
    ]
  );
  if (assigned && status !== 'new') {
    const callsN = 1 + Math.floor(Math.random() * 3);
    let firstCall = null;
    for (let c = 0; c < callsN; c++) {
      const at = new Date(Math.min(now, created.getTime() + (c + 0.2) * DAY * Math.random() + 10 * 60000));
      const outcome = Math.random() < 0.08 ? 'tap' : Math.random() < 0.6 ? 'connected' : 'not_connected';
      await q(`INSERT INTO calls (lead_id, user_id, outcome, duration_sec, called_at) VALUES ($1,$2,$3,$4,$5)`, [
        lead.id,
        assigned,
        outcome,
        outcome === 'connected' ? 30 + Math.floor(Math.random() * 400) : 0,
        at,
      ]);
      if (outcome !== 'tap' && (!firstCall || at < firstCall)) firstCall = at;
    }
    if (firstCall) await q(`UPDATE leads SET first_called_at = $1, last_contacted_at = $1 WHERE id = $2`, [firstCall, lead.id]);
  }
  await q(`INSERT INTO activities (lead_id, type, message, created_at) VALUES ($1, 'created', 'Lead added (demo)', $2)`, [lead.id, created]);
}

console.log('Demo data added: 4 executives (password demo123), 1 manager (manager@bonitaa.local / demo123), 80 leads.');
process.exit(0);
