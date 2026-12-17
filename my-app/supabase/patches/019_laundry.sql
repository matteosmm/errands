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
