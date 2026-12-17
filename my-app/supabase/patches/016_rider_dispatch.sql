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
