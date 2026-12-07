-- 005_status_transition_guard.sql
-- Adds a DB-level trigger to enforce valid case status transitions for case officers.
-- Without this, any client (or a crafted API call) could jump a report from
-- 'Valid' directly to 'Closed', skipping mandatory police stages.

CREATE OR REPLACE FUNCTION enforce_status_transition()
RETURNS TRIGGER AS $$
BEGIN
  -- Only enforce when status actually changes
  IF NEW.status = OLD.status THEN
    RETURN NEW;
  END IF;

  -- Define allowed forward transitions
  IF OLD.status = 'Submitted' AND NEW.status = 'Under review' THEN
    RETURN NEW;
  ELSIF OLD.status = 'Under review' AND NEW.status IN ('Valid', 'Rejected') THEN
    RETURN NEW;
  ELSIF OLD.status = 'Rejected' AND NEW.status = 'Under review' THEN
    -- Allowed when an appeal is accepted and report is reopened
    RETURN NEW;
  ELSIF OLD.status = 'Valid' AND NEW.status = 'Forwarded to police' THEN
    RETURN NEW;
  ELSIF OLD.status = 'Forwarded to police' AND NEW.status IN ('Under investigation', 'Closed') THEN
    RETURN NEW;
  ELSIF OLD.status = 'Under investigation' AND NEW.status = 'Closed' THEN
    RETURN NEW;
  ELSE
    RAISE EXCEPTION
      'Invalid status transition: % -> %. Transition is not permitted.',
      OLD.status, NEW.status
      USING ERRCODE = 'P0001';
  END IF;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER trg_enforce_status_transition
BEFORE UPDATE OF status ON reports
FOR EACH ROW
EXECUTE FUNCTION enforce_status_transition();
