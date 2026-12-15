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
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT reports_incident_date_not_future
    CHECK (incident_date <= (created_at AT TIME ZONE 'Asia/Dhaka')::date)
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

-- 002_lifecycle_and_policies.sql
-- Rate limiting, random double reviewer assignment, consensus lifecycle, and strike policy

CREATE OR REPLACE FUNCTION enforce_report_rate_limit()
RETURNS TRIGGER AS $$
DECLARE
  recent_count INTEGER;
  user_status account_status;
  user_suspended_until TIMESTAMPTZ;
BEGIN
  SELECT status, suspended_until
  INTO user_status, user_suspended_until
  FROM profiles
  WHERE user_id = NEW.victim_id;

  IF user_status IN ('blocked', 'pending_block_review') THEN
    RAISE EXCEPTION 'Account is restricted from submitting reports.';
  END IF;

  IF user_status = 'suspended' AND user_suspended_until IS NOT NULL AND user_suspended_until > NOW() THEN
    RAISE EXCEPTION 'Account is suspended until %.', user_suspended_until;
  END IF;

  SELECT COUNT(*)
  INTO recent_count
  FROM reports
  WHERE victim_id = NEW.victim_id
    AND created_at >= NOW() - INTERVAL '24 hours';

  IF recent_count >= 3 THEN
    RAISE EXCEPTION 'Rate limit exceeded: maximum 3 reports allowed per 24 hours.';
  END IF;

  RETURN NEW;
END;
$$ LANGUAGE plpgsql SECURITY DEFINER;

CREATE TRIGGER trg_enforce_report_rate_limit
BEFORE INSERT ON reports
FOR EACH ROW
EXECUTE FUNCTION enforce_report_rate_limit();

CREATE OR REPLACE FUNCTION assign_random_reviewers()
RETURNS TRIGGER AS $$
DECLARE
  assigned_count INTEGER := 0;
  rev_record RECORD;
BEGIN
  FOR rev_record IN
    SELECT user_id
    FROM profiles
    WHERE role = 'evidence_reviewer' AND status = 'active'
    ORDER BY RANDOM()
    LIMIT 2
  LOOP
    INSERT INTO evidence_reviews (report_id, reviewer_id, decision)
    VALUES (NEW.report_id, rev_record.user_id, 'pending')
    ON CONFLICT DO NOTHING;
    assigned_count := assigned_count + 1;
  END LOOP;

  IF assigned_count > 0 THEN
    UPDATE reports
    SET status = 'Under review'
    WHERE report_id = NEW.report_id;
  END IF;

  RETURN NEW;
END;
$$ LANGUAGE plpgsql SECURITY DEFINER;

CREATE TRIGGER trg_assign_random_reviewers
AFTER INSERT ON reports
FOR EACH ROW
EXECUTE FUNCTION assign_random_reviewers();

CREATE OR REPLACE FUNCTION handle_review_consensus_and_strikes()
RETURNS TRIGGER AS $$
DECLARE
  total_reviews INTEGER;
  completed_reviews INTEGER;
  valid_votes INTEGER;
  rejected_votes INTEGER;
  suspected_false_votes INTEGER;
  target_victim UUID;
  new_strikes INTEGER;
BEGIN
  IF NEW.decision = 'pending' THEN
    RETURN NEW;
  END IF;

  SELECT
    COUNT(*),
    COUNT(*) FILTER (WHERE decision <> 'pending'),
    COUNT(*) FILTER (WHERE decision = 'valid'),
    COUNT(*) FILTER (WHERE decision = 'rejected'),
    COUNT(*) FILTER (WHERE decision = 'rejected' AND rejection_category = 'suspected_false')
  INTO total_reviews, completed_reviews, valid_votes, rejected_votes, suspected_false_votes
  FROM evidence_reviews
  WHERE report_id = NEW.report_id;

  IF completed_reviews < GREATEST(total_reviews, 2) THEN
    RETURN NEW;
  END IF;

  SELECT victim_id INTO target_victim FROM reports WHERE report_id = NEW.report_id;

  IF valid_votes >= 2 THEN
    UPDATE reports SET status = 'Valid' WHERE report_id = NEW.report_id;
  ELSIF rejected_votes >= 1 THEN
    UPDATE reports SET status = 'Rejected' WHERE report_id = NEW.report_id;

    IF suspected_false_votes >= 1 THEN
      UPDATE profiles
      SET strike_count = strike_count + 1
      WHERE user_id = target_victim
      RETURNING strike_count INTO new_strikes;

      IF new_strikes = 1 THEN
        UPDATE profiles SET status = 'warned' WHERE user_id = target_victim;
      ELSIF new_strikes = 2 THEN
        UPDATE profiles
        SET status = 'suspended',
            suspended_until = NOW() + INTERVAL '30 days'
        WHERE user_id = target_victim;
      ELSIF new_strikes >= 3 THEN
        UPDATE profiles
        SET status = 'pending_block_review'
        WHERE user_id = target_victim;
      END IF;
    END IF;
  END IF;

  RETURN NEW;
END;
$$ LANGUAGE plpgsql SECURITY DEFINER;

CREATE TRIGGER trg_review_consensus_and_strikes
AFTER UPDATE OF decision ON evidence_reviews
FOR EACH ROW
WHEN (OLD.decision IS DISTINCT FROM NEW.decision)
EXECUTE FUNCTION handle_review_consensus_and_strikes();

CREATE OR REPLACE VIEW urgency_queue_view
WITH (security_invoker = true) AS
SELECT
  r.report_id,
  r.chadabazi_type,
  r.amount_demanded,
  r.incident_date,
  r.fast_track,
  r.status,
  r.created_at,
  ua.level AS urgency_level,
  ua.score,
  ua.due_at
FROM reports r
LEFT JOIN urgency_assessments ua ON ua.report_id = r.report_id
WHERE r.status IN ('Valid', 'Under review')
  AND (r.status = 'Valid' OR r.fast_track = TRUE)
ORDER BY
  r.fast_track DESC,
  CASE ua.level
    WHEN 'Critical' THEN 1
    WHEN 'High' THEN 2
    WHEN 'Medium' THEN 3
    WHEN 'Low' THEN 4
    ELSE 5
  END ASC,
  r.created_at ASC;

-- 5. Reopen report and reassign reviewers when System Admin accepts an appeal
CREATE OR REPLACE FUNCTION handle_accepted_appeal()
RETURNS TRIGGER AS $$
DECLARE
  rev_record RECORD;
BEGIN
  IF NEW.status = 'accepted' AND OLD.status IS DISTINCT FROM NEW.status THEN
    DELETE FROM evidence_reviews WHERE report_id = NEW.report_id;

    FOR rev_record IN
      SELECT user_id
      FROM profiles
      WHERE role = 'evidence_reviewer' AND status = 'active'
      ORDER BY RANDOM()
      LIMIT 2
    LOOP
      INSERT INTO evidence_reviews (report_id, reviewer_id, decision)
      VALUES (NEW.report_id, rev_record.user_id, 'pending')
      ON CONFLICT DO NOTHING;
    END LOOP;

    UPDATE reports
    SET status = 'Under review'
    WHERE report_id = NEW.report_id;
  END IF;

  RETURN NEW;
END;
$$ LANGUAGE plpgsql SECURITY DEFINER;

CREATE TRIGGER trg_reopen_report_on_accepted_appeal
AFTER UPDATE OF status ON appeals
FOR EACH ROW
EXECUTE FUNCTION handle_accepted_appeal();

-- 003_rls_and_security.sql
-- Row Level Security (RLS), role isolation, identity protection, and immutable audit logs

CREATE OR REPLACE FUNCTION public.current_user_role()
RETURNS user_role AS $$
  SELECT role FROM public.profiles WHERE user_id = auth.uid();
$$ LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public;

ALTER TABLE profiles ENABLE ROW LEVEL SECURITY;
ALTER TABLE identity_hashes ENABLE ROW LEVEL SECURITY;
ALTER TABLE locations ENABLE ROW LEVEL SECURITY;
ALTER TABLE reports ENABLE ROW LEVEL SECURITY;
ALTER TABLE evidence ENABLE ROW LEVEL SECURITY;
ALTER TABLE evidence_reviews ENABLE ROW LEVEL SECURITY;
ALTER TABLE urgency_assessments ENABLE ROW LEVEL SECURITY;
ALTER TABLE case_updates ENABLE ROW LEVEL SECURITY;
ALTER TABLE messages ENABLE ROW LEVEL SECURITY;
ALTER TABLE appeals ENABLE ROW LEVEL SECURITY;
ALTER TABLE audit_logs ENABLE ROW LEVEL SECURITY;

-- 1. identity_hashes (PRIVATE: zero client/staff policies => DENY ALL)

-- 2. profiles
CREATE POLICY "Users can view their own profile"
  ON profiles FOR SELECT
  USING (user_id = auth.uid());

CREATE POLICY "Users can create their own victim profile on first sign-in"
  ON profiles FOR INSERT
  WITH CHECK (
    user_id = auth.uid()
    AND role = 'victim'
    AND status = 'active'
    AND strike_count = 0
  );

CREATE POLICY "System Admin can view and manage profiles"
  ON profiles FOR ALL
  USING (current_user_role() = 'system_admin')
  WITH CHECK (current_user_role() = 'system_admin');

-- 3. locations
CREATE POLICY "Anyone authenticated can read locations"
  ON locations FOR SELECT
  TO authenticated
  USING (true);

CREATE POLICY "Only System Admin can modify locations"
  ON locations FOR ALL
  USING (current_user_role() = 'system_admin')
  WITH CHECK (current_user_role() = 'system_admin');

-- 4. reports
CREATE POLICY "Victims can insert their own reports"
  ON reports FOR INSERT
  WITH CHECK (
    victim_id = auth.uid()
    AND current_user_role() = 'victim'
  );

CREATE POLICY "Victims can view their own reports"
  ON reports FOR SELECT
  USING (victim_id = auth.uid());

CREATE POLICY "Evidence Reviewers can view assigned reports"
  ON reports FOR SELECT
  USING (
    current_user_role() = 'evidence_reviewer'
    AND EXISTS (
      SELECT 1 FROM evidence_reviews er
      WHERE er.report_id = reports.report_id
        AND er.reviewer_id = auth.uid()
    )
  );

CREATE POLICY "Urgency Reviewers can view Valid or fast-track reports"
  ON reports FOR SELECT
  USING (
    current_user_role() = 'urgency_reviewer'
    AND (status = 'Valid' OR fast_track = TRUE)
  );

CREATE POLICY "Case Officers can view and update actionable reports"
  ON reports FOR SELECT
  USING (
    current_user_role() = 'case_officer'
    AND status IN ('Valid', 'Forwarded to police', 'Under investigation', 'Closed')
  );

CREATE POLICY "Case Officers can update police stage status"
  ON reports FOR UPDATE
  USING (
    current_user_role() = 'case_officer'
    AND status IN ('Valid', 'Forwarded to police', 'Under investigation')
  )
  WITH CHECK (
    status IN ('Forwarded to police', 'Under investigation', 'Closed')
  );

CREATE POLICY "System Admin can view reports for abuse oversight"
  ON reports FOR SELECT
  USING (current_user_role() = 'system_admin');

-- 5. evidence
CREATE POLICY "Victims can view evidence on own reports"
  ON evidence FOR SELECT
  USING (
    EXISTS (
      SELECT 1 FROM reports r
      WHERE r.report_id = evidence.report_id AND r.victim_id = auth.uid()
    )
  );

CREATE POLICY "Assigned Evidence Reviewers can view evidence"
  ON evidence FOR SELECT
  USING (
    current_user_role() = 'evidence_reviewer'
    AND EXISTS (
      SELECT 1 FROM evidence_reviews er
      WHERE er.report_id = evidence.report_id AND er.reviewer_id = auth.uid()
    )
  );

CREATE POLICY "Urgency Reviewers and Case Officers can view valid evidence"
  ON evidence FOR SELECT
  USING (
    current_user_role() IN ('urgency_reviewer', 'case_officer')
    AND EXISTS (
      SELECT 1 FROM reports r
      WHERE r.report_id = evidence.report_id
        AND (r.status IN ('Valid', 'Forwarded to police', 'Under investigation', 'Closed') OR r.fast_track = TRUE)
    )
  );

-- 6. evidence_reviews
CREATE POLICY "Evidence Reviewers can view and submit own assigned reviews"
  ON evidence_reviews FOR SELECT
  USING (reviewer_id = auth.uid() AND current_user_role() = 'evidence_reviewer');

CREATE POLICY "Evidence Reviewers can update pending assigned reviews"
  ON evidence_reviews FOR UPDATE
  USING (reviewer_id = auth.uid() AND current_user_role() = 'evidence_reviewer' AND decision = 'pending')
  WITH CHECK (reviewer_id = auth.uid() AND decision IN ('valid', 'rejected'));

CREATE POLICY "Victims can read rejection reasons for their own rejected reports"
  ON evidence_reviews FOR SELECT
  USING (
    decision = 'rejected'
    AND EXISTS (
      SELECT 1 FROM reports r
      WHERE r.report_id = evidence_reviews.report_id AND r.victim_id = auth.uid()
    )
  );

-- 7. urgency_assessments
CREATE POLICY "Urgency Reviewers can manage urgency assessments"
  ON urgency_assessments FOR ALL
  USING (current_user_role() = 'urgency_reviewer')
  WITH CHECK (current_user_role() = 'urgency_reviewer' AND reviewer_id = auth.uid());

CREATE POLICY "Case Officers can view urgency assessments"
  ON urgency_assessments FOR SELECT
  USING (current_user_role() = 'case_officer');

-- 8. case_updates
CREATE POLICY "Case Officers can insert and view police updates"
  ON case_updates FOR ALL
  USING (current_user_role() = 'case_officer')
  WITH CHECK (current_user_role() = 'case_officer' AND officer_id = auth.uid());

CREATE POLICY "Victims can view police updates on own reports"
  ON case_updates FOR SELECT
  USING (
    EXISTS (
      SELECT 1 FROM reports r
      WHERE r.report_id = case_updates.report_id AND r.victim_id = auth.uid()
    )
  );

-- 9. messages
CREATE POLICY "Victims can read and send messages on own reports"
  ON messages FOR ALL
  USING (
    EXISTS (
      SELECT 1 FROM reports r
      WHERE r.report_id = messages.report_id AND r.victim_id = auth.uid()
    )
  )
  WITH CHECK (
    sender_id = auth.uid()
    AND EXISTS (
      SELECT 1 FROM reports r
      WHERE r.report_id = messages.report_id AND r.victim_id = auth.uid()
    )
  );

CREATE POLICY "Case Officers can read and send messages on valid reports"
  ON messages FOR ALL
  USING (current_user_role() = 'case_officer')
  WITH CHECK (current_user_role() = 'case_officer' AND sender_id = auth.uid());

-- 10. appeals
CREATE POLICY "Victims can create and view own appeals on rejected reports"
  ON appeals FOR ALL
  USING (
    EXISTS (
      SELECT 1 FROM reports r
      WHERE r.report_id = appeals.report_id AND r.victim_id = auth.uid()
    )
  )
  WITH CHECK (
    EXISTS (
      SELECT 1 FROM reports r
      WHERE r.report_id = appeals.report_id
        AND r.victim_id = auth.uid()
        AND r.status = 'Rejected'
    )
  );

CREATE POLICY "System Admin can view and resolve appeals"
  ON appeals FOR ALL
  USING (current_user_role() = 'system_admin')
  WITH CHECK (current_user_role() = 'system_admin');

-- 11. audit_logs (Immutable)
CREATE POLICY "Staff can insert own audit log entries"
  ON audit_logs FOR INSERT
  WITH CHECK (
    actor_id = auth.uid()
    AND current_user_role() IN ('evidence_reviewer', 'urgency_reviewer', 'case_officer', 'system_admin')
  );

CREATE POLICY "Only System Admin can read audit logs"
  ON audit_logs FOR SELECT
  USING (current_user_role() = 'system_admin');

CREATE OR REPLACE FUNCTION prevent_audit_log_mutation()
RETURNS TRIGGER AS $$
BEGIN
  RAISE EXCEPTION 'Audit logs are immutable and cannot be modified or deleted.';
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER trg_immutable_audit_logs
BEFORE UPDATE OR DELETE ON audit_logs
FOR EACH ROW
EXECUTE FUNCTION prevent_audit_log_mutation();

-- bd_locations.sql
-- Hierarchical Bangladesh location dataset (English & Bangla) supporting rural & city corporation paths

INSERT INTO locations (location_id, parent_id, name_en, name_bn, level, area_type) VALUES
(1, NULL, 'Dhaka', 'ঢাকা', 'division', 'rural'),
(2, NULL, 'Chattogram', 'চট্টগ্রাম', 'division', 'rural'),
(3, NULL, 'Rajshahi', 'রাজশাহী', 'division', 'rural'),
(4, NULL, 'Khulna', 'খুলনা', 'division', 'rural'),
(5, NULL, 'Sylhet', 'সিলেট', 'division', 'rural'),

(10, 1, 'Dhaka', 'ঢাকা', 'district', 'city_corp'),
(11, 1, 'Gazipur', 'গাজীপুর', 'district', 'rural'),
(12, 2, 'Chattogram', 'চট্টগ্রাম', 'district', 'city_corp'),
(13, 3, 'Rajshahi', 'রাজশাহী', 'district', 'rural'),

(100, 10, 'Uttara West Thana', 'উত্তরা পশ্চিম থানা', 'thana', 'city_corp'),
(101, 10, 'Uttara East Thana', 'উত্তরা পূর্ব থানা', 'thana', 'city_corp'),
(102, 10, 'Mirpur Model Thana', 'মিরপুর মডেল থানা', 'thana', 'city_corp'),
(103, 10, 'Dhanmondi Thana', 'ধানমন্ডি থানা', 'thana', 'city_corp'),

(1000, 100, 'Ward 01 (DNCC)', 'ওয়ার্ড ০১ (ডিএনসিসি)', 'ward', 'city_corp'),
(1001, 100, 'Ward 51 (DNCC)', 'ওয়ার্ড ৫১ (ডিএনসিসি)', 'ward', 'city_corp'),
(1002, 102, 'Ward 11 (DNCC)', 'ওয়ার্ড ১১ (ডিএনসিসি)', 'ward', 'city_corp'),
(1003, 103, 'Ward 15 (DSCC)', 'ওয়ার্ড ১৫ (ডিএসসিসি)', 'ward', 'city_corp'),

(10000, 1000, 'Sector 7', 'সেক্টর ৭', 'area', 'city_corp'),
(10001, 1000, 'Sector 10', 'সেক্টর ১০', 'area', 'city_corp'),
(10002, 1001, 'Sector 11', 'সেক্টর ১১', 'area', 'city_corp'),
(10003, 1001, 'Sector 13', 'সেক্টর ১৩', 'area', 'city_corp'),
(10004, 1002, 'Mirpur 10 Roundabout', 'মিরপুর ১০ গোলচত্বর', 'area', 'city_corp'),
(10005, 1003, 'Satmasjid Road', 'সাতমসজিদ রোড', 'area', 'city_corp'),

(200, 11, 'Sreepur', 'শ্রীপুর', 'upazila', 'rural'),
(201, 11, 'Gazipur Sadar', 'গাজীপুর সদর', 'upazila', 'rural'),

(2000, 200, 'Maona Union', 'মাওনা ইউনিয়ন', 'union', 'rural'),
(2001, 200, 'Telihati Union', 'তেলিহাটি ইউনিয়ন', 'union', 'rural'),

(20000, 2000, 'Maona Chowrasta', 'মাওনা চৌরাস্তা', 'village', 'rural'),
(20001, 2000, 'Barapa', 'বড়পা', 'village', 'rural'),
(20002, 2001, 'Mulaid', 'মুলাইদ', 'village', 'rural'),

(300, 12, 'Kotwali Thana', 'কোতোয়ালী থানা', 'thana', 'city_corp'),
(3000, 300, 'Ward 32 (CCC)', 'ওয়ার্ড ৩২ (চসিক)', 'ward', 'city_corp'),
(30000, 3000, 'Anderkilla', 'আন্দরকিল্লা', 'area', 'city_corp')
ON CONFLICT (location_id) DO NOTHING;

SELECT setval(
  pg_get_serial_sequence('locations', 'location_id'),
  COALESCE((SELECT MAX(location_id) FROM locations), 1)
);


-- =============================================================================
-- 004_add_case_code.sql — Human-readable case reference number
-- =============================================================================

ALTER TABLE reports ADD COLUMN IF NOT EXISTS case_code TEXT;

UPDATE reports
SET case_code = 'CHB-' || LPAD((EXTRACT(EPOCH FROM created_at)::BIGINT % 100000)::TEXT, 4, '0')
WHERE case_code IS NULL;

ALTER TABLE reports ALTER COLUMN case_code SET NOT NULL;

CREATE OR REPLACE FUNCTION generate_case_code()
RETURNS TRIGGER AS $$
DECLARE
  next_seq BIGINT;
BEGIN
  SELECT COALESCE(MAX(CAST(SUBSTRING(case_code FROM 5) AS BIGINT)), 1000) + 1
  INTO next_seq
  FROM reports;

  NEW.case_code := 'CHB-' || next_seq::TEXT;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER trg_generate_case_code
BEFORE INSERT ON reports
FOR EACH ROW
WHEN (NEW.case_code IS NULL OR NEW.case_code = '')
EXECUTE FUNCTION generate_case_code();

-- =============================================================================
-- 005_status_transition_guard.sql — Enforce valid case status transitions
-- =============================================================================

CREATE OR REPLACE FUNCTION enforce_status_transition()
RETURNS TRIGGER AS $$
BEGIN
  IF NEW.status = OLD.status THEN
    RETURN NEW;
  END IF;

  IF OLD.status = 'Submitted' AND NEW.status = 'Under review' THEN RETURN NEW;
  ELSIF OLD.status = 'Under review' AND NEW.status IN ('Valid', 'Rejected') THEN RETURN NEW;
  ELSIF OLD.status = 'Rejected' AND NEW.status = 'Under review' THEN RETURN NEW;
  ELSIF OLD.status = 'Valid' AND NEW.status = 'Forwarded to police' THEN RETURN NEW;
  ELSIF OLD.status = 'Forwarded to police' AND NEW.status IN ('Under investigation', 'Closed') THEN RETURN NEW;
  ELSIF OLD.status = 'Under investigation' AND NEW.status = 'Closed' THEN RETURN NEW;
  ELSE
    RAISE EXCEPTION 'Invalid status transition: % -> %.', OLD.status, NEW.status
      USING ERRCODE = 'P0001';
  END IF;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER trg_enforce_status_transition
BEFORE UPDATE OF status ON reports
FOR EACH ROW
EXECUTE FUNCTION enforce_status_transition();

-- =============================================================================
-- 006_add_username_to_profiles.sql — Anonymous login username on profiles
-- =============================================================================

ALTER TABLE profiles ADD COLUMN IF NOT EXISTS username TEXT UNIQUE;

-- =============================================================================
-- 007_schema_grants.sql — Table and sequence grants for Supabase roles
-- =============================================================================

GRANT USAGE ON SCHEMA public TO anon, authenticated, service_role;
GRANT ALL ON ALL TABLES IN SCHEMA public TO service_role;
GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA public TO authenticated;
GRANT SELECT ON locations TO anon;
GRANT USAGE, SELECT ON ALL SEQUENCES IN SCHEMA public TO anon, authenticated, service_role;


-- 009_session_and_rate_limits.sql
-- 1) Session versioning lets logout/password changes revoke existing cookies.
-- 2) A shared counter table backs login/OTP rate limits across all app instances.

ALTER TABLE public.profiles
  ADD COLUMN IF NOT EXISTS session_version INTEGER NOT NULL DEFAULT 0;

CREATE TABLE IF NOT EXISTS public.rate_limit_counters (
  key TEXT PRIMARY KEY,
  count INTEGER NOT NULL DEFAULT 0,
  reset_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  locked_until TIMESTAMPTZ
);
GRANT ALL ON public.rate_limit_counters TO service_role;
-- Server-only table: RLS enabled with no policies = deny anon/authenticated.
ALTER TABLE public.rate_limit_counters ENABLE ROW LEVEL SECURITY;

-- Increment/start a windowed counter. Returns whether the request is allowed.
CREATE OR REPLACE FUNCTION public.consume_rate_limit(
  p_key text, p_max integer, p_window_ms bigint
)
RETURNS TABLE(allowed boolean, retry_after_seconds integer)
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_count integer;
  v_reset timestamptz;
BEGIN
  INSERT INTO public.rate_limit_counters AS r (key, count, reset_at)
  VALUES (p_key, 1, NOW() + (p_window_ms::double precision / 1000.0) * INTERVAL '1 second')
  ON CONFLICT (key) DO UPDATE SET
    count = CASE WHEN r.reset_at <= NOW() THEN 1 ELSE r.count + 1 END,
    reset_at = CASE WHEN r.reset_at <= NOW()
      THEN NOW() + (p_window_ms::double precision / 1000.0) * INTERVAL '1 second'
      ELSE r.reset_at END,
    locked_until = NULL
  RETURNING r.count, r.reset_at INTO v_count, v_reset;

  allowed := v_count <= p_max;
  retry_after_seconds := CASE WHEN allowed THEN 0
    ELSE GREATEST(0, CEIL(EXTRACT(EPOCH FROM (v_reset - NOW()))))::integer END;
  RETURN NEXT;
END $$;

-- Non-mutating check used before OTP verification.
CREATE OR REPLACE FUNCTION public.check_rate_state(p_key text)
RETURNS TABLE(allowed boolean, retry_after_seconds integer)
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE v_reset timestamptz;
BEGIN
  SELECT reset_at INTO v_reset FROM public.rate_limit_counters WHERE key = p_key;
  IF v_reset IS NULL OR v_reset <= NOW() THEN
    RETURN QUERY SELECT true, 0;
  ELSE
    RETURN QUERY SELECT false,
      GREATEST(0, CEIL(EXTRACT(EPOCH FROM (v_reset - NOW()))))::integer;
  END IF;
END $$;

-- Failed OTP attempts: lock after p_max failures for p_lock_ms.
CREATE OR REPLACE FUNCTION public.record_otp_failure(
  p_key text, p_max integer, p_lock_ms bigint
)
RETURNS TABLE(locked boolean, retry_after_seconds integer)
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE v_count integer;
BEGIN
  INSERT INTO public.rate_limit_counters AS r (key, count, reset_at)
  VALUES (p_key, 1, NOW() + (p_lock_ms::double precision / 1000.0) * INTERVAL '1 second')
  ON CONFLICT (key) DO UPDATE SET count = r.count + 1
  RETURNING r.count INTO v_count;

  IF v_count >= p_max THEN
    UPDATE public.rate_limit_counters
      SET locked_until = NOW() + (p_lock_ms::double precision / 1000.0) * INTERVAL '1 second',
          reset_at = NOW() + (p_lock_ms::double precision / 1000.0) * INTERVAL '1 second',
          count = 0
      WHERE key = p_key;
    RETURN QUERY SELECT true, (p_lock_ms / 1000)::integer;
  ELSE
    RETURN QUERY SELECT false, 0;
  END IF;
END $$;

CREATE OR REPLACE FUNCTION public.clear_rate_limit(p_key text)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  DELETE FROM public.rate_limit_counters WHERE key = p_key;
END $$;

-- Only the server-side service role may use these functions.
REVOKE ALL ON FUNCTION public.consume_rate_limit(text, integer, bigint) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.check_rate_state(text) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.record_otp_failure(text, integer, bigint) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.clear_rate_limit(text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.consume_rate_limit(text, integer, bigint) TO service_role;
GRANT EXECUTE ON FUNCTION public.check_rate_state(text) TO service_role;
GRANT EXECUTE ON FUNCTION public.record_otp_failure(text, integer, bigint) TO service_role;
GRANT EXECUTE ON FUNCTION public.clear_rate_limit(text) TO service_role;

-- 010_victim_identity_protection.sql
-- Defense in depth: no staff role may read victim identity data.
REVOKE ALL ON TABLE public.identity_hashes FROM anon, authenticated;
GRANT ALL ON TABLE public.identity_hashes TO service_role;
ALTER TABLE public.identity_hashes ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "System Admin can view and manage profiles" ON public.profiles;
CREATE POLICY "System Admin can manage staff profiles"
  ON public.profiles FOR ALL TO authenticated
  USING (current_user_role() = 'system_admin' AND role <> 'victim')
  WITH CHECK (current_user_role() = 'system_admin' AND role <> 'victim');

