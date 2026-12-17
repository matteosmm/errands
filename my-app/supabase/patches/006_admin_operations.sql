-- ============================================================================
-- ERRANDS — patch 006: admin operations
--
-- Run this in the Supabase SQL editor after 005_subscriptions.sql and the
-- marketplace-stores migration. Safe to run more than once.
--
-- What it adds
--   • two staff tiers: moderators handle people, admins also handle money and
--     platform controls
--   • finance: revenue summary, payment ledger, manual settlement and refunds,
--     complimentary access, plan pricing
--   • support: real help-desk tickets with threaded replies, replacing the
--     "report yourself" workaround the Help screen used
--   • feature switches, enforced in the database as well as hidden in the app
--   • staff role management, broadcasts and an audit-log listing
--   • the inbox in one round trip instead of one query per conversation
--
-- And it closes three holes that predate it (section 0).
-- ============================================================================

/* -------------------------------------------------------------------------- */
/* 0. Internal functions are not part of the API                               */
/* -------------------------------------------------------------------------- */

-- Postgres grants EXECUTE on new functions to PUBLIC, and Supabase additionally
-- grants it to anon and authenticated. Every function below is SECURITY
-- DEFINER, so until now any signed-in user could call them over PostgREST:
--
--   grant_subscription  — free paid access for anyone, for as long as they like
--   push_notification   — arbitrary notifications (and pushes) to any account
--   log_admin_action    — forged entries in the staff audit trail
--
-- They are only meant to be reached from other SECURITY DEFINER functions
-- (which run as the owner and are unaffected) and from Edge Functions using
-- the service role, which keeps its grant.
do $$
declare
  fn text;
begin
  foreach fn in array array[
    'public.grant_subscription(uuid, uuid)',
    'public.push_notification(uuid, notification_type, text, text, jsonb)',
    'public.log_admin_action(admin_action_kind, uuid, text, jsonb)'
  ] loop
    -- Skipped, not failed, on a project missing an earlier patch.
    if to_regprocedure(fn) is not null then
      execute format('revoke execute on function %s from public, anon, authenticated', fn);
      execute format('grant execute on function %s to service_role', fn);
    end if;
  end loop;
end $$;

/* -------------------------------------------------------------------------- */
/* 0b. New accounts get their free trial                                       */
/* -------------------------------------------------------------------------- */

-- Patch 005 backfilled `trial_ends_at` for the accounts that existed when it
-- ran, but nothing set it for accounts created afterwards — so every sign-up
-- since then has had no trial at all and hit the paywall on day one.
create or replace function public.set_trial_end()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if new.trial_ends_at is null then
    new.trial_ends_at := coalesce(new.created_at, now()) + make_interval(days => coalesce(
      (select trial_days from public.subscription_plans where code = 'daily'), 21
    ));
  end if;
  return new;
end;
$$;

-- Only where patch 005 has added the column: a trigger reading a column that
-- does not exist would fail every sign-up.
do $$ begin
  if exists (
    select 1 from information_schema.columns
    where table_schema = 'public' and table_name = 'profiles' and column_name = 'trial_ends_at'
  ) then
    drop trigger if exists profiles_set_trial_end on public.profiles;
    create trigger profiles_set_trial_end
      before insert on public.profiles
      for each row execute function public.set_trial_end();

    -- Accounts that missed out get the trial they should have had, measured
    -- from when they joined — so nobody's clock starts again from today.
    update public.profiles p
    set trial_ends_at = p.created_at + make_interval(days => coalesce(
      (select trial_days from public.subscription_plans where code = 'daily'), 21
    ))
    where p.trial_ends_at is null;
  end if;
end $$;

/* -------------------------------------------------------------------------- */
/* 0c. The profile's email follows the login email                             */
/* -------------------------------------------------------------------------- */

-- Account settings can now change the sign-in email. Auth owns that address;
-- once the member confirms the change, mirror it onto the profile so staff
-- tools and contact sharing show the current one.
create or replace function public.sync_profile_email()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if new.email is distinct from old.email then
    update public.profiles set email = new.email where id = new.id;
  end if;
  return new;
end;
$$;

drop trigger if exists on_auth_user_email_changed on auth.users;
create trigger on_auth_user_email_changed
  after update of email on auth.users
  for each row execute function public.sync_profile_email();

/* -------------------------------------------------------------------------- */
/* 1. Two staff tiers                                                          */
/* -------------------------------------------------------------------------- */

-- `is_admin()` stays as it is — true for moderators *and* admins — because
-- dozens of RLS policies use it to mean "staff". This narrower check gates the
-- things a moderator should not be able to do: money, switches and roles.
create or replace function public.is_full_admin(uid uuid default auth.uid())
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1 from public.profiles p
    where p.id = uid and p.role = 'admin'
  );
$$;

-- Plan prices were writable by moderators through this policy.
drop policy if exists plans_admin_write on public.subscription_plans;
create policy plans_admin_write on public.subscription_plans
  for all to authenticated
  using (public.is_full_admin()) with check (public.is_full_admin());

/* -------------------------------------------------------------------------- */
/* 2. Audit kinds                                                              */
/* -------------------------------------------------------------------------- */

-- New enum values cannot be *used* in the transaction that adds them, so they
-- appear below only inside function bodies, which resolve them at call time.
alter type admin_action_kind add value if not exists 'payment_status_changed';
alter type admin_action_kind add value if not exists 'access_granted';
alter type admin_action_kind add value if not exists 'plan_changed';
alter type admin_action_kind add value if not exists 'feature_changed';
alter type admin_action_kind add value if not exists 'role_changed';
alter type admin_action_kind add value if not exists 'broadcast_sent';
alter type admin_action_kind add value if not exists 'ticket_updated';

/* -------------------------------------------------------------------------- */
/* 3. Feature switches                                                         */
/* -------------------------------------------------------------------------- */

create table if not exists public.app_features (
  key text primary key,
  label text not null,
  description text,
  category text not null default 'platform',
  enabled boolean not null default true,
  /** Optional payload — the maintenance or announcement message, for example. */
  value jsonb not null default '{}'::jsonb,
  updated_by uuid references public.profiles(id) on delete set null,
  updated_at timestamptz not null default now(),
  constraint app_features_key_format check (key ~ '^[a-z][a-z0-9_]{1,48}$')
);

alter table public.app_features enable row level security;

-- Everyone reads (the maintenance screen has to work before sign-in); nobody
-- writes except through admin_set_feature, which logs the change.
drop policy if exists app_features_read on public.app_features;
create policy app_features_read on public.app_features
  for select to anon, authenticated using (true);

grant select on public.app_features to anon, authenticated;
revoke insert, update, delete on public.app_features from anon, authenticated;

-- `on conflict` refreshes the wording but never the switch itself, so re-running
-- this patch cannot silently undo a decision an admin made.
insert into public.app_features (key, label, description, category, enabled, value) values
  ('maintenance_mode', 'Maintenance mode',
   'Members see a maintenance screen instead of the app. Staff are unaffected.',
   'platform', false,
   jsonb_build_object('message', 'Errands is getting an upgrade. We will be back shortly.')),
  ('new_signups', 'New sign-ups',
   'Allow new accounts to be created.', 'platform', true, '{}'::jsonb),
  ('announcement', 'Announcement banner',
   'Shows a banner with your message at the top of the home screen.',
   'platform', false, jsonb_build_object('message', '')),
  ('post_errands', 'Posting errands',
   'Members can post new errands.', 'marketplace', true, '{}'::jsonb),
  ('professional_jobs', 'Professional contracts',
   'Members can post and browse higher-value professional jobs.', 'marketplace', true, '{}'::jsonb),
  ('marketplace', 'Marketplace',
   'Members can list products and place orders.', 'marketplace', true, '{}'::jsonb),
  ('laundry', 'Chapa Express laundry',
   'Laundry pickup and delivery orders.', 'marketplace', true, '{}'::jsonb),
  ('payments', 'In-app payments',
   'Members can pay through the app. Switch off during a provider outage.', 'finance', true, '{}'::jsonb),
  ('chat_images', 'Photos in chat',
   'Members can send photos in conversations.', 'communication', true, '{}'::jsonb)
on conflict (key) do update
  set label = excluded.label,
      description = excluded.description,
      category = excluded.category;

create or replace function public.feature_enabled(p_key text)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  -- An unknown key is on: a typo must never take a feature down.
  select coalesce((select f.enabled from public.app_features f where f.key = p_key), true);
$$;

/**
 * Trigger guard: `execute function public.enforce_feature('<key>')`.
 *
 * Hiding a button in the app is not enough — an old build, or anyone calling
 * the API directly, would carry on regardless. Staff are exempt so they can
 * still test a feature while it is off for everyone else.
 */
create or replace function public.enforce_feature()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  feature_key text := tg_argv[0];
  feature_label text;
begin
  if public.feature_enabled(feature_key) or public.is_admin() then
    return new;
  end if;

  select label into feature_label from public.app_features where key = feature_key;
  raise exception '% is switched off right now. Please try again later.',
    coalesce(feature_label, feature_key)
    using errcode = 'P0001';
end;
$$;

drop trigger if exists errands_enforce_posting on public.errands;
create trigger errands_enforce_posting
  before insert on public.errands
  for each row execute function public.enforce_feature('post_errands');

drop trigger if exists errands_enforce_professional on public.errands;
create trigger errands_enforce_professional
  before insert on public.errands
  for each row when (new.job_type = 'professional')
  execute function public.enforce_feature('professional_jobs');

drop trigger if exists products_enforce_marketplace on public.products;
create trigger products_enforce_marketplace
  before insert on public.products
  for each row execute function public.enforce_feature('marketplace');

drop trigger if exists orders_enforce_marketplace on public.orders;
create trigger orders_enforce_marketplace
  before insert on public.orders
  for each row execute function public.enforce_feature('marketplace');

-- The laundry tables come from a separate migration that not every project has
-- applied; a missing table must not abort the rest of this patch.
do $$ begin
  if to_regclass('public.laundry_orders') is not null then
    execute 'drop trigger if exists laundry_orders_enforce on public.laundry_orders';
    execute 'create trigger laundry_orders_enforce
               before insert on public.laundry_orders
               for each row execute function public.enforce_feature(''laundry'')';
  end if;
end $$;

drop trigger if exists payments_enforce on public.payments;
create trigger payments_enforce
  before insert on public.payments
  for each row execute function public.enforce_feature('payments');

drop trigger if exists messages_enforce_images on public.messages;
create trigger messages_enforce_images
  before insert on public.messages
  for each row when (new.type = 'image')
  execute function public.enforce_feature('chat_images');

-- The profile row is created inside the sign-up transaction (handle_new_user),
-- so refusing it here refuses the sign-up itself.
drop trigger if exists profiles_enforce_signups on public.profiles;
create trigger profiles_enforce_signups
  before insert on public.profiles
  for each row execute function public.enforce_feature('new_signups');

create or replace function public.admin_set_feature(
  p_key text,
  p_enabled boolean,
  p_value jsonb default null
) returns public.app_features
language plpgsql
security definer
set search_path = public
as $$
declare
  result public.app_features;
begin
  if not public.is_full_admin() then
    raise exception 'Only administrators can change platform switches' using errcode = '42501';
  end if;

  update public.app_features
  set enabled = p_enabled,
      value = coalesce(p_value, value),
      updated_by = auth.uid(),
      updated_at = now()
  where key = p_key
  returning * into result;

  if not found then
    raise exception 'Unknown feature %', p_key using errcode = 'P0002';
  end if;

  perform public.log_admin_action(
    'feature_changed', null,
    result.label || case when p_enabled then ' switched on' else ' switched off' end,
    jsonb_build_object('key', p_key, 'enabled', p_enabled, 'value', p_value)
  );

  return result;
end;
$$;

do $$ begin
  alter publication supabase_realtime add table public.app_features;
exception when duplicate_object then null; end $$;

/* -------------------------------------------------------------------------- */
/* 4. Finance                                                                  */
/* -------------------------------------------------------------------------- */

/** Revenue, settlement backlog and subscriptions over the last `p_days`. */
create or replace function public.admin_finance_summary(p_days integer default 30)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  span integer := greatest(1, least(coalesce(p_days, 30), 365));
  since timestamptz := date_trunc('day', now()) - make_interval(days => span - 1);
begin
  if not public.is_full_admin() then
    raise exception 'Only administrators can view finances' using errcode = '42501';
  end if;

  return jsonb_build_object(
    'days', span,
    'gross', (select coalesce(sum(amount), 0) from public.payments
              where status = 'successful' and created_at >= since),
    'successful_count', (select count(*) from public.payments
                         where status = 'successful' and created_at >= since),
    'refunded', (select coalesce(sum(amount), 0) from public.payments
                 where status = 'refunded' and updated_at >= since),
    'failed_count', (select count(*) from public.payments
                     where status = 'failed' and created_at >= since),
    -- The backlog is all-time: an old stuck payment matters more, not less.
    'pending_amount', (select coalesce(sum(amount), 0) from public.payments
                       where status in ('pending', 'processing')),
    'pending_count', (select count(*) from public.payments
                      where status in ('pending', 'processing')),
    'by_purpose', coalesce((
      select jsonb_object_agg(purpose, total) from (
        select coalesce(purpose, 'job') as purpose, sum(amount) as total
        from public.payments
        where status = 'successful' and created_at >= since
        group by 1
      ) t), '{}'::jsonb),
    'by_method', coalesce((
      select jsonb_object_agg(method, total) from (
        select method::text as method, sum(amount) as total
        from public.payments
        where status = 'successful' and created_at >= since
        group by 1
      ) t), '{}'::jsonb),
    'daily', coalesce((
      select jsonb_agg(jsonb_build_object('day', d.day, 'amount', coalesce(p.amount, 0), 'count', coalesce(p.cnt, 0))
                       order by d.day)
      from generate_series(since, date_trunc('day', now()), interval '1 day') as d(day)
      left join (
        select date_trunc('day', created_at) as day, sum(amount) as amount, count(*) as cnt
        from public.payments
        where status = 'successful' and created_at >= since
        group by 1
      ) p on p.day = d.day
    ), '[]'::jsonb),
    'active_subscribers', (select count(distinct user_id) from public.subscriptions
                           where expires_at > now()),
    'trial_users', (select count(*) from public.profiles where trial_ends_at > now()),
    'plan', (select jsonb_build_object(
               'code', code, 'name', name, 'amount', amount, 'currency', currency,
               'period_hours', period_hours, 'trial_days', trial_days)
             from public.subscription_plans where code = 'daily')
  );
end;
$$;

create or replace function public.admin_list_payments(
  p_status payment_status default null,
  p_search text default null,
  p_limit integer default 50
) returns table (
  id uuid,
  amount numeric,
  currency char(3),
  status payment_status,
  method payment_method,
  provider text,
  purpose text,
  transaction_reference text,
  failure_reason text,
  client_id uuid,
  client_name text,
  worker_id uuid,
  worker_name text,
  job_id uuid,
  order_id uuid,
  created_at timestamptz,
  updated_at timestamptz
)
language plpgsql
security definer
set search_path = public
as $$
begin
  if not public.is_full_admin() then
    raise exception 'Only administrators can view payments' using errcode = '42501';
  end if;

  return query
    select
      pay.id, pay.amount, pay.currency, pay.status, pay.method, pay.provider,
      coalesce(pay.purpose, 'job'), pay.transaction_reference, pay.failure_reason,
      pay.client_id, c.full_name, pay.worker_id, w.full_name,
      pay.job_id, pay.order_id, pay.created_at, pay.updated_at
    from public.payments pay
    left join public.profiles c on c.id = pay.client_id
    left join public.profiles w on w.id = pay.worker_id
    where (p_status is null or pay.status = p_status)
      and (
        p_search is null or btrim(p_search) = ''
        or pay.transaction_reference ilike '%' || p_search || '%'
        or c.full_name ilike '%' || p_search || '%'
        or w.full_name ilike '%' || p_search || '%'
      )
    order by pay.created_at desc
    limit greatest(1, least(coalesce(p_limit, 50), 200));
end;
$$;

/**
 * Manual settlement. Only forward moves are allowed:
 *
 *   pending | processing  →  successful | failed
 *   successful            →  refunded
 *
 * This records the outcome; it does not move money. A refund still has to be
 * sent through the payment provider — the app says so before confirming.
 */
create or replace function public.admin_update_payment(
  p_payment_id uuid,
  p_status payment_status,
  p_note text default null
) returns public.payments
language plpgsql
security definer
set search_path = public
as $$
declare
  pay public.payments;
  previous payment_status;
begin
  if not public.is_full_admin() then
    raise exception 'Only administrators can settle payments' using errcode = '42501';
  end if;

  select * into pay from public.payments where id = p_payment_id for update;
  if not found then
    raise exception 'Payment not found' using errcode = 'P0002';
  end if;
  previous := pay.status;

  if not (
    (previous in ('pending', 'processing') and p_status in ('successful', 'failed'))
    or (previous = 'successful' and p_status = 'refunded')
  ) then
    raise exception 'A % payment cannot be marked %', previous, p_status using errcode = '22023';
  end if;

  update public.payments
  set status = p_status,
      failure_reason = case when p_status = 'failed' then coalesce(p_note, failure_reason) else failure_reason end,
      metadata = metadata || jsonb_build_object(
        'admin_note', p_note,
        'admin_updated_by', auth.uid(),
        'admin_updated_at', now(),
        'admin_previous_status', previous
      )
  where id = p_payment_id
  returning * into pay;

  -- A subscription payment settled by hand still has to buy the access.
  if p_status = 'successful' and pay.purpose = 'subscription' then
    perform public.grant_subscription(pay.client_id, pay.id);
  end if;

  perform public.push_notification(
    pay.client_id, 'payment_update',
    case p_status
      when 'successful' then 'Payment confirmed'
      when 'failed' then 'Payment failed'
      else 'Payment refunded'
    end,
    coalesce(p_note, pay.currency || ' ' || to_char(pay.amount, 'FM999999990.00')),
    jsonb_build_object('payment_id', pay.id, 'job_id', pay.job_id)
  );

  perform public.log_admin_action(
    'payment_status_changed', pay.id, p_note,
    jsonb_build_object('from', previous, 'to', p_status, 'amount', pay.amount)
  );

  return pay;
end;
$$;

/** Complimentary access — goodwill after an outage, or a test account. */
create or replace function public.admin_grant_access(
  p_user_id uuid,
  p_days integer,
  p_note text default null
) returns timestamptz
language plpgsql
security definer
set search_path = public
as $$
declare
  plan public.subscription_plans;
  current_expiry timestamptz;
  new_expiry timestamptz;
begin
  if not public.is_full_admin() then
    raise exception 'Only administrators can grant access' using errcode = '42501';
  end if;
  if p_days is null or p_days < 1 or p_days > 365 then
    raise exception 'Grant between 1 and 365 days' using errcode = '22023';
  end if;

  select * into plan from public.subscription_plans where code = 'daily';
  if not found then
    raise exception 'No plan configured' using errcode = 'P0002';
  end if;

  select max(expires_at) into current_expiry
  from public.subscriptions where user_id = p_user_id and expires_at > now();

  new_expiry := coalesce(current_expiry, now()) + make_interval(days => p_days);

  insert into public.subscriptions (user_id, plan_id, expires_at)
  values (p_user_id, plan.id, new_expiry);

  perform public.push_notification(
    p_user_id, 'account_update', 'You have been given free access',
    p_days || ' day' || case when p_days = 1 then '' else 's' end || ' of Errands, on us.',
    '{}'::jsonb
  );
  perform public.log_admin_action(
    'access_granted', p_user_id, p_note,
    jsonb_build_object('days', p_days, 'expires_at', new_expiry)
  );

  return new_expiry;
end;
$$;

create or replace function public.admin_update_plan(
  p_amount numeric,
  p_trial_days integer default null
) returns public.subscription_plans
language plpgsql
security definer
set search_path = public
as $$
declare
  before_row public.subscription_plans;
  result public.subscription_plans;
begin
  if not public.is_full_admin() then
    raise exception 'Only administrators can change pricing' using errcode = '42501';
  end if;
  if p_amount is null or p_amount <= 0 or p_amount > 100000 then
    raise exception 'Enter a price above zero' using errcode = '22023';
  end if;
  if p_trial_days is not null and (p_trial_days < 0 or p_trial_days > 365) then
    raise exception 'Trial must be between 0 and 365 days' using errcode = '22023';
  end if;

  select * into before_row from public.subscription_plans where code = 'daily' for update;
  if not found then
    raise exception 'No plan configured' using errcode = 'P0002';
  end if;

  update public.subscription_plans
  set amount = round(p_amount, 2),
      trial_days = coalesce(p_trial_days, trial_days)
  where id = before_row.id
  returning * into result;

  perform public.log_admin_action(
    'plan_changed', result.id, null,
    jsonb_build_object(
      'amount_from', before_row.amount, 'amount_to', result.amount,
      'trial_from', before_row.trial_days, 'trial_to', result.trial_days
    )
  );

  return result;
end;
$$;

/* -------------------------------------------------------------------------- */
/* 5. Support desk                                                             */
/* -------------------------------------------------------------------------- */

create table if not exists public.support_tickets (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles(id) on delete cascade,
  subject text not null,
  category text not null default 'general',
  status text not null default 'open',
  priority text not null default 'normal',
  assigned_to uuid references public.profiles(id) on delete set null,
  last_message_at timestamptz not null default now(),
  last_message_preview text,
  unread_by_user boolean not null default false,
  unread_by_staff boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint support_subject_len check (char_length(subject) between 3 and 140),
  constraint support_category check (category in ('general', 'account', 'payments', 'safety', 'bug', 'other')),
  -- open: waiting on staff · awaiting_user: staff replied · resolved/closed: done
  constraint support_status check (status in ('open', 'awaiting_user', 'resolved', 'closed')),
  constraint support_priority check (priority in ('low', 'normal', 'high', 'urgent'))
);

create index if not exists support_tickets_user_idx on public.support_tickets (user_id, last_message_at desc);
create index if not exists support_tickets_queue_idx on public.support_tickets (status, last_message_at desc);

drop trigger if exists support_tickets_set_updated_at on public.support_tickets;
create trigger support_tickets_set_updated_at
  before update on public.support_tickets
  for each row execute function public.set_updated_at();

create table if not exists public.support_messages (
  id uuid primary key default gen_random_uuid(),
  ticket_id uuid not null references public.support_tickets(id) on delete cascade,
  sender_id uuid references public.profiles(id) on delete set null,
  is_staff boolean not null default false,
  body text not null,
  created_at timestamptz not null default now(),
  constraint support_body_len check (char_length(body) between 1 and 4000)
);

create index if not exists support_messages_ticket_idx on public.support_messages (ticket_id, created_at);

alter table public.support_tickets enable row level security;
alter table public.support_messages enable row level security;

-- Recursion breaker, as in 0003_rls.sql: messages ask about tickets through a
-- SECURITY DEFINER function rather than a filtered subquery.
create or replace function public.owns_support_ticket(p_ticket_id uuid, p_user_id uuid default auth.uid())
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (select 1 from public.support_tickets t where t.id = p_ticket_id and t.user_id = p_user_id);
$$;

drop policy if exists support_tickets_read on public.support_tickets;
create policy support_tickets_read on public.support_tickets
  for select to authenticated
  using (user_id = auth.uid() or public.is_admin());

drop policy if exists support_messages_read on public.support_messages;
create policy support_messages_read on public.support_messages
  for select to authenticated
  using (public.owns_support_ticket(ticket_id) or public.is_admin());

-- Writes go through the functions below, which enforce the workflow.
revoke insert, update, delete on public.support_tickets from anon, authenticated;
revoke insert, update, delete on public.support_messages from anon, authenticated;

do $$ begin
  alter publication supabase_realtime add table public.support_messages;
exception when duplicate_object then null; end $$;

do $$ begin
  alter publication supabase_realtime add table public.support_tickets;
exception when duplicate_object then null; end $$;

/**
 * Opens a ticket with its first message. Deliberately allowed for suspended
 * accounts — support is exactly where they need to be able to go.
 */
create or replace function public.open_support_ticket(
  p_subject text,
  p_category text,
  p_body text
) returns public.support_tickets
language plpgsql
security definer
set search_path = public
as $$
declare
  me uuid := auth.uid();
  ticket public.support_tickets;
  body_clean text := btrim(coalesce(p_body, ''));
begin
  if me is null then
    raise exception 'Not authenticated' using errcode = '42501';
  end if;
  if char_length(body_clean) < 10 then
    raise exception 'Tell us a little more so we can help.' using errcode = '22023';
  end if;
  if (select count(*) from public.support_tickets
      where user_id = me and created_at > now() - interval '1 hour') >= 5 then
    raise exception 'You have opened several requests recently. We will reply to those first.'
      using errcode = '54000';
  end if;

  insert into public.support_tickets (user_id, subject, category, last_message_preview)
  values (
    me,
    left(btrim(p_subject), 140),
    case when p_category in ('general', 'account', 'payments', 'safety', 'bug', 'other')
         then p_category else 'general' end,
    left(body_clean, 140)
  )
  returning * into ticket;

  insert into public.support_messages (ticket_id, sender_id, is_staff, body)
  values (ticket.id, me, false, body_clean);

  return ticket;
end;
$$;

create or replace function public.reply_support_ticket(
  p_ticket_id uuid,
  p_body text
) returns public.support_messages
language plpgsql
security definer
set search_path = public
as $$
declare
  me uuid := auth.uid();
  ticket public.support_tickets;
  from_staff boolean;
  body_clean text := btrim(coalesce(p_body, ''));
  result public.support_messages;
begin
  if me is null then
    raise exception 'Not authenticated' using errcode = '42501';
  end if;
  if body_clean = '' then
    raise exception 'Write a message first.' using errcode = '22023';
  end if;

  select * into ticket from public.support_tickets where id = p_ticket_id for update;
  if not found then
    raise exception 'Request not found' using errcode = 'P0002';
  end if;

  -- A staff member who opened their own ticket is the customer on it.
  from_staff := public.is_admin() and ticket.user_id <> me;

  if not from_staff and ticket.user_id <> me then
    raise exception 'Not your request' using errcode = '42501';
  end if;
  if not from_staff and ticket.status = 'closed' then
    raise exception 'This request is closed. Open a new one and we will pick it up.' using errcode = '22023';
  end if;

  insert into public.support_messages (ticket_id, sender_id, is_staff, body)
  values (ticket.id, me, from_staff, left(body_clean, 4000))
  returning * into result;

  update public.support_tickets
  set last_message_at = now(),
      last_message_preview = left(body_clean, 140),
      status = case when from_staff then 'awaiting_user' else 'open' end,
      unread_by_user = from_staff,
      unread_by_staff = not from_staff,
      assigned_to = coalesce(assigned_to, case when from_staff then me end)
  where id = ticket.id;

  if from_staff then
    perform public.push_notification(
      ticket.user_id, 'account_update', 'Errands support replied',
      left(body_clean, 140),
      jsonb_build_object('ticket_id', ticket.id)
    );
  end if;

  return result;
end;
$$;

create or replace function public.mark_support_ticket_read(p_ticket_id uuid)
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  update public.support_tickets
  set unread_by_user = case when user_id = auth.uid() then false else unread_by_user end,
      unread_by_staff = case when public.is_admin() and user_id <> auth.uid() then false else unread_by_staff end
  where id = p_ticket_id
    and (user_id = auth.uid() or public.is_admin());
end;
$$;

create or replace function public.admin_update_ticket(
  p_ticket_id uuid,
  p_status text default null,
  p_priority text default null,
  p_assign_to_me boolean default null
) returns public.support_tickets
language plpgsql
security definer
set search_path = public
as $$
declare
  result public.support_tickets;
begin
  if not public.is_admin() then
    raise exception 'Staff privileges required' using errcode = '42501';
  end if;
  if p_status is not null and p_status not in ('open', 'awaiting_user', 'resolved', 'closed') then
    raise exception 'Unknown status %', p_status using errcode = '22023';
  end if;
  if p_priority is not null and p_priority not in ('low', 'normal', 'high', 'urgent') then
    raise exception 'Unknown priority %', p_priority using errcode = '22023';
  end if;

  update public.support_tickets
  set status = coalesce(p_status, status),
      priority = coalesce(p_priority, priority),
      assigned_to = case
        when p_assign_to_me is true then auth.uid()
        when p_assign_to_me is false then null
        else assigned_to
      end
  where id = p_ticket_id
  returning * into result;

  if not found then
    raise exception 'Request not found' using errcode = 'P0002';
  end if;

  if p_status in ('resolved', 'closed') then
    perform public.push_notification(
      result.user_id, 'account_update', 'Your support request was resolved',
      result.subject, jsonb_build_object('ticket_id', result.id)
    );
  end if;

  perform public.log_admin_action(
    'ticket_updated', result.id, null,
    jsonb_build_object('status', p_status, 'priority', p_priority, 'assign_to_me', p_assign_to_me)
  );

  return result;
end;
$$;

/**
 * The staff queue. `p_status = 'active'` (the default) means anything not yet
 * finished; any other value filters to exactly that status.
 */
create or replace function public.admin_list_tickets(
  p_status text default 'active',
  p_limit integer default 50
) returns table (
  id uuid,
  user_id uuid,
  user_name text,
  user_email text,
  subject text,
  category text,
  status text,
  priority text,
  assigned_to uuid,
  assignee_name text,
  last_message_at timestamptz,
  last_message_preview text,
  unread_by_staff boolean,
  message_count bigint,
  created_at timestamptz
)
language plpgsql
security definer
set search_path = public
as $$
begin
  if not public.is_admin() then
    raise exception 'Staff privileges required' using errcode = '42501';
  end if;

  return query
    select
      t.id, t.user_id, u.full_name, u.email, t.subject, t.category, t.status, t.priority,
      t.assigned_to, a.full_name, t.last_message_at, t.last_message_preview, t.unread_by_staff,
      (select count(*) from public.support_messages m where m.ticket_id = t.id),
      t.created_at
    from public.support_tickets t
    join public.profiles u on u.id = t.user_id
    left join public.profiles a on a.id = t.assigned_to
    where case
      when coalesce(p_status, 'active') = 'active' then t.status in ('open', 'awaiting_user')
      else t.status = p_status
    end
    order by
      case t.priority when 'urgent' then 0 when 'high' then 1 when 'normal' then 2 else 3 end,
      t.last_message_at desc
    limit greatest(1, least(coalesce(p_limit, 50), 200));
end;
$$;

/* -------------------------------------------------------------------------- */
/* 6. Staff roles                                                              */
/* -------------------------------------------------------------------------- */

/**
 * Promote or demote from inside the console. Full admins only, never on your
 * own account, and never the last admin — the console must always have
 * someone who can reach it.
 */
create or replace function public.admin_set_role(
  p_user_id uuid,
  p_role platform_role
) returns public.profiles
language plpgsql
security definer
set search_path = public
as $$
declare
  previous platform_role;
  result public.profiles;
begin
  if not public.is_full_admin() then
    raise exception 'Only administrators can change staff roles' using errcode = '42501';
  end if;
  if p_user_id = auth.uid() then
    raise exception 'You cannot change your own role' using errcode = '42501';
  end if;

  select role into previous from public.profiles where id = p_user_id for update;
  if not found then
    raise exception 'Account not found' using errcode = 'P0002';
  end if;
  if previous = p_role then
    select * into result from public.profiles where id = p_user_id;
    return result;
  end if;

  if previous = 'admin' and (select count(*) from public.profiles where role = 'admin') <= 1 then
    raise exception 'There must always be at least one administrator' using errcode = '22023';
  end if;

  -- The sanctioned way past guard_role_change (see 003_admin_signup.sql).
  perform set_config('app.role_change_authorised', 'on', true);

  update public.profiles set role = p_role where id = p_user_id
  returning * into result;

  perform public.push_notification(
    p_user_id, 'account_update',
    case p_role
      when 'admin' then 'You are now an Errands administrator'
      when 'moderator' then 'You are now an Errands moderator'
      else 'Your staff access has been removed'
    end,
    case when p_role = 'user' then null else 'Restart the app to open the staff console.' end,
    '{}'::jsonb
  );
  perform public.log_admin_action(
    'role_changed', p_user_id, null,
    jsonb_build_object('from', previous, 'to', p_role)
  );

  return result;
end;
$$;

/* -------------------------------------------------------------------------- */
/* 7. Broadcasts                                                               */
/* -------------------------------------------------------------------------- */

/**
 * One notification per recipient, written in a single statement. Each row
 * still fans out to a push through the existing notifications webhook.
 */
create or replace function public.admin_broadcast(
  p_title text,
  p_body text,
  p_audience text default 'all'
) returns integer
language plpgsql
security definer
set search_path = public
as $$
declare
  sent integer;
begin
  if not public.is_full_admin() then
    raise exception 'Only administrators can send broadcasts' using errcode = '42501';
  end if;
  if char_length(btrim(coalesce(p_title, ''))) < 3 or char_length(p_title) > 80 then
    raise exception 'Give the broadcast a title of 3 to 80 characters' using errcode = '22023';
  end if;
  if char_length(btrim(coalesce(p_body, ''))) < 3 or char_length(p_body) > 500 then
    raise exception 'Keep the message between 3 and 500 characters' using errcode = '22023';
  end if;
  if p_audience not in ('all', 'workers', 'clients', 'staff') then
    raise exception 'Unknown audience %', p_audience using errcode = '22023';
  end if;

  insert into public.notifications (user_id, type, title, body, data)
  select p.id, 'system', btrim(p_title), btrim(p_body),
         jsonb_build_object('broadcast', true, 'audience', p_audience)
  from public.profiles p
  where not p.is_suspended
    and case p_audience
      when 'workers' then exists (select 1 from public.worker_profiles w where w.user_id = p.id and w.is_active)
      when 'clients' then not exists (select 1 from public.worker_profiles w where w.user_id = p.id and w.is_active)
      when 'staff' then p.role in ('admin', 'moderator')
      else true
    end;

  get diagnostics sent = row_count;

  perform public.log_admin_action(
    'broadcast_sent', null, btrim(p_title),
    jsonb_build_object('audience', p_audience, 'recipients', sent, 'body', btrim(p_body))
  );

  return sent;
end;
$$;

/* -------------------------------------------------------------------------- */
/* 8. Audit log                                                                */
/* -------------------------------------------------------------------------- */

create or replace function public.admin_list_actions(p_limit integer default 100)
returns table (
  id uuid,
  kind text,
  actor_id uuid,
  actor_name text,
  target_id uuid,
  note text,
  metadata jsonb,
  created_at timestamptz
)
language plpgsql
security definer
set search_path = public
as $$
begin
  if not public.is_full_admin() then
    raise exception 'Only administrators can read the audit log' using errcode = '42501';
  end if;

  return query
    select a.id, a.kind::text, a.actor_id, p.full_name, a.target_id, a.note, a.metadata, a.created_at
    from public.admin_actions a
    left join public.profiles p on p.id = a.actor_id
    order by a.created_at desc
    limit greatest(1, least(coalesce(p_limit, 100), 500));
end;
$$;

/* -------------------------------------------------------------------------- */
/* 9. Dashboard numbers                                                        */
/* -------------------------------------------------------------------------- */

-- Same keys as before, plus the support queue and recent revenue.
create or replace function public.admin_platform_stats()
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
begin
  if not public.is_admin() then
    raise exception 'Admin privileges required' using errcode = '42501';
  end if;

  return jsonb_build_object(
    'users', (select count(*) from public.profiles),
    'users_7d', (select count(*) from public.profiles where created_at > now() - interval '7 days'),
    'workers', (select count(*) from public.worker_profiles where is_active),
    'errands_open', (select count(*) from public.errands where status in ('posted', 'applications')),
    'jobs_active', (select count(*) from public.jobs where status in ('worker_selected', 'accepted', 'in_progress')),
    'jobs_completed', (select count(*) from public.jobs where status in ('confirmed', 'rated')),
    'reports_open', (select count(*) from public.reports where status = 'open'),
    'verifications_pending', (select count(*) from public.verification_requests where status = 'pending'),
    'tickets_open', (select count(*) from public.support_tickets where status = 'open'),
    'suspended', (select count(*) from public.profiles where is_suspended),
    'payment_volume', (select coalesce(sum(amount), 0) from public.payments where status = 'successful'),
    'revenue_30d', (select coalesce(sum(amount), 0) from public.payments
                    where status = 'successful' and created_at > now() - interval '30 days')
  );
end;
$$;

/* -------------------------------------------------------------------------- */
/* 10. Inbox in one round trip                                                 */
/* -------------------------------------------------------------------------- */

/**
 * Replaces the app's one-count-query-per-conversation inbox. Also returns the
 * other member's read watermark, which is what "Seen" ticks are drawn from.
 */
create or replace function public.my_inbox()
returns table (
  id uuid,
  errand_id uuid,
  job_id uuid,
  created_by uuid,
  last_message_at timestamptz,
  last_message_preview text,
  created_at timestamptz,
  errand_title text,
  other_user jsonb,
  other_last_read_at timestamptz,
  unread_count bigint
)
language sql
stable
security definer
set search_path = public
as $$
  select
    c.id, c.errand_id, c.job_id, c.created_by, c.last_message_at, c.last_message_preview,
    c.created_at,
    e.title,
    case when p.id is null then null else jsonb_build_object(
      'id', p.id, 'full_name', p.full_name, 'avatar_url', p.avatar_url, 'city', p.city,
      'bio', p.bio, 'rating_avg', p.rating_avg, 'rating_count', p.rating_count,
      'jobs_completed', p.jobs_completed, 'errands_posted', p.errands_posted,
      'verification_status', p.verification_status, 'created_at', p.created_at
    ) end,
    o.last_read_at,
    (select count(*) from public.messages m
     where m.conversation_id = c.id
       and m.sender_id <> me.user_id
       and m.created_at > me.last_read_at
       and m.deleted_at is null)
  from public.conversation_members me
  join public.conversations c on c.id = me.conversation_id
  left join public.errands e on e.id = c.errand_id
  left join lateral (
    select om.user_id, om.last_read_at
    from public.conversation_members om
    where om.conversation_id = c.id and om.user_id <> me.user_id
    limit 1
  ) o on true
  left join public.profiles p on p.id = o.user_id
  where me.user_id = auth.uid()
  order by c.last_message_at desc;
$$;

-- ============================================================================
-- Afterwards
--
--   • Promote your own account to full admin if it is currently a moderator:
--       update public.profiles set role = 'admin' where email = '<you>';
--   • Moderators keep complaints, verifications, users and support. Finance,
--     platform switches, staff roles, broadcasts and the audit log are
--     admin-only — in the console and in these functions.
-- ============================================================================
