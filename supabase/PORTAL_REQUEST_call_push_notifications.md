# Portal request — push notifications for incoming calls (background/lock-screen wake)

Status: **draft, not yet sent**. Raised 2026-09-14 while scoping a
WhatsApp-style incoming-call experience (customer's app comes to the
foreground and shows the call, with sound, even if it's backgrounded, on
another app, or the phone is locked). Today's implementation is
explicitly foreground-only — see `DEVELOPMENT.md` → "Voice calls," "SCOPE
OF THIS PASS — foreground only" — and this request is the backend half of
lifting that limit. There's a matching client-side build (native
CallKit/ConnectionService integration, `react-native-callkeep`, an EAS
rebuild) that isn't started yet and isn't blocked on this doc, but none of
it can actually ring a phone without the push this doc asks for.

---

## Why the current system can't do this at all

The whole incoming-call path today is a Supabase Realtime subscription
(`calls` table INSERT, filtered to the callee) opened by
`apps/client/lib/callContext.js`. That only runs while the app's JS
process is alive and mounted — which on both iOS and Android means
foregrounded. There is no mechanism anywhere in this app that can wake a
backgrounded or killed app from a database write alone; that's what a push
notification is *for*. So this isn't a client bug to fix — it's a missing
leg of the architecture that has to come from your side.

## Current state, precisely (checked directly in this repo, 2026-09-14)

- `register_device_token(p_token, p_platform, p_kind, p_app)` exists
  (migration `0033_rider_client_calls.sql`) and is callable — confirmed
  live via an anon probe (`42501 permission denied`, i.e. it exists,
  `authenticated`-only). **Nothing calls it from the client yet** —
  `registerDeviceToken()` in `apps/client/lib/calls.js` is a wired-but-
  unused wrapper, `kind: 'expo'` by default, explicitly commented as a
  placeholder: *"The client app has no FCM/APNs yet, so this is wired for
  the later native push work."*
- A `call-notify` edge function is referenced in this repo's own docs
  (`DEVELOPMENT.md`, `supabase/PORTAL_REQUEST_rider_accept_reject.md`) as
  something that sends the push when a call rings — but every reference
  to it here calls it unconfirmed, and one calls it a **"trigger
  sketch"**, not a description of working, shipped behavior. It isn't in
  this repo (`supabase/functions/` here only has `places-proxy` and
  `send-sms-hook`), so we can't verify what it actually does, what token
  kind it expects, or whether it's deployed at all.
- An already-flagged open question from the original voice-calls work
  (never answered): *"Whether `register_device_token` accepts `kind='expo'`
  (vs only `fcm`/`apns_voip`)"* — i.e. even the token-kind contract isn't
  confirmed.
- Another already-flagged open question: *"`call-notify` targets the
  rider push by `riders.auth_user_id`, often null per portal 0027."* —
  if rider-side push is in scope too, this needs fixing first or the push
  will silently fail to resolve a target for a lot of riders.

## What we need from the portal

### 1. Confirm (or build) what actually sends the push today

If `call-notify` is real and deployed: its exact trigger (is it invoked
automatically inside `call_ring()`, or does the client need to call it
separately after `call_ring()` succeeds?), its payload shape, and which
token `kind`(s) it actually sends to. If it's not real yet, we need it
built — triggered by `call_ring()` creating the `ringing` row, sending to
whatever device token(s) `register_device_token` has on file for the
callee.

### 2. Real token kinds, not just `'expo'`

`register_device_token`'s `p_kind` needs to accept (and the sending logic
needs to branch on) at least:
- **`apns_voip`** — for iOS. This is **not** the same as a regular APNs
  token — it's Apple's PushKit VoIP token, obtained via
  `react-native-voip-push-notification`, and it's the only push type
  Apple allows to reliably wake a killed/backgrounded app and trigger
  CallKit for a VoIP use case. A regular APNs/Expo push cannot do this
  reliably (deprioritized, coalesced, or dropped in background/killed
  states) — using one instead of a real VoIP push is the most common
  reason a "WhatsApp-style" call feature silently doesn't work in
  production despite looking fine in dev.
- **`fcm`** — for Android, sent as a **data-only, high-priority** FCM
  message (not a `notification`-payload message) so the client's
  background handler runs even if the app is killed, and can then show
  its own full-screen-intent/`ConnectionService` incoming-call UI rather
  than a generic OS notification.

`'expo'` (Expo push tokens, routed through Expo's push service) can stay
as a fallback/dev-convenience path if useful, but production incoming-
call wake needs the two above — Expo push has no VoIP-priority delivery
guarantee equivalent to either platform's native mechanism.

### 3. Credentials we'll need provisioned as Supabase secrets

- **iOS**: an APNs authentication key (`.p8`, token-based auth — preferred
  over the older `.pem` certificate, since it doesn't expire yearly per
  app) for a VoIP Services certificate, provisioned in the Apple Developer
  account this app is registered under. This is account-level setup we
  need to coordinate on — not something either side can do unilaterally
  from code.
- **Android**: a Firebase project + service-account JSON
  (`FCM_SERVICE_ACCOUNT_JSON`, already named as a placeholder secret in
  this repo's own docs) for sending FCM data messages via the HTTP v1 API.

### 4. Payload contents

Whatever the push carries needs to give the client enough to show a
useful incoming-call UI without an extra round-trip before ringing:
`call_id`, the caller's display name (rider name, or customer name/order
reference depending on direction), and anything CallKit/ConnectionService
need up front (e.g. a handle to display). Worth settling this shape
together rather than the client guessing and needing another round of
changes later.

### 5. Direction — both ways, sequenced

Both directions are needed eventually. Per the rider app's own team
(2026-09-14): **the rider app already has calling built, just without
push** — this repo's own `apps/rider` doesn't show it (no `react-native-
webrtc`/`react-native-incall-manager` dependency, no call UI, as of this
check), so that work presumably lives on a branch or in a state this
checkout doesn't have; taking the rider team's word for it rather than
re-asserting what we can't see here.

Practically, that means: this request's foreground work (real
`apns_voip`/`fcm` token kinds, a confirmed working push sender,
credentials) is shared, foundational infrastructure — not customer-app-
specific. The **client (customer) app goes first** and is what this
request is scoped around, but the **rider app will need the equivalent
client-side wiring afterward** (its own `react-native-callkeep`/`react-
native-voip-push-notification` integration, `register_device_token` calls
with real token kinds, its own `app.json` background-mode/permission
changes) once this backend piece exists — same push infrastructure, same
`call-notify`-equivalent sender, just consumed by both apps. Worth the
portal keeping the rider team looped in on whatever gets decided here
rather than this being re-specified twice.

### 6. Failure/retry behavior

What happens if the push send fails (bad token, expired token, device
unreachable) — does `call_ring()` still succeed and just ring silently on
the callee's end if they happen to have the app open? Should a failed
push attempt get logged/surfaced anywhere for debugging live issues? Not
blocking to start, but worth having an answer before this ships to real
users, since a silently-failing push is hard to diagnose from the outside.

## What we'll build once the above is settled

Not part of this request, listed for context: `react-native-callkeep` +
`react-native-voip-push-notification` (iOS) / the FCM background handler +
full-screen-intent notification or `ConnectionService` (Android),
`app.json` background modes (`voip`, not just the current `audio`) and
Android permissions (`FOREGROUND_SERVICE`, `USE_FULL_SCREEN_INTENT`,
`WAKE_LOCK`), wiring `registerDeviceToken()` up for real at launch/token-
refresh, and a fresh EAS/dev-client build (none of this is testable in a
stock Expo Go session). All of it is dead in the water without a working
push to wake the app in the first place, which is why this request comes
first — and per §5, the rider app will need this same client-side wiring
done again on its own side once this backend piece exists, since it's
already got calling built and is only missing push, same as here.
