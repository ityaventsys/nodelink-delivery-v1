# Portal request: split the node's courier count into bikes and NodeSend

**From:** mobile (client app) · **Date:** 2026-11-02 · **Priority:** low, but small

## Why

The client app shows who is checked in at a node:

- on the pickup screen: "3 riders waiting for packages"
- on the Send / Receive from elsewhere node list: "3 riders on duty"

That number is `rider_count`. It counts every `rider_node_presence` row with
`status = 'checked_in'` and doesn't filter by vehicle, so it already lumps bikes
and NodeSend vans/cars together.

Now that NodeSend drivers also wait at nodes, a single number can mislead. A
sender with a 100 kg parcel sees "3 waiting" when all 3 are bikes that can't
take it. We'd like to show "2 bikes · 1 NodeSend waiting for packages".

## What we're asking for

Add two columns to these functions, and keep `rider_count` as it
is (the total):

| Function | Used by |
|---|---|
| `nearby_service_node(p_lat, p_lng)` | pickup screen; address check on Send/Receive elsewhere |
| `search_service_nodes(p_state, p_query)` | node list on Send/Receive elsewhere |
| `get_service_node_geofence(uuid)` | not called by the apps; optional, only so the three stay consistent |

New columns:

- `bike_count integer`: checked-in presences whose rider has `riders.vehicle_type = 'BIKE'`
- `nodesend_count integer`: checked-in presences whose rider has `riders.vehicle_type = 'NODESEND'`

Something like:

```sql
(select count(*) filter (where r.vehicle_type = 'BIKE')::integer
   from rider_node_presence rnp join riders r on r.id = rnp.rider_id
  where rnp.node_id = sn.id and rnp.status = 'checked_in') as bike_count,
(select count(*) filter (where r.vehicle_type = 'NODESEND')::integer
   from rider_node_presence rnp join riders r on r.id = rnp.rider_id
  where rnp.node_id = sn.id and rnp.status = 'checked_in') as nodesend_count
```

(`rider_node_presence.rider_id` → `riders.id`, checked live.)

Please **append** the columns at the end of the `returns table (...)` list. The
app reads the columns by name, so the order doesn't matter to us, but adding
them at the end keeps any other callers safe. Changing a `returns table` means
`drop function` + `create`, so please re-apply the existing grants (anon /
authenticated, as today).

We only need the counts. No rider names or ids.

## What the app does (already written, ships in 1.1.0)

- **Before this change:** the app finds no `bike_count` / `nodesend_count` and
  shows the total with neutral wording: "3 couriers waiting for packages",
  "No couriers at this node right now", "3 couriers on duty".
- **After this change:** the same build switches to the split on its own, with
  no app update needed. It shows "2 bikes · 1 NodeSend waiting for packages",
  or "1 NodeSend waiting for packages" when only one kind is there. The icon is
  a bicycle, a car or a group to match.
- Counts of 10 or more show as "10+".

## Please reply with

- the migration number
- the final column names, if they differ from `bike_count` / `nodesend_count`
