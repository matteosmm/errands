-- ============================================================================
-- ERRANDS — reset-public-schema.sql
--
--   ⚠  DESTRUCTIVE. READ THIS BEFORE RUNNING.
--
-- This DROPS the entire `public` schema and everything in it:
--
--     • every table from the previous version of the app
--     • every row in those tables
--     • every function, trigger, view and policy in `public`
--
-- It does NOT touch:
--
--     • auth.users — registered accounts survive
--     • storage buckets and their objects
--     • extensions
--
-- Run this ONLY when you have accepted losing the old app's data. If the
-- published version of Errands is still serving real users from this project,
-- point the new app at a fresh Supabase project instead and leave this alone.
--
-- Order of operations:
--     1. this file
--     2. complete-setup.sql
-- ============================================================================

-- Take a copy first. Nothing here can be undone.
--   Supabase Dashboard → Database → Backups
--   or: supabase db dump -f backup-before-reset.sql

drop schema if exists public cascade;
create schema public;

-- Restore the grants Supabase expects on a fresh project.
grant usage on schema public to postgres, anon, authenticated, service_role;
grant all on schema public to postgres, service_role;

alter default privileges in schema public
  grant all on tables to postgres, anon, authenticated, service_role;
alter default privileges in schema public
  grant all on functions to postgres, anon, authenticated, service_role;
alter default privileges in schema public
  grant all on sequences to postgres, anon, authenticated, service_role;

comment on schema public is 'standard public schema';

-- Old enum types live in public and were dropped with the schema, so
-- complete-setup.sql can now create its own cleanly.
