-- ============================================================================
-- ERRANDS — patch 018: notifications reach phones that are closed
--
-- Run after 016. Safe to run more than once.
--
-- Until now an in-app notification only appeared while the app was open (the
-- realtime banner). Turning it into a phone push needed a Database Webhook set
-- up by hand in the dashboard, and that was never done. This patch does it in
-- SQL instead:
--
--   * notifications.pushed_at — set by the send-push function when it claims a
--     notification, so each one is pushed at most once.
--   * an AFTER INSERT trigger that calls send-push through pg_net. It sends only
--     the notification's id; the function reads the text back from the table,
--     so nothing in the request can change what is sent or to whom.
--
-- Deploy the function to match (it is called without a JWT):
--   npx supabase functions deploy send-push --no-verify-jwt --project-ref frovgnckqgifbnhfgnqq
--
-- Until it is deployed the call simply returns 404 in the background. Inserting
-- a notification never fails because of it: pg_net queues the request
-- asynchronously, and any error is swallowed.
-- ============================================================================

create extension if not exists pg_net;

alter table public.notifications
  add column if not exists pushed_at timestamptz;

create or replace function public.push_new_notification()
returns trigger
language plpgsql
security definer
set search_path = public, extensions
as $$
begin
  perform net.http_post(
    url := 'https://frovgnckqgifbnhfgnqq.supabase.co/functions/v1/send-push',
    body := jsonb_build_object('type', 'INSERT', 'record', jsonb_build_object('id', new.id)),
    headers := '{"Content-Type": "application/json"}'::jsonb,
    timeout_milliseconds := 5000
  );
  return new;
exception when others then
  -- A notification must never fail to save because a push could not be queued.
  raise warning 'push_new_notification: %', sqlerrm;
  return new;
end;
$$;

revoke all on function public.push_new_notification() from public, anon, authenticated;

drop trigger if exists notifications_push on public.notifications;
create trigger notifications_push
  after insert on public.notifications
  for each row execute function public.push_new_notification();

/* -------------------------------------------------------------------------- */
-- Check it (after a notification is created):
--   select id, title, created_at, pushed_at from public.notifications order by created_at desc limit 5;
--   select id, status_code, error_msg, created from net._http_response order by created desc limit 5;
--
-- Once the function is deployed, every new notification gets a pushed_at within
-- a few seconds. A pushed_at that stays null means the function is unreachable.
