-- ============================================================================
-- ERRANDS — patch 012: job alerts near you
--
-- Run after 011. Safe to run more than once.
--
-- WHAT IT DOES
--
--   1. When an errand or job is posted, everyone who has that skill and lives
--      within their travel radius gets a notification: "New Plumbing job near
--      you — Fix a leaking geyser · K300 · 2.4 km away". It appears in the app
--      straight away (realtime) and as a push notification on their phone
--      (the existing send-push webhook delivers every notification row).
--
--   2. People who cannot get those alerts yet — no skills chosen, or no area
--      set — get one reminder to set their profile up, now and after sign-up.
--
--   3. A per-account switch, profiles.job_alerts, so anyone can turn the alerts
--      off from Settings → Notifications.
--
-- Alerts use the existing 'system' notification type with data.kind set to
-- 'job_match' or 'profile_reminder'. Adding enum values would work too, but a
-- new enum value cannot be used in the same transaction that adds it, and the
-- Supabase SQL editor runs this whole file as one — so this stays one paste.
-- ============================================================================

/* -------------------------------------------------------------------------- */
/* 1. The switch                                                               */
/* -------------------------------------------------------------------------- */

alter table public.profiles
  add column if not exists job_alerts boolean not null default true;

grant update (job_alerts) on public.profiles to authenticated;

/* -------------------------------------------------------------------------- */
/* 2. Alert matching workers when work is posted                              */
/* -------------------------------------------------------------------------- */

/**
 * Who should hear about this errand?
 *
 *   - they have the errand's category as a skill (user_skills)
 *   - they are within their own travel radius of it (worker_profiles,
 *     15 km when they have not set one) — or, when either side has no map
 *     position, they are in the same town
 *   - they did not post it, are not suspended, have alerts on, and have not
 *     marked themselves as "not taking work"
 *
 * Nearest first, at most 200 people per errand.
 */
create or replace function public.notify_job_matches()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  category_name text;
  price text;
  rec record;
begin
  -- Only open work with a category can be matched to a skill.
  if new.category_id is null or new.status not in ('posted', 'applications') then
    return new;
  end if;

  select name into category_name from public.categories where id = new.category_id;

  price := case
    when new.budget_amount is not null then 'K' || to_char(new.budget_amount, 'FM999,999,990')
    when new.budget_min is not null and new.budget_max is not null
      then 'K' || to_char(new.budget_min, 'FM999,999,990') || '–K' || to_char(new.budget_max, 'FM999,999,990')
    when new.budget_max is not null then 'up to K' || to_char(new.budget_max, 'FM999,999,990')
    when new.budget_min is not null then 'from K' || to_char(new.budget_min, 'FM999,999,990')
    else null
  end;

  for rec in
    select
      p.id as user_id,
      public.distance_km(p.latitude, p.longitude, new.latitude, new.longitude) as km
    from public.user_skills s
    join public.profiles p on p.id = s.user_id
    left join public.worker_profiles w on w.user_id = p.id
    where s.category_id = new.category_id
      and p.id <> new.client_id
      and not p.is_suspended
      and p.job_alerts
      and coalesce(w.is_active, true)
      and coalesce(w.availability::text, 'available') <> 'unavailable'
      and (
        (
          p.latitude is not null and p.longitude is not null
          and new.latitude is not null and new.longitude is not null
          and public.distance_km(p.latitude, p.longitude, new.latitude, new.longitude)
              <= coalesce(w.service_radius_km, 15)
        )
        or (
          (p.latitude is null or p.longitude is null or new.latitude is null or new.longitude is null)
          and p.city is not null and new.city is not null
          and lower(btrim(p.city)) = lower(btrim(new.city))
        )
      )
    order by km nulls last
    limit 200
  loop
    perform public.push_notification(
      rec.user_id,
      'system',
      case when new.is_urgent then 'Urgent: ' else '' end
        || 'New ' || coalesce(category_name, 'job') || ' job near you',
      new.title
        || coalesce(' · ' || price, '')
        || case
             when rec.km is null then coalesce(' · ' || new.city, '')
             when rec.km < 1 then ' · under 1 km away'
             else ' · ' || round(rec.km::numeric, 1) || ' km away'
           end,
      jsonb_build_object(
        'kind', 'job_match',
        'errand_id', new.id,
        'category_id', new.category_id,
        'distance_km', round(rec.km::numeric, 1),
        'is_urgent', new.is_urgent
      )
    );
  end loop;

  return new;
exception when others then
  -- An alert must never stop work from being posted.
  raise warning 'notify_job_matches: %', sqlerrm;
  return new;
end;
$$;

drop trigger if exists errands_notify_job_matches on public.errands;
create trigger errands_notify_job_matches
  after insert on public.errands
  for each row execute function public.notify_job_matches();

/* -------------------------------------------------------------------------- */
/* 3. Remind people to set their profile up                                    */
/* -------------------------------------------------------------------------- */

/** What is stopping this account from getting job alerts — null when nothing. */
create or replace function public.job_alert_reminder_text(p_user_id uuid)
returns text
language sql
stable
security definer
set search_path = public
as $$
  select case
    when not has_skills and not has_area
      then 'Looking for work? Add your skills and your area, and we''ll tell you the moment matching jobs are posted nearby.'
    when not has_skills
      then 'Looking for work? Add your skills, and we''ll tell you the moment matching jobs are posted near you.'
    when not has_area
      then 'Set your area, and we''ll tell you the moment jobs matching your skills are posted nearby.'
    else null
  end
  from (
    select
      exists (select 1 from public.user_skills s where s.user_id = p.id) as has_skills,
      (p.latitude is not null or nullif(btrim(coalesce(p.city, '')), '') is not null) as has_area
    from public.profiles p
    where p.id = p_user_id
  ) state;
$$;

create or replace function public.send_job_alert_reminder(p_user_id uuid)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  reminder text := public.job_alert_reminder_text(p_user_id);
begin
  if reminder is null then return; end if;
  -- Once per account: a reminder is a nudge, not a nag.
  if exists (
    select 1 from public.notifications n
    where n.user_id = p_user_id and n.data->>'kind' = 'profile_reminder'
  ) then
    return;
  end if;

  perform public.push_notification(
    p_user_id,
    'system',
    'Get alerts for jobs near you',
    reminder,
    jsonb_build_object('kind', 'profile_reminder', 'route', '/worker/setup')
  );
end;
$$;

-- Server-side only: the app works out the same checklist from data it already has.
revoke all on function public.send_job_alert_reminder(uuid) from public, anon, authenticated;
revoke all on function public.job_alert_reminder_text(uuid) from public, anon, authenticated;

-- New accounts: remind them as they finish sign-up.
create or replace function public.remind_new_profile()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if new.onboarding_completed and not coalesce(old.onboarding_completed, false)
     and new.role = 'user' and not new.is_suspended then
    perform public.send_job_alert_reminder(new.id);
  end if;
  return new;
exception when others then
  raise warning 'remind_new_profile: %', sqlerrm;
  return new;
end;
$$;

drop trigger if exists profiles_remind_job_alerts on public.profiles;
create trigger profiles_remind_job_alerts
  after update of onboarding_completed on public.profiles
  for each row execute function public.remind_new_profile();

-- Existing accounts: one reminder each, now. Skipped for anyone already set up
-- or already reminded, so running this file again sends nothing twice.
do $$
declare
  member record;
begin
  for member in
    select p.id from public.profiles p
    where p.onboarding_completed and p.role = 'user' and not p.is_suspended
  loop
    perform public.send_job_alert_reminder(member.id);
  end loop;
end $$;

/* -------------------------------------------------------------------------- */
/* 4. Housekeeping from patch 011                                              */
/* -------------------------------------------------------------------------- */

-- New functions are executable by everyone by default; the pass check is for
-- signed-in members only.
revoke execute on function public.has_seeker_access(uuid) from public, anon;
grant execute on function public.has_seeker_access(uuid) to authenticated;

/* -------------------------------------------------------------------------- */
-- Check it:
--   select count(*) from public.notifications where data->>'kind' = 'profile_reminder';
--   -- post an errand in a category you have as a skill, near you, from
--   -- another account, then:
--   select title, body from public.notifications
--   where data->>'kind' = 'job_match' order by created_at desc limit 5;
