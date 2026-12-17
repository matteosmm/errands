-- Marketplace stores
-- Business owners can create a public storefront, invite staff later, and
-- publish existing marketplace products under that storefront.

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

-- Staff can see their own memberships. Store owners manage the staff attached
-- to their store; staff cannot promote themselves or move membership rows.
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

-- Replace product write policies so a listing may be assigned only to a store
-- managed by its seller. Personal listings continue to use a null store_id.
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
  slug,
  name,
  description,
  logo_url,
  cover_url,
  phone,
  email,
  website,
  city,
  address_label,
  latitude,
  longitude,
  status,
  is_open,
  business_hours
) on public.market_stores to authenticated;
grant select, insert, update, delete on public.market_store_members to authenticated;

comment on table public.market_stores is 'Public marketplace storefronts owned by authenticated profiles.';
comment on table public.market_store_members is 'Managers and staff allowed to operate a marketplace store.';
comment on column public.products.store_id is 'Optional storefront for a listing; null means an individual listing.';
