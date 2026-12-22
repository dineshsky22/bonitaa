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
ALTER TABLE users ADD COLUMN IF NOT EXISTS is_demo BOOLEAN NOT NULL DEFAULT FALSE;
-- Comma-separated menu keys; NULL means the role's defaults.
ALTER TABLE users ADD COLUMN IF NOT EXISTS menus TEXT;
-- Phone app health: last call-log sync, whether call-log access is allowed, whether a call recorder was found.
ALTER TABLE users ADD COLUMN IF NOT EXISTS phone_synced_at TIMESTAMPTZ;
ALTER TABLE users ADD COLUMN IF NOT EXISTS phone_permission BOOLEAN;
ALTER TABLE users ADD COLUMN IF NOT EXISTS phone_recorder BOOLEAN;
ALTER TABLE users ADD COLUMN IF NOT EXISTS phone_app_version TEXT;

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
-- Calls synced from the executive's phone (Android app): the phone's call-log id, the number, and
-- the state of the recording / AI call report.
ALTER TABLE calls ADD COLUMN IF NOT EXISTS source TEXT NOT NULL DEFAULT 'manual';
ALTER TABLE calls ADD COLUMN IF NOT EXISTS phone_call_id TEXT;
ALTER TABLE calls ADD COLUMN IF NOT EXISTS phone TEXT;
ALTER TABLE calls ADD COLUMN IF NOT EXISTS rec_status TEXT;
ALTER TABLE calls ADD COLUMN IF NOT EXISTS ai_score INT;
ALTER TABLE calls ADD COLUMN IF NOT EXISTS ai_outcome TEXT;
ALTER TABLE calls ADD COLUMN IF NOT EXISTS red_flags INT NOT NULL DEFAULT 0;
-- Customer name of a sample call (see services/demoCalls.js); NULL for every real call.
ALTER TABLE calls ADD COLUMN IF NOT EXISTS demo_name TEXT;
-- Why a call did not connect (rnr, busy, switched_off, not_reachable, wrong_number); NULL otherwise.
ALTER TABLE calls ADD COLUMN IF NOT EXISTS reason TEXT;
CREATE UNIQUE INDEX IF NOT EXISTS calls_phone_call_idx ON calls (user_id, phone_call_id);

CREATE TABLE IF NOT EXISTS call_recordings (
  call_id          INT PRIMARY KEY REFERENCES calls(id) ON DELETE CASCADE,
  file             TEXT,
  mime             TEXT,
  bytes            INT NOT NULL DEFAULT 0,
  source_name      TEXT,
  uploaded_by      INT REFERENCES users(id) ON DELETE SET NULL,
  uploaded_at      TIMESTAMPTZ NOT NULL DEFAULT now(),
  -- queued | transcribing | reporting | done | failed | waiting_key
  status           TEXT NOT NULL DEFAULT 'queued',
  attempts         INT NOT NULL DEFAULT 0,
  next_try_at      TIMESTAMPTZ,
  error            TEXT,
  language         TEXT,
  transcript       JSONB,
  report           JSONB,
  stt_model        TEXT,
  report_model     TEXT,
  input_tokens     INT,
  output_tokens    INT,
  done_at          TIMESTAMPTZ,
  audio_deleted_at TIMESTAMPTZ
);
CREATE INDEX IF NOT EXISTS call_recordings_status_idx ON call_recordings (status);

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
