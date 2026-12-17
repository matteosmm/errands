-- ============================================================================
-- ERRANDS — patch 002: administrator accounts
--
-- Run this in the Supabase SQL editor after ERRANDS-DATABASE.sql.
-- Safe to run more than once.
--
-- What it adds
--   • a hard guarantee that roles can only be assigned from the backend
--   • an append-only audit trail of every administrator action
--   • a complaints workflow: resolve a report and act on it in one step
--   • admin listings for users, reports and verification requests
--
-- There is deliberately NO way to become an administrator from inside the app.
-- See the bottom of this file for how to appoint one.
-- ============================================================================

/* -------------------------------------------------------------------------- */
/* 1. Roles are backend-only                                                   */
/* -------------------------------------------------------------------------- */

-- `role` is already revoked from anon/authenticated at the column level, so a
-- normal PostgREST request cannot touch it. This trigger closes the remaining
-- gap: a SECURITY DEFINER function reached through the API runs as the table
-- owner and would otherwise be able to escalate.
--
-- `request.jwt.claims` is set by PostgREST on every API request and is absent
-- in the SQL editor, psql, or a service-role script — which is exactly the line
-- we want to draw.
create or replace function public.guard_role_change()
returns trigger
language plpgsql
as $$
begin
  if new.role is distinct from old.role
     and nullif(current_setting('request.jwt.claims', true), '') is not null
  then
    raise exception
      'Roles are assigned in the backend only, not through the app.'
      using errcode = '42501';
  end if;
  return new;
end;
$$;

drop trigger if exists profiles_guard_role_change on public.profiles;
create trigger profiles_guard_role_change
  before update of role on public.profiles
  for each row execute function public.guard_role_change();

/* -------------------------------------------------------------------------- */
/* 2. Audit trail                                                              */
/* -------------------------------------------------------------------------- */

do $$ begin
  create type admin_action_kind as enum (
    'report_resolved',
    'user_suspended',
    'user_reinstated',
    'errand_removed',
    'verification_reviewed'
  );
exception when duplicate_object then null; end $$;

create table if not exists public.admin_actions (
  id uuid primary key default gen_random_uuid(),
  actor_id uuid not null references public.profiles(id) on delete set null,
  kind admin_action_kind not null,
  /** The user, errand, report or request acted upon. */
  target_id uuid,
  note text,
  metadata jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);

create index if not exists admin_actions_recent_idx on public.admin_actions (created_at desc);
create index if not exists admin_actions_actor_idx on public.admin_actions (actor_id, created_at desc);

alter table public.admin_actions enable row level security;

drop policy if exists admin_actions_read on public.admin_actions;
create policy admin_actions_read on public.admin_actions
  for select to authenticated
  using (public.is_admin());

-- Written only by the SECURITY DEFINER functions below; never by the client.
revoke insert, update, delete on public.admin_actions from authenticated, anon;

create or replace function public.log_admin_action(
  p_kind admin_action_kind,
  p_target uuid,
  p_note text default null,
  p_metadata jsonb default '{}'::jsonb
) returns void
language sql
security definer
set search_path = public
as $$
  insert into public.admin_actions (actor_id, kind, target_id, note, metadata)
  values (auth.uid(), p_kind, p_target, p_note, coalesce(p_metadata, '{}'::jsonb));
$$;

/* -------------------------------------------------------------------------- */
/* 3. Complaints workflow                                                      */
/* -------------------------------------------------------------------------- */

/**
 * Resolves a report and carries out the decision in one transaction, so a
 * report can never be marked handled without the action actually happening.
 *
 * p_action:
 *   'dismiss'        — no wrongdoing found
 *   'remove_errand'  — delete the reported errand
 *   'suspend_user'   — suspend the reported user (or the errand's owner)
 *   'warn'           — notify the reported user, take no further action
 */
create or replace function public.admin_resolve_report(
  p_report_id uuid,
  p_action text,
  p_note text default null
) returns public.reports
language plpgsql
security definer
set search_path = public
as $$
declare
  r public.reports;
  offender uuid;
begin
  if not public.is_admin() then
    raise exception 'Admin privileges required' using errcode = '42501';
  end if;
  if p_action not in ('dismiss', 'remove_errand', 'suspend_user', 'warn') then
    raise exception 'Unknown action %', p_action using errcode = '22023';
  end if;

  select * into r from public.reports where id = p_report_id for update;
  if not found then
    raise exception 'Report not found' using errcode = 'P0002';
  end if;

  -- Work out who the complaint is actually about.
  if r.target_type = 'user' then
    offender := r.target_id;
  elsif r.target_type = 'errand' then
    select client_id into offender from public.errands where id = r.target_id;
  elsif r.target_type = 'message' then
    select sender_id into offender from public.messages where id = r.target_id;
  elsif r.target_type = 'review' then
    select rater_id into offender from public.ratings where id = r.target_id;
  end if;

  if p_action = 'remove_errand' then
    if r.target_type <> 'errand' then
      raise exception 'That report is not about an errand' using errcode = '22023';
    end if;
    delete from public.errands where id = r.target_id;
    perform public.log_admin_action('errand_removed', r.target_id, p_note);

  elsif p_action = 'suspend_user' then
    if offender is null then
      raise exception 'Could not determine who to suspend' using errcode = 'P0002';
    end if;
    update public.profiles
    set is_suspended = true, suspended_reason = coalesce(p_note, r.reason::text)
    where id = offender;

    perform public.push_notification(
      offender, 'account_update', 'Your account has been suspended',
      coalesce(p_note, 'Contact support if you believe this is a mistake.'),
      jsonb_build_object('report_id', r.id)
    );
    perform public.log_admin_action('user_suspended', offender, p_note);

  elsif p_action = 'warn' and offender is not null then
    perform public.push_notification(
      offender, 'account_update', 'A warning about your account',
      coalesce(p_note, 'Please review the Errands community rules.'),
      jsonb_build_object('report_id', r.id)
    );
  end if;

  update public.reports
  set status = case when p_action = 'dismiss' then 'dismissed' else 'resolved' end,
      resolved_by = auth.uid(),
      resolved_at = now(),
      resolution_note = p_note
  where id = p_report_id
  returning * into r;

  perform public.log_admin_action(
    'report_resolved', r.id, p_note,
    jsonb_build_object('action', p_action, 'reason', r.reason)
  );

  return r;
end;
$$;

/** Suspend or reinstate an account directly, outside a report. */
create or replace function public.admin_set_suspended(
  p_user_id uuid,
  p_suspended boolean,
  p_reason text default null
) returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  if not public.is_admin() then
    raise exception 'Admin privileges required' using errcode = '42501';
  end if;

  update public.profiles
  set is_suspended = p_suspended,
      suspended_reason = case when p_suspended then p_reason else null end
  where id = p_user_id;

  perform public.push_notification(
    p_user_id, 'account_update',
    case when p_suspended then 'Your account has been suspended'
         else 'Your account has been reinstated' end,
    p_reason, '{}'::jsonb
  );

  perform public.log_admin_action(
    case when p_suspended then 'user_suspended' else 'user_reinstated' end,
    p_user_id, p_reason
  );
end;
$$;

/* -------------------------------------------------------------------------- */
/* 4. Listings                                                                 */
/* -------------------------------------------------------------------------- */

/**
 * Reports with the reporter's name and a readable summary of the target, so
 * the queue does not need a round trip per row.
 */
create or replace function public.admin_list_reports(
  p_status report_status default 'open',
  p_limit integer default 50
) returns table (
  id uuid,
  reason report_reason,
  details text,
  status report_status,
  target_type report_target,
  target_id uuid,
  target_label text,
  reporter_id uuid,
  reporter_name text,
  created_at timestamptz
)
language plpgsql
security definer
set search_path = public
as $$
begin
  if not public.is_admin() then
    raise exception 'Admin privileges required' using errcode = '42501';
  end if;

  return query
    select
      r.id, r.reason, r.details, r.status, r.target_type, r.target_id,
      case r.target_type
        when 'errand' then (select e.title from public.errands e where e.id = r.target_id)
        when 'user'   then (select p.full_name from public.profiles p where p.id = r.target_id)
        when 'message' then (select left(coalesce(m.body, 'Photo'), 80) from public.messages m where m.id = r.target_id)
        when 'review' then (select left(coalesce(rt.review, ''), 80) from public.ratings rt where rt.id = r.target_id)
      end as target_label,
      r.reporter_id,
      (select p.full_name from public.profiles p where p.id = r.reporter_id) as reporter_name,
      r.created_at
    from public.reports r
    where r.status = p_status
    order by r.created_at asc
    limit greatest(1, least(coalesce(p_limit, 50), 200));
end;
$$;

/** Users for the admin console, including the columns normal users cannot see. */
create or replace function public.admin_list_users(
  p_search text default null,
  p_limit integer default 50
) returns table (
  id uuid,
  full_name text,
  email text,
  phone text,
  city text,
  role platform_role,
  verification_status verification_status,
  is_suspended boolean,
  suspended_reason text,
  rating_avg numeric,
  rating_count integer,
  errands_posted integer,
  jobs_completed integer,
  open_reports bigint,
  created_at timestamptz
)
language plpgsql
security definer
set search_path = public
as $$
begin
  if not public.is_admin() then
    raise exception 'Admin privileges required' using errcode = '42501';
  end if;

  return query
    select
      p.id, p.full_name, p.email, p.phone, p.city, p.role, p.verification_status,
      p.is_suspended, p.suspended_reason, p.rating_avg, p.rating_count,
      p.errands_posted, p.jobs_completed,
      (select count(*) from public.reports rp
        where rp.target_type = 'user' and rp.target_id = p.id and rp.status = 'open') as open_reports,
      p.created_at
    from public.profiles p
    where p_search is null or btrim(p_search) = ''
       or p.full_name ilike '%' || p_search || '%'
       or p.email ilike '%' || p_search || '%'
       or p.phone ilike '%' || p_search || '%'
    order by p.created_at desc
    limit greatest(1, least(coalesce(p_limit, 50), 200));
end;
$$;

/** Pending verification requests with the applicant attached. */
create or replace function public.admin_list_verifications(
  p_status verification_status default 'pending'
) returns table (
  id uuid,
  user_id uuid,
  full_name text,
  document_type text,
  document_path text,
  selfie_path text,
  status verification_status,
  created_at timestamptz
)
language plpgsql
security definer
set search_path = public
as $$
begin
  if not public.is_admin() then
    raise exception 'Admin privileges required' using errcode = '42501';
  end if;

  return query
    select v.id, v.user_id, p.full_name, v.document_type, v.document_path,
           v.selfie_path, v.status, v.created_at
    from public.verification_requests v
    join public.profiles p on p.id = v.user_id
    where v.status = p_status
    order by v.created_at asc;
end;
$$;

/* -------------------------------------------------------------------------- */
/* 5. Appointing an administrator                                              */
/* -------------------------------------------------------------------------- */
--
-- There is no in-app path for this, by design. Run it here, in the SQL editor
-- (the trigger above rejects the same statement if it arrives through the API).
--
--   1. The person registers normally in the app.
--   2. Find them:
--        select id, full_name, email from public.profiles order by created_at desc;
--   3. Promote them:
--        update public.profiles set role = 'admin' where id = '<their-user-id>';
--
-- Roles:
--   'user'      — ordinary account
--   'moderator' — same console access as admin in this build
--   'admin'     — full access
--
-- To revoke:
--   update public.profiles set role = 'user' where id = '<their-user-id>';
--
-- Verify who currently has access:
--   select id, full_name, email, role from public.profiles where role <> 'user';
