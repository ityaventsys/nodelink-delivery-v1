# Portal request — a rider who picks up a Scheduled job stays checked in

**Why:** a rider loads a Scheduled job and is still at the node, but every new order at that node shows "no rider" and never reaches him. Seen on 2026-11-01. The rider held Scheduled order `d642b866…`, and the new Instant order `8e8f9d0b…` at the same node stayed `created` with no `order_match_log` row.

## What happens now

`rider_mark_picked_up` checks the rider out as soon as no accepted `assigned` job is left to load:

```sql
-- Last accepted job loaded? Then the rider leaves the node.
if not exists (... status = 'assigned' and accepted_by_rider_at is not null) then
  update rider_node_presence set status = 'dispatched', ... where status = 'checked_in';
  -- and un-accepted offers go back to the pool
```

That runs for every delivery option. After it, `_match_order_to_next_rider` never sees him: it only looks at `rider_node_presence.status = 'checked_in'`. His batch has room, though. `_rider_batch_block_reason(rider, new order)` returns `null` for this pair: one Scheduled job held, max 3, nothing Instant held.

The rider app can't get around this. It hides the check-in card while the rider holds a job, and the server is the source of truth for presence anyway.

## Requested change

In `rider_mark_picked_up`, only dispatch when the rider can't take more:

- dispatch (as now) if any held job (`picked_up` / `in_transit` / accepted `assigned`) is **Instant**, since 0123 says an Instant job closes the batch, **or** the held count is at `max_rider_batch_jobs`;
- otherwise leave the presence `checked_in` and keep his un-accepted offers.

When he does ride off, the geofence auto-close (`auto_closed`) checks him out, as it does for any rider who leaves.

**Follow-on: offer waiting orders right away.** Run the same sweep that check-in runs for `created` orders at that node after the pickup. Otherwise the waiting order only reaches him at the next trigger.

`rider_mark_picked_up` is the only thing that closes presence on the way out. Moving to `in_transit` doesn't touch `rider_node_presence`, and no trigger on `orders` does either (checked live 2026-11-01). So this one function is the whole change.

## App side

Nothing is needed for the change to take effect. A rider who is checked in, holds jobs and has room already sees open jobs on the Jobs tab (`canTakeMore` in `apps/rider/app/(main)/jobs.js`). The `presenceHeartbeat` treats `not_checked_in` as normal after a dispatch, so it keeps working either way.

The client app's "no rider at the node" is correct for what the server says now, and fixes itself with this change.
