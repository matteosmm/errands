-- ============================================================================
-- ERRANDS — patch 003: admin sign-up
--
-- Run after 002_admin.sql. Safe to run more than once.
--
-- Adds an in-app path to register a staff account, gated by a code you set
-- here. Without a gate, anyone who installs the app could grant themselves the
-- ability to suspend accounts, delete errands, and read every user's phone,
-- email and ID documents — so the code is the thing standing between the app
-- store and your users' personal data. Treat it like a password.
-- ============================================================================

/* -------------------------------------------------------------------------- */
/* 1. Where the code lives                                                     */
/* -------------------------------------------------------------------------- */

create table if not exists public.admin_signup_codes (
  id uuid primary key default gen_random_uuid(),
  /** Never stored in the clear. */
  code_hash text not null,
  label text,
  is_active boolean not null default true,
  /** null = unlimited. Decremented on each successful use. */
  uses_remaining integer,
  expires_at timestamptz,
  created_at timestamptz not null default now()
);

alter table public.admin_signup_codes enable row level security;

-- No policies at all: not readable or writable from the API by anyone. Only the
-- SECURITY DEFINER function below touches it, and only ever to compare hashes.
revoke all on public.admin_signup_codes from anon, authenticated;

/* -------------------------------------------------------------------------- */
/* 2. Let the claim function past the role guard                               */
/* -------------------------------------------------------------------------- */

-- 002 blocks any role change arriving through the API. `claim_admin_role` is
-- the one sanctioned exception, so it sets a transaction-local flag the trigger
-- recognises. Nothing else can set it: `set_config(..., true)` is scoped to the
-- current transaction and the client has no way to call it.
create or replace function public.guard_role_change()
returns trigger
language plpgsql
as $$
begin
  if new.role is distinct from old.role
     and nullif(current_setting('request.jwt.claims', true), '') is not null
     and coalesce(current_setting('app.role_change_authorised', true), '') <> 'on'
  then
    raise exception
      'Roles are assigned in the backend only, not through the app.'
      using errcode = '42501';
  end if;
  return new;
end;
$$;

/* -------------------------------------------------------------------------- */
/* 3. Claiming the role                                                        */
/* -------------------------------------------------------------------------- */

/**
 * Promotes the *calling* account to staff when the code matches.
 *
 * Deliberately takes no user id: it can only ever act on `auth.uid()`, so a
 * leaked code cannot be used to promote somebody else, and it can never be used
 * to demote or alter another account.
 */
create or replace function public.claim_admin_role(p_code text)
returns public.profiles
language plpgsql
security definer
set search_path = public
as $$
declare
  me uuid := auth.uid();
  entry public.admin_signup_codes;
  result public.profiles;
begin
  if me is null then
    raise exception 'Not authenticated' using errcode = '42501';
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

  perform set_config('app.role_change_authorised', 'on', true);

  update public.profiles
  set role = 'admin'
  where id = me
  returning * into result;

  perform public.log_admin_action(
    'user_reinstated', me,
    'Staff account created via signup code',
    jsonb_build_object('code_label', entry.label)
  );

  return result;
end;
$$;

-- pgcrypto provides digest(); it is already enabled by 0001_init.sql.
create extension if not exists "pgcrypto";

/* -------------------------------------------------------------------------- */
/* 4. Issue a code                                                             */
/* -------------------------------------------------------------------------- */
--
-- Run this here, in the SQL editor, replacing the code with your own secret.
-- The plain text is never stored — keep a copy somewhere safe.
--
--   insert into public.admin_signup_codes (code_hash, label, uses_remaining)
--   values (
--     encode(digest('CHANGE-ME-TO-SOMETHING-LONG', 'sha256'), 'hex'),
--     'Founding team',
--     5                     -- null for unlimited
--   );
--
-- Add an expiry:
--   insert into public.admin_signup_codes (code_hash, label, uses_remaining, expires_at)
--   values (encode(digest('...', 'sha256'), 'hex'), 'Q3 moderators', 3, now() + interval '30 days');
--
-- Revoke every code immediately:
--   update public.admin_signup_codes set is_active = false;
--
-- See who holds staff access:
--   select id, full_name, email, role from public.profiles where role <> 'user';
--
-- Demote someone:
--   update public.profiles set role = 'user' where id = '<their-user-id>';
