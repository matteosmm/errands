// Supabase Edge Function — send-push
//
// Delivers a row from public.notifications to the user's devices through Expo's
// push service. Intended to be called by a database webhook on
// `INSERT INTO public.notifications`, so every in-app notification also becomes
// a push without the mobile client doing anything.
//
// Deploy:
//   supabase functions deploy send-push --no-verify-jwt
//
// The trigger in supabase/patches/018_push_delivery.sql calls it on every
// notification insert, so no dashboard webhook is needed.
//
// TRUST: the payload is used only for the notification's id. The title, body
// and recipient are read back from the database, and each notification is
// claimed (pushed_at) before it is sent. A forged request can therefore never
// send made-up text, never reach anyone but the notification's own recipient,
// and never push the same notification twice — which is what makes it safe to
// run without JWT verification.

import { createClient } from 'https://esm.sh/@supabase/supabase-js@2';

const EXPO_PUSH_ENDPOINT = 'https://exp.host/--/api/v2/push/send';

/** Older notifications are not pushed late: a stale alert is worse than none. */
const MAX_AGE_MS = 15 * 60 * 1000;

type NotificationRecord = {
  id: string;
  user_id: string;
  title: string;
  body: string | null;
  data: Record<string, unknown> | null;
};

type WebhookPayload = {
  type: 'INSERT' | 'UPDATE' | 'DELETE';
  record: { id?: string } | null;
};

Deno.serve(async (request: Request) => {
  const supabaseUrl = Deno.env.get('SUPABASE_URL');
  const serviceRoleKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY');
  if (!supabaseUrl || !serviceRoleKey) {
    return json({ error: 'Function is not configured' }, 500);
  }

  let payload: WebhookPayload;
  try {
    payload = (await request.json()) as WebhookPayload;
  } catch {
    return json({ error: 'Invalid payload' }, 400);
  }

  const notificationId = payload.record?.id;
  if (payload.type !== 'INSERT' || typeof notificationId !== 'string') {
    return json({ skipped: true });
  }

  const admin = createClient(supabaseUrl, serviceRoleKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });

  // Claim it: only an unsent, recent notification comes back, and only once.
  const { data: notification, error: claimError } = await admin
    .from('notifications')
    .update({ pushed_at: new Date().toISOString() })
    .eq('id', notificationId)
    .is('pushed_at', null)
    .gt('created_at', new Date(Date.now() - MAX_AGE_MS).toISOString())
    .select('id, user_id, title, body, data')
    .maybeSingle<NotificationRecord>();

  if (claimError) {
    console.error('could not claim notification', claimError);
    return json({ error: claimError.message }, 500);
  }
  if (!notification) {
    // Unknown, already pushed, or too old.
    return json({ skipped: true });
  }

  const { data: tokens, error } = await admin
    .from('push_tokens')
    .select('token')
    .eq('user_id', notification.user_id);

  if (error) {
    console.error('could not read push tokens', error);
    return json({ error: error.message }, 500);
  }
  if (!tokens || tokens.length === 0) {
    // No registered device is a normal state, not a failure.
    return json({ delivered: 0 });
  }

  const messages = tokens.map((row: { token: string }) => ({
    to: row.token,
    sound: 'default',
    title: notification.title,
    body: notification.body ?? '',
    data: { ...(notification.data ?? {}), notification_id: notification.id },
    channelId: 'default',
    priority: 'high',
  }));

  const response = await fetch(EXPO_PUSH_ENDPOINT, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
    body: JSON.stringify(messages),
  });

  const result = (await response.json()) as {
    data?: { status: string; message?: string; details?: { error?: string } }[];
  };

  // Expo reports a dead token as DeviceNotRegistered; clean those up so the
  // table does not fill with tokens for uninstalled apps.
  const stale: string[] = [];
  result.data?.forEach((entry, index) => {
    if (entry.status === 'error' && entry.details?.error === 'DeviceNotRegistered') {
      const token = tokens[index]?.token;
      if (token) stale.push(token);
    }
  });

  if (stale.length > 0) {
    await admin.from('push_tokens').delete().in('token', stale);
  }

  return json({ delivered: messages.length - stale.length, removed: stale.length });
});

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
}
