-- ============================================================================
-- ERRANDS — patch 014: staff sign-up actually works on Supabase
--
-- Run after 013 (or on its own — it only replaces one function). Safe to run
-- more than once.
--
-- THE BUG
--
--   claim_admin_role() (patch 003) checks the staff code with pgcrypto's
--   digest(), but pins `search_path = public`. On Supabase, pgcrypto is
--   installed in the `extensions` schema, so inside the function digest() does
--   not exist and EVERY staff sign-up failed with "function digest(text,
--   unknown) does not exist" — which the app reported as "needs the latest
--   database update". Codes inserted from the SQL editor were fine (its search
--   path includes `extensions`); only redeeming them was broken.
--
-- THE FIX
--
--   The same function with `extensions` on its search path, so digest()
--   resolves wherever pgcrypto lives. It also marks the profile as set up:
--   staff go straight to the console instead of the member onboarding form.
-- ============================================================================

create extension if not exists pgcrypto with schema extensions;

create or replace function public.claim_admin_role(p_code text)
returns public.profiles
language plpgsql
security definer
set search_path = public, extensions
as $$
declare
  me uuid := auth.uid();
  entry public.admin_signup_codes;
  result public.profiles;
begin
  if me is null then
    raise exception 'Please sign in first, then enter your staff code.' using errcode = '42501';
  end if;
  if p_code is null or btrim(p_code) = '' then
    raise exception 'Enter your staff code.' using errcode = '22023';
  end if;

  select * into entry
  from public.admin_signup_codes c
  where c.is_active
    and c.code_hash = encode(digest(btrim(p_code), 'sha256'), 'hex')
    and (c.expires_at is null or c.expires_at > now())
    and (c.uses_remaining is null or c.uses_remaining > 0)
  limit 1
  for update;

  if not found then
    -- Same message whether the code is wrong, expired or spent, so the response
    -- cannot be used to probe which codes exist.
    raise exception 'That staff code is not valid.' using errcode = '42501';
  end if;

  if entry.uses_remaining is not null then
    update public.admin_signup_codes
    set uses_remaining = uses_remaining - 1
    where id = entry.id;
  end if;

  -- The sanctioned way past guard_role_change (patch 003).
  perform set_config('app.role_change_authorised', 'on', true);

  update public.profiles
  set role = 'admin',
      -- Staff work from the console; the member onboarding form is not for them.
      onboarding_completed = true
  where id = me
  returning * into result;

  if not found then
    raise exception 'Your profile is still being created. Wait a moment and try again.' using errcode = 'P0002';
  end if;

  perform public.log_admin_action(
    'user_reinstated', me,
    'Staff account created via signup code',
    jsonb_build_object('code_label', entry.label)
  );

  return result;
end;
$$;

revoke all on function public.claim_admin_role(text) from public, anon;
grant execute on function public.claim_admin_role(text) to authenticated;

/* -------------------------------------------------------------------------- */
-- Check the codes you have issued (hashes only — the codes themselves are
-- never stored):
--   select label, is_active, uses_remaining, expires_at from public.admin_signup_codes;
--
-- Issue a new code (keep the plain text somewhere safe):
--   insert into public.admin_signup_codes (code_hash, label, uses_remaining)
--   values (encode(extensions.digest('CHANGE-ME-TO-SOMETHING-LONG', 'sha256'), 'hex'), 'Founding team', 5);
--
-- Make an existing account staff directly (the SQL editor is not subject to
-- the role guard, which only blocks changes arriving through the app's API):
--   update public.profiles set role = 'admin', onboarding_completed = true where email = 'someone@example.com';
