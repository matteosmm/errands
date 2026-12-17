# Making a preview build

An installable Android APK for testing on a real device. Unlike Expo Go it
includes the native modules, so the **native Mapbox map and push notifications
work** for the first time.

Everything below runs from `my-app/`.

---

## The one thing that will bite you

**EAS does not upload your `.env`.** It is gitignored, and EAS respects that when
packaging the project. So the build machine has none of your keys unless you put
them there yourself.

Two separate consequences:

| Missing variable | What happens |
| --- | --- |
| `RNMAPBOX_MAPS_DOWNLOAD_TOKEN` | **The build fails.** Gradle cannot download the Mapbox native SDK. |
| `EXPO_PUBLIC_SUPABASE_URL` / `ANON_KEY` | Build succeeds, app installs, then **nothing loads** — no sign-in, no errands. |
| `EXPO_PUBLIC_MAPBOX_ACCESS_TOKEN` | Map silently falls back to the WebView renderer. |

Step 3 below sets them. Do not skip it.

### Why preview builds used to freeze on the splash screen

Two things combined:

1. `src/constants/config.ts` read env vars as `process.env[key]`. Expo only
   bakes in env vars written out literally — `process.env.EXPO_PUBLIC_X` — so in
   a release build every read came back `undefined`. (Dev mode hides this:
   Expo CLI serves `process.env` from `.env` at runtime.)
2. It then fell back to `app.json` → `extra`, which held the literal text
   `"${EXPO_PUBLIC_SUPABASE_URL}"` — JSON has no interpolation. `createClient`
   rejects that as a URL and threw while the bundle was loading, before React
   could mount, so the native splash never hid.

Both are fixed: config reads each variable literally, the `extra` placeholders
are gone, and a malformed URL now shows the "could not start" screen instead
of hanging. **Keep new `EXPO_PUBLIC_*` reads in the literal form.**

---

## 1. Sign in and link the project

```bash
npx eas login
```

```bash
npx eas init
```

`eas init` creates the project on your Expo account and writes
`extra.eas.projectId` into `app.json`. That id is also what enables **push
notifications** — `notificationService.register()` looks for it and gives up
without one.

## 2. Android signing

```bash
npx eas credentials
```

Let EAS generate a keystore when it asks. This is a **preview** build going to
testers, not to Google Play, so it does not need your Play upload key — and it
must not reuse it.

*(Separate from the signing mismatch you hit uploading to Play. That is about
the production `app-bundle` profile, not this one.)*

## 3. Push your environment variables to EAS

**You already have every value — they are in `.env`.** Nothing new to obtain.
This copies them up without printing or hand-pasting any secret:

```bash
./scripts/push-env-to-eas.ps1
```

Preview it first if you like:

```bash
./scripts/push-env-to-eas.ps1 -DryRun
```

Then check:

```bash
npx eas env:list --environment preview
```

### Where each value originally came from

| Variable | Origin | Regenerate at |
| --- | --- | --- |
| `EXPO_PUBLIC_SUPABASE_URL` | Supabase project | Dashboard → Project Settings → API |
| `EXPO_PUBLIC_SUPABASE_ANON_KEY` | Supabase project | Dashboard → Project Settings → API |
| `EXPO_PUBLIC_MAPBOX_ACCESS_TOKEN` | Mapbox **public** token (`pk.…`) | [account.mapbox.com/access-tokens](https://account.mapbox.com/access-tokens/) — the "Default public token" |
| `RNMAPBOX_MAPS_DOWNLOAD_TOKEN` | Mapbox **secret** token (`sk.…`) with the `DOWNLOADS:READ` scope | [account.mapbox.com/access-tokens](https://account.mapbox.com/access-tokens/) → Create a token → tick **DOWNLOADS:READ** under Secret scopes. Shown **once**, at creation. |
| `EXPO_PUBLIC_MAP_PROVIDER`, `..._STYLE_URL`, `..._PAYMENT_PROVIDER` | Plain settings, not credentials | — |

> The two Mapbox tokens are different things and are not interchangeable.
> `pk.` is public, ships in the app, and draws the map at runtime. `sk.` is
> secret, is used **only** by Gradle at build time to download the native SDK,
> and must never reach the app bundle.
>
> The anon key and `pk.` token go up as `plaintext` on purpose: both are
> designed to be public and are compiled into the app regardless — RLS is what
> protects your data. Only the `sk.` token is stored `secret`, which also means
> it cannot be read back out of the EAS dashboard afterwards.

### If the `sk.` token ever stops working

Mapbox shows a secret token exactly once. If you lose it or it is revoked,
create a new one with `DOWNLOADS:READ`, update `.env`, and re-run the script —
`--force` overwrites the existing EAS value.

## 4. Build

```bash
npx eas build --platform android --profile preview
```

Roughly 10–20 minutes. It prints a URL you can watch, and finishes with a link
and a QR code. Open that on the Android device and install.

Android will warn about installing outside the Play Store — that is expected for
an internal APK.

## 5. Later builds

```bash
npx eas build --platform android --profile preview --clear-cache
```

`--clear-cache` only when native dependencies changed; otherwise leave it off,
it is much slower.

---

## What to actually test

Things that could not be verified in Expo Go or by bundling:

- **Native Mapbox map** — the map screen should now use the native renderer, not
  the Leaflet WebView. Check pins, the route line, and the satellite toggle.
- **Push notifications** — Settings → Notifications should now register a token
  instead of reporting that push needs a development build.
- **The whole flow on a real device** — onboarding → sign-up → post an errand →
  apply → accept → chat → complete → rate.
- **Light and dark** — Settings → Appearance, both ways.
- **Staff console** — promote an account in SQL, restart, confirm it opens the
  console rather than the member tabs.

## Before a production build

`eas.json` already has a `production` profile that outputs an `app-bundle`. That
one **does** need the Play upload key, which is the mismatch you ran into
earlier. Run `npx eas credentials` and supply the original keystore, or ask
Google Play for an upload-key reset, before building it.
