-- 010_delivery_pricing.sql
--
-- Fair delivery pricing — the Errands formula, priced for Zambia.
--
--   Trip fare = Base + Distance fare + Time fare (+ half the distance again
--               for a return leg)
--   Adjusted  = Trip fare × Town factor × Busy factor × (1 − Saver discount)
--   Charged   = max(Minimum fare, Adjusted), rounded to the nearest K1
--   Total     = Charged + Extra stops + Booking fee
--
-- Distance is priced in bands (0–5 km, 5–15 km, beyond) so long trips cost
-- less per km, and every per-km rate is "pump price ÷ km per litre + a fixed
-- wear-and-pay allowance", so prices follow the ERB's monthly fuel price
-- automatically once an admin enters it. The busy factor never exceeds the
-- cap (1.3× by default); Pamodzi (shared) and scheduled deliveries never pay
-- it at all.
--
-- What this adds:
--   1. delivery_settings, delivery_vehicle_rates, delivery_towns — the rate
--      card, editable from the admin console.
--   2. delivery_quotes + quote_delivery() — prices for every vehicle at once,
--      saved for a few minutes so the price the customer saw is the price
--      they pay.
--   3. Smart Market: stores choose flat, calculated or free delivery, and
--      place_order() takes the chosen quote.
--   4. Send a parcel: create_delivery_errand() posts a delivery errand at the
--      calculated price, with its drop-off point.
--   5. Admin functions to change rates, fuel prices and town factors.
--
-- Errands does not collect money in the app yet, so the rider's share and the
-- platform's (commission + booking fee) are recorded on each quote for
-- reporting; nothing is deducted.
--
-- Safe to run more than once. Run after 001–009 (needs 007's Smart Market).

do $$
begin
  if to_regclass('public.market_stores') is null or to_regclass('public.orders') is null then
    raise exception 'Run 007_smart_market.sql first — this patch extends Smart Market orders.';
  end if;
end;
$$;

/* -------------------------------------------------------------------------- */
/* 1. The rate card                                                            */
/* -------------------------------------------------------------------------- */

create table if not exists public.delivery_settings (
  id smallint primary key default 1 check (id = 1),
  -- ERB pump prices, entered monthly.
  petrol_price numeric(8, 2) not null default 25.29,
  diesel_price numeric(8, 2) not null default 26.86,
  fuel_price_month date not null default date_trunc('month', now())::date,
  booking_fee numeric(8, 2) not null default 2,
  commission_rate numeric(5, 4) not null default 0.12,
  busy_cap numeric(4, 2) not null default 1.30,
  -- Applied in the weekday rush hours unless a town has an override.
  peak_factor numeric(4, 2) not null default 1.10,
  pamodzi_discount numeric(4, 3) not null default 0.25,
  scheduled_discount numeric(4, 3) not null default 0.15,
  extra_stop_fee numeric(8, 2) not null default 5,
  return_trip_rate numeric(4, 3) not null default 0.5,
  free_wait_minutes integer not null default 5,
  quote_ttl_minutes integer not null default 10,
  default_town_factor numeric(4, 2) not null default 1.00,
  updated_by uuid references public.profiles (id) on delete set null,
  updated_at timestamptz not null default now(),
  constraint delivery_settings_sane check (
    petrol_price > 0 and diesel_price > 0
    and booking_fee between 0 and 100
    and commission_rate between 0 and 0.5
    and busy_cap between 1 and 2
    and peak_factor between 1 and 2
    and pamodzi_discount between 0 and 0.6
    and scheduled_discount between 0 and 0.6
    and extra_stop_fee between 0 and 200
    and return_trip_rate between 0 and 1
    and free_wait_minutes between 0 and 60
    and quote_ttl_minutes between 2 and 120
    and default_town_factor between 0.5 and 1.5
  )
);

insert into public.delivery_settings (id) values (1) on conflict (id) do nothing;

create table if not exists public.delivery_vehicle_rates (
  vehicle text primary key check (vehicle in ('bicycle', 'motorbike', 'car', 'van')),
  label text not null,
  fuel text not null check (fuel in ('none', 'petrol', 'diesel')),
  km_per_litre numeric(6, 2),
  base_fare numeric(8, 2) not null,
  -- Per km on top of fuel: first 5 km, 5–15 km, beyond 15 km.
  allowance_short numeric(8, 2) not null,
  allowance_mid numeric(8, 2) not null,
  allowance_long numeric(8, 2) not null,
  per_minute numeric(8, 2) not null,
  minimum_fare numeric(8, 2) not null,
  -- Charged after the free waiting minutes (shown to customers).
  wait_per_minute numeric(8, 2) not null,
  -- Used to estimate time when no road route is available, and for bicycles.
  speed_kmh numeric(6, 2) not null,
  max_km numeric(6, 2),
  max_parcel text not null check (max_parcel in ('small', 'medium', 'large', 'bulky')),
  sort_order smallint not null default 0,
  is_active boolean not null default true,
  updated_at timestamptz not null default now(),
  constraint delivery_vehicle_rates_sane check (
    (fuel = 'none' or km_per_litre > 0)
    and base_fare >= 0 and allowance_short >= 0 and allowance_mid >= 0 and allowance_long >= 0
    and per_minute >= 0 and minimum_fare >= 0 and wait_per_minute >= 0
    and speed_kmh > 0 and (max_km is null or max_km > 0)
  )
);

-- With petrol at K25.29 these give K3.50 / K3.00 / K2.50 per km for a
-- motorbike, K6 / K5 / K4 for a car and (diesel K26.86) K10 / K9 / K8 for a van.
insert into public.delivery_vehicle_rates (
  vehicle, label, fuel, km_per_litre, base_fare,
  allowance_short, allowance_mid, allowance_long,
  per_minute, minimum_fare, wait_per_minute, speed_kmh, max_km, max_parcel, sort_order
) values
  ('bicycle',   'Bicycle',      'none',   null, 6,  3.00, 3.00, 3.00, 0.25, 12,  0.50, 12, 6,    'small',  10),
  ('motorbike', 'Motorbike',    'petrol', 35,   10, 2.78, 2.28, 1.78, 0.40, 20,  0.50, 25, null, 'medium', 20),
  ('car',       'Car',          'petrol', 14,   15, 4.19, 3.19, 2.19, 0.60, 35,  1.00, 22, null, 'large',  30),
  ('van',       'Van / Canter', 'diesel', 9,    60, 7.02, 6.02, 5.02, 1.20, 150, 2.00, 20, null, 'bulky',  40)
on conflict (vehicle) do nothing;

create table if not exists public.delivery_towns (
  town text primary key check (town = lower(btrim(town)) and char_length(town) between 2 and 60),
  label text not null,
  factor numeric(4, 2) not null default 1 check (factor between 0.5 and 1.5),
  -- Set by an admin when a town is unusually busy (rain, an event).
  busy_override numeric(4, 2) check (busy_override is null or busy_override between 1 and 2),
  updated_at timestamptz not null default now()
);

insert into public.delivery_towns (town, label, factor) values
  ('lusaka', 'Lusaka', 1.00),
  ('chongwe', 'Chongwe', 0.95),
  ('kitwe', 'Kitwe', 0.95),
  ('ndola', 'Ndola', 0.95),
  ('livingstone', 'Livingstone', 0.95),
  ('kabwe', 'Kabwe', 0.90),
  ('chingola', 'Chingola', 0.90),
  ('mufulira', 'Mufulira', 0.90),
  ('luanshya', 'Luanshya', 0.90),
  ('solwezi', 'Solwezi', 0.90),
  ('mazabuka', 'Mazabuka', 0.90),
  ('kasama', 'Kasama', 0.85),
  ('mansa', 'Mansa', 0.85),
  ('chipata', 'Chipata', 0.85),
  ('mongu', 'Mongu', 0.85),
  ('choma', 'Choma', 0.85)
on conflict (town) do nothing;

-- The rate card is public: customers can see how a price is worked out.
alter table public.delivery_settings enable row level security;
alter table public.delivery_vehicle_rates enable row level security;
alter table public.delivery_towns enable row level security;

drop policy if exists "delivery settings readable" on public.delivery_settings;
create policy "delivery settings readable" on public.delivery_settings
  for select to authenticated using (true);
drop policy if exists "delivery rates readable" on public.delivery_vehicle_rates;
create policy "delivery rates readable" on public.delivery_vehicle_rates
  for select to authenticated using (true);
drop policy if exists "delivery towns readable" on public.delivery_towns;
create policy "delivery towns readable" on public.delivery_towns
  for select to authenticated using (true);

revoke insert, update, delete on public.delivery_settings, public.delivery_vehicle_rates, public.delivery_towns
  from anon, authenticated;

/* -------------------------------------------------------------------------- */
/* 2. Quotes                                                                   */
/* -------------------------------------------------------------------------- */

create table if not exists public.delivery_quotes (
  id uuid primary key default gen_random_uuid(),
  -- One request prices every vehicle; they share a batch.
  batch_id uuid not null,
  user_id uuid not null references auth.users (id) on delete cascade,
  vehicle text not null,
  service text not null check (service in ('standard', 'pamodzi', 'scheduled')),
  parcel_size text not null check (parcel_size in ('small', 'medium', 'large', 'bulky')),
  pickup_latitude double precision not null,
  pickup_longitude double precision not null,
  pickup_label text,
  dropoff_latitude double precision not null,
  dropoff_longitude double precision not null,
  dropoff_label text,
  town text,
  distance_km numeric(8, 2) not null,
  duration_min numeric(8, 1) not null,
  extra_stops smallint not null default 0,
  return_trip boolean not null default false,
  base_fare numeric(10, 2) not null,
  distance_fare numeric(10, 2) not null,
  time_fare numeric(10, 2) not null,
  return_fare numeric(10, 2) not null default 0,
  town_factor numeric(4, 2) not null,
  busy_factor numeric(4, 2) not null,
  discount_rate numeric(4, 3) not null,
  minimum_applied boolean not null,
  trip_fare numeric(10, 2) not null,
  extras numeric(10, 2) not null,
  booking_fee numeric(10, 2) not null,
  total numeric(10, 2) not null,
  rider_earnings numeric(10, 2) not null,
  platform_fee numeric(10, 2) not null,
  fuel_price numeric(8, 2),
  rates jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  expires_at timestamptz not null,
  used_at timestamptz,
  used_for text,
  used_ref uuid
);

create index if not exists delivery_quotes_user_idx on public.delivery_quotes (user_id, created_at desc);
create index if not exists delivery_quotes_batch_idx on public.delivery_quotes (batch_id);

alter table public.delivery_quotes enable row level security;

drop policy if exists "delivery quotes own" on public.delivery_quotes;
create policy "delivery quotes own" on public.delivery_quotes
  for select to authenticated using (user_id = auth.uid() or public.is_admin(auth.uid()));

revoke insert, update, delete on public.delivery_quotes from anon, authenticated;

-- One row per vehicle, available or not, so the app can explain a greyed-out
-- option ("Too far for a bicycle").
drop type if exists public.delivery_option cascade;
create type public.delivery_option as (
  quote_id uuid,
  vehicle text,
  label text,
  available boolean,
  reason text,
  distance_km numeric,
  duration_min numeric,
  eta_min integer,
  base_fare numeric,
  distance_fare numeric,
  time_fare numeric,
  return_fare numeric,
  town_factor numeric,
  busy_factor numeric,
  discount_rate numeric,
  minimum_applied boolean,
  trip_fare numeric,
  extras numeric,
  booking_fee numeric,
  total numeric,
  rider_earnings numeric,
  platform_fee numeric,
  rate_short numeric,
  rate_mid numeric,
  rate_long numeric,
  per_minute numeric,
  minimum_fare numeric,
  wait_per_minute numeric,
  free_wait_minutes integer,
  expires_at timestamptz
);

create or replace function public.quote_delivery(
  p_pickup_lat double precision,
  p_pickup_lng double precision,
  p_dropoff_lat double precision,
  p_dropoff_lng double precision,
  p_distance_km numeric default null,
  p_duration_min numeric default null,
  p_town text default null,
  p_parcel_size text default 'small',
  p_service text default 'standard',
  p_extra_stops integer default 0,
  p_return_trip boolean default false,
  p_pickup_label text default null,
  p_dropoff_label text default null
) returns setof public.delivery_option
language plpgsql
volatile
security definer
set search_path = public
as $$
declare
  me uuid := auth.uid();
  s public.delivery_settings;
  v public.delivery_vehicle_rates;
  t public.delivery_towns;
  o public.delivery_option;
  batch uuid := gen_random_uuid();
  straight numeric;
  dist numeric;
  route_minutes numeric;
  minutes numeric;
  size_rank integer;
  vehicle_rank integer;
  town_key text := lower(btrim(coalesce(p_town, '')));
  v_town_factor numeric;
  busy numeric := 1;
  discount numeric := 0;
  fuel_per_km numeric;
  r1 numeric;
  r2 numeric;
  r3 numeric;
  dfare numeric;
  tfare numeric;
  rfare numeric;
  adjusted numeric;
  charged numeric;
  extra numeric;
  local_now timestamp;
  expires timestamptz;
  qid uuid;
begin
  if me is null then
    raise exception 'Please sign in to get a delivery price.' using errcode = '42501';
  end if;
  if p_pickup_lat is null or p_pickup_lng is null or p_dropoff_lat is null or p_dropoff_lng is null
     or abs(p_pickup_lat) > 90 or abs(p_dropoff_lat) > 90 or abs(p_pickup_lng) > 180 or abs(p_dropoff_lng) > 180
  then
    raise exception 'Choose both the pickup and the drop-off point.' using errcode = '22023';
  end if;
  if coalesce(p_service, 'standard') not in ('standard', 'pamodzi', 'scheduled') then
    raise exception 'Unknown delivery option.' using errcode = '22023';
  end if;
  if coalesce(p_parcel_size, 'small') not in ('small', 'medium', 'large', 'bulky') then
    raise exception 'Unknown parcel size.' using errcode = '22023';
  end if;
  if coalesce(p_extra_stops, 0) not between 0 and 3 then
    raise exception 'Up to three extra stops.' using errcode = '22023';
  end if;

  select * into s from public.delivery_settings where id = 1;
  if not found then
    insert into public.delivery_settings (id) values (1) returning * into s;
  end if;

  -- Old, unused quotes are only clutter.
  delete from public.delivery_quotes
  where user_id = me and used_at is null and expires_at < now() - interval '1 day';

  straight := public.distance_km(p_pickup_lat, p_pickup_lng, p_dropoff_lat, p_dropoff_lng)::numeric;
  if straight > 1000 then
    raise exception 'Deliveries are priced within Zambia — that is too far.' using errcode = '22023';
  end if;

  -- The app sends the road distance from its route; trust it only as far as
  -- geography allows, otherwise use the straight line plus a typical detour.
  if p_distance_km is not null and p_distance_km >= straight * 0.95 and p_distance_km <= straight * 3 + 3 then
    dist := p_distance_km;
  else
    dist := straight * 1.3;
  end if;
  dist := greatest(round(dist, 2), 0.3);

  if p_duration_min is not null and p_duration_min >= dist / 80 * 60 and p_duration_min <= dist / 5 * 60 + 30 then
    route_minutes := p_duration_min;
  end if;

  select * into t from public.delivery_towns where town = town_key;
  v_town_factor := coalesce(t.factor, s.default_town_factor);

  -- Busy pricing: only for "now" deliveries, never above the cap.
  if coalesce(p_service, 'standard') = 'standard' then
    if t.busy_override is not null then
      busy := t.busy_override;
    else
      local_now := now() at time zone 'Africa/Lusaka';
      if extract(isodow from local_now) <= 5 and (
        (local_now::time >= time '06:30' and local_now::time < time '08:30')
        or (local_now::time >= time '16:30' and local_now::time < time '18:30')
      ) then
        busy := s.peak_factor;
      end if;
    end if;
    busy := least(greatest(busy, 1), s.busy_cap);
  end if;

  discount := case coalesce(p_service, 'standard')
    when 'pamodzi' then s.pamodzi_discount
    when 'scheduled' then s.scheduled_discount
    else 0
  end;

  size_rank := case coalesce(p_parcel_size, 'small')
    when 'small' then 1 when 'medium' then 2 when 'large' then 3 else 4 end;
  expires := now() + make_interval(mins => s.quote_ttl_minutes);
  extra := coalesce(p_extra_stops, 0) * s.extra_stop_fee;

  for v in
    select * from public.delivery_vehicle_rates where is_active order by sort_order, vehicle
  loop
    o := null;
    o.vehicle := v.vehicle;
    o.label := v.label;

    fuel_per_km := case v.fuel
      when 'petrol' then s.petrol_price / v.km_per_litre
      when 'diesel' then s.diesel_price / v.km_per_litre
      else 0
    end;
    r1 := round(fuel_per_km + v.allowance_short, 2);
    r2 := round(fuel_per_km + v.allowance_mid, 2);
    r3 := round(fuel_per_km + v.allowance_long, 2);

    -- Bicycles go at their own pace; motor vehicles take the road route's time.
    if v.vehicle = 'bicycle' then
      minutes := dist / v.speed_kmh * 60;
    else
      minutes := coalesce(route_minutes, dist / v.speed_kmh * 60);
    end if;
    minutes := round(minutes, 1);

    dfare := round(
      least(dist, 5) * r1
      + least(greatest(dist - 5, 0), 10) * r2
      + greatest(dist - 15, 0) * r3,
      2
    );
    tfare := round(minutes * v.per_minute, 2);
    rfare := case when coalesce(p_return_trip, false) then round(dfare * s.return_trip_rate, 2) else 0 end;

    adjusted := (v.base_fare + dfare + tfare + rfare) * v_town_factor * busy * (1 - discount);
    charged := round(greatest(v.minimum_fare, adjusted));

    o.distance_km := dist;
    o.duration_min := minutes;
    -- Rough door-to-door time: the rider getting to the pickup, then the trip.
    o.eta_min := ceil(minutes
      + case v.vehicle when 'bicycle' then 15 when 'motorbike' then 10 when 'car' then 12 else 25 end
      + case when p_service = 'pamodzi' then 15 else 0 end)::integer;
    o.base_fare := v.base_fare;
    o.distance_fare := dfare;
    o.time_fare := tfare;
    o.return_fare := rfare;
    o.town_factor := v_town_factor;
    o.busy_factor := busy;
    o.discount_rate := discount;
    o.minimum_applied := v.minimum_fare > adjusted;
    o.trip_fare := charged;
    o.extras := extra;
    o.booking_fee := s.booking_fee;
    o.total := charged + extra + s.booking_fee;
    o.rider_earnings := round(charged * (1 - s.commission_rate) + extra, 2);
    o.platform_fee := o.total - o.rider_earnings;
    o.rate_short := r1;
    o.rate_mid := r2;
    o.rate_long := r3;
    o.per_minute := v.per_minute;
    o.minimum_fare := v.minimum_fare;
    o.wait_per_minute := v.wait_per_minute;
    o.free_wait_minutes := s.free_wait_minutes;

    vehicle_rank := case v.max_parcel
      when 'small' then 1 when 'medium' then 2 when 'large' then 3 else 4 end;

    if size_rank > vehicle_rank then
      o.available := false;
      o.reason := 'Too big for a ' || lower(v.label);
    elsif v.max_km is not null and dist > v.max_km then
      o.available := false;
      o.reason := 'Too far for a ' || lower(v.label) || ' (up to ' || trim_scale(v.max_km) || ' km)';
    else
      o.available := true;
      insert into public.delivery_quotes (
        batch_id, user_id, vehicle, service, parcel_size,
        pickup_latitude, pickup_longitude, pickup_label,
        dropoff_latitude, dropoff_longitude, dropoff_label,
        town, distance_km, duration_min, extra_stops, return_trip,
        base_fare, distance_fare, time_fare, return_fare,
        town_factor, busy_factor, discount_rate, minimum_applied,
        trip_fare, extras, booking_fee, total, rider_earnings, platform_fee,
        fuel_price, rates, expires_at
      ) values (
        batch, me, v.vehicle, coalesce(p_service, 'standard'), coalesce(p_parcel_size, 'small'),
        p_pickup_lat, p_pickup_lng, nullif(btrim(p_pickup_label), ''),
        p_dropoff_lat, p_dropoff_lng, nullif(btrim(p_dropoff_label), ''),
        nullif(town_key, ''), dist, minutes, coalesce(p_extra_stops, 0), coalesce(p_return_trip, false),
        v.base_fare, dfare, tfare, rfare,
        v_town_factor, busy, discount, o.minimum_applied,
        charged, extra, s.booking_fee, o.total, o.rider_earnings, o.platform_fee,
        case v.fuel when 'petrol' then s.petrol_price when 'diesel' then s.diesel_price end,
        jsonb_build_object('short', r1, 'mid', r2, 'long', r3, 'per_minute', v.per_minute, 'minimum', v.minimum_fare),
        expires
      )
      returning id into qid;
      o.quote_id := qid;
      o.expires_at := expires;
    end if;

    return next o;
  end loop;

  return;
end;
$$;

revoke all on function public.quote_delivery(
  double precision, double precision, double precision, double precision,
  numeric, numeric, text, text, text, integer, boolean, text, text
) from public, anon;
grant execute on function public.quote_delivery(
  double precision, double precision, double precision, double precision,
  numeric, numeric, text, text, text, integer, boolean, text, text
) to authenticated;

/**
 * Takes a quote for an order or errand: it must be the caller's, unexpired and
 * unused. Called inside the functions below, never by the app directly.
 */
create or replace function public.claim_delivery_quote(p_quote_id uuid, p_purpose text)
returns public.delivery_quotes
language plpgsql
security definer
set search_path = public
as $$
declare
  q public.delivery_quotes;
begin
  select * into q from public.delivery_quotes where id = p_quote_id for update;
  if not found or q.user_id <> auth.uid() then
    raise exception 'That delivery price is no longer available. Please check the price again.' using errcode = 'P0002';
  end if;
  if q.used_at is not null then
    raise exception 'That delivery price has already been used.' using errcode = '23514';
  end if;
  if q.expires_at < now() then
    raise exception 'That delivery price has expired. Please check the price again.' using errcode = '23514';
  end if;

  update public.delivery_quotes
  set used_at = now(), used_for = p_purpose
  where id = q.id
  returning * into q;
  return q;
end;
$$;

revoke all on function public.claim_delivery_quote(uuid, text) from public, anon, authenticated;

/* -------------------------------------------------------------------------- */
/* 3. Smart Market: flat, calculated or free delivery                          */
/* -------------------------------------------------------------------------- */

alter table public.market_stores
  add column if not exists delivery_pricing text not null default 'flat';

do $$ begin
  alter table public.market_stores
    add constraint market_stores_delivery_pricing_check
    check (delivery_pricing in ('flat', 'calculated', 'free'));
exception when duplicate_object then null; end $$;

alter table public.orders
  add column if not exists delivery_quote_id uuid references public.delivery_quotes (id) on delete set null,
  add column if not exists delivery_vehicle text,
  add column if not exists delivery_service text;

-- Same name, one more (defaulted) parameter. Replaced rather than overloaded:
-- PostgREST cannot choose between overloads.
drop function if exists public.place_order(uuid, integer, text, text, text, double precision, double precision);

create or replace function public.place_order(
  p_product_id uuid,
  p_quantity integer default 1,
  p_delivery_address text default null,
  p_delivery_note text default null,
  p_fulfilment text default 'delivery',
  p_delivery_lat double precision default null,
  p_delivery_lng double precision default null,
  p_quote_id uuid default null
) returns public.orders
language plpgsql
security definer
set search_path = public
as $$
declare
  me uuid := auth.uid();
  item public.products;
  shop public.market_stores;
  has_shop boolean := false;
  allowed boolean := true;
  fee numeric(12, 2) := 0;
  quote public.delivery_quotes;
  has_quote boolean := false;
  result public.orders;
begin
  if me is null then
    raise exception 'Not authenticated' using errcode = '42501';
  end if;
  if to_regprocedure('public.has_active_access(uuid)') is not null then
    execute 'select public.has_active_access($1)' into allowed using me;
    if not coalesce(allowed, false) then
      raise exception 'Your free trial has ended. Subscribe to keep transacting.' using errcode = '42501';
    end if;
  end if;
  if p_quantity is null or p_quantity < 1 then
    raise exception 'Choose at least one.' using errcode = '22023';
  end if;
  if coalesce(p_fulfilment, 'delivery') not in ('delivery', 'pickup') then
    raise exception 'Choose delivery or pickup.' using errcode = '22023';
  end if;

  select * into item from public.products where id = p_product_id for update;
  if not found then
    raise exception 'That listing no longer exists.' using errcode = 'P0002';
  end if;
  if item.seller_id = me then
    raise exception 'You cannot buy your own listing.' using errcode = '23514';
  end if;
  if item.status <> 'active' then
    raise exception 'That listing is not available.' using errcode = '23514';
  end if;
  if item.expires_at is not null and item.expires_at < now() then
    raise exception 'This quick sale has ended.' using errcode = '23514';
  end if;
  if item.quantity < p_quantity then
    raise exception 'Only % left in stock.', item.quantity using errcode = '23514';
  end if;

  if item.store_id is not null then
    select * into shop from public.market_stores where id = item.store_id;
    has_shop := found;
  end if;

  if has_shop then
    if shop.status <> 'active' then
      raise exception '% is not taking orders right now.', shop.name using errcode = '23514';
    end if;
    if not shop.is_open then
      raise exception '% is closed right now. Try again when it opens.', shop.name using errcode = '23514';
    end if;
    if p_fulfilment = 'delivery' and not shop.offers_delivery then
      raise exception '% does not deliver. Choose pickup instead.', shop.name using errcode = '23514';
    end if;
    if p_fulfilment = 'pickup' and not shop.offers_pickup then
      raise exception '% only delivers. Choose delivery instead.', shop.name using errcode = '23514';
    end if;
    if p_fulfilment = 'delivery' then
      if p_delivery_lat is not null and p_delivery_lng is not null
         and shop.latitude is not null and shop.longitude is not null
         and public.distance_km(shop.latitude, shop.longitude, p_delivery_lat, p_delivery_lng) > shop.delivery_radius_km
      then
        raise exception 'That address is outside % delivery area (% km).', shop.name, shop.delivery_radius_km
          using errcode = '23514';
      end if;

      if shop.delivery_pricing = 'free' then
        fee := 0;
      elsif shop.delivery_pricing = 'calculated' then
        if p_quote_id is null then
          raise exception 'Choose how it should be delivered first.' using errcode = '22023';
        end if;
        quote := public.claim_delivery_quote(p_quote_id, 'market_order');
        has_quote := true;
        fee := quote.total;
      else
        fee := shop.delivery_fee;
      end if;
    end if;
  elsif p_fulfilment = 'delivery' and p_quote_id is not null then
    -- A private seller with no fee of their own: the calculated price applies.
    quote := public.claim_delivery_quote(p_quote_id, 'market_order');
    has_quote := true;
    fee := quote.total;
  end if;

  if has_quote then
    -- The price must be for this trip: from the goods, to this drop-off.
    if coalesce(shop.latitude, item.latitude) is not null
       and public.distance_km(quote.pickup_latitude, quote.pickup_longitude,
                              coalesce(shop.latitude, item.latitude), coalesce(shop.longitude, item.longitude)) > 0.5
    then
      raise exception 'That delivery price was for a different pickup point. Please check the price again.'
        using errcode = '23514';
    end if;
    if p_delivery_lat is not null and p_delivery_lng is not null
       and public.distance_km(quote.dropoff_latitude, quote.dropoff_longitude, p_delivery_lat, p_delivery_lng) > 0.3
    then
      raise exception 'The drop-off point changed. Please check the delivery price again.' using errcode = '23514';
    end if;
  end if;

  if p_fulfilment = 'delivery'
     and coalesce(btrim(p_delivery_address), '') = ''
     and (p_delivery_lat is null or p_delivery_lng is null)
  then
    raise exception 'Add where it should be delivered.' using errcode = '22023';
  end if;

  insert into public.orders (
    product_id, buyer_id, seller_id, store_id, quantity, unit_price, total, currency,
    fulfilment, delivery_address, delivery_note, delivery_latitude, delivery_longitude, delivery_fee,
    delivery_quote_id, delivery_vehicle, delivery_service
  )
  values (
    item.id, me, item.seller_id, item.store_id, p_quantity, item.price,
    item.price * p_quantity + fee, item.currency,
    p_fulfilment, nullif(btrim(p_delivery_address), ''), nullif(btrim(p_delivery_note), ''),
    case when p_fulfilment = 'delivery' then p_delivery_lat end,
    case when p_fulfilment = 'delivery' then p_delivery_lng end,
    fee,
    case when has_quote then quote.id end,
    case when has_quote then quote.vehicle end,
    case when has_quote then quote.service end
  )
  returning * into result;

  if has_quote then
    update public.delivery_quotes set used_ref = result.id where id = quote.id;
  end if;

  insert into public.market_order_codes (order_id, code)
  values (result.id, lpad(floor(random() * 10000)::int::text, 4, '0'));

  insert into public.market_order_events (order_id, status, actor_id)
  values (result.id, 'pending', me);

  update public.products
  set quantity = quantity - p_quantity,
      status = case when quantity - p_quantity <= 0 then 'sold' else status end
  where id = item.id;

  perform public.push_notification(
    item.seller_id, 'system',
    case when p_fulfilment = 'pickup' then 'New pickup order' else 'New delivery order' end,
    item.title || ' — ' || p_quantity || ' item(s)'
      || case when has_quote then ' · ' || quote.vehicle || ' delivery' else '' end,
    jsonb_build_object('order_id', result.id, 'product_id', item.id)
  );
  if has_shop and shop.owner_id <> item.seller_id then
    perform public.push_notification(
      shop.owner_id, 'system', 'New order at ' || shop.name,
      item.title || ' — ' || p_quantity || ' item(s)',
      jsonb_build_object('order_id', result.id, 'product_id', item.id)
    );
  end if;

  return result;
end;
$$;

/* -------------------------------------------------------------------------- */
/* 4. Send a parcel                                                            */
/* -------------------------------------------------------------------------- */

alter table public.errands
  add column if not exists dropoff_latitude double precision,
  add column if not exists dropoff_longitude double precision,
  add column if not exists dropoff_label text,
  add column if not exists parcel_size text,
  add column if not exists delivery_vehicle text,
  add column if not exists delivery_service text,
  add column if not exists delivery_quote_id uuid references public.delivery_quotes (id) on delete set null;

/**
 * Posts a delivery as an errand, priced by the formula: riders nearby see it
 * in their feed like any other errand, with the price already fair.
 */
create or replace function public.create_delivery_errand(
  p_quote_id uuid,
  p_details text default null
) returns public.errands
language plpgsql
security definer
set search_path = public
as $$
declare
  me uuid := auth.uid();
  allowed boolean := true;
  enabled boolean := true;
  q public.delivery_quotes;
  v_category uuid;
  vehicle_label text;
  v_title text;
  v_body text;
  result public.errands;
begin
  if me is null then
    raise exception 'Not authenticated' using errcode = '42501';
  end if;
  if to_regprocedure('public.has_active_access(uuid)') is not null then
    execute 'select public.has_active_access($1)' into allowed using me;
    if not coalesce(allowed, false) then
      raise exception 'Your free trial has ended. Subscribe to keep transacting.' using errcode = '42501';
    end if;
  end if;
  if to_regprocedure('public.feature_enabled(text)') is not null then
    execute 'select public.feature_enabled($1)' into enabled using 'delivery';
    if not coalesce(enabled, true) then
      raise exception 'Sending parcels is switched off right now. Please try again later.' using errcode = 'P0001';
    end if;
  end if;

  q := public.claim_delivery_quote(p_quote_id, 'errand');

  select id into v_category from public.categories where slug = 'delivery';
  select label into vehicle_label from public.delivery_vehicle_rates where vehicle = q.vehicle;
  vehicle_label := coalesce(vehicle_label, initcap(q.vehicle));

  v_title := left(
    vehicle_label || ' delivery to ' || coalesce(nullif(split_part(q.dropoff_label, ',', 1), ''), 'drop-off'),
    120
  );
  v_body := left(
    coalesce(nullif(btrim(p_details), '') || E'\n\n', '')
      || 'Pickup: ' || coalesce(q.pickup_label, 'pin on the map') || E'\n'
      || 'Drop-off: ' || coalesce(q.dropoff_label, 'pin on the map') || E'\n'
      || 'Parcel: ' || initcap(q.parcel_size) || ' · ' || vehicle_label
      || case q.service when 'pamodzi' then ' · Pamodzi (shared)' when 'scheduled' then ' · Within 3 hours' else '' end
      || case when q.return_trip then ' · Return trip' else '' end || E'\n'
      || 'About ' || trim_scale(q.distance_km) || ' km, ' || round(q.duration_min) || ' min. '
      || 'Price worked out by the Errands fair-price formula.',
    4000
  );

  insert into public.errands (
    client_id, category_id, title, description, budget_amount, currency,
    address_label, city, latitude, longitude, is_urgent, deadline,
    dropoff_latitude, dropoff_longitude, dropoff_label, parcel_size,
    delivery_vehicle, delivery_service, delivery_quote_id
  ) values (
    me, v_category, v_title, v_body, q.total, 'ZMW',
    q.pickup_label, initcap(q.town), q.pickup_latitude, q.pickup_longitude,
    q.service = 'standard',
    case when q.service = 'scheduled' then now() + interval '3 hours' end,
    q.dropoff_latitude, q.dropoff_longitude, q.dropoff_label, q.parcel_size,
    q.vehicle, q.service, q.id
  )
  returning * into result;

  update public.delivery_quotes set used_ref = result.id where id = q.id;

  return result;
end;
$$;

revoke all on function public.create_delivery_errand(uuid, text) from public, anon;
grant execute on function public.create_delivery_errand(uuid, text) to authenticated;

-- A "Send a parcel" switch for the admin console (patch 006).
do $$
begin
  if to_regclass('public.app_features') is not null then
    insert into public.app_features (key, label, description, category, enabled, value)
    values (
      'delivery', 'Send a parcel',
      'Members can send parcels by bicycle, motorbike, car or van at prices set by the delivery formula.',
      'marketplace', true, '{}'::jsonb
    )
    on conflict (key) do nothing;
  end if;
end;
$$;

/* -------------------------------------------------------------------------- */
/* 5. Admin                                                                    */
/* -------------------------------------------------------------------------- */

do $$
begin
  if to_regtype('public.admin_action_kind') is not null then
    execute 'alter type public.admin_action_kind add value if not exists ''pricing_changed''';
  end if;
end;
$$;

create or replace function public.can_manage_delivery_pricing()
returns boolean
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  ok boolean;
begin
  if to_regprocedure('public.is_full_admin(uuid)') is not null then
    execute 'select public.is_full_admin($1)' into ok using auth.uid();
    return coalesce(ok, false);
  end if;
  return coalesce(public.is_admin(auth.uid()), false);
end;
$$;

/** Writes to the audit log when patches 002/006 are installed. */
create or replace function public.log_delivery_pricing_change(p_note text, p_meta jsonb)
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  if to_regprocedure('public.log_admin_action(admin_action_kind, uuid, text, jsonb)') is not null then
    execute 'select public.log_admin_action($1::admin_action_kind, $2, $3, $4)'
      using 'pricing_changed', null::uuid, p_note, p_meta;
  end if;
exception when others then
  -- The audit log must never block a price change.
  null;
end;
$$;

revoke all on function public.can_manage_delivery_pricing() from public, anon;
grant execute on function public.can_manage_delivery_pricing() to authenticated;
revoke all on function public.log_delivery_pricing_change(text, jsonb) from public, anon, authenticated;

create or replace function public.admin_update_delivery_settings(p_patch jsonb)
returns public.delivery_settings
language plpgsql
security definer
set search_path = public
as $$
declare
  result public.delivery_settings;
begin
  if not public.can_manage_delivery_pricing() then
    raise exception 'Only administrators can change delivery prices.' using errcode = '42501';
  end if;

  update public.delivery_settings set
    petrol_price = coalesce((p_patch ->> 'petrol_price')::numeric, petrol_price),
    diesel_price = coalesce((p_patch ->> 'diesel_price')::numeric, diesel_price),
    fuel_price_month = case
      when p_patch ? 'petrol_price' or p_patch ? 'diesel_price' then date_trunc('month', now())::date
      else fuel_price_month
    end,
    booking_fee = coalesce((p_patch ->> 'booking_fee')::numeric, booking_fee),
    commission_rate = coalesce((p_patch ->> 'commission_rate')::numeric, commission_rate),
    busy_cap = coalesce((p_patch ->> 'busy_cap')::numeric, busy_cap),
    peak_factor = coalesce((p_patch ->> 'peak_factor')::numeric, peak_factor),
    pamodzi_discount = coalesce((p_patch ->> 'pamodzi_discount')::numeric, pamodzi_discount),
    scheduled_discount = coalesce((p_patch ->> 'scheduled_discount')::numeric, scheduled_discount),
    extra_stop_fee = coalesce((p_patch ->> 'extra_stop_fee')::numeric, extra_stop_fee),
    return_trip_rate = coalesce((p_patch ->> 'return_trip_rate')::numeric, return_trip_rate),
    free_wait_minutes = coalesce((p_patch ->> 'free_wait_minutes')::integer, free_wait_minutes),
    quote_ttl_minutes = coalesce((p_patch ->> 'quote_ttl_minutes')::integer, quote_ttl_minutes),
    default_town_factor = coalesce((p_patch ->> 'default_town_factor')::numeric, default_town_factor),
    updated_by = auth.uid(),
    updated_at = now()
  where id = 1
  returning * into result;

  perform public.log_delivery_pricing_change('Delivery pricing settings changed', p_patch);
  return result;
end;
$$;

create or replace function public.admin_update_delivery_vehicle(p_vehicle text, p_patch jsonb)
returns public.delivery_vehicle_rates
language plpgsql
security definer
set search_path = public
as $$
declare
  result public.delivery_vehicle_rates;
begin
  if not public.can_manage_delivery_pricing() then
    raise exception 'Only administrators can change delivery prices.' using errcode = '42501';
  end if;

  update public.delivery_vehicle_rates set
    label = coalesce(nullif(btrim(p_patch ->> 'label'), ''), label),
    km_per_litre = coalesce((p_patch ->> 'km_per_litre')::numeric, km_per_litre),
    base_fare = coalesce((p_patch ->> 'base_fare')::numeric, base_fare),
    allowance_short = coalesce((p_patch ->> 'allowance_short')::numeric, allowance_short),
    allowance_mid = coalesce((p_patch ->> 'allowance_mid')::numeric, allowance_mid),
    allowance_long = coalesce((p_patch ->> 'allowance_long')::numeric, allowance_long),
    per_minute = coalesce((p_patch ->> 'per_minute')::numeric, per_minute),
    minimum_fare = coalesce((p_patch ->> 'minimum_fare')::numeric, minimum_fare),
    wait_per_minute = coalesce((p_patch ->> 'wait_per_minute')::numeric, wait_per_minute),
    speed_kmh = coalesce((p_patch ->> 'speed_kmh')::numeric, speed_kmh),
    max_km = case when p_patch ? 'max_km' then (p_patch ->> 'max_km')::numeric else max_km end,
    is_active = coalesce((p_patch ->> 'is_active')::boolean, is_active),
    updated_at = now()
  where vehicle = p_vehicle
  returning * into result;

  if not found then
    raise exception 'Unknown vehicle %', p_vehicle using errcode = 'P0002';
  end if;

  perform public.log_delivery_pricing_change(result.label || ' rates changed', p_patch || jsonb_build_object('vehicle', p_vehicle));
  return result;
end;
$$;

create or replace function public.admin_upsert_delivery_town(
  p_town text,
  p_factor numeric,
  p_busy_override numeric default null
) returns public.delivery_towns
language plpgsql
security definer
set search_path = public
as $$
declare
  result public.delivery_towns;
  key text := lower(btrim(p_town));
begin
  if not public.can_manage_delivery_pricing() then
    raise exception 'Only administrators can change delivery prices.' using errcode = '42501';
  end if;

  insert into public.delivery_towns (town, label, factor, busy_override)
  values (key, initcap(btrim(p_town)), p_factor, p_busy_override)
  on conflict (town) do update
    set factor = excluded.factor,
        busy_override = excluded.busy_override,
        updated_at = now()
  returning * into result;

  perform public.log_delivery_pricing_change(
    result.label || ' delivery pricing changed',
    jsonb_build_object('town', key, 'factor', p_factor, 'busy_override', p_busy_override)
  );
  return result;
end;
$$;

create or replace function public.admin_delete_delivery_town(p_town text)
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  if not public.can_manage_delivery_pricing() then
    raise exception 'Only administrators can change delivery prices.' using errcode = '42501';
  end if;
  delete from public.delivery_towns where town = lower(btrim(p_town));
  perform public.log_delivery_pricing_change('Delivery town removed', jsonb_build_object('town', lower(btrim(p_town))));
end;
$$;

revoke all on function public.admin_update_delivery_settings(jsonb) from public, anon;
revoke all on function public.admin_update_delivery_vehicle(text, jsonb) from public, anon;
revoke all on function public.admin_upsert_delivery_town(text, numeric, numeric) from public, anon;
revoke all on function public.admin_delete_delivery_town(text) from public, anon;
grant execute on function public.admin_update_delivery_settings(jsonb) to authenticated;
grant execute on function public.admin_update_delivery_vehicle(text, jsonb) to authenticated;
grant execute on function public.admin_upsert_delivery_town(text, numeric, numeric) to authenticated;
grant execute on function public.admin_delete_delivery_town(text) to authenticated;
