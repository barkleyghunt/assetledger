-- Asset Ledger database schema. Safe to run more than once: node --env-file=.env.local scripts/migrate.mjs

-- Audit trail of comments and decisions per element. Append-only (see the triggers below).
CREATE TABLE IF NOT EXISTS audit_events (
  id          BIGSERIAL PRIMARY KEY,
  element_id  TEXT        NOT NULL,
  stage       INTEGER     NOT NULL CHECK (stage >= 0),
  role        TEXT        NOT NULL CHECK (role IN ('Contractor', 'Consultant')),
  kind        TEXT        NOT NULL CHECK (kind IN ('Comment', 'Question', 'Decision', 'Progress', 'Evidence')),
  text        TEXT        NOT NULL,
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS audit_events_element_idx ON audit_events (element_id, created_at);

-- Who wrote each event: the Neon Auth user id and the name shown at the time.
-- Rows written before these columns existed have no user recorded.
ALTER TABLE audit_events ADD COLUMN IF NOT EXISTS user_id TEXT;
ALTER TABLE audit_events ADD COLUMN IF NOT EXISTS user_name TEXT;

-- Maps a signed-in account to its role. Only the owner adds rows, by hand.
-- user_id is the Neon Auth user id; an account with no row has no role and cannot write.
CREATE TABLE IF NOT EXISTS user_roles (
  user_id     TEXT PRIMARY KEY,
  role        TEXT NOT NULL CHECK (role IN ('Contractor', 'Consultant')),
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- Phone app access. Each phone gets its own token, created by the owner with
-- scripts/create-device-token.mjs. Only a SHA-256 hash is stored. Set revoked_at to block a phone.
CREATE TABLE IF NOT EXISTS device_tokens (
  token_hash  TEXT PRIMARY KEY,
  user_id     TEXT        NOT NULL REFERENCES user_roles(user_id),
  label       TEXT        NOT NULL,
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
  revoked_at  TIMESTAMPTZ
);

-- A public id for each phone, so the website never needs to show a token's hash.
ALTER TABLE device_tokens ADD COLUMN IF NOT EXISTS id UUID NOT NULL DEFAULT gen_random_uuid();
CREATE UNIQUE INDEX IF NOT EXISTS device_tokens_id_idx ON device_tokens (id);

-- One-time codes for connecting a phone by QR. The website shows the code; the phone
-- swaps it once for its own device token. Only a SHA-256 hash is stored. Codes expire
-- after 10 minutes and cannot be used twice.
CREATE TABLE IF NOT EXISTS device_pairings (
  code_hash   TEXT PRIMARY KEY,
  user_id     TEXT        NOT NULL REFERENCES user_roles(user_id),
  label       TEXT        NOT NULL,
  expires_at  TIMESTAMPTZ NOT NULL,
  used_at     TIMESTAMPTZ,
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- The person's name, so actions taken on a phone are recorded under their name, as on the website.
ALTER TABLE device_tokens ADD COLUMN IF NOT EXISTS user_name TEXT;
ALTER TABLE device_pairings ADD COLUMN IF NOT EXISTS user_name TEXT;

-- Failed phone sign-ins, by a hash of the email, so repeated wrong passwords are slowed
-- down here before they reach Neon Auth (which sees every attempt from the server's own
-- address and could otherwise block the website's sign-in too). Old rows are cleared as
-- new ones are added.
CREATE TABLE IF NOT EXISTS device_login_failures (
  email_hash  TEXT        NOT NULL,
  at          TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS device_login_failures_idx ON device_login_failures (email_hash, at);

-- Scans uploaded from the phone. Files live in Cloudflare R2 under file_prefix.
CREATE TABLE IF NOT EXISTS scans (
  id            TEXT PRIMARY KEY,
  element_id    TEXT        NOT NULL,
  method        TEXT        NOT NULL CHECK (method IN ('lidar-surface', 'lidar-room', 'photo-set')),
  file_prefix   TEXT        NOT NULL,
  file_names    TEXT[]      NOT NULL DEFAULT '{}',
  photo_count   INTEGER,
  vertex_count  INTEGER,
  face_count    INTEGER,
  ref_tape_mm   REAL,
  ref_scan_mm   REAL,
  measurements  JSONB       NOT NULL DEFAULT '[]',
  notes         TEXT        NOT NULL DEFAULT '',
  captured_at   TIMESTAMPTZ NOT NULL,
  device        TEXT        NOT NULL,
  uploaded_by   TEXT        NOT NULL,
  role          TEXT        NOT NULL CHECK (role IN ('Contractor', 'Consultant')),
  received_at   TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS scans_element_idx ON scans (element_id, captured_at);

-- Defects recorded on the phone. Evidence only: approval is a consultant Decision event.
CREATE TABLE IF NOT EXISTS defects (
  id               TEXT PRIMARY KEY,
  element_id       TEXT        NOT NULL,
  scan_id          TEXT        REFERENCES scans(id),
  type             TEXT        NOT NULL,
  severity         INTEGER     NOT NULL CHECK (severity BETWEEN 1 AND 5),
  location         TEXT        NOT NULL DEFAULT '',
  size_mm          REAL,
  notes            TEXT        NOT NULL DEFAULT '',
  photo_key        TEXT,
  proposed_repair  TEXT        NOT NULL DEFAULT '',
  recorded_at      TIMESTAMPTZ NOT NULL,
  uploaded_by      TEXT        NOT NULL,
  role             TEXT        NOT NULL CHECK (role IN ('Contractor', 'Consultant')),
  received_at      TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS defects_element_idx ON defects (element_id, recorded_at);

-- Every change made on the workflow screen, in order. Two people saving at the same
-- moment cannot both take the same seq, so neither silently overwrites the other.
CREATE TABLE IF NOT EXISTS workflow_ops (
  seq         INTEGER     PRIMARY KEY CHECK (seq > 0),
  user_id     TEXT        NOT NULL,
  user_name   TEXT        NOT NULL,
  role        TEXT        NOT NULL CHECK (role IN ('Contractor', 'Consultant')),
  op          JSONB       NOT NULL,
  at          TEXT        NOT NULL,
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- The workflow state that resulted from each change. The app reads the current state
-- from the latest row, so later changes to the rules cannot make old history unreadable.
-- Rows written before this column existed have none and are replayed instead.
ALTER TABLE workflow_ops ADD COLUMN IF NOT EXISTS state JSONB;

-- Project drawings, specifications and reports. The file is in R2; this is the register.
-- Rows are never changed or removed: a new revision of a sheet is a new row with the
-- same reference, and the newest one is current.
CREATE TABLE IF NOT EXISTS project_documents (
  id           TEXT        PRIMARY KEY,
  kind         TEXT        NOT NULL CHECK (kind IN ('drawing', 'specification', 'report', 'other')),
  title        TEXT        NOT NULL,
  reference    TEXT        NOT NULL DEFAULT '',
  revision     TEXT        NOT NULL DEFAULT '',
  file_key     TEXT        NOT NULL,
  file_name    TEXT        NOT NULL,
  size_bytes   BIGINT      NOT NULL,
  user_id      TEXT        NOT NULL,
  uploaded_by  TEXT        NOT NULL,
  role         TEXT        NOT NULL CHECK (role IN ('Contractor', 'Consultant')),
  uploaded_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS project_documents_ref_idx ON project_documents (kind, reference, uploaded_at);
-- A new revision says which document it replaces (set when the row is added; never changed).
ALTER TABLE project_documents ADD COLUMN IF NOT EXISTS replaces TEXT REFERENCES project_documents (id);

-- Which sheets and spec sections apply to an element (e.g. GY-192 -> A-301 detail 5, 04 43 00 3.4).
-- Append-only: removing a link adds a row to element_document_link_removals, so the record stays.
CREATE TABLE IF NOT EXISTS element_document_links (
  id           TEXT        PRIMARY KEY,
  element_id   TEXT        NOT NULL,
  document_id  TEXT        NOT NULL REFERENCES project_documents (id),
  detail       TEXT        NOT NULL DEFAULT '',
  user_id      TEXT        NOT NULL,
  added_by     TEXT        NOT NULL,
  role         TEXT        NOT NULL CHECK (role IN ('Contractor', 'Consultant')),
  added_at     TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS element_document_links_element_idx ON element_document_links (element_id);
CREATE TABLE IF NOT EXISTS element_document_link_removals (
  link_id      TEXT        PRIMARY KEY REFERENCES element_document_links (id),
  user_id      TEXT        NOT NULL,
  removed_by   TEXT        NOT NULL,
  role         TEXT        NOT NULL CHECK (role IN ('Contractor', 'Consultant')),
  removed_at   TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- The project map: areas (elevations, roofs, floors, zones), each drawn as a box on the key plan
-- and linked to the drawing that shows it. Layout settings, so they can be edited.
CREATE TABLE IF NOT EXISTS project_areas (
  code         TEXT        PRIMARY KEY,
  name         TEXT        NOT NULL,
  kind         TEXT        NOT NULL CHECK (kind IN ('elevation', 'roof', 'floor', 'zone', 'site')),
  box          JSONB,
  document_id  TEXT        REFERENCES project_documents (id),
  page         INTEGER     NOT NULL DEFAULT 1 CHECK (page >= 1),
  updated_by   TEXT        NOT NULL,
  role         TEXT        NOT NULL CHECK (role IN ('Contractor', 'Consultant')),
  updated_at   TIMESTAMPTZ NOT NULL DEFAULT now()
);
-- Crop views: the part of the sheet that shows this area, and a turn for drawings set sideways.
ALTER TABLE project_areas ADD COLUMN IF NOT EXISTS crop JSONB;
ALTER TABLE project_areas ADD COLUMN IF NOT EXISTS rotate INTEGER NOT NULL DEFAULT 0;
-- The consultant confirms which drawing (sheet, page and crop) is the primary one for documenting an area;
-- a set often shows the same elevation on several sheets. Changing the drawing clears the confirmation.
ALTER TABLE project_areas ADD COLUMN IF NOT EXISTS primary_by TEXT;
ALTER TABLE project_areas ADD COLUMN IF NOT EXISTS primary_at TIMESTAMPTZ;
CREATE TABLE IF NOT EXISTS project_settings (
  key          TEXT        PRIMARY KEY,
  value        JSONB       NOT NULL,
  updated_by   TEXT        NOT NULL,
  role         TEXT        NOT NULL CHECK (role IN ('Contractor', 'Consultant')),
  updated_at   TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- Where each element sits on its area's sheet (fractions of the whole sheet, 0–1, so a new crop
-- never moves it). Layout, so it can be moved.
CREATE TABLE IF NOT EXISTS element_positions (
  element_id   TEXT        PRIMARY KEY,
  area_code    TEXT        NOT NULL REFERENCES project_areas (code),
  x            REAL        NOT NULL CHECK (x >= 0 AND x <= 1),
  y            REAL        NOT NULL CHECK (y >= 0 AND y <= 1),
  updated_by   TEXT        NOT NULL,
  role         TEXT        NOT NULL CHECK (role IN ('Contractor', 'Consultant')),
  updated_at   TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- AI use: one row per request, for the monthly spending cap and a record of what was sent.
CREATE TABLE IF NOT EXISTS ai_usage (
  id            BIGSERIAL   PRIMARY KEY,
  purpose       TEXT        NOT NULL,
  element_id    TEXT,
  user_id       TEXT        NOT NULL,
  user_name     TEXT        NOT NULL,
  role          TEXT        NOT NULL CHECK (role IN ('Contractor', 'Consultant')),
  model         TEXT        NOT NULL,
  input_tokens  INTEGER     NOT NULL,
  output_tokens INTEGER     NOT NULL,
  cost_usd      NUMERIC(10,4) NOT NULL,
  at            TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- History is append-only: refuse any UPDATE, DELETE or TRUNCATE on the history tables.
-- The database owner can still remove these triggers. For a stronger guarantee,
-- connect the app with a database role that is not the owner (see README).
CREATE OR REPLACE FUNCTION asset_ledger_forbid_change() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION 'Asset Ledger history is append-only: % on % is not allowed', TG_OP, TG_TABLE_NAME;
END;
$$;

CREATE OR REPLACE TRIGGER audit_events_append_only
  BEFORE UPDATE OR DELETE ON audit_events FOR EACH ROW EXECUTE FUNCTION asset_ledger_forbid_change();
CREATE OR REPLACE TRIGGER audit_events_no_truncate
  BEFORE TRUNCATE ON audit_events FOR EACH STATEMENT EXECUTE FUNCTION asset_ledger_forbid_change();
CREATE OR REPLACE TRIGGER workflow_ops_append_only
  BEFORE UPDATE OR DELETE ON workflow_ops FOR EACH ROW EXECUTE FUNCTION asset_ledger_forbid_change();
CREATE OR REPLACE TRIGGER workflow_ops_no_truncate
  BEFORE TRUNCATE ON workflow_ops FOR EACH STATEMENT EXECUTE FUNCTION asset_ledger_forbid_change();
CREATE OR REPLACE TRIGGER project_documents_append_only
  BEFORE UPDATE OR DELETE ON project_documents FOR EACH ROW EXECUTE FUNCTION asset_ledger_forbid_change();
CREATE OR REPLACE TRIGGER project_documents_no_truncate
  BEFORE TRUNCATE ON project_documents FOR EACH STATEMENT EXECUTE FUNCTION asset_ledger_forbid_change();
CREATE OR REPLACE TRIGGER element_document_links_append_only
  BEFORE UPDATE OR DELETE ON element_document_links FOR EACH ROW EXECUTE FUNCTION asset_ledger_forbid_change();
CREATE OR REPLACE TRIGGER element_document_links_no_truncate
  BEFORE TRUNCATE ON element_document_links FOR EACH STATEMENT EXECUTE FUNCTION asset_ledger_forbid_change();
CREATE OR REPLACE TRIGGER element_document_link_removals_append_only
  BEFORE UPDATE OR DELETE ON element_document_link_removals FOR EACH ROW EXECUTE FUNCTION asset_ledger_forbid_change();
CREATE OR REPLACE TRIGGER element_document_link_removals_no_truncate
  BEFORE TRUNCATE ON element_document_link_removals FOR EACH STATEMENT EXECUTE FUNCTION asset_ledger_forbid_change();
