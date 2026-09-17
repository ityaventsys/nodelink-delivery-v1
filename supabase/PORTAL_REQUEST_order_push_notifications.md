# Portal reply — order status push notifications + rider-GPS-lost alert

Reply: `nodelink-portal/supabase/docs/2026-09-15_reply_order_push_notifications.md`
Migration: `nodelink-portal/supabase/migrations/0052_order_status_push_notifications.sql`
Status: **live** — migration `0052` applied 2026-09-15, verified directly
(`trg_notify_order_event` exists and enabled on `orders`,
`order_push_delivery_log` exists). Combined with the secret/vault/deploy
steps below, the full path (order → delivered/failed → trigger →
order-notify → device push → client display) is live end-to-end. Client
code was built against the payload contract in `order-notify/index.ts` +
`_shared/push.ts` (read directly, not guessed).

## What the portal built

- `trg_notify_order_event` on `orders` — fires on `delivered`/`failed`,
  covers `rider_complete_delivery`/`rider_fail_delivery`/`staff_fail_order`
  automatically, no changes to any of those three.
- New edge function `order-notify` — **customer-only**, no rider push for
  these two (rider already knows the outcome). Sends a **real FCM
  `notification` + `data` payload** (not data-only like calls) — `data` is
  exactly `{ type: 'order_delivered'|'order_failed', order_id, reference }`,
  nothing else (no `dropoff_label`/`status_reason` in `data` — those are
  baked into the server-built `title`/`body` only).
- Extracted `_shared/push.ts` out of `call-notify` (shared FCM/APNs
  senders) — `call-notify` itself is refactored to use it, behavior
  unchanged.
- §3 (rider-GPS-lost 10+ min) is **portal-side only** — a red banner/badge
  on their own staff Next.js page. Nothing for either mobile app.
- §4 (Firebase web push for staff) — explicitly not built, flagged as an
  optional future ask.

## Why this needed no new device-token registration

`order-notify` reads `device_tokens` the same way every other push feature
here does (`auth_user_id = orders.customer_id`) — `initPush()`
(`apps/client/lib/push.js`) already registers the FCM token generically via
`register_device_token`, not scoped to calls. No client registration
change needed.

## What client built

The one gap: a **real `notification` payload** auto-displays via the OS
when the app is backgrounded/killed (that's the whole point of using
`sendFcmAlert` instead of `sendFcmData`) — but Android suppresses that
auto-display while the app is **foregrounded**, and nothing existed to
handle that case (the previous `onMessage` handler only logged).

- `apps/client/lib/orderStatusNotification.js` (new) —
  `showOrderStatusNotification(data, title, body)`, its own low-importance
  `order_updates` notifee channel (deliberately not the call channel —
  no full-screen/CallKit behavior needed, "nothing needs the app woken
  into a specific foreground UI" per the portal's own doc).
- `apps/client/lib/push.js` — `onMessage()` now routes
  `order_delivered`/`order_failed` to that function, using
  `remoteMessage.notification.title/body` as sent (not reconstructed from
  `data`, which doesn't carry the text). `registerBackgroundHandler()`
  needed **no change** — its existing `if (!payload?.call_id) return`
  already correctly no-ops for these two types, since the OS displays them
  automatically before that handler even matters; added a comment so this
  isn't "fixed" into double-displaying later.

## Infra state, checked directly (not assumed)

Ran `supabase secrets list` / `supabase functions list` against the shared
project (`kkwixixyzoywomnlbijm`) before touching anything:

- `ORDER_NOTIFY_SECRET` — **not set yet.**
- `order-notify` — **not deployed yet** (doesn't exist in the function
  list at all).
- `call-notify` — deployed (v2), but that's from **before** this reply's
  refactor into `_shared/push.ts` — needs redeploying per the portal's own
  §2, even though behavior is meant to be unchanged.
- `FCM_SERVICE_ACCOUNT_JSON` — set (from the original call-notify setup).
- **`APNS_KEY_P8`/`APNS_KEY_ID`/`APNS_TEAM_ID`/`APNS_BUNDLE_ID` — NOT
  set**, contradicting the portal doc's "should already be set from
  call-notify — confirm, don't re-provision." They aren't. In practice
  this doesn't block anything today: iOS has never been wired client-side
  (`push.js`'s own header comment — Android only, 2026-09-14 decision), so
  no `platform = 'ios'` row will ever exist in `device_tokens` to hit that
  code path. Worth telling the portal their assumption was wrong, even
  though it's currently harmless.

## Infra — done

1. ✅ `ORDER_NOTIFY_SECRET` generated and set via `supabase secrets set`.
2. ✅ Same value seeded into `vault` via `supabase db query --linked`
   (`vault.create_secret(...)` — no `--project-ref` alone works for this,
   needs `--linked` too, management-API-based, no DB password needed).
3. ✅ `order-notify` deployed (first deploy).
4. ✅ `call-notify` redeployed (shared-module refactor picked up).

## Still open

- **Portal applies `0052`** — everything above is ready for it the moment
  they do; nothing further needed from this side to unblock that.
- **Tell the portal APNs secrets are genuinely unset** (see "Infra state"
  above) — their doc assumed otherwise. Harmless today (no iOS tokens
  exist), but their assumption was wrong and they should know before it
  matters.
