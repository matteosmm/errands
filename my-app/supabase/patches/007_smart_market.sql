-- ============================================================================
-- ERRANDS — patch 007: Smart Market
--
-- Run in the Supabase SQL editor. Needs the base schema and patch 004
-- (marketplace tables) — it checks, and says so if they are missing. It
-- creates the storefront tables itself if that migration was never applied,
-- and works with or without patches 005 and 006. Safe to run more than once.
--
-- What it adds
--   • stores say what kind of business they are and how they hand goods over:
--     pickup, delivery (with a fee and a delivery radius), opening hours
--   • quick sales: personal listings that end on their own
--   • orders carry their fulfilment (delivery or pickup), the drop-off pin, a
--     status timeline, a handover code, and the courier's live position
--   • a `ready` stage between accepted and on-the-way / collected
--   • nearby_stores() for the map, and a richer browse_products()
--   • store staff can see and fulfil their store's orders, not only the owner
-- ============================================================================

/* -------------------------------------------------------------------------- */
/* 0. Prerequisites                                                            */
/* -------------------------------------------------------------------------- */

-- Smart Market extends the products and orders tables from patch 004. Those
-- carry enums, policies and storage the app relies on, so they are not
-- recreated here — stop early with a clear instruction instead of failing
-- half-way with a confusing "relation does not exist".
do $$
begin
  if to_regclass('public.products') is null
     or to_regclass('public.orders') is null
     or to_regclass('public.product_images') is null
     or to_regclass('public.product_categories') is null
  then
    raise exception using
      message = 'Smart Market needs the marketplace tables first.',
      hint = 'Run supabase/patches/004_marketplace_and_professional.sql in the SQL editor, then run this file again.';
  end if;
end $$;

/* -------------------------------------------------------------------------- */
/* 0b. Store tables                                                            */
/* -------------------------------------------------------------------------- */

-- The same storefront tables as migrations/20260921000000_marketplace_stores.sql,
-- created here if that migration was never applied. Every statement is
-- idempotent, so on a project that did apply it this section changes nothing.

create table if not exists public.market_stores (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references public.profiles(id) on delete cascade,
  slug text not null unique,
  name text not null,
  description text not null default '',
  logo_url text,
  cover_url text,
  phone text,
  email text,
  website text,
  city text,
  address_label text,
  latitude double precision,
  longitude double precision,
  status text not null default 'active'
    check (status in ('draft', 'pending', 'active', 'suspended', 'closed')),
  is_open boolean not null default true,
  is_verified boolean not null default false,
  business_hours jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint market_stores_name_length check (char_length(trim(name)) between 2 and 100),
  constraint market_stores_slug_format check (slug ~ '^[a-z0-9]+(?:-[a-z0-9]+)*$'),
  constraint market_stores_description_length check (char_length(description) <= 2000)
);

create table if not exists public.market_store_members (
  store_id uuid not null references public.market_stores(id) on delete cascade,
  user_id uuid not null references public.profiles(id) on delete cascade,
  role text not null default 'staff' check (role in ('manager', 'staff')),
  created_at timestamptz not null default now(),
  primary key (store_id, user_id)
);

alter table public.products
  add column if not exists store_id uuid references public.market_stores(id) on delete set null;

create index if not exists market_stores_owner_idx
  on public.market_stores (owner_id, created_at desc);
create index if not exists market_stores_public_idx
  on public.market_stores (status, is_open, name)
  where status = 'active';
create index if not exists market_store_members_user_idx
  on public.market_store_members (user_id, store_id);
create index if not exists products_store_active_idx
  on public.products (store_id, created_at desc)
  where store_id is not null and status = 'active';

drop trigger if exists market_stores_set_updated_at on public.market_stores;
create trigger market_stores_set_updated_at
  before update on public.market_stores
  for each row execute function public.set_updated_at();

alter table public.market_stores enable row level security;
alter table public.market_store_members enable row level security;

drop policy if exists market_stores_select on public.market_stores;
create policy market_stores_select on public.market_stores
  for select to authenticated, anon
  using (status = 'active' or owner_id = (select auth.uid()) or public.is_admin());

drop policy if exists market_stores_insert on public.market_stores;
create policy market_stores_insert on public.market_stores
  for insert to authenticated
  with check (
    owner_id = (select auth.uid())
    and status in ('draft', 'active')
    and not exists (
      select 1 from public.profiles p
      where p.id = (select auth.uid()) and p.is_suspended
    )
  );

drop policy if exists market_stores_update on public.market_stores;
create policy market_stores_update on public.market_stores
  for update to authenticated
  using (
    (owner_id = (select auth.uid()) and status in ('draft', 'active', 'closed'))
    or public.is_admin()
  )
  with check (
    (owner_id = (select auth.uid()) and status in ('draft', 'active', 'closed'))
    or public.is_admin()
  );

drop policy if exists market_stores_delete on public.market_stores;
create policy market_stores_delete on public.market_stores
  for delete to authenticated
  using (owner_id = (select auth.uid()) or public.is_admin());

drop policy if exists market_store_members_select on public.market_store_members;
create policy market_store_members_select on public.market_store_members
  for select to authenticated
  using (
    user_id = (select auth.uid())
    or exists (
      select 1 from public.market_stores s
      where s.id = store_id and s.owner_id = (select auth.uid())
    )
    or public.is_admin()
  );

drop policy if exists market_store_members_insert on public.market_store_members;
create policy market_store_members_insert on public.market_store_members
  for insert to authenticated
  with check (
    exists (
      select 1 from public.market_stores s
      where s.id = store_id and s.owner_id = (select auth.uid())
    )
    or public.is_admin()
  );

drop policy if exists market_store_members_update on public.market_store_members;
create policy market_store_members_update on public.market_store_members
  for update to authenticated
  using (
    exists (
      select 1 from public.market_stores s
      where s.id = store_id and s.owner_id = (select auth.uid())
    )
    or public.is_admin()
  )
  with check (
    exists (
      select 1 from public.market_stores s
      where s.id = store_id and s.owner_id = (select auth.uid())
    )
    or public.is_admin()
  );

drop policy if exists market_store_members_delete on public.market_store_members;
create policy market_store_members_delete on public.market_store_members
  for delete to authenticated
  using (
    exists (
      select 1 from public.market_stores s
      where s.id = store_id and s.owner_id = (select auth.uid())
    )
    or public.is_admin()
  );

-- A listing may be assigned only to a store its seller owns or staffs.
-- Personal listings (quick sales) keep a null store_id.
drop policy if exists products_insert_own on public.products;
create policy products_insert_own on public.products
  for insert to authenticated
  with check (
    seller_id = (select auth.uid())
    and not exists (
      select 1 from public.profiles p
      where p.id = (select auth.uid()) and p.is_suspended
    )
    and (
      store_id is null
      or exists (
        select 1 from public.market_stores s
        where s.id = store_id and s.owner_id = (select auth.uid())
      )
      or exists (
        select 1 from public.market_store_members m
        where m.store_id = products.store_id and m.user_id = (select auth.uid())
      )
    )
  );

drop policy if exists products_update_own on public.products;
create policy products_update_own on public.products
  for update to authenticated
  using (seller_id = (select auth.uid()) or public.is_admin())
  with check (
    (seller_id = (select auth.uid()) or public.is_admin())
    and (
      store_id is null
      or exists (
        select 1 from public.market_stores s
        where s.id = store_id and s.owner_id = (select auth.uid())
      )
      or exists (
        select 1 from public.market_store_members m
        where m.store_id = products.store_id and m.user_id = (select auth.uid())
      )
      or public.is_admin()
    )
  );

grant select on public.market_stores to anon, authenticated;
grant insert, delete on public.market_stores to authenticated;
grant update (
  slug, name, description, logo_url, cover_url, phone, email, website,
  city, address_label, latitude, longitude, status, is_open, business_hours
) on public.market_stores to authenticated;
grant select, insert, update, delete on public.market_store_members to authenticated;

/* -------------------------------------------------------------------------- */
/* 1. Stores                                                                   */
/* -------------------------------------------------------------------------- */

alter table public.market_stores
  add column if not exists business_type text not null default 'shop',
  add column if not exists offers_pickup boolean not null default true,
  add column if not exists offers_delivery boolean not null default false,
  add column if not exists delivery_fee numeric(12, 2) not null default 0,
  add column if not exists delivery_radius_km numeric(6, 2) not null default 10,
  add column if not exists hours_summary text;

do $$ begin
  alter table public.market_stores add constraint market_stores_business_type check (
    business_type in ('shop', 'food', 'services', 'pharmacy', 'hardware', 'fashion', 'electronics', 'wholesale', 'other')
  );
exception when duplicate_object then null; end $$;

do $$ begin
  alter table public.market_stores add constraint market_stores_delivery_terms check (
    delivery_fee >= 0 and delivery_radius_km > 0 and delivery_radius_km <= 200
  );
exception when duplicate_object then null; end $$;

do $$ begin
  alter table public.market_stores add constraint market_stores_handover check (offers_pickup or offers_delivery);
exception when duplicate_object then null; end $$;

do $$ begin
  alter table public.market_stores add constraint market_stores_hours_len check (
    hours_summary is null or char_length(hours_summary) <= 120
  );
exception when duplicate_object then null; end $$;

grant update (
  business_type, offers_pickup, offers_delivery, delivery_fee, delivery_radius_km, hours_summary
) on public.market_stores to authenticated;

/** Owner or staff member of the store. SECURITY DEFINER: used inside policies. */
create or replace function public.can_manage_store(p_store_id uuid, p_user uuid default auth.uid())
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select p_store_id is not null and p_user is not null and (
    exists (select 1 from public.market_stores s where s.id = p_store_id and s.owner_id = p_user)
    or exists (select 1 from public.market_store_members m where m.store_id = p_store_id and m.user_id = p_user)
  );
$$;

/* -------------------------------------------------------------------------- */
/* 2. Quick sales                                                              */
/* -------------------------------------------------------------------------- */

alter table public.products
  add column if not exists listing_type text not null default 'item',
  add column if not exists expires_at timestamptz;

do $$ begin
  alter table public.products add constraint products_listing_type check (
    listing_type in ('item', 'quick_sale', 'service')
  );
exception when duplicate_object then null; end $$;

create index if not exists products_quick_sale_idx
  on public.products (listing_type, expires_at)
  where listing_type = 'quick_sale';

/* -------------------------------------------------------------------------- */
/* 3. Orders: fulfilment, timeline, handover and live tracking                 */
/* -------------------------------------------------------------------------- */

-- Used only inside function bodies below (enum values added in a transaction
-- cannot be referenced by that same transaction's plain statements).
alter type order_status add value if not exists 'ready' after 'confirmed';

alter table public.orders
  add column if not exists store_id uuid references public.market_stores(id) on delete set null,
  add column if not exists fulfilment text not null default 'delivery',
  add column if not exists delivery_latitude double precision,
  add column if not exists delivery_longitude double precision,
  add column if not exists delivery_fee numeric(12, 2) not null default 0,
  add column if not exists courier_latitude double precision,
  add column if not exists courier_longitude double precision,
  add column if not exists courier_heading double precision,
  add column if not exists courier_updated_at timestamptz,
  add column if not exists ready_at timestamptz,
  add column if not exists dispatched_at timestamptz,
  add column if not exists completed_at timestamptz;

do $$ begin
  alter table public.orders add constraint orders_fulfilment check (fulfilment in ('delivery', 'pickup'));
exception when duplicate_object then null; end $$;

create index if not exists orders_store_idx on public.orders (store_id, created_at desc) where store_id is not null;

-- Orders placed before this patch belong to their listing's store.
update public.orders o
set store_id = p.store_id
from public.products p
where p.id = o.product_id and o.store_id is null and p.store_id is not null;

/**
 * Buyer, seller, the store's staff, or staff of the platform.
 */
create or replace function public.is_order_party(p_order_id uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1 from public.orders o
    where o.id = p_order_id
      and (
        o.buyer_id = auth.uid()
        or o.seller_id = auth.uid()
        or public.can_manage_store(o.store_id)
        or public.is_admin()
      )
  );
$$;

-- Store staff now see their store's orders, not only the person who listed.
drop policy if exists orders_select_parties on public.orders;
create policy orders_select_parties on public.orders
  for select to authenticated
  using (
    buyer_id = auth.uid()
    or seller_id = auth.uid()
    or public.can_manage_store(store_id)
    or public.is_admin()
  );

/* Timeline -------------------------------------------------------------- */

create table if not exists public.market_order_events (
  id uuid primary key default gen_random_uuid(),
  order_id uuid not null references public.orders(id) on delete cascade,
  status text not null,
  actor_id uuid references public.profiles(id) on delete set null,
  note text,
  created_at timestamptz not null default now()
);

create index if not exists market_order_events_order_idx on public.market_order_events (order_id, created_at);

alter table public.market_order_events enable row level security;

drop policy if exists market_order_events_read on public.market_order_events;
create policy market_order_events_read on public.market_order_events
  for select to authenticated
  using (public.is_order_party(order_id));

revoke insert, update, delete on public.market_order_events from anon, authenticated;

/* Handover codes ---------------------------------------------------------- */

-- Kept apart from `orders` on purpose: the seller can read the order row, and
-- the code is only worth anything if the seller has to hear it from the buyer.
create table if not exists public.market_order_codes (
  order_id uuid primary key references public.orders(id) on delete cascade,
  code text not null,
  created_at timestamptz not null default now()
);

alter table public.market_order_codes enable row level security;

drop policy if exists market_order_codes_buyer on public.market_order_codes;
create policy market_order_codes_buyer on public.market_order_codes
  for select to authenticated
  using (exists (select 1 from public.orders o where o.id = order_id and o.buyer_id = auth.uid()));

revoke insert, update, delete on public.market_order_codes from anon, authenticated;

-- Existing orders get a code too, so the new handover flow works for them.
insert into public.market_order_codes (order_id, code)
select o.id, lpad(floor(random() * 10000)::int::text, 4, '0')
from public.orders o
where not exists (select 1 from public.market_order_codes c where c.order_id = o.id);

do $$ begin
  alter publication supabase_realtime add table public.orders;
exception when duplicate_object then null; end $$;

do $$ begin
  alter publication supabase_realtime add table public.market_order_events;
exception when duplicate_object then null; end $$;

/* -------------------------------------------------------------------------- */
/* 4. Placing an order                                                         */
/* -------------------------------------------------------------------------- */

-- Same name, more parameters (all defaulted, so older app builds still work).
-- Replaced rather than overloaded: PostgREST cannot choose between overloads.
drop function if exists public.place_order(uuid, integer, text, text);

create or replace function public.place_order(
  p_product_id uuid,
  p_quantity integer default 1,
  p_delivery_address text default null,
  p_delivery_note text default null,
  p_fulfilment text default 'delivery',
  p_delivery_lat double precision default null,
  p_delivery_lng double precision default null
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
  result public.orders;
begin
  if me is null then
    raise exception 'Not authenticated' using errcode = '42501';
  end if;
  -- The subscription gate exists only once patch 005 has run. Called
  -- dynamically so this function also works on a project without it.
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
      fee := shop.delivery_fee;
      if p_delivery_lat is not null and p_delivery_lng is not null
         and shop.latitude is not null and shop.longitude is not null
         and public.distance_km(shop.latitude, shop.longitude, p_delivery_lat, p_delivery_lng) > shop.delivery_radius_km
      then
        raise exception 'That address is outside % delivery area (% km).', shop.name, shop.delivery_radius_km
          using errcode = '23514';
      end if;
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
    fulfilment, delivery_address, delivery_note, delivery_latitude, delivery_longitude, delivery_fee
  )
  values (
    item.id, me, item.seller_id, item.store_id, p_quantity, item.price,
    item.price * p_quantity + fee, item.currency,
    p_fulfilment, nullif(btrim(p_delivery_address), ''), nullif(btrim(p_delivery_note), ''),
    case when p_fulfilment = 'delivery' then p_delivery_lat end,
    case when p_fulfilment = 'delivery' then p_delivery_lng end,
    fee
  )
  returning * into result;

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
    item.title || ' — ' || p_quantity || ' item(s)',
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
/* 5. Moving an order along                                                    */
/* -------------------------------------------------------------------------- */

drop function if exists public.update_order_status(uuid, order_status);

/**
 * Who may do what:
 *
 *   seller / store staff   pending → confirmed → ready → shipped (delivery only)
 *                          ready|shipped → delivered, only with the buyer's code
 *   buyer                  confirms receipt or collection (→ delivered)
 *   either                 cancels while nothing has left the shop
 *
 * The code is the proof of handover: the buyer reads it out, the seller types
 * it in. A seller cannot close a delivery the buyer never received.
 */
create or replace function public.update_order_status(
  p_order_id uuid,
  p_status order_status,
  p_code text default null
) returns public.orders
language plpgsql
security definer
set search_path = public
as $$
declare
  me uuid := auth.uid();
  o public.orders;
  item_title text;
  shop_owner uuid;
  is_buyer boolean;
  is_seller boolean;
  expected text;
  title text;
begin
  -- Explicit: with a null caller every comparison below is null, and
  -- `not null` is null, which an IF treats as "no" — the checks would pass.
  if me is null then
    raise exception 'Not authenticated' using errcode = '42501';
  end if;

  select * into o from public.orders where id = p_order_id for update;
  if not found then
    raise exception 'Order not found' using errcode = 'P0002';
  end if;

  is_buyer := coalesce(me = o.buyer_id, false);
  is_seller := coalesce(me = o.seller_id, false) or coalesce(public.can_manage_store(o.store_id), false);

  if not is_buyer and not is_seller then
    raise exception 'Not your order' using errcode = '42501';
  end if;
  if o.status::text in ('delivered', 'cancelled', 'refunded') then
    raise exception 'This order is already closed.' using errcode = '23514';
  end if;

  if p_status::text = 'confirmed' then
    if not is_seller or o.status::text <> 'pending' then
      raise exception 'Only the seller can accept a new order.' using errcode = '42501';
    end if;
  elsif p_status::text = 'ready' then
    if not is_seller or o.status::text not in ('pending', 'confirmed') then
      raise exception 'Only the seller can mark an order ready.' using errcode = '42501';
    end if;
  elsif p_status::text = 'shipped' then
    if not is_seller or o.fulfilment <> 'delivery' or o.status::text not in ('confirmed', 'ready') then
      raise exception 'Only the seller can send a delivery on its way.' using errcode = '42501';
    end if;
  elsif p_status::text = 'delivered' then
    if is_buyer then
      if o.status::text not in ('confirmed', 'ready', 'shipped') then
        raise exception 'This order has not been handed over yet.' using errcode = '23514';
      end if;
    else
      if o.status::text not in ('ready', 'shipped') then
        raise exception 'Mark the order ready or on its way first.' using errcode = '23514';
      end if;
      select code into expected from public.market_order_codes where order_id = o.id;
      if expected is not null and coalesce(btrim(p_code), '') <> expected then
        raise exception 'That code does not match. Ask the customer for the 4-digit code on their order.'
          using errcode = '22023';
      end if;
    end if;
  elsif p_status::text = 'cancelled' then
    if is_buyer and o.status::text <> 'pending' then
      raise exception 'The seller has already accepted this order. Message them to cancel.' using errcode = '23514';
    end if;
    if o.status::text not in ('pending', 'confirmed', 'ready') then
      raise exception 'This order is already on its way.' using errcode = '23514';
    end if;
    update public.products
    set quantity = quantity + o.quantity,
        status = case when status = 'sold' then 'active' else status end
    where id = o.product_id;
  else
    raise exception 'That status cannot be set here.' using errcode = '22023';
  end if;

  update public.orders
  set status = p_status,
      ready_at = case when p_status::text = 'ready' then now() else ready_at end,
      dispatched_at = case when p_status::text = 'shipped' then now() else dispatched_at end,
      completed_at = case when p_status::text in ('delivered', 'cancelled') then now() else completed_at end,
      courier_latitude = case when p_status::text in ('delivered', 'cancelled') then null else courier_latitude end,
      courier_longitude = case when p_status::text in ('delivered', 'cancelled') then null else courier_longitude end
  where id = p_order_id
  returning * into o;

  insert into public.market_order_events (order_id, status, actor_id)
  values (o.id, p_status::text, me);

  select p.title into item_title from public.products p where p.id = o.product_id;

  title := case p_status::text
    when 'confirmed' then 'Order accepted'
    when 'ready' then case when o.fulfilment = 'pickup' then 'Ready for pickup' else 'Packed and ready' end
    when 'shipped' then 'Your order is on the way'
    when 'delivered' then case when o.fulfilment = 'pickup' then 'Order collected' else 'Order delivered' end
    when 'cancelled' then 'Order cancelled'
    else 'Order updated'
  end;

  if is_buyer then
    perform public.push_notification(o.seller_id, 'system', title, item_title, jsonb_build_object('order_id', o.id));
    select owner_id into shop_owner from public.market_stores where id = o.store_id;
    if shop_owner is not null and shop_owner <> o.seller_id then
      perform public.push_notification(shop_owner, 'system', title, item_title, jsonb_build_object('order_id', o.id));
    end if;
  else
    perform public.push_notification(o.buyer_id, 'system', title, item_title, jsonb_build_object('order_id', o.id));
  end if;

  return o;
end;
$$;

/** The courier's phone reports in while the order is on the way. */
create or replace function public.update_courier_location(
  p_order_id uuid,
  p_lat double precision,
  p_lng double precision,
  p_heading double precision default null
) returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  o public.orders;
begin
  if p_lat is null or p_lng is null or p_lat not between -90 and 90 or p_lng not between -180 and 180 then
    raise exception 'Invalid position' using errcode = '22023';
  end if;

  select * into o from public.orders where id = p_order_id;
  if not found then
    raise exception 'Order not found' using errcode = 'P0002';
  end if;
  if auth.uid() is null
     or (auth.uid() <> o.seller_id and not coalesce(public.can_manage_store(o.store_id), false))
  then
    raise exception 'Only the seller can share the delivery location.' using errcode = '42501';
  end if;
  if o.fulfilment <> 'delivery' or o.status::text <> 'shipped' then
    -- Not an error worth surfacing: the order moved on while a fix was in flight.
    return;
  end if;

  update public.orders
  set courier_latitude = p_lat,
      courier_longitude = p_lng,
      courier_heading = p_heading,
      courier_updated_at = now()
  where id = p_order_id;
end;
$$;

/* -------------------------------------------------------------------------- */
/* 6. Discovery                                                                */
/* -------------------------------------------------------------------------- */

/** Stores for the list and the map, nearest first. */
create or replace function public.nearby_stores(
  p_lat double precision default null,
  p_lng double precision default null,
  p_radius_km double precision default 50,
  p_search text default null,
  p_business_type text default null,
  p_limit integer default 100
) returns table (
  id uuid,
  owner_id uuid,
  name text,
  slug text,
  description text,
  logo_url text,
  cover_url text,
  business_type text,
  city text,
  address_label text,
  latitude double precision,
  longitude double precision,
  phone text,
  is_open boolean,
  is_verified boolean,
  offers_pickup boolean,
  offers_delivery boolean,
  delivery_fee numeric,
  delivery_radius_km numeric,
  hours_summary text,
  distance_km double precision,
  product_count bigint
)
language sql
stable
security definer
set search_path = public
as $$
  select
    s.id, s.owner_id, s.name, s.slug, s.description, s.logo_url, s.cover_url, s.business_type,
    s.city, s.address_label, s.latitude, s.longitude, s.phone, s.is_open, s.is_verified,
    s.offers_pickup, s.offers_delivery, s.delivery_fee, s.delivery_radius_km, s.hours_summary,
    public.distance_km(p_lat, p_lng, s.latitude, s.longitude),
    (select count(*) from public.products p where p.store_id = s.id and p.status = 'active')
  from public.market_stores s
  join public.profiles store_owner on store_owner.id = s.owner_id
  where s.status = 'active'
    and not store_owner.is_suspended
    and (p_business_type is null or s.business_type = p_business_type)
    and (
      p_search is null or btrim(p_search) = ''
      or s.name ilike '%' || p_search || '%'
      or s.description ilike '%' || p_search || '%'
    )
    and (
      p_lat is null or p_lng is null or s.latitude is null or s.longitude is null
      or public.distance_km(p_lat, p_lng, s.latitude, s.longitude) <= p_radius_km
    )
  order by
    s.is_open desc,
    public.distance_km(p_lat, p_lng, s.latitude, s.longitude) nulls last,
    s.is_verified desc,
    s.name
  limit greatest(1, least(coalesce(p_limit, 100), 300));
$$;

-- New columns in the result, and quick sales that have ended drop out.
drop function if exists public.browse_products(
  double precision, double precision, double precision, uuid[], text, numeric, integer, integer
);

create or replace function public.browse_products(
  p_lat double precision default null,
  p_lng double precision default null,
  p_radius_km double precision default 100,
  p_category_ids uuid[] default null,
  p_search text default null,
  p_max_price numeric default null,
  p_limit integer default 20,
  p_offset integer default 0,
  p_listing_type text default null
) returns table (
  id uuid, seller_id uuid, title text, description text, price numeric,
  currency char(3), condition product_condition, city text, quantity integer,
  is_negotiable boolean, created_at timestamptz, distance_km double precision,
  seller_name text, seller_avatar text, seller_rating numeric,
  category_name text, cover_image text,
  store_id uuid, store_name text, listing_type text, expires_at timestamptz,
  latitude double precision, longitude double precision
)
language sql
stable
security definer
set search_path = public
as $$
  select
    p.id, p.seller_id, p.title, p.description, p.price, p.currency, p.condition,
    p.city, p.quantity, p.is_negotiable, p.created_at,
    public.distance_km(p_lat, p_lng, p.latitude, p.longitude),
    s.full_name, s.avatar_url, s.rating_avg,
    c.name,
    (select img.public_url from public.product_images img
      where img.product_id = p.id order by img.position limit 1),
    p.store_id, st.name, p.listing_type, p.expires_at,
    p.latitude, p.longitude
  from public.products p
  join public.profiles s on s.id = p.seller_id
  left join public.product_categories c on c.id = p.category_id
  left join public.market_stores st on st.id = p.store_id
  where p.status = 'active'
    and not s.is_suspended
    and (p.expires_at is null or p.expires_at > now())
    and (p.store_id is null or st.status = 'active')
    and (p_listing_type is null or p.listing_type = p_listing_type)
    and (p_category_ids is null or p.category_id = any (p_category_ids))
    and (p_max_price is null or p.price <= p_max_price)
    and (
      p_search is null or btrim(p_search) = ''
      or p.title ilike '%' || p_search || '%'
      or p.description ilike '%' || p_search || '%'
    )
    and (
      p_lat is null or p_lng is null or p.latitude is null or p.longitude is null
      or public.distance_km(p_lat, p_lng, p.latitude, p.longitude) <= p_radius_km
    )
  order by
    public.distance_km(p_lat, p_lng, p.latitude, p.longitude) nulls last,
    p.created_at desc
  limit greatest(1, least(coalesce(p_limit, 20), 50))
  offset greatest(0, coalesce(p_offset, 0));
$$;

/* -------------------------------------------------------------------------- */
/* 7. Naming                                                                   */
/* -------------------------------------------------------------------------- */

do $$ begin
  if to_regclass('public.app_features') is not null then
    update public.app_features
    set label = 'Smart Market',
        description = 'Stores, businesses and quick sales — browsing, ordering, delivery and pickup.'
    where key = 'marketplace';
  end if;
end $$;

-- ============================================================================
-- Afterwards: nothing to configure. Store owners pick pickup and/or delivery,
-- a fee and a radius when they register (or later, in Store settings).
-- ============================================================================
