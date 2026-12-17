-- ============================================================================
-- ERRANDS — patch 001
--
-- Run this if you already applied ERRANDS-DATABASE.sql before this patch
-- existed. It is a small, safe, idempotent follow-up — no need to rerun the
-- whole setup.
--
-- What it does
--   The original migration revoked SELECT on profiles.phone / profiles.email
--   from `authenticated` but not from `anon`.
--
--   That is not a live leak: no policy currently lets `anon` read profiles, so
--   an anonymous request already gets zero rows back. It is defence in depth —
--   if an anon-readable policy is ever added to profiles (a public worker
--   directory, a marketing page), contact details would otherwise ride along
--   with it.
--
-- Safe to run more than once.
-- ============================================================================

revoke select (phone, email) on public.profiles from anon;

do $$
declare
  anon_can_read boolean;
begin
  select has_column_privilege('anon', 'public.profiles', 'phone', 'SELECT')
    into anon_can_read;

  if anon_can_read then
    raise warning 'anon still holds SELECT on profiles.phone';
  else
    raise notice 'OK: anon can no longer select profiles.phone / profiles.email';
  end if;
end $$;
