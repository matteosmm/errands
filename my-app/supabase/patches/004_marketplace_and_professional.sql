-- ============================================================================
-- ERRANDS — patch 004: marketplace + professional jobs
--
-- Run after 003. Safe to run more than once.
--
--   1. Errands gain a `job_type`, splitting quick errands from professional
--      work so the two can be browsed separately.
--   2. A marketplace: members list goods for sale and buy from each other,
--      settled through the existing payments abstraction.
-- ============================================================================

/* -------------------------------------------------------------------------- */
/* 1. Professional jobs                                                        */
/* -------------------------------------------------------------------------- */

do $$ begin
  create type job_kind as enum ('errand', 'professional');
exception when duplicate_object then null; end $$;

alter table public.errands
  add column if not exists job_type job_kind not null default 'errand';

-- Professional postings carry the extra context a tradesperson needs to quote.
alter table public.errands
  add column if not exists requires_verified_worker boolean not null default false,
  add column if not exists estimated_duration_hours numeric(6, 2),
  add column if not exists required_skill_id uuid references public.categories(id) on delete set null;

create index if not exists errands_job_type_idx
  on public.errands (job_type, status, published_at desc);

/**
 * Discovery, now split by kind. Same shape as `nearby_errands` plus job_type,
 * so the feed component can render either without branching.
 */
create or replace function public.nearby_errands_by_type(
  p_job_type job_kind default 'errand',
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
  id uuid, client_id uuid, category_id uuid, title text, description text,
  status job_status, budget_amount numeric, currency char(3), address_label text,
  city text, latitude double precision, longitude double precision, is_urgent boolean,
  applications_count integer, deadline timestamptz, published_at timestamptz,
  distance_km double precision, client_name text, client_avatar text,
  client_rating numeric, client_rating_count integer, category_slug text,
  category_name text, cover_image text, job_type job_kind,
  requires_verified_worker boolean, estimated_duration_hours numeric
)
language sql
stable
security definer
set search_path = public
as $$
  select
    e.id, e.client_id, e.category_id, e.title, e.description, e.status,
    e.budget_amount, e.currency, e.address_label, e.city, e.latitude, e.longitude,
    e.is_urgent, e.applications_count, e.deadline, e.published_at,
    public.distance_km(p_lat, p_lng, e.latitude, e.longitude) as distance_km,
    p.full_name, p.avatar_url, p.rating_avg, p.rating_count,
    c.slug, c.name,
    (select img.public_url from public.errand_images img
      where img.errand_id = e.id order by img.position limit 1),
    e.job_type, e.requires_verified_worker, e.estimated_duration_hours
  from public.errands e
  join public.profiles p on p.id = e.client_id
  left join public.categories c on c.id = e.category_id
  where e.status in ('posted', 'applications')
    and e.job_type = p_job_type
    and (p_category_ids is null or e.category_id = any (p_category_ids))
    and (p_min_budget is null or coalesce(e.budget_amount, e.budget_max, 0) >= p_min_budget)
    and (p_max_budget is null or coalesce(e.budget_amount, e.budget_min, 0) <= p_max_budget)
    and (
      p_search is null or btrim(p_search) = ''
      or e.title ilike '%' || p_search || '%'
      or e.description ilike '%' || p_search || '%'
      or c.name ilike '%' || p_search || '%'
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

/* -------------------------------------------------------------------------- */
/* 2. Marketplace                                                              */
/* -------------------------------------------------------------------------- */

do $$ begin
  create type product_condition as enum ('new', 'like_new', 'good', 'fair', 'for_parts');
exception when duplicate_object then null; end $$;

do $$ begin
  create type product_status as enum ('draft', 'active', 'reserved', 'sold', 'removed');
exception when duplicate_object then null; end $$;

do $$ begin
  create type order_status as enum (
    'pending', 'confirmed', 'shipped', 'delivered', 'cancelled', 'refunded'
  );
exception when duplicate_object then null; end $$;

create table if not exists public.product_categories (
  id uuid primary key default gen_random_uuid(),
  slug text not null unique,
  name text not null,
  icon text not null default 'pricetag',
  sort_order integer not null default 100,
  is_active boolean not null default true
);

create table if not exists public.products (
  id uuid primary key default gen_random_uuid(),
  seller_id uuid not null references public.profiles(id) on delete cascade,
  category_id uuid references public.product_categories(id) on delete set null,
  title text not null,
  description text not null,
  price numeric(12, 2) not null,
  currency char(3) not null default 'ZMW',
  condition product_condition not null default 'good',
  status product_status not null default 'active',
  quantity integer not null default 1,
  is_negotiable boolean not null default true,
  city text,
  address_label text,
  latitude double precision,
  longitude double precision,
  views_count integer not null default 0,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint products_title_len check (char_length(title) between 3 and 120),
  constraint products_description_len check (char_length(description) between 10 and 4000),
  constraint products_price_positive check (price >= 0),
  constraint products_quantity_positive check (quantity >= 0)
);

create index if not exists products_browse_idx on public.products (status, created_at desc);
create index if not exists products_seller_idx on public.products (seller_id, created_at desc);
create index if not exists products_category_idx on public.products (category_id, status);
create index if not exists products_location_idx on public.products (latitude, longitude);
create index if not exists products_title_trgm_idx on public.products using gin (title gin_trgm_ops);

drop trigger if exists products_set_updated_at on public.products;
create trigger products_set_updated_at
  before update on public.products
  for each row execute function public.set_updated_at();

create table if not exists public.product_images (
  id uuid primary key default gen_random_uuid(),
  product_id uuid not null references public.products(id) on delete cascade,
  storage_path text not null,
  public_url text not null,
  position integer not null default 0,
  created_at timestamptz not null default now()
);

create index if not exists product_images_product_idx on public.product_images (product_id, position);

create table if not exists public.orders (
  id uuid primary key default gen_random_uuid(),
  product_id uuid not null references public.products(id) on delete restrict,
  buyer_id uuid not null references public.profiles(id) on delete cascade,
  seller_id uuid not null references public.profiles(id) on delete cascade,
  quantity integer not null default 1,
  /** Captured at purchase: the listing price may change afterwards. */
  unit_price numeric(12, 2) not null,
  total numeric(12, 2) not null,
  currency char(3) not null default 'ZMW',
  status order_status not null default 'pending',
  delivery_address text,
  delivery_note text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint orders_distinct_parties check (buyer_id <> seller_id),
  constraint orders_quantity_positive check (quantity > 0)
);

create index if not exists orders_buyer_idx on public.orders (buyer_id, created_at desc);
create index if not exists orders_seller_idx on public.orders (seller_id, created_at desc);

drop trigger if exists orders_set_updated_at on public.orders;
create trigger orders_set_updated_at
  before update on public.orders
  for each row execute function public.set_updated_at();

-- Marketplace payments reuse the existing ledger.
alter table public.payments
  add column if not exists order_id uuid references public.orders(id) on delete cascade;

-- A payment settles a job OR an order, never both and never neither.
do $$ begin
  alter table public.payments alter column job_id drop not null;
exception when others then null; end $$;

do $$ begin
  alter table public.payments
    add constraint payments_target_check
    check (num_nonnulls(job_id, order_id) = 1);
exception when duplicate_object then null; end $$;

/* ------------------------------------------------------------------ RLS --- */

alter table public.product_categories enable row level security;
alter table public.products           enable row level security;
alter table public.product_images     enable row level security;
alter table public.orders             enable row level security;

drop policy if exists product_categories_read on public.product_categories;
create policy product_categories_read on public.product_categories
  for select to authenticated, anon using (true);

drop policy if exists products_select on public.products;
create policy products_select on public.products
  for select to authenticated
  using (status in ('active', 'reserved') or seller_id = auth.uid() or public.is_admin());

drop policy if exists products_insert_own on public.products;
create policy products_insert_own on public.products
  for insert to authenticated
  with check (
    seller_id = auth.uid()
    and not exists (select 1 from public.profiles p where p.id = auth.uid() and p.is_suspended)
  );

drop policy if exists products_update_own on public.products;
create policy products_update_own on public.products
  for update to authenticated
  using (seller_id = auth.uid() or public.is_admin())
  with check (seller_id = auth.uid() or public.is_admin());

drop policy if exists products_delete_own on public.products;
create policy products_delete_own on public.products
  for delete to authenticated
  using (seller_id = auth.uid() or public.is_admin());

revoke update (views_count, seller_id) on public.products from authenticated;

drop policy if exists product_images_select on public.product_images;
create policy product_images_select on public.product_images
  for select to authenticated
  using (exists (select 1 from public.products p where p.id = product_id));

drop policy if exists product_images_write_owner on public.product_images;
create policy product_images_write_owner on public.product_images
  for all to authenticated
  using (exists (select 1 from public.products p where p.id = product_id and p.seller_id = auth.uid()))
  with check (exists (select 1 from public.products p where p.id = product_id and p.seller_id = auth.uid()));

drop policy if exists orders_select_parties on public.orders;
create policy orders_select_parties on public.orders
  for select to authenticated
  using (buyer_id = auth.uid() or seller_id = auth.uid() or public.is_admin());

drop policy if exists orders_admin_write on public.orders;
create policy orders_admin_write on public.orders
  for all to authenticated
  using (public.is_admin()) with check (public.is_admin());

/* ------------------------------------------------------------ functions --- */

create or replace function public.increment_product_views(p_product_id uuid)
returns void
language sql
security definer
set search_path = public
as $$
  update public.products set views_count = views_count + 1 where id = p_product_id;
$$;

/**
 * Places an order.
 *
 * Server-side so stock, price and the seller are all taken from the listing
 * rather than trusted from the client — a buyer cannot invent a price.
 */
create or replace function public.place_order(
  p_product_id uuid,
  p_quantity integer default 1,
  p_delivery_address text default null,
  p_delivery_note text default null
) returns public.orders
language plpgsql
security definer
set search_path = public
as $$
declare
  me uuid := auth.uid();
  item public.products;
  result public.orders;
begin
  if me is null then
    raise exception 'Not authenticated' using errcode = '42501';
  end if;
  if p_quantity is null or p_quantity < 1 then
    raise exception 'Choose at least one.' using errcode = '22023';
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
  if item.quantity < p_quantity then
    raise exception 'Only % left in stock.', item.quantity using errcode = '23514';
  end if;

  insert into public.orders (
    product_id, buyer_id, seller_id, quantity, unit_price, total, currency,
    delivery_address, delivery_note
  )
  values (
    item.id, me, item.seller_id, p_quantity, item.price,
    item.price * p_quantity, item.currency, p_delivery_address, p_delivery_note
  )
  returning * into result;

  update public.products
  set quantity = quantity - p_quantity,
      status = case when quantity - p_quantity <= 0 then 'sold' else status end
  where id = item.id;

  perform public.push_notification(
    item.seller_id, 'system', 'New order',
    item.title || ' — ' || p_quantity || ' item(s)',
    jsonb_build_object('order_id', result.id, 'product_id', item.id)
  );

  return result;
end;
$$;

/** Moves an order along. Sellers fulfil; buyers confirm delivery. */
create or replace function public.update_order_status(
  p_order_id uuid,
  p_status order_status
) returns public.orders
language plpgsql
security definer
set search_path = public
as $$
declare
  me uuid := auth.uid();
  o public.orders;
begin
  select * into o from public.orders where id = p_order_id for update;
  if not found then
    raise exception 'Order not found' using errcode = 'P0002';
  end if;
  if me <> o.buyer_id and me <> o.seller_id then
    raise exception 'Not your order' using errcode = '42501';
  end if;

  if p_status in ('confirmed', 'shipped') and me <> o.seller_id then
    raise exception 'Only the seller can do that.' using errcode = '42501';
  end if;
  if p_status = 'delivered' and me <> o.buyer_id then
    raise exception 'Only the buyer can confirm delivery.' using errcode = '42501';
  end if;

  -- Cancelling returns the stock to the listing.
  if p_status = 'cancelled' and o.status in ('pending', 'confirmed') then
    update public.products
    set quantity = quantity + o.quantity,
        status = case when status = 'sold' then 'active' else status end
    where id = o.product_id;
  end if;

  update public.orders set status = p_status where id = p_order_id returning * into o;

  perform public.push_notification(
    case when me = o.buyer_id then o.seller_id else o.buyer_id end,
    'system', 'Order ' || p_status, null,
    jsonb_build_object('order_id', o.id)
  );

  return o;
end;
$$;

/** Marketplace discovery, mirroring nearby_errands. */
create or replace function public.browse_products(
  p_lat double precision default null,
  p_lng double precision default null,
  p_radius_km double precision default 100,
  p_category_ids uuid[] default null,
  p_search text default null,
  p_max_price numeric default null,
  p_limit integer default 20,
  p_offset integer default 0
) returns table (
  id uuid, seller_id uuid, title text, description text, price numeric,
  currency char(3), condition product_condition, city text, quantity integer,
  is_negotiable boolean, created_at timestamptz, distance_km double precision,
  seller_name text, seller_avatar text, seller_rating numeric,
  category_name text, cover_image text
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
      where img.product_id = p.id order by img.position limit 1)
  from public.products p
  join public.profiles s on s.id = p.seller_id
  left join public.product_categories c on c.id = p.category_id
  where p.status = 'active'
    and not s.is_suspended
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

/* ------------------------------------------------------------- storage --- */

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('product-images', 'product-images', true, 8 * 1024 * 1024,
        array['image/jpeg', 'image/png', 'image/webp'])
on conflict (id) do nothing;

drop policy if exists "product images are publicly readable" on storage.objects;
create policy "product images are publicly readable" on storage.objects
  for select to public using (bucket_id = 'product-images');

drop policy if exists "sellers manage their product images" on storage.objects;
create policy "sellers manage their product images" on storage.objects
  for all to authenticated
  using (bucket_id = 'product-images' and (storage.foldername(name))[1] = auth.uid()::text)
  with check (bucket_id = 'product-images' and (storage.foldername(name))[1] = auth.uid()::text);

/* ---------------------------------------------------------------- seed --- */

insert into public.product_categories (slug, name, icon, sort_order) values
  ('phones',      'Phones & tablets',  'phone-portrait', 10),
  ('electronics', 'Electronics',       'laptop',         20),
  ('furniture',   'Furniture',         'bed',            30),
  ('appliances',  'Home appliances',   'tv',             40),
  ('clothing',    'Clothing & shoes',  'shirt',          50),
  ('tools',       'Tools & equipment', 'hammer',         60),
  ('vehicles',    'Vehicles & parts',  'car-sport',      70),
  ('building',    'Building materials','cube',           80),
  ('food',        'Food & produce',    'nutrition',      90),
  ('other',       'Other',             'pricetag',      999)
on conflict (slug) do update set name = excluded.name, icon = excluded.icon;
