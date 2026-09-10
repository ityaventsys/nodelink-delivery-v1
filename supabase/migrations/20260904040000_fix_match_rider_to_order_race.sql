-- ⚠️ SUPERSEDED / HISTORICAL — do NOT treat this as the live definition.
-- match_rider_to_order became PORTAL-owned in portal migration 0027
-- (premature-check-out fix: no rider_node_presence write at match time,
-- no-raise on an empty node, rejection-ledger exclusion via
-- order_rider_rejections). The live function is the portal's. This file is
-- kept only as the record of what mobile shipped at the time. See
-- DEVELOPMENT.md → "Rider matching" and
-- supabase/PORTAL_REQUEST_rider_accept_reject.md.
-- If you are rebuilding from these migrations alone: the portal migrations
-- (0016, 0026, 0027, …) are NOT in this tree — reconcile with the portal.

-- Fixes a real race condition in match_rider_to_order (20260904010000),
-- found while answering the portal thread's pre-confirmation review
-- questions — not hypothetical, a genuine gap the original version had.
--
-- The original only checked `assigned_rider_id is not null` to guard
-- against re-matching an already-assigned order. That correctly handles
-- a SEQUENTIAL retry (first call fully committed before the second
-- starts). It does NOT handle two GENUINELY OVERLAPPING calls — e.g. a
-- client-side timeout firing while the first call is still mid-transaction
-- server-side. Both calls would read assigned_rider_id as null at the same
-- moment (standard read-committed behavior), both pass the guard, and each
-- lock a *different* rider via `for update skip locked` — only one wins
-- the final `orders` update, leaving the other rider's presence row
-- orphaned in `dispatched` with no real order behind it. Same class of
-- bug as the riders_id_fkey incident, caught this time before shipping to
-- production use, not after.
--
-- Fix: lock the order row itself first (`for update`). A second
-- genuinely-concurrent call now blocks on that select until the first
-- transaction commits or rolls back, then correctly sees
-- assigned_rider_id already set and no-ops — instead of racing ahead on a
-- stale read.

create or replace function match_rider_to_order(p_order_id uuid)
returns orders
security definer
set search_path = public
as $$
declare
  v_order orders;
  v_presence rider_node_presence;
begin
  select * into v_order from orders where id = p_order_id and customer_id = auth.uid()
  for update;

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

-- Signature unchanged, but grants don't survive create-or-replace in every
-- Postgres version reliably — reapply explicitly rather than assume.
revoke all on function match_rider_to_order(uuid) from public;
grant execute on function match_rider_to_order(uuid) to authenticated;
