// Demo data so the screens can be shown to the client before real leads arrive.
// Demo leads are tagged with raw = {"demo": true}; demo users use @demo.bonitaa emails.
// Both are removed by clearDemo().
import bcrypt from 'bcryptjs';
import { q, one, httpError } from '../db.js';
import { STATUSES, STAGES } from '../constants.js';

const EXEC_NAMES = ['Priya', 'Karthik', 'Divya', 'Arun'];
export const DEMO_DOMAIN = 'demo.bonitaa';
const MANAGER_EMAIL = `manager@${DEMO_DOMAIN}`;

const FIRST = ['Anitha', 'Ramesh', 'Lakshmi', 'Vignesh', 'Meena', 'Suresh', 'Kavya', 'Sathish', 'Revathi', 'Gokul', 'Nandhini', 'Bala', 'Deepa', 'Hari', 'Janani', 'Mohan'];
const LAST = ['K', 'R', 'S', 'M', 'Kumar', 'Raj', 'Priya', 'Devi'];
const CITIES = ['Madurai', 'Madurai', 'Chennai', 'Coimbatore', 'Trichy', 'Salem', 'Dindigul', 'Theni'];
const TREATMENTS = ['Hair transplant', 'Excel GFC', 'PRP hair restoration', 'Hair fall control', 'Acne clearance', 'Microneedling', 'Laser hair removal', 'Pigmentation'];
const CAMPAIGNS = ['Hair Transplant - Madurai', 'Free Consultation Offer', 'GFC Hair Regrowth', 'Laser Hair Removal'];
const SOURCES = ['facebook', 'facebook', 'instagram', 'instagram', 'manual', 'website'];
const rnd = (a) => a[Math.floor(Math.random() * a.length)];

export async function seedDemo({ password, leadCount = 80 } = {}) {
  const { n } = await one(`SELECT count(*)::int AS n FROM leads`);
  if (n > 0) throw httpError(409, `There are already ${n} leads. Demo data can only be added to an empty CRM.`);

  const hash = await bcrypt.hash(password, 10);
  const execs = [];
  for (const name of EXEC_NAMES) {
    const email = `${name.toLowerCase()}@${DEMO_DOMAIN}`;
    const u = await one(
      `INSERT INTO users (name, email, password_hash, role) VALUES ($1, $2, $3, 'executive')
       ON CONFLICT (email) DO UPDATE SET password_hash = EXCLUDED.password_hash, active = TRUE RETURNING id`,
      [name, email, hash]
    );
    execs.push(u.id);
  }
  await q(
    `INSERT INTO users (name, email, password_hash, role) VALUES ('Sales Manager (demo)', $1, $2, 'manager')
     ON CONFLICT (email) DO UPDATE SET password_hash = EXCLUDED.password_hash, active = TRUE`,
    [MANAGER_EMAIL, hash]
  );

  const now = Date.now();
  const DAY = 86400000;
  for (let i = 0; i < leadCount; i++) {
    const created = new Date(now - Math.random() * 10 * DAY);
    const status = Math.random() < 0.25 ? 'new' : rnd(STATUSES);
    const stage =
      status === 'booked' ? 'won' : ['not_interested', 'invalid'].includes(status) ? 'lost' : status === 'new' ? 'new_lead' : rnd(STAGES.slice(1, 5));
    const assigned = Math.random() < 0.85 ? rnd(execs) : null;
    const value = ['proposal', 'negotiation', 'won'].includes(stage) ? Math.round(15 + Math.random() * 120) * 1000 : 0;
    const lead = await one(
      `INSERT INTO leads (name, phone, city, treatment, source, campaign, status, stage, value, assigned_to, assigned_at,
                          follow_up_at, booked_at, raw, created_at, updated_at)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,'{"demo":true}',$14,$14) RETURNING id`,
      [
        `${rnd(FIRST)} ${rnd(LAST)}`,
        `9${Math.floor(100000000 + Math.random() * 899999999)}`,
        rnd(CITIES),
        rnd(TREATMENTS),
        rnd(SOURCES),
        rnd(CAMPAIGNS),
        status,
        stage,
        value,
        assigned,
        assigned ? new Date(created.getTime() + 5 * 60000) : null,
        ['callback', 'interested', 'contacted'].includes(status) ? new Date(now + (Math.random() * 3 - 1) * DAY) : null,
        status === 'booked' ? new Date(Math.min(now, created.getTime() + Math.random() * 2 * DAY)) : null,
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

  return {
    leads: leadCount,
    executives: EXEC_NAMES.map((n) => `${n.toLowerCase()}@${DEMO_DOMAIN}`),
    manager: MANAGER_EMAIL,
  };
}

export async function clearDemo() {
  const leads = await q(`DELETE FROM leads WHERE raw->>'demo' = 'true' RETURNING id`);
  const users = await q(`DELETE FROM users WHERE email LIKE $1 RETURNING id`, [`%@${DEMO_DOMAIN}`]);
  return { leads: leads.length, users: users.length };
}

export async function demoStatus() {
  const { leads } = await one(`SELECT count(*)::int AS leads FROM leads WHERE raw->>'demo' = 'true'`);
  const { users } = await one(`SELECT count(*)::int AS users FROM users WHERE email LIKE $1`, [`%@${DEMO_DOMAIN}`]);
  const { total } = await one(`SELECT count(*)::int AS total FROM leads`);
  return { leads, users, total };
}
