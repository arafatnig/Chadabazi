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
