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
