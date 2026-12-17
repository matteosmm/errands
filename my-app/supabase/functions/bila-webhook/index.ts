// Supabase Edge Function — bila-webhook
//
// Bila calls this when a collection changes state. This is the ONLY place a
// payment becomes 'successful' and the only place a subscription is granted —
// the app is never trusted to say the money arrived.
//
// Deploy (no JWT: Bila is not a Supabase user):
//   supabase functions deploy bila-webhook --no-verify-jwt
//
// Then set the URL in the Bila dashboard:
//   https://<project-ref>.functions.supabase.co/bila-webhook?token=<BILA_WEBHOOK_SECRET>
//
// Secrets:
//   supabase secrets set BILA_WEBHOOK_SIGNING_SECRET=<the signing key Bila gave
//     you when you created the webhook>   <- the real check
//   supabase secrets set BILA_WEBHOOK_SECRET=<a random string you invent>
//     <- fallback, only until the signature header is confirmed

import { createClient } from 'https://esm.sh/@supabase/supabase-js@2';

type WebhookBody = {
  reference?: string;
  status?: string;
  amount?: number;
  currency?: string;
  transactionId?: string;
  data?: Record<string, unknown>;
};

/**
 * Bila's vocabulary mapped onto ours.
 *
 * The collection statuses in Bila's OpenAPI spec are:
 *   pending | successful | failed | otp-required | pay-offline
 *
 * `otp-required` and `pay-offline` are mid-flight, not outcomes — the customer
 * still has something to do — so they stay 'processing'. Anything unrecognised
 * does too, which errs toward never wrongly granting access.
 */
function mapStatus(raw: string | undefined): 'successful' | 'failed' | 'processing' {
  const value = (raw ?? '').toLowerCase().replace(/_/g, '-');

  if (['successful', 'success', 'completed', 'complete', 'paid', 'settled'].includes(value)) {
    return 'successful';
  }
  if (['failed', 'failure', 'declined', 'cancelled', 'canceled', 'expired', 'reversed'].includes(value)) {
    return 'failed';
  }
  return 'processing';
}

/** Headers Bila might carry the signature in. First one present wins. */
const SIGNATURE_HEADERS = [
  'x-bila-signature',
  'bila-signature',
  'x-webhook-signature',
  'x-signature',
  'x-hub-signature-256',
];

/** Compares without leaking how much of the value matched. */
function timingSafeEqual(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i += 1) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

/** HMAC-SHA256 of the raw body, returned as both hex and base64. */
async function sign(rawBody: string, secret: string): Promise<{ hex: string; base64: string }> {
  const key = await crypto.subtle.importKey(
    'raw',
    new TextEncoder().encode(secret),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign'],
  );
  const mac = await crypto.subtle.sign('HMAC', key, new TextEncoder().encode(rawBody));
  const bytes = new Uint8Array(mac);

  return {
    hex: [...bytes].map((b) => b.toString(16).padStart(2, '0')).join(''),
    base64: btoa(String.fromCharCode(...bytes)),
  };
}

Deno.serve(async (request: Request) => {
  const supabaseUrl = Deno.env.get('SUPABASE_URL');
  const serviceKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY');
  const signingSecret = Deno.env.get('BILA_WEBHOOK_SIGNING_SECRET');
  const fallbackToken = Deno.env.get('BILA_WEBHOOK_SECRET');

  if (!supabaseUrl || !serviceKey) {
    return json({ error: 'Function is not configured' }, 500);
  }
  if (!signingSecret && !fallbackToken) {
    return json({ error: 'No webhook secret configured' }, 500);
  }

  // Read the body as text first: the signature is over the exact bytes Bila
  // sent, and re-serialising parsed JSON would not reproduce them.
  const rawBody = await request.text();

  let authorised = false;

  // Preferred: verify Bila's HMAC signature.
  if (signingSecret) {
    const presented = SIGNATURE_HEADERS.map((name) => request.headers.get(name)).find(Boolean);

    if (presented) {
      const { hex, base64 } = await sign(rawBody, signingSecret);
      // Some providers prefix the scheme, e.g. "sha256=abc123".
      const value = presented.includes('=') ? presented.split('=').pop()!.trim() : presented.trim();
      authorised = timingSafeEqual(value, hex) || timingSafeEqual(value, base64);

      if (!authorised) {
        console.warn('bila webhook signature mismatch');
      }
    } else {
      // Log the header names (never the values) so the exact one can be
      // identified from the function logs on the first real delivery.
      console.warn(
        'bila webhook carried no recognised signature header. Headers seen: ' +
          [...request.headers.keys()].join(', '),
      );
    }
  }

  // Fallback while the signature header is being confirmed: the shared token in
  // the URL. Remove BILA_WEBHOOK_SECRET once signatures verify to force the
  // stronger check.
  if (!authorised && fallbackToken) {
    const url = new URL(request.url);
    const token = url.searchParams.get('token') ?? request.headers.get('x-webhook-token');
    authorised = token != null && timingSafeEqual(token, fallbackToken);
  }

  if (!authorised) {
    return json({ error: 'Unauthorized' }, 401);
  }

  let body: WebhookBody;
  try {
    body = JSON.parse(rawBody) as WebhookBody;
  } catch {
    return json({ error: 'Invalid payload' }, 400);
  }

  const reference = body.reference ?? (body.data?.reference as string | undefined);
  if (!reference) return json({ error: 'No reference' }, 400);

  const admin = createClient(supabaseUrl, serviceKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });

  const { data: payment } = await admin
    .from('payments')
    .select('id, client_id, status, amount, purpose')
    .eq('transaction_reference', reference)
    .maybeSingle();

  if (!payment) {
    // 200 so Bila does not retry forever on a reference we will never know.
    console.warn('webhook for unknown reference', reference);
    return json({ ignored: true });
  }

  // Idempotent: Bila may deliver the same event more than once.
  if (payment.status === 'successful') return json({ alreadyApplied: true });

  const status = mapStatus(body.status ?? (body.data?.status as string | undefined));

  await admin
    .from('payments')
    .update({
      status,
      failure_reason: status === 'failed' ? (body.status ?? 'Declined') : null,
      metadata: body as unknown as Record<string, unknown>,
    })
    .eq('id', payment.id);

  // Access is granted here and nowhere else.
  if (status === 'successful' && payment.purpose === 'subscription') {
    const { error } = await admin.rpc('grant_subscription', {
      p_user_id: payment.client_id,
      p_payment_id: payment.id,
    });
    if (error) {
      console.error('could not grant subscription', error);
      return json({ error: 'Payment recorded but access not granted' }, 500);
    }
  }

  return json({ ok: true, status });
});

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
}
