-- ============================================================================
-- ERRANDS — 99_backfill_profiles.sql
--
-- `handle_new_user()` only fires on INSERT into auth.users, so accounts that
-- registered before this schema existed (or that survived a reset of the public
-- schema) would have no profile row and the app would bounce them straight back
-- to profile setup with nothing filled in.
--
-- This gives every existing auth user a profile. Idempotent.
-- ============================================================================

insert into public.profiles (id, full_name, email, phone, avatar_url)
select
  u.id,
  coalesce(u.raw_user_meta_data ->> 'full_name', ''),
  u.email,
  coalesce(u.raw_user_meta_data ->> 'phone', u.phone),
  u.raw_user_meta_data ->> 'avatar_url'
from auth.users u
on conflict (id) do nothing;
