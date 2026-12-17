-- ============================================================================
--
--   E R R A N D S  -  COMPLETE DATABASE
--
--   One file. Run it once, top to bottom, in the Supabase SQL editor.
--
-- ----------------------------------------------------------------------------
--
--   !! WARNING: THIS DROPS THE ENTIRE `public` SCHEMA FIRST. !!
--
--   It has to. This project still holds the previous version of the Errands
--   schema (profiles.phone_number, profiles.rating_average, job_applications,
--   a jobs table with no errand_id), and those tables cannot be reshaped into
--   the new ones in place.
--
--   DELETED:  every table, row, function, trigger, view and policy in `public`
--   KEPT:     auth.users (accounts survive), storage buckets and their files,
--             installed extensions
--
--   Take a backup first: Dashboard -> Database -> Backups.
--   If the published app still serves real users from this project, stop and
--   run this against a NEW Supabase project instead.
--
-- ----------------------------------------------------------------------------
--
--   HOW TO RUN
--     Supabase Dashboard -> SQL Editor -> New query -> paste all of this -> Run
--
--   AFTERWARDS
--     The Notices tab reports the object counts, and
--     `select * from public.categories` should return 16 rows.
--
--   Safe to run again later: it always rebuilds from scratch.
--
--   WHAT IT CREATES
--     19 tables      profiles, worker_profiles, categories, user_skills,
--                    errands, errand_images, applications, jobs, job_events,
--                    conversations, conversation_members, messages,
--                    saved_errands, ratings, notifications, push_tokens,
--                    payments, reports, verification_requests
--     1 view         reviews
--     4 buckets      avatars, errand-images, chat-images, verification
--     16 categories  delivery ... other
--     plus the job state machine, discovery RPCs and full Row Level Security
--
--   Generated from the files in supabase/. Edit those, not this.
-- ============================================================================


-- ####################################################################
-- ## STEP 0 - clear the old schema
-- ####################################################################

drop schema if exists public cascade;
create schema public;

-- Restore the grants a fresh Supabase project ships with.
grant usage on schema public to postgres, anon, authenticated, service_role;
grant all   on schema public to postgres, service_role;

alter default privileges in schema public
  grant all on tables to postgres, anon, authenticated, service_role;
alter default privileges in schema public
  grant all on functions to postgres, anon, authenticated, service_role;
alter default privileges in schema public
  grant all on sequences to postgres, anon, authenticated, service_role;

comment on schema public is 'standard public schema';



-- ####################################################################
-- ## STEP 1 - extensions, enums, tables, constraints, indexes
-- ####################################################################

-- ============================================================================
-- ERRANDS - 0001_init.sql
-- Extensions, enums, helper functions, tables, constraints and indexes.
-- ============================================================================

create extension if not exists "pgcrypto";
create extension if not exists "pg_trgm";

-- ----------------------------------------------------------------------------
-- Enums
-- ----------------------------------------------------------------------------

do $$ begin
  create type platform_role as enum ('user', 'moderator', 'admin');
exception when duplicate_object then null; end $$;

do $$ begin
  create type verification_status as enum ('unverified', 'pending', 'verified', 'rejected');
exception when duplicate_object then null; end $$;

-- The full errand/job lifecycle. Errands live in the first two states until a
-- worker is selected; from then on the errand mirrors the job status.
do $$ begin
  create type job_status as enum (
    'posted',
    'applications',
    'worker_selected',
    'accepted',
    'in_progress',
    'completed',
    'confirmed',
    'rated',
    'cancelled',
    'expired'
  );
exception when duplicate_object then null; end $$;

do $$ begin
  create type application_status as enum ('pending', 'accepted', 'rejected', 'withdrawn');
exception when duplicate_object then null; end $$;

do $$ begin
  create type availability_status as enum ('available', 'busy', 'unavailable');
exception when duplicate_object then null; end $$;

do $$ begin
  create type message_type as enum ('text', 'image', 'system');
exception when duplicate_object then null; end $$;

do $$ begin
  create type payment_status as enum ('pending', 'processing', 'successful', 'failed', 'refunded');
exception when duplicate_object then null; end $$;

do $$ begin
  create type payment_method as enum ('mobile_money', 'bank_transfer', 'card', 'cash');
exception when duplicate_object then null; end $$;

do $$ begin
  create type report_target as enum ('user', 'errand', 'message', 'review');
exception when duplicate_object then null; end $$;

do $$ begin
  create type report_reason as enum (
    'scam', 'fraud', 'harassment', 'inappropriate_content', 'spam', 'fake_account', 'other'
  );
exception when duplicate_object then null; end $$;

do $$ begin
  create type report_status as enum ('open', 'reviewing', 'resolved', 'dismissed');
exception when duplicate_object then null; end $$;

do $$ begin
  create type rating_role as enum ('client', 'worker');
exception when duplicate_object then null; end $$;

do $$ begin
  create type notification_type as enum (
    'application_received',
    'application_accepted',
    'application_rejected',
    'job_started',
    'job_completed',
    'job_confirmed',
    'message_received',
    'rating_received',
    'payment_update',
    'account_update',
    'system'
  );
exception when duplicate_object then null; end $$;

-- ----------------------------------------------------------------------------
-- Helper functions (no table dependencies)
-- ----------------------------------------------------------------------------

-- Great-circle distance in kilometres (haversine). Kept dependency-free so the
-- schema does not require PostGIS to be enabled on the project.
create or replace function public.distance_km(
  lat1 double precision,
  lon1 double precision,
  lat2 double precision,
  lon2 double precision
) returns double precision
language sql
immutable
parallel safe
as $$
  select case
    when lat1 is null or lon1 is null or lat2 is null or lon2 is null then null
    else 2 * 6371 * asin(least(1, sqrt(
      power(sin(radians(lat2 - lat1) / 2), 2) +
      cos(radians(lat1)) * cos(radians(lat2)) * power(sin(radians(lon2 - lon1) / 2), 2)
    )))
  end;
$$;

create or replace function public.set_updated_at()
returns trigger
language plpgsql
as $$
begin
  new.updated_at := now();
  return new;
end;
$$;

-- ----------------------------------------------------------------------------
-- profiles - one row per auth user
-- ----------------------------------------------------------------------------

create table if not exists public.profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  full_name text not null default '',
  phone text,
  email text,
  avatar_url text,
  bio text,
  city text,
  area text,
  latitude double precision,
  longitude double precision,
  role platform_role not null default 'user',
  verification_status verification_status not null default 'unverified',
  rating_avg numeric(3, 2) not null default 0,
  rating_count integer not null default 0,
  errands_posted integer not null default 0,
  jobs_completed integer not null default 0,
  is_suspended boolean not null default false,
  suspended_reason text,
  onboarding_completed boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint profiles_full_name_len check (char_length(full_name) <= 120),
  constraint profiles_bio_len check (bio is null or char_length(bio) <= 600),
  constraint profiles_rating_avg_range check (rating_avg >= 0 and rating_avg <= 5),
  constraint profiles_lat_range check (latitude is null or (latitude between -90 and 90)),
  constraint profiles_lng_range check (longitude is null or (longitude between -180 and 180))
);

create index if not exists profiles_city_idx on public.profiles (city);
create index if not exists profiles_location_idx on public.profiles (latitude, longitude);
create index if not exists profiles_name_trgm_idx on public.profiles using gin (full_name gin_trgm_ops);

drop trigger if exists profiles_set_updated_at on public.profiles;
create trigger profiles_set_updated_at
  before update on public.profiles
  for each row execute function public.set_updated_at();

-- Admin check used by RLS policies everywhere. SECURITY DEFINER so it can read
-- profiles without tripping the very policies that call it.
create or replace function public.is_admin(uid uuid default auth.uid())
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1 from public.profiles p
    where p.id = uid and p.role in ('admin', 'moderator')
  );
$$;

-- ----------------------------------------------------------------------------
-- categories
-- ----------------------------------------------------------------------------

create table if not exists public.categories (
  id uuid primary key default gen_random_uuid(),
  slug text not null unique,
  name text not null,
  description text,
  icon text not null default 'briefcase',
  color text not null default '#8BE04E',
  sort_order integer not null default 100,
  is_active boolean not null default true,
  created_at timestamptz not null default now()
);

create index if not exists categories_active_sort_idx on public.categories (is_active, sort_order);

-- ----------------------------------------------------------------------------
-- worker_profiles
-- ----------------------------------------------------------------------------

create table if not exists public.worker_profiles (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null unique references public.profiles(id) on delete cascade,
  headline text,
  description text,
  hourly_rate numeric(12, 2),
  min_price numeric(12, 2),
  currency char(3) not null default 'ZMW',
  availability availability_status not null default 'available',
  service_radius_km integer not null default 15,
  is_active boolean not null default true,
  completed_jobs integer not null default 0,
  response_rate numeric(5, 2) not null default 0,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint worker_headline_len check (headline is null or char_length(headline) <= 120),
  constraint worker_radius_range check (service_radius_km between 1 and 200),
  constraint worker_rate_positive check (hourly_rate is null or hourly_rate >= 0)
);

create index if not exists worker_profiles_active_idx on public.worker_profiles (is_active, availability);

drop trigger if exists worker_profiles_set_updated_at on public.worker_profiles;
create trigger worker_profiles_set_updated_at
  before update on public.worker_profiles
  for each row execute function public.set_updated_at();

-- ----------------------------------------------------------------------------
-- user_skills - many-to-many between users and categories
-- ----------------------------------------------------------------------------

create table if not exists public.user_skills (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles(id) on delete cascade,
  category_id uuid not null references public.categories(id) on delete cascade,
  years_experience integer not null default 0,
  created_at timestamptz not null default now(),
  unique (user_id, category_id),
  constraint user_skills_years_range check (years_experience between 0 and 60)
);

create index if not exists user_skills_category_idx on public.user_skills (category_id);

-- ----------------------------------------------------------------------------
-- errands
-- ----------------------------------------------------------------------------

create table if not exists public.errands (
  id uuid primary key default gen_random_uuid(),
  client_id uuid not null references public.profiles(id) on delete cascade,
  category_id uuid references public.categories(id) on delete set null,
  title text not null,
  description text not null,
  status job_status not null default 'posted',
  budget_amount numeric(12, 2),
  budget_min numeric(12, 2),
  budget_max numeric(12, 2),
  currency char(3) not null default 'ZMW',
  address_label text,
  city text,
  latitude double precision,
  longitude double precision,
  preferred_date date,
  preferred_time time,
  deadline timestamptz,
  is_urgent boolean not null default false,
  applications_count integer not null default 0,
  views_count integer not null default 0,
  published_at timestamptz not null default now(),
  cancelled_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint errands_title_len check (char_length(title) between 3 and 120),
  constraint errands_description_len check (char_length(description) between 10 and 4000),
  constraint errands_budget_positive check (budget_amount is null or budget_amount >= 0),
  constraint errands_budget_range check (
    budget_min is null or budget_max is null or budget_max >= budget_min
  ),
  constraint errands_lat_range check (latitude is null or (latitude between -90 and 90)),
  constraint errands_lng_range check (longitude is null or (longitude between -180 and 180))
);

create index if not exists errands_status_published_idx on public.errands (status, published_at desc);
create index if not exists errands_client_idx on public.errands (client_id, created_at desc);
create index if not exists errands_category_idx on public.errands (category_id, status);
create index if not exists errands_location_idx on public.errands (latitude, longitude);
create index if not exists errands_title_trgm_idx on public.errands using gin (title gin_trgm_ops);
create index if not exists errands_description_trgm_idx on public.errands using gin (description gin_trgm_ops);

drop trigger if exists errands_set_updated_at on public.errands;
create trigger errands_set_updated_at
  before update on public.errands
  for each row execute function public.set_updated_at();

-- ----------------------------------------------------------------------------
-- errand_images
-- ----------------------------------------------------------------------------

create table if not exists public.errand_images (
  id uuid primary key default gen_random_uuid(),
  errand_id uuid not null references public.errands(id) on delete cascade,
  storage_path text not null,
  public_url text not null,
  width integer,
  height integer,
  position integer not null default 0,
  created_at timestamptz not null default now()
);

create index if not exists errand_images_errand_idx on public.errand_images (errand_id, position);

-- ----------------------------------------------------------------------------
-- applications
-- ----------------------------------------------------------------------------

create table if not exists public.applications (
  id uuid primary key default gen_random_uuid(),
  errand_id uuid not null references public.errands(id) on delete cascade,
  worker_id uuid not null references public.profiles(id) on delete cascade,
  message text,
  proposed_price numeric(12, 2),
  currency char(3) not null default 'ZMW',
  status application_status not null default 'pending',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (errand_id, worker_id),
  constraint applications_message_len check (message is null or char_length(message) <= 1000),
  constraint applications_price_positive check (proposed_price is null or proposed_price >= 0)
);

create index if not exists applications_errand_status_idx on public.applications (errand_id, status);
create index if not exists applications_worker_idx on public.applications (worker_id, created_at desc);

drop trigger if exists applications_set_updated_at on public.applications;
create trigger applications_set_updated_at
  before update on public.applications
  for each row execute function public.set_updated_at();

-- ----------------------------------------------------------------------------
-- jobs - created when a client accepts an application
-- ----------------------------------------------------------------------------

create table if not exists public.jobs (
  id uuid primary key default gen_random_uuid(),
  errand_id uuid not null unique references public.errands(id) on delete cascade,
  application_id uuid references public.applications(id) on delete set null,
  client_id uuid not null references public.profiles(id) on delete cascade,
  worker_id uuid not null references public.profiles(id) on delete cascade,
  status job_status not null default 'worker_selected',
  agreed_price numeric(12, 2),
  currency char(3) not null default 'ZMW',
  accepted_at timestamptz,
  started_at timestamptz,
  completed_at timestamptz,
  confirmed_at timestamptz,
  cancelled_at timestamptz,
  cancelled_reason text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint jobs_distinct_parties check (client_id <> worker_id),
  constraint jobs_price_positive check (agreed_price is null or agreed_price >= 0)
);

create index if not exists jobs_client_idx on public.jobs (client_id, status);
create index if not exists jobs_worker_idx on public.jobs (worker_id, status);

drop trigger if exists jobs_set_updated_at on public.jobs;
create trigger jobs_set_updated_at
  before update on public.jobs
  for each row execute function public.set_updated_at();

-- Append-only audit trail of every lifecycle transition.
create table if not exists public.job_events (
  id uuid primary key default gen_random_uuid(),
  job_id uuid not null references public.jobs(id) on delete cascade,
  actor_id uuid references public.profiles(id) on delete set null,
  from_status job_status,
  to_status job_status not null,
  note text,
  created_at timestamptz not null default now()
);

create index if not exists job_events_job_idx on public.job_events (job_id, created_at desc);

-- ----------------------------------------------------------------------------
-- conversations / messages
-- ----------------------------------------------------------------------------

create table if not exists public.conversations (
  id uuid primary key default gen_random_uuid(),
  errand_id uuid references public.errands(id) on delete cascade,
  job_id uuid references public.jobs(id) on delete set null,
  created_by uuid not null references public.profiles(id) on delete cascade,
  last_message_at timestamptz not null default now(),
  last_message_preview text,
  created_at timestamptz not null default now()
);

create index if not exists conversations_errand_idx on public.conversations (errand_id);
create index if not exists conversations_recent_idx on public.conversations (last_message_at desc);

create table if not exists public.conversation_members (
  conversation_id uuid not null references public.conversations(id) on delete cascade,
  user_id uuid not null references public.profiles(id) on delete cascade,
  last_read_at timestamptz not null default to_timestamp(0),
  joined_at timestamptz not null default now(),
  primary key (conversation_id, user_id)
);

create index if not exists conversation_members_user_idx on public.conversation_members (user_id);

create table if not exists public.messages (
  id uuid primary key default gen_random_uuid(),
  conversation_id uuid not null references public.conversations(id) on delete cascade,
  sender_id uuid not null references public.profiles(id) on delete cascade,
  type message_type not null default 'text',
  body text,
  image_url text,
  created_at timestamptz not null default now(),
  edited_at timestamptz,
  deleted_at timestamptz,
  constraint messages_has_content check (
    (type = 'text' and body is not null and char_length(body) between 1 and 4000)
    or (type = 'image' and image_url is not null)
    or (type = 'system' and body is not null)
  )
);

create index if not exists messages_conversation_idx on public.messages (conversation_id, created_at desc);

-- ----------------------------------------------------------------------------
-- saved_errands
-- ----------------------------------------------------------------------------

create table if not exists public.saved_errands (
  user_id uuid not null references public.profiles(id) on delete cascade,
  errand_id uuid not null references public.errands(id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (user_id, errand_id)
);

create index if not exists saved_errands_user_idx on public.saved_errands (user_id, created_at desc);

-- ----------------------------------------------------------------------------
-- ratings (stars + optional written review)
-- ----------------------------------------------------------------------------

create table if not exists public.ratings (
  id uuid primary key default gen_random_uuid(),
  job_id uuid not null references public.jobs(id) on delete cascade,
  rater_id uuid not null references public.profiles(id) on delete cascade,
  ratee_id uuid not null references public.profiles(id) on delete cascade,
  rated_as rating_role not null,
  stars smallint not null,
  review text,
  created_at timestamptz not null default now(),
  unique (job_id, rater_id),
  constraint ratings_stars_range check (stars between 1 and 5),
  constraint ratings_distinct_parties check (rater_id <> ratee_id),
  constraint ratings_review_len check (review is null or char_length(review) <= 1500)
);

create index if not exists ratings_ratee_idx on public.ratings (ratee_id, created_at desc);

-- Written reviews are just ratings that carry text; exposed as a view so the
-- client can query them without duplicating storage.
create or replace view public.reviews as
  select id, job_id, rater_id, ratee_id, rated_as, stars, review, created_at
  from public.ratings
  where review is not null and char_length(btrim(review)) > 0;

-- ----------------------------------------------------------------------------
-- notifications / push tokens
-- ----------------------------------------------------------------------------

create table if not exists public.notifications (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles(id) on delete cascade,
  type notification_type not null,
  title text not null,
  body text,
  data jsonb not null default '{}'::jsonb,
  is_read boolean not null default false,
  created_at timestamptz not null default now()
);

create index if not exists notifications_user_idx on public.notifications (user_id, is_read, created_at desc);

create table if not exists public.push_tokens (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles(id) on delete cascade,
  token text not null unique,
  platform text not null default 'android',
  device_id text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists push_tokens_user_idx on public.push_tokens (user_id);

drop trigger if exists push_tokens_set_updated_at on public.push_tokens;
create trigger push_tokens_set_updated_at
  before update on public.push_tokens
  for each row execute function public.set_updated_at();

-- ----------------------------------------------------------------------------
-- payments - no raw card data is ever stored here
-- ----------------------------------------------------------------------------

create table if not exists public.payments (
  id uuid primary key default gen_random_uuid(),
  job_id uuid not null references public.jobs(id) on delete cascade,
  client_id uuid not null references public.profiles(id) on delete cascade,
  worker_id uuid not null references public.profiles(id) on delete cascade,
  amount numeric(12, 2) not null,
  currency char(3) not null default 'ZMW',
  provider text not null default 'mock',
  method payment_method not null default 'mobile_money',
  transaction_reference text,
  status payment_status not null default 'pending',
  failure_reason text,
  metadata jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint payments_amount_positive check (amount > 0)
);

create unique index if not exists payments_provider_ref_idx
  on public.payments (provider, transaction_reference)
  where transaction_reference is not null;
create index if not exists payments_job_idx on public.payments (job_id, created_at desc);
create index if not exists payments_client_idx on public.payments (client_id, status);

drop trigger if exists payments_set_updated_at on public.payments;
create trigger payments_set_updated_at
  before update on public.payments
  for each row execute function public.set_updated_at();

-- ----------------------------------------------------------------------------
-- reports / verification requests
-- ----------------------------------------------------------------------------

create table if not exists public.reports (
  id uuid primary key default gen_random_uuid(),
  reporter_id uuid not null references public.profiles(id) on delete cascade,
  target_type report_target not null,
  target_id uuid not null,
  reason report_reason not null,
  details text,
  status report_status not null default 'open',
  resolved_by uuid references public.profiles(id) on delete set null,
  resolved_at timestamptz,
  resolution_note text,
  created_at timestamptz not null default now(),
  constraint reports_details_len check (details is null or char_length(details) <= 2000)
);

create index if not exists reports_status_idx on public.reports (status, created_at desc);
create index if not exists reports_target_idx on public.reports (target_type, target_id);

create table if not exists public.verification_requests (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles(id) on delete cascade,
  document_type text not null,
  document_path text not null,
  selfie_path text,
  status verification_status not null default 'pending',
  reviewer_id uuid references public.profiles(id) on delete set null,
  reviewed_at timestamptz,
  notes text,
  created_at timestamptz not null default now()
);

create index if not exists verification_requests_user_idx on public.verification_requests (user_id, created_at desc);
create index if not exists verification_requests_status_idx on public.verification_requests (status, created_at desc);


-- ####################################################################
-- ## STEP 2 - job state machine, RPCs, triggers
-- ####################################################################

-- ============================================================================
-- ERRANDS - 0002_functions_triggers.sql
-- Business logic that must not be trusted to the client: the job state machine,
-- application acceptance, counters, conversations, ratings and search.
-- ============================================================================

-- ----------------------------------------------------------------------------
-- New auth user -> profile row
-- ----------------------------------------------------------------------------

create or replace function public.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  insert into public.profiles (id, full_name, email, phone, avatar_url)
  values (
    new.id,
    coalesce(new.raw_user_meta_data ->> 'full_name', ''),
    new.email,
    coalesce(new.raw_user_meta_data ->> 'phone', new.phone),
    new.raw_user_meta_data ->> 'avatar_url'
  )
  on conflict (id) do nothing;
  return new;
end;
$$;

drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function public.handle_new_user();

-- ----------------------------------------------------------------------------
-- Counters
-- ----------------------------------------------------------------------------

create or replace function public.sync_application_counters()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  target_errand uuid := coalesce(new.errand_id, old.errand_id);
  pending_count integer;
begin
  select count(*) into pending_count
  from public.applications
  where errand_id = target_errand and status = 'pending';

  update public.errands e
  set applications_count = pending_count,
      status = case
        when e.status = 'posted' and pending_count > 0 then 'applications'
        when e.status = 'applications' and pending_count = 0 then 'posted'
        else e.status
      end
  where e.id = target_errand;

  return null;
end;
$$;

drop trigger if exists applications_sync_counters on public.applications;
create trigger applications_sync_counters
  after insert or update of status or delete on public.applications
  for each row execute function public.sync_application_counters();

create or replace function public.increment_errands_posted()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  update public.profiles
  set errands_posted = errands_posted + 1
  where id = new.client_id;
  return new;
end;
$$;

drop trigger if exists errands_increment_posted on public.errands;
create trigger errands_increment_posted
  after insert on public.errands
  for each row execute function public.increment_errands_posted();

-- ----------------------------------------------------------------------------
-- Notification helper
-- ----------------------------------------------------------------------------

create or replace function public.push_notification(
  p_user_id uuid,
  p_type notification_type,
  p_title text,
  p_body text default null,
  p_data jsonb default '{}'::jsonb
) returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare
  new_id uuid;
begin
  insert into public.notifications (user_id, type, title, body, data)
  values (p_user_id, p_type, p_title, p_body, coalesce(p_data, '{}'::jsonb))
  returning id into new_id;
  return new_id;
end;
$$;

-- ----------------------------------------------------------------------------
-- Conversations
-- ----------------------------------------------------------------------------

create or replace function public.touch_conversation()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  update public.conversations
  set last_message_at = new.created_at,
      last_message_preview = case
        when new.type = 'image' then 'Photo'
        else left(coalesce(new.body, ''), 140)
      end
  where id = new.conversation_id;
  return new;
end;
$$;

drop trigger if exists messages_touch_conversation on public.messages;
create trigger messages_touch_conversation
  after insert on public.messages
  for each row execute function public.touch_conversation();

-- Returns the conversation between the caller and another user about an errand,
-- creating it (and both memberships) on first use.
create or replace function public.get_or_create_conversation(
  p_errand_id uuid,
  p_other_user_id uuid
) returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare
  me uuid := auth.uid();
  conv_id uuid;
begin
  if me is null then
    raise exception 'Not authenticated' using errcode = '42501';
  end if;
  if me = p_other_user_id then
    raise exception 'Cannot start a conversation with yourself' using errcode = '22023';
  end if;
  if not exists (select 1 from public.errands where id = p_errand_id) then
    raise exception 'Errand not found' using errcode = 'P0002';
  end if;

  select c.id into conv_id
  from public.conversations c
  join public.conversation_members m1 on m1.conversation_id = c.id and m1.user_id = me
  join public.conversation_members m2 on m2.conversation_id = c.id and m2.user_id = p_other_user_id
  where c.errand_id = p_errand_id
  limit 1;

  if conv_id is not null then
    return conv_id;
  end if;

  insert into public.conversations (errand_id, created_by)
  values (p_errand_id, me)
  returning id into conv_id;

  insert into public.conversation_members (conversation_id, user_id)
  values (conv_id, me), (conv_id, p_other_user_id)
  on conflict do nothing;

  return conv_id;
end;
$$;

create or replace function public.mark_conversation_read(p_conversation_id uuid)
returns void
language sql
security definer
set search_path = public
as $$
  update public.conversation_members
  set last_read_at = now()
  where conversation_id = p_conversation_id and user_id = auth.uid();
$$;

-- ----------------------------------------------------------------------------
-- Job state machine
-- ----------------------------------------------------------------------------

create or replace function public.is_valid_job_transition(
  p_from job_status,
  p_to job_status
) returns boolean
language sql
immutable
parallel safe
as $$
  select case p_from
    when 'posted'          then p_to in ('applications', 'cancelled', 'expired')
    when 'applications'    then p_to in ('posted', 'worker_selected', 'cancelled', 'expired')
    when 'worker_selected' then p_to in ('accepted', 'cancelled')
    when 'accepted'        then p_to in ('in_progress', 'cancelled')
    when 'in_progress'     then p_to in ('completed', 'cancelled')
    when 'completed'       then p_to in ('confirmed', 'in_progress')
    when 'confirmed'       then p_to in ('rated')
    else false
  end;
$$;

-- Guards direct UPDATEs on jobs so a compromised client cannot skip states.
create or replace function public.enforce_job_transition()
returns trigger
language plpgsql
as $$
begin
  if new.status is distinct from old.status
     and not public.is_valid_job_transition(old.status, new.status) then
    raise exception 'Illegal job transition % -> %', old.status, new.status
      using errcode = '23514';
  end if;
  return new;
end;
$$;

drop trigger if exists jobs_enforce_transition on public.jobs;
create trigger jobs_enforce_transition
  before update on public.jobs
  for each row execute function public.enforce_job_transition();

-- Keeps the parent errand's status in step with its job.
create or replace function public.mirror_errand_status()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if new.status is distinct from old.status then
    update public.errands set status = new.status where id = new.errand_id;

    insert into public.job_events (job_id, actor_id, from_status, to_status)
    values (new.id, auth.uid(), old.status, new.status);
  end if;
  return new;
end;
$$;

drop trigger if exists jobs_mirror_errand_status on public.jobs;
create trigger jobs_mirror_errand_status
  after update on public.jobs
  for each row execute function public.mirror_errand_status();

-- The only sanctioned way for the app to move a job forward. Validates both the
-- transition itself and whether the caller is allowed to make it.
create or replace function public.transition_job_status(
  p_job_id uuid,
  p_to job_status,
  p_note text default null
) returns public.jobs
language plpgsql
security definer
set search_path = public
as $$
declare
  me uuid := auth.uid();
  j public.jobs;
  actor_ok boolean;
  other_party uuid;
begin
  if me is null then
    raise exception 'Not authenticated' using errcode = '42501';
  end if;

  select * into j from public.jobs where id = p_job_id for update;
  if not found then
    raise exception 'Job not found' using errcode = 'P0002';
  end if;

  if me <> j.client_id and me <> j.worker_id then
    raise exception 'Not a participant of this job' using errcode = '42501';
  end if;

  if not public.is_valid_job_transition(j.status, p_to) then
    raise exception 'Illegal job transition % -> %', j.status, p_to using errcode = '23514';
  end if;

  actor_ok := case p_to
    when 'accepted'    then me = j.worker_id
    when 'in_progress' then me = j.worker_id
    when 'completed'   then me = j.worker_id
    when 'confirmed'   then me = j.client_id
    when 'cancelled'   then me in (j.client_id, j.worker_id)
    else false
  end;

  if not actor_ok then
    raise exception 'You are not allowed to move this job to %', p_to using errcode = '42501';
  end if;

  update public.jobs
  set status = p_to,
      accepted_at  = case when p_to = 'accepted'    then now() else accepted_at end,
      started_at   = case when p_to = 'in_progress' then now() else started_at end,
      completed_at = case when p_to = 'completed'   then now() else completed_at end,
      confirmed_at = case when p_to = 'confirmed'   then now() else confirmed_at end,
      cancelled_at = case when p_to = 'cancelled'   then now() else cancelled_at end,
      cancelled_reason = case when p_to = 'cancelled' then p_note else cancelled_reason end
  where id = p_job_id
  returning * into j;

  other_party := case when me = j.client_id then j.worker_id else j.client_id end;

  perform public.push_notification(
    other_party,
    case p_to
      when 'in_progress' then 'job_started'::notification_type
      when 'completed'   then 'job_completed'::notification_type
      when 'confirmed'   then 'job_confirmed'::notification_type
      else 'system'::notification_type
    end,
    case p_to
      when 'accepted'    then 'Job accepted'
      when 'in_progress' then 'Work has started'
      when 'completed'   then 'Job marked as completed'
      when 'confirmed'   then 'Completion confirmed'
      when 'cancelled'   then 'Job cancelled'
      else 'Job updated'
    end,
    p_note,
    jsonb_build_object('job_id', j.id, 'errand_id', j.errand_id, 'status', p_to)
  );

  if p_to = 'confirmed' then
    update public.profiles set jobs_completed = jobs_completed + 1 where id = j.worker_id;
    update public.worker_profiles set completed_jobs = completed_jobs + 1 where user_id = j.worker_id;
  end if;

  return j;
end;
$$;

-- ----------------------------------------------------------------------------
-- Accepting an application: creates the job, closes rival applications, opens
-- the conversation and notifies everyone. All-or-nothing.
-- ----------------------------------------------------------------------------

create or replace function public.accept_application(p_application_id uuid)
returns public.jobs
language plpgsql
security definer
set search_path = public
as $$
declare
  me uuid := auth.uid();
  app public.applications;
  errand public.errands;
  new_job public.jobs;
  conv_id uuid;
  rejected record;
begin
  if me is null then
    raise exception 'Not authenticated' using errcode = '42501';
  end if;

  select * into app from public.applications where id = p_application_id for update;
  if not found then
    raise exception 'Application not found' using errcode = 'P0002';
  end if;

  select * into errand from public.errands where id = app.errand_id for update;
  if errand.client_id <> me then
    raise exception 'Only the errand owner can accept applications' using errcode = '42501';
  end if;
  if errand.status not in ('posted', 'applications') then
    raise exception 'This errand is no longer accepting workers' using errcode = '23514';
  end if;
  if app.status <> 'pending' then
    raise exception 'Application is not pending' using errcode = '23514';
  end if;

  update public.applications set status = 'accepted' where id = app.id;

  insert into public.jobs (errand_id, application_id, client_id, worker_id, agreed_price, currency)
  values (
    errand.id,
    app.id,
    errand.client_id,
    app.worker_id,
    coalesce(app.proposed_price, errand.budget_amount),
    errand.currency
  )
  returning * into new_job;

  update public.errands set status = 'worker_selected' where id = errand.id;

  insert into public.job_events (job_id, actor_id, from_status, to_status, note)
  values (new_job.id, me, errand.status, 'worker_selected', 'Worker selected');

  for rejected in
    update public.applications
    set status = 'rejected'
    where errand_id = errand.id and id <> app.id and status = 'pending'
    returning worker_id
  loop
    perform public.push_notification(
      rejected.worker_id,
      'application_rejected',
      'Application not selected',
      errand.title,
      jsonb_build_object('errand_id', errand.id)
    );
  end loop;

  select c.id into conv_id
  from public.conversations c
  join public.conversation_members m1 on m1.conversation_id = c.id and m1.user_id = errand.client_id
  join public.conversation_members m2 on m2.conversation_id = c.id and m2.user_id = app.worker_id
  where c.errand_id = errand.id
  limit 1;

  if conv_id is null then
    insert into public.conversations (errand_id, job_id, created_by)
    values (errand.id, new_job.id, me)
    returning id into conv_id;

    insert into public.conversation_members (conversation_id, user_id)
    values (conv_id, errand.client_id), (conv_id, app.worker_id)
    on conflict do nothing;
  else
    update public.conversations set job_id = new_job.id where id = conv_id;
  end if;

  insert into public.messages (conversation_id, sender_id, type, body)
  values (conv_id, me, 'system', 'Worker selected for this errand.');

  perform public.push_notification(
    app.worker_id,
    'application_accepted',
    'You got the job!',
    errand.title,
    jsonb_build_object('errand_id', errand.id, 'job_id', new_job.id, 'conversation_id', conv_id)
  );

  return new_job;
end;
$$;

-- Applying is a plain insert, but the notification to the client is not
-- something the applicant should be able to forge, so it happens in a trigger.
create or replace function public.notify_new_application()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  errand public.errands;
  worker_name text;
begin
  select * into errand from public.errands where id = new.errand_id;
  select full_name into worker_name from public.profiles where id = new.worker_id;

  perform public.push_notification(
    errand.client_id,
    'application_received',
    'New application',
    coalesce(worker_name, 'Someone') || ' applied to "' || errand.title || '"',
    jsonb_build_object('errand_id', errand.id, 'application_id', new.id)
  );
  return new;
end;
$$;

drop trigger if exists applications_notify_client on public.applications;
create trigger applications_notify_client
  after insert on public.applications
  for each row execute function public.notify_new_application();

-- ----------------------------------------------------------------------------
-- Ratings
-- ----------------------------------------------------------------------------

create or replace function public.sync_rating_aggregates()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  target uuid := coalesce(new.ratee_id, old.ratee_id);
begin
  update public.profiles p
  set rating_avg = coalesce(agg.avg_stars, 0),
      rating_count = coalesce(agg.total, 0)
  from (
    select avg(stars)::numeric(3, 2) as avg_stars, count(*) as total
    from public.ratings where ratee_id = target
  ) agg
  where p.id = target;
  return null;
end;
$$;

drop trigger if exists ratings_sync_aggregates on public.ratings;
create trigger ratings_sync_aggregates
  after insert or update or delete on public.ratings
  for each row execute function public.sync_rating_aggregates();

create or replace function public.submit_rating(
  p_job_id uuid,
  p_stars smallint,
  p_review text default null
) returns public.ratings
language plpgsql
security definer
set search_path = public
as $$
declare
  me uuid := auth.uid();
  j public.jobs;
  result public.ratings;
  ratee uuid;
  as_role rating_role;
  both_rated boolean;
begin
  if me is null then
    raise exception 'Not authenticated' using errcode = '42501';
  end if;
  if p_stars is null or p_stars < 1 or p_stars > 5 then
    raise exception 'Rating must be between 1 and 5' using errcode = '23514';
  end if;

  select * into j from public.jobs where id = p_job_id;
  if not found then
    raise exception 'Job not found' using errcode = 'P0002';
  end if;
  if j.status not in ('confirmed', 'rated') then
    raise exception 'You can only rate a confirmed job' using errcode = '23514';
  end if;

  if me = j.client_id then
    ratee := j.worker_id;
    as_role := 'worker';
  elsif me = j.worker_id then
    ratee := j.client_id;
    as_role := 'client';
  else
    raise exception 'Not a participant of this job' using errcode = '42501';
  end if;

  if exists (select 1 from public.ratings where job_id = p_job_id and rater_id = me) then
    raise exception 'You have already rated this job' using errcode = '23505';
  end if;

  insert into public.ratings (job_id, rater_id, ratee_id, rated_as, stars, review)
  values (p_job_id, me, ratee, as_role, p_stars, nullif(btrim(coalesce(p_review, '')), ''))
  returning * into result;

  perform public.push_notification(
    ratee,
    'rating_received',
    'You received a rating',
    p_stars || ' star' || case when p_stars = 1 then '' else 's' end,
    jsonb_build_object('job_id', p_job_id)
  );

  select count(*) = 2 into both_rated from public.ratings where job_id = p_job_id;
  if both_rated and j.status = 'confirmed' then
    update public.jobs set status = 'rated' where id = p_job_id;
  end if;

  return result;
end;
$$;

-- ----------------------------------------------------------------------------
-- Discovery / search
-- ----------------------------------------------------------------------------

create or replace function public.nearby_errands(
  p_lat double precision default null,
  p_lng double precision default null,
  p_radius_km double precision default 50,
  p_category_ids uuid[] default null,
  p_search text default null,
  p_min_budget numeric default null,
  p_max_budget numeric default null,
  p_limit integer default 20,
  p_offset integer default 0
) returns table (
  id uuid,
  client_id uuid,
  category_id uuid,
  title text,
  description text,
  status job_status,
  budget_amount numeric,
  currency char(3),
  address_label text,
  city text,
  latitude double precision,
  longitude double precision,
  is_urgent boolean,
  applications_count integer,
  deadline timestamptz,
  published_at timestamptz,
  distance_km double precision,
  client_name text,
  client_avatar text,
  client_rating numeric,
  client_rating_count integer,
  category_slug text,
  category_name text,
  cover_image text
)
language sql
stable
security definer
set search_path = public
as $$
  select
    e.id,
    e.client_id,
    e.category_id,
    e.title,
    e.description,
    e.status,
    e.budget_amount,
    e.currency,
    e.address_label,
    e.city,
    e.latitude,
    e.longitude,
    e.is_urgent,
    e.applications_count,
    e.deadline,
    e.published_at,
    public.distance_km(p_lat, p_lng, e.latitude, e.longitude) as distance_km,
    p.full_name as client_name,
    p.avatar_url as client_avatar,
    p.rating_avg as client_rating,
    p.rating_count as client_rating_count,
    c.slug as category_slug,
    c.name as category_name,
    (
      select img.public_url from public.errand_images img
      where img.errand_id = e.id order by img.position limit 1
    ) as cover_image
  from public.errands e
  join public.profiles p on p.id = e.client_id
  left join public.categories c on c.id = e.category_id
  where e.status in ('posted', 'applications')
    and (p_category_ids is null or e.category_id = any (p_category_ids))
    and (p_min_budget is null or coalesce(e.budget_amount, e.budget_max, 0) >= p_min_budget)
    and (p_max_budget is null or coalesce(e.budget_amount, e.budget_min, 0) <= p_max_budget)
    and (
      p_search is null or btrim(p_search) = ''
      or e.title ilike '%' || p_search || '%'
      or e.description ilike '%' || p_search || '%'
      or c.name ilike '%' || p_search || '%'
      or e.city ilike '%' || p_search || '%'
    )
    and (
      p_lat is null or p_lng is null or e.latitude is null or e.longitude is null
      or public.distance_km(p_lat, p_lng, e.latitude, e.longitude) <= p_radius_km
    )
  order by
    -- Pinned errands first; unpinned ones have a null distance (patch 017).
    public.distance_km(p_lat, p_lng, e.latitude, e.longitude) nulls last,
    e.published_at desc
  limit greatest(1, least(coalesce(p_limit, 20), 50))
  offset greatest(0, coalesce(p_offset, 0));
$$;

create or replace function public.search_workers(
  p_lat double precision default null,
  p_lng double precision default null,
  p_radius_km double precision default 50,
  p_category_ids uuid[] default null,
  p_search text default null,
  p_min_rating numeric default null,
  p_verified_only boolean default false,
  p_availability availability_status default null,
  p_limit integer default 20,
  p_offset integer default 0
) returns table (
  user_id uuid,
  full_name text,
  avatar_url text,
  headline text,
  description text,
  city text,
  rating_avg numeric,
  rating_count integer,
  completed_jobs integer,
  hourly_rate numeric,
  availability availability_status,
  verification_status verification_status,
  distance_km double precision,
  skills text[]
)
language sql
stable
security definer
set search_path = public
as $$
  select
    p.id as user_id,
    p.full_name,
    p.avatar_url,
    w.headline,
    w.description,
    p.city,
    p.rating_avg,
    p.rating_count,
    w.completed_jobs,
    w.hourly_rate,
    w.availability,
    p.verification_status,
    public.distance_km(p_lat, p_lng, p.latitude, p.longitude) as distance_km,
    coalesce(
      array(
        select c.name from public.user_skills us
        join public.categories c on c.id = us.category_id
        where us.user_id = p.id order by c.sort_order limit 6
      ),
      array[]::text[]
    ) as skills
  from public.worker_profiles w
  join public.profiles p on p.id = w.user_id
  where w.is_active
    and not p.is_suspended
    and (p_availability is null or w.availability = p_availability)
    and (p_min_rating is null or p.rating_avg >= p_min_rating)
    and (not p_verified_only or p.verification_status = 'verified')
    and (
      p_category_ids is null
      or exists (
        select 1 from public.user_skills us
        where us.user_id = p.id and us.category_id = any (p_category_ids)
      )
    )
    and (
      p_search is null or btrim(p_search) = ''
      or p.full_name ilike '%' || p_search || '%'
      or coalesce(w.headline, '') ilike '%' || p_search || '%'
      or coalesce(w.description, '') ilike '%' || p_search || '%'
    )
    and (
      p_lat is null or p_lng is null or p.latitude is null or p.longitude is null
      or public.distance_km(p_lat, p_lng, p.latitude, p.longitude) <= p_radius_km
    )
  order by
    public.distance_km(p_lat, p_lng, p.latitude, p.longitude) nulls last,
    p.rating_avg desc,
    w.completed_jobs desc
  limit greatest(1, least(coalesce(p_limit, 20), 50))
  offset greatest(0, coalesce(p_offset, 0));
$$;

create or replace function public.increment_errand_views(p_errand_id uuid)
returns void
language sql
security definer
set search_path = public
as $$
  update public.errands set views_count = views_count + 1 where id = p_errand_id;
$$;

-- ----------------------------------------------------------------------------
-- Admin statistics (guarded inside the function, not just by RLS)
-- ----------------------------------------------------------------------------

create or replace function public.admin_platform_stats()
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
begin
  if not public.is_admin() then
    raise exception 'Admin privileges required' using errcode = '42501';
  end if;

  return jsonb_build_object(
    'users', (select count(*) from public.profiles),
    'workers', (select count(*) from public.worker_profiles where is_active),
    'errands_open', (select count(*) from public.errands where status in ('posted', 'applications')),
    'jobs_active', (select count(*) from public.jobs where status in ('worker_selected', 'accepted', 'in_progress')),
    'jobs_completed', (select count(*) from public.jobs where status in ('confirmed', 'rated')),
    'reports_open', (select count(*) from public.reports where status = 'open'),
    'verifications_pending', (select count(*) from public.verification_requests where status = 'pending'),
    'payment_volume', (select coalesce(sum(amount), 0) from public.payments where status = 'successful')
  );
end;
$$;


-- ####################################################################
-- ## STEP 3 - RLS, column privileges, admin RPCs, realtime
-- ####################################################################

-- ============================================================================
-- ERRANDS - 0003_rls.sql
-- Row Level Security, column privileges and the RPCs that replace the writes
-- those privileges take away.
-- ============================================================================

alter table public.profiles              enable row level security;
alter table public.worker_profiles       enable row level security;
alter table public.categories            enable row level security;
alter table public.user_skills           enable row level security;
alter table public.errands               enable row level security;
alter table public.errand_images         enable row level security;
alter table public.applications          enable row level security;
alter table public.jobs                  enable row level security;
alter table public.job_events            enable row level security;
alter table public.conversations         enable row level security;
alter table public.conversation_members  enable row level security;
alter table public.messages              enable row level security;
alter table public.saved_errands         enable row level security;
alter table public.ratings               enable row level security;
alter table public.notifications         enable row level security;
alter table public.push_tokens           enable row level security;
alter table public.payments              enable row level security;
alter table public.reports               enable row level security;
alter table public.verification_requests enable row level security;

-- ----------------------------------------------------------------------------
-- Recursion breakers
--
-- Any policy that needs to look at another table must do it through a SECURITY
-- DEFINER function. A plain subquery would itself be filtered by that table's
-- policy, and where two tables refer to each other - errands asking about
-- applications while applications asks about errands - Postgres recurses until
-- it aborts with "infinite recursion detected in policy".
--
-- These run as the owner, so their reads skip RLS, and each answers only a
-- yes/no question about the current caller. Nothing is widened.
-- ----------------------------------------------------------------------------

create or replace function public.owns_errand(p_errand_id uuid, p_user_id uuid default auth.uid())
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1 from public.errands e
    where e.id = p_errand_id and e.client_id = p_user_id
  );
$$;

create or replace function public.has_application_for(p_errand_id uuid, p_user_id uuid default auth.uid())
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1 from public.applications a
    where a.errand_id = p_errand_id and a.worker_id = p_user_id
  );
$$;

create or replace function public.is_job_worker_for(p_errand_id uuid, p_user_id uuid default auth.uid())
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1 from public.jobs j
    where j.errand_id = p_errand_id and j.worker_id = p_user_id
  );
$$;

create or replace function public.errand_accepts_applications(p_errand_id uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1 from public.errands e
    where e.id = p_errand_id
      and e.status in ('posted', 'applications')
      and e.client_id <> auth.uid()
  );
$$;

-- Mirrors errands_select_visible, for tables that hang off an errand.
create or replace function public.can_see_errand(p_errand_id uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1 from public.errands e
    where e.id = p_errand_id
      and (
        e.status in ('posted', 'applications')
        or e.client_id = auth.uid()
        or exists (select 1 from public.jobs j where j.errand_id = e.id and j.worker_id = auth.uid())
        or exists (select 1 from public.applications a where a.errand_id = e.id and a.worker_id = auth.uid())
      )
  );
$$;

create or replace function public.account_is_suspended(p_user_id uuid default auth.uid())
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select coalesce(
    (select p.is_suspended from public.profiles p where p.id = p_user_id),
    false
  );
$$;

-- ----------------------------------------------------------------------------
-- profiles
-- ----------------------------------------------------------------------------

drop policy if exists profiles_select_all on public.profiles;
create policy profiles_select_all on public.profiles
  for select to authenticated
  using (true);

drop policy if exists profiles_insert_self on public.profiles;
create policy profiles_insert_self on public.profiles
  for insert to authenticated
  with check (id = auth.uid());

drop policy if exists profiles_update_self on public.profiles;
create policy profiles_update_self on public.profiles
  for update to authenticated
  using (id = auth.uid() or public.is_admin())
  with check (id = auth.uid() or public.is_admin());

-- Contact details and moderation flags are not part of the public row. Column
-- privileges do what RLS cannot: hide individual columns.
--
-- Revoked from anon as well as authenticated. Today no policy lets anon read
-- profiles at all, so this changes nothing - but it means a future anon-facing
-- policy (a public worker directory, a web landing page) cannot accidentally
-- start handing out phone numbers and email addresses.
revoke select (phone, email) on public.profiles from authenticated, anon;
revoke update (
  role, verification_status, rating_avg, rating_count,
  errands_posted, jobs_completed, is_suspended, suspended_reason
) on public.profiles from authenticated;

-- Self-service read of the caller's own complete row.
create or replace function public.my_profile()
returns public.profiles
language sql
stable
security definer
set search_path = public
as $$
  select * from public.profiles where id = auth.uid();
$$;

-- Counterparties on a shared job or conversation may see each other's contacts.
create or replace function public.contact_info(p_user_id uuid)
returns table (phone text, email text)
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  me uuid := auth.uid();
begin
  if me is null then
    raise exception 'Not authenticated' using errcode = '42501';
  end if;

  if me <> p_user_id
     and not public.is_admin()
     and not exists (
       select 1 from public.jobs j
       where (j.client_id = me and j.worker_id = p_user_id)
          or (j.worker_id = me and j.client_id = p_user_id)
     )
     and not exists (
       select 1
       from public.conversation_members a
       join public.conversation_members b on b.conversation_id = a.conversation_id
       where a.user_id = me and b.user_id = p_user_id
     )
  then
    raise exception 'Not allowed to view these contact details' using errcode = '42501';
  end if;

  return query
    select p.phone, p.email from public.profiles p where p.id = p_user_id;
end;
$$;

-- ----------------------------------------------------------------------------
-- worker_profiles / user_skills / categories
-- ----------------------------------------------------------------------------

drop policy if exists worker_profiles_select_all on public.worker_profiles;
create policy worker_profiles_select_all on public.worker_profiles
  for select to authenticated using (true);

drop policy if exists worker_profiles_write_self on public.worker_profiles;
create policy worker_profiles_write_self on public.worker_profiles
  for all to authenticated
  using (user_id = auth.uid() or public.is_admin())
  with check (user_id = auth.uid() or public.is_admin());

revoke update (completed_jobs, response_rate) on public.worker_profiles from authenticated;

drop policy if exists user_skills_select_all on public.user_skills;
create policy user_skills_select_all on public.user_skills
  for select to authenticated using (true);

drop policy if exists user_skills_write_self on public.user_skills;
create policy user_skills_write_self on public.user_skills
  for all to authenticated
  using (user_id = auth.uid())
  with check (user_id = auth.uid());

drop policy if exists categories_select_all on public.categories;
create policy categories_select_all on public.categories
  for select to authenticated, anon using (true);

drop policy if exists categories_admin_write on public.categories;
create policy categories_admin_write on public.categories
  for all to authenticated
  using (public.is_admin()) with check (public.is_admin());

-- ----------------------------------------------------------------------------
-- errands / errand_images
-- ----------------------------------------------------------------------------

drop policy if exists errands_select_visible on public.errands;
create policy errands_select_visible on public.errands
  for select to authenticated
  using (
    status in ('posted', 'applications')
    or client_id = auth.uid()
    or public.is_job_worker_for(id)
    or public.has_application_for(id)
    or public.is_admin()
  );

drop policy if exists errands_insert_own on public.errands;
create policy errands_insert_own on public.errands
  for insert to authenticated
  with check (client_id = auth.uid() and not public.account_is_suspended());

drop policy if exists errands_update_own on public.errands;
create policy errands_update_own on public.errands
  for update to authenticated
  using (client_id = auth.uid() or public.is_admin())
  with check (client_id = auth.uid() or public.is_admin());

drop policy if exists errands_delete_own on public.errands;
create policy errands_delete_own on public.errands
  for delete to authenticated
  using ((client_id = auth.uid() and status in ('posted', 'applications')) or public.is_admin());

-- Lifecycle columns are owned by the state machine, not by the client.
revoke update (
  status, client_id, applications_count, views_count, published_at, cancelled_at
) on public.errands from authenticated;

create or replace function public.cancel_errand(p_errand_id uuid, p_reason text default null)
returns public.errands
language plpgsql
security definer
set search_path = public
as $$
declare
  e public.errands;
begin
  select * into e from public.errands where id = p_errand_id for update;
  if not found then
    raise exception 'Errand not found' using errcode = 'P0002';
  end if;
  if e.client_id <> auth.uid() and not public.is_admin() then
    raise exception 'Only the owner can cancel this errand' using errcode = '42501';
  end if;
  if e.status in ('confirmed', 'rated', 'cancelled') then
    raise exception 'This errand can no longer be cancelled' using errcode = '23514';
  end if;

  update public.jobs set status = 'cancelled', cancelled_at = now(), cancelled_reason = p_reason
  where errand_id = p_errand_id and status not in ('confirmed', 'rated', 'cancelled');

  update public.applications set status = 'rejected'
  where errand_id = p_errand_id and status = 'pending';

  update public.errands
  set status = 'cancelled', cancelled_at = now()
  where id = p_errand_id
  returning * into e;

  return e;
end;
$$;

drop policy if exists errand_images_select on public.errand_images;
create policy errand_images_select on public.errand_images
  for select to authenticated
  using (public.can_see_errand(errand_id));

drop policy if exists errand_images_write_owner on public.errand_images;
create policy errand_images_write_owner on public.errand_images
  for all to authenticated
  using (public.owns_errand(errand_id))
  with check (public.owns_errand(errand_id));

-- ----------------------------------------------------------------------------
-- applications
-- ----------------------------------------------------------------------------

drop policy if exists applications_select_involved on public.applications;
create policy applications_select_involved on public.applications
  for select to authenticated
  using (
    worker_id = auth.uid()
    or public.owns_errand(errand_id)
    or public.is_admin()
  );

drop policy if exists applications_insert_worker on public.applications;
create policy applications_insert_worker on public.applications
  for insert to authenticated
  with check (
    worker_id = auth.uid()
    and public.errand_accepts_applications(errand_id)
    and not public.account_is_suspended()
  );

drop policy if exists applications_update_worker on public.applications;
create policy applications_update_worker on public.applications
  for update to authenticated
  using (worker_id = auth.uid() and status = 'pending')
  with check (worker_id = auth.uid());

revoke update (status, errand_id, worker_id) on public.applications from authenticated;

create or replace function public.withdraw_application(p_application_id uuid)
returns public.applications
language plpgsql
security definer
set search_path = public
as $$
declare
  a public.applications;
begin
  select * into a from public.applications where id = p_application_id for update;
  if not found then
    raise exception 'Application not found' using errcode = 'P0002';
  end if;
  if a.worker_id <> auth.uid() then
    raise exception 'Not your application' using errcode = '42501';
  end if;
  if a.status <> 'pending' then
    raise exception 'Only pending applications can be withdrawn' using errcode = '23514';
  end if;

  update public.applications set status = 'withdrawn' where id = p_application_id
  returning * into a;
  return a;
end;
$$;

-- ----------------------------------------------------------------------------
-- jobs / job_events - read-only to clients; writes go through
-- transition_job_status() and accept_application().
-- ----------------------------------------------------------------------------

drop policy if exists jobs_select_participants on public.jobs;
create policy jobs_select_participants on public.jobs
  for select to authenticated
  using (client_id = auth.uid() or worker_id = auth.uid() or public.is_admin());

drop policy if exists jobs_admin_write on public.jobs;
create policy jobs_admin_write on public.jobs
  for all to authenticated
  using (public.is_admin()) with check (public.is_admin());

drop policy if exists job_events_select_participants on public.job_events;
create policy job_events_select_participants on public.job_events
  for select to authenticated
  using (exists (
    select 1 from public.jobs j
    where j.id = job_id and (j.client_id = auth.uid() or j.worker_id = auth.uid() or public.is_admin())
  ));

-- ----------------------------------------------------------------------------
-- conversations / members / messages
-- ----------------------------------------------------------------------------

-- SECURITY DEFINER lookup avoids the recursive policy problem where the
-- conversation_members policy would need to query conversation_members.
create or replace function public.is_conversation_member(p_conversation_id uuid, p_user_id uuid default auth.uid())
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1 from public.conversation_members m
    where m.conversation_id = p_conversation_id and m.user_id = p_user_id
  );
$$;

drop policy if exists conversations_select_members on public.conversations;
create policy conversations_select_members on public.conversations
  for select to authenticated
  using (public.is_conversation_member(id) or public.is_admin());

drop policy if exists conversation_members_select on public.conversation_members;
create policy conversation_members_select on public.conversation_members
  for select to authenticated
  using (public.is_conversation_member(conversation_id) or public.is_admin());

drop policy if exists conversation_members_update_self on public.conversation_members;
create policy conversation_members_update_self on public.conversation_members
  for update to authenticated
  using (user_id = auth.uid()) with check (user_id = auth.uid());

drop policy if exists messages_select_members on public.messages;
create policy messages_select_members on public.messages
  for select to authenticated
  using (public.is_conversation_member(conversation_id) or public.is_admin());

drop policy if exists messages_insert_members on public.messages;
create policy messages_insert_members on public.messages
  for insert to authenticated
  with check (
    sender_id = auth.uid()
    and type <> 'system'
    and public.is_conversation_member(conversation_id)
    and not public.account_is_suspended()
  );

drop policy if exists messages_update_own on public.messages;
create policy messages_update_own on public.messages
  for update to authenticated
  using (sender_id = auth.uid()) with check (sender_id = auth.uid());

revoke update (conversation_id, sender_id, type, created_at) on public.messages from authenticated;

-- ----------------------------------------------------------------------------
-- saved_errands
-- ----------------------------------------------------------------------------

drop policy if exists saved_errands_own on public.saved_errands;
create policy saved_errands_own on public.saved_errands
  for all to authenticated
  using (user_id = auth.uid()) with check (user_id = auth.uid());

-- ----------------------------------------------------------------------------
-- ratings - inserted only through submit_rating()
-- ----------------------------------------------------------------------------

drop policy if exists ratings_select_all on public.ratings;
create policy ratings_select_all on public.ratings
  for select to authenticated using (true);

drop policy if exists ratings_admin_write on public.ratings;
create policy ratings_admin_write on public.ratings
  for all to authenticated
  using (public.is_admin()) with check (public.is_admin());

-- ----------------------------------------------------------------------------
-- notifications / push tokens
-- ----------------------------------------------------------------------------

drop policy if exists notifications_select_own on public.notifications;
create policy notifications_select_own on public.notifications
  for select to authenticated using (user_id = auth.uid());

drop policy if exists notifications_update_own on public.notifications;
create policy notifications_update_own on public.notifications
  for update to authenticated
  using (user_id = auth.uid()) with check (user_id = auth.uid());

drop policy if exists notifications_delete_own on public.notifications;
create policy notifications_delete_own on public.notifications
  for delete to authenticated using (user_id = auth.uid());

drop policy if exists push_tokens_own on public.push_tokens;
create policy push_tokens_own on public.push_tokens
  for all to authenticated
  using (user_id = auth.uid()) with check (user_id = auth.uid());

-- ----------------------------------------------------------------------------
-- payments - visible to the two parties, written only by trusted code
-- ----------------------------------------------------------------------------

drop policy if exists payments_select_parties on public.payments;
create policy payments_select_parties on public.payments
  for select to authenticated
  using (client_id = auth.uid() or worker_id = auth.uid() or public.is_admin());

drop policy if exists payments_admin_write on public.payments;
create policy payments_admin_write on public.payments
  for all to authenticated
  using (public.is_admin()) with check (public.is_admin());

-- Creates the ledger row a provider adapter (or Edge Function) later settles.
create or replace function public.create_payment_intent(
  p_job_id uuid,
  p_method payment_method,
  p_provider text default 'mock',
  p_amount numeric default null
) returns public.payments
language plpgsql
security definer
set search_path = public
as $$
declare
  j public.jobs;
  p public.payments;
begin
  select * into j from public.jobs where id = p_job_id;
  if not found then
    raise exception 'Job not found' using errcode = 'P0002';
  end if;
  if j.client_id <> auth.uid() then
    raise exception 'Only the client can pay for this job' using errcode = '42501';
  end if;
  if coalesce(p_amount, j.agreed_price) is null then
    raise exception 'No amount agreed for this job' using errcode = '23514';
  end if;

  insert into public.payments (job_id, client_id, worker_id, amount, currency, provider, method)
  values (
    j.id, j.client_id, j.worker_id,
    coalesce(p_amount, j.agreed_price), j.currency, p_provider, p_method
  )
  returning * into p;

  return p;
end;
$$;

-- ----------------------------------------------------------------------------
-- reports / verification requests
-- ----------------------------------------------------------------------------

drop policy if exists reports_insert_self on public.reports;
create policy reports_insert_self on public.reports
  for insert to authenticated with check (reporter_id = auth.uid());

drop policy if exists reports_select_own on public.reports;
create policy reports_select_own on public.reports
  for select to authenticated
  using (reporter_id = auth.uid() or public.is_admin());

drop policy if exists reports_admin_update on public.reports;
create policy reports_admin_update on public.reports
  for update to authenticated
  using (public.is_admin()) with check (public.is_admin());

drop policy if exists verification_select_own on public.verification_requests;
create policy verification_select_own on public.verification_requests
  for select to authenticated
  using (user_id = auth.uid() or public.is_admin());

drop policy if exists verification_insert_own on public.verification_requests;
create policy verification_insert_own on public.verification_requests
  for insert to authenticated
  with check (user_id = auth.uid() and status = 'pending');

drop policy if exists verification_admin_update on public.verification_requests;
create policy verification_admin_update on public.verification_requests
  for update to authenticated
  using (public.is_admin()) with check (public.is_admin());

-- Verification is granted by staff, never self-asserted.
create or replace function public.admin_review_verification(
  p_request_id uuid,
  p_status verification_status,
  p_notes text default null
) returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  target uuid;
begin
  if not public.is_admin() then
    raise exception 'Admin privileges required' using errcode = '42501';
  end if;
  if p_status not in ('verified', 'rejected', 'pending') then
    raise exception 'Invalid verification status' using errcode = '23514';
  end if;

  update public.verification_requests
  set status = p_status, reviewer_id = auth.uid(), reviewed_at = now(), notes = p_notes
  where id = p_request_id
  returning user_id into target;

  if target is null then
    raise exception 'Verification request not found' using errcode = 'P0002';
  end if;

  update public.profiles set verification_status = p_status where id = target;

  perform public.push_notification(
    target, 'account_update',
    case p_status when 'verified' then 'You are now verified' else 'Verification update' end,
    p_notes, jsonb_build_object('status', p_status)
  );
end;
$$;

create or replace function public.admin_set_suspended(
  p_user_id uuid,
  p_suspended boolean,
  p_reason text default null
) returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  if not public.is_admin() then
    raise exception 'Admin privileges required' using errcode = '42501';
  end if;
  update public.profiles
  set is_suspended = p_suspended, suspended_reason = case when p_suspended then p_reason else null end
  where id = p_user_id;
end;
$$;

-- ----------------------------------------------------------------------------
-- Realtime
-- ----------------------------------------------------------------------------

do $$ begin
  alter publication supabase_realtime add table public.messages;
exception when duplicate_object then null; end $$;

do $$ begin
  alter publication supabase_realtime add table public.notifications;
exception when duplicate_object then null; end $$;

do $$ begin
  alter publication supabase_realtime add table public.applications;
exception when duplicate_object then null; end $$;

do $$ begin
  alter publication supabase_realtime add table public.jobs;
exception when duplicate_object then null; end $$;

do $$ begin
  alter publication supabase_realtime add table public.conversations;
exception when duplicate_object then null; end $$;


-- ####################################################################
-- ## STEP 4 - storage buckets and policies
-- ####################################################################

-- ============================================================================
-- ERRANDS - 0004_storage.sql
-- Buckets and storage policies. Every object is keyed by "<user_id>/<file>" so
-- ownership can be derived from the path.
-- ============================================================================

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values
  ('avatars',       'avatars',       true,  5 * 1024 * 1024,  array['image/jpeg', 'image/png', 'image/webp']),
  ('errand-images', 'errand-images', true,  8 * 1024 * 1024,  array['image/jpeg', 'image/png', 'image/webp']),
  ('chat-images',   'chat-images',   false, 8 * 1024 * 1024,  array['image/jpeg', 'image/png', 'image/webp']),
  ('verification',  'verification',  false, 10 * 1024 * 1024, array['image/jpeg', 'image/png', 'application/pdf'])
on conflict (id) do update
  set public = excluded.public,
      file_size_limit = excluded.file_size_limit,
      allowed_mime_types = excluded.allowed_mime_types;

-- ----------------------------------------------------------------------------
-- avatars (public read, owner write)
-- ----------------------------------------------------------------------------

drop policy if exists "avatars are publicly readable" on storage.objects;
create policy "avatars are publicly readable" on storage.objects
  for select to public
  using (bucket_id = 'avatars');

drop policy if exists "users manage their own avatar" on storage.objects;
create policy "users manage their own avatar" on storage.objects
  for all to authenticated
  using (bucket_id = 'avatars' and (storage.foldername(name))[1] = auth.uid()::text)
  with check (bucket_id = 'avatars' and (storage.foldername(name))[1] = auth.uid()::text);

-- ----------------------------------------------------------------------------
-- errand-images (public read, owner write)
-- ----------------------------------------------------------------------------

drop policy if exists "errand images are publicly readable" on storage.objects;
create policy "errand images are publicly readable" on storage.objects
  for select to public
  using (bucket_id = 'errand-images');

drop policy if exists "users manage their own errand images" on storage.objects;
create policy "users manage their own errand images" on storage.objects
  for all to authenticated
  using (bucket_id = 'errand-images' and (storage.foldername(name))[1] = auth.uid()::text)
  with check (bucket_id = 'errand-images' and (storage.foldername(name))[1] = auth.uid()::text);

-- ----------------------------------------------------------------------------
-- chat-images (private: uploader writes, conversation members read)
-- Path convention: "<conversation_id>/<user_id>/<file>"
-- ----------------------------------------------------------------------------

drop policy if exists "conversation members read chat images" on storage.objects;
create policy "conversation members read chat images" on storage.objects
  for select to authenticated
  using (
    bucket_id = 'chat-images'
    and public.is_conversation_member(((storage.foldername(name))[1])::uuid)
  );

drop policy if exists "conversation members upload chat images" on storage.objects;
create policy "conversation members upload chat images" on storage.objects
  for insert to authenticated
  with check (
    bucket_id = 'chat-images'
    and public.is_conversation_member(((storage.foldername(name))[1])::uuid)
    and (storage.foldername(name))[2] = auth.uid()::text
  );

drop policy if exists "uploaders delete their chat images" on storage.objects;
create policy "uploaders delete their chat images" on storage.objects
  for delete to authenticated
  using (
    bucket_id = 'chat-images'
    and (storage.foldername(name))[2] = auth.uid()::text
  );

-- ----------------------------------------------------------------------------
-- verification (private: owner writes, only admins read)
-- ----------------------------------------------------------------------------

drop policy if exists "users upload their verification documents" on storage.objects;
create policy "users upload their verification documents" on storage.objects
  for insert to authenticated
  with check (
    bucket_id = 'verification'
    and (storage.foldername(name))[1] = auth.uid()::text
  );

drop policy if exists "verification documents readable by owner and admins" on storage.objects;
create policy "verification documents readable by owner and admins" on storage.objects
  for select to authenticated
  using (
    bucket_id = 'verification'
    and ((storage.foldername(name))[1] = auth.uid()::text or public.is_admin())
  );


-- ####################################################################
-- ## STEP 5 - errand categories
-- ####################################################################

-- ============================================================================
-- ERRANDS - seed.sql
-- Categories are data, not constants baked into the app.
-- ============================================================================

insert into public.categories (slug, name, description, icon, color, sort_order) values
  ('delivery',      'Delivery',           'Parcels, documents and food runs',          'package',     '#8BE04E', 10),
  ('moving',        'Moving',             'House and office moves, heavy lifting',     'truck',       '#F5A524', 20),
  ('cleaning',      'Cleaning',           'Homes, offices and post-construction',      'sparkles',    '#38BDF8', 30),
  ('construction',  'Construction',       'Bricklaying, concrete, general site work',  'hard-hat',    '#F97316', 40),
  ('gardening',     'Gardening',          'Lawns, hedges, landscaping',                'leaf',        '#4ADE80', 50),
  ('repairs',       'Repairs',            'General handyman and fix-ups',              'wrench',      '#A78BFA', 60),
  ('electrical',    'Electrical',         'Wiring, fittings, faults',                  'zap',         '#FACC15', 70),
  ('plumbing',      'Plumbing',           'Pipes, taps, drains, geysers',              'droplet',     '#60A5FA', 80),
  ('painting',      'Painting',           'Interior and exterior painting',            'paint-roller','#FB7185', 90),
  ('shopping',      'Shopping',           'Groceries and market runs',                 'shopping-bag','#34D399', 100),
  ('transport',     'Transport',          'Rides, pickups and drop-offs',              'car',         '#22D3EE', 110),
  ('technology',    'Technology',         'Phones, computers, installations',          'laptop',      '#818CF8', 120),
  ('academic',      'Academic assistance','Tutoring, typing, research support',        'graduation',  '#C084FC', 130),
  ('events',        'Event assistance',   'Setup, ushering, catering support',         'party',       '#F472B6', 140),
  ('household',     'Household',          'Laundry, cooking, childminding',            'home',        '#FBBF24', 150),
  ('other',         'Other',              'Anything that does not fit elsewhere',      'more',        '#94A3B8', 999)
on conflict (slug) do update
  set name = excluded.name,
      description = excluded.description,
      icon = excluded.icon,
      color = excluded.color,
      sort_order = excluded.sort_order;


-- ####################################################################
-- ## STEP 6 - profiles for existing auth users
-- ####################################################################

-- ============================================================================
-- ERRANDS - 99_backfill_profiles.sql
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


-- ####################################################################
-- ## STEP 7 - verify
-- ####################################################################

-- Reports what was actually created, so a partial run is obvious rather than
-- silent. Output appears in the SQL editor's Notices / Results tab.
do $$
declare
  table_count     int;
  function_count  int;
  policy_count    int;
  category_count  int;
  bucket_count    int;
  profile_count   int;
begin
  select count(*) into table_count
    from information_schema.tables
    where table_schema = 'public' and table_type = 'BASE TABLE';

  select count(*) into function_count
    from information_schema.routines
    where routine_schema = 'public';

  select count(*) into policy_count from pg_policies where schemaname = 'public';

  select count(*) into category_count from public.categories;

  select count(*) into bucket_count from storage.buckets
    where id in ('avatars', 'errand-images', 'chat-images', 'verification');

  select count(*) into profile_count from public.profiles;

  raise notice ' ';
  raise notice '=== ERRANDS DATABASE READY ===';
  raise notice 'tables:          %   (expected 19)', table_count;
  raise notice 'functions:       %   (expected 25 or more)', function_count;
  raise notice 'RLS policies:    %   (expected 35 or more)', policy_count;
  raise notice 'categories:      %   (expected 16)', category_count;
  raise notice 'storage buckets: %   (expected 4)', bucket_count;
  raise notice 'profiles backfilled from auth.users: %', profile_count;
  raise notice ' ';
  raise notice 'To make yourself an admin, run:';
  raise notice '  update public.profiles set role = ''admin'' where id = ''<your-user-id>'';';
  raise notice ' ';

  if category_count <> 16 then
    raise warning 'Category seed did not complete: expected 16 rows, found %.', category_count;
  end if;
  if table_count <> 19 then
    raise warning 'Expected 19 tables, found %. Something did not apply.', table_count;
  end if;
end $$;


