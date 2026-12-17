-- ============================================================================
-- ERRANDS — patch 013: professional jobs with CVs, and honest worker ratings
--
-- Run after 012. Safe to run more than once.
--
-- 1. PROFESSIONAL JOBS ASK FOR A CV AND QUALIFICATIONS
--
--    A professional job (errands.job_type = 'professional', patch 004) can now
--    say what it needs: the qualifications, a minimum number of years, and
--    whether a CV is required. Applicants list their qualifications and
--    experience and attach a CV; the database refuses an application that
--    does not meet the job's rules, so it cannot be skipped from an old app.
--
--    CVs live in a PRIVATE bucket, `cvs`. The applicant can read their own;
--    the person who posted the job can read the CVs sent to it; nobody else.
--
-- 2. A WORKER'S RATING IS THEIR RATING AS A WORKER
--
--    profiles.rating_avg averages every rating a person has received —
--    including the ones from people who worked for them when they were
--    hiring. Shown on a worker card, that is misleading. worker_profiles now
--    carries rating_avg / rating_count from worker ratings only, kept in step
--    by the same trigger, and worker search ranks and filters by it.
-- ============================================================================

/* -------------------------------------------------------------------------- */
/* 1a. What a professional job asks for                                        */
/* -------------------------------------------------------------------------- */

alter table public.errands
  add column if not exists requires_cv boolean not null default false,
  add column if not exists required_qualifications text,
  add column if not exists min_experience_years integer;

do $$ begin
  alter table public.errands
    add constraint errands_qualifications_len
    check (required_qualifications is null or char_length(required_qualifications) <= 1000);
exception when duplicate_object then null; end $$;

do $$ begin
  alter table public.errands
    add constraint errands_min_experience_range
    check (min_experience_years is null or min_experience_years between 0 and 50);
exception when duplicate_object then null; end $$;

/* -------------------------------------------------------------------------- */
/* 1b. What an applicant sends                                                 */
/* -------------------------------------------------------------------------- */

alter table public.applications
  add column if not exists cv_path text,
  add column if not exists cv_file_name text,
  add column if not exists qualifications text,
  add column if not exists years_experience integer;

do $$ begin
  alter table public.applications
    add constraint applications_qualifications_len
    check (qualifications is null or char_length(qualifications) <= 1500);
exception when duplicate_object then null; end $$;

do $$ begin
  alter table public.applications
    add constraint applications_experience_range
    check (years_experience is null or years_experience between 0 and 60);
exception when duplicate_object then null; end $$;

/**
 * The job's rules, checked where they cannot be skipped. Messages are written
 * for the applicant: the app shows them as they are.
 */
create or replace function public.check_professional_application()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  job public.errands;
begin
  select * into job from public.errands where id = new.errand_id;
  if not found or job.job_type is distinct from 'professional' then
    return new;
  end if;

  if job.requires_cv and nullif(btrim(coalesce(new.cv_path, '')), '') is null then
    raise exception 'This job asks for your CV. Attach it to apply.';
  end if;

  -- The CV must be the applicant's own upload, not a path to someone else's.
  if new.cv_path is not null and split_part(new.cv_path, '/', 1) <> new.worker_id::text then
    raise exception 'That CV could not be attached. Please upload it again.';
  end if;

  if nullif(btrim(coalesce(new.qualifications, '')), '') is null then
    raise exception 'List your qualifications to apply for this job.';
  end if;

  if job.min_experience_years is not null
     and coalesce(new.years_experience, 0) < job.min_experience_years then
    raise exception 'This job needs at least % year% of experience.',
      job.min_experience_years, case when job.min_experience_years = 1 then '' else 's' end;
  end if;

  if job.requires_verified_worker and not exists (
    select 1 from public.profiles p
    where p.id = new.worker_id and p.verification_status = 'verified'
  ) then
    raise exception 'This job is open to verified workers only. Verify your ID in Settings first.';
  end if;

  return new;
end;
$$;

drop trigger if exists applications_check_professional on public.applications;
create trigger applications_check_professional
  before insert on public.applications
  for each row execute function public.check_professional_application();

/* -------------------------------------------------------------------------- */
/* 1c. Where CVs are kept                                                      */
/* -------------------------------------------------------------------------- */

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values (
  'cvs', 'cvs', false, 10 * 1024 * 1024,
  array[
    'application/pdf',
    'application/msword',
    'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
    'image/jpeg',
    'image/png'
  ]
)
on conflict (id) do update
  set public = excluded.public,
      file_size_limit = excluded.file_size_limit,
      allowed_mime_types = excluded.allowed_mime_types;

-- Path convention: "<applicant_id>/<file>".
drop policy if exists "applicants upload their cv" on storage.objects;
create policy "applicants upload their cv" on storage.objects
  for insert to authenticated
  with check (bucket_id = 'cvs' and (storage.foldername(name))[1] = auth.uid()::text);

drop policy if exists "applicants delete their cv" on storage.objects;
create policy "applicants delete their cv" on storage.objects
  for delete to authenticated
  using (bucket_id = 'cvs' and (storage.foldername(name))[1] = auth.uid()::text);

drop policy if exists "cvs readable by applicant and hiring poster" on storage.objects;
create policy "cvs readable by applicant and hiring poster" on storage.objects
  for select to authenticated
  using (
    bucket_id = 'cvs'
    and (
      (storage.foldername(name))[1] = auth.uid()::text
      or public.is_admin()
      or exists (
        select 1
        from public.applications a
        join public.errands e on e.id = a.errand_id
        where a.cv_path = storage.objects.name
          and e.client_id = auth.uid()
      )
    )
  );

/* -------------------------------------------------------------------------- */
/* 2a. Ratings as a worker                                                     */
/* -------------------------------------------------------------------------- */

alter table public.worker_profiles
  add column if not exists rating_avg numeric(3, 2) not null default 0,
  add column if not exists rating_count integer not null default 0;

-- Written by the trigger only.
revoke update (rating_avg, rating_count) on public.worker_profiles from authenticated;

create or replace function public.sync_rating_aggregates()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  target uuid := coalesce(new.ratee_id, old.ratee_id);
begin
  -- Everything they have been rated, in any role (unchanged).
  update public.profiles p
  set rating_avg = coalesce(agg.avg_stars, 0),
      rating_count = coalesce(agg.total, 0)
  from (
    select avg(stars)::numeric(3, 2) as avg_stars, count(*) as total
    from public.ratings where ratee_id = target
  ) agg
  where p.id = target;

  -- Only what the people they worked for said.
  update public.worker_profiles w
  set rating_avg = coalesce(agg.avg_stars, 0),
      rating_count = coalesce(agg.total, 0)
  from (
    select avg(stars)::numeric(3, 2) as avg_stars, count(*) as total
    from public.ratings where ratee_id = target and rated_as = 'worker'
  ) agg
  where w.user_id = target;

  return null;
end;
$$;

-- Someone can be rated as a worker before they create a worker profile
-- (applying does not need one), so a new profile starts from what they have.
create or replace function public.init_worker_rating()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  select coalesce(avg(stars)::numeric(3, 2), 0), count(*)
  into new.rating_avg, new.rating_count
  from public.ratings
  where ratee_id = new.user_id and rated_as = 'worker';
  return new;
end;
$$;

drop trigger if exists worker_profiles_init_rating on public.worker_profiles;
create trigger worker_profiles_init_rating
  before insert on public.worker_profiles
  for each row execute function public.init_worker_rating();

-- Backfill every existing worker profile.
update public.worker_profiles w
set rating_avg = coalesce(agg.avg_stars, 0),
    rating_count = coalesce(agg.total, 0)
from (
  select wp.user_id,
         avg(r.stars)::numeric(3, 2) as avg_stars,
         count(r.id) as total
  from public.worker_profiles wp
  left join public.ratings r on r.ratee_id = wp.user_id and r.rated_as = 'worker'
  group by wp.user_id
) agg
where agg.user_id = w.user_id;

/* -------------------------------------------------------------------------- */
/* 2b. Worker search uses worker ratings                                       */
/* -------------------------------------------------------------------------- */

-- Same signature and columns as before, so the app needs no change to read it.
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
    w.rating_avg,
    w.rating_count,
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
    and (p_min_rating is null or w.rating_avg >= p_min_rating)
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
    w.rating_avg desc,
    w.rating_count desc,
    w.completed_jobs desc
  limit greatest(1, least(coalesce(p_limit, 20), 50))
  offset greatest(0, coalesce(p_offset, 0));
$$;

/* -------------------------------------------------------------------------- */
-- Check it:
--   select user_id, rating_avg, rating_count from public.worker_profiles order by rating_count desc limit 10;
--   select id, title, requires_cv, required_qualifications from public.errands where job_type = 'professional';
