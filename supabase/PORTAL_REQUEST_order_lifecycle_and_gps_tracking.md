# Portal reply — real order lifecycle (in_transit/failed/cancelled) + live rider GPS tracking

Reply: `nodelink-portal/supabase/docs/2026-09-15_reply_order_lifecycle_and_gps_tracking.md`
Migration: `supabase/migrations/0050_order_lifecycle_and_gps_tracking.sql`
Status: **drafted by the portal, not yet applied** — was waiting on two
product confirmations before they'd apply it; both confirmed below.

---

## Background

Bundles several long-standing gaps the portal closed together:

- `in_transit` had never been set by any code path (flagged in `0048`'s
  header) — now `rider_start_transit(p_order_id)`, an explicit rider
  "Start trip" action from `picked_up`.
- `failed`/`cancelled` were valid values in the `orders` status check
  constraint but nothing ever set them. Three separate entry points, each
  gated per-actor:
  - `rider_fail_delivery(p_order_id, p_reason)` — rider-initiated (e.g.
    receiver unreachable), requires a reason.
  - `customer_cancel_order(p_order_id)` — **this repo's concern.**
  - `staff_fail_order` / `staff_cancel_order` — portal-only, `service_role`,
    nothing for either mobile app to call.
- New order-scoped live location: `rider_delivery_location_ping(p_order_id, lat, lng)`
  (rider app) and `order_rider_location(p_order_id)` (client app read, for
  the tracking-map dot — closes the TODO flagged in `0034`'s footer).

## Product confirmations (were open, now settled)

1. **Cancel window: `created`/`assigned` only.** Once a rider has
   physically picked up, `customer_cancel_order` rejects with "order is
   picked_up, too late to cancel yourself — contact support." **Confirmed
   correct** — matches the rider-misconduct/delay scenario this was raised
   for: cancellation needs to work up through "rider is assigned but
   hasn't shown up," not after pickup.
2. **GPS staleness: 3 minutes.** `order_rider_location` returns
   `is_gps_stale = true` if the rider's last location ping is more than 3
   minutes old (no push alert, just a flag for the UI). **Confirmed fine.**

## What this repo built

`customer_cancel_order(p_order_id)` wired up:

- `apps/client/lib/orderCancel.js` — `cancelOrder(orderId)` calls the RPC,
  maps the "too late to cancel" error to a friendlier message pointing at
  support. `CANCELLABLE_ORDER_STATUSES = ['created', 'assigned']` exported
  for the client-side gate (the RPC is the real enforcement; this just
  avoids showing an action that would only error).
- `apps/client/app/(main)/track-order.js` — a "Cancel order" button, shown
  only while `selected.status` is `created`/`assigned` (its own row, not
  merged into the Message/Call row, since it's available even before a
  rider is assigned). Confirms via a native `Alert` before calling the
  RPC (destructive, unassigns the rider, no undo). On success, patches the
  order to `cancelled` locally rather than waiting on a refetch.

`order_rider_location(p_order_id)` wired up too, since the customer needs
the same live-location visibility the portal already has from rider pings:

- `apps/client/lib/riderLocation.js` — `getRiderLocation(orderId)` calls
  the RPC, returns `null` location when the RPC returns zero rows (no
  rider yet, or delivery's over — the RPC's own gating, not duplicated
  client-side).
- `apps/client/app/(main)/track-order.js` — polls `getRiderLocation` every
  `RIDER_LOCATION_POLL_MS` (currently **20s, a default guess**, see open
  item below) while the selected order is `picked_up`/`in_transit`; stops
  polling otherwise. Renders the rider's position as a third map marker
  (orange, distinct from pickup/dropoff), and a banner note when
  `is_gps_stale` is true ("Your rider's location hasn't updated
  recently").

## Not built yet (separate follow-up, not part of this ask)

- **Rider-app side** (`rider_start_transit`, `rider_delivery_location_ping`,
  `rider_fail_delivery`) — out of this repo's scope; `apps/rider` here is a
  skeleton, the real build happens on the rider team's own system (same
  situation as `supabase/RIDER_APP_TASK_delivery_pin_resend.md`). Worth a
  matching task doc for the rider team if/when that work is prioritized —
  not written yet since it wasn't asked for this round.

## Open items back to the portal (client-scoped only — rider-app items are a separate ask)

1. Both product confirmations above (`created`/`assigned` cancel window,
   3-minute GPS staleness) are settled — **portal can apply `0050`.**
2. **Ping cadence.** The reply says the rider app's ping interval "isn't
   fixed yet — pick whatever balances battery/data." Whatever you land on
   for the rider team, tell us — the client is currently polling
   `order_rider_location` every 20s as a placeholder, and there's no point
   polling meaningfully faster than the data actually changes.
3. **Polling vs. Realtime.** Is `orders` (or at least
   `rider_last_lat`/`rider_last_lng`/`rider_last_ping_at` for the
   customer's own row) in your Realtime publication? If so we could
   subscribe to push updates instead of polling a function on an interval
   — worth a one-line answer either way; polling is a fine fallback if
   not.
