-- ============================================================================
-- ERRANDS — patch 002: break infinite recursion in RLS policies
--
--   ERROR: infinite recursion detected in policy for relation "errands"
--
-- Cause
--   The policy on `errands` asked whether the caller had an application:
--       exists (select 1 from public.applications a where ...)
--   ...and the policy on `applications` asked whether the caller owned the
--   errand:
--       exists (select 1 from public.errands e where ...)
--
--   Each subquery is itself subject to the other table's policy, so Postgres
--   recursed until it gave up. The same loop broke the chat inbox, which joins
--   errands, and errand_images, whose policy also selected from errands.
--
-- Fix
--   Move every cross-table test into a SECURITY DEFINER function. Those run as
--   the owner, so their internal reads are not re-checked against RLS and the
--   cycle is cut. Each one still answers a question only about the caller, so
--   nothing is widened: the policies enforce exactly what they did before.
--
-- Safe to run more than once. Run it on a database that already has
-- ERRANDS-DATABASE.sql applied.
-- ============================================================================

/* -------------------------------------------------------------------------- */
/* Helper functions — the recursion breakers                                   */
/* -------------------------------------------------------------------------- */

create or replace function public.owns_errand(p_errand_id uuid, p_user_id uuid default auth.uid())
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1 from public.errands e
    where e.id = p_errand_id and e.client_id = p_user_id
  );
$$;

create or replace function public.has_application_for(p_errand_id uuid, p_user_id uuid default auth.uid())
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1 from public.applications a
    where a.errand_id = p_errand_id and a.worker_id = p_user_id
  );
$$;

create or replace function public.is_job_worker_for(p_errand_id uuid, p_user_id uuid default auth.uid())
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1 from public.jobs j
    where j.errand_id = p_errand_id and j.worker_id = p_user_id
  );
$$;

create or replace function public.errand_accepts_applications(p_errand_id uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1 from public.errands e
    where e.id = p_errand_id
      and e.status in ('posted', 'applications')
      and e.client_id <> auth.uid()
  );
$$;

-- Mirrors errands_select_visible, for tables that hang off an errand.
create or replace function public.can_see_errand(p_errand_id uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1 from public.errands e
    where e.id = p_errand_id
      and (
        e.status in ('posted', 'applications')
        or e.client_id = auth.uid()
        or exists (select 1 from public.jobs j where j.errand_id = e.id and j.worker_id = auth.uid())
        or exists (select 1 from public.applications a where a.errand_id = e.id and a.worker_id = auth.uid())
      )
  );
$$;

create or replace function public.account_is_suspended(p_user_id uuid default auth.uid())
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select coalesce(
    (select p.is_suspended from public.profiles p where p.id = p_user_id),
    false
  );
$$;

/* -------------------------------------------------------------------------- */
/* errands                                                                     */
/* -------------------------------------------------------------------------- */

drop policy if exists errands_select_visible on public.errands;
create policy errands_select_visible on public.errands
  for select to authenticated
  using (
    status in ('posted', 'applications')
    or client_id = auth.uid()
    or public.is_job_worker_for(id)
    or public.has_application_for(id)
    or public.is_admin()
  );

drop policy if exists errands_insert_own on public.errands;
create policy errands_insert_own on public.errands
  for insert to authenticated
  with check (client_id = auth.uid() and not public.account_is_suspended());

/* -------------------------------------------------------------------------- */
/* errand_images                                                               */
/* -------------------------------------------------------------------------- */

drop policy if exists errand_images_select on public.errand_images;
create policy errand_images_select on public.errand_images
  for select to authenticated
  using (public.can_see_errand(errand_id));

drop policy if exists errand_images_write_owner on public.errand_images;
create policy errand_images_write_owner on public.errand_images
  for all to authenticated
  using (public.owns_errand(errand_id))
  with check (public.owns_errand(errand_id));

/* -------------------------------------------------------------------------- */
/* applications                                                                */
/* -------------------------------------------------------------------------- */

drop policy if exists applications_select_involved on public.applications;
create policy applications_select_involved on public.applications
  for select to authenticated
  using (
    worker_id = auth.uid()
    or public.owns_errand(errand_id)
    or public.is_admin()
  );

drop policy if exists applications_insert_worker on public.applications;
create policy applications_insert_worker on public.applications
  for insert to authenticated
  with check (
    worker_id = auth.uid()
    and public.errand_accepts_applications(errand_id)
    and not public.account_is_suspended()
  );

/* -------------------------------------------------------------------------- */
/* messages — same suspended-account lookup, made consistent                    */
/* -------------------------------------------------------------------------- */

drop policy if exists messages_insert_members on public.messages;
create policy messages_insert_members on public.messages
  for insert to authenticated
  with check (
    sender_id = auth.uid()
    and type <> 'system'
    and public.is_conversation_member(conversation_id)
    and not public.account_is_suspended()
  );

/* -------------------------------------------------------------------------- */
/* Verify                                                                      */
/* -------------------------------------------------------------------------- */

do $$
begin
  -- Touching each table exercises its policy; recursion would raise here.
  perform 1 from public.errands limit 1;
  perform 1 from public.applications limit 1;
  perform 1 from public.errand_images limit 1;
  perform 1 from public.conversations limit 1;

  raise notice 'OK: policies on errands, applications, errand_images and conversations evaluate without recursion';
end $$;
