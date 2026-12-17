-- ============================================================================
-- ERRANDS — everything the live database is still missing, in one file.
--
-- Paste the whole file into Supabase → SQL Editor → New query → Run.
-- Safe to run more than once: every statement replaces or skips what exists.
--
-- Checked against the live project on 2026-10-21:
--   010–013, 015  already applied (delivery pricing, job alerts, CVs/ratings,
--                 rider accounts) — not repeated here
--   014           staff sign-up fix — cannot be detected from outside, so it is
--                 included; it only replaces claim_admin_role and does NOT
--                 touch your staff codes
--   016           rider dispatch — NOT applied (delivery_offers is missing)
--   017           errands with a map pin first in the feed — NOT applied
--   018           phone pushes for notifications — new
--   019           Chapa Express laundry — NOT applied (laundry_orders is
--                 missing); a corrected, secured version of the old migration
--
-- Generated from supabase/patches/; edit those, not this file.
-- ============================================================================



-- ############################################################################
-- 014_staff_access_fix.sql
-- ############################################################################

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


-- ############################################################################
-- 016_rider_dispatch.sql
-- ############################################################################

-- ============================================================================
-- ERRANDS — patch 016: riders are dispatched to delivery requests
--
-- Run after 015. Safe to run more than once.
--
-- HOW DISPATCH WORKS
--
--   Riders go ONLINE in the app. While online their phone reports where they
--   are about every 30 seconds.
--
--   When someone sends a parcel, the server offers it to ONE rider:
--     - an active rider (patch 015), online, heard from in the last 10 minutes
--     - riding the vehicle the sender chose
--     - free: no other open offer and no delivery already under way
--     - with a valid Job Seeker Pass (patch 011)
--     - within reach of the PICKUP for their vehicle: bicycle 4 km,
--       motorbike 12 km, car 20 km, van 25 km
--     - nearest first
--
--   The rider has 45 seconds to accept. Accepting creates the job and the
--   chat exactly as choosing an applicant does. Declining — or letting the
--   time run out — passes the request to the next-nearest rider, and nobody is
--   offered the same request twice. If nobody is available the errand simply
--   stays open: riders who come online nearby are offered it, and anyone can
--   still apply the ordinary way.
--
--   There is no background scheduler, so expired offers are moved on whenever
--   anyone involved checks in: every online rider's heartbeat and the sender's
--   own screen sweep them. With riders online that is every few seconds.
-- ============================================================================

/* -------------------------------------------------------------------------- */
/* 1. Rider presence                                                           */
/* -------------------------------------------------------------------------- */

alter table public.rider_accounts
  add column if not exists is_online boolean not null default false,
  add column if not exists online_since timestamptz,
  add column if not exists last_latitude double precision,
  add column if not exists last_longitude double precision,
  add column if not exists last_seen_at timestamptz;

create index if not exists rider_accounts_online_idx
  on public.rider_accounts (is_online, last_seen_at desc) where status = 'active';

/** How far a rider will go to reach a pickup, by vehicle (km). */
create or replace function public.rider_reach_km(p_vehicle text)
returns double precision
language sql
immutable
as $$
  select case p_vehicle
    when 'bicycle' then 4
    when 'motorbike' then 12
    when 'car' then 20
    when 'van' then 25
    else 10
  end::double precision;
$$;

/* -------------------------------------------------------------------------- */
/* 2. Offers                                                                   */
/* -------------------------------------------------------------------------- */

create table if not exists public.delivery_offers (
  id uuid primary key default gen_random_uuid(),
  errand_id uuid not null references public.errands (id) on delete cascade,
  rider_id uuid not null references public.profiles (id) on delete cascade,
  status text not null default 'offered'
    check (status in ('offered', 'accepted', 'declined', 'expired', 'cancelled')),
  distance_km double precision,
  offered_at timestamptz not null default now(),
  expires_at timestamptz not null,
  responded_at timestamptz,
  unique (errand_id, rider_id)
);

create index if not exists delivery_offers_live_idx on public.delivery_offers (status, expires_at);
create index if not exists delivery_offers_rider_idx on public.delivery_offers (rider_id, status);

alter table public.delivery_offers enable row level security;
-- Read and written only through the functions below.
revoke all on public.delivery_offers from anon, authenticated;

/* -------------------------------------------------------------------------- */
/* 3. Choosing a rider                                                         */
/* -------------------------------------------------------------------------- */

/**
 * Offers an open delivery errand to the best available rider, if it has no
 * live offer already. Returns the live offer's id, or null when nobody fits.
 * Internal.
 */
create or replace function public.dispatch_delivery(p_errand_id uuid)
returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare
  e public.errands;
  pick record;
  live uuid;
  offer_id uuid;
  earnings numeric;
  pickup text;
  dropoff text;
begin
  select * into e from public.errands where id = p_errand_id for update;
  if not found then return null; end if;

  -- Taken or closed: nothing more to offer.
  if e.status not in ('posted', 'applications') or exists (select 1 from public.jobs j where j.errand_id = e.id) then
    update public.delivery_offers set status = 'cancelled', responded_at = now()
    where errand_id = e.id and status = 'offered';
    return null;
  end if;

  update public.delivery_offers set status = 'expired', responded_at = now()
  where errand_id = e.id and status = 'offered' and expires_at <= now();

  select id into live from public.delivery_offers
  where errand_id = e.id and status = 'offered' and expires_at > now()
  limit 1;
  if live is not null then return live; end if;

  if e.latitude is null or e.longitude is null then return null; end if;

  select
    r.user_id,
    public.distance_km(r.last_latitude, r.last_longitude, e.latitude, e.longitude) as km
  into pick
  from public.rider_accounts r
  join public.profiles p on p.id = r.user_id
  where r.status = 'active'
    and r.is_online
    and r.last_seen_at > now() - interval '10 minutes'
    and r.last_latitude is not null and r.last_longitude is not null
    and not p.is_suspended
    and r.user_id <> e.client_id
    and (e.delivery_vehicle is null or r.vehicle = e.delivery_vehicle)
    and public.has_seeker_access(r.user_id)
    -- Never the same request twice.
    and not exists (select 1 from public.delivery_offers o where o.errand_id = e.id and o.rider_id = r.user_id)
    -- Free: no other live offer…
    and not exists (
      select 1 from public.delivery_offers o
      where o.rider_id = r.user_id and o.status = 'offered' and o.expires_at > now()
    )
    -- …and no delivery under way.
    and not exists (
      select 1 from public.jobs j
      join public.errands e2 on e2.id = j.errand_id
      join public.categories c on c.id = e2.category_id
      where j.worker_id = r.user_id
        and c.slug = 'delivery'
        and j.status in ('worker_selected', 'accepted', 'in_progress')
    )
    and public.distance_km(r.last_latitude, r.last_longitude, e.latitude, e.longitude)
        <= public.rider_reach_km(r.vehicle)
  order by km asc, r.last_seen_at desc
  limit 1;

  if not found then return null; end if;

  insert into public.delivery_offers (errand_id, rider_id, distance_km, expires_at)
  values (e.id, pick.user_id, pick.km, now() + interval '45 seconds')
  returning id into offer_id;

  select q.rider_earnings into earnings from public.delivery_quotes q where q.id = e.delivery_quote_id;
  pickup := coalesce(nullif(split_part(e.address_label, ',', 1), ''), 'the pickup');
  dropoff := coalesce(nullif(split_part(e.dropoff_label, ',', 1), ''), 'the drop-off');

  perform public.push_notification(
    pick.user_id,
    'system',
    'New delivery request · ' || case when pick.km < 1 then 'under 1 km away' else round(pick.km::numeric, 1) || ' km away' end,
    pickup || ' → ' || dropoff || ' · you earn K' || to_char(coalesce(earnings, e.budget_amount, 0), 'FM999,990')
      || '. Accept within 45 seconds.',
    jsonb_build_object('kind', 'delivery_offer', 'offer_id', offer_id, 'errand_id', e.id)
  );

  return offer_id;
end;
$$;

revoke all on function public.dispatch_delivery(uuid) from public, anon, authenticated;

/** Moves on every expired offer, so a request never waits on a silent rider. Internal. */
create or replace function public.sweep_delivery_offers()
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  stale record;
begin
  for stale in
    select id, errand_id from public.delivery_offers
    where status = 'offered' and expires_at <= now()
    order by expires_at
    limit 25
  loop
    update public.delivery_offers set status = 'expired', responded_at = now() where id = stale.id;
    perform public.dispatch_delivery(stale.errand_id);
  end loop;
end;
$$;

revoke all on function public.sweep_delivery_offers() from public, anon, authenticated;

/** The nearest waiting delivery a newly free rider could take. Internal. */
create or replace function public.dispatch_to_rider(p_rider_id uuid)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  r public.rider_accounts;
  candidate uuid;
begin
  select * into r from public.rider_accounts where user_id = p_rider_id;
  if not found or r.status <> 'active' or not r.is_online or r.last_latitude is null then return; end if;
  if exists (
    select 1 from public.delivery_offers o
    where o.rider_id = p_rider_id and o.status = 'offered' and o.expires_at > now()
  ) then return; end if;

  -- Open deliveries in reach that nobody is being offered right now.
  for candidate in
    select e.id
    from public.errands e
    join public.categories c on c.id = e.category_id and c.slug = 'delivery'
    where e.status in ('posted', 'applications')
      and e.latitude is not null
      and e.client_id <> p_rider_id
      and (e.delivery_vehicle is null or e.delivery_vehicle = r.vehicle)
      and not exists (select 1 from public.jobs j where j.errand_id = e.id)
      and not exists (
        select 1 from public.delivery_offers o
        where o.errand_id = e.id and o.status = 'offered' and o.expires_at > now()
      )
      and not exists (select 1 from public.delivery_offers o where o.errand_id = e.id and o.rider_id = p_rider_id)
      and public.distance_km(r.last_latitude, r.last_longitude, e.latitude, e.longitude) <= public.rider_reach_km(r.vehicle)
    order by public.distance_km(r.last_latitude, r.last_longitude, e.latitude, e.longitude), e.published_at
    limit 3
  loop
    -- dispatch_delivery re-checks everything and may still prefer a nearer
    -- rider; stop as soon as this rider has an offer.
    perform public.dispatch_delivery(candidate);
    exit when exists (
      select 1 from public.delivery_offers o
      where o.rider_id = p_rider_id and o.status = 'offered' and o.expires_at > now()
    );
  end loop;
end;
$$;

revoke all on function public.dispatch_to_rider(uuid) from public, anon, authenticated;

-- New delivery requests are offered straight away.
create or replace function public.dispatch_new_delivery()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if exists (select 1 from public.categories c where c.id = new.category_id and c.slug = 'delivery') then
    perform public.dispatch_delivery(new.id);
  end if;
  return new;
exception when others then
  -- Sending a parcel must never fail because dispatch did.
  raise warning 'dispatch_new_delivery: %', sqlerrm;
  return new;
end;
$$;

drop trigger if exists errands_dispatch_delivery on public.errands;
create trigger errands_dispatch_delivery
  after insert on public.errands
  for each row execute function public.dispatch_new_delivery();

/* -------------------------------------------------------------------------- */
/* 4. The rider's side                                                         */
/* -------------------------------------------------------------------------- */

/** The rider's live offer with what they need to decide, or null. */
create or replace function public.my_delivery_offer()
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  me uuid := auth.uid();
  result jsonb;
begin
  if me is null then return null; end if;
  perform public.sweep_delivery_offers();

  select jsonb_build_object(
    'id', o.id,
    'errand_id', e.id,
    'title', e.title,
    'pickup_label', e.address_label,
    'dropoff_label', e.dropoff_label,
    'pickup', jsonb_build_object('latitude', e.latitude, 'longitude', e.longitude),
    'dropoff', jsonb_build_object('latitude', e.dropoff_latitude, 'longitude', e.dropoff_longitude),
    'distance_km', round(o.distance_km::numeric, 2),
    'trip_km', q.distance_km,
    'trip_min', q.duration_min,
    'price', e.budget_amount,
    'earnings', coalesce(q.rider_earnings, e.budget_amount),
    'vehicle', e.delivery_vehicle,
    'parcel_size', e.parcel_size,
    'service', e.delivery_service,
    'offered_at', o.offered_at,
    'expires_at', o.expires_at
  )
  into result
  from public.delivery_offers o
  join public.errands e on e.id = o.errand_id
  left join public.delivery_quotes q on q.id = e.delivery_quote_id
  where o.rider_id = me and o.status = 'offered' and o.expires_at > now()
  order by o.offered_at desc
  limit 1;

  return result;
end;
$$;

grant execute on function public.my_delivery_offer() to authenticated;

/** Everything the rider's dispatch panel shows. */
create or replace function public.my_dispatch_state()
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  me uuid := auth.uid();
  r public.rider_accounts;
  waiting integer := 0;
  current_job uuid;
begin
  if me is null then return null; end if;
  select * into r from public.rider_accounts where user_id = me;
  if not found then return jsonb_build_object('status', 'none'); end if;

  if r.last_latitude is not null then
    select count(*) into waiting
    from public.errands e
    join public.categories c on c.id = e.category_id and c.slug = 'delivery'
    where e.status in ('posted', 'applications')
      and e.latitude is not null
      and e.client_id <> me
      and (e.delivery_vehicle is null or e.delivery_vehicle = r.vehicle)
      and not exists (select 1 from public.jobs j where j.errand_id = e.id)
      and public.distance_km(r.last_latitude, r.last_longitude, e.latitude, e.longitude) <= public.rider_reach_km(r.vehicle);
  end if;

  select j.id into current_job
  from public.jobs j
  join public.errands e on e.id = j.errand_id
  join public.categories c on c.id = e.category_id and c.slug = 'delivery'
  where j.worker_id = me and j.status in ('worker_selected', 'accepted', 'in_progress')
  order by j.created_at desc
  limit 1;

  return jsonb_build_object(
    'status', r.status,
    'is_online', r.is_online,
    'online_since', r.online_since,
    'last_seen_at', r.last_seen_at,
    'reach_km', public.rider_reach_km(r.vehicle),
    'vehicle', r.vehicle,
    'waiting_nearby', waiting,
    'current_job_id', current_job,
    'has_pass', public.has_seeker_access(me),
    'offer', public.my_delivery_offer()
  );
end;
$$;

grant execute on function public.my_dispatch_state() to authenticated;

/** Go online (with where you are) or offline. */
create or replace function public.rider_set_online(
  p_online boolean,
  p_lat double precision default null,
  p_lng double precision default null
) returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  me uuid := auth.uid();
begin
  if me is null then
    raise exception 'Please sign in first.' using errcode = '42501';
  end if;
  if not public.is_active_rider(me) then
    raise exception 'Activate your rider account first.';
  end if;
  if p_online and (p_lat is null or p_lng is null) then
    raise exception 'Turn on location to go online — requests are matched to where you are.';
  end if;

  update public.rider_accounts
  set is_online = p_online,
      online_since = case when p_online then coalesce(case when is_online then online_since end, now()) else null end,
      last_latitude = coalesce(p_lat, last_latitude),
      last_longitude = coalesce(p_lng, last_longitude),
      last_seen_at = case when p_online then now() else last_seen_at end,
      updated_at = now()
  where user_id = me;

  if p_online then
    perform public.sweep_delivery_offers();
    perform public.dispatch_to_rider(me);
  else
    -- Going offline hands any open offer straight to the next rider.
    update public.delivery_offers set status = 'declined', responded_at = now()
    where rider_id = me and status = 'offered';
    perform public.dispatch_delivery(o.errand_id)
    from public.delivery_offers o
    where o.rider_id = me and o.status = 'declined' and o.responded_at > now() - interval '5 seconds';
  end if;

  return public.my_dispatch_state();
end;
$$;

grant execute on function public.rider_set_online(boolean, double precision, double precision) to authenticated;

/** Called about every 30 seconds while online. Returns the live offer, if any. */
create or replace function public.rider_heartbeat(p_lat double precision, p_lng double precision)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  me uuid := auth.uid();
begin
  if me is null then return null; end if;

  update public.rider_accounts
  set last_latitude = p_lat, last_longitude = p_lng, last_seen_at = now()
  where user_id = me and status = 'active' and is_online;
  if not found then return null; end if;

  perform public.sweep_delivery_offers();
  perform public.dispatch_to_rider(me);
  return public.my_delivery_offer();
end;
$$;

grant execute on function public.rider_heartbeat(double precision, double precision) to authenticated;

/**
 * Accept or decline an offer. Accepting assigns the delivery exactly as the
 * sender choosing an applicant would: application, job, chat, notifications.
 */
create or replace function public.respond_delivery_offer(p_offer_id uuid, p_accept boolean)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  me uuid := auth.uid();
  o public.delivery_offers;
  e public.errands;
  app_id uuid;
  new_job public.jobs;
  conv_id uuid;
  rejected record;
begin
  if me is null then
    raise exception 'Please sign in first.' using errcode = '42501';
  end if;

  select * into o from public.delivery_offers where id = p_offer_id and rider_id = me for update;
  if not found then
    return jsonb_build_object('ok', false, 'message', 'That request is no longer yours.');
  end if;
  if o.status <> 'offered' or o.expires_at <= now() then
    if o.status = 'offered' then
      update public.delivery_offers set status = 'expired', responded_at = now() where id = o.id;
      perform public.dispatch_delivery(o.errand_id);
    end if;
    return jsonb_build_object('ok', false, 'message', 'That request has expired and gone to another rider.');
  end if;

  if not p_accept then
    update public.delivery_offers set status = 'declined', responded_at = now() where id = o.id;
    perform public.dispatch_delivery(o.errand_id);
    return jsonb_build_object('ok', true, 'message', 'Declined. We will send you the next one.');
  end if;

  select * into e from public.errands where id = o.errand_id for update;
  if e.status not in ('posted', 'applications') or exists (select 1 from public.jobs j where j.errand_id = e.id) then
    update public.delivery_offers set status = 'cancelled', responded_at = now() where id = o.id;
    return jsonb_build_object('ok', false, 'message', 'The sender has already been matched with someone else.');
  end if;

  -- The application, as if they had applied at the formula price.
  insert into public.applications (errand_id, worker_id, message, proposed_price, currency)
  values (e.id, me, 'Accepted through rider dispatch.', e.budget_amount, e.currency)
  on conflict (errand_id, worker_id) do update
    set status = 'pending', proposed_price = excluded.proposed_price, message = excluded.message
  returning id into app_id;

  update public.applications set status = 'accepted' where id = app_id;

  insert into public.jobs (errand_id, application_id, client_id, worker_id, agreed_price, currency)
  values (e.id, app_id, e.client_id, me, e.budget_amount, e.currency)
  returning * into new_job;

  update public.errands set status = 'worker_selected' where id = e.id;

  insert into public.job_events (job_id, actor_id, from_status, to_status, note)
  values (new_job.id, me, e.status, 'worker_selected', 'Rider accepted the delivery request');

  update public.delivery_offers set status = 'accepted', responded_at = now() where id = o.id;

  for rejected in
    update public.applications
    set status = 'rejected'
    where errand_id = e.id and id <> app_id and status = 'pending'
    returning worker_id
  loop
    perform public.push_notification(
      rejected.worker_id, 'application_rejected', 'Delivery taken', e.title,
      jsonb_build_object('errand_id', e.id)
    );
  end loop;

  select c.id into conv_id
  from public.conversations c
  join public.conversation_members m1 on m1.conversation_id = c.id and m1.user_id = e.client_id
  join public.conversation_members m2 on m2.conversation_id = c.id and m2.user_id = me
  where c.errand_id = e.id
  limit 1;

  if conv_id is null then
    insert into public.conversations (errand_id, job_id, created_by)
    values (e.id, new_job.id, me)
    returning id into conv_id;
    insert into public.conversation_members (conversation_id, user_id)
    values (conv_id, e.client_id), (conv_id, me)
    on conflict do nothing;
  else
    update public.conversations set job_id = new_job.id where id = conv_id;
  end if;

  insert into public.messages (conversation_id, sender_id, type, body)
  values (conv_id, me, 'system', 'Rider assigned — on the way to the pickup.');

  perform public.push_notification(
    e.client_id, 'system', 'A rider is on the way',
    'Your rider accepted and is heading to ' || coalesce(nullif(split_part(e.address_label, ',', 1), ''), 'the pickup') || '.',
    jsonb_build_object('kind', 'rider_assigned', 'errand_id', e.id, 'job_id', new_job.id, 'conversation_id', conv_id)
  );

  return jsonb_build_object('ok', true, 'message', 'Delivery accepted.', 'job_id', new_job.id, 'conversation_id', conv_id);
end;
$$;

grant execute on function public.respond_delivery_offer(uuid, boolean) to authenticated;

/* -------------------------------------------------------------------------- */
/* 5. The sender's side                                                        */
/* -------------------------------------------------------------------------- */

/**
 * Moves dispatch on for one delivery and says where it stands. The sender's
 * screen calls this every few seconds while they wait.
 *
 *   assigned   a rider took it
 *   offered    a rider is deciding (how far away, how long left)
 *   searching  nobody available yet — riders coming online are offered it
 *   unlocated  no pickup pin, so it cannot be dispatched
 *   closed     cancelled or otherwise not open
 */
create or replace function public.advance_dispatch(p_errand_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  me uuid := auth.uid();
  e public.errands;
  live public.delivery_offers;
  tried integer;
  online_near integer;
begin
  select * into e from public.errands where id = p_errand_id;
  if not found or (e.client_id <> me and not public.is_admin()) then
    raise exception 'Not your delivery.' using errcode = '42501';
  end if;

  perform public.sweep_delivery_offers();

  if exists (select 1 from public.jobs j where j.errand_id = e.id) then
    return jsonb_build_object('state', 'assigned');
  end if;
  if e.status not in ('posted', 'applications') then
    return jsonb_build_object('state', 'closed');
  end if;
  if e.latitude is null then
    return jsonb_build_object('state', 'unlocated');
  end if;

  perform public.dispatch_delivery(e.id);

  select * into live from public.delivery_offers
  where errand_id = e.id and status = 'offered' and expires_at > now()
  limit 1;
  select count(*) into tried from public.delivery_offers where errand_id = e.id;

  select count(*) into online_near
  from public.rider_accounts r
  where r.status = 'active' and r.is_online
    and r.last_seen_at > now() - interval '10 minutes'
    and r.last_latitude is not null
    and (e.delivery_vehicle is null or r.vehicle = e.delivery_vehicle)
    and public.distance_km(r.last_latitude, r.last_longitude, e.latitude, e.longitude) <= public.rider_reach_km(r.vehicle);

  if live.id is not null then
    return jsonb_build_object(
      'state', 'offered',
      'distance_km', round(live.distance_km::numeric, 1),
      'expires_at', live.expires_at,
      'tried', tried,
      'online_nearby', online_near
    );
  end if;

  return jsonb_build_object('state', 'searching', 'tried', tried, 'online_nearby', online_near);
end;
$$;

grant execute on function public.advance_dispatch(uuid) to authenticated;

/* -------------------------------------------------------------------------- */
-- Check it:
--   select p.full_name, r.vehicle, r.is_online, r.last_seen_at from public.rider_accounts r
--   join public.profiles p on p.id = r.user_id where r.status = 'active';
--   select status, count(*) from public.delivery_offers group by status;


-- ############################################################################
-- 017_feed_located_first.sql
-- ############################################################################

-- 017 — Errands with a map pin come first in the feed.
--
-- nearby_errands sorted on `(p_lat is not null and e.latitude is not null)`
-- ascending. In Postgres false sorts before true, so whenever the app passed
-- a location, errands WITHOUT a pin came first. The feed returns at most 20
-- rows a page, so enough unpinned errands pushed every pinned one off the
-- first page, and the map, which can only draw pinned errands, came up empty.
--
-- The distance key below already puts unpinned rows last (`nulls last`), so
-- the boolean key is simply dropped. This now matches nearby_errands_by_type
-- (patch 004). Nothing else changes: same arguments, same columns.
--
-- Safe to run more than once.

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
    public.distance_km(p_lat, p_lng, e.latitude, e.longitude) nulls last,
    e.published_at desc
  limit greatest(1, least(coalesce(p_limit, 20), 50))
  offset greatest(0, coalesce(p_offset, 0));
$$;


-- ############################################################################
-- 018_push_delivery.sql
-- ############################################################################

-- ============================================================================
-- ERRANDS — patch 018: notifications reach phones that are closed
--
-- Run after 016. Safe to run more than once.
--
-- Until now an in-app notification only appeared while the app was open (the
-- realtime banner). Turning it into a phone push needed a Database Webhook set
-- up by hand in the dashboard, and that was never done. This patch does it in
-- SQL instead:
--
--   * notifications.pushed_at — set by the send-push function when it claims a
--     notification, so each one is pushed at most once.
--   * an AFTER INSERT trigger that calls send-push through pg_net. It sends only
--     the notification's id; the function reads the text back from the table,
--     so nothing in the request can change what is sent or to whom.
--
-- Deploy the function to match (it is called without a JWT):
--   npx supabase functions deploy send-push --no-verify-jwt --project-ref frovgnckqgifbnhfgnqq
--
-- Until it is deployed the call simply returns 404 in the background. Inserting
-- a notification never fails because of it: pg_net queues the request
-- asynchronously, and any error is swallowed.
-- ============================================================================

create extension if not exists pg_net;

alter table public.notifications
  add column if not exists pushed_at timestamptz;

create or replace function public.push_new_notification()
returns trigger
language plpgsql
security definer
set search_path = public, extensions
as $$
begin
  perform net.http_post(
    url := 'https://frovgnckqgifbnhfgnqq.supabase.co/functions/v1/send-push',
    body := jsonb_build_object('type', 'INSERT', 'record', jsonb_build_object('id', new.id)),
    headers := '{"Content-Type": "application/json"}'::jsonb,
    timeout_milliseconds := 5000
  );
  return new;
exception when others then
  -- A notification must never fail to save because a push could not be queued.
  raise warning 'push_new_notification: %', sqlerrm;
  return new;
end;
$$;

revoke all on function public.push_new_notification() from public, anon, authenticated;

drop trigger if exists notifications_push on public.notifications;
create trigger notifications_push
  after insert on public.notifications
  for each row execute function public.push_new_notification();

/* -------------------------------------------------------------------------- */
-- Check it (after a notification is created):
--   select id, title, created_at, pushed_at from public.notifications order by created_at desc limit 5;
--   select id, status_code, error_msg, created from net._http_response order by created desc limit 5;
--
-- Once the function is deployed, every new notification gets a pushed_at within
-- a few seconds. A pushed_at that stays null means the function is unreachable.


-- ############################################################################
-- 019_laundry.sql
-- ############################################################################

-- ============================================================================
-- ERRANDS — patch 019: Chapa Express laundry, installable and safe
--
-- Run after 015 (it uses is_active_rider). Safe to run more than once.
--
-- The laundry tables came from migrations/20240101000000_create_laundry_tables
-- .sql, which never made it onto the live project, and could not have:
--
--   * its geo index used earthdistance, whose functions live in the
--     `extensions` schema on Supabase, so CREATE INDEX failed and took the
--     whole script with it (the two "fix-earthdistance" files tried to patch
--     that). Nothing queries orders by distance, so the index is dropped.
--   * CREATE TYPE / CREATE TABLE without guards: a second attempt failed too.
--
-- It also had holes that this version closes:
--
--   * Pending orders — pickup address and phone number — were readable by
--     ANYONE, signed in or not. Now only verified riders (patch 015) and staff
--     see orders waiting for pickup.
--   * Any signed-in user could UPDATE any unassigned order: its price, its
--     owner, its status. Now nobody updates the table directly; every change
--     goes through the functions below, which check who is asking and which
--     step comes next.
--   * The app worked out the price and the database believed it. Now the
--     database prices every item from the list below and recomputes the
--     totals, so an edited app cannot order at K0.
--   * Anyone could write events into any order's history. Now only the
--     functions write history.
--
-- THE FLOW
--
--   student places order ........................... pending
--   a verified rider accepts it ..................... assigned
--   rider collects the clothes ...................... picked_up
--   rider drops them at the laundry ................. in_cleaning
--   cleaning done ................................... cleaned
--   rider heads back with them ...................... out_for_delivery
--   rider hands them over ........................... delivered
--   student confirms ................................ completed
--
--   The student can cancel while pending or assigned. Staff can move an order
--   to any status (except out of completed/cancelled) and cancel any open one.
-- ============================================================================

/* -------------------------------------------------------------------------- */
/* 1. Types and tables                                                         */
/* -------------------------------------------------------------------------- */

do $$ begin
  create type laundry_service_type as enum ('wash_fold', 'wash_iron', 'dry_clean', 'iron_only');
exception when duplicate_object then null; end $$;

do $$ begin
  create type laundry_item_type as enum (
    'shirt', 'pants', 'dress', 'jacket', 'underwear', 'socks', 'bedsheet', 'towel', 'blanket', 'other'
  );
exception when duplicate_object then null; end $$;

do $$ begin
  create type laundry_order_status as enum (
    'pending', 'assigned', 'picked_up', 'in_cleaning', 'cleaned',
    'out_for_delivery', 'delivered', 'completed', 'cancelled'
  );
exception when duplicate_object then null; end $$;

create table if not exists public.laundry_orders (
  id uuid primary key default gen_random_uuid(),
  student_id uuid not null references public.profiles (id) on delete cascade,
  pickup_driver_id uuid references public.profiles (id) on delete set null,
  delivery_driver_id uuid references public.profiles (id) on delete set null,

  status laundry_order_status not null default 'pending',

  -- [{ item_type, quantity, service_type, price_per_item, special_instructions? }]
  items jsonb not null,
  total_items integer not null,

  subtotal numeric(10, 2) not null,
  pickup_fee numeric(10, 2) not null default 20.00,
  delivery_fee numeric(10, 2) not null default 0.00,
  total_amount numeric(10, 2) not null,
  currency text not null default 'ZMW',

  pickup_address text not null,
  pickup_latitude numeric(10, 7) not null,
  pickup_longitude numeric(10, 7) not null,
  pickup_phone text not null,
  pickup_notes text,
  preferred_pickup_time text,
  actual_pickup_time timestamptz,

  -- Optional: without it the clothes come back to the pickup address.
  delivery_address text,
  delivery_latitude numeric(10, 7),
  delivery_longitude numeric(10, 7),
  delivery_phone text,
  delivery_notes text,
  preferred_delivery_time text,
  actual_delivery_time timestamptz,

  special_instructions text,
  images_before text[] default '{}',
  images_after text[] default '{}',

  student_rating integer check (student_rating between 1 and 5),
  student_review text,

  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  completed_at timestamptz,
  cancelled_at timestamptz,
  cancelled_reason text,

  constraint valid_delivery_when_provided check (
    (delivery_address is null and delivery_latitude is null and delivery_longitude is null)
    or (delivery_address is not null and delivery_latitude is not null and delivery_longitude is not null)
  )
);

create table if not exists public.laundry_order_events (
  id uuid primary key default gen_random_uuid(),
  order_id uuid not null references public.laundry_orders (id) on delete cascade,
  actor_id uuid references public.profiles (id) on delete set null,
  from_status laundry_order_status,
  to_status laundry_order_status not null,
  note text,
  latitude numeric(10, 7),
  longitude numeric(10, 7),
  created_at timestamptz not null default now()
);

-- The earthdistance index from the original migration, if a partial run left it.
drop index if exists public.idx_laundry_orders_location;

create index if not exists idx_laundry_orders_student on public.laundry_orders (student_id, created_at desc);
create index if not exists idx_laundry_orders_pickup_driver on public.laundry_orders (pickup_driver_id);
create index if not exists idx_laundry_orders_delivery_driver on public.laundry_orders (delivery_driver_id);
create index if not exists idx_laundry_orders_open on public.laundry_orders (status, created_at desc);
create index if not exists idx_laundry_order_events_order on public.laundry_order_events (order_id, created_at);

comment on table public.laundry_orders is 'Chapa Express laundry orders. Changed only through the laundry_* functions.';
comment on table public.laundry_order_events is 'History of each laundry order. Written only by the laundry_* functions.';

/* -------------------------------------------------------------------------- */
/* 2. Prices — the same list the app shows (src/types/laundry.ts)              */
/* -------------------------------------------------------------------------- */

create or replace function public.laundry_unit_price(p_service text, p_item text)
returns numeric
language sql
immutable
as $$
  select case p_service
    when 'wash_fold' then case p_item
      when 'shirt' then 15 when 'pants' then 20 when 'dress' then 25 when 'jacket' then 30
      when 'underwear' then 8 when 'socks' then 5 when 'bedsheet' then 35 when 'towel' then 12
      when 'blanket' then 40 when 'other' then 15 end
    when 'wash_iron' then case p_item
      when 'shirt' then 20 when 'pants' then 25 when 'dress' then 35 when 'jacket' then 40
      when 'underwear' then 10 when 'socks' then 8 when 'bedsheet' then 45 when 'towel' then 15
      when 'blanket' then 50 when 'other' then 20 end
    when 'dry_clean' then case p_item
      when 'shirt' then 35 when 'pants' then 40 when 'dress' then 55 when 'jacket' then 65
      when 'underwear' then 15 when 'socks' then 12 when 'bedsheet' then 60 when 'towel' then 25
      when 'blanket' then 80 when 'other' then 35 end
    when 'iron_only' then case p_item
      when 'shirt' then 10 when 'pants' then 12 when 'dress' then 15 when 'jacket' then 18
      when 'underwear' then 5 when 'socks' then 3 when 'bedsheet' then 20 when 'towel' then 8
      when 'blanket' then 25 when 'other' then 10 end
  end::numeric;
$$;

/**
 * Every new order: owned by whoever places it, starts pending with no driver,
 * and is priced here — whatever the app sent for prices and totals is replaced.
 */
create or replace function public.laundry_orders_prepare()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  line jsonb;
  priced jsonb := '[]'::jsonb;
  qty integer;
  unit numeric;
  count_items integer := 0;
  sum_price numeric := 0;
begin
  if auth.uid() is not null then
    new.student_id := auth.uid();
  end if;

  if jsonb_typeof(new.items) <> 'array' or jsonb_array_length(new.items) = 0 then
    raise exception 'Add at least one item.' using errcode = '22023';
  end if;
  if jsonb_array_length(new.items) > 50 then
    raise exception 'That is too many lines for one order.' using errcode = '22023';
  end if;

  for line in select * from jsonb_array_elements(new.items) loop
    qty := coalesce((line ->> 'quantity')::integer, 0);
    unit := public.laundry_unit_price(line ->> 'service_type', line ->> 'item_type');
    if unit is null then
      raise exception 'Unknown laundry item or service: % / %', line ->> 'item_type', line ->> 'service_type'
        using errcode = '22023';
    end if;
    if qty < 1 or qty > 100 then
      raise exception 'Each item needs a quantity between 1 and 100.' using errcode = '22023';
    end if;
    priced := priced || jsonb_build_array(line || jsonb_build_object('price_per_item', unit));
    count_items := count_items + qty;
    sum_price := sum_price + unit * qty;
  end loop;

  new.items := priced;
  new.total_items := count_items;
  new.subtotal := sum_price;
  new.pickup_fee := 20;
  new.delivery_fee := case when new.delivery_address is not null then 20 else 0 end;
  new.total_amount := sum_price + new.pickup_fee + new.delivery_fee;
  new.currency := 'ZMW';

  new.status := 'pending';
  new.pickup_driver_id := null;
  new.delivery_driver_id := null;
  new.actual_pickup_time := null;
  new.actual_delivery_time := null;
  new.completed_at := null;
  new.cancelled_at := null;
  new.cancelled_reason := null;
  new.student_rating := null;
  new.student_review := null;
  return new;
end;
$$;

drop trigger if exists laundry_orders_prepare on public.laundry_orders;
create trigger laundry_orders_prepare
  before insert on public.laundry_orders
  for each row execute function public.laundry_orders_prepare();

create or replace function public.update_laundry_order_timestamp()
returns trigger
language plpgsql
set search_path = public
as $$
begin
  new.updated_at := now();
  return new;
end;
$$;

drop trigger if exists laundry_order_updated on public.laundry_orders;
create trigger laundry_order_updated
  before update on public.laundry_orders
  for each row execute function public.update_laundry_order_timestamp();

-- The admin switch from patch 006, now that the table exists.
do $$ begin
  if to_regprocedure('public.enforce_feature()') is not null then
    execute 'drop trigger if exists laundry_orders_enforce on public.laundry_orders';
    execute 'create trigger laundry_orders_enforce
               before insert on public.laundry_orders
               for each row execute function public.enforce_feature(''laundry'')';
  end if;
end $$;

/* -------------------------------------------------------------------------- */
/* 3. Who sees what                                                            */
/* -------------------------------------------------------------------------- */

alter table public.laundry_orders enable row level security;
alter table public.laundry_order_events enable row level security;

-- Every policy the original migration created, plus this patch's own names.
drop policy if exists laundry_orders_select_own on public.laundry_orders;
drop policy if exists laundry_orders_insert_own on public.laundry_orders;
drop policy if exists laundry_orders_update_own on public.laundry_orders;
drop policy if exists laundry_orders_select_driver on public.laundry_orders;
drop policy if exists laundry_orders_select_available on public.laundry_orders;
drop policy if exists laundry_orders_accept on public.laundry_orders;
drop policy if exists laundry_orders_update_driver on public.laundry_orders;
drop policy if exists laundry_orders_select_admin on public.laundry_orders;
drop policy if exists laundry_orders_update_admin on public.laundry_orders;
drop policy if exists laundry_orders_read on public.laundry_orders;
drop policy if exists laundry_orders_create on public.laundry_orders;
drop policy if exists laundry_order_events_select on public.laundry_order_events;
drop policy if exists laundry_order_events_insert on public.laundry_order_events;
drop policy if exists laundry_order_events_read on public.laundry_order_events;

create policy laundry_orders_read on public.laundry_orders
  for select to authenticated
  using (
    student_id = auth.uid()
    or pickup_driver_id = auth.uid()
    or delivery_driver_id = auth.uid()
    or public.is_admin()
    -- Waiting for pickup: verified riders only, never the public.
    or (status = 'pending' and pickup_driver_id is null and public.is_active_rider(auth.uid()))
  );

create policy laundry_orders_create on public.laundry_orders
  for insert to authenticated
  with check (student_id = auth.uid());

create policy laundry_order_events_read on public.laundry_order_events
  for select to authenticated
  using (
    public.is_admin()
    or exists (
      select 1 from public.laundry_orders o
      where o.id = order_id
        and auth.uid() in (o.student_id, o.pickup_driver_id, o.delivery_driver_id)
    )
  );

-- No UPDATE or DELETE policies, and no direct writes to the history: the
-- functions below are the only way an order changes.
revoke all on public.laundry_orders from anon;
revoke all on public.laundry_order_events from anon;
revoke update, delete, truncate on public.laundry_orders from authenticated;
revoke insert, update, delete, truncate on public.laundry_order_events from authenticated;
grant select, insert on public.laundry_orders to authenticated;
grant select on public.laundry_order_events to authenticated;

/* -------------------------------------------------------------------------- */
/* 4. Changing an order                                                        */
/* -------------------------------------------------------------------------- */

/** Internal: history line + a notification for the other side. */
create or replace function public.laundry_record(
  p_order public.laundry_orders,
  p_from laundry_order_status,
  p_note text,
  p_lat double precision,
  p_lng double precision,
  p_notify uuid,
  p_title text,
  p_body text
) returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  insert into public.laundry_order_events (order_id, actor_id, from_status, to_status, note, latitude, longitude)
  values (p_order.id, auth.uid(), p_from, p_order.status, p_note, p_lat, p_lng);

  if p_notify is not null and p_notify is distinct from auth.uid() then
    perform public.push_notification(
      p_notify, 'system', p_title, p_body,
      jsonb_build_object('kind', 'laundry', 'order_id', p_order.id, 'status', p_order.status)
    );
  end if;
exception when others then
  -- History and notifications must never undo the change itself.
  raise warning 'laundry_record: %', sqlerrm;
end;
$$;

revoke all on function public.laundry_record(public.laundry_orders, laundry_order_status, text, double precision, double precision, uuid, text, text)
  from public, anon, authenticated;

/** A verified rider takes an order that is waiting for pickup. */
create or replace function public.laundry_accept_order(p_order_id uuid)
returns public.laundry_orders
language plpgsql
security definer
set search_path = public
as $$
declare
  me uuid := auth.uid();
  o public.laundry_orders;
begin
  if me is null then
    raise exception 'Please sign in first.' using errcode = '42501';
  end if;
  if not (public.is_active_rider(me) or public.is_admin()) then
    raise exception 'Laundry pickups are for verified riders. Activate your rider account first.' using errcode = '42501';
  end if;

  select * into o from public.laundry_orders where id = p_order_id for update;
  if not found then
    raise exception 'That order no longer exists.' using errcode = 'P0002';
  end if;
  if o.student_id = me then
    raise exception 'You cannot pick up your own order.' using errcode = '42501';
  end if;
  if o.status <> 'pending' or o.pickup_driver_id is not null then
    raise exception 'Another rider already took this order.' using errcode = 'P0001';
  end if;

  update public.laundry_orders
  set pickup_driver_id = me, status = 'assigned'
  where id = o.id
  returning * into o;

  perform public.laundry_record(o, 'pending', 'Rider accepted the pickup', null, null,
    o.student_id, 'A rider is coming for your laundry',
    'Your Chapa Express pickup has been accepted.');
  return o;
end;
$$;

/**
 * Moves an order one step on. The rider walks it from pickup to hand-over,
 * the student confirms it, staff can set anything.
 */
create or replace function public.laundry_update_status(
  p_order_id uuid,
  p_status laundry_order_status,
  p_note text default null,
  p_lat double precision default null,
  p_lng double precision default null
) returns public.laundry_orders
language plpgsql
security definer
set search_path = public
as $$
declare
  me uuid := auth.uid();
  o public.laundry_orders;
  previous laundry_order_status;
  staff boolean := public.is_admin();
  is_driver boolean;
  allowed boolean := false;
  title text;
  body text;
begin
  if me is null then
    raise exception 'Please sign in first.' using errcode = '42501';
  end if;
  if p_status = 'cancelled' then
    raise exception 'Use cancel to cancel an order.' using errcode = '22023';
  end if;

  select * into o from public.laundry_orders where id = p_order_id for update;
  if not found then
    raise exception 'That order no longer exists.' using errcode = 'P0002';
  end if;
  previous := o.status;
  if previous in ('completed', 'cancelled') then
    raise exception 'This order is already closed.' using errcode = 'P0001';
  end if;

  is_driver := me in (o.pickup_driver_id, o.delivery_driver_id);

  allowed := staff
    or (is_driver and (previous, p_status) in (
         ('assigned'::laundry_order_status, 'picked_up'::laundry_order_status),
         ('picked_up', 'in_cleaning'),
         ('in_cleaning', 'cleaned'),
         ('cleaned', 'out_for_delivery'),
         ('out_for_delivery', 'delivered')))
    or (me = o.student_id and previous = 'delivered' and p_status = 'completed');

  if not allowed then
    raise exception 'This order cannot go from % to % — or it is not yours to update.',
      replace(previous::text, '_', ' '), replace(p_status::text, '_', ' ')
      using errcode = '42501';
  end if;

  update public.laundry_orders
  set status = p_status,
      actual_pickup_time = case when p_status = 'picked_up' then now() else actual_pickup_time end,
      actual_delivery_time = case when p_status = 'delivered' then now() else actual_delivery_time end,
      completed_at = case when p_status = 'completed' then now() else completed_at end,
      delivery_driver_id = case
        when p_status = 'out_for_delivery' and delivery_driver_id is null and not staff then me
        else delivery_driver_id end
  where id = o.id
  returning * into o;

  title := case p_status
    when 'picked_up' then 'Your laundry has been collected'
    when 'in_cleaning' then 'Your laundry is being cleaned'
    when 'cleaned' then 'Your laundry is clean'
    when 'out_for_delivery' then 'Your laundry is on the way back'
    when 'delivered' then 'Your laundry has been delivered'
    when 'completed' then 'Order confirmed'
    else 'Laundry order updated' end;
  body := case p_status
    when 'delivered' then 'Check everything is there, then confirm in the app.'
    when 'completed' then 'The student confirmed they received everything.'
    else 'Tap to follow your order.' end;

  perform public.laundry_record(o, previous, p_note, p_lat, p_lng,
    case when p_status = 'completed' then coalesce(o.delivery_driver_id, o.pickup_driver_id) else o.student_id end,
    title, body);
  return o;
end;
$$;

/** The student cancels before pickup; staff can cancel any open order. */
create or replace function public.laundry_cancel_order(p_order_id uuid, p_reason text default null)
returns public.laundry_orders
language plpgsql
security definer
set search_path = public
as $$
declare
  me uuid := auth.uid();
  o public.laundry_orders;
  previous laundry_order_status;
begin
  if me is null then
    raise exception 'Please sign in first.' using errcode = '42501';
  end if;

  select * into o from public.laundry_orders where id = p_order_id for update;
  if not found then
    raise exception 'That order no longer exists.' using errcode = 'P0002';
  end if;
  previous := o.status;

  if not public.is_admin() then
    if o.student_id <> me then
      raise exception 'Only the person who placed this order can cancel it.' using errcode = '42501';
    end if;
    if previous not in ('pending', 'assigned') then
      raise exception 'Your clothes have already been collected, so this order can no longer be cancelled.'
        using errcode = 'P0001';
    end if;
  elsif previous in ('completed', 'cancelled') then
    raise exception 'This order is already closed.' using errcode = 'P0001';
  end if;

  update public.laundry_orders
  set status = 'cancelled',
      cancelled_at = now(),
      cancelled_reason = nullif(btrim(coalesce(p_reason, '')), '')
  where id = o.id
  returning * into o;

  perform public.laundry_record(o, previous, o.cancelled_reason, null, null,
    case when me = o.student_id then o.pickup_driver_id else o.student_id end,
    'Laundry order cancelled', coalesce(o.cancelled_reason, 'This pickup is no longer needed.'));
  return o;
end;
$$;

/** The student rates a completed order. */
create or replace function public.laundry_rate_order(p_order_id uuid, p_rating integer, p_review text default null)
returns public.laundry_orders
language plpgsql
security definer
set search_path = public
as $$
declare
  o public.laundry_orders;
begin
  if p_rating is null or p_rating not between 1 and 5 then
    raise exception 'Choose a rating from 1 to 5.' using errcode = '22023';
  end if;

  update public.laundry_orders
  set student_rating = p_rating,
      student_review = nullif(btrim(coalesce(p_review, '')), '')
  where id = p_order_id and student_id = auth.uid() and status = 'completed'
  returning * into o;

  if not found then
    raise exception 'You can rate an order once you have confirmed it.' using errcode = 'P0001';
  end if;
  return o;
end;
$$;

revoke all on function public.laundry_accept_order(uuid) from public, anon;
revoke all on function public.laundry_update_status(uuid, laundry_order_status, text, double precision, double precision) from public, anon;
revoke all on function public.laundry_cancel_order(uuid, text) from public, anon;
revoke all on function public.laundry_rate_order(uuid, integer, text) from public, anon;
grant execute on function public.laundry_accept_order(uuid) to authenticated;
grant execute on function public.laundry_update_status(uuid, laundry_order_status, text, double precision, double precision) to authenticated;
grant execute on function public.laundry_cancel_order(uuid, text) to authenticated;
grant execute on function public.laundry_rate_order(uuid, integer, text) to authenticated;

/* -------------------------------------------------------------------------- */
-- Check it:
--   select status, count(*) from public.laundry_orders group by status;
--   select o.id, e.from_status, e.to_status, e.note, e.created_at
--   from public.laundry_order_events e join public.laundry_orders o on o.id = e.order_id
--   order by e.created_at desc limit 20;


-- ############################################################################
-- Optional: move unanswered rider offers on every 30 seconds even when nobody
-- has the app open. Does nothing unless pg_cron is enabled
-- (Dashboard → Integrations → Cron). Without it, offers still move on whenever
-- a rider or the sender has the app open.
-- ############################################################################

do $$
begin
  if exists (select 1 from pg_extension where extname = 'pg_cron') then
    perform cron.schedule('sweep-delivery-offers', '30 seconds', 'select public.sweep_delivery_offers()');
  end if;
end $$;

-- Done. Quick check — each line should return one row:
--   select 'delivery_offers' where to_regclass('public.delivery_offers') is not null;
--   select 'laundry_orders' where to_regclass('public.laundry_orders') is not null;
--   select 'pushed_at' from information_schema.columns where table_name = 'notifications' and column_name = 'pushed_at';
--   select 'push trigger' from pg_trigger where tgname = 'notifications_push';
