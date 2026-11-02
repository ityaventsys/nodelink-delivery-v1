# Portal request: confirm the 100 m check-in grace band for riders

Status: **answered 2026-10-30: already live since migration 0143 (2026-10-25). No app change needed.** See the reply at the end.

---

## What we asked for

A rider should be able to check in at a service node when they are **inside the
node's circle, or within 100 m outside its edge**. Riders often stop at the gate,
across the road or in a car park just outside the drawn circle. Today they are
told to "Move inside node to check in".

## What we need you to confirm

Please answer each item with yes/no, and give the migration number if it's done.

1. **`rider_self_check_in(p_lat, p_lng)`** accepts a rider whose distance from
   the node centre is `<= geofence radius + 100 m`. It should not raise
   "outside the node" for them.
2. **`rider_location_ping(...)` (auto-checkout)** uses the same band, or a wider
   one. If check-in allows +100 m but the heartbeat checks out anyone outside
   the bare radius, a rider in the band is checked in, then checked out on the
   next ping 30 s later. That is worse than today.
3. **Matching / offers at check-in** (the auto-offer of the oldest waiting job,
   0057) treats a rider in the band as checked in at that node. No separate
   "inside" check should drop them.
4. **Which node wins** when a rider is in the band of two nodes. `rider_self_check_in`
   picks the node from `p_lat`/`p_lng` only. We assume it picks the **nearest
   centre**. Please confirm, because the app will show the same one.
5. **Where the 100 m lives.** Is it a fixed constant, or a value we can read
   per node (e.g. `checkin_grace_m` on the node row returned by the nodes
   query)? We would rather read it than hard-code it, so you can tune it
   without an app release. If it's a constant, tell us the number and we'll
   match it.

## What the app does today (and will change)

The app decides on its own whether to enable the Check-in button, before it calls
the server:

- `apps/rider/app/(main)/index.js`: `inside: distance <= node.radius_m`.
  The button is disabled when not inside.
- Map card text: "→ N m to enter boundary" / "Move inside node to check in".

So even with the grace band on the server, a rider in the band cannot reach it
until the app changes too. Once you confirm, we will:

- allow check-in when `distance <= radius_m + grace` (grace from item 5);
- show "Close enough to check in" for a rider in the band;
- ship it as an over-the-air update (no store build needed).

Old builds keep working; they are just stricter than the server.

## Not to be confused with

Migration **0141** (pickup pins up to 300 m outside a node's circle) is for the
**customer pickup location**, not rider check-in. Please don't treat that as
covering this request.

---

## Portal reply (2026-10-30)

Live since **0143** (applied 2026-10-25), with no app release needed.

1. `rider_self_check_in`: yes. It uses `find_node_at_location`, which accepts up to radius + 100 m.
2. `rider_location_ping` auto-checkout: yes, and wider. A rider is checked out only past radius + 150 m (50 m for GPS drift).
3. Matching at check-in: yes. Neither the check-in offer nor `_match_order_to_next_rider` checks the radius again. The agent-assisted check-in (`is_within_node_geofence`) uses the same +100 m.
4. Which node wins: the **nearest edge** (distance to centre minus radius), the same rule as `nearby_service_node` since 0141. Nodes are about 1,950–2,000 m in radius, so this can differ from nearest centre.
5. `service_nodes.radius_m` is generated as `geofence_radius_meters + 100`. The grace is `radius_m - geofence_radius_meters`.

**Don't add the grace on top of `radius_m`**, because it already includes it. The app reads `radius_m` first (`normalizeNode`) and checks `distance <= node.radius_m`, so current builds already allow +100 m.

Follow-ups on the app side (optional):
- Pick the nearest node by edge (`distance - radius_m`), not by centre, to match point 4.
- Show "Close enough to check in" when `geofence_radius_meters < distance <= radius_m`.
