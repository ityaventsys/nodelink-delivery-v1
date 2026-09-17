# Portal request — match pending orders when a rider checks in (or via `pg_cron` sweep)

Status: **draft, not yet sent**. Raised 2026-09-16 after a live report: a
customer created an order while no rider was checked in at the pickup node
(order stayed `created`, unassigned — expected per portal `0027`'s
no-raise/no-op semantics). A rider then checked in at that same node
afterward, but the order was never picked up — it just sat unassigned with
no rider ever offered the job.

---

## Current behavior (confirmed against `DEVELOPMENT.md` and the client code)

`match_rider_to_order(p_order_id)` is portal-owned as of migration `0027`.
The client calls it exactly **once** — right after `create_order()`
succeeds (`apps/client/app/(main)/confirm-price.js`), best-effort,
fire-and-forget. If nobody's checked in at that exact moment, the RPC
no-raises and just returns the order unchanged (`status` stays `created`).

Nothing currently calls it again after that. There's no trigger on
`rider_self_check_in`/node-agent check-in that sweeps existing unmatched
orders at that node, and (per `DEVELOPMENT.md` → "Rider matching → Still
open", item 2) `pg_cron` isn't enabled yet — the offer-expiry auto-reject
`cron.schedule` line in `0027` is still commented out waiting on it. So an
order created into an empty node has no path back to being matched, ever,
unless something re-runs `match_rider_to_order` for it.

## What we built on the client side as a stopgap

`apps/client/app/(main)/track-order.js` now polls `match_rider_to_order`
every 20s (`ORDER_MATCH_POLL_MS`, same cadence as the existing rider-GPS
poll) while the customer has an order selected on the Track screen and its
status is `created`. Safe to call repeatedly given the no-raise/no-op
semantics. This fixes the symptom **only while the customer is actively
looking at that order's Track screen** — there's no background task, push
wake, or realtime order-status subscription in this app, so an order left
unattended (app closed, or customer just not looking) still won't get
matched even after a rider checks in.

## What we need from the portal

1. **Preferred: trigger a matching sweep from check-in itself.** When
   `rider_self_check_in` (and/or the node-agent-assisted path) succeeds,
   sweep orders at that node still in `status = 'created'` and call
   `match_rider_to_order` for them (oldest first, consistent with the
   existing FIFO semantics) — at minimum the single oldest one, since a
   newly-checked-in rider can only take one job at a time. This fixes the
   problem at the moment it actually matters, with no polling anywhere.
2. **Alternative/complementary: a `pg_cron` sweep.** Since `0027` already
   has a commented-out `cron.schedule` line waiting on `pg_cron` for
   offer-expiry auto-reject, it may be worth enabling `pg_cron` once and
   solving both at the same time — a periodic sweep (e.g. every 30–60s)
   that calls `match_rider_to_order` for every order still `created`.
3. **If neither lands soon:** confirm whether the client polling
   `match_rider_to_order` every 20s per open, unassigned order (as
   described above) is acceptable load/cost-wise as an interim measure, or
   whether we should back off the interval or drop it once a server-side
   fix ships.

## Why this can't just stay a client-side workaround

The poll only runs while the Track screen for that specific order is open
in the foreground. Most customers create an order and leave the app, or
check back later — they won't be staring at Track waiting for a rider to
show up. Matching should happen the moment a rider becomes available
regardless of what the customer's app is doing at that instant; that's
only possible from the backend.
