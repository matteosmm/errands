# Bila payment gateway — where the credentials go

Short answer: **the Bila secret key never touches the app.** It lives only in
Supabase Edge Function secrets. Nothing about Bila goes in `.env` or EAS.

| Credential | Where it goes | Why |
| --- | --- | --- |
| `sk_live_…` / `sk_test_…` API key | **Supabase secret** | Moves money. In the app it would ship inside the APK and be extractable. |
| Account ID | **Supabase secret** | Identifies which Bila balance collects. |
| Webhook secret | **Supabase secret** | Stops anyone who learns the URL marking payments as paid. |
| Anything in the app | *nothing* | The app calls an Edge Function, never Bila. |

---

## 1. Get your API key

Sign up at **[app.usebila.com](https://app.usebila.com)** and copy the **API
key** — `sk_test_…` while you are testing, `sk_live_…` for production.

## 2. Get your wallet id

The collection request needs a `walletId`. It is not shown as "Account ID"
anywhere — ask the API for it:

```bash
curl -H "x-api-key: sk_test_xxxxxxxxxxxx" https://api.usebila.com/api/v1/bila/accounts
```

Each entry has an `id` (an "Account UUID"). That `id` is your `walletId` — use
the one holding your ZMW balance.

## 3. Webhook secrets — there are two, and they are different

**Bila's signing secret.** Shown once when you create the webhook in the Bila
dashboard. Bila uses it to sign every delivery; we use it to prove the request
really came from Bila. This is the real security control.

**Your own token.** A random string you invent, appended to the webhook URL. It
is a fallback for the short window before the signature header name is
confirmed, and can be deleted afterwards.

```bash
node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"
```

## 4. Set them on Supabase

```bash
supabase secrets set BILA_API_KEY=sk_test_xxxxxxxxxxxx
```

```bash
supabase secrets set BILA_WALLET_ID=the-account-uuid-from-step-2
```

```bash
supabase secrets set BILA_WEBHOOK_SIGNING_SECRET=the-signing-key-bila-showed-you
```

```bash
supabase secrets set BILA_WEBHOOK_SECRET=the-random-string-you-generated
```

```bash
supabase secrets set BILA_BASE_URL=https://api.usebila.com/api/v1/bila
```

```bash
supabase secrets set BILA_COUNTRY=zm
```

Or paste them in the dashboard: **Project Settings → Edge Functions → Secrets**.

> `BILA_ACCOUNT_ID` is accepted as an alias for `BILA_WALLET_ID`, so an existing
> secret under the old name keeps working.

## 4. Deploy the functions

```bash
supabase functions deploy bila-collect
```

```bash
supabase functions deploy bila-webhook --no-verify-jwt
```

`--no-verify-jwt` is required on the webhook: Bila is not a Supabase user and
has no JWT. The shared secret is what protects it instead.

## 5. Point Bila at the webhook

In the Bila dashboard, set the webhook URL to:

```
https://frovgnckqgifbnhfgnqq.functions.supabase.co/bila-webhook?token=YOUR_BILA_WEBHOOK_SECRET
```

## 6. Apply the database patches

Bila itself only needs **`005_subscriptions.sql`** — but it builds on the ones
before it, so run any you have skipped, in order, in the SQL editor:

| Order | File | Needed for |
| --- | --- | --- |
| 1 | `ERRANDS-DATABASE.sql` | The base schema (you have run this) |
| 2 | `patches/001_revoke_anon_contact_columns.sql` | Contact-column hardening |
| 3 | `patches/002_admin.sql` | Audit trail, complaints workflow |
| 4 | `patches/003_admin_signup.sql` | Staff sign-up codes |
| 5 | `patches/004_marketplace_and_professional.sql` | Adds `orders` + `payments.order_id` |
| 6 | **`patches/005_subscriptions.sql`** | **Bila: plans, trial, entitlement, `grant_subscription()`** |

`005` depends on `004` — it changes the `payments` target constraint that `004`
introduced. Running `005` first will fail.

*(You also have a `patches/002_fix_policy_recursion.sql` that I did not write.
If you have already applied it, leave it be; it does not conflict with `005`.)*

---

## How a payment actually flows

1. App calls `bila-collect` with a phone number and network — **no amount**.
2. The function reads the price from `subscription_plans`, writes a `pending`
   payment row, and calls Bila with the secret key.
3. Customer approves the prompt on their handset.
4. Bila calls `bila-webhook`. **That is the only place** a payment becomes
   `successful` and the only place `grant_subscription()` runs.
5. The app polls its own `payments` row and unlocks when it flips.

The app cannot grant itself access at any point: `subscriptions` has
`insert/update/delete` revoked from `authenticated`, and the amount is decided
server-side so a client cannot name its own price.

---

## Two things to verify against the live docs

I built this from Bila's public site. Two details were not published there, so
check them at **docs.usebila.com** before taking real money:

1. **The signature header name.** The webhook now computes HMAC-SHA256 over the
   raw body with your signing secret and compares it against whichever of these
   headers is present: `x-bila-signature`, `bila-signature`,
   `x-webhook-signature`, `x-signature`, `x-hub-signature-256`. Both hex and
   base64 encodings are accepted, and a `sha256=` prefix is tolerated.

   If Bila uses a different name, the first delivery logs **the header names it
   saw** (never the values) and falls back to the URL token. Check:

   ```bash
   supabase functions logs bila-webhook
   ```

   Add the real name to `SIGNATURE_HEADERS`, redeploy, confirm a delivery
   verifies, then delete `BILA_WEBHOOK_SECRET` so only the signature is trusted.

2. **Status vocabulary — confirmed from the OpenAPI spec.** Collections are
   `pending | successful | failed | otp-required | pay-offline`. `otp-required`
   and `pay-offline` are treated as still-processing, since the customer still
   has something to do. Anything unrecognised is too, which errs toward never
   wrongly granting access.

Test with a `sk_test_` key and a small amount first.

---

## The price

Set in `005_subscriptions.sql` as **K5 per 24 hours**, with a **14-day free
trial** from sign-up. Both live in the `subscription_plans` row:

```sql
select code, amount, currency, period_hours, trial_days
from public.subscription_plans where code = 'daily';
--  daily | 5 | ZMW | 24 | 14
```

That row is the single source of truth. Nothing in the app hardcodes the amount:
the subscription screen renders `plan.amount`, and `bila-collect` re-reads it
server-side at charge time, so a client cannot name its own price. To change the
price or the trial length later, update the row — no rebuild needed:

```sql
update public.subscription_plans
set amount = 10, trial_days = 7
where code = 'daily';
```

If you already applied an earlier copy of `005_subscriptions.sql` that inserted
5000, just re-run the patch. The insert is `on conflict (code) do update`, so it
resets the price and trial to the current values rather than skipping.
