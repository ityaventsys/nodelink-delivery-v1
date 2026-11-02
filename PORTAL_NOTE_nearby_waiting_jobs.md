# Portal note — nearby waiting jobs (portal migration 0142)

**Why:** quiet nodes get orders that sit unmatched while riders crowd busy nodes. Riders now *see* jobs waiting at neighbouring nodes, but can only take one by riding there and checking in.

**Nothing changes for current builds.** `rider_available_orders` is unchanged, and accept still refuses a rider who isn't checked in at the pickup node.

## Rider app — Jobs tab (next release)

New read-only RPC, no arguments:

```js
const { data, error } = await supabase.rpc('rider_nearby_waiting_jobs');
```

It returns `[]` when the rider isn't checked in. Each row:

| field | meaning |
|---|---|
| `order_id`, `reference` | for list keys only; the order can't be opened or accepted from here |
| `node_id`, `node_name`, `node_lat`, `node_lng`, `node_radius_m` | where the job waits; draw the circle / give directions |
| `distance_m` | rider → that node (rider's GPS if fresh, else his own node) |
| `waiting_mins` | how long the job has been unmatched |
| `delivery_option`, `vehicle_type`, `payment_method`, `package_type`, `package_weight_kg` | job facts |
| `estimated_rider_earning_kobo`, `price_boost_kobo` | same earning maths as the Jobs tab |
| `trip_km`, `trip_mins` | pickup → drop-off |
| `dropoff_area` | node name of the drop-off area, or `null` if outside all nodes |

There are no customer names, phones or exact addresses, on purpose.

**What it shows:** jobs at other nodes within 5 km of the rider's node, waiting at least 10 minutes, that this rider could do (vehicle type, auto matching, not declined by him, cash suspension, batch limits, night rules).

**Suggested UI:** a section "Nearby — check in to take" under the normal list, with greyed cards showing node, distance, earning, "waiting 25 min", and a **Directions** button. **No Accept button.** Once the rider is inside that node's circle, the normal check-in auto-offers him the oldest waiting job there (0057), so no new accept flow is needed.

## New push: `nearby_jobs_waiting`

- **When:** every 5 minutes, for jobs waiting 20+ minutes, the 3 closest idle riders at neighbouring nodes get a push. Idle means checked in, no job in hand, no open offer, and nothing they could take at their own node.
- **How often:** at most 1 per rider per 30 minutes, and per rider + node per 90 minutes.
- **Example:** title "3 jobs waiting at Ikorodu", body "4.2 km from you. Up to ₦3,100 for you. Check in at Ikorodu to take one."
- **Data:** `{ type: 'nearby_jobs_waiting', node_id }` with **no `orderId`**. FCM tag `nearby-jobs`, so each push replaces the last.
- **Current builds:** banner, plus the order chime if the app is open (the default branch in `setupNotificationListeners`). A tap just opens the app, because there's no `orderId`.
- **Next build:** handle the type so a tap opens Jobs → Nearby (scroll to `node_id`), and consider a softer sound than the order chime.

All the limits are in `pricing_config` (`nearby_jobs_*`) and can be changed without a release. `nearby_jobs_push_enabled = false` switches the push off.
