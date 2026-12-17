# Errands — who pays: the Job Seeker Pass

## The rule

**Only people looking for work pay, and only to apply.** Everyone who posts work or sells is completely free.

| Action | Cost |
| --- | --- |
| Posting errands | **Free** |
| Posting professional jobs | **Free** |
| Listing items for sale / running a store | **Free** |
| Buying on Smart Market | **Free** |
| Sending parcels | **Free** |
| Browsing, messaging, finishing work already agreed | **Free** |
| **Applying for errands and professional jobs** | **2 weeks free, then K10 every 2 weeks** |

## Pricing

- **K10 per 2 weeks** of applying (the Job Seeker Pass)
- **14-day free trial** from sign-up — no payment details needed
- Paying again before a pass runs out stacks the new 2 weeks on top, so nobody loses days
- Paid with MTN MoMo, Airtel Money or Zamtel Kwacha through Bila

Existing accounts keep whatever trial they already had; nobody's free time was cut short by the change.

## Where it is enforced

The database is the gate; the app only explains.

| Piece | File |
| --- | --- |
| Price, trial, enforcement | `supabase/patches/011_job_seeker_pass.sql` |
| `has_seeker_access(user)` — may apply for work | same patch; used by the `applications_insert_worker` policy |
| `has_active_access(user)` — may post, sell, buy, send | same patch; now always true for a signed-in account, which lifts the old gates inside `place_order()` and `create_delivery_errand()` |
| Friendly pre-check before applying | `useRequireAccess()` in `src/hooks/useSubscription.ts`, called only by `ApplySheet` |
| Pass screen | `src/app/subscription.tsx` |
| Reminder banner | `AccessBanner` — on Home only for accounts with a worker profile, and on Explore |

The plan row keeps its original code `daily` because `bila-collect`, the admin console and older app builds look it up by that code. Only its name, amount, period and trial changed.

## Applying the change

Run once in the Supabase SQL editor (after patches 001–010):

```sql
-- paste supabase/patches/011_job_seeker_pass.sql
```

It is safe to run more than once.

## Changing the price later

Use **Admin → Finance → Change price or trial** in the app, or:

```sql
update public.subscription_plans
set amount = 10, trial_days = 14, period_hours = 336
where code = 'daily';
```

## Support

```sql
-- Can this person apply right now?
select full_name, trial_ends_at, public.has_seeker_access(id) as can_apply
from public.profiles where id = '<user-id>';

-- Give one free pass period (support, goodwill)
select public.grant_subscription('<user-id>');

-- Extend someone's trial by a week
update public.profiles set trial_ends_at = trial_ends_at + interval '7 days' where id = '<user-id>';
```

### "I paid but still can't apply"
1. `select * from payments where client_id = '<user-id>' order by created_at desc;`
2. Check the `bila-webhook` function logs.
3. If the money arrived: `select public.grant_subscription('<user-id>', '<payment-id>');`

### "I can't post / sell / buy"
That is never the pass. Check `profiles.is_suspended`, and that patch 011 has been run (before it, listing and buying still checked the old trial).
