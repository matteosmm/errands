-- ============================================================================
-- ERRANDS — patch 011: the Job Seeker Pass
--
-- Run after 010. Safe to run more than once.
--
-- THE MODEL
--
--   Only people LOOKING FOR WORK pay — and only to apply for errands and jobs.
--
--   * Job seekers: 2 weeks free from sign-up, then K10 for every 2 weeks of
--     applying (errands and professional jobs alike).
--   * Everyone who POSTS or SELLS is completely free: posting errands and
--     professional jobs, listing items for sale, running a store, sending
--     parcels — and buying, which was also behind the paywall before.
--   * Browsing, messaging, and finishing work already agreed stay free too.
--
-- HOW
--
--   `has_active_access()` used to mean "may transact at all", and patches 005,
--   007 and 010 call it from product listing, place_order() and
--   create_delivery_errand(). Transacting is now free, so it answers yes for
--   every account in good standing — which lifts those gates without having to
--   rewrite three long functions. The paid check moves to a new, honestly named
--   `has_seeker_access()`, and applying for work is the only thing that uses it.
-- ============================================================================

/* -------------------------------------------------------------------------- */
/* 1. The price: K10 per 2 weeks, 2-week free trial                            */
/* -------------------------------------------------------------------------- */

-- The plan keeps its original code ('daily') because the payment function, the
-- admin console and older app builds all look it up by that code. Only what it
-- costs and what it buys change.
insert into public.subscription_plans (code, name, amount, currency, period_hours, trial_days)
values ('daily', 'Job Seeker Pass', 10, 'ZMW', 336, 14)
on conflict (code) do update
  set name = excluded.name,
      amount = excluded.amount,
      currency = excluded.currency,
      period_hours = excluded.period_hours,
      trial_days = excluded.trial_days,
      is_active = true;

-- Existing trials are left alone: nobody's free time is cut short by this
-- change. New accounts get 14 days via set_trial_end() (patch 006), which
-- reads trial_days from the plan above.

/* -------------------------------------------------------------------------- */
/* 2. Who has paid access to APPLY                                             */
/* -------------------------------------------------------------------------- */

/**
 * May this account apply for errands and jobs right now?
 *
 * True during the free trial, while a paid pass is unexpired, and always for
 * staff (they are not customers).
 */
create or replace function public.has_seeker_access(p_user_id uuid default auth.uid())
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

grant execute on function public.has_seeker_access(uuid) to authenticated;

/**
 * May this account post, sell, buy or send parcels?
 *
 * Always — those are free. Kept under its old name because place_order() and
 * create_delivery_errand() call it by name; suspension is enforced separately
 * by the policies and functions themselves.
 */
create or replace function public.has_active_access(p_user_id uuid default auth.uid())
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select p_user_id is not null;
$$;

/* -------------------------------------------------------------------------- */
/* 3. Enforcement                                                              */
/* -------------------------------------------------------------------------- */

-- Applying for work: the one paid action.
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
    and public.has_seeker_access(auth.uid())
  );

-- Listing items for sale: free.
drop policy if exists products_insert_own on public.products;
create policy products_insert_own on public.products
  for insert to authenticated
  with check (
    seller_id = auth.uid()
    and not exists (select 1 from public.profiles p where p.id = auth.uid() and p.is_suspended)
  );

-- Posting errands and jobs: free (unchanged, restated so this patch is the
-- single source of truth for who pays).
drop policy if exists errands_insert_own on public.errands;
create policy errands_insert_own on public.errands
  for insert to authenticated
  with check (
    client_id = auth.uid()
    and not exists (select 1 from public.profiles p where p.id = auth.uid() and p.is_suspended)
  );

/* -------------------------------------------------------------------------- */
/* 4. What the app reads                                                       */
/* -------------------------------------------------------------------------- */

/** Everything the Job Seeker Pass screen needs, in one round trip. */
create or replace function public.my_access_status()
returns jsonb
language sql
stable
security definer
set search_path = public
as $$
  select jsonb_build_object(
    'has_access', public.has_seeker_access(auth.uid()),
    'trial_ends_at', (select trial_ends_at from public.profiles where id = auth.uid()),
    'in_trial', coalesce((select trial_ends_at > now() from public.profiles where id = auth.uid()), false),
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
 * Grants one paid period. Called only by the payment webhook once the money
 * has actually arrived — never from the app.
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
  period_label text;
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

  period_label := case
    when plan.period_hours % 168 = 0 then (plan.period_hours / 168) || ' week' || case when plan.period_hours = 168 then '' else 's' end
    when plan.period_hours % 24 = 0 then (plan.period_hours / 24) || ' day' || case when plan.period_hours = 24 then '' else 's' end
    else plan.period_hours || ' hours'
  end;

  perform public.push_notification(
    p_user_id, 'payment_update', 'Job Seeker Pass active',
    'You can apply for errands and jobs for the next ' || period_label || '.',
    jsonb_build_object('expires_at', result.expires_at)
  );

  return result;
end;
$$;

/* -------------------------------------------------------------------------- */
-- Check the model is in place:
--   select name, amount, period_hours, trial_days from public.subscription_plans;
--   select full_name, trial_ends_at, public.has_seeker_access(id) from public.profiles;
--
-- Change the price or the trial (or use Admin → Finance in the app):
--   update public.subscription_plans set amount = 10, trial_days = 14 where code = 'daily';
