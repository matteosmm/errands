# Go-live checklist

What still has to happen outside the code for every feature to work. Checked
against the live Supabase project on 2026-10-21.

## 1. Run the missing SQL — one file

Supabase → SQL Editor → New query → paste **`supabase/RUN-PENDING.sql`** → Run.

It contains patches 014, 016, 017, 018 and 019. It runs as one transaction, so
either everything applies or nothing does. It is safe to run again.

| Patch | What it fixes | Live today |
| --- | --- | --- |
| 014 | Staff sign-up with a staff code | can't be detected from outside — included |
| 016 | Riders get offered deliveries (dispatch) | **missing** |
| 017 | Errands with a map pin come first in the feed | **missing** |
| 018 | Notifications become phone pushes | new |
| 019 | Chapa Express laundry (tables never existed) | **missing** |

## 2. Deploy the edge functions

```powershell
npx.cmd supabase login
npx.cmd supabase secrets set GEMINI_API_KEY=<your key> --project-ref frovgnckqgifbnhfgnqq
./scripts/deploy-functions.ps1
```

The Gemini key goes **only** into Supabase secrets — never into `.env` or the
app, where anyone could pull it out of the APK. Restrict it in Google AI Studio
/ Google Cloud to the Generative Language API.

| Function | Used for | Live (2026-10-23) |
| --- | --- | --- |
| voice-search | Voice search: Gemini Flash-Lite listens, understands Icibemba/English, and picks matching open errands (~2–3 s) | ✅ deployed, `GEMINI_API_KEY` set, tested live |
| send-push | Phone pushes (called by patch 018's trigger) | ✅ deployed — needs `RUN-PENDING.sql` (the `pushed_at` column) |
| delete-account | Settings → Delete account | ✅ deployed |
| bila-collect | Payments | ✅ deployed |

Re-deploy after changing a function: `./scripts/deploy-functions.ps1` (uses
`--use-api`, so Docker is not needed). Function logs: Supabase dashboard →
Edge Functions → voice-search → Logs.

## 3. Phone pushes on Android need Firebase

Expo can only push to Android through Firebase Cloud Messaging:

1. Create a Firebase project, add an Android app with package `com.errands.app`,
   and download `google-services.json` into the project root.
2. Add `"googleServicesFile": "./google-services.json"` under `expo.android` in
   `app.json`.
3. Upload an FCM V1 service-account key: `npx eas-cli credentials` → Android →
   preview → Push Notifications.
4. Rebuild the APK.

Until then, notifications still appear inside the app while it is open.

## 4. Replace the watermarked onboarding photo

`assets/onboarding_img2.jpg` (second onboarding slide) is a rawpixel image with
its watermark cropped off. Swap in a licensed copy or your own photo before a
public release.

## 5. Ship the app changes

All app changes since the last APK are JavaScript only, so they can go out as
an over-the-air update to the installed preview app:

```powershell
npx.cmd eas-cli update --channel preview --environment preview --message "Laundry, map, legal fixes"
```
