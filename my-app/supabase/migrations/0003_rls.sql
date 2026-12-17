-- ============================================================================
-- ERRANDS — 0003_rls.sql
-- Row Level Security, column privileges and the RPCs that replace the writes
-- those privileges take away.
-- ============================================================================

alter table public.profiles              enable row level security;
alter table public.worker_profiles       enable row level security;
alter table public.categories            enable row level security;
alter table public.user_skills           enable row level security;
alter table public.errands               enable row level security;
alter table public.errand_images         enable row level security;
alter table public.applications          enable row level security;
alter table public.jobs                  enable row level security;
alter table public.job_events            enable row level security;
alter table public.conversations         enable row level security;
alter table public.conversation_members  enable row level security;
alter table public.messages              enable row level security;
alter table public.saved_errands         enable row level security;
alter table public.ratings               enable row level security;
alter table public.notifications         enable row level security;
alter table public.push_tokens           enable row level security;
alter table public.payments              enable row level security;
alter table public.reports               enable row level security;
alter table public.verification_requests enable row level security;

-- ----------------------------------------------------------------------------
-- Recursion breakers
--
-- Any policy that needs to look at another table must do it through a SECURITY
-- DEFINER function. A plain subquery would itself be filtered by that table's
-- policy, and where two tables refer to each other — errands asking about
-- applications while applications asks about errands — Postgres recurses until
-- it aborts with "infinite recursion detected in policy".
--
-- These run as the owner, so their reads skip RLS, and each answers only a
-- yes/no question about the current caller. Nothing is widened.
-- ----------------------------------------------------------------------------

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

-- ----------------------------------------------------------------------------
-- profiles
-- ----------------------------------------------------------------------------

drop policy if exists profiles_select_all on public.profiles;
create policy profiles_select_all on public.profiles
  for select to authenticated
  using (true);

drop policy if exists profiles_insert_self on public.profiles;
create policy profiles_insert_self on public.profiles
  for insert to authenticated
  with check (id = auth.uid());

drop policy if exists profiles_update_self on public.profiles;
create policy profiles_update_self on public.profiles
  for update to authenticated
  using (id = auth.uid() or public.is_admin())
  with check (id = auth.uid() or public.is_admin());

-- Contact details and moderation flags are not part of the public row. Column
-- privileges do what RLS cannot: hide individual columns.
--
-- Revoked from anon as well as authenticated. Today no policy lets anon read
-- profiles at all, so this changes nothing — but it means a future anon-facing
-- policy (a public worker directory, a web landing page) cannot accidentally
-- start handing out phone numbers and email addresses.
revoke select (phone, email) on public.profiles from authenticated, anon;
revoke update (
  role, verification_status, rating_avg, rating_count,
  errands_posted, jobs_completed, is_suspended, suspended_reason
) on public.profiles from authenticated;

-- Self-service read of the caller's own complete row.
create or replace function public.my_profile()
returns public.profiles
language sql
stable
security definer
set search_path = public
as $$
  select * from public.profiles where id = auth.uid();
$$;

-- Counterparties on a shared job or conversation may see each other's contacts.
create or replace function public.contact_info(p_user_id uuid)
returns table (phone text, email text)
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  me uuid := auth.uid();
begin
  if me is null then
    raise exception 'Not authenticated' using errcode = '42501';
  end if;

  if me <> p_user_id
     and not public.is_admin()
     and not exists (
       select 1 from public.jobs j
       where (j.client_id = me and j.worker_id = p_user_id)
          or (j.worker_id = me and j.client_id = p_user_id)
     )
     and not exists (
       select 1
       from public.conversation_members a
       join public.conversation_members b on b.conversation_id = a.conversation_id
       where a.user_id = me and b.user_id = p_user_id
     )
  then
    raise exception 'Not allowed to view these contact details' using errcode = '42501';
  end if;

  return query
    select p.phone, p.email from public.profiles p where p.id = p_user_id;
end;
$$;

-- ----------------------------------------------------------------------------
-- worker_profiles / user_skills / categories
-- ----------------------------------------------------------------------------

drop policy if exists worker_profiles_select_all on public.worker_profiles;
create policy worker_profiles_select_all on public.worker_profiles
  for select to authenticated using (true);

drop policy if exists worker_profiles_write_self on public.worker_profiles;
create policy worker_profiles_write_self on public.worker_profiles
  for all to authenticated
  using (user_id = auth.uid() or public.is_admin())
  with check (user_id = auth.uid() or public.is_admin());

revoke update (completed_jobs, response_rate) on public.worker_profiles from authenticated;

drop policy if exists user_skills_select_all on public.user_skills;
create policy user_skills_select_all on public.user_skills
  for select to authenticated using (true);

drop policy if exists user_skills_write_self on public.user_skills;
create policy user_skills_write_self on public.user_skills
  for all to authenticated
  using (user_id = auth.uid())
  with check (user_id = auth.uid());

drop policy if exists categories_select_all on public.categories;
create policy categories_select_all on public.categories
  for select to authenticated, anon using (true);

drop policy if exists categories_admin_write on public.categories;
create policy categories_admin_write on public.categories
  for all to authenticated
  using (public.is_admin()) with check (public.is_admin());

-- ----------------------------------------------------------------------------
-- errands / errand_images
-- ----------------------------------------------------------------------------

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

drop policy if exists errands_update_own on public.errands;
create policy errands_update_own on public.errands
  for update to authenticated
  using (client_id = auth.uid() or public.is_admin())
  with check (client_id = auth.uid() or public.is_admin());

drop policy if exists errands_delete_own on public.errands;
create policy errands_delete_own on public.errands
  for delete to authenticated
  using ((client_id = auth.uid() and status in ('posted', 'applications')) or public.is_admin());

-- Lifecycle columns are owned by the state machine, not by the client.
revoke update (
  status, client_id, applications_count, views_count, published_at, cancelled_at
) on public.errands from authenticated;

create or replace function public.cancel_errand(p_errand_id uuid, p_reason text default null)
returns public.errands
language plpgsql
security definer
set search_path = public
as $$
declare
  e public.errands;
begin
  select * into e from public.errands where id = p_errand_id for update;
  if not found then
    raise exception 'Errand not found' using errcode = 'P0002';
  end if;
  if e.client_id <> auth.uid() and not public.is_admin() then
    raise exception 'Only the owner can cancel this errand' using errcode = '42501';
  end if;
  if e.status in ('confirmed', 'rated', 'cancelled') then
    raise exception 'This errand can no longer be cancelled' using errcode = '23514';
  end if;

  update public.jobs set status = 'cancelled', cancelled_at = now(), cancelled_reason = p_reason
  where errand_id = p_errand_id and status not in ('confirmed', 'rated', 'cancelled');

  update public.applications set status = 'rejected'
  where errand_id = p_errand_id and status = 'pending';

  update public.errands
  set status = 'cancelled', cancelled_at = now()
  where id = p_errand_id
  returning * into e;

  return e;
end;
$$;

drop policy if exists errand_images_select on public.errand_images;
create policy errand_images_select on public.errand_images
  for select to authenticated
  using (public.can_see_errand(errand_id));

drop policy if exists errand_images_write_owner on public.errand_images;
create policy errand_images_write_owner on public.errand_images
  for all to authenticated
  using (public.owns_errand(errand_id))
  with check (public.owns_errand(errand_id));

-- ----------------------------------------------------------------------------
-- applications
-- ----------------------------------------------------------------------------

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

drop policy if exists applications_update_worker on public.applications;
create policy applications_update_worker on public.applications
  for update to authenticated
  using (worker_id = auth.uid() and status = 'pending')
  with check (worker_id = auth.uid());

revoke update (status, errand_id, worker_id) on public.applications from authenticated;

create or replace function public.withdraw_application(p_application_id uuid)
returns public.applications
language plpgsql
security definer
set search_path = public
as $$
declare
  a public.applications;
begin
  select * into a from public.applications where id = p_application_id for update;
  if not found then
    raise exception 'Application not found' using errcode = 'P0002';
  end if;
  if a.worker_id <> auth.uid() then
    raise exception 'Not your application' using errcode = '42501';
  end if;
  if a.status <> 'pending' then
    raise exception 'Only pending applications can be withdrawn' using errcode = '23514';
  end if;

  update public.applications set status = 'withdrawn' where id = p_application_id
  returning * into a;
  return a;
end;
$$;

-- ----------------------------------------------------------------------------
-- jobs / job_events — read-only to clients; writes go through
-- transition_job_status() and accept_application().
-- ----------------------------------------------------------------------------

drop policy if exists jobs_select_participants on public.jobs;
create policy jobs_select_participants on public.jobs
  for select to authenticated
  using (client_id = auth.uid() or worker_id = auth.uid() or public.is_admin());

drop policy if exists jobs_admin_write on public.jobs;
create policy jobs_admin_write on public.jobs
  for all to authenticated
  using (public.is_admin()) with check (public.is_admin());

drop policy if exists job_events_select_participants on public.job_events;
create policy job_events_select_participants on public.job_events
  for select to authenticated
  using (exists (
    select 1 from public.jobs j
    where j.id = job_id and (j.client_id = auth.uid() or j.worker_id = auth.uid() or public.is_admin())
  ));

-- ----------------------------------------------------------------------------
-- conversations / members / messages
-- ----------------------------------------------------------------------------

-- SECURITY DEFINER lookup avoids the recursive policy problem where the
-- conversation_members policy would need to query conversation_members.
create or replace function public.is_conversation_member(p_conversation_id uuid, p_user_id uuid default auth.uid())
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1 from public.conversation_members m
    where m.conversation_id = p_conversation_id and m.user_id = p_user_id
  );
$$;

drop policy if exists conversations_select_members on public.conversations;
create policy conversations_select_members on public.conversations
  for select to authenticated
  using (public.is_conversation_member(id) or public.is_admin());

drop policy if exists conversation_members_select on public.conversation_members;
create policy conversation_members_select on public.conversation_members
  for select to authenticated
  using (public.is_conversation_member(conversation_id) or public.is_admin());

drop policy if exists conversation_members_update_self on public.conversation_members;
create policy conversation_members_update_self on public.conversation_members
  for update to authenticated
  using (user_id = auth.uid()) with check (user_id = auth.uid());

drop policy if exists messages_select_members on public.messages;
create policy messages_select_members on public.messages
  for select to authenticated
  using (public.is_conversation_member(conversation_id) or public.is_admin());

drop policy if exists messages_insert_members on public.messages;
create policy messages_insert_members on public.messages
  for insert to authenticated
  with check (
    sender_id = auth.uid()
    and type <> 'system'
    and public.is_conversation_member(conversation_id)
    and not public.account_is_suspended()
  );

drop policy if exists messages_update_own on public.messages;
create policy messages_update_own on public.messages
  for update to authenticated
  using (sender_id = auth.uid()) with check (sender_id = auth.uid());

revoke update (conversation_id, sender_id, type, created_at) on public.messages from authenticated;

-- ----------------------------------------------------------------------------
-- saved_errands
-- ----------------------------------------------------------------------------

drop policy if exists saved_errands_own on public.saved_errands;
create policy saved_errands_own on public.saved_errands
  for all to authenticated
  using (user_id = auth.uid()) with check (user_id = auth.uid());

-- ----------------------------------------------------------------------------
-- ratings — inserted only through submit_rating()
-- ----------------------------------------------------------------------------

drop policy if exists ratings_select_all on public.ratings;
create policy ratings_select_all on public.ratings
  for select to authenticated using (true);

drop policy if exists ratings_admin_write on public.ratings;
create policy ratings_admin_write on public.ratings
  for all to authenticated
  using (public.is_admin()) with check (public.is_admin());

-- ----------------------------------------------------------------------------
-- notifications / push tokens
-- ----------------------------------------------------------------------------

drop policy if exists notifications_select_own on public.notifications;
create policy notifications_select_own on public.notifications
  for select to authenticated using (user_id = auth.uid());

drop policy if exists notifications_update_own on public.notifications;
create policy notifications_update_own on public.notifications
  for update to authenticated
  using (user_id = auth.uid()) with check (user_id = auth.uid());

drop policy if exists notifications_delete_own on public.notifications;
create policy notifications_delete_own on public.notifications
  for delete to authenticated using (user_id = auth.uid());

drop policy if exists push_tokens_own on public.push_tokens;
create policy push_tokens_own on public.push_tokens
  for all to authenticated
  using (user_id = auth.uid()) with check (user_id = auth.uid());

-- ----------------------------------------------------------------------------
-- payments — visible to the two parties, written only by trusted code
-- ----------------------------------------------------------------------------

drop policy if exists payments_select_parties on public.payments;
create policy payments_select_parties on public.payments
  for select to authenticated
  using (client_id = auth.uid() or worker_id = auth.uid() or public.is_admin());

drop policy if exists payments_admin_write on public.payments;
create policy payments_admin_write on public.payments
  for all to authenticated
  using (public.is_admin()) with check (public.is_admin());

-- Creates the ledger row a provider adapter (or Edge Function) later settles.
create or replace function public.create_payment_intent(
  p_job_id uuid,
  p_method payment_method,
  p_provider text default 'mock',
  p_amount numeric default null
) returns public.payments
language plpgsql
security definer
set search_path = public
as $$
declare
  j public.jobs;
  p public.payments;
begin
  select * into j from public.jobs where id = p_job_id;
  if not found then
    raise exception 'Job not found' using errcode = 'P0002';
  end if;
  if j.client_id <> auth.uid() then
    raise exception 'Only the client can pay for this job' using errcode = '42501';
  end if;
  if coalesce(p_amount, j.agreed_price) is null then
    raise exception 'No amount agreed for this job' using errcode = '23514';
  end if;

  insert into public.payments (job_id, client_id, worker_id, amount, currency, provider, method)
  values (
    j.id, j.client_id, j.worker_id,
    coalesce(p_amount, j.agreed_price), j.currency, p_provider, p_method
  )
  returning * into p;

  return p;
end;
$$;

-- ----------------------------------------------------------------------------
-- reports / verification requests
-- ----------------------------------------------------------------------------

drop policy if exists reports_insert_self on public.reports;
create policy reports_insert_self on public.reports
  for insert to authenticated with check (reporter_id = auth.uid());

drop policy if exists reports_select_own on public.reports;
create policy reports_select_own on public.reports
  for select to authenticated
  using (reporter_id = auth.uid() or public.is_admin());

drop policy if exists reports_admin_update on public.reports;
create policy reports_admin_update on public.reports
  for update to authenticated
  using (public.is_admin()) with check (public.is_admin());

drop policy if exists verification_select_own on public.verification_requests;
create policy verification_select_own on public.verification_requests
  for select to authenticated
  using (user_id = auth.uid() or public.is_admin());

drop policy if exists verification_insert_own on public.verification_requests;
create policy verification_insert_own on public.verification_requests
  for insert to authenticated
  with check (user_id = auth.uid() and status = 'pending');

drop policy if exists verification_admin_update on public.verification_requests;
create policy verification_admin_update on public.verification_requests
  for update to authenticated
  using (public.is_admin()) with check (public.is_admin());

-- Verification is granted by staff, never self-asserted.
create or replace function public.admin_review_verification(
  p_request_id uuid,
  p_status verification_status,
  p_notes text default null
) returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  target uuid;
begin
  if not public.is_admin() then
    raise exception 'Admin privileges required' using errcode = '42501';
  end if;
  if p_status not in ('verified', 'rejected', 'pending') then
    raise exception 'Invalid verification status' using errcode = '23514';
  end if;

  update public.verification_requests
  set status = p_status, reviewer_id = auth.uid(), reviewed_at = now(), notes = p_notes
  where id = p_request_id
  returning user_id into target;

  if target is null then
    raise exception 'Verification request not found' using errcode = 'P0002';
  end if;

  update public.profiles set verification_status = p_status where id = target;

  perform public.push_notification(
    target, 'account_update',
    case p_status when 'verified' then 'You are now verified' else 'Verification update' end,
    p_notes, jsonb_build_object('status', p_status)
  );
end;
$$;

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
  set is_suspended = p_suspended, suspended_reason = case when p_suspended then p_reason else null end
  where id = p_user_id;
end;
$$;

-- ----------------------------------------------------------------------------
-- Realtime
-- ----------------------------------------------------------------------------

do $$ begin
  alter publication supabase_realtime add table public.messages;
exception when duplicate_object then null; end $$;

do $$ begin
  alter publication supabase_realtime add table public.notifications;
exception when duplicate_object then null; end $$;

do $$ begin
  alter publication supabase_realtime add table public.applications;
exception when duplicate_object then null; end $$;

do $$ begin
  alter publication supabase_realtime add table public.jobs;
exception when duplicate_object then null; end $$;

do $$ begin
  alter publication supabase_realtime add table public.conversations;
exception when duplicate_object then null; end $$;
