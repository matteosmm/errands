// Supabase Edge Function — bila-collect
//
// Starts a Bila mobile-money collection.
//
// This exists because Bila authenticates with `x-api-key: sk_live_…`, a SECRET
// key. Putting that in the app would ship it to every device — anyone could
// pull it out of the APK and move money on your account. So the app calls this,
// and only this function ever holds the key.
//
// Deploy:
//   supabase functions deploy bila-collect
//
// Secrets (see BILA-SETUP.md):
//   supabase secrets set BILA_API_KEY=sk_live_xxx
//   supabase secrets set BILA_ACCOUNT_ID=xxx
//   supabase secrets set BILA_BASE_URL=https://api.usebila.com/api/v1/bila

import { createClient } from 'https://esm.sh/@supabase/supabase-js@2';

const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};

/** Operators Bila accepts. Zamtel matters in Zambia — do not drop it. */
type Operator = 'airtel' | 'mtn' | 'zamtel';

type Body = {
  /** 'subscription' buys access; 'job' / 'order' settle marketplace money. */
  purpose: 'subscription' | 'job' | 'order';
  phoneNumber: string;
  provider: Operator;
  jobId?: string;
  orderId?: string;
};

Deno.serve(async (request: Request) => {
  if (request.method === 'OPTIONS') return new Response('ok', { headers: CORS });

  const authHeader = request.headers.get('Authorization');
  if (!authHeader) return json({ error: 'Missing authorization header' }, 401);

  const supabaseUrl = Deno.env.get('SUPABASE_URL');
  const serviceKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY');
  const anonKey = Deno.env.get('SUPABASE_ANON_KEY');
  const bilaKey = Deno.env.get('BILA_API_KEY');
  // The spec calls this `walletId`; BILA_ACCOUNT_ID is accepted as an alias so
  // an existing secret keeps working.
  const bilaWallet = Deno.env.get('BILA_WALLET_ID') ?? Deno.env.get('BILA_ACCOUNT_ID');
  const bilaBase = Deno.env.get('BILA_BASE_URL') ?? 'https://api.usebila.com/api/v1/bila';
  const bilaCountry = Deno.env.get('BILA_COUNTRY') ?? 'zm';

  if (!supabaseUrl || !serviceKey || !anonKey) {
    return json({ error: 'Function is not configured' }, 500);
  }
  if (!bilaKey || !bilaWallet) {
    return json({ error: 'Bila credentials are not set on this project' }, 500);
  }

  // Identify the caller from their own token; never trust a user id in the body.
  const caller = createClient(supabaseUrl, anonKey, {
    global: { headers: { Authorization: authHeader } },
  });
  const { data: userData, error: userError } = await caller.auth.getUser();
  if (userError || !userData.user) return json({ error: 'Not authenticated' }, 401);

  const userId = userData.user.id;

  let body: Body;
  try {
    body = (await request.json()) as Body;
  } catch {
    return json({ error: 'Invalid request' }, 400);
  }

  if (!body.phoneNumber || !body.provider) {
    return json({ error: 'Phone number and provider are required' }, 400);
  }

  const admin = createClient(supabaseUrl, serviceKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });

  // The amount is decided HERE, from the plan or the job/order — never taken
  // from the request, or a client could set its own price.
  let amount: number;
  let narration: string;
  let jobId: string | null = null;
  let orderId: string | null = null;

  if (body.purpose === 'subscription') {
    const { data: plan } = await admin
      .from('subscription_plans')
      .select('amount, name')
      .eq('code', 'daily')
      .eq('is_active', true)
      .single();
    if (!plan) return json({ error: 'No active plan' }, 500);
    amount = Number(plan.amount);
    narration = `Errands ${plan.name}`;
  } else if (body.purpose === 'job' && body.jobId) {
    const { data: job } = await admin
      .from('jobs')
      .select('agreed_price, client_id')
      .eq('id', body.jobId)
      .single();
    if (!job || job.client_id !== userId) return json({ error: 'Not your job' }, 403);
    amount = Number(job.agreed_price ?? 0);
    jobId = body.jobId;
    narration = 'Errands job payment';
  } else if (body.purpose === 'order' && body.orderId) {
    const { data: order } = await admin
      .from('orders')
      .select('total, buyer_id')
      .eq('id', body.orderId)
      .single();
    if (!order || order.buyer_id !== userId) return json({ error: 'Not your order' }, 403);
    amount = Number(order.total);
    orderId = body.orderId;
    narration = 'Errands marketplace order';
  } else {
    return json({ error: 'Unknown purpose' }, 400);
  }

  if (!(amount > 0)) return json({ error: 'Nothing to charge' }, 400);

  // Our own reference, so the webhook can find this row again.
  const reference = `ERR-${crypto.randomUUID()}`;

  const { data: payment, error: paymentError } = await admin
    .from('payments')
    .insert({
      job_id: jobId,
      order_id: orderId,
      client_id: userId,
      worker_id: userId, // self for subscriptions; overwritten below for jobs
      amount,
      currency: 'ZMW',
      provider: 'bila',
      method: 'mobile_money',
      status: 'pending',
      transaction_reference: reference,
      purpose: body.purpose,
      metadata: { provider: body.provider },
    })
    .select('id')
    .single();

  if (paymentError || !payment) {
    console.error('could not record payment', paymentError);
    return json({ error: 'Could not start the payment' }, 500);
  }

  try {
    const response = await fetch(`${bilaBase}/collections/mobile-money`, {
      method: 'POST',
      headers: { 'x-api-key': bilaKey, 'Content-Type': 'application/json' },
      // Field names come from Bila's OpenAPI spec (MobileMoneyCollectionDto),
      // not the marketing page — the two disagree, and the spec is the one the
      // API actually validates against.
      body: JSON.stringify({
        walletId: bilaWallet,
        amount,
        reference,
        phone: body.phoneNumber,
        operator: body.provider,
        country: bilaCountry,
        narration,
      }),
    });

    const result = await response.json().catch(() => ({}));

    if (!response.ok) {
      await admin
        .from('payments')
        .update({ status: 'failed', failure_reason: result?.message ?? `HTTP ${response.status}` })
        .eq('id', payment.id);
      return json({ error: result?.message ?? 'The payment was declined.' }, 400);
    }

    // Money has not moved yet — the customer still has to approve the prompt.
    // The webhook is what marks it successful. Do not grant access here.
    await admin
      .from('payments')
      .update({ status: 'processing', metadata: { ...result, provider: body.provider } })
      .eq('id', payment.id);

    return json({
      paymentId: payment.id,
      reference,
      status: 'processing',
      message: 'Approve the prompt on your phone to complete the payment.',
    });
  } catch (error) {
    console.error('bila collect failed', error);
    await admin
      .from('payments')
      .update({ status: 'failed', failure_reason: 'Could not reach the payment provider' })
      .eq('id', payment.id);
    return json({ error: 'Could not reach the payment provider.' }, 502);
  }
});

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...CORS, 'Content-Type': 'application/json' },
  });
}
