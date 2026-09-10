-- ⚠️ SUPERSEDED / HISTORICAL — match_rider_to_order is PORTAL-owned as of
-- portal migration 0027 (and was already amended by 20260904040000 before
-- that). Live definition lives on the portal side, not here. Kept only as
-- the record of the original mobile implementation. See DEVELOPMENT.md →
-- "Rider matching".

-- match_rider_to_order(order_id) — mobile-owned matching, per explicit
-- product decision: mobile has read access to rider presence at a node,
-- so mobile is responsible for matching/tracking; portal just observes
-- order status. This function touches one portal-owned table
-- (rider_node_presence) as well as orders — that's deliberate, not an
-- oversight: the exact schema was confirmed directly against a live
-- pg_dump-style definition before writing this, not guessed, specifically
-- to avoid repeating the service_nodes/riders incidents.
--
-- Matching policy: simple FIFO — first rider who checked in at the
-- pickup node, still status = 'checked_in'. Deliberately not smart
-- (no nearest-by-location, no rating) — matches the "mock automatic
-- match" scope this was asked for. rider_node_presence.last_seen_lat/
-- last_seen_lng already exist for a future nearest-rider upgrade
-- without needing a schema change.
--
-- `for update skip locked` avoids two concurrent calls double-assigning
-- the same rider — worth having even for a mock matcher, cheap
-- insurance against a real race condition.

create or replace function match_rider_to_order(p_order_id uuid)
returns orders
security definer
set search_path = public
as $$
declare
  v_order orders;
  v_presence rider_node_presence;
begin
  select * into v_order from orders where id = p_order_id and customer_id = auth.uid();
  if v_order is null then
    raise exception 'match_rider_to_order: order not found or not yours';
  end if;

  if v_order.assigned_rider_id is not null then
    return v_order; -- already matched, no-op — safe to call more than once
  end if;

  select * into v_presence
  from rider_node_presence
  where node_id = v_order.pickup_node_id
    and status = 'checked_in'
  order by checked_in_at asc
  limit 1
  for update skip locked;

  if v_presence is null then
    raise exception 'match_rider_to_order: no riders currently checked in at this node';
  end if;

  -- Dispatching ends the presence session (chk_closed_fields_consistent
  -- requires checked_out_at whenever status != 'checked_in') and links
  -- it to this order (chk_dispatched_has_order requires order_id
  -- whenever status = 'dispatched'). Both satisfied together, not two
  -- separate writes.
  update rider_node_presence
  set status = 'dispatched',
      checked_out_at = now(),
      order_id = p_order_id
  where id = v_presence.id;

  update orders
  set assigned_rider_id = v_presence.rider_id,
      status = 'assigned',
      updated_at = now()
  where id = p_order_id
  returning * into v_order;

  return v_order;
end;
$$ language plpgsql;

revoke all on function match_rider_to_order(uuid) from public;
grant execute on function match_rider_to_order(uuid) to authenticated;
