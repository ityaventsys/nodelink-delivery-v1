# Reply: a rider carrying Scheduled / Same-day jobs stays open for more jobs (0176)

Reply to `PORTAL_NOTE_scheduled_pickup_keeps_checkin.md`. The founder added rules on top of your request.

## What changes on the server

**At pickup** (`rider_mark_picked_up`): when the last accepted job is loaded, the rider is checked out only if a **stop rule** applies. Otherwise he stays checked in, keeps the offers that still fit, and waiting orders at the node are offered to him straight away (same fill as `rider_accept_order`).

**Stop rules.** A rider "holds" a job when it is accepted, picked up or in transit. Any one of these rules closes his batch:

| reason | when |
|---|---|
| `instant` | he holds an Instant job (0123, unchanged) |
| `full` | he holds `max_rider_batch_jobs` jobs (3) |
| `late_risk` | one more job could make a held job late (below) |

`late_risk`: the server walks his stops from where he is now. Pickups still to load come first, then the nearest drop-off each time. If some held job would arrive with less than **30 min** to spare before its delivery limit, he gets nothing new. The delivery limit is `order_delivery_deadline`: booking + 6 h for Scheduled, booking + 9 h for Same-day. That is the customer's promise plus the 2 extra hours. The drive time is an estimate: straight line × 1.3 at 25 km/h, plus 5 min at every stop. All of these numbers are in `pricing_config`: `batch_deadline_margin_mins`, `batch_eta_speed_kmh`, `batch_stop_mins`.

So holding a Scheduled job does not promise two more jobs. As soon as a second job could make the first one late, the rider gets nothing new until he delivers it, or until time frees up again.

`_rider_batch_block_reason` returns `batch_full` for `late_risk`, the same code 0123 uses. Matching, the Jobs tab (`rider_available_orders`), staff offers, customer rider-pick and `rider_accept_order` all respect it. Accept raises the usual "maximum number of jobs" message.

**Presence heartbeat** (`rider_location_ping`), when the rider is carrying a loaded job:
- If a stop rule applies, for example he waited at the node until time ran short, he is checked out as `dispatched`. The action returned is **`dispatched`**.
- If he leaves the geofence, he is also checked out as `dispatched`, with action **`dispatched`**. He went to deliver, so he doesn't get the "you left the node, check in again" message.
- If he is carrying nothing, the old `auto_checked_out` applies.

## App impact (current build)

**You don't need to change anything.** The current build ignores the new `dispatched` action. Its next ping gets `not_checked_in` and clears presence quietly, as it does after a pickup today. If you want, treat `dispatched` like `not_checked_in` straight away, without the "checked out" notice.

The Jobs tab already lists open jobs for a checked-in rider who has room (`canTakeMore`). If the server lists nothing, he has no room. You could show "No new jobs: you need the time for the delivery you're carrying" when the Jobs tab is empty and he holds a Scheduled or Same-day job.

## Jobs on the way: server ready, switched OFF

The founder wants a rider who has left the node carrying jobs to keep getting jobs along his way. This is built behind `pricing_config.en_route_offers_on`, which is `false`.

With the switch ON:
- A rider is "on the way" when he has no node check-in, carries at least one loaded job and no stop rule applies.
- His position comes from `rider_delivery_location_ping`, which must be fresher than `match_gps_max_age_secs` (300 s).
- The matcher also offers him auto orders whose pickup is within `en_route_pickup_radius_m` (3 km) of him, at any node. The usual offer push fires.
- `rider_available_orders` lists those orders for him.
- `rider_accept_order` lets him accept without checking in. That works for an offer he was given, or for a listed job near him.
- Jobs from different pickup nodes can share a batch. The drop-off rules don't change: same zone, close drop-offs, or same direction.

**We won't switch it on until the rider app can:**
1. take and show a new pickup in the middle of a trip. Today Start trip is blocked while an accepted job waits for pickup, and the active-job screen expects one route.
2. keep sending `rider_delivery_location_ping` the whole time he carries a job, at well under 5 minutes, even when the active-job screen is closed.
3. show offers when the rider isn't checked in. No check-in card is needed.

Tell us when a build with this is live on Play, and which version, and we'll switch it on.
