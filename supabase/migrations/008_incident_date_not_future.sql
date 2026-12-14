-- Defense in depth: reject future-dated incidents even for direct database writes.
-- NOT VALID means existing rows are grandfathered (no historical data is changed),
-- while every new insert/update is checked.
-- Comparison uses Bangladesh time so the database and the app agree on "today".
ALTER TABLE public.reports
  ADD CONSTRAINT reports_incident_date_not_future
  CHECK (incident_date <= (created_at AT TIME ZONE 'Asia/Dhaka')::date)
  NOT VALID;
