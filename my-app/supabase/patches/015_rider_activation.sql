-- ============================================================================
-- ERRANDS — patch 015: delivery riders are activated with a code
--
-- Run after 014. Safe to run more than once.
--
-- THE FLOW
--
--   1. A member asks to become a rider in the app (Rider account), naming the
--      vehicle they ride. The Delivery skill is added for them.
--   2. They verify their ID as usual (Settings → Verification).
--   3. The moment an admin approves that ID, the server makes a one-time
--      six-digit activation code and sends it to them — an in-app pop-up and a
--      push notification. Admins also see it once, so they can read it out over
--      the phone if a rider has no data.
--   4. The rider enters the code. From then on they can apply for delivery
--      jobs and receive delivery job alerts. Nobody else can — the database
--      refuses delivery applications from anyone who is not an active rider.
--
-- SECURITY
--
--   Codes are stored only as a salted SHA-256 hash, readable by nobody through
--   the API. A code expires after 7 days and allows 5 wrong tries, after which
--   an admin has to send a new one. Codes are drawn from pgcrypto's secure
--   random generator, not random().
-- ============================================================================

create extension if not exists pgcrypto with schema extensions;

/* -------------------------------------------------------------------------- */
/* 1. Rider accounts                                                           */
/* -------------------------------------------------------------------------- */

create table if not exists public.rider_accounts (
  user_id uuid primary key references public.profiles (id) on delete cascade,
  /*
   * pending    asked to be a rider; waiting for their ID to be verified
   * code_sent  verified; activation code sent, not yet entered
   * active     can take delivery jobs
   * revoked    switched off by staff
   */
  status text not null default 'pending'
    check (status in ('pending', 'code_sent', 'active', 'revoked')),
  vehicle text check (vehicle in ('bicycle', 'motorbike', 'car', 'van')),
  code_hash text,
  code_expires_at timestamptz,
  code_attempts integer not null default 0,
  requested_at timestamptz not null default now(),
  code_sent_at timestamptz,
  activated_at timestamptz,
  updated_at timestamptz not null default now()
);

create index if not exists rider_accounts_status_idx on public.rider_accounts (status, updated_at desc);

alter table public.rider_accounts enable row level security;

-- Not readable or writable through the API at all: the code hash must never
-- leave the database (six digits are trivial to brute-force offline). Members
-- see their own state through my_rider_account(); staff through
-- admin_list_riders().
revoke all on public.rider_accounts from anon, authenticated;

/** True when this account may take delivery jobs. */
create or replace function public.is_active_rider(p_user_id uuid default auth.uid())
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1 from public.rider_accounts r
    where r.user_id = p_user_id and r.status = 'active'
  );
$$;

grant execute on function public.is_active_rider(uuid) to authenticated;

/* -------------------------------------------------------------------------- */
/* 2. Making and sending a code                                                */
/* -------------------------------------------------------------------------- */

/**
 * Issues a fresh six-digit code, stores its hash, notifies the rider and
 * returns the code. Internal: callable only from the functions below.
 */
create or replace function public.issue_rider_code(p_user_id uuid)
returns text
language plpgsql
security definer
set search_path = public, extensions
as $$
declare
  code text;
begin
  -- Uniform over 000000–999999 from the secure generator.
  code := lpad(((('x' || encode(gen_random_bytes(4), 'hex'))::bit(32)::bigint) % 1000000)::text, 6, '0');

  update public.rider_accounts
  set status = 'code_sent',
      code_hash = encode(digest(p_user_id::text || ':' || code, 'sha256'), 'hex'),
      code_expires_at = now() + interval '7 days',
      code_attempts = 0,
      code_sent_at = now(),
      updated_at = now()
  where user_id = p_user_id;

  if not found then
    raise exception 'This member has not asked to be a rider' using errcode = 'P0002';
  end if;

  perform public.push_notification(
    p_user_id,
    'account_update',
    'Your rider activation code: ' || code,
    'Your ID is verified. Enter ' || code || ' in Errands → Rider account to start taking delivery jobs. It expires in 7 days.',
    jsonb_build_object('kind', 'rider_code', 'route', '/rider')
  );

  return code;
end;
$$;

revoke all on function public.issue_rider_code(uuid) from public, anon, authenticated;

/* -------------------------------------------------------------------------- */
/* 3. What members can do                                                      */
/* -------------------------------------------------------------------------- */

/** The caller's rider state, without the code. */
create or replace function public.my_rider_account()
returns jsonb
language sql
stable
security definer
set search_path = public
as $$
  select jsonb_build_object(
    'status', coalesce(r.status, 'none'),
    'vehicle', r.vehicle,
    'requested_at', r.requested_at,
    'code_sent_at', r.code_sent_at,
    'code_expires_at', r.code_expires_at,
    'attempts_left', case when r.status = 'code_sent' then greatest(0, 5 - r.code_attempts) else null end,
    'activated_at', r.activated_at,
    'verification_status', p.verification_status
  )
  from public.profiles p
  left join public.rider_accounts r on r.user_id = p.id
  where p.id = auth.uid();
$$;

grant execute on function public.my_rider_account() to authenticated;

/**
 * Ask to become a rider. Already verified? The code goes out straight away;
 * otherwise it goes out the moment their ID is approved.
 */
create or replace function public.request_rider_account(p_vehicle text)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  me uuid := auth.uid();
  current_status text;
  delivery_category uuid;
begin
  if me is null then
    raise exception 'Please sign in first.' using errcode = '42501';
  end if;
  if p_vehicle is null or p_vehicle not in ('bicycle', 'motorbike', 'car', 'van') then
    raise exception 'Choose the vehicle you deliver with.';
  end if;
  if exists (select 1 from public.profiles where id = me and is_suspended) then
    raise exception 'Your account is suspended.';
  end if;

  select status into current_status from public.rider_accounts where user_id = me;
  if current_status = 'revoked' then
    raise exception 'Your rider account was switched off. Contact support to have it reviewed.';
  end if;

  insert into public.rider_accounts (user_id, vehicle)
  values (me, p_vehicle)
  on conflict (user_id) do update set vehicle = excluded.vehicle, updated_at = now();

  -- Riders get delivery job alerts and appear to people sending parcels.
  select id into delivery_category from public.categories where slug = 'delivery';
  if delivery_category is not null then
    insert into public.user_skills (user_id, category_id)
    values (me, delivery_category)
    on conflict (user_id, category_id) do nothing;
  end if;

  if coalesce(current_status, 'pending') = 'pending'
     and exists (select 1 from public.profiles where id = me and verification_status = 'verified') then
    perform public.issue_rider_code(me);
  end if;

  return public.my_rider_account();
end;
$$;

grant execute on function public.request_rider_account(text) to authenticated;

/**
 * Enter the activation code. Returns { ok, message, attempts_left } rather
 * than raising, so a wrong guess is still counted (an exception would roll the
 * count back and allow unlimited guessing).
 */
create or replace function public.activate_rider(p_code text)
returns jsonb
language plpgsql
security definer
set search_path = public, extensions
as $$
declare
  me uuid := auth.uid();
  account public.rider_accounts;
  attempts_left integer;
begin
  if me is null then
    raise exception 'Please sign in first.' using errcode = '42501';
  end if;

  select * into account from public.rider_accounts where user_id = me for update;
  if not found then
    return jsonb_build_object('ok', false, 'message', 'Ask to become a rider first.');
  end if;
  if account.status = 'active' then
    return jsonb_build_object('ok', true, 'message', 'Your rider account is already active.');
  end if;
  if account.status <> 'code_sent' or account.code_hash is null then
    return jsonb_build_object('ok', false, 'message', 'Your activation code is sent once your ID is verified.');
  end if;
  if account.code_expires_at < now() then
    return jsonb_build_object('ok', false, 'message', 'That code has expired. Ask support for a new one.');
  end if;
  if account.code_attempts >= 5 then
    return jsonb_build_object('ok', false, 'message', 'Too many wrong tries. Ask support for a new code.', 'attempts_left', 0);
  end if;

  if encode(digest(me::text || ':' || regexp_replace(coalesce(p_code, ''), '\D', '', 'g'), 'sha256'), 'hex') <> account.code_hash then
    update public.rider_accounts
    set code_attempts = code_attempts + 1, updated_at = now()
    where user_id = me;
    attempts_left := greatest(0, 4 - account.code_attempts);
    return jsonb_build_object(
      'ok', false,
      'message', case when attempts_left = 0
        then 'That code is not right, and that was the last try. Ask support for a new code.'
        else 'That code is not right. ' || attempts_left || ' tr' || case when attempts_left = 1 then 'y' else 'ies' end || ' left.'
      end,
      'attempts_left', attempts_left
    );
  end if;

  update public.rider_accounts
  set status = 'active',
      activated_at = now(),
      code_hash = null,
      code_expires_at = null,
      code_attempts = 0,
      updated_at = now()
  where user_id = me;

  perform public.push_notification(
    me, 'account_update', 'You are an active rider',
    'Delivery jobs near you will now show up — and you can apply for them.',
    jsonb_build_object('kind', 'rider_active', 'route', '/rider')
  );

  return jsonb_build_object('ok', true, 'message', 'Rider account activated.');
end;
$$;

grant execute on function public.activate_rider(text) to authenticated;

/* -------------------------------------------------------------------------- */
/* 4. Verification approval sends the code                                     */
/* -------------------------------------------------------------------------- */

create or replace function public.send_rider_code_on_verification()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if new.verification_status = 'verified'
     and old.verification_status is distinct from 'verified'
     and exists (select 1 from public.rider_accounts r where r.user_id = new.id and r.status = 'pending') then
    perform public.issue_rider_code(new.id);
  end if;
  return new;
exception when others then
  -- Approving an ID must never fail because of the rider step; staff can
  -- resend the code from the console.
  raise warning 'send_rider_code_on_verification: %', sqlerrm;
  return new;
end;
$$;

drop trigger if exists profiles_send_rider_code on public.profiles;
create trigger profiles_send_rider_code
  after update of verification_status on public.profiles
  for each row execute function public.send_rider_code_on_verification();

/* -------------------------------------------------------------------------- */
/* 5. Staff tools                                                              */
/* -------------------------------------------------------------------------- */

create or replace function public.admin_list_riders(p_status text default null, p_limit integer default 100)
returns table (
  user_id uuid,
  full_name text,
  avatar_url text,
  phone text,
  verification_status verification_status,
  status text,
  vehicle text,
  requested_at timestamptz,
  code_sent_at timestamptz,
  code_expires_at timestamptz,
  code_attempts integer,
  activated_at timestamptz
)
language plpgsql
stable
security definer
set search_path = public
as $$
begin
  if not public.is_admin() then
    raise exception 'Admin privileges required' using errcode = '42501';
  end if;
  return query
    select r.user_id, p.full_name, p.avatar_url, p.phone, p.verification_status,
           r.status, r.vehicle, r.requested_at, r.code_sent_at, r.code_expires_at,
           r.code_attempts, r.activated_at
    from public.rider_accounts r
    join public.profiles p on p.id = r.user_id
    where p_status is null or r.status = p_status
    order by
      case r.status when 'code_sent' then 0 when 'pending' then 1 when 'active' then 2 else 3 end,
      r.updated_at desc
    limit greatest(1, least(coalesce(p_limit, 100), 500));
end;
$$;

grant execute on function public.admin_list_riders(text, integer) to authenticated;

/**
 * Sends a verified rider a new code (lost, expired, or too many wrong tries)
 * and returns it once so staff can read it out over the phone.
 */
create or replace function public.admin_send_rider_code(p_user_id uuid)
returns text
language plpgsql
security definer
set search_path = public
as $$
declare
  code text;
begin
  if not public.is_admin() then
    raise exception 'Admin privileges required' using errcode = '42501';
  end if;
  if not exists (select 1 from public.profiles where id = p_user_id and verification_status = 'verified') then
    raise exception 'Verify this member''s ID first — the code goes to verified riders only.';
  end if;
  if exists (select 1 from public.rider_accounts where user_id = p_user_id and status = 'active') then
    raise exception 'This rider is already active.';
  end if;

  -- A revoked rider being given another chance starts again from pending.
  update public.rider_accounts set status = 'pending' where user_id = p_user_id and status = 'revoked';

  code := public.issue_rider_code(p_user_id);
  perform public.log_admin_action(
    'access_granted', p_user_id, 'Rider activation code sent',
    jsonb_build_object('kind', 'rider_code')
  );
  return code;
end;
$$;

grant execute on function public.admin_send_rider_code(uuid) to authenticated;

/** Switches a rider off (or back on). */
create or replace function public.admin_set_rider_active(p_user_id uuid, p_active boolean)
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  if not public.is_admin() then
    raise exception 'Admin privileges required' using errcode = '42501';
  end if;

  update public.rider_accounts
  set status = case when p_active then 'active' else 'revoked' end,
      activated_at = case when p_active then coalesce(activated_at, now()) else activated_at end,
      code_hash = null,
      updated_at = now()
  where user_id = p_user_id;
  if not found then
    raise exception 'This member has not asked to be a rider' using errcode = 'P0002';
  end if;

  perform public.push_notification(
    p_user_id, 'account_update',
    case when p_active then 'Your rider account is active' else 'Your rider account was switched off' end,
    case when p_active then 'You can take delivery jobs again.' else 'Contact support if you think this is a mistake.' end,
    jsonb_build_object('kind', 'rider_status', 'route', '/rider')
  );
  perform public.log_admin_action(
    case when p_active then 'user_reinstated' else 'user_suspended' end::admin_action_kind,
    p_user_id,
    case when p_active then 'Rider account activated by staff' else 'Rider account switched off' end,
    jsonb_build_object('kind', 'rider')
  );
end;
$$;

grant execute on function public.admin_set_rider_active(uuid, boolean) to authenticated;

/* -------------------------------------------------------------------------- */
/* 6. Delivery jobs are for active riders                                      */
/* -------------------------------------------------------------------------- */

create or replace function public.check_delivery_application()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if exists (
    select 1 from public.errands e
    join public.categories c on c.id = e.category_id
    where e.id = new.errand_id and c.slug = 'delivery'
  ) and not public.is_active_rider(new.worker_id) then
    raise exception 'Delivery jobs are for activated riders. Open Rider account in the app to get activated.';
  end if;
  return new;
end;
$$;

drop trigger if exists applications_check_delivery on public.applications;
create trigger applications_check_delivery
  before insert on public.applications
  for each row execute function public.check_delivery_application();

-- Job alerts (patch 012): a delivery alert goes to active riders only. The
-- function is redefined in full with that one extra condition.
create or replace function public.notify_job_matches()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  category_name text;
  category_slug text;
  price text;
  rec record;
begin
  if new.category_id is null or new.status not in ('posted', 'applications') then
    return new;
  end if;

  select name, slug into category_name, category_slug from public.categories where id = new.category_id;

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
      and (category_slug is distinct from 'delivery' or public.is_active_rider(p.id))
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
  raise warning 'notify_job_matches: %', sqlerrm;
  return new;
end;
$$;

/* -------------------------------------------------------------------------- */
-- Check it:
--   select p.full_name, r.status, r.vehicle, r.code_sent_at, r.activated_at
--   from public.rider_accounts r join public.profiles p on p.id = r.user_id;
--
-- Send someone a new code from here (prints it once):
--   select public.issue_rider_code('<user-id>');
