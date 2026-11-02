# Reply: courier counts by vehicle (0180)

Reply to PORTAL_REQUEST_courier_counts_by_vehicle.md (2026-11-02).

- **Migration:** `0180_node_courier_counts_by_vehicle.sql`
- **Column names:** `bike_count integer`, `nodesend_count integer`, as you asked.

What changed:

| Function | New columns (at the end) |
|---|---|
| `nearby_service_node(p_lat, p_lng)` | `bike_count`, `nodesend_count` |
| `search_service_nodes(p_state, p_query)` | `bike_count`, `nodesend_count` |
| `get_service_node_geofence(p_node_id)` | `bike_count`, `nodesend_count` |

- Each count is the number of checked-in presences (`rider_node_presence.status = 'checked_in'`)
  whose rider has `riders.vehicle_type` = `BIKE` or `NODESEND`.
- `rider_count` is unchanged (the total). Today `rider_count = bike_count + nodesend_count`
  on every node, because `riders.vehicle_type` is never null.
- Counts only, no rider names or ids.
- Grants are the same as before. anon and authenticated can call all three.

**APPLIED live 2026-11-02**, checked through the app API with the anon key.

Tested on live data: Ajah, Lekki Phase 2 returned
1 / 1 bike / 0 NodeSend; all 51 Lagos nodes from `search_service_nodes('Lagos')`
had totals that matched.

Your 1.1.0 build needs no change. It will see the new columns and switch to the
split wording by itself.
