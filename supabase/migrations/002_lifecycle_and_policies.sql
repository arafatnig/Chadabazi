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
