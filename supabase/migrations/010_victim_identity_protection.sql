-- 010_victim_identity_protection.sql
-- Defense in depth: no staff role may read victim identity data.
-- The application server uses the service role, which bypasses RLS and is the
-- only path that may touch victim identity hashes or victim username fields.

-- identity_hashes holds HMAC hashes of victim email addresses. There are
-- intentionally zero RLS policies; revoke table privileges as well so a
-- browser-based anon/authenticated client cannot even attempt a select.
REVOKE ALL ON TABLE public.identity_hashes FROM anon, authenticated;
GRANT ALL ON TABLE public.identity_hashes TO service_role;
ALTER TABLE public.identity_hashes ENABLE ROW LEVEL SECURITY;

-- The previous system_admin policy allowed SELECT on every profile, including
-- victim rows with their username. Restrict direct staff profile access to
-- staff rows only. Victim account administration (blocks, strikes) continues
-- to run through the service-role API route, not the browser client.
DROP POLICY IF EXISTS "System Admin can view and manage profiles" ON public.profiles;

CREATE POLICY "System Admin can manage staff profiles"
  ON public.profiles FOR ALL TO authenticated
  USING (current_user_role() = 'system_admin' AND role <> 'victim')
  WITH CHECK (current_user_role() = 'system_admin' AND role <> 'victim');

-- Note: "Users can view their own profile" remains intact, and the service
-- role (used by /api/*) is not restricted by RLS. Evidence, reports, messages,
-- appeals and audit-log policies from 003 continue to enforce separation of
-- duties for the four staff roles.
