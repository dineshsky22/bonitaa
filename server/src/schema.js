// Database tables. Kept in a JS module so serverless bundlers always include it.
export default `
CREATE TABLE IF NOT EXISTS users (
  id            SERIAL PRIMARY KEY,
  name          TEXT NOT NULL,
  email         TEXT NOT NULL UNIQUE,
  phone         TEXT,
  password_hash TEXT NOT NULL,
  role          TEXT NOT NULL DEFAULT 'executive' CHECK (role IN ('admin', 'manager', 'executive')),
  active        BOOLEAN NOT NULL DEFAULT TRUE,
  created_at    TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS leads (
  id                SERIAL PRIMARY KEY,
  name              TEXT NOT NULL DEFAULT '',
  phone             TEXT,
  email             TEXT,
  city              TEXT,
  treatment         TEXT,
  source            TEXT NOT NULL DEFAULT 'manual',
  campaign          TEXT,
  adset             TEXT,
  ad_name           TEXT,
  form_name         TEXT,
  meta_lead_id      TEXT UNIQUE,
  fbp               TEXT,
  fbc               TEXT,
  status            TEXT NOT NULL DEFAULT 'new',
  stage             TEXT NOT NULL DEFAULT 'new_lead',
  value             NUMERIC(12, 2) NOT NULL DEFAULT 0,
  assigned_to       INT REFERENCES users(id) ON DELETE SET NULL,
  assigned_at       TIMESTAMPTZ,
  first_called_at   TIMESTAMPTZ,
  last_contacted_at TIMESTAMPTZ,
  follow_up_at      TIMESTAMPTZ,
  booked_at         TIMESTAMPTZ,
  notes             TEXT,
  raw               JSONB,
  created_at        TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at        TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS leads_status_idx ON leads (status);
CREATE INDEX IF NOT EXISTS leads_assigned_idx ON leads (assigned_to);
CREATE INDEX IF NOT EXISTS leads_created_idx ON leads (created_at);
CREATE INDEX IF NOT EXISTS leads_follow_up_idx ON leads (follow_up_at);

CREATE TABLE IF NOT EXISTS calls (
  id           SERIAL PRIMARY KEY,
  lead_id      INT REFERENCES leads(id) ON DELETE CASCADE,
  user_id      INT REFERENCES users(id) ON DELETE SET NULL,
  direction    TEXT NOT NULL DEFAULT 'outgoing',
  -- tap = "Call" button pressed but no result logged
  outcome      TEXT NOT NULL DEFAULT 'tap' CHECK (outcome IN ('tap', 'connected', 'not_connected', 'missed')),
  duration_sec INT NOT NULL DEFAULT 0,
  notes        TEXT,
  returned     BOOLEAN NOT NULL DEFAULT FALSE,
  called_at    TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS calls_called_at_idx ON calls (called_at);
CREATE INDEX IF NOT EXISTS calls_lead_idx ON calls (lead_id);

CREATE TABLE IF NOT EXISTS activities (
  id         SERIAL PRIMARY KEY,
  lead_id    INT REFERENCES leads(id) ON DELETE CASCADE,
  user_id    INT REFERENCES users(id) ON DELETE SET NULL,
  type       TEXT NOT NULL,
  message    TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS activities_lead_idx ON activities (lead_id);

CREATE TABLE IF NOT EXISTS meta_events (
  id         SERIAL PRIMARY KEY,
  lead_id    INT REFERENCES leads(id) ON DELETE SET NULL,
  kind       TEXT NOT NULL,
  event_name TEXT,
  ok         BOOLEAN NOT NULL,
  detail     TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS settings (
  key   TEXT PRIMARY KEY,
  value TEXT
);
`;
