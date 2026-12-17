-- ============================================================================
-- ERRANDS — 0001_init.sql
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
-- profiles — one row per auth user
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
-- user_skills — many-to-many between users and categories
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
-- jobs — created when a client accepts an application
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
-- payments — no raw card data is ever stored here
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
