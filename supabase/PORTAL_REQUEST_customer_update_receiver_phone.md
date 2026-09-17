# Portal reply — customer can update the receiver phone number

Reply: `nodelink-portal/supabase/docs/2026-09-15_reply_customer_update_receiver_phone.md`
Migrations: `0053_fix_pgcrypto_search_path.sql`, `0054_customer_update_receiver_phone.sql`
Status: **live** — both confirmed applied directly against the DB (not
trusted from the docs' own stale "drafted, NOT yet applied" status lines),
`order-notify` redeployed to match. Full path verified end-to-end.

## A critical, unrelated bug surfaced and fixed along the way — read this first

`0053` isn't part of the feature — it's a live production incident the
portal found while building `0054`: `pgcrypto` lives in the `extensions`
schema on this project, not `public`, and three functions
(`_generate_delivery_pin_internal`, `rider_complete_delivery`,
`rider_reset_pin`) pinned `search_path = public` with no `extensions` in
it. Every pgcrypto call inside them failed with `function ... does not
exist` — **every time**, not intermittently. The severe one:
`_generate_delivery_pin_internal` runs inside `rider_mark_picked_up()`'s
own transaction, so the failure rolled back the entire pickup — **no
rider could mark any order picked up at all**, for as long as this bug was
live.

This is almost certainly the real explanation for the
`function get_random_byte(integer) does not exist` error investigated much
earlier in this project (see the `generate_delivery_pin` /
`PORTAL_REQUEST_delivery_pin_server_trigger.md` thread) — the portal
searched exhaustively for that literal string at the time and found
nothing, because the real failure was almost certainly `gen_random_bytes`
(the correct pgcrypto function, called correctly) not resolving due to
the missing `extensions` schema, not a wrong function name. "get_random_byte"
was most likely this same error, misremembered/mistyped when first
reported, not a separate bug. Confirmed directly (not assumed): queried
`pg_proc.proconfig` live —
`_generate_delivery_pin_internal`/`rider_complete_delivery`/`rider_reset_pin`/
`login_rider_with_pin` all now show `search_path=public, extensions`.

No client-side action was needed or possible for this one — pure backend
fix, already applied.

## `customer_update_receiver_phone(p_order_id, p_receiver_phone)`

- Customer-owned orders only, blocked once
  `delivered`/`failed`/`cancelled` (same gating shape as
  `generate_delivery_pin`).
- No-op if the number matches what's already on file — no row write, no
  PIN reissue, no rider push.
- Reissues the delivery PIN (only if one already exists, i.e. rider has
  picked up) and pushes the assigned rider (only if one is assigned) —
  both entirely server-side, nothing for the client to trigger separately.

## Contract change to `order-notify` — redeployed

0052's function only ever pushed to the customer, keyed off `status`.
Generalized to `{ order_id, recipient: "customer"|"rider", recipient_id,
event, reference, dropoff_label, status_reason, receiver_phone }` so the
same function also handles the new rider-facing
`receiver_phone_updated` event. **The outward FCM `data` payload the
client actually receives is unchanged** — still `{ type:
"order_delivered"|"order_failed"|"order_receiver_phone_updated",
order_id, reference }` — so no changes were needed in
`apps/client/lib/push.js`/`orderStatusNotification.js`. Redeployed anyway
per the portal's instruction to redeploy together with the migration;
confirmed the live trigger already calls the new shape
(`_send_order_push` exists), so this was time-sensitive, not routine —
the previously-deployed old-contract function would have silently stopped
delivering customer push notifications the moment `0054` went live.

## What client built

- `apps/client/lib/orderReceiverPhone.js` — `updateReceiverPhone(orderId, phone)`
  wraps the RPC, maps `order is %, no longer eligible for changes` to a
  friendly message.
- `apps/client/app/(main)/track-order.js` — a "Receiver phone" card, shown
  for the whole non-terminal lifecycle (not just before pickup, unlike
  cancellation — this stays useful through `picked_up`/`in_transit` too,
  since a wrong number matters most exactly when the rider is en route).
  Inline edit (Field + Save/Cancel, no separate screen — this is a
  one-field change on an already-busy screen), phone-format validated
  before Save is enabled, success shown via the existing toast system
  (`useToast`), matching `edit-business-address.js`'s convention.

## Rider-app work (not this repo)

New push type `order_receiver_phone_updated` needs handling on the rider
side — spec'd separately in
`supabase/RIDER_APP_TASK_receiver_phone_updated_push.md`, same handoff
pattern as the PIN-resend task doc (`apps/rider` here is a skeleton; real
build happens on the rider team's own system).

## Status: closed on this side

Both migrations live, `order-notify` redeployed and confirmed matching
the live trigger contract, client code built. Nothing outstanding except
the rider-app task above.
