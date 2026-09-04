-- count_riders_at_node(node_id) — how many riders are currently checked in
-- at a node. Read-only, mobile-owned, same authority as
-- match_rider_to_order (20260904010000) — mobile has access to presence
-- data for matching, this is the display-only counterpart for showing the
-- parcel owner that riders are actually there before they commit to an
-- order.
--
-- Deliberately just a count, not the rider list itself — no names, phones,
-- or locations leaked to the client, matching how find_service_node/
-- nearby_service_node never exposed more than the minimum needed either.

create or replace function count_riders_at_node(p_node_id uuid)
returns integer
language sql
security definer
set search_path = public
stable
as $$
  select count(*)::integer
  from rider_node_presence
  where node_id = p_node_id
    and status = 'checked_in'
$$;

revoke all on function count_riders_at_node(uuid) from public;
grant execute on function count_riders_at_node(uuid) to authenticated;
