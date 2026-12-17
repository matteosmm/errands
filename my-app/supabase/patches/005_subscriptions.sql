-- ============================================================================
-- ERRANDS — patch 005: subscriptions + free trial
--
-- Run after 004. Safe to run more than once.
--
-- Every account gets a 21-day (3 weeks) free trial from sign-up. 
--
-- SUBSCRIPTION MODEL:
-- - Posting errands is FREE (clients/employers don't need subscription)
-- - Applying for errands requires subscription (workers/job seekers need it)
-- - Listing products requires subscription
-- - Placing orders requires subscription
--
-- Browsing, messaging and finishing existing work stay free, so nobody is 
-- locked out of a job they already committed to.
-- ============================================================================

/* -------------------------------------------------------------------------- */
/* 1. Plan configuration                                                       */
/* -------------------------------------------------------------------------- */

create table if not exists public.subscription_plans (
  id uuid primary key default gen_random_uuid(),
  code text not null unique,
  name text not null,
  amount numeric(12, 2) not null,
  currency char(3) not null default 'ZMW',
  /** How long one payment buys. */
  period_hours integer not null default 24,
  trial_days integer not null default 14,
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  constraint plans_amount_positive check (amount > 0),
  constraint plans_period_positive check (period_hours > 0)
);

alter table public.subscription_plans enable row level security;

drop policy if exists plans_read on public.subscription_plans;
create policy plans_read on public.subscription_plans
  for select to authenticated, anon using (is_active);

drop policy if exists plans_admin_write on public.subscription_plans;
create policy plans_admin_write on public.subscription_plans
  for all to authenticated
  using (public.is_admin()) with check (public.is_admin());

-- ┌──────────────────────────────────────────────────────────────────────────┐
-- │  THE PRICE LIVES HERE — one row, one place.                              │
-- │                                                                          │
-- │  K5 per 24 hours, 21-day free trial from sign-up (3 weeks).             │
-- │                                                                          │
-- │  Nothing else in the app hardcodes the amount: the screen reads it from  │
-- │  here, and the Edge Function reads it again at charge time so a client   │
-- │  can never name its own price. Change it here and everything follows.    │
-- └──────────────────────────────────────────────────────────────────────────┘
insert into public.subscription_plans (code, name, amount, currency, period_hours, trial_days)
values ('daily', 'Daily access', 5, 'ZMW', 24, 21)
on conflict (code) do update
  set name = excluded.name,
      amount = excluded.amount,
      period_hours = excluded.period_hours,
      trial_days = excluded.trial_days;

/* -------------------------------------------------------------------------- */
/* 2. Trial + subscription state                                               */
/* -------------------------------------------------------------------------- */

alter table public.profiles
  add column if not exists trial_ends_at timestamptz;

-- Backfill: existing accounts get their trial measured from when they joined.
update public.profiles p
set trial_ends_at = p.created_at + make_interval(days => (
  select trial_days from public.subscription_plans where code = 'daily'
))
where p.trial_ends_at is null;

create table if not exists public.subscriptions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles(id) on delete cascade,
  plan_id uuid not null references public.subscription_plans(id) on delete restrict,
  /** Access is granted while now() < expires_at. */
  expires_at timestamptz not null,
  payment_id uuid references public.payments(id) on delete set null,
  created_at timestamptz not null default now()
);

create index if not exists subscriptions_user_idx
  on public.subscriptions (user_id, expires_at desc);

alter table public.subscriptions enable row level security;

drop policy if exists subscriptions_read_own on public.subscriptions;
create policy subscriptions_read_own on public.subscriptions
  for select to authenticated
  using (user_id = auth.uid() or public.is_admin());

-- Written only by the settlement function below, never by the client: a user
-- must not be able to grant themselves access.
revoke insert, update, delete on public.subscriptions from authenticated, anon;

-- Subscription payments settle no job and no order.
do $$ begin
  alter table public.payments drop constraint if exists payments_target_check;
  alter table public.payments
    add constraint payments_target_check
    check (num_nonnulls(job_id, order_id) <= 1);
exception when others then null; end $$;

alter table public.payments
  add column if not exists purpose text not null default 'job';

/* -------------------------------------------------------------------------- */
/* 3. Entitlement                                                              */
/* -------------------------------------------------------------------------- */

/**
 * Can this account transact right now?
 *
 * True while the trial is running, or while a paid period is unexpired.
 * Staff are always entitled — they are not customers.
 */
create or replace function public.has_active_access(p_user_id uuid default auth.uid())
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select coalesce(
    (select true from public.profiles p
      where p.id = p_user_id and p.role in ('admin', 'moderator')),
    (select true from public.profiles p
      where p.id = p_user_id and p.trial_ends_at > now()),
    (select true from public.subscriptions s
      where s.user_id = p_user_id and s.expires_at > now() limit 1),
    false
  );
$$;

/** Everything the subscription screen needs, in one round trip. */
create or replace function public.my_access_status()
returns jsonb
language sql
stable
security definer
set search_path = public
as $$
  select jsonb_build_object(
    'has_access', public.has_active_access(auth.uid()),
    'trial_ends_at', (select trial_ends_at from public.profiles where id = auth.uid()),
    'in_trial', (select trial_ends_at > now() from public.profiles where id = auth.uid()),
    'expires_at', (
      select max(expires_at) from public.subscriptions where user_id = auth.uid()
    ),
    'plan', (
      select jsonb_build_object(
        'code', code, 'name', name, 'amount', amount,
        'currency', currency, 'period_hours', period_hours, 'trial_days', trial_days
      )
      from public.subscription_plans where code = 'daily'
    )
  );
$$;

/**
 * Grants a paid period. Called only by the Edge Function that has confirmed the
 * money actually arrived — never from the app, which is why the table is not
 * writable by `authenticated`.
 */
create or replace function public.grant_subscription(
  p_user_id uuid,
  p_payment_id uuid default null
) returns public.subscriptions
language plpgsql
security definer
set search_path = public
as $$
declare
  plan public.subscription_plans;
  current_expiry timestamptz;
  result public.subscriptions;
begin
  select * into plan from public.subscription_plans where code = 'daily' and is_active;
  if not found then
    raise exception 'No active plan configured' using errcode = 'P0002';
  end if;

  -- Stack onto any unexpired period rather than truncating it.
  select max(expires_at) into current_expiry
  from public.subscriptions where user_id = p_user_id and expires_at > now();

  insert into public.subscriptions (user_id, plan_id, expires_at, payment_id)
  values (
    p_user_id,
    plan.id,
    coalesce(current_expiry, now()) + make_interval(hours => plan.period_hours),
    p_payment_id
  )
  returning * into result;

  perform public.push_notification(
    p_user_id, 'payment_update', 'Subscription active',
    'You can transact again for the next ' || plan.period_hours || ' hours.',
    jsonb_build_object('expires_at', result.expires_at)
  );

  return result;
end;
$$;

/* -------------------------------------------------------------------------- */
/* 4. Enforcement                                                              */
/* -------------------------------------------------------------------------- */
--
-- Enforced in the database, not the UI. Hiding a button is a hint; this is the
-- actual rule.

-- Posting errands is FREE - anyone can post
drop policy if exists errands_insert_own on public.errands;
create policy errands_insert_own on public.errands
  for insert to authenticated
  with check (
    client_id = auth.uid()
    and not exists (select 1 from public.profiles p where p.id = auth.uid() and p.is_suspended)
  );

drop policy if exists applications_insert_worker on public.applications;
create policy applications_insert_worker on public.applications
  for insert to authenticated
  with check (
    worker_id = auth.uid()
    and exists (
      select 1 from public.errands e
      where e.id = errand_id
        and e.status in ('posted', 'applications')
        and e.client_id <> auth.uid()
    )
    and not exists (select 1 from public.profiles p where p.id = auth.uid() and p.is_suspended)
    and public.has_active_access(auth.uid())
  );

drop policy if exists products_insert_own on public.products;
create policy products_insert_own on public.products
  for insert to authenticated
  with check (
    seller_id = auth.uid()
    and not exists (select 1 from public.profiles p where p.id = auth.uid() and p.is_suspended)
    and public.has_active_access(auth.uid())
  );

-- Orders go through place_order(), so the check belongs inside it.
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
  if not public.has_active_access(me) then
    raise exception 'Your free trial has ended. Subscribe to keep transacting.'
      using errcode = '42501';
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

/* -------------------------------------------------------------------------- */
-- Check a specific user's state:
--   select full_name, trial_ends_at, public.has_active_access(id) from public.profiles;
--
-- Give someone a free period (support, testing):
--   select public.grant_subscription('<user-id>');
--
-- Change the price:
--   update public.subscription_plans set amount = 5 where code = 'daily';
