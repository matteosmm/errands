-- ============================================================================
-- ERRANDS — 0002_functions_triggers.sql
-- Business logic that must not be trusted to the client: the job state machine,
-- application acceptance, counters, conversations, ratings and search.
-- ============================================================================

-- ----------------------------------------------------------------------------
-- New auth user -> profile row
-- ----------------------------------------------------------------------------

create or replace function public.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  insert into public.profiles (id, full_name, email, phone, avatar_url)
  values (
    new.id,
    coalesce(new.raw_user_meta_data ->> 'full_name', ''),
    new.email,
    coalesce(new.raw_user_meta_data ->> 'phone', new.phone),
    new.raw_user_meta_data ->> 'avatar_url'
  )
  on conflict (id) do nothing;
  return new;
end;
$$;

drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function public.handle_new_user();

-- ----------------------------------------------------------------------------
-- Counters
-- ----------------------------------------------------------------------------

create or replace function public.sync_application_counters()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  target_errand uuid := coalesce(new.errand_id, old.errand_id);
  pending_count integer;
begin
  select count(*) into pending_count
  from public.applications
  where errand_id = target_errand and status = 'pending';

  update public.errands e
  set applications_count = pending_count,
      status = case
        when e.status = 'posted' and pending_count > 0 then 'applications'
        when e.status = 'applications' and pending_count = 0 then 'posted'
        else e.status
      end
  where e.id = target_errand;

  return null;
end;
$$;

drop trigger if exists applications_sync_counters on public.applications;
create trigger applications_sync_counters
  after insert or update of status or delete on public.applications
  for each row execute function public.sync_application_counters();

create or replace function public.increment_errands_posted()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  update public.profiles
  set errands_posted = errands_posted + 1
  where id = new.client_id;
  return new;
end;
$$;

drop trigger if exists errands_increment_posted on public.errands;
create trigger errands_increment_posted
  after insert on public.errands
  for each row execute function public.increment_errands_posted();

-- ----------------------------------------------------------------------------
-- Notification helper
-- ----------------------------------------------------------------------------

create or replace function public.push_notification(
  p_user_id uuid,
  p_type notification_type,
  p_title text,
  p_body text default null,
  p_data jsonb default '{}'::jsonb
) returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare
  new_id uuid;
begin
  insert into public.notifications (user_id, type, title, body, data)
  values (p_user_id, p_type, p_title, p_body, coalesce(p_data, '{}'::jsonb))
  returning id into new_id;
  return new_id;
end;
$$;

-- ----------------------------------------------------------------------------
-- Conversations
-- ----------------------------------------------------------------------------

create or replace function public.touch_conversation()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  update public.conversations
  set last_message_at = new.created_at,
      last_message_preview = case
        when new.type = 'image' then 'Photo'
        else left(coalesce(new.body, ''), 140)
      end
  where id = new.conversation_id;
  return new;
end;
$$;

drop trigger if exists messages_touch_conversation on public.messages;
create trigger messages_touch_conversation
  after insert on public.messages
  for each row execute function public.touch_conversation();

-- Returns the conversation between the caller and another user about an errand,
-- creating it (and both memberships) on first use.
create or replace function public.get_or_create_conversation(
  p_errand_id uuid,
  p_other_user_id uuid
) returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare
  me uuid := auth.uid();
  conv_id uuid;
begin
  if me is null then
    raise exception 'Not authenticated' using errcode = '42501';
  end if;
  if me = p_other_user_id then
    raise exception 'Cannot start a conversation with yourself' using errcode = '22023';
  end if;
  if not exists (select 1 from public.errands where id = p_errand_id) then
    raise exception 'Errand not found' using errcode = 'P0002';
  end if;

  select c.id into conv_id
  from public.conversations c
  join public.conversation_members m1 on m1.conversation_id = c.id and m1.user_id = me
  join public.conversation_members m2 on m2.conversation_id = c.id and m2.user_id = p_other_user_id
  where c.errand_id = p_errand_id
  limit 1;

  if conv_id is not null then
    return conv_id;
  end if;

  insert into public.conversations (errand_id, created_by)
  values (p_errand_id, me)
  returning id into conv_id;

  insert into public.conversation_members (conversation_id, user_id)
  values (conv_id, me), (conv_id, p_other_user_id)
  on conflict do nothing;

  return conv_id;
end;
$$;

create or replace function public.mark_conversation_read(p_conversation_id uuid)
returns void
language sql
security definer
set search_path = public
as $$
  update public.conversation_members
  set last_read_at = now()
  where conversation_id = p_conversation_id and user_id = auth.uid();
$$;

-- ----------------------------------------------------------------------------
-- Job state machine
-- ----------------------------------------------------------------------------

create or replace function public.is_valid_job_transition(
  p_from job_status,
  p_to job_status
) returns boolean
language sql
immutable
parallel safe
as $$
  select case p_from
    when 'posted'          then p_to in ('applications', 'cancelled', 'expired')
    when 'applications'    then p_to in ('posted', 'worker_selected', 'cancelled', 'expired')
    when 'worker_selected' then p_to in ('accepted', 'cancelled')
    when 'accepted'        then p_to in ('in_progress', 'cancelled')
    when 'in_progress'     then p_to in ('completed', 'cancelled')
    when 'completed'       then p_to in ('confirmed', 'in_progress')
    when 'confirmed'       then p_to in ('rated')
    else false
  end;
$$;

-- Guards direct UPDATEs on jobs so a compromised client cannot skip states.
create or replace function public.enforce_job_transition()
returns trigger
language plpgsql
as $$
begin
  if new.status is distinct from old.status
     and not public.is_valid_job_transition(old.status, new.status) then
    raise exception 'Illegal job transition % -> %', old.status, new.status
      using errcode = '23514';
  end if;
  return new;
end;
$$;

drop trigger if exists jobs_enforce_transition on public.jobs;
create trigger jobs_enforce_transition
  before update on public.jobs
  for each row execute function public.enforce_job_transition();

-- Keeps the parent errand's status in step with its job.
create or replace function public.mirror_errand_status()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if new.status is distinct from old.status then
    update public.errands set status = new.status where id = new.errand_id;

    insert into public.job_events (job_id, actor_id, from_status, to_status)
    values (new.id, auth.uid(), old.status, new.status);
  end if;
  return new;
end;
$$;

drop trigger if exists jobs_mirror_errand_status on public.jobs;
create trigger jobs_mirror_errand_status
  after update on public.jobs
  for each row execute function public.mirror_errand_status();

-- The only sanctioned way for the app to move a job forward. Validates both the
-- transition itself and whether the caller is allowed to make it.
create or replace function public.transition_job_status(
  p_job_id uuid,
  p_to job_status,
  p_note text default null
) returns public.jobs
language plpgsql
security definer
set search_path = public
as $$
declare
  me uuid := auth.uid();
  j public.jobs;
  actor_ok boolean;
  other_party uuid;
begin
  if me is null then
    raise exception 'Not authenticated' using errcode = '42501';
  end if;

  select * into j from public.jobs where id = p_job_id for update;
  if not found then
    raise exception 'Job not found' using errcode = 'P0002';
  end if;

  if me <> j.client_id and me <> j.worker_id then
    raise exception 'Not a participant of this job' using errcode = '42501';
  end if;

  if not public.is_valid_job_transition(j.status, p_to) then
    raise exception 'Illegal job transition % -> %', j.status, p_to using errcode = '23514';
  end if;

  actor_ok := case p_to
    when 'accepted'    then me = j.worker_id
    when 'in_progress' then me = j.worker_id
    when 'completed'   then me = j.worker_id
    when 'confirmed'   then me = j.client_id
    when 'cancelled'   then me in (j.client_id, j.worker_id)
    else false
  end;

  if not actor_ok then
    raise exception 'You are not allowed to move this job to %', p_to using errcode = '42501';
  end if;

  update public.jobs
  set status = p_to,
      accepted_at  = case when p_to = 'accepted'    then now() else accepted_at end,
      started_at   = case when p_to = 'in_progress' then now() else started_at end,
      completed_at = case when p_to = 'completed'   then now() else completed_at end,
      confirmed_at = case when p_to = 'confirmed'   then now() else confirmed_at end,
      cancelled_at = case when p_to = 'cancelled'   then now() else cancelled_at end,
      cancelled_reason = case when p_to = 'cancelled' then p_note else cancelled_reason end
  where id = p_job_id
  returning * into j;

  other_party := case when me = j.client_id then j.worker_id else j.client_id end;

  perform public.push_notification(
    other_party,
    case p_to
      when 'in_progress' then 'job_started'::notification_type
      when 'completed'   then 'job_completed'::notification_type
      when 'confirmed'   then 'job_confirmed'::notification_type
      else 'system'::notification_type
    end,
    case p_to
      when 'accepted'    then 'Job accepted'
      when 'in_progress' then 'Work has started'
      when 'completed'   then 'Job marked as completed'
      when 'confirmed'   then 'Completion confirmed'
      when 'cancelled'   then 'Job cancelled'
      else 'Job updated'
    end,
    p_note,
    jsonb_build_object('job_id', j.id, 'errand_id', j.errand_id, 'status', p_to)
  );

  if p_to = 'confirmed' then
    update public.profiles set jobs_completed = jobs_completed + 1 where id = j.worker_id;
    update public.worker_profiles set completed_jobs = completed_jobs + 1 where user_id = j.worker_id;
  end if;

  return j;
end;
$$;

-- ----------------------------------------------------------------------------
-- Accepting an application: creates the job, closes rival applications, opens
-- the conversation and notifies everyone. All-or-nothing.
-- ----------------------------------------------------------------------------

create or replace function public.accept_application(p_application_id uuid)
returns public.jobs
language plpgsql
security definer
set search_path = public
as $$
declare
  me uuid := auth.uid();
  app public.applications;
  errand public.errands;
  new_job public.jobs;
  conv_id uuid;
  rejected record;
begin
  if me is null then
    raise exception 'Not authenticated' using errcode = '42501';
  end if;

  select * into app from public.applications where id = p_application_id for update;
  if not found then
    raise exception 'Application not found' using errcode = 'P0002';
  end if;

  select * into errand from public.errands where id = app.errand_id for update;
  if errand.client_id <> me then
    raise exception 'Only the errand owner can accept applications' using errcode = '42501';
  end if;
  if errand.status not in ('posted', 'applications') then
    raise exception 'This errand is no longer accepting workers' using errcode = '23514';
  end if;
  if app.status <> 'pending' then
    raise exception 'Application is not pending' using errcode = '23514';
  end if;

  update public.applications set status = 'accepted' where id = app.id;

  insert into public.jobs (errand_id, application_id, client_id, worker_id, agreed_price, currency)
  values (
    errand.id,
    app.id,
    errand.client_id,
    app.worker_id,
    coalesce(app.proposed_price, errand.budget_amount),
    errand.currency
  )
  returning * into new_job;

  update public.errands set status = 'worker_selected' where id = errand.id;

  insert into public.job_events (job_id, actor_id, from_status, to_status, note)
  values (new_job.id, me, errand.status, 'worker_selected', 'Worker selected');

  for rejected in
    update public.applications
    set status = 'rejected'
    where errand_id = errand.id and id <> app.id and status = 'pending'
    returning worker_id
  loop
    perform public.push_notification(
      rejected.worker_id,
      'application_rejected',
      'Application not selected',
      errand.title,
      jsonb_build_object('errand_id', errand.id)
    );
  end loop;

  select c.id into conv_id
  from public.conversations c
  join public.conversation_members m1 on m1.conversation_id = c.id and m1.user_id = errand.client_id
  join public.conversation_members m2 on m2.conversation_id = c.id and m2.user_id = app.worker_id
  where c.errand_id = errand.id
  limit 1;

  if conv_id is null then
    insert into public.conversations (errand_id, job_id, created_by)
    values (errand.id, new_job.id, me)
    returning id into conv_id;

    insert into public.conversation_members (conversation_id, user_id)
    values (conv_id, errand.client_id), (conv_id, app.worker_id)
    on conflict do nothing;
  else
    update public.conversations set job_id = new_job.id where id = conv_id;
  end if;

  insert into public.messages (conversation_id, sender_id, type, body)
  values (conv_id, me, 'system', 'Worker selected for this errand.');

  perform public.push_notification(
    app.worker_id,
    'application_accepted',
    'You got the job!',
    errand.title,
    jsonb_build_object('errand_id', errand.id, 'job_id', new_job.id, 'conversation_id', conv_id)
  );

  return new_job;
end;
$$;

-- Applying is a plain insert, but the notification to the client is not
-- something the applicant should be able to forge, so it happens in a trigger.
create or replace function public.notify_new_application()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  errand public.errands;
  worker_name text;
begin
  select * into errand from public.errands where id = new.errand_id;
  select full_name into worker_name from public.profiles where id = new.worker_id;

  perform public.push_notification(
    errand.client_id,
    'application_received',
    'New application',
    coalesce(worker_name, 'Someone') || ' applied to "' || errand.title || '"',
    jsonb_build_object('errand_id', errand.id, 'application_id', new.id)
  );
  return new;
end;
$$;

drop trigger if exists applications_notify_client on public.applications;
create trigger applications_notify_client
  after insert on public.applications
  for each row execute function public.notify_new_application();

-- ----------------------------------------------------------------------------
-- Ratings
-- ----------------------------------------------------------------------------

create or replace function public.sync_rating_aggregates()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  target uuid := coalesce(new.ratee_id, old.ratee_id);
begin
  update public.profiles p
  set rating_avg = coalesce(agg.avg_stars, 0),
      rating_count = coalesce(agg.total, 0)
  from (
    select avg(stars)::numeric(3, 2) as avg_stars, count(*) as total
    from public.ratings where ratee_id = target
  ) agg
  where p.id = target;
  return null;
end;
$$;

drop trigger if exists ratings_sync_aggregates on public.ratings;
create trigger ratings_sync_aggregates
  after insert or update or delete on public.ratings
  for each row execute function public.sync_rating_aggregates();

create or replace function public.submit_rating(
  p_job_id uuid,
  p_stars smallint,
  p_review text default null
) returns public.ratings
language plpgsql
security definer
set search_path = public
as $$
declare
  me uuid := auth.uid();
  j public.jobs;
  result public.ratings;
  ratee uuid;
  as_role rating_role;
  both_rated boolean;
begin
  if me is null then
    raise exception 'Not authenticated' using errcode = '42501';
  end if;
  if p_stars is null or p_stars < 1 or p_stars > 5 then
    raise exception 'Rating must be between 1 and 5' using errcode = '23514';
  end if;

  select * into j from public.jobs where id = p_job_id;
  if not found then
    raise exception 'Job not found' using errcode = 'P0002';
  end if;
  if j.status not in ('confirmed', 'rated') then
    raise exception 'You can only rate a confirmed job' using errcode = '23514';
  end if;

  if me = j.client_id then
    ratee := j.worker_id;
    as_role := 'worker';
  elsif me = j.worker_id then
    ratee := j.client_id;
    as_role := 'client';
  else
    raise exception 'Not a participant of this job' using errcode = '42501';
  end if;

  if exists (select 1 from public.ratings where job_id = p_job_id and rater_id = me) then
    raise exception 'You have already rated this job' using errcode = '23505';
  end if;

  insert into public.ratings (job_id, rater_id, ratee_id, rated_as, stars, review)
  values (p_job_id, me, ratee, as_role, p_stars, nullif(btrim(coalesce(p_review, '')), ''))
  returning * into result;

  perform public.push_notification(
    ratee,
    'rating_received',
    'You received a rating',
    p_stars || ' star' || case when p_stars = 1 then '' else 's' end,
    jsonb_build_object('job_id', p_job_id)
  );

  select count(*) = 2 into both_rated from public.ratings where job_id = p_job_id;
  if both_rated and j.status = 'confirmed' then
    update public.jobs set status = 'rated' where id = p_job_id;
  end if;

  return result;
end;
$$;

-- ----------------------------------------------------------------------------
-- Discovery / search
-- ----------------------------------------------------------------------------

create or replace function public.nearby_errands(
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
  id uuid,
  client_id uuid,
  category_id uuid,
  title text,
  description text,
  status job_status,
  budget_amount numeric,
  currency char(3),
  address_label text,
  city text,
  latitude double precision,
  longitude double precision,
  is_urgent boolean,
  applications_count integer,
  deadline timestamptz,
  published_at timestamptz,
  distance_km double precision,
  client_name text,
  client_avatar text,
  client_rating numeric,
  client_rating_count integer,
  category_slug text,
  category_name text,
  cover_image text
)
language sql
stable
security definer
set search_path = public
as $$
  select
    e.id,
    e.client_id,
    e.category_id,
    e.title,
    e.description,
    e.status,
    e.budget_amount,
    e.currency,
    e.address_label,
    e.city,
    e.latitude,
    e.longitude,
    e.is_urgent,
    e.applications_count,
    e.deadline,
    e.published_at,
    public.distance_km(p_lat, p_lng, e.latitude, e.longitude) as distance_km,
    p.full_name as client_name,
    p.avatar_url as client_avatar,
    p.rating_avg as client_rating,
    p.rating_count as client_rating_count,
    c.slug as category_slug,
    c.name as category_name,
    (
      select img.public_url from public.errand_images img
      where img.errand_id = e.id order by img.position limit 1
    ) as cover_image
  from public.errands e
  join public.profiles p on p.id = e.client_id
  left join public.categories c on c.id = e.category_id
  where e.status in ('posted', 'applications')
    and (p_category_ids is null or e.category_id = any (p_category_ids))
    and (p_min_budget is null or coalesce(e.budget_amount, e.budget_max, 0) >= p_min_budget)
    and (p_max_budget is null or coalesce(e.budget_amount, e.budget_min, 0) <= p_max_budget)
    and (
      p_search is null or btrim(p_search) = ''
      or e.title ilike '%' || p_search || '%'
      or e.description ilike '%' || p_search || '%'
      or c.name ilike '%' || p_search || '%'
      or e.city ilike '%' || p_search || '%'
    )
    and (
      p_lat is null or p_lng is null or e.latitude is null or e.longitude is null
      or public.distance_km(p_lat, p_lng, e.latitude, e.longitude) <= p_radius_km
    )
  order by
    (p_lat is not null and e.latitude is not null),
    public.distance_km(p_lat, p_lng, e.latitude, e.longitude) nulls last,
    e.published_at desc
  limit greatest(1, least(coalesce(p_limit, 20), 50))
  offset greatest(0, coalesce(p_offset, 0));
$$;

create or replace function public.search_workers(
  p_lat double precision default null,
  p_lng double precision default null,
  p_radius_km double precision default 50,
  p_category_ids uuid[] default null,
  p_search text default null,
  p_min_rating numeric default null,
  p_verified_only boolean default false,
  p_availability availability_status default null,
  p_limit integer default 20,
  p_offset integer default 0
) returns table (
  user_id uuid,
  full_name text,
  avatar_url text,
  headline text,
  description text,
  city text,
  rating_avg numeric,
  rating_count integer,
  completed_jobs integer,
  hourly_rate numeric,
  availability availability_status,
  verification_status verification_status,
  distance_km double precision,
  skills text[]
)
language sql
stable
security definer
set search_path = public
as $$
  select
    p.id as user_id,
    p.full_name,
    p.avatar_url,
    w.headline,
    w.description,
    p.city,
    p.rating_avg,
    p.rating_count,
    w.completed_jobs,
    w.hourly_rate,
    w.availability,
    p.verification_status,
    public.distance_km(p_lat, p_lng, p.latitude, p.longitude) as distance_km,
    coalesce(
      array(
        select c.name from public.user_skills us
        join public.categories c on c.id = us.category_id
        where us.user_id = p.id order by c.sort_order limit 6
      ),
      array[]::text[]
    ) as skills
  from public.worker_profiles w
  join public.profiles p on p.id = w.user_id
  where w.is_active
    and not p.is_suspended
    and (p_availability is null or w.availability = p_availability)
    and (p_min_rating is null or p.rating_avg >= p_min_rating)
    and (not p_verified_only or p.verification_status = 'verified')
    and (
      p_category_ids is null
      or exists (
        select 1 from public.user_skills us
        where us.user_id = p.id and us.category_id = any (p_category_ids)
      )
    )
    and (
      p_search is null or btrim(p_search) = ''
      or p.full_name ilike '%' || p_search || '%'
      or coalesce(w.headline, '') ilike '%' || p_search || '%'
      or coalesce(w.description, '') ilike '%' || p_search || '%'
    )
    and (
      p_lat is null or p_lng is null or p.latitude is null or p.longitude is null
      or public.distance_km(p_lat, p_lng, p.latitude, p.longitude) <= p_radius_km
    )
  order by
    public.distance_km(p_lat, p_lng, p.latitude, p.longitude) nulls last,
    p.rating_avg desc,
    w.completed_jobs desc
  limit greatest(1, least(coalesce(p_limit, 20), 50))
  offset greatest(0, coalesce(p_offset, 0));
$$;

create or replace function public.increment_errand_views(p_errand_id uuid)
returns void
language sql
security definer
set search_path = public
as $$
  update public.errands set views_count = views_count + 1 where id = p_errand_id;
$$;

-- ----------------------------------------------------------------------------
-- Admin statistics (guarded inside the function, not just by RLS)
-- ----------------------------------------------------------------------------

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
    'workers', (select count(*) from public.worker_profiles where is_active),
    'errands_open', (select count(*) from public.errands where status in ('posted', 'applications')),
    'jobs_active', (select count(*) from public.jobs where status in ('worker_selected', 'accepted', 'in_progress')),
    'jobs_completed', (select count(*) from public.jobs where status in ('confirmed', 'rated')),
    'reports_open', (select count(*) from public.reports where status = 'open'),
    'verifications_pending', (select count(*) from public.verification_requests where status = 'pending'),
    'payment_volume', (select coalesce(sum(amount), 0) from public.payments where status = 'successful')
  );
end;
$$;
