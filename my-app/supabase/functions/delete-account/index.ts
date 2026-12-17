// Supabase Edge Function — delete-account
//
// Removing a row from auth.users requires the service-role key, which must
// never ship inside the mobile app. The app calls this function with the user's
// own JWT; the function verifies who they are and then deletes that account and
// its storage objects.
//
// Deploy:
//   supabase functions deploy delete-account
//
// The SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY secrets are injected by the
// platform — do not add them to the mobile .env.

import { createClient } from 'https://esm.sh/@supabase/supabase-js@2';

const CORS_HEADERS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};

Deno.serve(async (request: Request) => {
  if (request.method === 'OPTIONS') {
    return new Response('ok', { headers: CORS_HEADERS });
  }

  const authHeader = request.headers.get('Authorization');
  if (!authHeader) {
    return json({ error: 'Missing authorization header' }, 401);
  }

  const supabaseUrl = Deno.env.get('SUPABASE_URL');
  const serviceRoleKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY');
  const anonKey = Deno.env.get('SUPABASE_ANON_KEY');

  if (!supabaseUrl || !serviceRoleKey || !anonKey) {
    return json({ error: 'Function is not configured' }, 500);
  }

  // Identify the caller using their own token — never trust a user id in the body.
  const callerClient = createClient(supabaseUrl, anonKey, {
    global: { headers: { Authorization: authHeader } },
  });

  const { data: userData, error: userError } = await callerClient.auth.getUser();
  if (userError || !userData.user) {
    return json({ error: 'Not authenticated' }, 401);
  }

  const userId = userData.user.id;
  const admin = createClient(supabaseUrl, serviceRoleKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });

  try {
    // Storage objects are keyed by "<user_id>/…", so they can be cleared by
    // prefix. CVs and ID documents are the most personal of these — they must
    // not outlive the account. list() pages at 100, hence the loop.
    for (const bucket of ['avatars', 'errand-images', 'product-images', 'verification', 'cvs']) {
      for (let page = 0; page < 50; page++) {
        const { data: files, error: listError } = await admin.storage.from(bucket).list(userId, { limit: 100 });
        if (listError || !files || files.length === 0) break;
        const { error: removeError } = await admin.storage
          .from(bucket)
          .remove(files.map((file: { name: string }) => `${userId}/${file.name}`));
        if (removeError) {
          console.error(`could not clear ${bucket}`, removeError);
          break;
        }
      }
    }

    // Everything in public.* cascades from profiles, which cascades from auth.users.
    const { error: deleteError } = await admin.auth.admin.deleteUser(userId);
    if (deleteError) {
      return json({ error: deleteError.message }, 400);
    }

    return json({ success: true });
  } catch (error) {
    console.error('delete-account failed', error);
    return json({ error: 'Could not delete the account' }, 500);
  }
});

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...CORS_HEADERS, 'Content-Type': 'application/json' },
  });
}
