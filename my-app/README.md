# Errands

A Zambian marketplace that connects people who need tasks done with people nearby who can do them.

**Post an errand → find a worker → agree the job → do the work → confirm → rate each other.**

Built with Expo (SDK 54) + React Native + TypeScript on the front, Supabase (Postgres, Auth, Storage, Realtime, Edge Functions) on the back. Currency defaults to **ZMW**, and the whole thing is tuned for mid-range Android phones on mobile data.

---

## Quick start

```bash
npm install
```

Copy the environment template and fill it in:

```bash
cp .env.example .env
```

| Variable | Required | Notes |
| --- | --- | --- |
| `EXPO_PUBLIC_SUPABASE_URL` | yes | Supabase → Settings → API |
| `EXPO_PUBLIC_SUPABASE_ANON_KEY` | yes | anon/publishable key only — never the service role |
| `EXPO_PUBLIC_MAP_PROVIDER` | no | `carto-dark` (default), `osm`, `maplibre`, `mapbox` |
| `EXPO_PUBLIC_MAPBOX_ACCESS_TOKEN` | only for `mapbox` | must be a **public** `pk.…` token |
| `EXPO_PUBLIC_MAP_STYLE_URL` | no | e.g. `mapbox://styles/mapbox/dark-v11` |
| `EXPO_PUBLIC_PAYMENT_PROVIDER` | no | `mock` until a live gateway is wired up |

> The service-role key must **never** appear in `.env` — it would ship inside the app bundle. Anything needing it belongs in an Edge Function.

Then:

```bash
npx expo start
```

---

## Database setup

**One file does the whole thing.** Open the Supabase SQL editor, paste `supabase/ERRANDS-DATABASE.sql`, run it.

It builds everything in dependency order and is safe to re-run:

| Step | What it does |
| --- | --- |
| 0 | Drops and recreates the `public` schema |
| 1 | 13 enums, 19 tables, constraints, indexes, `distance_km()` |
| 2 | Job state machine, application acceptance, counters, discovery RPCs |
| 3 | 51 RLS policies, column privileges, admin RPCs, realtime |
| 4 | 4 storage buckets and their policies |
| 5 | The 16 errand categories |
| 6 | Profile rows for any pre-existing `auth.users` |
| 7 | Prints object counts so a partial run is obvious |

> **Step 0 is destructive.** It deletes every table, row, function and policy in `public`. `auth.users`, storage buckets and their files, and installed extensions all survive. Back up first — Dashboard → Database → Backups.
>
> This is required because the project still holds the previous version's schema (`profiles.phone_number`, `profiles.rating_average`, `job_applications`, a `jobs` table with no `errand_id`), and those tables cannot be reshaped in place. **If the published app still serves real users from that project, run this against a new Supabase project instead** and leave the old one alone.

The individual pieces live in `supabase/migrations/` + `seed.sql` if you would rather apply them one at a time, or via the CLI:

```bash
supabase link --project-ref <your-project-ref>
supabase db push
```

Deploy the Edge Functions:

```bash
supabase functions deploy delete-account
supabase functions deploy send-push
```

`send-push` is designed to be triggered by a Database Webhook on `INSERT INTO public.notifications`, so every in-app notification also becomes a push.

To make yourself an admin, run once in the SQL editor:

```sql
update public.profiles set role = 'admin' where id = '<your-user-id>';
```

---

## How it is put together

```
src/
├── app/                    # Expo Router routes — screens only, no data logic
│   ├── (auth)/             # onboarding, login, register, profile setup
│   ├── (tabs)/             # home, explore, create, messages, profile
│   ├── errands/            # detail, applicants, my errands
│   ├── jobs/               # job list, lifecycle, rating
│   ├── messages/           # realtime chat thread
│   ├── settings/           # account, notifications, privacy, payments, legal…
│   └── workers/            # public profiles
├── components/
│   ├── ui/                 # design system: Button, Input, Card, Badge, Sheet…
│   ├── cards/              # ErrandCard, WorkerCard
│   ├── forms/              # ApplySheet, FiltersSheet, PaymentSheet
│   ├── maps/               # MapCanvas + Web/Native renderers
│   ├── navigation/         # floating tab bar
│   └── brand/              # the wordmark
├── lib/
│   ├── supabase/           # client + chunked SecureStore session storage
│   ├── api/                # the only place that talks to the database
│   ├── payments/           # provider abstraction + mock provider
│   ├── location/           # permissions, geocoding, distance
│   ├── notifications/      # Expo push registration and routing
│   ├── maps/               # tile providers + the Leaflet document
│   ├── query/              # TanStack Query client and cache keys
│   └── offline/            # small read-through disk cache
├── hooks/                  # queries.ts (all data hooks), pickers, preferences
├── store/                  # Zustand: auth, location, UI, create-errand draft
├── types/                  # database.ts (schema mirror), models.ts (view models)
├── constants/              # theme, config, assets
└── utils/                  # formatting, base64
```

**Screens never touch Supabase directly.** They call hooks in `src/hooks/queries.ts`, which call modules in `src/lib/api/`, which are the only files that import the Supabase client.

---

## Decisions worth knowing about

**The job lifecycle is enforced in the database, not the app.**
`posted → applications → worker_selected → accepted → in_progress → completed → confirmed → rated` is implemented as `is_valid_job_transition()` plus a `BEFORE UPDATE` trigger on `jobs`. The app calls `transition_job_status()`, which validates both the transition *and* whether the caller is allowed to make it (only the worker can start work; only the client can confirm it). `src/lib/api/jobs.ts` mirrors the same table purely so the UI can grey out impossible buttons.

**Sensitive columns are hidden with column privileges, not just RLS.**
RLS filters rows, not columns, so `phone` and `email` are revoked from `authenticated` on `profiles`. Your own row comes back through `my_profile()`, and a counterparty's contact details through `contact_info()`, which checks you share a job or a conversation first. The same technique protects lifecycle columns: `errands.status` and everything on `jobs` simply are not writable from the client.

**Accepting an applicant is one transaction.**
`accept_application()` creates the job, rejects every rival application, opens the conversation, posts a system message and notifies everyone — all or nothing.

**The map has no vendor lock-in, and cannot crash the app.**
Screens only ever see `<MapCanvas />`. It picks the native Mapbox renderer when three things all hold — provider is `mapbox`, the token is a public `pk.…`, and `@rnmapbox/maps` actually resolves — and otherwise falls back to Leaflet over raster tiles in a WebView, which needs no native module and runs in Expo Go.

That third check matters: `@rnmapbox/maps` **throws from its own module scope** when the native side is missing, so a top-level `import` would take down the entire bundle in Expo Go before any runtime check could run. It is therefore loaded through `require()` inside `src/components/maps/mapbox.ts`, wrapped in try/catch and cached.

Programmatic camera moves (`__setCenter`, `__fitBounds`) pass `animate: false` on purpose. Leaflet animates on `requestAnimationFrame`, which Android throttles to nothing when a WebView is off-screen, backgrounded or in power-saver — an animated `setView` in that state never arrives and never fires `moveend`, so "locate me" would silently do nothing.

**Payments are an interface with a mock behind it.**
`PaymentProvider` in `src/lib/payments/types.ts` is what a real Zambian gateway implements; register it with `registerPaymentProvider()` and no screen changes. The mock provider deliberately behaves like mobile money — asynchronous, and sometimes declined — so the failure path is real. The ledger row is created by an RPC so a client cannot invent a payment, and status only ever advances to what the provider actually reported.

**Nothing lies about success.**
Publishing an errand whose photos failed to upload says so. A chat message that did not reach the server shows a failure marker rather than a tick. A profile served from disk while offline is labelled as such.

**One account, both roles.**
Creating a `worker_profile` gives an account the worker capability; it never stops being a client. No role is ever locked in.

---

## Scripts

```bash
npm start          # Expo dev server
npm run android    # open on Android
npm run typecheck  # tsc --noEmit
```

---

## Known limits

- Push notifications need a development build and an EAS project id; in Expo Go the app registers nothing and says so in Settings → Notifications.
- `@rnmapbox/maps` is a native module, so the native map only appears in a development build. Expo Go gets the WebView map automatically. The native renderer has been reviewed against the v10 API but **not yet run on a device** — the WebView renderer is the one that has been exercised end to end.
- The WebView map loads Leaflet from unpkg, so the very first map render needs a network connection. Tile failures fall back to an "offline" overlay rather than a blank grid.
- Payments run against the mock provider until a live gateway adapter is added.
- Account deletion depends on the `delete-account` Edge Function being deployed; until then the app reports that plainly instead of pretending.
- The admin surface is backend-only (`src/lib/api/admin.ts` + RPCs). There are no admin screens in the mobile app yet.
