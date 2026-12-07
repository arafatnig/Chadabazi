-- 001_initial_schema.sql
-- Core normalized schema for the Anonymous Chadabazi Reporting Platform

CREATE EXTENSION IF NOT EXISTS "pgcrypto";

CREATE TYPE user_role AS ENUM (
  'victim',
  'evidence_reviewer',
  'urgency_reviewer',
  'case_officer',
  'system_admin'
);

CREATE TYPE account_status AS ENUM (
  'active',
  'warned',
  'suspended',
  'pending_block_review',
  'blocked'
);

CREATE TYPE report_status AS ENUM (
  'Submitted',
  'Under review',
  'Rejected',
  'Valid',
  'Forwarded to police',
  'Under investigation',
  'Closed'
);

CREATE TYPE review_decision AS ENUM ('pending', 'valid', 'rejected');
CREATE TYPE urgency_level AS ENUM ('Critical', 'High', 'Medium', 'Low');
CREATE TYPE appeal_status AS ENUM ('pending', 'accepted', 'rejected');

CREATE TABLE profiles (
  user_id UUID PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  pseudonym_id TEXT NOT NULL UNIQUE,
  role user_role NOT NULL DEFAULT 'victim',
  status account_status NOT NULL DEFAULT 'active',
  strike_count INTEGER NOT NULL DEFAULT 0 CHECK (strike_count >= 0),
  suspended_until TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE identity_hashes (
  user_id UUID PRIMARY KEY REFERENCES profiles(user_id) ON DELETE CASCADE,
  email_hash TEXT NOT NULL UNIQUE,
  blocked BOOLEAN NOT NULL DEFAULT FALSE
);

CREATE TABLE locations (
  location_id SERIAL PRIMARY KEY,
  parent_id INTEGER REFERENCES locations(location_id) ON DELETE CASCADE,
  name_en TEXT NOT NULL,
  name_bn TEXT NOT NULL,
  level TEXT NOT NULL CHECK (
    level IN ('division', 'district', 'upazila', 'union', 'village', 'thana', 'ward', 'area')
  ),
  area_type TEXT NOT NULL DEFAULT 'rural' CHECK (area_type IN ('rural', 'city_corp'))
);

CREATE TABLE reports (
  report_id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  victim_id UUID NOT NULL REFERENCES profiles(user_id) ON DELETE RESTRICT,
  location_id INTEGER NOT NULL REFERENCES locations(location_id) ON DELETE RESTRICT,
  chadabazi_type TEXT NOT NULL,
  amount_demanded NUMERIC(12, 2) CHECK (amount_demanded >= 0),
  incident_date DATE NOT NULL,
  description TEXT NOT NULL,
  accused_description TEXT,
  fast_track BOOLEAN NOT NULL DEFAULT FALSE,
  status report_status NOT NULL DEFAULT 'Submitted',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE evidence (
  evidence_id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  report_id UUID NOT NULL REFERENCES reports(report_id) ON DELETE CASCADE,
  storage_path TEXT NOT NULL,
  file_type TEXT NOT NULL CHECK (file_type IN ('photo', 'audio', 'video', 'document')),
  sha256 TEXT NOT NULL CHECK (length(sha256) = 64),
  verification_note TEXT,
  uploaded_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE evidence_reviews (
  review_id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  report_id UUID NOT NULL REFERENCES reports(report_id) ON DELETE CASCADE,
  reviewer_id UUID NOT NULL REFERENCES profiles(user_id) ON DELETE RESTRICT,
  decision review_decision NOT NULL DEFAULT 'pending',
  rejection_category TEXT CHECK (
    rejection_category IS NULL OR rejection_category IN (
      'insufficient_evidence',
      'corrupted_or_unreadable',
      'out_of_scope',
      'duplicate_report',
      'suspected_false'
    )
  ),
  reason TEXT,
  checklist JSONB NOT NULL DEFAULT '{}'::jsonb,
  reviewed_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (report_id, reviewer_id),
  CONSTRAINT rejection_requires_reason CHECK (
    decision <> 'rejected' OR (
      rejection_category IS NOT NULL AND reason IS NOT NULL AND length(trim(reason)) >= 10
    )
  )
);

CREATE TABLE urgency_assessments (
  assessment_id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  report_id UUID NOT NULL UNIQUE REFERENCES reports(report_id) ON DELETE CASCADE,
  reviewer_id UUID NOT NULL REFERENCES profiles(user_id) ON DELETE RESTRICT,
  level urgency_level NOT NULL,
  score INTEGER NOT NULL CHECK (score BETWEEN 1 AND 100),
  due_at TIMESTAMPTZ NOT NULL,
  note TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE case_updates (
  update_id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  report_id UUID NOT NULL REFERENCES reports(report_id) ON DELETE CASCADE,
  officer_id UUID NOT NULL REFERENCES profiles(user_id) ON DELETE RESTRICT,
  stage TEXT NOT NULL,
  expected_days INTEGER CHECK (expected_days >= 0),
  details TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE messages (
  message_id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  report_id UUID NOT NULL REFERENCES reports(report_id) ON DELETE CASCADE,
  sender_id UUID NOT NULL REFERENCES profiles(user_id) ON DELETE RESTRICT,
  body TEXT NOT NULL CHECK (length(trim(body)) > 0),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE appeals (
  appeal_id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  report_id UUID NOT NULL UNIQUE REFERENCES reports(report_id) ON DELETE CASCADE,
  reason TEXT NOT NULL CHECK (length(trim(reason)) >= 10),
  status appeal_status NOT NULL DEFAULT 'pending',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE audit_logs (
  log_id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  actor_id UUID NOT NULL REFERENCES profiles(user_id) ON DELETE RESTRICT,
  action TEXT NOT NULL,
  entity TEXT NOT NULL,
  entity_id TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX idx_locations_parent ON locations(parent_id);
CREATE INDEX idx_reports_victim_created ON reports(victim_id, created_at DESC);
CREATE INDEX idx_reports_status_fasttrack ON reports(status, fast_track DESC, created_at ASC);
CREATE INDEX idx_evidence_report ON evidence(report_id);
CREATE INDEX idx_reviews_reviewer_decision ON evidence_reviews(reviewer_id, decision);
CREATE INDEX idx_urgency_level_due ON urgency_assessments(level, due_at ASC);
CREATE INDEX idx_case_updates_report ON case_updates(report_id, created_at DESC);
CREATE INDEX idx_messages_report ON messages(report_id, created_at ASC);
